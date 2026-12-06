import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Controller, Get, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import {
  ContextBuilderService,
  SENSITIVE_OBJECT_KEYS,
  sanitizeContextValue,
} from './ai/services/context-builder.service.js';
import {
  configureHttp,
  configureHttpServerTimeouts,
  fail,
  HTTP_HEADERS_TIMEOUT_MS,
  HTTP_KEEP_ALIVE_TIMEOUT_MS,
} from './common/http.js';
import {
  RedisThrottlerStorage,
  THROTTLER_INCREMENT_LUA,
} from './common/redis-throttler.storage.js';
import {
  assertSafeExternalSourceUrl,
  ExternalSourceSsrfError,
  fetchSafeExternalSource,
  isBlockedIpAddress,
} from './technology-update/services/external-source-ssrf.js';
import { TechnologyUpdateSourceService } from './technology-update/services/technology-update-source.service.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from '../test/disposable-pg.guard.js';

@Controller('w4-test')
class Wave4HttpTestController {
  @Get('no-retry')
  noRetry() {
    fail(400, 'INVALID_FORMAT', 'Bad request without retry duration');
  }

  @Get('with-retry')
  withRetry() {
    fail(429, 'RATE_LIMITED', 'Too many requests', [], true, 42);
  }
}

describe('R37 Wave 4 — Private Functions, Infrastructure, AI Safety, SSRF & ES-05 (R37-031..033)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('R37-031 — Migration 029 private function hardening static contract', () => {
    it('defines forward migration 029 and matching rollback preserving grants and search_path', () => {
      const upSql = readFileSync(
        resolve(
          process.cwd(),
          '..',
          'supabase',
          'migrations',
          '029_r37_wave4_private_function_hardening.sql',
        ),
        'utf8',
      );
      const downSql = readFileSync(
        resolve(
          process.cwd(),
          '..',
          'supabase',
          'rollbacks',
          '029_r37_wave4_private_function_hardening_down.sql',
        ),
        'utf8',
      );

      expect(upSql).toContain('CREATE OR REPLACE FUNCTION private.is_admin()');
      expect(upSql).toContain("au.role = 'platform_admin'::public.admin_role");
      expect(upSql).toContain(
        'CREATE OR REPLACE FUNCTION private.effective_feature_access(',
      );
      expect(upSql).toContain("current_setting('role', true)");
      expect(upSql).toContain('p_user_id IS DISTINCT FROM (SELECT auth.uid())');
      expect(upSql).toContain('SECURITY DEFINER');
      expect(upSql).toContain("SET search_path = ''");
      expect(upSql).toContain(
        'GRANT EXECUTE ON FUNCTION private.effective_feature_access(uuid, public.feature_key) TO authenticated, service_role;',
      );

      expect(downSql).toContain(
        'CREATE OR REPLACE FUNCTION private.is_admin()',
      );
      expect(downSql).toContain(
        'CREATE OR REPLACE FUNCTION private.effective_feature_access(',
      );
    });
  });

  describe('R37-032 — HTTP server timeouts, RedisThrottlerStorage, pinned digests & CI audit gates', () => {
    it('configures live HTTP server keepAliveTimeout=65000 and headersTimeout=66000 (headersTimeout > keepAliveTimeout)', async () => {
      expect(HTTP_KEEP_ALIVE_TIMEOUT_MS).toBe(65_000);
      expect(HTTP_HEADERS_TIMEOUT_MS).toBe(66_000);
      expect(HTTP_HEADERS_TIMEOUT_MS).toBeGreaterThan(
        HTTP_KEEP_ALIVE_TIMEOUT_MS,
      );

      const moduleRef = await Test.createTestingModule({
        controllers: [Wave4HttpTestController],
      }).compile();
      const app = moduleRef.createNestApplication();
      configureHttp(app);
      await app.listen(0, '127.0.0.1');
      configureHttpServerTimeouts(app);

      try {
        const server = app.getHttpServer() as {
          keepAliveTimeout: number;
          headersTimeout: number;
        };
        expect(server.keepAliveTimeout).toBe(65_000);
        expect(server.headersTimeout).toBe(66_000);
        expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
      } finally {
        await app.close();
      }
    });

    it('enforces atomic Lua throttling, fails closed in production without Redis, and bounds dev fallback', async () => {
      expect(THROTTLER_INCREMENT_LUA).toContain("redis.call('INCR'");
      expect(THROTTLER_INCREMENT_LUA).toContain("redis.call('PEXPIRE'");

      // Production without Redis URL fails closed with 503 SERVICE_UNAVAILABLE
      const prodStorage = new RedisThrottlerStorage({
        redisUrl: undefined,
        isProduction: true,
      });
      await expect(
        prodStorage.increment('client-1', 60_000, 2, 60_000, 'default'),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE', retryAfterSeconds: 5 },
      });

      // Non-production fallback counts and blocks cleanly
      const devStorage = new RedisThrottlerStorage({
        redisUrl: undefined,
        isProduction: false,
      });
      expect(devStorage.mode).toBe('memory_fallback');
      const r1 = await devStorage.increment(
        'client-1',
        60_000,
        2,
        30_000,
        'default',
      );
      const r2 = await devStorage.increment(
        'client-1',
        60_000,
        2,
        30_000,
        'default',
      );
      const r3 = await devStorage.increment(
        'client-1',
        60_000,
        2,
        30_000,
        'default',
      );
      expect(r1.totalHits).toBe(1);
      expect(r1.isBlocked).toBe(false);
      expect(r2.totalHits).toBe(2);
      expect(r2.isBlocked).toBe(false);
      expect(r3.totalHits).toBe(3);
      expect(r3.isBlocked).toBe(true);
      expect(r3.timeToBlockExpire).toBeGreaterThan(0);

      await devStorage.onModuleDestroy();
      await prodStorage.onModuleDestroy();
    });

    it('pins backend Dockerfile and GitHub workflows to verified SHA-256 digests / 40-char commit SHAs and keeps npm audit CI gates', () => {
      const dockerfile = readFileSync(
        resolve(process.cwd(), 'Dockerfile'),
        'utf8',
      );
      const fromLines = dockerfile
        .split(/\r?\n/)
        .filter((line) => line.trim().startsWith('FROM '));
      expect(fromLines.length).toBeGreaterThanOrEqual(4);
      for (const line of fromLines) {
        expect(line).toMatch(/@sha256:[0-9a-f]{64}\b/);
      }

      const ciYml = readFileSync(
        resolve(process.cwd(), '..', '.github', 'workflows', 'ci.yml'),
        'utf8',
      );
      const dbCiYml = readFileSync(
        resolve(process.cwd(), '..', '.github', 'workflows', 'database-ci.yml'),
        'utf8',
      );

      for (const yml of [ciYml, dbCiYml]) {
        const usesLines = yml
          .split(/\r?\n/)
          .filter((line) => /^\s*-?\s*uses:\s+/.test(line));
        expect(usesLines.length).toBeGreaterThan(0);
        for (const line of usesLines) {
          expect(line).toMatch(/@[0-9a-f]{40}\b/);
        }
      }

      // Redis CI service image pinned by SHA-256 digest
      expect(ciYml).toMatch(
        /image:\s+redis:7\.4\.9-alpine@sha256:[0-9a-f]{64}/,
      );
      // Both backend & frontend production npm audit gates active in ci.yml
      const auditMatches = ciYml.match(
        /npm audit --omit=dev --audit-level=high/g,
      );
      expect(auditMatches).toHaveLength(2);
      // database-ci.yml pulls upstream images by verified SHA-256 digest
      const dbDigestMatches = dbCiYml.match(/sha256:[0-9a-f]{64}/g);
      expect(dbDigestMatches?.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('R37-033 — CircuitBreaker topology, sensitive keys, SSRF protection & ES-05 serialization', () => {
    it('documents explicit per-instance topologyScope on CircuitBreakerService', () => {
      const breaker = new CircuitBreakerService();
      expect(breaker.topologyScope).toBe('per_instance');
    });

    it('synchronizes all 6 sensitive personal-data keys in ContextBuilderService across case variations and nested structures', () => {
      for (const key of [
        'fullname',
        'realname',
        'homeaddress',
        'streetaddress',
        'dateofbirth',
        'dob',
      ]) {
        expect(SENSITIVE_OBJECT_KEYS.has(key)).toBe(true);
      }

      const sanitized = sanitizeContextValue({
        fullName: 'Secret Full Name',
        REAL_NAME: 'Secret Real Name',
        'home-address': '123 Secret Lane',
        profile: {
          street_address: '456 Private St',
          dateOfBirth: '1995-05-01',
          safeRole: 'Backend Developer',
          items: [
            { DOB: '1995-05-01', skill: 'PostgreSQL' },
            { full_name: 'Nested Leak', level: 'mid' },
          ],
        },
      });

      expect(sanitized).toEqual({
        profile: {
          safeRole: 'Backend Developer',
          items: [{ skill: 'PostgreSQL' }, { level: 'mid' }],
        },
      });

      const builder = new ContextBuilderService();
      const built = builder.buildContext({
        request_id: '11111111-1111-4111-8111-111111111111',
        task: 'mentor_chat',
        user_id: '22222222-2222-4222-8222-222222222222',
        language: 'en',
        output_schema: 'mentor_chat.v1',
        idempotency_key: 'idem-sensitive-1',
        context: {
          full_name: 'DO_NOT_LEAK_NAME',
          homeAddress: 'DO_NOT_LEAK_ADDR',
          dob: '1990-01-01',
          topic: 'Indexing',
        },
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 10_000,
        },
      });
      expect(built.userEnvelope).not.toContain('DO_NOT_LEAK_NAME');
      expect(built.userEnvelope).not.toContain('DO_NOT_LEAK_ADDR');
      expect(built.userEnvelope).not.toContain('1990-01-01');
      expect(built.userEnvelope).toContain('Indexing');
    });

    it('blocks private, loopback, link-local, metadata, IPv4-mapped IPv6, HTTP, credentialed, and DNS-rebinding SSRF URLs', async () => {
      const blockedIps = [
        '0.0.0.0',
        '10.0.0.1',
        '100.64.0.1',
        '127.0.0.1',
        '127.255.255.254',
        '169.254.169.254',
        '172.16.0.1',
        '172.31.255.254',
        '192.168.1.10',
        '224.0.0.1',
        '255.255.255.255',
        '::',
        '::1',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        'fe80::1%eth0',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
        '::ffff:7f00:1',
        'not-an-ip',
      ];
      for (const ip of blockedIps) {
        expect(isBlockedIpAddress(ip), `expected ${ip} blocked`).toBe(true);
      }
      expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
      expect(isBlockedIpAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(
        false,
      );

      const publicDns = vi.fn(async () => [
        { address: '93.184.216.34', family: 4 as const },
      ]);

      const rejectedUrls = [
        'http://example.com/feed.xml',
        'https://user:pass@example.com/feed.xml',
        'https://localhost/feed.xml',
        'https://sub.localhost/feed.xml',
        'https://metadata.google.internal/computeMetadata/v1/',
        'https://127.0.0.1/feed.xml',
        'https://10.0.0.5/feed.xml',
        'https://169.254.169.254/latest/meta-data/',
        'https://[::1]/feed.xml',
        'https://[::ffff:127.0.0.1]/feed.xml',
        'https://[fe80::1]/feed.xml',
        'https://[fd00::1]/feed.xml',
      ];
      for (const badUrl of rejectedUrls) {
        await expect(
          assertSafeExternalSourceUrl(badUrl, publicDns),
          `expected ${badUrl} rejected`,
        ).rejects.toThrow(ExternalSourceSsrfError);
      }

      // Mixed DNS answer containing any private IP is rejected
      await expect(
        assertSafeExternalSourceUrl(
          'https://rebind.example.com/feed',
          async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '169.254.169.254', family: 4 },
          ],
        ),
      ).rejects.toThrow(ExternalSourceSsrfError);

      // HTTPS -> HTTP redirect downgrade rejected
      await expect(
        fetchSafeExternalSource('https://docs.example.com/feed.xml', {
          maxBytes: 1024,
          resolveDns: publicDns,
          transport: async () => ({
            statusCode: 302,
            headers: { location: 'http://docs.example.com/insecure.xml' },
            bodyText: '',
          }),
        }),
      ).rejects.toThrow('HTTPS-to-HTTP redirect downgrade is forbidden');

      // Redirect to private metadata IP rejected on hop 2
      await expect(
        fetchSafeExternalSource('https://docs.example.com/feed.xml', {
          maxBytes: 1024,
          resolveDns: publicDns,
          transport: async () => ({
            statusCode: 301,
            headers: { location: 'https://169.254.169.254/latest/meta-data/' },
            bodyText: '',
          }),
        }),
      ).rejects.toThrow(ExternalSourceSsrfError);

      // Redirect loop exceeding maxRedirects rejected
      await expect(
        fetchSafeExternalSource('https://docs.example.com/a', {
          maxBytes: 1024,
          maxRedirects: 2,
          resolveDns: publicDns,
          transport: async ({ url }) => ({
            statusCode: 302,
            headers: { location: `${url.origin}${url.pathname}x` },
            bodyText: '',
          }),
        }),
      ).rejects.toThrow('exceeded 2 redirects');

      // Allowed public HTTPS source + safe HTTPS redirect succeeds with pinned IP
      const observedPinned: string[] = [];
      let hop = 0;
      const sourceService = new TechnologyUpdateSourceService(
        {
          get: vi.fn((k: string) =>
            k === 'TECH_UPDATE_SOURCE_MODE' ? 'live' : undefined,
          ),
        } as unknown as ConfigService,
        undefined,
        publicDns,
        async ({ pinnedAddress }) => {
          observedPinned.push(pinnedAddress);
          hop += 1;
          if (hop === 1) {
            return {
              statusCode: 302,
              headers: { location: 'https://releases.example.com/feed.json' },
              bodyText: '',
            };
          }
          return {
            statusCode: 200,
            headers: { 'content-type': 'application/json' },
            bodyText: JSON.stringify({
              items: [
                {
                  title: 'Node 24 Security Release',
                  summary: 'Hardened HTTP server timeout defaults.',
                  url: 'https://releases.example.com/node-24',
                },
              ],
            }),
          };
        },
      );

      const candidates = await sourceService.fetchFreshCandidates({
        userId: '11111111-1111-4111-8111-111111111111',
        localDate: '2026-12-06',
        timezone: 'Asia/Dhaka',
        language: 'en',
        focusRoadmap: null,
        skills: ['Node.js'],
        sources: [
          {
            id: 'src-bad',
            name: 'Unsafe Metadata',
            publisher: 'Attacker',
            base_url: 'https://169.254.169.254/latest/meta-data/',
            source_type: 'official_docs',
            trust_tier: 1,
          },
          {
            id: 'src-good',
            name: 'Official Releases',
            publisher: 'Node.js',
            base_url: 'https://docs.example.com/releases',
            source_type: 'official_release_notes',
            trust_tier: 1,
          },
        ],
        deliveredContentHashes: new Set(),
      });

      expect(candidates).toHaveLength(1);
      expect(candidates[0]?.title).toBe('Node 24 Security Release');
      expect(observedPinned).toEqual(['93.184.216.34', '93.184.216.34']);
    });

    it('omits retryAfterSeconds in ES-05 error serialization when absent and preserves numeric Retry-After when present', async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [Wave4HttpTestController],
      }).compile();
      const app = moduleRef.createNestApplication();
      configureHttp(app);
      await app.init();

      try {
        // Without retryAfterSeconds -> key MUST be omitted (never null) and no Retry-After header
        const resNoRetry = await request(app.getHttpServer())
          .get('/api/v1/w4-test/no-retry')
          .expect(400);
        expect(resNoRetry.body.success).toBe(false);
        expect(resNoRetry.body.error.code).toBe('INVALID_FORMAT');
        expect('retryAfterSeconds' in resNoRetry.body.error).toBe(false);
        expect(resNoRetry.headers['retry-after']).toBeUndefined();

        // With retryAfterSeconds -> numeric value present AND Retry-After header set
        const resWithRetry = await request(app.getHttpServer())
          .get('/api/v1/w4-test/with-retry')
          .expect(429);
        expect(resWithRetry.body.success).toBe(false);
        expect(resWithRetry.body.error.code).toBe('RATE_LIMITED');
        expect(resWithRetry.body.error.retryAfterSeconds).toBe(42);
        expect(resWithRetry.headers['retry-after']).toBe('42');
      } finally {
        await app.close();
      }
    });

    it('direct fail() exception payload omits retryAfterSeconds when omitted', () => {
      let thrown: unknown;
      try {
        fail(422, 'VALIDATION_FAILED', 'Missing field');
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeInstanceOf(HttpException);
      const body = (thrown as HttpException).getResponse() as Record<
        string,
        unknown
      >;
      expect('retryAfterSeconds' in body).toBe(false);

      // SEC-W4-007: fractional retryAfterSeconds is coerced to an integer per C05 §15.1
      let floatThrown: unknown;
      try {
        fail(429, 'RATE_LIMIT_EXCEEDED', 'Slow down', [], true, 4.2);
      } catch (err) {
        floatThrown = err;
      }
      const floatBody = (floatThrown as HttpException).getResponse() as Record<
        string,
        unknown
      >;
      expect(floatBody.retryAfterSeconds).toBe(5);
    });
  });

  describe('R37-028 — Disposable PostgreSQL E2E safety guard', () => {
    it('refuses non-disposable, non-loopback, cloud-hosted, production, unopted-in, and non-RFC1918 172.* server targets', async () => {
      const validEnv = {
        DISPOSABLE_PG_E2E: 'yes',
        NODE_ENV: 'test',
        DB_HOST: '127.0.0.1',
        DB_PORT: '15432',
        DB_NAME: 'r37_w4_e2e_local_1234',
        DB_USER: 'postgres',
        DB_PASSWORD: 'ephemeral-test-password',
      };
      expect(assertDisposablePostgresConfig(validEnv)).toEqual({
        host: '127.0.0.1',
        port: 15432,
        database: 'r37_w4_e2e_local_1234',
        user: 'postgres',
        password: 'ephemeral-test-password',
      });

      expect(() =>
        assertDisposablePostgresConfig({ ...validEnv, DISPOSABLE_PG_E2E: '' }),
      ).toThrow(/DISPOSABLE_PG_E2E=yes/);
      expect(() =>
        assertDisposablePostgresConfig({ ...validEnv, NODE_ENV: 'production' }),
      ).toThrow(/production/i);
      expect(() =>
        assertDisposablePostgresConfig({
          ...validEnv,
          DB_HOST: 'db.prod.supabase.co',
        }),
      ).toThrow(/non-loopback/i);
      expect(() =>
        assertDisposablePostgresConfig({ ...validEnv, DB_NAME: 'postgres' }),
      ).toThrow(/DB_NAME/);
      expect(() =>
        assertDisposablePostgresConfig({
          ...validEnv,
          DATABASE_URL:
            'postgresql://user:pass@aws-0-ap.pooler.supabase.com:6543/postgres',
        }),
      ).toThrow(/non-loopback/i);

      // SEC-W4-007: Public 172.1.0.1 is rejected while RFC1918 Docker bridge 172.17.0.2 is allowed
      await expect(
        assertDisposablePostgresConnection(async () => [
          { db: 'r37_w4_e2e_local_1234', server_addr: '172.1.0.1' },
        ]),
      ).rejects.toThrow(/non-local server_addr/i);
      await expect(
        assertDisposablePostgresConnection(async () => [
          { db: 'r37_w4_e2e_local_1234', server_addr: '172.17.0.2' },
        ]),
      ).resolves.toEqual({
        db: 'r37_w4_e2e_local_1234',
        serverAddr: '172.17.0.2',
      });
    });
  });
});
