import 'reflect-metadata';
import { Body, Controller, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth/controllers/auth.controller.js';
import { AuthService } from './auth/services/auth.service.js';
import { EmailRegistrationService } from './auth/services/email-registration.service.js';
import { SessionApprovalService } from './auth/services/session-approval.service.js';
import { AppThrottlerGuard } from './common/app-throttler.guard.js';
import {
  configureHttp,
  configureHttpServerTimeouts,
  HTTP_REQUEST_TIMEOUT_MS,
} from './common/http.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import { validateConfiguration } from './config.js';
import type { DatabaseService } from './auth/services/database.service.js';
import type { AuthAbuseControl } from './auth/abuse-control/abuse-control.service.js';

const PROD_BASE: Record<string, unknown> = {
  NODE_ENV: 'production',
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_JWKS_URL:
    'https://project-ref.supabase.co/auth/v1/.well-known/jwks.json',
  SUPABASE_ANON_KEY: 'sb_publishable_r39_test_key',
  CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  DB_HOST: 'db.project-ref.supabase.co',
  DB_PORT: '5432',
  DB_USER: 'postgres',
  DB_PASSWORD: 'synthetic-password',
  DB_NAME: 'postgres',
  AUTH_REDIS_URL: 'rediss://:redis-pass@redis.prod.example.com:6380/0',
  IDEMPOTENCY_REDIS_URL: 'rediss://:redis-pass@redis.prod.example.com:6380/1',
  AUTH_HMAC_SECRET: 'r39-prod-auth-hmac-secret-32-bytes-minimum',
  AUTH_OTP_HMAC_SECRET: 'r39-prod-otp-hmac-secret-32-bytes-minimum',
  DELETION_RECEIPT_SECRET: 'r39-prod-deletion-receipt-32-bytes-minimum',
  METRICS_TOKEN: 'r39-prod-metrics-token-16b-min',
  PROVIDER_CLEANUP_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

@Controller('r39-body-probe')
class BodyLimitProbeController {
  @Post()
  echo(@Body() body: Record<string, unknown>) {
    return { size: JSON.stringify(body).length };
  }
}

describe('R39 Wave 4 — Security Hardening & POST-REM-001/002', () => {
  describe('R38-SEC-002 & R38-SEC-007 — Production Redis Auth, Cluster Node Validation & Required Secrets', () => {
    it('rejects unauthenticated non-loopback production Redis URLs and invalid REDIS_CLUSTER_NODES', () => {
      expect(() => validateConfiguration({ ...PROD_BASE })).not.toThrow();

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          AUTH_REDIS_URL: 'rediss://redis.prod.example.com:6380/0',
        }),
      ).toThrow(/authentication credentials/i);

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          IDEMPOTENCY_REDIS_URL: 'rediss://redis.prod.example.com:6380/1',
        }),
      ).toThrow(/authentication credentials/i);

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          REDIS_CLUSTER_NODES:
            'redis://node1.prod.example.com:6379,rediss://:pass@node2.prod.example.com:6380',
        }),
      ).toThrow(/rediss: TLS protocol/i);

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          REDIS_CLUSTER_NODES: 'rediss://node1.prod.example.com:6380',
        }),
      ).toThrow(/authentication credentials/i);

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          REDIS_CLUSTER_NODES:
            'rediss://:pass@node1.prod.example.com:6380,rediss://:pass@node2.prod.example.com:6380',
        }),
      ).not.toThrow();
    });

    it('requires DELETION_RECEIPT_SECRET and AUTH_OTP_HMAC_SECRET (>=32 bytes, non-placeholder) in production', () => {
      const withoutDeletionSecret = { ...PROD_BASE };
      delete withoutDeletionSecret.DELETION_RECEIPT_SECRET;
      expect(() => validateConfiguration(withoutDeletionSecret)).toThrow(
        /DELETION_RECEIPT_SECRET/,
      );

      const withoutOtpSecret = { ...PROD_BASE };
      delete withoutOtpSecret.AUTH_OTP_HMAC_SECRET;
      expect(() => validateConfiguration(withoutOtpSecret)).toThrow(
        /AUTH_OTP_HMAC_SECRET/,
      );

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          DELETION_RECEIPT_SECRET:
            'replace_me_with_a_real_32_byte_secret_value_placeholder',
        }),
      ).toThrow(/DELETION_RECEIPT_SECRET/);
    });
  });

  describe('R38-SEC-003 — Explicit HTTP Body Limit (413 PAYLOAD_TOO_LARGE) & Server requestTimeout', () => {
    it('sets server.requestTimeout and rejects oversized JSON bodies with 413 PAYLOAD_TOO_LARGE', async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [BodyLimitProbeController],
      }).compile();
      const app = moduleRef.createNestApplication({ bodyParser: false });
      configureHttp(app, [], undefined, {
        HTTP_BODY_LIMIT: '1kb',
        HTTP_REQUEST_TIMEOUT_MS: '25000',
      });
      await app.init();

      try {
        const server = app.getHttpServer() as { requestTimeout?: number };
        expect(server.requestTimeout).toBe(25_000);

        configureHttpServerTimeouts(app, {});
        expect(server.requestTimeout).toBe(HTTP_REQUEST_TIMEOUT_MS);

        const okRes = await request(app.getHttpServer())
          .post('/api/v1/r39-body-probe')
          .send({ msg: 'small' });
        expect(okRes.status).toBe(201);

        const oversizedRes = await request(app.getHttpServer())
          .post('/api/v1/r39-body-probe')
          .send({ msg: 'x'.repeat(3000) });
        expect(oversizedRes.status).toBe(413);
        expect(oversizedRes.body.success).toBe(false);
        expect(oversizedRes.body.error?.code).toBe('PAYLOAD_TOO_LARGE');
      } finally {
        await app.close();
      }
    });
  });

  describe('R38-SEC-005 — Revoked Session Rejected on POST /api/v1/auth/sync', () => {
    it('fails closed with 401 INVALID_TOKEN when SessionApprovalService reports session revoked', async () => {
      const userId = '11111111-1111-4111-8111-111111111111';
      const sessionId = '22222222-2222-4222-8222-222222222222';
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            id: userId,
            email: 'user@example.invalid',
            email_confirmed_at: '2026-01-01T00:00:00Z',
            identities: [{ provider: 'email', id: 'id-1' }],
          }),
        }),
      );
      const dbQuery = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
      const database = {
        query: dbQuery,
        transaction: vi.fn(),
      } as unknown as DatabaseService;
      const approvals = new SessionApprovalService(database);
      const configLookup = (k: string) =>
        k === 'SUPABASE_URL'
          ? 'http://127.0.0.1:56321'
          : k === 'SUPABASE_ANON_KEY'
            ? 'sb_publishable_test'
            : undefined;
      const config = {
        get: vi.fn(configLookup),
        getOrThrow: vi.fn((k: string) => {
          const val = configLookup(k);
          if (val === undefined) throw new Error(`Missing ${k}`);
          return val;
        }),
      } as unknown as ConfigService;

      const service = new AuthService(
        database,
        config,
        {} as AuthAbuseControl,
        approvals,
      );

      await expect(
        service.bootstrap(
          { sub: userId, sessionId },
          'Bearer synthetic.jwt.token',
        ),
      ).rejects.toMatchObject({
        status: 401,
        response: { code: 'INVALID_TOKEN' },
      });
      expect(database.transaction).not.toHaveBeenCalled();
      expect(dbQuery).toHaveBeenCalledWith(
        expect.stringContaining('revoked_at IS NOT NULL'),
        [userId, sessionId],
      );
      vi.unstubAllGlobals();
    });
  });

  describe('POST-REM-001 — Single Throttler Storage Increment per POST /api/v1/auth/register', () => {
    it('executes increment exactly once per request via global AppThrottlerGuard', async () => {
      const incrementSpy = vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60_000,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
      const registerSpy = vi.fn().mockResolvedValue({
        verification_channel: 'email',
        contact_masked: 'a****@example.invalid',
        expires_in_seconds: 600,
        resend_available_at: '2026-11-10T00:01:00.000Z',
      });

      const moduleRef = await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot({
            throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
            storage: { increment: incrementSpy },
          }),
        ],
        controllers: [AuthController],
        providers: [
          { provide: APP_GUARD, useClass: AppThrottlerGuard },
          { provide: AuthService, useValue: {} },
          {
            provide: EmailRegistrationService,
            useValue: { register: registerSpy },
          },
        ],
      }).compile();

      const app = moduleRef.createNestApplication();
      configureHttp(app);
      await app.init();

      try {
        const res = await request(app.getHttpServer())
          .post('/api/v1/auth/register')
          .send({ email: 'a@example.invalid' });
        expect(res.status).toBe(201);
        expect(incrementSpy).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
      }
    });
  });

  describe('POST-REM-002 — Late Redis Connect Resolution After Timeout Never Assigns Stale Client', () => {
    it('retires late-resolving Redis client after connect timeout instead of assigning this.client', async () => {
      let resolveConnect!: () => void;
      const destroyMock = vi.fn();
      const fakeClient = {
        isReady: true,
        connect: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              resolveConnect = resolve;
            }),
        ),
        eval: vi.fn(),
        destroy: destroyMock,
        on: vi.fn(),
      };
      const cfg = {
        get: vi.fn((k: string) => {
          if (k === 'NODE_ENV') return 'production';
          if (k === 'AUTH_REDIS_URL') return 'redis://127.0.0.1:56379';
          if (k === 'AUTH_REDIS_TIMEOUT_MS') return '25';
          return undefined;
        }),
      } as unknown as ConfigService;

      const storage = new RedisThrottlerStorage(cfg);
      vi.spyOn(
        storage as unknown as { createRedisBackendClient: () => unknown },
        'createRedisBackendClient',
      ).mockReturnValue(fakeClient);

      await expect(
        storage.increment('k', 60_000, 10, 0, 'default'),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });

      // Late connect resolution occurs AFTER timeout fired
      resolveConnect();
      await new Promise((r) => setTimeout(r, 10));

      expect((storage as unknown as { client: unknown }).client).toBeNull();
      expect(destroyMock).toHaveBeenCalled();
    });
  });
});
