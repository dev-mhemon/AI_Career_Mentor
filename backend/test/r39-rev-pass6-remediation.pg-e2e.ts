/**
 * R39-REV Pass-6 — Real PostgreSQL 17 Production-Path Concurrency, C08 Exemption,
 * Rollback Preservation (Cases A–E), and Real `pg_stat_activity` + `pg_locks` Lock-Wait Evidence.
 *
 * - Exercises the ACTUAL production `DatabaseService`, `QuotaGuardService`, `ModelRouterService`,
 *   `CircuitBreakerService`, `ContextBuilderService`, `AiGatewayService`, and `MetricsService`
 *   against disposable PostgreSQL 17 (`migrations 000..030`).
 * - Mocks ONLY the external `ProviderAdapter` boundary ($0.00 USD external spend).
 * - Does NOT reimplement budget admission predicates in handwritten test SQL.
 * - Does NOT rely on timers alone for lock-wait proof: captures real PostgreSQL `pg_stat_activity`,
 *   `pg_locks`, and `pg_blocking_pids()` evidence across independent DB sessions and fails if the
 *   expected `AccessExclusiveLock` wait is never observed.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { AiModelRecord } from '../src/ai/ai.types.js';
import { AiGatewayService } from '../src/ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from '../src/ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from '../src/ai/services/context-builder.service.js';
import { ModelRouterService } from '../src/ai/services/model-router.service.js';
import type { OutputValidatorService } from '../src/ai/services/output-validator.service.js';
import type { PromptManagerService } from '../src/ai/services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  type ProviderAdapter,
} from '../src/ai/services/provider.adapter.js';
import {
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  QuotaGuardService,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  type TrustedPricingRegistry,
} from '../src/ai/services/quota-guard.service.js';
import { DatabaseService } from '../src/auth/services/database.service.js';
import { MetricsService } from '../src/observability/metrics.service.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from './disposable-pg.guard.js';

const USER_ID = '66660000-0000-4000-8000-000000000101';
const PROMPT_ID = '66660000-0000-4000-8000-000000000102';
const MODEL_ID = '66660000-0000-4000-8000-000000000103';

interface LockWaitObservation {
  caseLabel: string;
  relationName: string;
  relationOid: number;
  holderPid: number;
  holderLockMode: string;
  holderGranted: boolean;
  waiterPid: number;
  waiterLockMode: string;
  waiterGranted: boolean;
  waiterWaitEventType: string | null;
  waiterWaitEvent: string | null;
  blockingPids: number[];
  observedAfterMs: number;
}

async function waitForObservedPostgresLockWait(
  observerDs: DataSource,
  params: {
    caseLabel: string;
    schemaName: string;
    tableName: string;
    holderPid: number;
    waiterPid: number;
    expectedWaiterMode: string;
    timeoutMs?: number;
  },
): Promise<LockWaitObservation> {
  const timeoutMs = params.timeoutMs ?? 5_000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const rows = (await observerDs.query(
      `SELECT c.oid::int AS relation_oid,
              n.nspname || '.' || c.relname AS relation_name,
              hl.pid AS holder_pid,
              hl.mode AS holder_mode,
              hl.granted AS holder_granted,
              wl.pid AS waiter_pid,
              wl.mode AS waiter_mode,
              wl.granted AS waiter_granted,
              sa.wait_event_type,
              sa.wait_event,
              pg_blocking_pids(wl.pid) AS blocking_pids
         FROM pg_catalog.pg_locks wl
         JOIN pg_catalog.pg_class c ON c.oid = wl.relation
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_catalog.pg_stat_activity sa ON sa.pid = wl.pid
         JOIN pg_catalog.pg_locks hl
           ON hl.relation = wl.relation
          AND hl.pid = $3::int
          AND hl.granted = true
        WHERE n.nspname = $1
          AND c.relname = $2
          AND wl.pid = $4::int
          AND wl.granted = false
          AND wl.mode = $5
        LIMIT 1`,
      [
        params.schemaName,
        params.tableName,
        params.holderPid,
        params.waiterPid,
        params.expectedWaiterMode,
      ],
    )) as Array<{
      relation_oid: number;
      relation_name: string;
      holder_pid: number;
      holder_mode: string;
      holder_granted: boolean;
      waiter_pid: number;
      waiter_mode: string;
      waiter_granted: boolean;
      wait_event_type: string | null;
      wait_event: string | null;
      blocking_pids: number[] | null;
    }>;

    const match = rows[0];
    if (
      match &&
      Array.isArray(match.blocking_pids) &&
      match.blocking_pids.includes(params.holderPid)
    ) {
      return {
        caseLabel: params.caseLabel,
        relationName: match.relation_name,
        relationOid: Number(match.relation_oid),
        holderPid: Number(match.holder_pid),
        holderLockMode: match.holder_mode,
        holderGranted: Boolean(match.holder_granted),
        waiterPid: Number(match.waiter_pid),
        waiterLockMode: match.waiter_mode,
        waiterGranted: Boolean(match.waiter_granted),
        waiterWaitEventType: match.wait_event_type,
        waiterWaitEvent: match.wait_event,
        blockingPids: match.blocking_pids.map(Number),
        observedAfterMs: Date.now() - startedAt,
      };
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(
    `Expected PostgreSQL lock wait was NEVER observed within ${timeoutMs}ms for ${params.caseLabel} (${params.schemaName}.${params.tableName}, holderPid=${params.holderPid}, waiterPid=${params.waiterPid})`,
  );
}

describe('R39-REV Pass-6 — Production-Path PostgreSQL Concurrency, C08 Exemptions & Lock-Wait Rollback Preservation', () => {
  let dataSource: DataSource;
  let adminDs: DataSource;
  let databaseService: DatabaseService;
  let quotaGuard: QuotaGuardService;
  let activePass6TestRegistry: TrustedPricingRegistry;
  let metrics: MetricsService;
  let verifiedModel: AiModelRecord;

  function makePass6TestRegistry(ratePerM: number): TrustedPricingRegistry {
    return createTrustedPricingRegistry([
      ...DEFAULT_TRUSTED_PRICING_REGISTRY.listRecords(),
      createTrustedPricingEvidenceRecord({
        evidenceId: `google:gemini-pass6-verified-test:${ratePerM}:2026-12`,
        evidenceVersion: '2026-12.test',
        providerKey: 'google',
        modelIdentifier: 'gemini-pass6-verified-test',
        pricingStatus: 'verified',
        inputPricePerMUnits: ratePerM,
        outputPricePerMUnits: ratePerM,
        reasoningPricePerMUnits: null,
        cachedInputPricePerMUnits: null,
        effectiveDate: '2026-12-08',
        verifiedAt: '2026-12-08T00:00:00.000Z',
        officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        approvalStatus: 'approved',
      }),
    ]);
  }

  const readMigration030 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/migrations/030_r39_zero_cost_remediation.sql',
      ),
      'utf8',
    );
  const readRollback030 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/rollbacks/030_r39_zero_cost_remediation_down.sql',
      ),
      'utf8',
    );
  const readMigration031 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/migrations/031_ai_free_tier_fallback_and_pricing.sql',
      ),
      'utf8',
    );
  const readRollback031 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql',
      ),
      'utf8',
    );

  async function seedVerifiedModel(ratePerM = 50.0): Promise<AiModelRecord> {
    activePass6TestRegistry = makePass6TestRegistry(ratePerM);
    quotaGuard = new QuotaGuardService(
      databaseService,
      new ConfigService({ NODE_ENV: 'test', AI_QUOTA_CACHE_TTL_MS: '50' }),
      metrics,
      activePass6TestRegistry,
    );
    const rows = (await dataSource.query(
      `INSERT INTO public.ai_models (
           id, provider_key, model_identifier, display_name,
           input_price_per_m_units, output_price_per_m_units,
           pricing_status, pricing_verified_at, pricing_source,
           approved_tasks, real_user_data_approved, fallback_rank, is_active
         ) VALUES (
           $1::uuid,
           'google',
           'gemini-pass6-verified-test',
           'Pass6 Verified Test Model',
           $2::numeric, $2::numeric,
           'verified', now(), 'https://ai.google.dev/gemini-api/docs/pricing',
           ARRAY['goal_interpretation','roadmap_generate','roadmap_revision','merge_proposal','topic_content','quiz_generate','practice_review','mentor_chat','technology_update']::public.ai_task[],
           true, 1, true
         )
         ON CONFLICT (provider_key, model_identifier) DO UPDATE SET
           input_price_per_m_units = EXCLUDED.input_price_per_m_units,
           output_price_per_m_units = EXCLUDED.output_price_per_m_units,
           pricing_status = 'verified',
           pricing_verified_at = now(),
           pricing_source = 'https://ai.google.dev/gemini-api/docs/pricing',
           approved_tasks = EXCLUDED.approved_tasks,
           real_user_data_approved = true,
           fallback_rank = 1,
           is_active = true
         RETURNING id, provider_key, model_identifier, display_name,
                   input_price_per_m_units::float8 AS input_price_per_m_units,
                   output_price_per_m_units::float8 AS output_price_per_m_units,
                   pricing_status, pricing_verified_at, pricing_source,
                   approved_tasks::text[] AS approved_tasks,
                   real_user_data_approved, fallback_rank, is_active`,
      [MODEL_ID, ratePerM],
    )) as AiModelRecord[];
    return rows[0]!;
  }

  async function resetCleanState(dailyCeiling = 1.0): Promise<void> {
    await dataSource.query('DELETE FROM private.ai_budget_reservations');
    await dataSource.query('DELETE FROM private.oauth_revocation_tokens');
    await dataSource.query('DELETE FROM public.ai_generations');
    await dataSource.query('DELETE FROM public.ai_requests');
    await dataSource.query(
      `UPDATE private.ai_budget_state
          SET breached_at = NULL,
              breach_reason = NULL,
              breach_period_day = NULL,
              breach_attempt_key = NULL,
              breach_overrun_usd = 0,
              cleared_at = NULL,
              cleared_by = NULL,
              updated_at = now()
        WHERE id = 'global'`,
    );
    await dataSource.query(
      `INSERT INTO public.system_configurations (config_key, config_value, description)
       VALUES
         ('ai_budget.daily_usd_ceiling', $1::jsonb, 'Pass-6 test daily ceiling'),
         ('ai_quota.roadmap_drafts_per_24h', '500'::jsonb, 'Pass-6 concurrency test user quota'),
         ('ai_quota.goal_interpretations_per_24h', '500'::jsonb, 'Pass-6 test goal quota'),
         ('ai_quota.mentor_messages_per_24h', '50'::jsonb, 'Pass-6 test mentor quota'),
         ('ai_quota.practice_reviews_per_24h', '20'::jsonb, 'Pass-6 test review quota')
       ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value`,
      [JSON.stringify(dailyCeiling)],
    );
    quotaGuard.invalidateCache();
  }

  function buildProductionGateway(adapter: ProviderAdapter): AiGatewayService {
    const circuitBreaker = new CircuitBreakerService();
    const modelRouter = new ModelRouterService(
      databaseService,
      circuitBreaker,
      new ConfigService({ NODE_ENV: 'test', AI_EXECUTION_MODE: 'real_user' }),
      activePass6TestRegistry,
    );
    return new AiGatewayService(
      quotaGuard,
      {
        resolvePrompt: vi.fn().mockResolvedValue({
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'roadmap.v1',
          systemPrompt: 'Base prompt',
          templateHash: 'hash-p6',
        }),
      } as unknown as PromptManagerService,
      new ContextBuilderService(),
      modelRouter,
      circuitBreaker,
      {
        validate: vi.fn((_t, _s, output) => output),
      } as unknown as OutputValidatorService,
      adapter,
      undefined,
      new ConfigService({ NODE_ENV: 'test', AI_EXECUTION_MODE: 'real_user' }),
      metrics,
    );
  }

  beforeAll(async () => {
    assertDisposablePostgresConfig(process.env);
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    dataSource = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '56433'),
      username: process.env.DB_USER ?? 'postgres',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME ?? 'r37_w4_e2e_r39_rev',
      extra: { max: 20 },
    });
    await dataSource.initialize();
    await assertDisposablePostgresConnection((sql: string) =>
      dataSource.query(sql),
    );

    adminDs = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '56433'),
      username: process.env.DB_ADMIN_USER ?? 'supabase_admin',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME ?? 'r37_w4_e2e_r39_rev',
      extra: { max: 8 },
    });
    await adminDs.initialize();

    databaseService = new DatabaseService(dataSource);
    metrics = new MetricsService();
    quotaGuard = new QuotaGuardService(
      databaseService,
      new ConfigService({ NODE_ENV: 'test', AI_QUOTA_CACHE_TTL_MS: '50' }),
      metrics,
    );

    await dataSource.query(
      `INSERT INTO auth.users (id, email)
       VALUES ($1::uuid, 'pass6-pg-test@example.test')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.users (id, email, status)
       VALUES ($1::uuid, 'pass6-pg-test@example.test', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.prompt_versions (id, task, name, version, template_ref, template_hash, output_schema_id, is_active)
       VALUES ($1::uuid, 'roadmap_generate', 'pass6-pg-prompt', 1, 'prompts/roadmap_generate.v1.md', 'hash-p6', 'roadmap.v1', true)
       ON CONFLICT (id) DO NOTHING`,
      [PROMPT_ID],
    );
    verifiedModel = await seedVerifiedModel(50.0);
  });

  beforeEach(async () => {
    verifiedModel = await seedVerifiedModel(50.0);
    await resetCleanState(1.0);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetCleanState(1.0).catch(() => undefined);
      await dataSource
        .query(`DELETE FROM public.ai_models WHERE id = $1::uuid`, [MODEL_ID])
        .catch(() => undefined);
      await dataSource.destroy();
    }
    if (adminDs?.isInitialized) {
      await adminDs.destroy();
    }
  });

  it('§5.1 Production-path concurrency: 25 rounds x 6 concurrent AiGatewayService + QuotaGuardService requests against $1.00 ceiling achieve 75 admitted / 75 rejected / 0 overshoots', async () => {
    // Rate = $50/1M units. With a deterministic canonical prompt (~2,000 conservative billing input units)
    // and max_output_units=4,000 (~6,000 total worst-case units), reserved_usd is ~$0.30/request.
    // Let's calibrate exact model rate dynamically from a probe call so reserved_usd is strictly $0.30000000
    // (3 admitted * $0.30 = $0.90 <= $1.00, 4th would be $1.20 > $1.00).
    const probeGateway = buildProductionGateway({
      invoke: vi.fn(async () => ({
        output: { ok: true },
        inputUnits: 100,
        outputUnits: 50,
        usageVerified: true,
        usageSource: 'provider_authoritative' as const,
        latencyMs: 5,
      })),
    });
    const probeRes = await probeGateway.execute(
      {
        request_id: '66669000-0000-4000-8000-000000000000',
        task: 'roadmap_generate',
        user_id: USER_ID,
        context: { role: 'backend' },
        output_schema: 'roadmap.v1',
        language: 'en',
        idempotency_key: 'idem-p6-probe',
        budget: {
          max_input_units: 8_000,
          max_output_units: 4_000,
          timeout_ms: 15_000,
        },
        mode: 'real_user',
      },
      { persistTelemetry: true },
    );
    const probeRows = (await dataSource.query(
      `SELECT reserved_usd::float8 AS reserved_usd FROM private.ai_budget_reservations WHERE attempt_key = $1`,
      [probeRes.attempt_key],
    )) as Array<{ reserved_usd: number }>;
    const probeReservedUsd = probeRows[0]!.reserved_usd;
    expect(probeReservedUsd).toBeGreaterThan(0);

    // Calibrate rate so exact reserved_usd = $0.30 per request
    const calibratedRate = Number(((50.0 * 0.3) / probeReservedUsd).toFixed(6));
    verifiedModel = await seedVerifiedModel(calibratedRate);

    let totalAdmitted = 0;
    let totalRejected = 0;
    let totalOvershoots = 0;

    for (let round = 1; round <= 25; round += 1) {
      await resetCleanState(1.0);
      // Barrier holds all admitted provider calls in-flight until every request in the round
      // has passed or failed production admission, forcing true concurrent reservation contention.
      let releaseProvider!: () => void;
      const providerBarrier = new Promise<void>((r) => {
        releaseProvider = r;
      });
      let inFlightCount = 0;

      const deterministicAdapter: ProviderAdapter = {
        invoke: vi.fn(async () => {
          inFlightCount += 1;
          await providerBarrier;
          return {
            output: { round, ok: true },
            inputUnits: 1_000,
            outputUnits: 1_000,
            usageVerified: true,
            usageSource: 'provider_authoritative' as const,
            latencyMs: 8,
          };
        }),
      };

      const gateway = buildProductionGateway(deterministicAdapter);
      let settledAdmissions = 0;
      const releaseTimer = setInterval(() => {
        if (settledAdmissions >= 3 || inFlightCount >= 3) {
          // Wait briefly for remaining concurrent requests to finish hitting the lock
          setTimeout(() => {
            releaseProvider();
            clearInterval(releaseTimer);
          }, 25);
        }
      }, 10);

      const roundResults = await Promise.all(
        Array.from({ length: 6 }, async (_, idx) => {
          const reqId = `6666${String(round).padStart(4, '0')}-0000-4000-8000-00000000000${idx}`;
          try {
            const res = await gateway.execute(
              {
                request_id: reqId,
                task: 'roadmap_generate',
                user_id: USER_ID,
                context: { role: 'backend' },
                output_schema: 'roadmap.v1',
                language: 'en',
                idempotency_key: `idem-p6-r${round}-c${idx}`,
                budget: {
                  max_input_units: 8_000,
                  max_output_units: 4_000,
                  timeout_ms: 15_000,
                },
                mode: 'real_user',
              },
              { persistTelemetry: true },
            );
            return { status: 'admitted' as const, attemptKey: res.attempt_key };
          } catch (err) {
            settledAdmissions += 1;
            if (err instanceof HttpException && err.getStatus() === 503) {
              return { status: 'rejected' as const };
            }
            throw err;
          }
        }),
      );
      clearInterval(releaseTimer);
      releaseProvider();

      const admitted = roundResults.filter((r) => r.status === 'admitted');
      const rejected = roundResults.filter((r) => r.status === 'rejected');
      totalAdmitted += admitted.length;
      totalRejected += rejected.length;

      const persistedRows = (await dataSource.query(
        `SELECT status, reserved_usd::float8 AS reserved_usd, actual_usd::float8 AS actual_usd
           FROM private.ai_budget_reservations`,
      )) as Array<{
        status: string;
        reserved_usd: number;
        actual_usd: number;
      }>;
      const sumReserved = persistedRows.reduce((s, r) => s + r.reserved_usd, 0);
      if (admitted.length > 3 || sumReserved > 1.000001) {
        totalOvershoots += 1;
      }

      expect(admitted).toHaveLength(3);
      expect(rejected).toHaveLength(3);
      expect(persistedRows).toHaveLength(3);
      expect(persistedRows.every((r) => r.status === 'succeeded')).toBe(true);
      expect(sumReserved).toBeLessThanOrEqual(1.000001);

      const postSpend = await quotaGuard.getCurrentDailySpendUsd();
      const expectedActualSum = persistedRows.reduce(
        (s, r) => s + r.actual_usd,
        0,
      );
      expect(postSpend).toBeCloseTo(expectedActualSum, 6);
    }

    expect(totalAdmitted).toBe(75);
    expect(totalRejected).toBe(75);
    expect(totalOvershoots).toBe(0);
    console.log(
      `[PASS6-CONCURRENCY-EVIDENCE] production_path=AiGatewayService+QuotaGuardService rounds=25 concurrency_per_round=6 totalAdmitted=${totalAdmitted} totalRejected=${totalRejected} overshoots=${totalOvershoots}`,
    );
  }, 60_000);

  it('§4.4 & §5.1 Real PostgreSQL: C08 interactive exemptions (mentor_chat, practice_review) stay available at 100% ceiling, goal_interpretation is gated, per-user interactive quotas stay enforced, and settlement/release/EPROTO idempotency hold', async () => {
    // Exhaust daily ceiling ($1.00) with settled spend
    await dataSource.query(
      `INSERT INTO private.ai_budget_reservations (
         attempt_key, task, provider_key, model_id, status,
         reserved_usd, actual_usd, overrun_usd, pricing_known, expires_at, settled_at
       ) VALUES (
         'p6-exhausted-day', 'roadmap_generate', 'google', $1::uuid, 'succeeded',
         1.00, 1.00, 0, true, now() + interval '5 minutes', now()
       )`,
      [verifiedModel.id],
    );
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(1.0, 6);

    const adapter: ProviderAdapter = {
      invoke: vi.fn(async () => ({
        output: {
          content: 'Interactive exempt reply',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 200,
        outputUnits: 100,
        usageVerified: true,
        usageSource: 'provider_authoritative' as const,
        latencyMs: 10,
      })),
    };
    const gw = buildProductionGateway(adapter);

    // 1. Background roadmap_generate & synchronous goal_interpretation are BOTH blocked at 100%
    for (const gatedTask of [
      'roadmap_generate',
      'goal_interpretation',
    ] as const) {
      await expect(
        gw.execute({
          task: gatedTask,
          user_id: USER_ID,
          context: {},
          output_schema: 'roadmap.v1',
          language: 'en',
          idempotency_key: `idem-p6-gated-${gatedTask}`,
          budget: {
            max_input_units: 2_000,
            max_output_units: 500,
            timeout_ms: 8_000,
          },
          mode: 'real_user',
        }),
      ).rejects.toMatchObject({ status: 503 });
    }

    // 2. C08-exempt mentor_chat & practice_review BOTH succeed at 100% daily ceiling
    const chatRes = await gw.execute({
      task: 'mentor_chat',
      user_id: USER_ID,
      context: { topic: 'c08-exempt-chat' },
      output_schema: 'mentor_chat.v1',
      language: 'en',
      idempotency_key: 'idem-p6-chat-at-100',
      budget: {
        max_input_units: 2_000,
        max_output_units: 500,
        timeout_ms: 8_000,
      },
      mode: 'real_user',
    });
    expect(chatRes.status).toBe('ok');

    const reviewRes = await gw.execute({
      task: 'practice_review',
      user_id: USER_ID,
      context: { topic: 'c08-exempt-review' },
      output_schema: 'practice_review.v1',
      language: 'en',
      idempotency_key: 'idem-p6-review-at-100',
      budget: {
        max_input_units: 2_000,
        max_output_units: 500,
        timeout_ms: 8_000,
      },
      mode: 'real_user',
    });
    expect(reviewRes.status).toBe('ok');

    // 3. Normal interactive settlement above 100% MUST NOT trip global breach circuit-breaker
    const breachAfterInteractive = await quotaGuard.getBudgetBreachState();
    expect(breachAfterInteractive.active).toBe(false);

    // 4. Per-user interactive quota exhaustion STILL blocks mentor_chat (set quota = 1 -> already used 1)
    await dataSource.query(
      `UPDATE public.system_configurations
          SET config_value = '1'::jsonb
        WHERE config_key = 'ai_quota.mentor_messages_per_24h'`,
    );
    quotaGuard.invalidateCache();
    await expect(
      gw.execute({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'per-user-exhausted' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-p6-chat-user-cap',
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 8_000,
        },
        mode: 'real_user',
      }),
    ).rejects.toMatchObject({ status: 503 });

    // 5. Confirmed pre-dispatch release vs ambiguous dispatch retention + duplicate release idempotency
    await resetCleanState(10.0);
    const preDispatchGw = buildProductionGateway({
      invoke: vi.fn(async () => {
        throw new ProviderInvocationError(
          'provider_error',
          'connect ECONNREFUSED',
          502,
          undefined,
          {
            classification: 'network_error',
            billingOutcome: 'pre_dispatch_non_billable',
          },
        );
      }),
    });
    await expect(
      preDispatchGw.execute({
        request_id: '66665001-0001-4001-8001-000000000001',
        task: 'roadmap_generate',
        user_id: USER_ID,
        context: {},
        output_schema: 'roadmap.v1',
        language: 'en',
        idempotency_key: 'idem-p6-pre-dispatch',
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 8_000,
        },
        mode: 'real_user',
      }),
    ).rejects.toBeInstanceOf(HttpException);
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(0, 6);

    const preDispatchRow = (await dataSource.query(
      `SELECT attempt_key, status, actual_usd::float8 AS actual_usd FROM private.ai_budget_reservations LIMIT 1`,
    )) as Array<{ attempt_key: string; status: string; actual_usd: number }>;
    expect(preDispatchRow[0]).toMatchObject({
      status: 'failed',
      actual_usd: 0,
    });
    // Duplicate release is idempotent
    await quotaGuard.settleAttemptBudget({
      attemptKey: preDispatchRow[0]!.attempt_key,
      status: 'failed',
      actualUsd: 0,
      inputUnits: 0,
      outputUnits: 0,
      pricingKnown: true,
    });

    // Ambiguous post-dispatch error retains reserved_usd as billing_unknown
    const ambiguousGw = buildProductionGateway({
      invoke: vi.fn(async () => {
        throw new ProviderInvocationError(
          'provider_error',
          'write EPROTO',
          502,
          undefined,
          {
            classification: 'network_error',
            billingOutcome: 'ambiguous_outcome',
          },
        );
      }),
    });
    await expect(
      ambiguousGw.execute({
        request_id: '66665002-0002-4002-8002-000000000002',
        task: 'roadmap_generate',
        user_id: USER_ID,
        context: {},
        output_schema: 'roadmap.v1',
        language: 'en',
        idempotency_key: 'idem-p6-eproto',
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 8_000,
        },
        mode: 'real_user',
      }),
    ).rejects.toBeInstanceOf(HttpException);
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeGreaterThan(0);
  });

  it('§4.14 & §5.2 Rollback Preservation (Cases A–E) with Real PostgreSQL pg_stat_activity + pg_locks Lock-Wait Evidence', async () => {
    const rollbackSql = readRollback030();
    const migrationSql = readMigration030();

    const runRollbackAsAdmin = async () => {
      const qr = adminDs.createQueryRunner();
      await qr.connect();
      try {
        await qr.query(rollbackSql);
      } finally {
        await qr.query('ROLLBACK').catch(() => undefined);
        await qr.release();
      }
    };

    // Roll back migration 031 before exercising 030_down.sql so Case B tests ONLY verifiedModel (count = 1),
    // and reapply migration 031 in finally to restore the disposable DB state cleanly.
    await adminDs.query(readRollback031());
    try {
      // ---- CASE B: Verified pricing exists -> Rollback REJECTED, provenance & schema intact ----
      await resetCleanState(1.0);
      verifiedModel = await seedVerifiedModel(50.0);
      await expect(runRollbackAsAdmin()).rejects.toThrow(
        /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_models_pricing_provenance=1/,
      );
      const caseBModel = (await dataSource.query(
        `SELECT pricing_status, pricing_source, pricing_verified_at IS NOT NULL AS has_date
         FROM public.ai_models WHERE id = $1::uuid`,
        [MODEL_ID],
      )) as Array<{
        pricing_status: string;
        pricing_source: string;
        has_date: boolean;
      }>;
      expect(caseBModel[0]).toEqual({
        pricing_status: 'verified',
        pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        has_date: true,
      });

      // Clear verified pricing provenance so only breach evidence exists for Case C
      await dataSource.query(
        `UPDATE public.ai_models
          SET pricing_status = 'unknown',
              pricing_verified_at = NULL,
              pricing_source = NULL
        WHERE provider_key <> 'synthetic'`,
      );

      // ---- CASE C: Active breach evidence exists -> Rollback REJECTED, breach & schema intact ----
      await dataSource.query(
        `UPDATE private.ai_budget_state
          SET breached_at = now(),
              breach_reason = 'actual_cost_exceeded_reservation',
              breach_period_day = (now() AT TIME ZONE 'UTC')::date,
              breach_attempt_key = 'p6-case-c-breach',
              breach_overrun_usd = 0.42,
              cleared_at = NULL,
              cleared_by = NULL
        WHERE id = 'global'`,
      );
      await expect(runRollbackAsAdmin()).rejects.toThrow(
        /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_state_breaches=1/,
      );
      const caseCBreach = await quotaGuard.getBudgetBreachState();
      expect(caseCBreach.active).toBe(true);
      expect(caseCBreach.breachAttemptKey).toBe('p6-case-c-breach');
      expect(caseCBreach.breachOverrunUsd).toBeCloseTo(0.42, 6);

      // Clear breach evidence so DB has zero protected evidence for Case A
      await resetCleanState(1.0);

      // ---- CASE A: No protected evidence -> Rollback PASSES, schema verified, cleanly reapplied ----
      await runRollbackAsAdmin();
      const afterRollbackCols = (await dataSource.query(
        `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'ai_models'
          AND column_name IN ('pricing_status', 'pricing_verified_at', 'pricing_source')`,
      )) as Array<{ column_name: string }>;
      expect(afterRollbackCols).toHaveLength(0);
      const budgetStateReg = (await dataSource.query(
        `SELECT to_regclass('private.ai_budget_state') AS reg`,
      )) as Array<{ reg: string | null }>;
      expect(budgetStateReg[0]!.reg).toBeNull();

      // Cleanly reapply migration 030 before Cases D & E
      const reapplyQr = adminDs.createQueryRunner();
      await reapplyQr.connect();
      try {
        await reapplyQr.query(migrationSql);
      } finally {
        await reapplyQr.release();
      }

      // ---- CASE D: Concurrent pricing modification with REAL pg_stat_activity + pg_locks proof ----
      {
        const sessionA = dataSource.createQueryRunner();
        const sessionB = adminDs.createQueryRunner();
        await sessionA.connect();
        await sessionB.connect();

        try {
          const [{ pid: pidA }] = (await sessionA.query(
            'SELECT pg_backend_pid()::int AS pid',
          )) as Array<{ pid: number }>;
          const [{ pid: pidB }] = (await sessionB.query(
            'SELECT pg_backend_pid()::int AS pid',
          )) as Array<{ pid: number }>;

          // Session A acquires ROW EXCLUSIVE lock on public.ai_models by writing verified pricing
          await sessionA.query('BEGIN');
          await sessionA.query(
            `UPDATE public.ai_models
              SET pricing_status = 'verified',
                  pricing_verified_at = now(),
                  pricing_source = 'https://ai.google.dev/gemini-api/docs/pricing'
            WHERE id = $1::uuid`,
            [MODEL_ID],
          );

          // Session B launches actual rollback script -> MUST block waiting for AccessExclusiveLock on public.ai_models
          const rollbackPromise = sessionB.query(rollbackSql).then(
            () => ({ ok: true as const, err: null }),
            (err: unknown) => ({ ok: false as const, err }),
          );

          const obsD = await waitForObservedPostgresLockWait(adminDs, {
            caseLabel: 'Case-D-Concurrent-Pricing-Modification',
            schemaName: 'public',
            tableName: 'ai_models',
            holderPid: pidA,
            waiterPid: pidB,
            expectedWaiterMode: 'AccessExclusiveLock',
          });
          expect(obsD.holderGranted).toBe(true);
          expect(obsD.waiterGranted).toBe(false);
          expect(obsD.waiterLockMode).toBe('AccessExclusiveLock');
          expect(obsD.waiterWaitEventType).toBe('Lock');
          expect(obsD.blockingPids).toContain(pidA);

          // Session A commits -> Session B resumes, sees committed verified pricing, and ABORTS rollback
          await sessionA.query('COMMIT');
          const rollbackRes = await rollbackPromise;
          await sessionB.query('ROLLBACK').catch(() => undefined);

          expect(rollbackRes.ok).toBe(false);
          expect(
            String((rollbackRes.err as Error)?.message ?? rollbackRes.err),
          ).toMatch(
            /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_models_pricing_provenance=1/,
          );

          const preserved = (await dataSource.query(
            `SELECT pricing_status, pricing_source FROM public.ai_models WHERE id = $1::uuid`,
            [MODEL_ID],
          )) as Array<{ pricing_status: string; pricing_source: string }>;
          expect(preserved[0]).toEqual({
            pricing_status: 'verified',
            pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
          });

          console.log(
            `[PASS6-PG-LOCK-EVIDENCE] ${JSON.stringify({
              ...obsD,
              finalOutcome: 'ROLLBACK_BLOCKED_DATA_PRESERVATION',
              preservedPricingStatus: preserved[0]!.pricing_status,
            })}`,
          );
        } finally {
          await sessionA.query('ROLLBACK').catch(() => undefined);
          await sessionB.query('ROLLBACK').catch(() => undefined);
          await sessionA.release();
          await sessionB.release();
        }
      }

      // Clear pricing provenance so ONLY concurrent breach modification is tested in Case E
      await dataSource.query(
        `UPDATE public.ai_models
          SET pricing_status = 'unknown',
              pricing_verified_at = NULL,
              pricing_source = NULL
        WHERE provider_key <> 'synthetic'`,
      );

      // ---- CASE E: Concurrent breach-state modification with REAL pg_stat_activity + pg_locks proof ----
      {
        const sessionA = dataSource.createQueryRunner();
        const sessionB = adminDs.createQueryRunner();
        await sessionA.connect();
        await sessionB.connect();

        try {
          const [{ pid: pidA }] = (await sessionA.query(
            'SELECT pg_backend_pid()::int AS pid',
          )) as Array<{ pid: number }>;
          const [{ pid: pidB }] = (await sessionB.query(
            'SELECT pg_backend_pid()::int AS pid',
          )) as Array<{ pid: number }>;

          // Session A acquires ROW EXCLUSIVE lock on private.ai_budget_state by writing active breach
          await sessionA.query('BEGIN');
          await sessionA.query(
            `UPDATE private.ai_budget_state
              SET breached_at = now(),
                  breach_reason = 'actual_cost_exceeded_reservation',
                  breach_period_day = (now() AT TIME ZONE 'UTC')::date,
                  breach_attempt_key = 'p6-case-e-concurrent-breach',
                  breach_overrun_usd = 0.65,
                  cleared_at = NULL,
                  cleared_by = NULL
            WHERE id = 'global'`,
          );

          // Session B launches actual rollback script -> MUST block waiting for AccessExclusiveLock on private.ai_budget_state
          const rollbackPromise = sessionB.query(rollbackSql).then(
            () => ({ ok: true as const, err: null }),
            (err: unknown) => ({ ok: false as const, err }),
          );

          const obsE = await waitForObservedPostgresLockWait(adminDs, {
            caseLabel: 'Case-E-Concurrent-Breach-State-Modification',
            schemaName: 'private',
            tableName: 'ai_budget_state',
            holderPid: pidA,
            waiterPid: pidB,
            expectedWaiterMode: 'AccessExclusiveLock',
          });
          expect(obsE.holderGranted).toBe(true);
          expect(obsE.waiterGranted).toBe(false);
          expect(obsE.waiterLockMode).toBe('AccessExclusiveLock');
          expect(obsE.waiterWaitEventType).toBe('Lock');
          expect(obsE.blockingPids).toContain(pidA);

          // Session A commits -> Session B resumes, sees committed active breach, and ABORTS rollback
          await sessionA.query('COMMIT');
          const rollbackRes = await rollbackPromise;
          await sessionB.query('ROLLBACK').catch(() => undefined);

          expect(rollbackRes.ok).toBe(false);
          expect(
            String((rollbackRes.err as Error)?.message ?? rollbackRes.err),
          ).toMatch(
            /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_state_breaches=1/,
          );

          const preservedBreach = await quotaGuard.getBudgetBreachState();
          expect(preservedBreach.active).toBe(true);
          expect(preservedBreach.breachAttemptKey).toBe(
            'p6-case-e-concurrent-breach',
          );
          expect(preservedBreach.breachOverrunUsd).toBeCloseTo(0.65, 6);

          console.log(
            `[PASS6-PG-LOCK-EVIDENCE] ${JSON.stringify({
              ...obsE,
              finalOutcome: 'ROLLBACK_BLOCKED_DATA_PRESERVATION',
              preservedBreachAttemptKey: preservedBreach.breachAttemptKey,
            })}`,
          );
        } finally {
          await sessionA.query('ROLLBACK').catch(() => undefined);
          await sessionB.query('ROLLBACK').catch(() => undefined);
          await sessionA.release();
          await sessionB.release();
        }
      }
    } finally {
      await adminDs.query(readMigration031()).catch(() => undefined);
    }
  });
});
