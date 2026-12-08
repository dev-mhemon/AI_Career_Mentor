import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceSchedulerService } from './account/services/maintenance-scheduler.service.js';
import { PrivacyRetentionService } from './account/services/privacy-retention.service.js';
import { ProviderCleanupService } from './account/services/provider-cleanup.service.js';
import { AuthAbuseControl } from './auth/abuse-control/abuse-control.service.js';
import { readAbuseConfiguration } from './auth/abuse-control/config.js';
import { loginScript } from './auth/abuse-control/scripts.js';
import { AuthService } from './auth/services/auth.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { readJobWorkerConfiguration, validateConfiguration } from './config.js';
import {
  PostgresJobQueueConsumer,
  type ClaimedJobRow,
  type JobHandler,
} from './jobs/services/postgres-job-queue.consumer.js';
import { ProfileController } from './profile/profile.controller.js';
import { ProfileService } from './profile/profile.service.js';
import { EvidenceService } from './progress/services/evidence.service.js';
import { ProgressService } from './progress/services/progress.service.js';
import { TechnologyUpdateSchedulerService } from './technology-update/services/technology-update-scheduler.service.js';

const VALID_PROD_ENV: Record<string, unknown> = {
  NODE_ENV: 'production',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_JWKS_URL:
    'https://project.supabase.co/auth/v1/.well-known/jwks.json',
  SUPABASE_ANON_KEY: 'sb_publishable_prod_synthetic_key',
  CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  DB_HOST: 'db.project.supabase.co',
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

describe('R37 Wave 3 — Auth, Config, Worker Concurrency, Retention, Perf & Indexes (R37-021..026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('R37-021 — Bounded login:busy lease and atomic token-safe release on transient GoTrue errors', () => {
    it('bounds AUTH_LOGIN_BUSY_SECONDS to 15..30 (default 20) and defines atomic compare-and-delete abort phase in loginScript', () => {
      const cfg = readAbuseConfiguration({
        AUTH_REDIS_URL: 'redis://127.0.0.1:56379',
        AUTH_HMAC_SECRET: '01234567890123456789012345678901',
      });
      expect(cfg?.policy.AUTH_LOGIN_BUSY_SECONDS).toBe(20);

      expect(() =>
        readAbuseConfiguration({
          AUTH_REDIS_URL: 'redis://127.0.0.1:56379',
          AUTH_HMAC_SECRET: '01234567890123456789012345678901',
          AUTH_LOGIN_BUSY_SECONDS: '10',
        }),
      ).toThrow('Invalid AUTH_LOGIN_BUSY_SECONDS');

      expect(() =>
        readAbuseConfiguration({
          AUTH_REDIS_URL: 'redis://127.0.0.1:56379',
          AUTH_HMAC_SECRET: '01234567890123456789012345678901',
          AUTH_LOGIN_BUSY_SECONDS: '31',
        }),
      ).toThrow('Invalid AUTH_LOGIN_BUSY_SECONDS');

      // Atomic compare-and-delete in Lua script ensures request A never deletes request B's lock
      expect(loginScript).toContain("if ARGV[1] == 'abort' then");
      expect(loginScript).toContain(
        "if redis.call('GET', KEYS[3]) == ARGV[2] then",
      );
      expect(loginScript).toContain("redis.call('DEL', KEYS[3])");
    });

    it('aborts busy lock atomically on GoTrue TimeoutError / ECONNREFUSED without a 900s lockout', async () => {
      const abuse = new AuthAbuseControl({
        url: 'redis://127.0.0.1:56379',
        secret: '01234567890123456789012345678901',
        policy: {
          AUTH_OTP_TTL_SECONDS: 600,
          AUTH_OTP_MAX_FAILURES: 5,
          AUTH_RESEND_COOLDOWN_SECONDS: 60,
          AUTH_SEND_CONTACT_LIMIT: 3,
          AUTH_SEND_IP_LIMIT: 10,
          AUTH_SEND_WINDOW_SECONDS: 900,
          AUTH_LOGIN_MAX_FAILURES: 5,
          AUTH_LOGIN_WINDOW_SECONDS: 900,
          AUTH_LOGIN_LOCKOUT_SECONDS: 900,
          AUTH_LOGIN_BUSY_SECONDS: 20,
          AUTH_REDIS_TIMEOUT_MS: 1000,
          AUTH_REDIS_RETRY_SECONDS: 5,
        },
      });

      const evalSpy = vi
        .spyOn(
          abuse as unknown as {
            evaluate: (...args: unknown[]) => Promise<unknown>;
          },
          'evaluate',
        )
        .mockResolvedValue([0, 0]);

      const timeoutErr = Object.assign(new Error('Provider timed out'), {
        name: 'TimeoutError',
      });
      await expect(
        abuse.login(
          { channel: 'email', identifier: 'user@example.com' },
          '198.51.100.5',
          async () => {
            throw timeoutErr;
          },
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE', retryAfterSeconds: 5 },
      });

      // Verify begin passed 20_000ms busy lease (NOT 900_000ms) and abort passed the exact attempt token
      expect(evalSpy).toHaveBeenCalledTimes(2);
      const beginArgs = evalSpy.mock.calls[0]?.[2] as unknown[];
      const abortArgs = evalSpy.mock.calls[1]?.[2] as unknown[];
      expect(beginArgs[0]).toBe('begin');
      expect(beginArgs[5]).toBe(20_000);
      expect(abortArgs[0]).toBe('abort');
      expect(abortArgs[1]).toBe(beginArgs[1]);

      // Ambiguous non-network error bounds Retry-After to 20s (NOT 900s)
      evalSpy.mockClear();
      await expect(
        abuse.login(
          { channel: 'email', identifier: 'user@example.com' },
          '198.51.100.5',
          async () => {
            throw new Error('ambiguous provider crash');
          },
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE', retryAfterSeconds: 20 },
      });
      expect(evalSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('R37-022 — Production Redis TLS & required startup configuration without secret leakage', () => {
    it('accepts valid production configuration with rediss:// and required secrets', () => {
      expect(() => validateConfiguration(VALID_PROD_ENV)).not.toThrow();
    });

    it('rejects plaintext non-loopback redis:// URLs in production without echoing credentials', () => {
      const secretPass = 'SuperSecretRedisPassword999';
      for (const key of ['AUTH_REDIS_URL', 'IDEMPOTENCY_REDIS_URL'] as const) {
        let caught: Error | undefined;
        try {
          validateConfiguration({
            ...VALID_PROD_ENV,
            [key]: `redis://default:${secretPass}@redis.prod.example.com:6379/0`,
          });
        } catch (err) {
          caught = err as Error;
        }
        expect(caught).toBeInstanceOf(Error);
        expect(caught?.message).toContain('rediss:');
        expect(caught?.message).not.toContain(secretPass);
      }
    });

    it('rejects missing or placeholder required keys in production and preserves loopback dev compatibility', () => {
      for (const requiredKey of [
        'AUTH_REDIS_URL',
        'AUTH_HMAC_SECRET',
        'IDEMPOTENCY_REDIS_URL',
        'PROVIDER_CLEANUP_ENCRYPTION_KEY',
      ] as const) {
        const clone = { ...VALID_PROD_ENV };
        delete clone[requiredKey];
        expect(() => validateConfiguration(clone)).toThrow(requiredKey);
      }

      // Placeholder key rejected without leaking value
      expect(() =>
        validateConfiguration({
          ...VALID_PROD_ENV,
          PROVIDER_CLEANUP_ENCRYPTION_KEY:
            'replace_with_32_random_bytes_secret_value',
        }),
      ).toThrow('PROVIDER_CLEANUP_ENCRYPTION_KEY');

      // Local development loopback redis:// remains allowed
      expect(() =>
        validateConfiguration({
          NODE_ENV: 'development',
          SUPABASE_URL: 'http://127.0.0.1:56321',
          SUPABASE_ANON_KEY: 'sb_publishable_dev_key',
          DB_HOST: '127.0.0.1',
          DB_PORT: '56322',
          DB_USER: 'postgres',
          DB_PASSWORD: 'dev',
          DB_NAME: 'postgres',
          AUTH_REDIS_URL: 'redis://127.0.0.1:56379',
          AUTH_HMAC_SECRET: '01234567890123456789012345678901',
          IDEMPOTENCY_REDIS_URL: 'redis://127.0.0.1:56379',
        }),
      ).not.toThrow();
    });
  });

  describe('R37-023 — Configurable bounded worker concurrency (JOB_WORKER_CONCURRENCY 1..10)', () => {
    it('validates JOB_WORKER_CONCURRENCY range 1..10 with default 2', () => {
      expect(readJobWorkerConfiguration({}).concurrency).toBe(2);
      expect(
        readJobWorkerConfiguration({ JOB_WORKER_CONCURRENCY: '1' }).concurrency,
      ).toBe(1);
      expect(
        readJobWorkerConfiguration({ JOB_WORKER_CONCURRENCY: '10' })
          .concurrency,
      ).toBe(10);
      expect(() =>
        readJobWorkerConfiguration({ JOB_WORKER_CONCURRENCY: '0' }),
      ).toThrow('Invalid JOB_WORKER_CONCURRENCY');
      expect(() =>
        readJobWorkerConfiguration({ JOB_WORKER_CONCURRENCY: '11' }),
      ).toThrow('Invalid JOB_WORKER_CONCURRENCY');
      expect(() =>
        readJobWorkerConfiguration({ JOB_WORKER_CONCURRENCY: 'abc' }),
      ).toThrow('Invalid JOB_WORKER_CONCURRENCY');
    });

    it('enforces bounded in-flight semaphore without over-admission and drains in-flight jobs on shutdown', async () => {
      vi.useFakeTimers();

      const database = {
        query: vi.fn(),
        transaction: vi.fn(),
      } as unknown as DatabaseService;
      const config = {
        get: vi.fn((key: string) => {
          if (key === 'JOB_WORKER_CONCURRENCY') return '2';
          if (key === 'JOB_POLL_INTERVAL_MS') return '500';
          return undefined;
        }),
      } as unknown as ConfigService;

      const consumer = new PostgresJobQueueConsumer(database, config);
      expect(consumer.getMaxConcurrency()).toBe(2);

      const resolvers: Array<() => void> = [];
      let peakActive = 0;

      const makeJob = (n: number): ClaimedJobRow => ({
        id: `00000000-0000-4000-8000-00000000000${n}`,
        user_id: '11111111-1111-4111-8111-111111111111',
        task: 'roadmap_generate',
        feature_key: 'roadmap_generator',
        job_kind: 'roadmap_generate',
        status: 'preparing',
        attempt_count: 1,
        locked_by: consumer.workerId,
        locked_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        language: 'en',
        subject_type: null,
        subject_id: null,
        idempotency_key: null,
        input_payload: {},
      });

      const claimSpy = vi
        .spyOn(consumer, 'claimBatch')
        .mockResolvedValueOnce([makeJob(1), makeJob(2)])
        .mockResolvedValue([]);

      vi.spyOn(consumer, 'processClaimedJob').mockImplementation(
        async (job) => {
          peakActive = Math.max(peakActive, consumer.getActiveJobCount() + 1);
          await new Promise<void>((resolve) => resolvers.push(resolve));
          return {
            outcome: 'succeeded',
            jobId: job.id,
            resultType: 'roadmap',
            resultId: 'res-1',
          };
        },
      );

      const handler: JobHandler = {
        execute: vi.fn(),
        persistArtifact: vi.fn(),
      };
      consumer.start(handler);

      await vi.advanceTimersByTimeAsync(500);
      expect(claimSpy).toHaveBeenCalledWith(2, null);
      expect(consumer.getActiveJobCount()).toBe(2);

      // Next ticks while both slots are full MUST NOT claim any more jobs
      await vi.advanceTimersByTimeAsync(1_500);
      expect(claimSpy).toHaveBeenCalledTimes(1);
      expect(peakActive).toBeLessThanOrEqual(2);

      // Shutdown awaits both in-flight jobs
      let shutdownDone = false;
      const shutdownPromise = consumer.shutdown(5_000).then(() => {
        shutdownDone = true;
      });
      await vi.advanceTimersByTimeAsync(100);
      expect(shutdownDone).toBe(false);

      resolvers.forEach((r) => r());
      await vi.advanceTimersByTimeAsync(0);
      await shutdownPromise;
      expect(shutdownDone).toBe(true);
      expect(consumer.getActiveJobCount()).toBe(0);
    });
  });

  describe('R37-024 — Bounded retention loops, AbortSignal cancellation & service_role transactions', () => {
    it('stops immediately on pre-aborted signal, bounds loops by maxBatchesPerCycle, and runs inside serviceRoleTransaction', async () => {
      const mockQuery = vi.fn(async (sql: string) => {
        if (sql.includes('SELECT LEAST')) return [{ oldest: null }];
        return [{ count: 10 }]; // always returns full batch -> would infinite-loop if unbounded!
      });
      const serviceRoleTransaction = vi.fn(
        async (op: (db: { query: typeof mockQuery }) => Promise<unknown>) =>
          op({ query: mockQuery }),
      );
      const database = {
        query: vi.fn(),
        serviceRoleTransaction,
      } as unknown as DatabaseService;
      const config = {
        get: vi.fn(() => undefined),
      } as unknown as ConfigService;

      const retention = new PrivacyRetentionService(config, database);

      // 1. Pre-aborted signal executes 0 queries
      const preAbort = new AbortController();
      preAbort.abort();
      const preRes = await retention.purgeExpiredData({
        batchSize: 10,
        maxBatchesPerCycle: 3,
        signal: preAbort.signal,
      });
      expect(preRes.aborted).toBe(true);
      expect(preRes.batchesExecuted).toBe(0);
      expect(serviceRoleTransaction).not.toHaveBeenCalled();

      // 2. Bounded maxBatchesPerCycle caps all 5 loops (5 steps x 2 batches = 10 batches max)
      const boundedRes = await retention.purgeExpiredData({
        batchSize: 10,
        maxBatchesPerCycle: 2,
      });
      expect(boundedRes.aborted).toBe(false);
      expect(boundedRes.batchesExecuted).toBe(10);
      expect(boundedRes.rawAnswersPurged).toBe(20);
      expect(boundedRes.messagesDeleted).toBe(20);
      // Every query went through serviceRoleTransaction (never bare database.query)
      expect(database.query).not.toHaveBeenCalled();
      expect(serviceRoleTransaction).toHaveBeenCalled();

      // 3. Mid-run abort stops promptly after first batch
      const midAbort = new AbortController();
      serviceRoleTransaction.mockClear();
      mockQuery.mockImplementation(async (sql: string) => {
        if (sql.includes('system_configurations')) return [];
        if (sql.includes('SELECT LEAST')) return [{ oldest: null }];
        midAbort.abort();
        return [{ count: 10 }];
      });
      const midRes = await retention.purgeExpiredData({
        batchSize: 10,
        maxBatchesPerCycle: 10,
        signal: midAbort.signal,
      });
      expect(midRes.aborted).toBe(true);
      expect(midRes.batchesExecuted).toBe(1);

      // 4. Invalid maxBatchesPerCycle throws
      await expect(
        retention.purgeExpiredData({ maxBatchesPerCycle: 0 }),
      ).rejects.toThrow('Invalid maxBatchesPerCycle');
    });

    it('executes ProviderCleanupService.processOutboxBatch queries via serviceRoleTransaction', async () => {
      const mockQuery = vi.fn(async () => []);
      const serviceRoleTransaction = vi.fn(
        async (op: (db: { query: typeof mockQuery }) => Promise<unknown>) =>
          op({ query: mockQuery }),
      );
      const database = {
        query: vi.fn(),
        serviceRoleTransaction,
      } as unknown as DatabaseService;
      const cleanup = new ProviderCleanupService(
        {
          get: vi.fn((key: string) =>
            key === 'NODE_ENV' ? 'test' : undefined,
          ),
        } as unknown as ConfigService,
        database,
      );

      await cleanup.processOutboxBatch({ batchSize: 5 });
      expect(serviceRoleTransaction).toHaveBeenCalledTimes(1);
      expect(database.query).not.toHaveBeenCalled();
    });

    it('propagates AbortSignal from MaintenanceSchedulerService.shutdown() to active retention runs', async () => {
      let receivedSignal: AbortSignal | undefined;
      let releasePurge!: () => void;
      const purgePending = new Promise<void>((resolve) => {
        releasePurge = resolve;
      });
      const privacyRetention = {
        purgeExpiredData: vi.fn(async (opts?: { signal?: AbortSignal }) => {
          receivedSignal = opts?.signal;
          await purgePending;
          return {
            rawAnswersPurged: 0,
            messagesDeleted: 0,
            aiRequestsDeleted: 0,
            aiContextRecordsDeleted: 0,
            outboxExpiredCount: 0,
            oldestRetainedTimestamp: null,
            purgeLagMs: 0,
            durationMs: 1,
            aborted: Boolean(opts?.signal?.aborted),
          };
        }),
      } as unknown as PrivacyRetentionService;
      const qr = {
        connect: vi.fn().mockResolvedValue(undefined),
        query: vi.fn().mockResolvedValue([{ locked: true }]),
        release: vi.fn().mockResolvedValue(undefined),
      };
      const database = {
        isInitialized: true,
        createQueryRunner: vi.fn(() => qr),
      } as unknown as DatabaseService;

      const scheduler = new MaintenanceSchedulerService(
        privacyRetention,
        { processOutboxBatch: vi.fn() } as unknown as ProviderCleanupService,
        database,
        database as any,
        {
          get: vi.fn((key: string) =>
            key === 'NODE_ENV' ? 'test' : undefined,
          ),
        } as unknown as ConfigService,
      );

      let started!: () => void;
      const purgeStarted = new Promise<void>((resolve) => {
        started = resolve;
      });
      (
        privacyRetention.purgeExpiredData as ReturnType<typeof vi.fn>
      ).mockImplementationOnce(async (opts?: { signal?: AbortSignal }) => {
        receivedSignal = opts?.signal;
        started();
        await purgePending;
        return {
          rawAnswersPurged: 0,
          messagesDeleted: 0,
          aiRequestsDeleted: 0,
          aiContextRecordsDeleted: 0,
          outboxExpiredCount: 0,
          oldestRetainedTimestamp: null,
          purgeLagMs: 0,
          durationMs: 1,
          aborted: Boolean(opts?.signal?.aborted),
        };
      });

      const runPromise = scheduler.runRetentionPurge();
      await purgeStarted;
      expect(receivedSignal?.aborted).toBe(false);

      const shutdownPromise = scheduler.beforeApplicationShutdown();
      expect(receivedSignal?.aborted).toBe(true);
      releasePurge();
      await Promise.all([runPromise, shutdownPromise]);
    });
  });

  describe('R37-025 — No duplicate ProfileController guards & O(1) batched queries', () => {
    it('relies on global APP_GUARD on ProfileController (zero duplicate @UseGuards metadata)', () => {
      const guards = Reflect.getMetadata(GUARDS_METADATA, ProfileController);
      expect(guards).toBeUndefined();
    });

    it('batches 100-skill ProfileService.patch() lookup in O(1) queries instead of 100-200 sequential queries', async () => {
      const skillNames = Array.from(
        { length: 100 },
        (_, i) => `Skill-${i + 1}`,
      );
      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('SELECT * FROM public.user_profiles')) {
          return [
            {
              user_id: 'user-1',
              current_role_title: 'Engineer',
              education: 'BSc',
              experience_level: 'junior',
              self_reported_skill_ids: [],
              existing_skills_none: false,
              updated_at: '2026-12-06T00:00:00Z',
            },
          ];
        }
        if (
          sql.includes('unnest($2::text[])') &&
          sql.includes('public.skills')
        ) {
          const inputNames = params?.[1] as string[];
          return inputNames.map((_, idx) => ({
            idx: idx + 1,
            id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
          }));
        }
        if (sql.includes('SELECT DISTINCT target_level')) return [];
        if (sql.includes('SELECT p.*,pr.learning_preference')) {
          return [
            {
              user_id: 'user-1',
              current_role_title: 'Engineer',
              education: 'BSc',
              experience_level: 'junior',
              self_reported_skill_ids: [],
              existing_skills_none: false,
              learning_preference: 'balanced',
              preferred_daily_hours: 2,
              timezone: 'Asia/Dhaka',
              timezone_detected: true,
              updated_at: '2026-12-06T00:00:00Z',
            },
          ];
        }
        return [];
      });

      const service = new ProfileService({
        transaction: vi.fn((_uid, op) => op({ query })),
      } as unknown as DatabaseService);

      await service.patch('user-1', {
        existing_skills: skillNames.map((name) => ({ name })),
      });

      const skillLookupQueries = query.mock.calls.filter(([sql]) =>
        String(sql).includes('unnest($2::text[])'),
      );
      expect(skillLookupQueries).toHaveLength(1);
      // Total DB queries for a 100-skill patch must stay <= 8 (down from 100-200+)
      expect(query.mock.calls.length).toBeLessThanOrEqual(8);
    });

    it('batches all 7 effective_feature_access checks in AuthService.meInTransaction() into 1 query', async () => {
      const dbQuery = vi.fn(async (sql: string) => {
        if (sql.includes('FROM public.users u')) {
          return [
            {
              id: '11111111-1111-4111-8111-111111111111',
              email: 'user@example.com',
              phone: null,
              status: 'active',
              verified_contact: true,
              role: 'USER',
              linked_providers: ['email'],
            },
          ];
        }
        if (sql.includes('FROM public.user_profiles p')) {
          return [
            {
              user_id: '11111111-1111-4111-8111-111111111111',
              has_confirmed_goal: true,
            },
          ];
        }
        if (sql.includes('effective_feature_access')) {
          return [
            { feature_key: 'roadmap_generator', enabled: true },
            { feature_key: 'daily_plan', enabled: true },
            { feature_key: 'quiz_practice', enabled: false },
            { feature_key: 'ai_practice_review', enabled: true },
            { feature_key: 'progress_tracking', enabled: true },
            { feature_key: 'ai_mentor', enabled: false },
            { feature_key: 'technology_update', enabled: true },
          ];
        }
        if (sql.includes('FROM public.roadmaps')) return [{ id: 'rm-1' }];
        return [];
      });

      const authService = new AuthService(
        {} as DatabaseService,
        { get: vi.fn() } as unknown as ConfigService,
        {} as AuthAbuseControl,
        {} as any,
      );

      const me = await authService.meInTransaction(
        { query: dbQuery } as any,
        '11111111-1111-4111-8111-111111111111',
      );

      const featureQueries = dbQuery.mock.calls.filter(([sql]) =>
        String(sql).includes('effective_feature_access'),
      );
      expect(featureQueries).toHaveLength(1);
      expect(String(featureQueries[0]?.[0])).toContain(
        'unnest($2::public.feature_key[])',
      );
      expect(me.effective_access).toEqual({
        roadmap_generator: true,
        daily_plan: true,
        quiz_practice: false,
        ai_practice_review: true,
        progress_tracking: true,
        ai_mentor: false,
        technology_update: true,
      });
    });
  });

  describe('R37-026 — Bounded queries & additive forward migration 028 indexes', () => {
    it('bounds ProgressService, EvidenceService, and TechnologyUpdateSchedulerService queries with SQL LIMITs', async () => {
      const progressQueries: string[] = [];
      const progressDb = {
        transaction: vi.fn(async (_uid, op) =>
          op({
            query: vi.fn(async (sql: string) => {
              progressQueries.push(sql);
              if (sql.includes('FROM public.skills')) {
                return [
                  {
                    id: '22222222-2222-4222-8222-222222222222',
                    canonical_name: 'SQL',
                  },
                ];
              }
              return [];
            }),
          }),
        ),
      } as unknown as DatabaseService;

      const progressService = new ProgressService(progressDb);
      await progressService.getProgress('11111111-1111-4111-8111-111111111111');
      await progressService.getSkillProgressDetail(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      );

      const evidenceListQueries = progressQueries.filter((sql) =>
        sql.includes('FROM public.learning_evidence'),
      );
      expect(evidenceListQueries.length).toBeGreaterThanOrEqual(2);
      for (const sql of evidenceListQueries) {
        expect(sql).toMatch(/\bLIMIT\s+\d+/i);
      }
      expect(evidenceListQueries[0]).toContain('ROW_NUMBER() OVER');

      const evidenceTxQuery = vi.fn<
        (sql: string, params?: unknown[]) => Promise<unknown>
      >(async (sql: string) => {
        if (sql.includes('INSERT INTO public.learning_evidence')) {
          return [{ id: '33333333-3333-4333-8333-333333333333' }];
        }
        if (sql.includes('FROM public.learning_evidence')) {
          return [
            {
              id: '33333333-3333-4333-8333-333333333333',
              source_type: 'quiz_attempt',
              source_id: '44444444-4444-4444-8444-444444444444',
              topic_id: '55555555-5555-4555-8555-555555555555',
              difficulty: 'basic',
              score_summary: { score_pct: 90 },
              performance_level: 'good',
              attempt_no: 1,
              occurred_at: '2026-12-06T00:00:00Z',
              total_evidence_count: 150,
            },
          ];
        }
        return [];
      });
      const evidenceService = new EvidenceService();
      await evidenceService.record({ query: evidenceTxQuery } as any, {
        user_id: '11111111-1111-4111-8111-111111111111',
        skill_id: '22222222-2222-4222-8222-222222222222',
        career_level: 'junior',
        topic_id: '55555555-5555-4555-8555-555555555555',
        source_type: 'quiz_attempt',
        source_id: '44444444-4444-4444-8444-444444444444',
        difficulty: 'basic',
        score_summary: { score_pct: 90 },
        performance_level: 'good',
        attempt_no: 1,
        occurred_at: '2026-12-06T00:00:00.000Z',
      });
      const evSelect = evidenceTxQuery.mock.calls.find(([sql]) =>
        String(sql).includes('FROM public.learning_evidence'),
      );
      expect(String(evSelect?.[0])).toMatch(/\bLIMIT\s+100\b/i);
      expect(String(evSelect?.[0])).toContain('COUNT(*) OVER ()');
      const spInsert = evidenceTxQuery.mock.calls.find(([sql]) =>
        String(sql).includes('INSERT INTO public.skill_progress'),
      );
      expect((spInsert?.[1] as unknown[])[6]).toBe(150);

      // TechnologyUpdateSchedulerService candidate selection is bounded
      const dsQuery = vi.fn().mockResolvedValue([]);
      const scheduler = new TechnologyUpdateSchedulerService(
        { query: dsQuery } as any,
        {} as any,
        {} as any,
        { get: vi.fn() } as unknown as ConfigService,
      );
      await scheduler.findEligibleCandidates();
      expect(String(dsQuery.mock.calls[0]?.[0])).toMatch(/\bLIMIT\s+\$1\b/i);
      expect(dsQuery.mock.calls[0]?.[1]).toEqual([500]);
    });

    it('defines all 6 additive R37-026 indexes in migration 028 with matching rollback and non-idx_ prefix', () => {
      const upSql = readFileSync(
        resolve(
          process.cwd(),
          '..',
          'supabase',
          'migrations',
          '028_r37_wave3_performance_indexes.sql',
        ),
        'utf8',
      );
      const downSql = readFileSync(
        resolve(
          process.cwd(),
          '..',
          'supabase',
          'rollbacks',
          '028_r37_wave3_performance_indexes_down.sql',
        ),
        'utf8',
      );

      const expectedIndexes = [
        'ix_messages_created_at',
        'ix_quiz_answers_created_at_raw',
        'ix_account_deletion_requests_cleanup_expires',
        'ix_ai_requests_preparing_locked_at',
        'ix_users_email_trgm',
        'ix_users_phone_trgm',
      ];
      for (const idx of expectedIndexes) {
        expect(upSql).toContain(idx);
        expect(downSql).toContain(idx);
      }
      // Must NOT use idx_ prefix (preserves frozen 001_schema.test.sql count=103 invariant)
      expect(upSql).not.toMatch(
        /CREATE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?idx_/i,
      );
      expect(upSql).toContain('extensions.gin_trgm_ops');
      expect(upSql).toContain("status = 'preparing'::public.job_status");
    });
  });
});
