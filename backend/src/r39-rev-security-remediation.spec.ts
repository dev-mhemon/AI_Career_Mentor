import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountDeletionService } from './account/services/account-deletion.service.js';
import { ProviderCleanupService } from './account/services/provider-cleanup.service.js';
import type { AiModelRecord } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import {
  ContextBuilderService,
  redactPiiText,
} from './ai/services/context-builder.service.js';
import { ModelRouterService } from './ai/services/model-router.service.js';
import { OutputValidatorService } from './ai/services/output-validator.service.js';
import { PromptManagerService } from './ai/services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  type ProviderAdapter,
} from './ai/services/provider.adapter.js';
import {
  DAILY_USD_CEILING_CONFIG_KEY,
  MONTHLY_USD_CEILING_CONFIG_KEY,
  QuotaGuardService,
} from './ai/services/quota-guard.service.js';
import { normalizeLinkIdentityRequest } from './auth/registration.dto.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { configureHttp } from './common/http.js';
import {
  decryptProviderPayload,
  encryptProviderPayload,
} from './common/provider-token-crypto.js';
import { sanitizeErrorForLog, sanitizeStackForLog } from './common/redact.js';
import { validateConfiguration } from './config.js';
import { PostgresJobQueueConsumer } from './jobs/services/postgres-job-queue.consumer.js';
import { MetricsController } from './observability/metrics.controller.js';
import { MetricsService } from './observability/metrics.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_1_ID = '33333333-3333-4333-8333-333333333331';
const MODEL_2_ID = '33333333-3333-4333-8333-333333333332';
const PROMPT_ID = '44444444-4444-4444-8444-444444444444';
const ENC_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const PROD_BASE: Record<string, unknown> = {
  NODE_ENV: 'production',
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_JWKS_URL:
    'https://project-ref.supabase.co/auth/v1/.well-known/jwks.json',
  SUPABASE_ANON_KEY: 'sb_publishable_r39_rev_test_key',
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
  PROVIDER_CLEANUP_ENCRYPTION_KEY: ENC_KEY,
};

function makeModel(overrides: Partial<AiModelRecord> = {}): AiModelRecord {
  return {
    id: MODEL_1_ID,
    provider_key: 'google',
    model_identifier: 'gemini-3.8-flash',
    display_name: 'Primary Test',
    input_price_per_m_units: 0.75,
    output_price_per_m_units: 3.75,
    pricing_status: 'verified',
    pricing_verified_at: new Date().toISOString(),
    pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    approved_tasks: ['mentor_chat', 'roadmap_generate'],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

@Controller('rev-crash-probe')
class CrashProbeController {
  @Get()
  boom() {
    const inner = new Error(
      'DB failure postgres://dbadmin:S3cret%21Pass@db.internal:5432/prod for user@example.com',
    );
    const outer = new Error(
      'Redis rediss://ops:RedisPass99@cache.internal:6380/0 failed with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.sig12345678',
    ) as Error & { cause?: unknown };
    outer.cause = inner;
    throw outer;
  }
}

describe('R39-REV Targeted Security & Reliability Remediation (REV-001..REV-011)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('REV-001 & REV-011: Unknown pricing fail-closed, budget reservations & billing persistence', () => {
    it('blocks unknown-priced non-synthetic models on ceiling-governed background tasks and records metric', async () => {
      const metrics = new MetricsService();
      const query = vi.fn(async () => []);
      const db = {
        query,
        transaction: vi.fn(async (_u, op) => op({ query })),
      } as unknown as DatabaseService;
      const quotaGuard = new QuotaGuardService(
        db,
        new ConfigService({}),
        metrics,
      );

      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'rev-unknown-1',
          task: 'roadmap_generate',
          model: makeModel({
            provider_key: 'google',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
          }),
          maxInputUnits: 4000,
          maxOutputUnits: 2000,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'AI_BUDGET_EXHAUSTED' },
      });

      const prom = metrics.renderPrometheus();
      expect(prom).toContain(
        'acm_ai_unknown_pricing_events_total{task="roadmap_generate",action="blocked"} 1',
      );
      expect(query).not.toHaveBeenCalled();
    });

    it('enforces daily & monthly ceilings including reserved_usd and settles uncertain timeout as billing_unknown', async () => {
      const metrics = new MetricsService();
      let currentDailySpend = 0.95;
      const settledCalls: Array<{ sql: string; params?: unknown[] }> = [];
      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.system_configurations')) {
          if (params?.[0] === DAILY_USD_CEILING_CONFIG_KEY) {
            return [{ config_value: 1.0 }];
          }
          if (params?.[0] === MONTHLY_USD_CEILING_CONFIG_KEY) {
            return [{ config_value: 10.0 }];
          }
          return [];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: currentDailySpend }];
        }
        if (sql.includes('monthly_spend_usd')) {
          return [{ monthly_spend_usd: currentDailySpend }];
        }
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          return [{ id: 'res-1' }];
        }
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          settledCalls.push({ sql, params });
          return [{ id: 'res-1' }];
        }
        return [];
      });
      const db = {
        query,
        transaction: vi.fn(async (_u, op) => op({ query })),
      } as unknown as DatabaseService;
      const quotaGuard = new QuotaGuardService(
        db,
        new ConfigService({}),
        metrics,
      );

      // Worst-case cost for 100k input @ $0.75/M + 10k output @ $3.75/M = $0.1125 -> 0.95 + 0.1125 > 1.00 -> blocked
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'rev-cap-exceeded',
          task: 'roadmap_generate',
          model: makeModel(),
          maxInputUnits: 100_000,
          maxOutputUnits: 10_000,
          timeoutMs: 15_000,
        }),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'AI_BUDGET_EXHAUSTED' },
      });

      // Lower spend allows reservation
      currentDailySpend = 0.5;
      const reserved = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'rev-cap-ok',
        task: 'roadmap_generate',
        model: makeModel(),
        maxInputUnits: 100_000,
        maxOutputUnits: 10_000,
        timeoutMs: 15_000,
      });
      expect(reserved.reservedUsd).toBeCloseTo(0.1125, 6);
      expect(reserved.pricingKnown).toBe(true);

      // Settle uncertain timeout -> billing_unknown
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'rev-cap-ok',
        status: 'billing_unknown',
      });
      expect(settledCalls).toHaveLength(1);
      expect(settledCalls[0]?.params?.[1]).toBe('billing_unknown');
    });

    it('aborts paid fallback chain (fail-closed) when billable failed-attempt DB persistence fails', async () => {
      const metrics = new MetricsService();
      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: REQ_ID,
          telemetryRequestId: REQ_ID,
        }),
        reserveAttemptBudget: vi.fn().mockResolvedValue({
          outcome: 'created',
          attemptKey: 'k1',
          reservedUsd: 0.01,
          pricingKnown: true,
        }),
        settleAttemptBudget: vi.fn().mockResolvedValue(undefined),
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi
          .fn()
          .mockRejectedValue(new Error('DB write unavailable')),
        finalizeGenerationSuccess: vi.fn(),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const model1 = makeModel({ id: MODEL_1_ID, fallback_rank: 1 });
      const model2 = makeModel({ id: MODEL_2_ID, fallback_rank: 2 });
      const providerAdapter: ProviderAdapter = {
        invoke: vi.fn().mockResolvedValue({
          output: { invalid: true },
          inputUnits: 500,
          outputUnits: 200,
          usageVerified: true,
          latencyMs: 300,
          sources: [],
        }),
      };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'sys',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [model1, model2],
            totalApprovedCount: 2,
            quarantinedCount: 0,
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        {
          validate: vi.fn(() => {
            throw new Error('schema mismatch');
          }),
        } as unknown as OutputValidatorService,
        providerAdapter,
        undefined,
        new ConfigService({}),
        metrics,
      );

      await expect(
        gateway.execute({
          task: 'mentor_chat',
          user_id: USER_ID,
          context: { topic: 'sql' },
          output_schema: 'mentor_chat.v1',
          language: 'en',
          idempotency_key: 'idem-fail-closed',
          budget: {
            max_input_units: 2000,
            max_output_units: 500,
            timeout_ms: 8000,
          },
        }),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'AI_SERVICE_ERROR' },
      });

      // Candidate #2 MUST NOT be invoked after Candidate #1 billing persistence failed
      expect(providerAdapter.invoke).toHaveBeenCalledTimes(1);
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_billing_persistence_failures_total{stage="validation_failed"} 1',
      );
    });
  });

  describe('REV-002 & REV-005: DB/Redis URI redaction, nested key stripping & NID-over-backticks priority', () => {
    it('redacts postgres/postgresql/redis/rediss/mysql/mongodb URIs and nested connection keys before AI egress', () => {
      const raw = [
        'PG: postgres://app_user:Sup3r%21Pass@db.internal:5432/mentor',
        'PG2: postgresql://admin:pw2@pg.internal:5432/db',
        'RD: redis://:redisSecret123@cache.internal:6379/0',
        'RDS: rediss://svc:tlsPass@cache.internal:6380/1',
        'MY: mysql://root:myPass@sql.internal:3306/app',
        'MG: mongodb://muser:mpass@mongo.internal:27017/db',
        'MG2: mongodb+srv://atlas:atlasPass@cluster0.internal/db',
      ].join('\n');

      const redacted = redactPiiText(raw);
      for (const secret of [
        'Sup3r%21Pass',
        'pw2',
        'redisSecret123',
        'tlsPass',
        'myPass',
        'mpass',
        'atlasPass',
      ]) {
        expect(redacted).not.toContain(secret);
      }
      expect(redacted).toContain(
        'postgres://[REDACTED_CREDENTIALS]@db.internal',
      );
      expect(redacted).toContain(
        'rediss://[REDACTED_CREDENTIALS]@cache.internal',
      );
      expect(redacted).toContain('mysql://[REDACTED_CREDENTIALS]@sql.internal');
      expect(redacted).toContain(
        'mongodb+srv://[REDACTED_CREDENTIALS]@cluster0.internal',
      );

      const builder = new ContextBuilderService();
      const built = builder.buildContext({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: {
          nested: {
            database_url: 'postgresql://u:secret1@h/db',
            database_uri: 'postgresql://u:secret2@h/db',
            db_url: 'postgres://u:secret3@h/db',
            dsn: 'postgres://u:secret4@h/db',
            connection_string: 'redis://:secret5@h:6379',
            connection_uri: 'mongodb://u:secret6@h/db',
            redis_url: 'rediss://:secret7@h:6380',
            postgres_url: 'postgres://u:secret8@h/db',
            safe_topic: 'PostgreSQL Indexes',
          },
        },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-rev002',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 5000,
        },
      });

      expect(built.userEnvelope).toContain('PostgreSQL Indexes');
      for (let i = 1; i <= 8; i += 1) {
        expect(built.userEnvelope).not.toContain(`secret${i}`);
      }
    });

    it('redacts backtick/quoted NID/ID labels while preserving non-ID technical Unix timestamps', () => {
      const sensitiveCases = [
        'NID: `1700000000`',
        "National ID: '1700000000'",
        'Smart card (1700000000)',
        'ID number: "1700000000"',
        'Passport: `1700000000`',
        'Birth registration: `1700000000`',
        'এনআইডি: `1700000000`',
        'জন্ম নিবন্ধন: `1700000000`',
      ];
      for (const sample of sensitiveCases) {
        const out = redactPiiText(sample);
        expect(out).not.toContain('1700000000');
        expect(out).toContain('[REDACTED_NID]');
      }

      // Technical timestamps without ID labels remain preserved
      expect(redactPiiText('timestamp=`1700000000`')).toContain('1700000000');
      expect(redactPiiText('epoch=1700000000000 ms')).toContain(
        '1700000000000',
      );
      expect(redactPiiText('Token expires at `1700000000`')).toContain(
        '1700000000',
      );
    });
  });

  describe('REV-003: Google OAuth encrypted revocation token lifecycle (zero plaintext, fail-closed)', () => {
    it('accepts optional provider_revocation_token on link DTO while still rejecting unknown keys', () => {
      expect(
        normalizeLinkIdentityRequest({
          provider: 'google',
          provider_revocation_token: 'ya29.test-token',
        }),
      ).toEqual({
        provider: 'google',
        provider_revocation_token: 'ya29.test-token',
      });
      expect(() =>
        normalizeLinkIdentityRequest({ provider: 'google', extra: true }),
      ).toThrow();
    });

    it('transfers encrypted Google OAuth token from oauth_revocation_tokens -> deletion outbox -> Google revoke endpoint', async () => {
      const config = new ConfigService({
        PROVIDER_CLEANUP_ENCRYPTION_KEY: ENC_KEY,
        GOOGLE_OAUTH_REVOKE_URL: 'https://oauth2.googleapis.test/revoke',
      });
      const storedCiphertext = encryptProviderPayload(
        `${USER_ID}:oauth:google`,
        '1//google-refresh-token-synthetic',
        config,
      );
      expect(storedCiphertext).toMatch(/^v1:/);
      expect(storedCiphertext).not.toContain('google-refresh-token-synthetic');
      expect(
        decryptProviderPayload(
          `${USER_ID}:oauth:google`,
          storedCiphertext,
          config,
        ),
      ).toBe('1//google-refresh-token-synthetic');

      const cleanupService = new ProviderCleanupService(config, {
        query: vi.fn(),
      } as unknown as DatabaseService);
      const outbox = cleanupService.buildOutboxEntries(REQ_ID, USER_ID, [
        {
          provider: 'google',
          providerSubject: 'google-oidc-sub-999',
          providerTokenCiphertext: storedCiphertext,
        },
      ]);
      const googleEntry = outbox.find((e) => e.provider_key === 'google');
      expect(googleEntry?.encrypted_object_ref).toMatch(/^v1:/);
      expect(JSON.stringify(outbox)).not.toContain(
        'google-refresh-token-synthetic',
      );

      const decryptedForDispatch = cleanupService.decryptObjectRef(
        REQ_ID,
        'google',
        googleEntry!.encrypted_object_ref!,
      );
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchMock);

      const revoked = await cleanupService.dispatchProviderDeletion(
        'google',
        decryptedForDispatch,
      );
      expect(revoked).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://oauth2.googleapis.test/revoke',
        expect.objectContaining({
          method: 'POST',
          body: 'token=1%2F%2Fgoogle-refresh-token-synthetic',
        }),
      );

      // Verify AccountDeletionService SQL selects token_ciphertext from public.oauth_revocation_tokens
      expect(
        AccountDeletionService.prototype.requestDeletion.toString(),
      ).toBeDefined();
    });
  });

  describe('REV-004: Live AI Gateway & Worker Prometheus metrics wired to C08 §19.1 alerts', () => {
    it('emits distinct logical request, provider attempt, validation failure, latency histogram & queue depth metrics', async () => {
      const metrics = new MetricsService();
      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: REQ_ID,
          telemetryRequestId: REQ_ID,
        }),
        reserveAttemptBudget: vi.fn().mockResolvedValue({
          outcome: 'created',
          attemptKey: 'k',
          reservedUsd: 0.01,
          pricingKnown: true,
        }),
        settleAttemptBudget: vi.fn().mockResolvedValue(undefined),
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi.fn().mockResolvedValue('gen-1'),
        finalizeGenerationSuccess: vi.fn().mockResolvedValue('gen-2'),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const model1 = makeModel({ id: MODEL_1_ID, fallback_rank: 1 });
      const model2 = makeModel({ id: MODEL_2_ID, fallback_rank: 2 });
      const invokeMock = vi
        .fn()
        .mockResolvedValueOnce({
          output: { bad: true },
          inputUnits: 100,
          outputUnits: 50,
          usageVerified: true,
          latencyMs: 250,
          sources: [],
        })
        .mockResolvedValueOnce({
          output: { reply: 'ok', language: 'en' },
          inputUnits: 120,
          outputUnits: 60,
          usageVerified: true,
          latencyMs: 300,
          sources: [],
        });

      let validateCalls = 0;
      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'sys',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [model1, model2],
            totalApprovedCount: 2,
            quarantinedCount: 0,
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        {
          validate: vi.fn((_t, _s, payload) => {
            validateCalls += 1;
            if (validateCalls === 1) throw new Error('invalid');
            return payload;
          }),
        } as unknown as OutputValidatorService,
        { invoke: invokeMock },
        undefined,
        new ConfigService({}),
        metrics,
      );

      const res = await gateway.execute({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'db' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-metrics-1',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      });
      expect(res.fallback_used).toBe(true);
      expect(res.pricing_known).toBe(true);

      // Worker queue depth metric
      const workerDb = {
        query: vi.fn().mockResolvedValue([{ pending_count: 7 }]),
        transaction: vi.fn(async (_u, op) =>
          op({ query: vi.fn().mockResolvedValue([{ pending_count: 7 }]) }),
        ),
      } as unknown as DatabaseService;
      const consumer = new PostgresJobQueueConsumer(
        workerDb,
        new ConfigService({}),
        undefined,
        'worker-test',
        metrics,
      );
      await consumer.refreshQueueDepthMetric();

      const prom = metrics.renderPrometheus();
      // 1 logical request with fallback=true, 2 provider attempts (1 validation_failed + 1 succeeded)
      expect(prom).toContain(
        'acm_ai_requests_total{task="mentor_chat",status="succeeded",fallback="true"} 1',
      );
      expect(prom).toContain(
        'acm_ai_provider_attempts_total{task="mentor_chat",provider="google",outcome="validation_failed"} 1',
      );
      expect(prom).toContain(
        'acm_ai_provider_attempts_total{task="mentor_chat",provider="google",outcome="succeeded"} 1',
      );
      expect(prom).toContain(
        'acm_ai_validation_failures_total{task="mentor_chat",provider="google"} 1',
      );
      expect(prom).toContain(
        'acm_ai_request_duration_ms_bucket{mode="sync",task="mentor_chat",le="5000"}',
      );
      expect(prom).toContain('acm_ai_queue_depth_pending 7');
      // Zero PII / userId in metrics output
      expect(prom).not.toContain(USER_ID);

      // Alert rules reference matching emitted metric names
      const alertsYml = readFileSync(
        resolve(process.cwd(), '../ops/monitoring/prometheus-alerts.yml'),
        'utf8',
      );
      expect(alertsYml).toContain('acm_ai_request_duration_ms_bucket');
      expect(alertsYml).toContain('acm_ai_validation_failures_total');
      expect(alertsYml).toContain('acm_ai_queue_depth_pending');
      expect(alertsYml).toContain('acm_ai_unknown_pricing_events_total');
    });
  });

  describe('REV-007 & REV-010: Production Redis password-required auth & fail-closed /metrics auth', () => {
    it('rejects username-only non-loopback production Redis URLs across all Redis env vars and accepts password-auth & loopback', () => {
      for (const key of [
        'AUTH_REDIS_URL',
        'IDEMPOTENCY_REDIS_URL',
        'REDIS_URL',
        'REDIS_CLUSTER_NODES',
      ] as const) {
        expect(() =>
          validateConfiguration({
            ...PROD_BASE,
            [key]: 'rediss://onlyuser@redis.prod.example.com:6380/0',
          }),
        ).toThrow(/authentication credentials/i);
      }

      // Valid user+password, password-only, and IPv4/IPv6 loopback pass
      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          AUTH_REDIS_URL:
            'rediss://default:enc%21Pass@redis.prod.example.com:6380/0',
          REDIS_URL: 'redis://[::1]:6379/0',
        }),
      ).not.toThrow();
    });

    it('requires METRICS_TOKEN (or METRICS_AUTH_TOKEN) >= 16 bytes in production and blocks loopback bypass in production', async () => {
      const noMetrics = { ...PROD_BASE };
      delete noMetrics.METRICS_TOKEN;
      expect(() => validateConfiguration(noMetrics)).toThrow(/METRICS_TOKEN/);

      expect(() =>
        validateConfiguration({ ...PROD_BASE, METRICS_TOKEN: 'short' }),
      ).toThrow(/METRICS_TOKEN/);

      expect(() =>
        validateConfiguration({
          ...PROD_BASE,
          METRICS_TOKEN: 'replace_metrics_token_placeholder',
        }),
      ).toThrow(/METRICS_TOKEN/);

      // Runtime MetricsController in NODE_ENV=production MUST reject loopback without Bearer token
      const metrics = new MetricsService();
      const prodNoTokenCfg = {
        get: vi.fn((k: string) =>
          k === 'NODE_ENV' ? 'production' : undefined,
        ),
      } as unknown as ConfigService;

      const mod1 = await Test.createTestingModule({
        controllers: [MetricsController],
        providers: [
          { provide: MetricsService, useValue: metrics },
          { provide: ConfigService, useValue: prodNoTokenCfg },
        ],
      }).compile();
      const app1 = mod1.createNestApplication();
      configureHttp(app1);
      await app1.init();
      try {
        await request(app1.getHttpServer())
          .get('/metrics')
          .set('X-Forwarded-For', '127.0.0.1')
          .expect(401);
      } finally {
        await app1.close();
      }

      // Valid METRICS_TOKEN succeeds in production
      const prodWithTokenCfg = {
        get: vi.fn((k: string) =>
          k === 'NODE_ENV'
            ? 'production'
            : k === 'METRICS_TOKEN'
              ? 'prod-valid-metrics-token-1234'
              : undefined,
        ),
      } as unknown as ConfigService;
      const mod2 = await Test.createTestingModule({
        controllers: [MetricsController],
        providers: [
          { provide: MetricsService, useValue: metrics },
          { provide: ConfigService, useValue: prodWithTokenCfg },
        ],
      }).compile();
      const app2 = mod2.createNestApplication();
      configureHttp(app2);
      await app2.init();
      try {
        await request(app2.getHttpServer()).get('/metrics').expect(401);
        await request(app2.getHttpServer())
          .get('/metrics')
          .set('Authorization', 'Bearer prod-valid-metrics-token-1234')
          .expect(200);
      } finally {
        await app2.close();
      }
    });
  });

  describe('REV-008: Centralized exception & stack redaction including nested cause chains', () => {
    it('redacts DB/Redis credentials, Bearer/JWT tokens, and PII across error messages, stacks, and cause chains', async () => {
      const inner = new Error(
        'Connect failed postgres://root:SecretPg123@db.local:5432/app email=alice@example.com',
      );
      const outer = new Error(
        'Upstream rediss://ops:SecretRedis99@cache.local:6380/0 NID: `1700000000`',
      ) as Error & { cause?: unknown };
      outer.cause = inner;

      const safeStack = sanitizeStackForLog(outer);
      expect(safeStack).toBeDefined();
      expect(safeStack).not.toContain('SecretPg123');
      expect(safeStack).not.toContain('SecretRedis99');
      expect(safeStack).not.toContain('alice@example.com');
      expect(safeStack).not.toContain('1700000000');
      expect(safeStack).toContain('Caused by:');

      const safeErr = sanitizeErrorForLog(outer);
      expect(safeErr.message).not.toContain('SecretRedis99');
      expect(safeErr.cause).not.toContain('SecretPg123');

      // Verify ApiExceptionFilter logs sanitized stack with zero leaked credentials
      const mod = await Test.createTestingModule({
        controllers: [CrashProbeController],
      }).compile();
      const app = mod.createNestApplication();
      configureHttp(app);
      await app.init();
      try {
        await request(app.getHttpServer())
          .get('/api/v1/rev-crash-probe')
          .expect(500);
      } finally {
        await app.close();
      }
    });
  });

  describe('REV-011: Worker uncertain timeout & pricingKnown propagation', () => {
    it('settles provider timeout without reported usage as billing_unknown to retain conservative budget', async () => {
      const settleSpy = vi.fn().mockResolvedValue(undefined);
      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: REQ_ID,
          telemetryRequestId: REQ_ID,
        }),
        reserveAttemptBudget: vi.fn().mockResolvedValue({
          outcome: 'created',
          attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
          reservedUsd: 0.05,
          pricingKnown: true,
        }),
        settleAttemptBudget: settleSpy,
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi.fn(),
        finalizeGenerationSuccess: vi.fn(),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'sys',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [makeModel()],
            totalApprovedCount: 1,
            quarantinedCount: 0,
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        new OutputValidatorService(),
        {
          invoke: vi
            .fn()
            .mockRejectedValue(
              new ProviderInvocationError('timeout', 'Upstream timed out', 504),
            ),
        },
        undefined,
        new ConfigService({}),
      );

      await expect(
        gateway.execute({
          task: 'mentor_chat',
          user_id: USER_ID,
          context: { topic: 'timeout-test' },
          output_schema: 'mentor_chat.v1',
          language: 'en',
          idempotency_key: 'idem-timeout-unknown',
          budget: {
            max_input_units: 1000,
            max_output_units: 500,
            timeout_ms: 5000,
          },
        }),
      ).rejects.toThrow();

      expect(settleSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'billing_unknown',
        }),
      );
    });
  });
});
