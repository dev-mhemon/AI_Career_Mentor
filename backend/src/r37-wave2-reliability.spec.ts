const mockGenerateText = vi.hoisted(() => vi.fn());
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: mockGenerateText,
  };
});

import { Logger } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import { OutputValidatorService } from './ai/services/output-validator.service.js';
import { ContextBuilderService } from './ai/services/context-builder.service.js';
import { VercelAiProviderAdapter } from './ai/services/vercel-ai.adapter.js';
import { MaintenanceSchedulerService } from './account/services/maintenance-scheduler.service.js';
import { TechnologyUpdateSchedulerService } from './technology-update/services/technology-update-scheduler.service.js';
import { AccountDeletionService } from './account/services/account-deletion.service.js';
import { PostgresJobQueueConsumer } from './jobs/services/postgres-job-queue.consumer.js';
import { JobReaperService } from './jobs/services/job-reaper.service.js';
import { AuthAbuseControl } from './auth/abuse-control/abuse-control.service.js';
import { ApiExceptionFilter } from './common/http.js';
import { AuthService } from './auth/services/auth.service.js';

describe('R37 Wave 2 Reliability, Data Integrity & AI Core Remediation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('R37-005 & R37-006 — AI validation failover and async timeout budgets', () => {
    const makeModel = (id: string, identifier: string, rank: number) => ({
      id,
      provider_key: 'google' as const,
      model_identifier: identifier,
      fallback_rank: rank,
      is_active: true,
      max_context_tokens: 128_000,
    });

    it('R37-005: fails over to secondary candidate on validation failure without marking primary healthy', async () => {
      const primary = makeModel('m-1', 'gemini-primary', 1);
      const secondary = makeModel('m-2', 'gemini-secondary', 2);
      const circuitBreaker = new CircuitBreakerService();
      const recordSuccessSpy = vi.spyOn(circuitBreaker, 'recordSuccess');

      const invoke = vi
        .fn()
        .mockResolvedValueOnce({
          output: { invalid: true },
          inputUnits: 100,
          outputUnits: 50,
          latencyMs: 120,
        })
        .mockResolvedValueOnce({
          output: {
            content: 'Valid response from secondary.',
            language: 'en',
            safety_mode: false,
            learning_claim_recorded: false,
          },
          inputUnits: 110,
          outputUnits: 60,
          latencyMs: 150,
        });

      const gateway = new AiGatewayService(
        {
          reserveUserQuota: vi.fn().mockResolvedValue({
            reservationId: 'res-1',
            telemetryRequestId: '11111111-1111-4111-8111-111111111111',
          }),
          touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
          finalizeGenerationSuccess: vi.fn().mockResolvedValue(undefined),
          finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
          settleFailedReservation: vi.fn().mockResolvedValue(undefined),
        } as any,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: 'pv-1',
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'System prompt',
            templateHash: 'hash',
          }),
        } as any,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [primary, secondary],
            quarantinedCount: 0,
            eligibleModelIds: [primary.id, secondary.id],
          }),
        } as any,
        circuitBreaker,
        new OutputValidatorService(),
        { invoke } as any,
        { assertEligible: vi.fn().mockResolvedValue(undefined) } as any,
        {
          get: (k: string) =>
            k === 'AI_EXECUTION_MODE' ? 'synthetic' : undefined,
        } as any,
      );

      const res = await gateway.execute<{ content: string }>({
        request_id: '11111111-1111-4111-8111-111111111111',
        task: 'mentor_chat',
        user_id: '22222222-2222-4222-8222-222222222222',
        language: 'en',
        output_schema: 'mentor_chat.v1',
        idempotency_key: '33333333-3333-4333-8333-333333333333',
        context: {},
        untrusted_inputs: ['Hello'],
        budget: {
          max_input_units: 2000,
          max_output_units: 800,
          timeout_ms: 10_000,
        },
      });

      expect(invoke).toHaveBeenCalledTimes(2);
      expect(res.model_id).toBe(secondary.id);
      expect(res.fallback_used).toBe(true);
      expect(res.output?.content).toBe('Valid response from secondary.');
      expect(recordSuccessSpy).toHaveBeenCalledTimes(1);
      expect(recordSuccessSpy).toHaveBeenCalledWith(
        secondary.id,
        null,
        expect.any(Number),
      );
    });

    it('R37-006: preserves 60s and 90s async budgets without 10s primary cap or 30s adapter cap', async () => {
      const primary = makeModel('m-1', 'gemini-primary', 1);
      const secondary = makeModel('m-2', 'gemini-secondary', 2);
      const tertiary = makeModel('m-3', 'gemini-tertiary', 3);
      const observedTimeouts: number[] = [];

      const invoke = vi
        .fn()
        .mockImplementation(async (req: { timeoutMs: number }) => {
          observedTimeouts.push(req.timeoutMs);
          return {
            output: {
              content: 'Async ok',
              language: 'en',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 100,
            outputUnits: 50,
            latencyMs: 50,
          };
        });

      const gateway = new AiGatewayService(
        {
          reserveUserQuota: vi.fn().mockResolvedValue({
            reservationId: 'res-1',
            telemetryRequestId: '11111111-1111-4111-8111-111111111111',
          }),
          touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
          finalizeGenerationSuccess: vi.fn().mockResolvedValue(undefined),
          finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
          settleFailedReservation: vi.fn().mockResolvedValue(undefined),
        } as any,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: 'pv-1',
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'System prompt',
            templateHash: 'hash',
          }),
        } as any,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [primary, secondary, tertiary],
            quarantinedCount: 0,
            eligibleModelIds: [primary.id, secondary.id, tertiary.id],
          }),
        } as any,
        new CircuitBreakerService(),
        new OutputValidatorService(),
        { invoke } as any,
        { assertEligible: vi.fn().mockResolvedValue(undefined) } as any,
        {
          get: (k: string) =>
            k === 'AI_EXECUTION_MODE' ? 'synthetic' : undefined,
        } as any,
      );

      for (const budgetMs of [60_000, 90_000]) {
        await gateway.execute({
          request_id: '11111111-1111-4111-8111-111111111111',
          task: 'mentor_chat',
          user_id: '22222222-2222-4222-8222-222222222222',
          language: 'en',
          output_schema: 'mentor_chat.v1',
          idempotency_key: '33333333-3333-4333-8333-333333333333',
          context: {},
          untrusted_inputs: ['Hello'],
          budget: {
            max_input_units: 2000,
            max_output_units: 800,
            timeout_ms: budgetMs,
          },
        });
      }

      expect(observedTimeouts[0]).toBeGreaterThanOrEqual(35_000);
      expect(observedTimeouts[1]).toBeGreaterThanOrEqual(53_000);

      // Verify VercelAiProviderAdapter does NOT clamp 60s/90s down to 30s defaultTimeoutMs
      vi.useFakeTimers();
      let capturedAbortedAtMs: number | null = null;
      const start = Date.now();
      mockGenerateText.mockImplementationOnce(
        async (args: { abortSignal?: AbortSignal }) => {
          return await new Promise((_resolve, reject) => {
            args.abortSignal?.addEventListener('abort', () => {
              capturedAbortedAtMs = Date.now() - start;
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        },
      );
      const adapter = new VercelAiProviderAdapter({
        apiKey: 'test-key',
        defaultTimeoutMs: 30_000,
        allowedMode: 'real_user',
      });

      const promise = adapter
        .invoke({
          requestId: 'req-1',
          model: {
            ...primary,
            model_identifier: 'gemini-2.5-flash',
            real_user_data_approved: true,
          } as any,
          task: 'roadmap_generate',
          language: 'en',
          systemPrompt: 'sys',
          userEnvelope: 'env',
          outputSchemaId: 'roadmap.v1',
          maxOutputUnits: 2000,
          timeoutMs: 60_000,
          mode: 'real_user',
        })
        .catch((e) => e);

      await vi.advanceTimersByTimeAsync(35_000);
      expect(capturedAbortedAtMs).toBeNull(); // Still running past 30s!
      await vi.advanceTimersByTimeAsync(25_000);
      const err = await promise;
      expect(capturedAbortedAtMs).toBe(60_000);
      expect(err).toMatchObject({ kind: 'timeout' });
    });
  });

  describe('R37-007 & R37-008 — Direct session advisory locks & direct DB TLS', () => {
    it('R37-007: MaintenanceSchedulerService fails closed on transaction pooling without DATABASE_DIRECT_URL and uses direct URL when provided', async () => {
      const pooledConfig = {
        get: (k: string) => {
          if (k === 'MAINTENANCE_SCHEDULER_ENABLED') return 'true';
          if (k === 'DB_POOL_MODE') return 'transaction';
          if (k === 'DB_PORT') return '6543';
          return undefined;
        },
      } as unknown as ConfigService;

      const pooledScheduler = new MaintenanceSchedulerService(
        { purgeExpiredData: vi.fn() } as any,
        { processOutboxBatch: vi.fn() } as any,
        { createQueryRunner: vi.fn() } as any,
        { createQueryRunner: vi.fn() } as any,
        pooledConfig,
      );

      expect(() => pooledScheduler.onApplicationBootstrap()).toThrow(
        /DATABASE_DIRECT_URL/i,
      );

      const directConfig = {
        get: (k: string) => {
          if (k === 'NODE_ENV') return 'production';
          if (k === 'MAINTENANCE_SCHEDULER_ENABLED') return 'true';
          if (k === 'DB_POOL_MODE') return 'transaction';
          if (k === 'DATABASE_DIRECT_URL')
            return 'postgres://user:pass@db.example.com:5432/postgres';
          return undefined;
        },
      } as unknown as ConfigService;

      const directScheduler = new MaintenanceSchedulerService(
        { purgeExpiredData: vi.fn() } as any,
        { processOutboxBatch: vi.fn() } as any,
        {} as any,
        undefined,
        directConfig,
      );
      const opts = (directScheduler as any).buildDirectLockDataSourceOptions(
        'postgres://user:pass@db.example.com:5432/postgres',
      );
      expect(opts.ssl).toEqual({ rejectUnauthorized: true });
      expect(opts.extra.statement_timeout).toBeGreaterThan(0);
      expect(opts.extra.connectionTimeoutMillis).toBeGreaterThan(0);
    });

    it('R37-008: TechnologyUpdateSchedulerService direct DataSource applies production TLS and bounded timeouts', () => {
      const prodConfig = {
        get: (k: string) => {
          if (k === 'NODE_ENV') return 'production';
          if (k === 'DB_SSL') return 'true';
          if (k === 'DB_STATEMENT_TIMEOUT_MS') return '15000';
          if (k === 'DB_CONNECTION_TIMEOUT_MS') return '5000';
          if (k === 'DB_POOL_IDLE_TIMEOUT_MS') return '30000';
          return undefined;
        },
      } as unknown as ConfigService;

      const scheduler = new TechnologyUpdateSchedulerService(
        {} as unknown as DataSource,
        {} as any,
        {} as any,
        prodConfig,
      );
      const opts = (scheduler as any).buildDirectDataSourceOptions(
        'postgres://user:pass@db.example.com:5432/postgres',
      );
      expect(opts.ssl).toEqual({ rejectUnauthorized: true });
      expect(opts.extra).toMatchObject({
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        statement_timeout: 15_000,
      });
      expect(opts.synchronize).toBe(false);
      expect(opts.migrationsRun).toBe(false);
    });
  });

  describe('R37-009 — AccountDeletionService Redis H-IDEM & zero Redis I/O inside PG write tx', () => {
    it('delegates Idempotency-Key to Redis IdempotencyService and fails closed if unavailable', async () => {
      const userId = '11111111-1111-4111-8111-111111111111';
      const idemKey = '22222222-2222-4222-8222-222222222222';
      const serviceWithoutIdem = new AccountDeletionService(
        { query: vi.fn() } as any,
        { mintReceipt: vi.fn() } as any,
        { verifyReauthentication: vi.fn() } as any,
      );

      await expect(
        serviceWithoutIdem.requestDeletion(
          userId,
          { confirmation: 'DELETE', password: 'Password!123' },
          idemKey,
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });

      const cachedResponse = {
        id: '33333333-3333-4333-8333-333333333333',
        status: 'completed' as const,
        requested_at: '2026-12-04T00:00:00.000Z',
        completed_at: '2026-12-04T00:00:01.000Z',
        provider_deletion_requested: false,
        deletion_receipt: 'signed-receipt',
        receipt_expires_at: '2026-12-05T00:00:01.000Z',
      };
      const execute = vi.fn().mockResolvedValue({
        replayed: true,
        statusCode: 202,
        responseBody: cachedResponse,
      });

      const serviceWithIdem = new AccountDeletionService(
        { query: vi.fn() } as any,
        { mintReceipt: vi.fn() } as any,
        { verifyReauthentication: vi.fn() } as any,
        undefined,
        undefined,
        undefined,
        { execute } as any,
      );

      const res = await serviceWithIdem.requestDeletion(
        userId,
        { confirmation: 'DELETE', password: 'Password!123' },
        idemKey,
      );
      expect(res).toEqual(cachedResponse);
      expect(execute).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          idempotencyKey: idemKey,
          method: 'POST',
          route: '/api/v1/account/deletion-requests',
        }),
        expect.any(Function),
      );
      // Verify raw password is NOT sent to Redis idempotency body
      expect(JSON.stringify(execute.mock.calls[0][0].body)).not.toContain(
        'Password!123',
      );
    });
  });

  describe('R37-010 — Graceful shutdown drain for PostgresJobQueueConsumer & JobReaperService', () => {
    it('awaits in-flight poll and reaper runs during shutdown and stops further ticks', async () => {
      let resolvePoll!: () => void;
      let resolveReap!: () => void;

      const consumer = new PostgresJobQueueConsumer({
        transaction: vi.fn(),
        query: vi.fn(),
      } as any);
      (consumer as any).activePollPromise = new Promise<void>((r) => {
        resolvePoll = r;
      });

      let consumerDone = false;
      const consumerShutdown = consumer.shutdown(5_000).then(() => {
        consumerDone = true;
      });
      await Promise.resolve();
      expect(consumerDone).toBe(false);
      expect(consumer.isReady()).toBe(false);
      resolvePoll();
      await consumerShutdown;
      expect(consumerDone).toBe(true);

      const reaper = new JobReaperService({
        transaction: vi.fn(),
        query: vi.fn(),
      } as any);
      (reaper as any).activeReapPromise = new Promise<void>((r) => {
        resolveReap = r;
      });
      let reaperDone = false;
      const reaperShutdown = reaper.shutdown(5_000).then(() => {
        reaperDone = true;
      });
      await Promise.resolve();
      expect(reaperDone).toBe(false);
      resolveReap();
      await reaperShutdown;
      expect(reaperDone).toBe(true);
    });
  });

  describe('R37-011 — AuthAbuseControl identity-safe client & connecting promise retirement', () => {
    it('clears connecting promise when retiring a failed/timed-out client', () => {
      const abuse = new AuthAbuseControl(undefined);
      const fakeClient = { isOpen: true, destroy: vi.fn() };
      const pending = new Promise(() => undefined);
      (abuse as any).client = fakeClient;
      (abuse as any).connecting = pending;

      (abuse as any).retireClient(fakeClient);
      expect(fakeClient.destroy).toHaveBeenCalledTimes(1);
      expect((abuse as any).client).toBeUndefined();
      expect((abuse as any).connecting).toBeUndefined();
    });
  });

  describe('R37-012 — ApiExceptionFilter sanitized structured 500 logging', () => {
    it('logs requestId, method, safe route, errorName and redacted stack without leaking secrets', () => {
      const filter = new ApiExceptionFilter();
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const status = vi.fn().mockReturnThis();
      const json = vi.fn().mockReturnThis();
      const response = {
        getHeader: vi.fn().mockReturnValue('req-uuid-1234'),
        setHeader: vi.fn(),
        status,
        json,
      };
      const request = {
        method: 'POST',
        path: '/api/v1/roadmaps',
        route: { path: '/api/v1/roadmaps' },
        originalUrl: '/api/v1/roadmaps?token=secret-query-token',
      };
      const host = {
        switchToHttp: () => ({
          getRequest: () => request,
          getResponse: () => response,
        }),
      } as unknown as ArgumentsHost;

      const err = new Error(
        'DB failure Bearer eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxIn0.sig password=TopSecret123',
      );
      filter.catch(err, host);

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged).toContain('req-uuid-1234');
      expect(logged).toContain('/api/v1/roadmaps');
      expect(logged).not.toContain('secret-query-token');
      expect(logged).not.toContain('TopSecret123');
      expect(logged).not.toContain('eyJhbGciOiJFUzI1NiJ9');
      expect(status).toHaveBeenCalledWith(500);
    });
  });

  describe('R37-013 — AuthService bounded TTL/LRU oauthSessionProviders cache', () => {
    it('enforces max capacity eviction, TTL expiry, and logout cleanup', async () => {
      const authService = new AuthService(
        {} as any,
        { getOrThrow: vi.fn() } as any,
        {} as any,
        { revokeSession: vi.fn().mockResolvedValue(true) } as any,
      );
      (authService as any).oauthSessionProviderMaxEntries = 3;
      (authService as any).oauthSessionProviderTtlMs = 1_000;

      const t0 = 10_000;
      (authService as any).setOAuthSessionProvider('s1', 'google', t0);
      (authService as any).setOAuthSessionProvider('s2', 'facebook', t0);
      (authService as any).setOAuthSessionProvider('s3', 'google', t0);
      // Touch s1 so s2 becomes least recently used
      expect((authService as any).getOAuthSessionProvider('s1', t0 + 10)).toBe(
        'google',
      );
      // Adding s4 evicts s2
      (authService as any).setOAuthSessionProvider('s4', 'facebook', t0 + 20);
      expect((authService as any).oauthSessionProviders.size).toBe(3);
      expect(
        (authService as any).getOAuthSessionProvider('s2', t0 + 30),
      ).toBeUndefined();
      expect((authService as any).getOAuthSessionProvider('s1', t0 + 30)).toBe(
        'google',
      );

      // Logout deletes entry
      await authService.logout({ sub: 'u1', sessionId: 's1' });
      expect(
        (authService as any).getOAuthSessionProvider('s1', t0 + 40),
      ).toBeUndefined();

      // Expiry prunes remaining entries after TTL
      expect(
        (authService as any).getOAuthSessionProvider('s3', t0 + 2_000),
      ).toBeUndefined();
    });
  });
});
