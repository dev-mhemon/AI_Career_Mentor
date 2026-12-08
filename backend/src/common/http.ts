import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import express from 'express';
import type { Request, Response } from 'express';
import type { ValidationError } from 'class-validator';
import { map } from 'rxjs/operators';
import { resolveCorsAllowedOrigins } from '../config.js';
import { MetricsService } from '../observability/metrics.service.js';
import {
  resolveCorrelationRequestId,
  resolveTraceparent,
  runWithRequestContext,
} from '../observability/request-context.js';
import {
  formatSanitizedErrorForLog,
  sanitizeErrorNameForLog,
  sanitizeStackForLog,
} from './redact.js';
export interface FieldError {
  field: string;
  code: string;
  message: string;
}
class ContractException extends HttpException {}
export function validationDetails(
  errors: ValidationError[],
  prefix = '',
): FieldError[] {
  return errors.flatMap((error) => {
    const field = prefix ? `${prefix}.${error.property}` : error.property;
    return [
      ...Object.keys(error.constraints || {}).map((constraint) => ({
        field,
        code:
          constraint === 'isTimeZone'
            ? 'INVALID_TIMEZONE'
            : constraint === 'isIn'
              ? 'INVALID_ENUM_VALUE'
              : 'VALIDATION_FAILED',
        message:
          constraint === 'isTimeZone'
            ? 'Choose a valid IANA timezone'
            : 'Field has an invalid value',
      })),
      ...validationDetails(error.children || [], field),
    ];
  });
}
export function fail(
  status: number,
  code: string,
  message: string,
  details?: FieldError[],
  retryable?: boolean,
  retryAfterSeconds?: number,
): never {
  const payload: Record<string, unknown> = {
    code,
    message,
    details: details || [],
    retryable: retryable ?? [429, 502, 503, 504].includes(status),
  };
  if (
    typeof retryAfterSeconds === 'number' &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds >= 0
  ) {
    payload.retryAfterSeconds = Math.ceil(retryAfterSeconds);
  }
  throw new ContractException(payload, status);
}
function isHealthResponsePayload(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const record = body as Record<string, unknown>;
  if (
    (record.status !== 'ok' && record.status !== 'unavailable') ||
    typeof record.version !== 'string' ||
    typeof record.time !== 'string' ||
    typeof record.checks !== 'object' ||
    record.checks === null
  ) {
    return false;
  }
  const checks = record.checks as Record<string, unknown>;
  return (
    (checks.database === 'ok' || checks.database === 'error') &&
    (checks.queue === 'ok' || checks.queue === 'error')
  );
}

function isReadinessResponsePayload(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const record = body as Record<string, unknown>;
  return (
    (record.status === 'ready' || record.status === 'not_ready') &&
    typeof record.version === 'string' &&
    typeof record.time === 'string' &&
    typeof record.checks === 'object' &&
    record.checks !== null
  );
}

function isHealthRequest(request?: Request): boolean {
  if (!request) {
    return false;
  }
  const routePath = (request.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath === 'string') {
    return (
      routePath === '/health' ||
      routePath === '/ready' ||
      routePath === '/metrics'
    );
  }
  return (
    request.path === '/health' ||
    request.path === '/ready' ||
    request.path === '/metrics'
  );
}

function resolveSafeRouteTemplate(request?: Request): {
  route: string;
  matchedTemplate: boolean;
} {
  if (!request) {
    return { route: 'unmatched', matchedTemplate: false };
  }
  const routeObj = (request as { route?: { path?: unknown } }).route;
  if (typeof routeObj?.path === 'string' && routeObj.path.length > 0) {
    const baseUrl =
      typeof request.baseUrl === 'string' ? request.baseUrl.trim() : '';
    const combined = baseUrl
      ? `${baseUrl.replace(/\/+$/, '')}/${routeObj.path.replace(/^\/+/, '')}`
      : routeObj.path;
    return { route: combined, matchedTemplate: true };
  }
  if (
    request.path === '/health' ||
    request.path === '/ready' ||
    request.path === '/metrics'
  ) {
    return { route: request.path, matchedTemplate: true };
  }
  return { route: 'unmatched', matchedTemplate: false };
}

function resolveSafeRouteForLog(request?: Request): string {
  return resolveSafeRouteTemplate(request).route;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request =
      typeof http.getRequest === 'function'
        ? http.getRequest<Request | undefined>()
        : undefined;
    const response = http.getResponse<Response>();
    const rawErrorStatus =
      typeof error === 'object' && error !== null
        ? ((error as { status?: unknown; statusCode?: unknown }).status ??
          (error as { statusCode?: unknown }).statusCode)
        : undefined;
    const isPayloadTooLarge =
      rawErrorStatus === 413 ||
      (typeof error === 'object' &&
        error !== null &&
        (error as { type?: unknown }).type === 'entity.too.large');
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : isPayloadTooLarge
          ? 413
          : 500;
    const body = error instanceof HttpException ? error.getResponse() : null;
    if (
      isHealthRequest(request) &&
      error instanceof ServiceUnavailableException &&
      status === 503 &&
      (isHealthResponsePayload(body) || isReadinessResponsePayload(body))
    ) {
      response.status(503).json(body);
      return;
    }
    const coded =
      error instanceof ContractException &&
      typeof body === 'object' &&
      body &&
      'code' in body
        ? body
        : {
            code:
              (
                {
                  400: 'INVALID_FORMAT',
                  401: 'INVALID_TOKEN',
                  403: 'PERMISSION_DENIED',
                  404: 'RESOURCE_NOT_FOUND',
                  413: 'PAYLOAD_TOO_LARGE',
                  422: 'VALIDATION_FAILED',
                  429: 'RATE_LIMITED',
                  500: 'INTERNAL_ERROR',
                  503: 'SERVICE_UNAVAILABLE',
                } as Record<number, string>
              )[status] || 'INTERNAL_ERROR',
            message:
              status === 500 ? 'Internal server error' : 'Request rejected',
          };
    const requestId = response.getHeader('X-Request-Id');
    if (status >= 500) {
      const errorName = sanitizeErrorNameForLog(error, 'UnknownError');
      const safeCode =
        typeof (coded as { code?: unknown }).code === 'string'
          ? (coded as { code: string }).code
          : 'INTERNAL_ERROR';
      this.logger.error(
        JSON.stringify({
          event: 'unhandled_http_error',
          status,
          code: safeCode,
          requestId: typeof requestId === 'string' ? requestId : null,
          method: request?.method ?? 'UNKNOWN',
          route: resolveSafeRouteForLog(request),
          errorName,
          stack:
            sanitizeStackForLog(error) ?? formatSanitizedErrorForLog(error),
        }),
      );
    }
    const rawCoded =
      typeof coded === 'object' && coded !== null
        ? (coded as Record<string, unknown>)
        : {};
    const validRetryAfter =
      typeof rawCoded.retryAfterSeconds === 'number' &&
      Number.isFinite(rawCoded.retryAfterSeconds) &&
      rawCoded.retryAfterSeconds >= 0
        ? Math.ceil(rawCoded.retryAfterSeconds)
        : undefined;
    if (validRetryAfter !== undefined) {
      response.setHeader('Retry-After', validRetryAfter);
    }
    const { retryAfterSeconds: _omittedRetry, ...restCoded } = rawCoded;
    void _omittedRetry;
    const errorPayload: Record<string, unknown> = {
      details: [],
      retryable: [429, 502, 503, 504].includes(status),
      ...restCoded,
      requestId,
    };
    if (validRetryAfter !== undefined) {
      errorPayload.retryAfterSeconds = validRetryAfter;
    }
    response.status(status).json({
      success: false,
      error: errorPayload,
    });
  }
}
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<Request>();
    return next
      .handle()
      .pipe(
        map((data) =>
          isHealthRequest(request) ? data : { success: true, data },
        ),
      );
  }
}
export const CORS_ALLOWED_HEADERS = [
  'Authorization',
  'Content-Type',
  'Accept-Language',
  'Idempotency-Key',
  'If-Match',
  'X-Request-Id',
] as const;

export const CORS_EXPOSED_HEADERS = [
  'X-Request-Id',
  'Retry-After',
  'Date',
] as const;

export const BACKEND_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

/**
 * Resolves the CORS `origin` option from a comma-separated allowlist
 * (defaulting to `process.env.CORS_ALLOWED_ORIGINS`).
 *
 * - In production, fails closed unless at least one valid `https:` origin is configured.
 * - In non-production (`development`, `test`, `staging`), falls back to `true` when unset or blank.
 */
export function resolveCorsOrigin(
  rawOrigins: string | readonly string[] | undefined = process.env
    .CORS_ALLOWED_ORIGINS,
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined } = process.env,
): string[] | true {
  return resolveCorsAllowedOrigins(rawOrigins, envSource);
}

export const HTTP_KEEP_ALIVE_TIMEOUT_MS = 65_000;
export const HTTP_HEADERS_TIMEOUT_MS = 66_000;
export const HTTP_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_HTTP_BODY_LIMIT = '100kb';

function readEnvString(
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined },
  key: string,
): string | undefined {
  const raw =
    typeof (envSource as { get?: unknown }).get === 'function'
      ? (
          envSource as { get<T = unknown>(propertyPath: string): T | undefined }
        ).get(key)
      : (envSource as Record<string, unknown>)[key];
  return typeof raw === 'string' && raw.trim().length > 0
    ? raw.trim()
    : undefined;
}

export function resolveHttpRequestTimeoutMs(
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined } = process.env,
): number {
  const raw = readEnvString(envSource, 'HTTP_REQUEST_TIMEOUT_MS');
  if (!raw) {
    return HTTP_REQUEST_TIMEOUT_MS;
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 5_000 && parsed <= 120_000) {
    return parsed;
  }
  return HTTP_REQUEST_TIMEOUT_MS;
}

export function resolveHttpBodyLimit(
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined } = process.env,
): string {
  const raw = readEnvString(envSource, 'HTTP_BODY_LIMIT');
  if (raw && /^[1-9][0-9]{0,5}(?:b|kb|mb)$/i.test(raw)) {
    return raw;
  }
  return DEFAULT_HTTP_BODY_LIMIT;
}

/**
 * Configures Node.js HTTP server timeouts (`R37-032`, `R38-SEC-003`):
 * - `keepAliveTimeout` > 60s load-balancer idle ceilings (`65s`).
 * - `headersTimeout` > `keepAliveTimeout` (`66s`).
 * - `requestTimeout` bounds slowloris/stalled ingress body reads (`30s` default, `5s..120s`).
 */
export function configureHttpServerTimeouts(
  app: INestApplication,
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined } = process.env,
): void {
  const server = app.getHttpServer() as
    | {
        keepAliveTimeout?: number;
        headersTimeout?: number;
        requestTimeout?: number;
      }
    | undefined;
  if (server && typeof server === 'object') {
    server.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS;
    server.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
    server.requestTimeout = resolveHttpRequestTimeoutMs(envSource);
  }
}

export function configureHttp(
  app: INestApplication,
  trustedProxies: string[] = [],
  corsAllowedOrigins?: string | readonly string[],
  envSource:
    | Record<string, unknown>
    | { get<T = unknown>(propertyPath: string): T | undefined } = process.env,
) {
  const httpServer = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, val: unknown) => void;
    disable?: (setting: string) => void;
  };
  httpServer.set?.('trust proxy', trustedProxies);
  httpServer.disable?.('x-powered-by');
  configureHttpServerTimeouts(app, envSource);
  const bodyLimit = resolveHttpBodyLimit(envSource);
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ limit: bodyLimit, extended: true }));
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready', 'metrics'] });
  app.enableCors({
    origin: resolveCorsOrigin(corsAllowedOrigins, envSource),
    allowedHeaders: [...CORS_ALLOWED_HEADERS],
    exposedHeaders: [...CORS_EXPOSED_HEADERS],
  });
  let metricsService: MetricsService | null = null;
  try {
    metricsService = app.get(MetricsService, { strict: false });
  } catch {
    metricsService = null;
  }
  app.use((req: Request, res: Response, next: () => void) => {
    const requestId = resolveCorrelationRequestId(
      req.headers?.['x-request-id'],
    );
    const traceparent = resolveTraceparent(req.headers?.traceparent);
    if (req.headers) {
      req.headers['x-request-id'] = requestId;
    }
    res.setHeader('X-Request-Id', requestId);
    if (traceparent) {
      res.setHeader('traceparent', traceparent);
    }
    for (const [headerName, headerValue] of Object.entries(
      BACKEND_SECURITY_HEADERS,
    )) {
      res.setHeader(headerName, headerValue);
    }
    if (metricsService) {
      const startedAt = Date.now();
      res.on('finish', () => {
        const resolved = resolveSafeRouteTemplate(req);
        metricsService?.recordHttpRequest(
          req.method ?? 'UNKNOWN',
          resolved.route,
          res.statusCode,
          Date.now() - startedAt,
          { matchedTemplate: resolved.matchedTemplate },
        );
      });
    }
    runWithRequestContext({ requestId, traceparent }, () => next());
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new EnvelopeInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => {
        const details = validationDetails(errors);
        return new ContractException(
          {
            code: details.some((d) => d.code === 'INVALID_TIMEZONE')
              ? 'INVALID_TIMEZONE'
              : 'VALIDATION_FAILED',
            message: 'Invalid request',
            details,
            retryable: false,
          },
          422,
        );
      },
    }),
  );
}
