import 'reflect-metadata';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Controller, Get, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource, QueryRunner } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MaintenanceSchedulerService,
  PROVIDER_CLEANUP_ADVISORY_LOCK_KEY,
  RETENTION_PURGE_ADVISORY_LOCK_KEY,
} from './account/services/maintenance-scheduler.service.js';
import type {
  PrivacyRetentionService,
  PurgeExecutionResult,
} from './account/services/privacy-retention.service.js';
import type {
  OutboxBatchResult,
  ProviderCleanupService,
} from './account/services/provider-cleanup.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import {
  BACKEND_SECURITY_HEADERS,
  configureHttp,
  resolveCorsOrigin,
} from './common/http.js';
import {
  buildTypeOrmPostgresOptions,
  isProductionEnvironment,
  readDatabaseRuntimeConfiguration,
  readMaintenanceSchedulerConfiguration,
  validateConfiguration,
} from './config.js';

const SYNTHETIC_PEM = [
  '-----BEGIN CERTIFICATE-----',
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestcertificateonly',
  '-----END CERTIFICATE-----',
].join('\n');

const VALID_PROD_BASE: Record<string, unknown> = {
  NODE_ENV: 'production',
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_JWKS_URL:
    'https://project-ref.supabase.co/auth/v1/.well-known/jwks.json',
  SUPABASE_ANON_KEY: 'sb_publishable_prod_synthetic_key',
  CORS_ALLOWED_ORIGINS: 'https://app.example.com,https://mentor.example.com',
  DB_HOST: 'db.project-ref.supabase.co',
  DB_PORT: '5432',
  DB_USER: 'postgres',
  DB_PASSWORD: 'synthetic-prod-password',
  DB_NAME: 'postgres',
  AUTH_REDIS_URL: 'rediss://:prod-redis-pass@redis.prod.example.com:6380/0',
  AUTH_HMAC_SECRET: 'prod-synthetic-auth-hmac-secret-32-bytes-min',
  AUTH_OTP_HMAC_SECRET: 'prod-synthetic-otp-hmac-secret-32-bytes-min',
  DELETION_RECEIPT_SECRET: 'prod-synthetic-deletion-secret-32-bytes-min',
  METRICS_TOKEN: 'prod-synthetic-metrics-token-16b',
  IDEMPOTENCY_REDIS_URL:
    'rediss://:prod-redis-pass@redis.prod.example.com:6380/1',
  PROVIDER_CLEANUP_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

const VALID_DEV_BASE: Record<string, unknown> = {
  NODE_ENV: 'development',
  SUPABASE_URL: 'http://127.0.0.1:56321',
  SUPABASE_ANON_KEY: 'sb_publishable_dev_synthetic_key',
  DB_HOST: '127.0.0.1',
  DB_PORT: '56322',
  DB_USER: 'postgres',
  DB_PASSWORD: 'synthetic-dev-password',
  DB_NAME: 'postgres',
};

@Controller('hardening-probe')
class HardeningProbeController {
  @Get()
  probe() {
    return { hardened: true };
  }
}

function makeConfigService(values: Record<string, unknown>): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

/**
 * Simulates PostgreSQL session-level advisory locks across multiple independent
 * QueryRunner connections so multi-instance lock contention is tested deterministically.
 */
function createSharedAdvisoryLockCluster() {
  const heldLocks = new Map<string, number>();
  let nextConnId = 1;
  const events: Array<{ connId: number; action: string; key?: string }> = [];

  function createDataSource(): DataSource {
    return {
      createQueryRunner: vi.fn(() => {
        const connId = nextConnId++;
        const ownedKeys = new Set<string>();
        const qr = {
          connect: vi.fn(async () => {
            events.push({ connId, action: 'connect' });
          }),
          query: vi.fn(async (sql: string, params?: unknown[]) => {
            const key = `${String(params?.[0])}:${String(params?.[1])}`;
            if (sql.includes('pg_try_advisory_lock')) {
              if (heldLocks.has(key)) {
                events.push({ connId, action: 'try_lock_denied', key });
                return [{ locked: false }];
              }
              heldLocks.set(key, connId);
              ownedKeys.add(key);
              events.push({ connId, action: 'try_lock_acquired', key });
              return [{ locked: true }];
            }
            if (sql.includes('pg_advisory_unlock')) {
              if (heldLocks.get(key) === connId) {
                heldLocks.delete(key);
                ownedKeys.delete(key);
                events.push({ connId, action: 'unlock', key });
                return [{ pg_advisory_unlock: true }];
              }
              return [{ pg_advisory_unlock: false }];
            }
            return [];
          }),
          release: vi.fn(async () => {
            for (const key of ownedKeys) {
              if (heldLocks.get(key) === connId) {
                heldLocks.delete(key);
              }
            }
            ownedKeys.clear();
            events.push({ connId, action: 'release' });
          }),
        };
        return qr as unknown as QueryRunner;
      }),
    } as unknown as DataSource;
  }

  return { heldLocks, events, createDataSource };
}

describe('R34 Pillar 1 — Database TLS, CA Verification, Pool Bounds, and Timeouts', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces production TLS with rejectUnauthorized=true and bounded pool/timeout defaults', () => {
    expect(isProductionEnvironment(VALID_PROD_BASE)).toBe(true);
    expect(() => validateConfiguration(VALID_PROD_BASE)).not.toThrow();

    const options = buildTypeOrmPostgresOptions(VALID_PROD_BASE);
    expect(options).toEqual({
      type: 'postgres',
      host: 'db.project-ref.supabase.co',
      port: 5432,
      username: 'postgres',
      password: 'synthetic-prod-password',
      database: 'postgres',
      ssl: { rejectUnauthorized: true },
      entities: [],
      migrations: [],
      migrationsRun: false,
      synchronize: false,
      extra: {
        max: 15,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        statement_timeout: 15_000,
        idle_in_transaction_session_timeout: 60_000,
      },
    });
  });

  it('rejects insecure database SSL configuration in production across all production env aliases', () => {
    for (const envKey of [
      'NODE_ENV',
      'APP_ENV',
      'VERCEL_ENV',
      'DEPLOY_ENV',
      'ENVIRONMENT',
    ] as const) {
      for (const prodValue of ['production', 'prod', 'live']) {
        expect(() =>
          readDatabaseRuntimeConfiguration({
            ...VALID_PROD_BASE,
            NODE_ENV: 'development',
            [envKey]: prodValue,
            DB_SSL: 'false',
          }),
        ).toThrow('DB_SSL cannot be disabled in production');

        expect(() =>
          readDatabaseRuntimeConfiguration({
            ...VALID_PROD_BASE,
            NODE_ENV: 'development',
            [envKey]: prodValue,
            DB_SSL: 'disable',
          }),
        ).toThrow('DB_SSL cannot be disabled in production');

        expect(() =>
          readDatabaseRuntimeConfiguration({
            ...VALID_PROD_BASE,
            NODE_ENV: 'development',
            [envKey]: prodValue,
            DB_SSL_REJECT_UNAUTHORIZED: 'false',
          }),
        ).toThrow(
          'DB_SSL_REJECT_UNAUTHORIZED=false is forbidden in production',
        );
      }
    }

    expect(() =>
      validateConfiguration({ ...VALID_PROD_BASE, DB_SSL: 'prefer' }),
    ).toThrow('Invalid DB_SSL');
  });

  it('supports inline PEM (DB_SSL_CA) and PEM file path (DB_SSL_CA_PATH) and rejects malformed or conflicting CAs', () => {
    const escapedInlinePem = SYNTHETIC_PEM.replace(/\n/g, '\\n');
    const inlineCfg = readDatabaseRuntimeConfiguration({
      ...VALID_PROD_BASE,
      DB_SSL_CA: escapedInlinePem,
    });
    expect(inlineCfg.ssl).toEqual({
      rejectUnauthorized: true,
      ca: SYNTHETIC_PEM,
    });

    const dir = mkdtempSync(join(tmpdir(), 'r34-ca-'));
    tempDirs.push(dir);
    const pemPath = join(dir, 'supabase-ca.pem');
    writeFileSync(pemPath, SYNTHETIC_PEM, 'utf8');

    const fileCfg = readDatabaseRuntimeConfiguration({
      ...VALID_PROD_BASE,
      DB_SSL_CA_PATH: pemPath,
    });
    expect(fileCfg.ssl).toEqual({
      rejectUnauthorized: true,
      ca: SYNTHETIC_PEM,
    });

    expect(() =>
      readDatabaseRuntimeConfiguration({
        ...VALID_PROD_BASE,
        DB_SSL_CA: SYNTHETIC_PEM,
        DB_SSL_CA_PATH: pemPath,
      }),
    ).toThrow('Specify either DB_SSL_CA or DB_SSL_CA_PATH, not both');

    expect(() =>
      readDatabaseRuntimeConfiguration({
        ...VALID_PROD_BASE,
        DB_SSL_CA: 'not-a-pem',
      }),
    ).toThrow('Invalid DB_SSL_CA');

    expect(() =>
      readDatabaseRuntimeConfiguration({
        ...VALID_PROD_BASE,
        DB_SSL_CA_PATH: join(dir, 'missing.pem'),
      }),
    ).toThrow('Invalid DB_SSL_CA_PATH: unable to read CA certificate file');

    const badPemPath = join(dir, 'bad.pem');
    writeFileSync(badPemPath, 'invalid content', 'utf8');
    expect(() =>
      readDatabaseRuntimeConfiguration({
        ...VALID_PROD_BASE,
        DB_SSL_CA_PATH: badPemPath,
      }),
    ).toThrow('Invalid DB_SSL_CA_PATH: must contain a valid PEM certificate');
  });

  it('enforces connection pool and timeout bounds and preserves loopback dev/test behavior', () => {
    const devOpts = buildTypeOrmPostgresOptions(VALID_DEV_BASE);
    expect(devOpts.ssl).toBe(false);
    expect(devOpts.extra).toEqual({
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      idle_in_transaction_session_timeout: 60_000,
    });

    // Non-loopback host in non-production defaults to TLS enabled
    const stagingOpts = buildTypeOrmPostgresOptions({
      ...VALID_DEV_BASE,
      NODE_ENV: 'staging',
      DB_HOST: 'db.staging.supabase.co',
    });
    expect(stagingOpts.ssl).toEqual({ rejectUnauthorized: true });

    // Custom bounded overrides
    const customOpts = buildTypeOrmPostgresOptions({
      ...VALID_PROD_BASE,
      DB_POOL_MAX: '25',
      DB_POOL_IDLE_TIMEOUT_MS: '45000',
      DB_CONNECTION_TIMEOUT_MS: '8000',
      DB_STATEMENT_TIMEOUT_MS: '20000',
    });
    expect(customOpts.extra).toEqual({
      max: 25,
      idleTimeoutMillis: 45_000,
      connectionTimeoutMillis: 8_000,
      statement_timeout: 20_000,
      idle_in_transaction_session_timeout: 60_000,
    });

    // Out-of-bounds values fail fast
    expect(() =>
      validateConfiguration({ ...VALID_PROD_BASE, DB_POOL_MAX: '101' }),
    ).toThrow('Invalid DB_POOL_MAX');
    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        DB_POOL_IDLE_TIMEOUT_MS: '500',
      }),
    ).toThrow('Invalid DB_POOL_IDLE_TIMEOUT_MS');
    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        DB_CONNECTION_TIMEOUT_MS: '99999',
      }),
    ).toThrow('Invalid DB_CONNECTION_TIMEOUT_MS');
    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        DB_STATEMENT_TIMEOUT_MS: '999999',
      }),
    ).toThrow('Invalid DB_STATEMENT_TIMEOUT_MS');
  });
});

describe('R34 Pillar 2 — Fail-Closed Production CORS, Environment Security, and HTTP Security Headers', () => {
  it('fails closed in production when CORS_ALLOWED_ORIGINS is missing, blank, or uses http:', () => {
    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: undefined,
      }),
    ).toThrow(
      'CORS_ALLOWED_ORIGINS must be explicitly configured in production',
    );

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: '   ',
      }),
    ).toThrow(
      'CORS_ALLOWED_ORIGINS must be explicitly configured in production',
    );

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: 'http://app.example.com',
      }),
    ).toThrow('requires https: protocol in production');

    expect(() =>
      resolveCorsOrigin(undefined, { NODE_ENV: 'production' }),
    ).toThrow(
      'CORS_ALLOWED_ORIGINS must be explicitly configured in production',
    );

    expect(
      resolveCorsOrigin('https://app.example.com', { NODE_ENV: 'production' }),
    ).toEqual(['https://app.example.com']);
  });

  it('enforces https: SUPABASE_URL/SUPABASE_JWKS_URL and rejects MAILPIT_URL in production', () => {
    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        SUPABASE_URL: 'http://127.0.0.1:56321',
      }),
    ).toThrow('Invalid SUPABASE_URL: production requires https: protocol');

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        SUPABASE_JWKS_URL:
          'http://project-ref.supabase.co/auth/v1/.well-known/jwks.json',
      }),
    ).toThrow('Invalid SUPABASE_JWKS_URL: production requires https: protocol');

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        MAILPIT_URL: 'http://127.0.0.1:8025/api/v1/send',
      }),
    ).toThrow('MAILPIT_URL is forbidden in production');
  });

  it('attaches all required backend HTTP security headers, removes X-Powered-By, and enforces CORS allowlist', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HardeningProbeController],
    }).compile();
    const app = moduleRef.createNestApplication();
    configureHttp(app, [], 'https://app.example.com', {
      NODE_ENV: 'production',
    });
    await app.init();

    try {
      const res = await request(app.getHttpServer())
        .get('/api/v1/hardening-probe')
        .set('Origin', 'https://app.example.com')
        .expect(200);

      expect(res.headers['strict-transport-security']).toBe(
        BACKEND_SECURITY_HEADERS['Strict-Transport-Security'],
      );
      expect(res.headers['content-security-policy']).toBe(
        BACKEND_SECURITY_HEADERS['Content-Security-Policy'],
      );
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe(
        'strict-origin-when-cross-origin',
      );
      expect(res.headers['permissions-policy']).toBe(
        BACKEND_SECURITY_HEADERS['Permissions-Policy'],
      );
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['access-control-allow-origin']).toBe(
        'https://app.example.com',
      );

      const blockedRes = await request(app.getHttpServer())
        .get('/api/v1/hardening-probe')
        .set('Origin', 'https://untrusted.example.com')
        .expect(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});

describe('R34 Pillar 3 — Maintenance Schedulers (Retention Purge & Provider Cleanup Outbox)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails closed in production when disabled or misconfigured, and defaults to safe disabled in test/dev', () => {
    expect(
      readMaintenanceSchedulerConfiguration({ NODE_ENV: 'test' }).enabled,
    ).toBe(false);
    expect(
      readMaintenanceSchedulerConfiguration({ NODE_ENV: 'development' })
        .enabled,
    ).toBe(false);
    expect(
      readMaintenanceSchedulerConfiguration({ NODE_ENV: 'production' }).enabled,
    ).toBe(true);

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        MAINTENANCE_SCHEDULER_ENABLED: 'false',
      }),
    ).toThrow('MAINTENANCE_SCHEDULER_ENABLED cannot be disabled in production');

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        RETENTION_PURGE_INTERVAL_MS: '1000',
      }),
    ).toThrow('Invalid RETENTION_PURGE_INTERVAL_MS');

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        PROVIDER_CLEANUP_INTERVAL_MS: '5000',
      }),
    ).toThrow('Invalid PROVIDER_CLEANUP_INTERVAL_MS');

    expect(() =>
      validateConfiguration({
        ...VALID_PROD_BASE,
        MAINTENANCE_PROVIDER_CLEANUP_BATCH_SIZE: '250',
      }),
    ).toThrow('Invalid MAINTENANCE_PROVIDER_CLEANUP_BATCH_SIZE');
  });

  it('prevents duplicate execution across instances via separate PostgreSQL advisory locks and prevents single-instance overlap', async () => {
    expect(RETENTION_PURGE_ADVISORY_LOCK_KEY).not.toEqual(
      PROVIDER_CLEANUP_ADVISORY_LOCK_KEY,
    );

    const cluster = createSharedAdvisoryLockCluster();

    let releaseFirstRetention!: () => void;
    const firstRetentionGate = new Promise<void>((resolveGate) => {
      releaseFirstRetention = resolveGate;
    });

    const retentionServiceA = {
      purgeExpiredData: vi.fn(async (): Promise<PurgeExecutionResult> => {
        await firstRetentionGate;
        return {
          rawAnswersPurged: 3,
          messagesDeleted: 5,
          aiRequestsDeleted: 2,
          aiContextRecordsDeleted: 1,
          outboxExpiredCount: 0,
          oldestRetainedTimestamp: null,
          purgeLagMs: 0,
          durationMs: 12,
        };
      }),
    } as unknown as PrivacyRetentionService;

    const retentionServiceB = {
      purgeExpiredData: vi.fn(async (): Promise<PurgeExecutionResult> => ({
        rawAnswersPurged: 99,
        messagesDeleted: 99,
        aiRequestsDeleted: 99,
        aiContextRecordsDeleted: 99,
        outboxExpiredCount: 99,
        oldestRetainedTimestamp: null,
        purgeLagMs: 0,
        durationMs: 1,
      })),
    } as unknown as PrivacyRetentionService;

    const cleanupService = {
      processOutboxBatch: vi.fn(async (): Promise<OutboxBatchResult> => ({
        processedRequests: 2,
        entriesAttempted: 2,
        entriesSucceeded: 2,
        entriesFailed: 0,
        entriesExpired: 0,
      })),
    } as unknown as ProviderCleanupService;

    const dbStub = {} as DatabaseService;

    const schedulerA = new MaintenanceSchedulerService(
      retentionServiceA,
      cleanupService,
      dbStub,
      cluster.createDataSource(),
      makeConfigService({
        NODE_ENV: 'test',
        MAINTENANCE_SCHEDULER_ENABLED: 'true',
      }),
    );
    const schedulerB = new MaintenanceSchedulerService(
      retentionServiceB,
      cleanupService,
      dbStub,
      cluster.createDataSource(),
      makeConfigService({
        NODE_ENV: 'test',
        MAINTENANCE_SCHEDULER_ENABLED: 'true',
      }),
    );

    // Instance A acquires retention lock and starts work
    const runAPromise = schedulerA.runRetentionPurge();
    await vi.waitFor(() => {
      expect(
        cluster.heldLocks.has(
          `${RETENTION_PURGE_ADVISORY_LOCK_KEY[0]}:${RETENTION_PURGE_ADVISORY_LOCK_KEY[1]}`,
        ),
      ).toBe(true);
    });

    // Overlapping tick on Instance A is skipped in-process without opening another DB lock
    const overlapA = await schedulerA.runRetentionPurge();
    expect(overlapA.status).toBe('skipped_in_flight');

    // Instance B contends for the same PostgreSQL advisory lock -> skipped_locked, zero execution
    const runB = await schedulerB.runRetentionPurge();
    expect(runB.status).toBe('skipped_locked');
    expect(retentionServiceB.purgeExpiredData).not.toHaveBeenCalled();

    // Provider cleanup uses a SEPARATE advisory lock key and succeeds while retention is running
    const cleanupOutcome = await schedulerB.runProviderCleanup();
    expect(cleanupOutcome.status).toBe('completed');
    expect(cleanupService.processOutboxBatch).toHaveBeenCalledTimes(1);

    // Finish Instance A's retention purge and verify advisory lock is released
    releaseFirstRetention();
    const runA = await runAPromise;
    expect(runA.status).toBe('completed');
    expect(cluster.heldLocks.size).toBe(0);
  });

  it('always releases advisory lock after exceptions and emits sanitized logs without PII', async () => {
    const cluster = createSharedAdvisoryLockCluster();
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});

    const piiLeak = 'sensitive.learner@example.com +8801712345678';
    const failingRetention = {
      purgeExpiredData: vi.fn(async () => {
        throw new Error(`Database error for ${piiLeak}`);
      }),
    } as unknown as PrivacyRetentionService;
    const cleanupService = {
      processOutboxBatch: vi.fn(async () => ({
        processedRequests: 0,
        entriesAttempted: 0,
        entriesSucceeded: 0,
        entriesFailed: 0,
        entriesExpired: 0,
      })),
    } as unknown as ProviderCleanupService;

    const scheduler = new MaintenanceSchedulerService(
      failingRetention,
      cleanupService,
      {} as DatabaseService,
      cluster.createDataSource(),
      makeConfigService({ NODE_ENV: 'test' }),
    );

    const outcome = await scheduler.runRetentionPurge();
    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') {
      expect(outcome.errorName).toBe('Error');
    }
    // Lock MUST be released after failure
    expect(cluster.heldLocks.size).toBe(0);
    expect(cluster.events.some((e) => e.action === 'unlock')).toBe(true);
    expect(cluster.events.some((e) => e.action === 'release')).toBe(true);

    // Subsequent run can re-acquire lock cleanly
    const cleanupOutcome = await scheduler.runProviderCleanup();
    expect(cleanupOutcome.status).toBe('completed');

    // Logs must never contain PII
    const allLogged = [
      ...logSpy.mock.calls.flat().map(String),
      ...errorSpy.mock.calls.flat().map(String),
    ].join('\n');
    expect(allLogged).not.toContain('sensitive.learner@example.com');
    expect(allLogged).not.toContain('+8801712345678');
  });

  it('starts no timers in test mode by default and performs clean graceful shutdown when enabled', async () => {
    const cluster = createSharedAdvisoryLockCluster();
    const retentionService = {
      purgeExpiredData: vi.fn(async (): Promise<PurgeExecutionResult> => ({
        rawAnswersPurged: 0,
        messagesDeleted: 0,
        aiRequestsDeleted: 0,
        aiContextRecordsDeleted: 0,
        outboxExpiredCount: 0,
        oldestRetainedTimestamp: null,
        purgeLagMs: 0,
        durationMs: 1,
      })),
    } as unknown as PrivacyRetentionService;
    const cleanupService = {
      processOutboxBatch: vi.fn(async (): Promise<OutboxBatchResult> => ({
        processedRequests: 0,
        entriesAttempted: 0,
        entriesSucceeded: 0,
        entriesFailed: 0,
        entriesExpired: 0,
      })),
    } as unknown as ProviderCleanupService;

    // Default test mode: disabled, no timers started
    const disabledScheduler = new MaintenanceSchedulerService(
      retentionService,
      cleanupService,
      {} as DatabaseService,
      cluster.createDataSource(),
      makeConfigService({ NODE_ENV: 'test' }),
    );
    disabledScheduler.onApplicationBootstrap();
    expect(disabledScheduler.enabled).toBe(false);
    expect(disabledScheduler.hasActiveTimers()).toBe(false);
    expect(retentionService.purgeExpiredData).not.toHaveBeenCalled();
    expect(cleanupService.processOutboxBatch).not.toHaveBeenCalled();

    // Explicitly enabled: starts timers and cleans up cleanly on shutdown
    const enabledScheduler = new MaintenanceSchedulerService(
      retentionService,
      cleanupService,
      {} as DatabaseService,
      cluster.createDataSource(),
      makeConfigService({
        NODE_ENV: 'test',
        MAINTENANCE_SCHEDULER_ENABLED: 'true',
      }),
    );
    enabledScheduler.onApplicationBootstrap();
    expect(enabledScheduler.hasActiveTimers()).toBe(true);

    await enabledScheduler.beforeApplicationShutdown();
    expect(enabledScheduler.hasActiveTimers()).toBe(false);

    const postShutdown = await enabledScheduler.runRetentionPurge();
    expect(postShutdown.status).toBe('skipped_shutting_down');
    await enabledScheduler.onModuleDestroy();
  });
});

describe('R34 Pillar 4 — Backend Production Dockerfile & .dockerignore Contract', () => {
  it('defines a hardened multi-stage non-root Node 24.19.0 Alpine Dockerfile with healthcheck and .dockerignore', () => {
    const backendRoot = resolve(import.meta.dirname, '..');
    const dockerfile = readFileSync(join(backendRoot, 'Dockerfile'), 'utf8');
    const dockerignore = readFileSync(
      join(backendRoot, '.dockerignore'),
      'utf8',
    );

    expect(dockerfile).toMatch(
      /FROM node:24\.19\.0-alpine@sha256:[0-9a-f]{64} AS deps/,
    );
    expect(dockerfile).toMatch(
      /FROM node:24\.19\.0-alpine@sha256:[0-9a-f]{64} AS builder/,
    );
    expect(dockerfile).toMatch(
      /FROM node:24\.19\.0-alpine@sha256:[0-9a-f]{64} AS prod-deps/,
    );
    expect(dockerfile).toMatch(
      /FROM node:24\.19\.0-alpine@sha256:[0-9a-f]{64} AS runner/,
    );
    expect(dockerfile).toContain('npm ci --omit=dev');
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('STOPSIGNAL SIGTERM');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('/health');
    expect(dockerfile).toContain('CMD ["node", "dist/main.js"]');

    expect(dockerignore).toContain('.env');
    expect(dockerignore).toContain('node_modules');
    expect(dockerignore).toContain('dist');
  });
});
