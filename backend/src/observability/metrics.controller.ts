import { Controller, Get, Optional, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { Policy } from '../auth/policy.js';
import { fail } from '../common/http.js';
import { isProductionEnvironment } from '../config.js';
import { MetricsService } from './metrics.service.js';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function safeBearerEquals(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

@Controller()
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  /**
   * Exposes self-hostable Prometheus metrics (`R38-OBS-001`, `R39-REV-010`).
   * Access control:
   * - Accepts `METRICS_TOKEN` (canonical) or `METRICS_AUTH_TOKEN` (legacy alias).
   * - In production, ALWAYS requires `Authorization: Bearer <token>` (fail-closed; no loopback bypass).
   * - Outside production, if configured, requires `Authorization: Bearer <token>`; otherwise restricts strictly
   *   to direct socket loopback addresses (`req.socket.remoteAddress`) and ignores forwarded proxy headers.
   */
  @Policy({ public: true })
  @SkipThrottle()
  @Get('metrics')
  getMetrics(@Req() req: Request, @Res() res: Response): void {
    const metricsToken = (
      this.config?.get<string>('METRICS_TOKEN') ??
      process.env.METRICS_TOKEN ??
      ''
    ).trim();
    const metricsAuthToken = (
      this.config?.get<string>('METRICS_AUTH_TOKEN') ??
      process.env.METRICS_AUTH_TOKEN ??
      ''
    ).trim();
    const configuredToken = metricsToken || metricsAuthToken;
    const isProd = isProductionEnvironment(this.config ?? process.env);

    if (isProd || configuredToken.length > 0) {
      const authHeader =
        typeof req.headers?.authorization === 'string'
          ? req.headers.authorization.trim()
          : '';
      const prefix = 'Bearer ';
      if (
        configuredToken.length === 0 ||
        !authHeader.startsWith(prefix) ||
        !safeBearerEquals(configuredToken, authHeader.slice(prefix.length))
      ) {
        fail(401, 'INVALID_TOKEN', 'Metrics authentication required');
      }
    } else {
      const remoteIp = (req.socket?.remoteAddress || '').trim().toLowerCase();
      if (!LOOPBACK_IPS.has(remoteIp)) {
        fail(
          403,
          'PERMISSION_DENIED',
          'Metrics endpoint restricted to loopback',
        );
      }
    }

    res
      .status(200)
      .setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
      .setHeader('Cache-Control', 'no-store')
      .send(this.metrics.renderPrometheus());
  }
}
