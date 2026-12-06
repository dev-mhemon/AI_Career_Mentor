import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Request } from 'express';
import { trustedClientIp } from '../auth/client-ip.js';
import { fail } from './http.js';

const APP_THROTTLER_APPLIED = Symbol('APP_THROTTLER_APPLIED');
const AUTH_REGISTER_MAX_LIMIT = 10;

/**
 * Application-wide HTTP rate-limiting guard (`SEC-W4-005`).
 *
 * - Registered globally as `APP_GUARD` in `AppModule` so all `/api/v1/*` routes
 *   are consistently protected without requiring per-controller `@UseGuards`.
 * - Tracks callers using `trustedClientIp(req)` (Express `trust proxy` configured via
 *   `AUTH_TRUSTED_PROXY_CIDRS`) so untrusted `X-Forwarded-For` headers cannot bypass limits.
 * - Guards against accidental double-counting when also bound via method `@UseGuards`.
 * - Preserves stricter `POST /api/v1/auth/register` limit (<= 10/min) in an isolated
 *   route bucket while sharing one global bucket (`global:<name>:<tracker>`) across
 *   all other `/api/v1/*` routes so rotating HTTP routes cannot bypass global limits.
 * - Respects `@SkipThrottle()` for deliberate exclusions such as `GET /health`.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
  }

  public override async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const { req } = this.getRequestResponse(context);
    const taggedReq = req as Record<symbol, boolean | undefined>;
    if (taggedReq[APP_THROTTLER_APPLIED]) {
      return true;
    }
    const allowed = await super.canActivate(context);
    taggedReq[APP_THROTTLER_APPLIED] = true;
    return allowed;
  }

  private isAuthRegisterRoute(context: ExecutionContext): boolean {
    return (
      context.getClass()?.name === 'AuthController' &&
      context.getHandler()?.name === 'register'
    );
  }

  protected override handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    if (
      this.isAuthRegisterRoute(requestProps.context) &&
      requestProps.limit > AUTH_REGISTER_MAX_LIMIT
    ) {
      return super.handleRequest({
        ...requestProps,
        limit: AUTH_REGISTER_MAX_LIMIT,
      });
    }
    return super.handleRequest(requestProps);
  }

  protected override getTracker(req: Record<string, any>): Promise<string> {
    const resolvedIp = trustedClientIp(req as unknown as Request);
    return Promise.resolve(`ip:${resolvedIp}`);
  }

  protected override generateKey(
    context: ExecutionContext,
    suffix: string,
    name: string,
  ): string {
    const safeName = name?.trim() || 'default';
    const hasRouteOverride =
      this.isAuthRegisterRoute(context) ||
      this.reflector.getAllAndOverride<unknown>(`THROTTLER:LIMIT${safeName}`, [
        context.getHandler(),
        context.getClass(),
      ]) !== undefined;
    if (hasRouteOverride) {
      const controllerName = context.getClass()?.name || 'Controller';
      const handlerName = context.getHandler()?.name || 'handler';
      return `route:${controllerName}:${handlerName}:${safeName}:${suffix}`;
    }
    return `global:${safeName}:${suffix}`;
  }

  protected override throwThrottlingException(
    _context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const retrySeconds = Math.max(
      1,
      Math.ceil(
        Number.isFinite(throttlerLimitDetail.timeToBlockExpire) &&
          throttlerLimitDetail.timeToBlockExpire > 0
          ? throttlerLimitDetail.timeToBlockExpire
          : throttlerLimitDetail.timeToExpire,
      ),
    );
    fail(
      429,
      'RATE_LIMITED',
      'Too many requests. Please try again later.',
      [],
      true,
      retrySeconds,
    );
  }
}
