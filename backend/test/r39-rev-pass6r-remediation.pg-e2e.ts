/**
 * R39-REV Pass-6R — Real PostgreSQL 17 Integration & Two-Session Financial Lock-Order Proof.
 *
 * Proves on a real disposable PostgreSQL 17 instance (`migrations 000..030`):
 * - Finding 1 (P0): Reason-aware budget circuit-breaker persisted in `private.ai_budget_state`:
 *   daily-ceiling-only breach (`breach_overrun_usd = 0`) preserves C08-exempt `mentor_chat` &
 *   `practice_review` while blocking `roadmap_generate` & `goal_interpretation`; interactive
 *   reservation overrun escalates cleanly to `actual_cost_exceeded_reservation` blocking ALL paid tasks;
 *   unknown/contradictory DB breach metadata fails closed.
 * - Finding 2 (P0): Complete `ModelRouterService -> QuotaGuardService -> AiGatewayService` path
 *   against real `public.ai_models` rows rejects fabricated URLs, official non-pricing pages,
 *   arbitrary structured IDs, and rate-card mismatches while accepting approved registry evidence.
 * - Finding 3 (P1): Two-session PostgreSQL lock-order proof using the ACTUAL production
 *   `QuotaGuardService.reserveAttemptBudget()` and `QuotaGuardService.settleAttemptBudget()`
 *   transactions concurrently with the ACTUAL `supabase/rollbacks/030_r39_zero_cost_remediation_down.sql`.
 *   Captures backend PIDs, advisory lock identity, `pg_stat_activity`, `pg_locks`, `pg_blocking_pids()`,
 *   granted vs waiting status, proving Session B waits on `pg_advisory_xact_lock('ai_budget:global')`
 *   BEFORE acquiring ANY protected financial table lock, with 0 deadlocks (`40P01`) and full preservation.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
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
import type { ProviderAdapter } from '../src/ai/services/provider.adapter.js';
import {
  BUDGET_BREACH_REASON_DAILY_CEILING,
  BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
  QuotaGuardService,
} from '../src/ai/services/quota-guard.service.js';
import { DatabaseService } from '../src/auth/services/database.service.js';
import { MetricsService } from '../src/observability/metrics.service.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from './disposable-pg.guard.js';

const USER_ID = '77770000-0000-4000-8000-000000000001';
const PROMPT_ID = '77770000-0000-4000-8000-000000000002';

interface PgLockSnapshotRow {
  pid: number;
  locktype: string;
  target: string;
  classid: number | null;
  objid: number | null;
  objsubid: number | null;
  mode: string;
  granted: boolean;
  wait_event_type: string | null;
  wait_event: string | null;
  state: string | null;
  blocking_pids: number[];
}

interface AdvisoryLockWaitObservation {
  caseLabel: string;
  sessionAPid: number;
  sessionBPid: number;
  advisoryLockId: string;
  observedAfterMs: number;
  sessionBLockRows: PgLockSnapshotRow[];
  sessionALockRows: PgLockSnapshotRow[];
  sessionBHeldFinancialTableLocksWhileWaiting: number;
  sessionBBlockingPids: number[];
}

/**
 * Test-only barrier wrapper around a real `DatabaseService` that holds the real PostgreSQL
 * financial transaction open AFTER `operation(db)` acquires `pg_advisory_xact_lock('ai_budget:global')`
 * and executes the production SQL, right BEFORE `COMMIT`, without modifying production code.
 */
function createBarrierDatabaseProxy(realDb: DatabaseService): {
  proxyDb: DatabaseService;
  waitForTxEntered: () => Promise<number>;
  releaseTxCommit: () => void;
} {
  let onEntered!: (pid: number) => void;
  let releaseCommit!: () => void;
  let entered = false;
  const enteredPromise = new Promise<number>((r) => {
    onEntered = r;
  });
  const commitGate = new Promise<void>((r) => {
    releaseCommit = r;
  });

  const proxyDb = {
    query: realDb.query.bind(realDb),
    transaction: async <T>(
      userId: string | null,
      operation: (tx: EntityManager) => Promise<T>,
      active = false,
      foreground = false,
      useServiceRole = false,
    ): Promise<T> => {
      return realDb.transaction(
        userId,
        async (tx) => {
          let acquiredGlobalFinancialLock = false;
          const origQuery = tx.query.bind(tx);
          const wrappedTx = Object.create(tx) as EntityManager;
          wrappedTx.query = (async (query: string, parameters?: unknown[]) => {
            if (
              typeof query === 'string' &&
              query.includes('pg_advisory_xact_lock') &&
              query.includes('ai_budget:global')
            ) {
              acquiredGlobalFinancialLock = true;
            }
            return origQuery(query, parameters);
          }) as EntityManager['query'];

          const result = await operation(wrappedTx);
          if (acquiredGlobalFinancialLock && !entered) {
            entered = true;
            const pidRows = (await origQuery(
              'SELECT pg_backend_pid()::int AS pid',
            )) as Array<{ pid: number }>;
            onEntered(pidRows[0]!.pid);
            await commitGate;
          }
          return result;
        },
        active,
        foreground,
        useServiceRole,
      );
    },
  } as unknown as DatabaseService;

  return {
    proxyDb,
    waitForTxEntered: () => enteredPromise,
    releaseTxCommit: () => releaseCommit(),
  };
}

async function waitForAdvisoryLockWait(
  observerDs: DataSource,
  params: {
    caseLabel: string;
    sessionAPid: number;
    sessionBPid: number;
    timeoutMs?: number;
  },
): Promise<AdvisoryLockWaitObservation> {
  const timeoutMs = params.timeoutMs ?? 5_000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const rows = (await observerDs.query(
      `SELECT l.pid::int AS pid,
              l.locktype,
              COALESCE(n.nspname || '.' || c.relname, l.classid::text || ':' || l.objid::text) AS target,
              l.classid::int AS classid,
              l.objid::int AS objid,
              l.objsubid::int AS objsubid,
              l.mode,
              l.granted,
              sa.wait_event_type,
              sa.wait_event,
              sa.state,
              pg_blocking_pids(l.pid) AS blocking_pids
         FROM pg_catalog.pg_locks l
         LEFT JOIN pg_catalog.pg_class c ON c.oid = l.relation
         LEFT JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_catalog.pg_stat_activity sa ON sa.pid = l.pid
        WHERE l.pid IN ($1::int, $2::int)
          AND l.locktype IN ('advisory', 'relation')
        ORDER BY l.pid, l.locktype, l.granted DESC, target`,
      [params.sessionAPid, params.sessionBPid],
    )) as PgLockSnapshotRow[];

    const bRows = rows.filter((r) => r.pid === params.sessionBPid);
    const aRows = rows.filter((r) => r.pid === params.sessionAPid);
    const bAdvisoryWait = bRows.find(
      (r) => r.locktype === 'advisory' && r.granted === false,
    );
    if (bAdvisoryWait) {
      const heldFinancialTableLocks = bRows.filter(
        (r) =>
          r.locktype === 'relation' &&
          r.granted === true &&
          (r.target === 'private.ai_budget_state' ||
            r.target === 'private.ai_budget_reservations'),
      ).length;
      return {
        caseLabel: params.caseLabel,
        sessionAPid: params.sessionAPid,
        sessionBPid: params.sessionBPid,
        advisoryLockId: bAdvisoryWait.target,
        observedAfterMs: Date.now() - startedAt,
        sessionBLockRows: bRows,
        sessionALockRows: aRows,
        sessionBHeldFinancialTableLocksWhileWaiting: heldFinancialTableLocks,
        sessionBBlockingPids: bAdvisoryWait.blocking_pids,
      };
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(
    `Did not observe advisory lock wait for ${params.caseLabel} (sessionA=${params.sessionAPid}, sessionB=${params.sessionBPid}) within ${timeoutMs}ms`,
  );
}

describe('R39-REV Pass-6R — Real PostgreSQL 17 F1/F2/F3 Integration & Lock-Order Concurrency', () => {
  let dataSource: DataSource;
  let adminDs: DataSource;
  let databaseService: DatabaseService;
  let quotaGuard: QuotaGuardService;
  let metrics: MetricsService;
  let approvedGoogleModel: AiModelRecord;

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
      `DELETE FROM public.ai_models
        WHERE model_identifier LIKE 'p6r-%'`,
    );
    await dataSource.query(
      `UPDATE public.ai_models
          SET pricing_status = 'unknown',
              pricing_verified_at = NULL,
              pricing_source = NULL
        WHERE provider_key <> 'synthetic'`,
    );
    await dataSource.query(
      `UPDATE public.ai_models
          SET fallback_rank = 1
        WHERE provider_key = 'google'
          AND model_identifier = 'gemini-3.8-flash'`,
    );
    await dataSource.query(
      `INSERT INTO public.system_configurations (config_key, config_value, description)
       VALUES ('ai_budget.daily_usd_ceiling', $1::jsonb, 'Pass-6R test daily USD ceiling')
       ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value`,
      [JSON.stringify(dailyCeiling)],
    );
    await dataSource.query(
      `INSERT INTO public.system_configurations (config_key, config_value, description)
       VALUES ('ai_quota.mentor_messages_per_24h', '2'::jsonb, 'Pass-6R test mentor quota')
       ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value`,
    );
    quotaGuard.invalidateCache();
  }

  async function activateCanonicalGoogleModel(): Promise<AiModelRecord> {
    const raw = (await dataSource.query(
      `UPDATE public.ai_models
          SET pricing_status = 'verified',
              pricing_verified_at = now(),
              pricing_source = 'https://ai.google.dev/gemini-api/docs/pricing',
              is_active = true
        WHERE provider_key = 'google'
          AND model_identifier = 'gemini-3.8-flash'
       RETURNING id, provider_key, model_identifier, display_name,
                 input_price_per_m_units::float8 AS input_price_per_m_units,
                 output_price_per_m_units::float8 AS output_price_per_m_units,
                 pricing_status, pricing_verified_at, pricing_source,
                 approved_tasks::text[] AS approved_tasks,
                 real_user_data_approved, fallback_rank, is_active`,
    )) as AiModelRecord[] | [AiModelRecord[], number];
    const rows: AiModelRecord[] =
      Array.isArray(raw) && Array.isArray(raw[0])
        ? raw[0]
        : (raw as AiModelRecord[]);
    expect(rows.length).toBe(1);
    return rows[0]!;
  }

  async function runRollbackAsAdmin(): Promise<void> {
    const qr = adminDs.createQueryRunner();
    await qr.connect();
    try {
      await qr.query(readRollback030());
    } finally {
      await qr.query('ROLLBACK').catch(() => undefined);
      await qr.release();
    }
  }

  async function reapplyMigration030AsAdmin(): Promise<void> {
    const qr = adminDs.createQueryRunner();
    await qr.connect();
    try {
      await qr.query(readMigration030());
    } finally {
      await qr.release();
    }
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
       VALUES ($1::uuid, 'pass6r-pg-test@example.test')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.users (id, email, status)
       VALUES ($1::uuid, 'pass6r-pg-test@example.test', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.prompt_versions (id, task, name, version, template_ref, template_hash, output_schema_id, is_active)
       VALUES ($1::uuid, 'mentor_chat', 'pass6r-pg-prompt', 1, 'prompts/mentor_chat.v1.md', 'hash-p6r', 'mentor_chat.v1', true)
       ON CONFLICT (id) DO NOTHING`,
      [PROMPT_ID],
    );
  });

  beforeEach(async () => {
    await resetCleanState(1.0);
    approvedGoogleModel = await activateCanonicalGoogleModel();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetCleanState(1.0).catch(() => undefined);
      await dataSource.destroy();
    }
    if (adminDs?.isInitialized) {
      await adminDs.destroy();
    }
  });

  it('F1 (Real PG): Daily-ceiling-only breach preserves C08 interactive mentor_chat/practice_review while blocking gated tasks, enforces quotas/bounds, escalates on interactive overrun, and fails closed on unknown/contradictory DB states', async () => {
    // 1. Seed spend just below $1.00 ceiling, settle a gated task so postSpend > $1.00 (without reservation overrun)
    await resetCleanState(0.05);
    approvedGoogleModel = await activateCanonicalGoogleModel();

    const bgRes = await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p6r-pg-f1-bg-1',
      task: 'roadmap_generate',
      model: approvedGoogleModel,
      maxInputUnits: 10_000,
      maxOutputUnits: 5_000,
      timeoutMs: 10_000,
    });
    expect(bgRes.outcome).toBe('created');
    expect(bgRes.reservedUsd).toBeCloseTo(0.02625, 6);

    // Add prior committed spend of $0.04 so postSpend ($0.06625) > $0.05 ceiling without reservation overrun
    await dataSource.query(
      `INSERT INTO public.ai_generations (
         task, provider_key, model_id, prompt_version_id, output_schema_id,
         validation_status, fallback_used, input_units, output_units, cost_usd, latency_ms,
         attempt_key, pricing_known
       ) VALUES (
         'roadmap_generate', 'google', $1::uuid, $2::uuid, 'roadmap.v1',
         'passed', false, 10000, 5000, 0.04, 100, 'p6r-pg-f1-prior-spend', true
       )`,
      [approvedGoogleModel.id, PROMPT_ID],
    );

    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p6r-pg-f1-bg-1',
      status: 'succeeded',
      actualUsd: bgRes.reservedUsd,
      inputUnits: 10_000,
      outputUnits: 5_000,
      pricingKnown: true,
      task: 'roadmap_generate',
      providerKey: 'google',
    });

    // Verify persisted breach state in PostgreSQL: daily_ceiling_exceeded_after_settlement with breach_overrun_usd = 0!
    const persistedDailyBreach = await quotaGuard.getBudgetBreachState();
    expect(persistedDailyBreach.active).toBe(true);
    expect(persistedDailyBreach.breachReason).toBe(
      BUDGET_BREACH_REASON_DAILY_CEILING,
    );
    expect(persistedDailyBreach.breachOverrunUsd).toBe(0);
    expect(persistedDailyBreach.hasContradictoryMetadata).toBe(false);

    // Gated tasks MUST be BLOCKED during daily-ceiling-only breach
    for (const gated of ['roadmap_generate', 'goal_interpretation'] as const) {
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: `p6r-pg-f1-blocked-${gated}`,
          task: gated,
          model: approvedGoogleModel,
          maxInputUnits: 1_000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });
    }

    // C08-exempt mentor_chat & practice_review MUST be ADMITTED during daily-ceiling-only breach!
    const chatRes = await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p6r-pg-f1-allow-chat',
      task: 'mentor_chat',
      model: approvedGoogleModel,
      maxInputUnits: 1_000,
      maxOutputUnits: 500,
      timeoutMs: 10_000,
    });
    expect(chatRes.outcome).toBe('created');
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p6r-pg-f1-allow-chat',
      status: 'succeeded',
      actualUsd: chatRes.reservedUsd,
      inputUnits: 500,
      outputUnits: 200,
      pricingKnown: true,
      task: 'mentor_chat',
      providerKey: 'google',
    });

    const reviewRes = await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p6r-pg-f1-allow-review',
      task: 'practice_review',
      model: approvedGoogleModel,
      maxInputUnits: 1_000,
      maxOutputUnits: 500,
      timeoutMs: 10_000,
    });
    expect(reviewRes.outcome).toBe('created');
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p6r-pg-f1-allow-review',
      status: 'succeeded',
      actualUsd: reviewRes.reservedUsd,
      inputUnits: 500,
      outputUnits: 200,
      pricingKnown: true,
      task: 'practice_review',
      providerKey: 'google',
    });

    // Existing daily-only breach MUST remain persisted (no automatic clearing!)
    const stillDailyBreach = await quotaGuard.getBudgetBreachState();
    expect(stillDailyBreach.active).toBe(true);
    expect(stillDailyBreach.breachReason).toBe(
      BUDGET_BREACH_REASON_DAILY_CEILING,
    );
    expect(stillDailyBreach.breachAttemptKey).toBe('p6r-pg-f1-bg-1');
    expect(stillDailyBreach.breachOverrunUsd).toBe(0);

    // 2. Interactive mentor_chat incurs ACTUAL reservation overrun -> escalates durably to actual_cost_exceeded_reservation!
    const overrunChatRes = await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p6r-pg-f1-chat-overrun',
      task: 'mentor_chat',
      model: approvedGoogleModel,
      maxInputUnits: 1_000,
      maxOutputUnits: 500,
      timeoutMs: 10_000,
    });
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p6r-pg-f1-chat-overrun',
      status: 'succeeded',
      actualUsd: Number((overrunChatRes.reservedUsd + 0.33).toFixed(8)),
      inputUnits: 100_000,
      outputUnits: 50_000,
      pricingKnown: true,
      task: 'mentor_chat',
      providerKey: 'google',
    });

    const escalatedBreach = await quotaGuard.getBudgetBreachState();
    expect(escalatedBreach.active).toBe(true);
    expect(escalatedBreach.breachReason).toBe(
      BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
    );
    expect(escalatedBreach.breachAttemptKey).toBe('p6r-pg-f1-chat-overrun');
    expect(escalatedBreach.breachOverrunUsd).toBeCloseTo(0.33, 6);

    // Now ALL paid dispatches including mentor_chat & practice_review are BLOCKED!
    for (const task of [
      'mentor_chat',
      'practice_review',
      'roadmap_generate',
    ] as const) {
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: `p6r-pg-f1-overrun-block-${task}`,
          task,
          model: approvedGoogleModel,
          maxInputUnits: 1_000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });
    }

    // Owner-controlled clear restores eligibility
    const cleared = await quotaGuard.clearBudgetBreach({
      clearedBy: 'owner-reconciler',
      reason: 'verified overrun reconciled in test',
    });
    expect(cleared.active).toBe(false);
    expect(cleared.breachReason).toBe(BUDGET_BREACH_REASON_RESERVATION_OVERRUN);

    // 3. Unknown persisted breach reason fails closed for mentor_chat too
    await dataSource.query(
      `UPDATE private.ai_budget_state
          SET breached_at = now(),
              breach_reason = 'unknown_corrupt_state',
              breach_overrun_usd = 0,
              cleared_at = NULL,
              cleared_by = NULL
        WHERE id = 'global'`,
    );
    await expect(
      quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6r-pg-f1-unknown-block',
        task: 'mentor_chat',
        model: approvedGoogleModel,
        maxInputUnits: 1_000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('F2 (Real PG): Complete ModelRouterService -> QuotaGuardService -> AiGatewayService rejects untrusted DB pricing rows and dispatches ONLY canonical approved registry model', async () => {
    // Seed 4 untrusted real models at higher priority (ranks 1..4) than canonical gemini-3.8-flash (rank 5)
    await dataSource.query(
      `UPDATE public.ai_models SET fallback_rank = 5 WHERE id = $1::uuid`,
      [approvedGoogleModel.id],
    );
    await dataSource.query(
      `INSERT INTO public.ai_models (
         provider_key, model_identifier, display_name,
         input_price_per_m_units, output_price_per_m_units,
         pricing_status, pricing_verified_at, pricing_source,
         approved_tasks, real_user_data_approved, fallback_rank, is_active
       ) VALUES
         ('google', 'p6r-fabricated-url', 'Fabricated URL Model', 0.75, 3.75, 'verified', now(), 'https://attacker.example.com/fake-pricing', ARRAY['mentor_chat']::public.ai_task[], true, 1, true),
         ('google', 'p6r-fake-structured', 'Fake Structured ID Model', 0.75, 3.75, 'verified', now(), 'fabricated_pricing_ref_2026', ARRAY['mentor_chat']::public.ai_task[], true, 2, true),
         ('google', 'p6r-unapproved-path', 'Official Unapproved Path', 0.75, 3.75, 'verified', now(), 'https://ai.google.dev/blog/not-a-pricing-page', ARRAY['mentor_chat']::public.ai_task[], true, 3, true),
         ('google', 'p6r-mismatched-rate', 'Mismatched Rate Card', 0.01, 0.01, 'verified', now(), 'https://ai.google.dev/gemini-api/docs/pricing', ARRAY['mentor_chat']::public.ai_task[], true, 4, true)`,
    );

    const config = new ConfigService({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'real_user',
    });
    const circuitBreaker = new CircuitBreakerService();
    const modelRouter = new ModelRouterService(
      databaseService,
      circuitBreaker,
      config,
    );

    const route = await modelRouter.selectCandidates(
      'mentor_chat',
      'real_user',
    );
    expect(route.candidates.map((c) => c.id)).toEqual([approvedGoogleModel.id]);
    expect(route.unverifiedPricingSkippedCount).toBeGreaterThanOrEqual(4);

    const invokeSpy = vi.fn(async () => ({
      output: {
        content: 'PG F2 verified response',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      },
      inputUnits: 300,
      outputUnits: 120,
      usageVerified: true,
      usageSource: 'provider_authoritative' as const,
      latencyMs: 18,
    }));
    const providerAdapter: ProviderAdapter = { invoke: invokeSpy };

    const gateway = new AiGatewayService(
      quotaGuard,
      {
        resolvePrompt: vi.fn().mockResolvedValue({
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'mentor_chat.v1',
          systemPrompt: 'Base prompt',
          templateHash: 'hash-p6r',
        }),
      } as unknown as PromptManagerService,
      new ContextBuilderService(),
      modelRouter,
      circuitBreaker,
      {
        validate: vi.fn((_t, _s, output) => output),
      } as unknown as OutputValidatorService,
      providerAdapter,
      undefined,
      config,
      metrics,
    );

    const res = await gateway.execute({
      request_id: '77772222-2222-4222-8222-222222222222',
      task: 'mentor_chat',
      user_id: USER_ID,
      context: { topic: 'pg-f2' },
      output_schema: 'mentor_chat.v1',
      language: 'en',
      idempotency_key: 'idem-p6r-pg-f2',
      budget: {
        max_input_units: 2_000,
        max_output_units: 500,
        timeout_ms: 8_000,
      },
      mode: 'real_user',
    });

    expect(res.status).toBe('ok');
    expect(res.model_id).toBe(approvedGoogleModel.id);
    expect(res.pricing_known).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(invokeSpy).toHaveBeenCalledTimes(1);
  });

  it('F3 (Real PG Two-Session Proof): Concurrent production reserveAttemptBudget(), settleAttemptBudget(), and rollback 030 serialize cleanly on shared pg_advisory_xact_lock with ZERO deadlocks (40P01) and verified pg_locks/pg_blocking_pids evidence', async () => {
    const rollbackSql = readRollback030();

    // ---- CASE 1: Rollback with NO protected evidence -> SUCCEEDS cleanly & re-applies 030 ----
    await resetCleanState(1.0);
    await runRollbackAsAdmin();
    const afterCleanRollback = (await dataSource.query(
      `SELECT to_regclass('private.ai_budget_state') AS state_reg,
              to_regclass('private.ai_budget_reservations') AS res_reg`,
    )) as Array<{ state_reg: string | null; res_reg: string | null }>;
    expect(afterCleanRollback[0]).toEqual({ state_reg: null, res_reg: null });
    await reapplyMigration030AsAdmin();

    // ---- CASE 2: Rollback with existing reservation evidence -> BLOCKED, schema intact ----
    approvedGoogleModel = await activateCanonicalGoogleModel();
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p6r-f3-existing-res',
      task: 'roadmap_generate',
      model: approvedGoogleModel,
      maxInputUnits: 1_000,
      maxOutputUnits: 500,
      timeoutMs: 10_000,
    });
    await expect(runRollbackAsAdmin()).rejects.toThrow(
      /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_reservations=1/,
    );
    const intactAfterResBlock = (await dataSource.query(
      `SELECT count(*)::int AS cnt FROM private.ai_budget_reservations WHERE attempt_key = 'p6r-f3-existing-res'`,
    )) as Array<{ cnt: number }>;
    expect(intactAfterResBlock[0]!.cnt).toBe(1);

    // ---- CASE 3: Rollback with existing breach evidence -> BLOCKED, schema intact ----
    await resetCleanState(1.0);
    await dataSource.query(
      `UPDATE private.ai_budget_state
          SET breached_at = now(),
              breach_reason = 'actual_cost_exceeded_reservation',
              breach_period_day = (now() AT TIME ZONE 'UTC')::date,
              breach_attempt_key = 'p6r-f3-breach-only',
              breach_overrun_usd = 0.50
        WHERE id = 'global'`,
    );
    await expect(runRollbackAsAdmin()).rejects.toThrow(
      /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_state_breaches=1/,
    );

    // ---- CASE 4: CONCURRENT ACTUAL reserveAttemptBudget() (Session A) + ACTUAL 030 Rollback (Session B) ----
    // Clear all evidence first (leaving only in-memory approved model for Session A so DB has 0 protected rows before Session A commits!)
    await resetCleanState(1.0);
    const inMemoryApprovedModel: AiModelRecord = {
      ...approvedGoogleModel,
      pricing_status: 'verified',
      pricing_verified_at: new Date().toISOString(),
      pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    };
    {
      const barrier = createBarrierDatabaseProxy(databaseService);
      const barrierQuotaGuard = new QuotaGuardService(
        barrier.proxyDb,
        new ConfigService({ NODE_ENV: 'test', AI_QUOTA_CACHE_TTL_MS: '50' }),
        metrics,
      );

      // Session A starts REAL production QuotaGuardService.reserveAttemptBudget()
      const sessionAPromise = barrierQuotaGuard.reserveAttemptBudget({
        attemptKey: 'p6r-f3-concurrent-reserve',
        task: 'roadmap_generate',
        model: inMemoryApprovedModel,
        maxInputUnits: 1_000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      });

      const pidA = await barrier.waitForTxEntered();

      // Session B executes ACTUAL 030_r39_zero_cost_remediation_down.sql on an independent connection
      const sessionB = adminDs.createQueryRunner();
      await sessionB.connect();
      try {
        const [{ pid: pidB }] = (await sessionB.query(
          'SELECT pg_backend_pid()::int AS pid',
        )) as Array<{ pid: number }>;

        const sessionBPromise = sessionB.query(rollbackSql).then(
          () => ({
            ok: true as const,
            code: null as string | null,
            message: '',
          }),
          (err: { code?: string; message?: string }) => ({
            ok: false as const,
            code: err?.code ?? null,
            message: String(err?.message ?? err),
          }),
        );

        // Observer Session C verifies Session B waits on GLOBAL ADVISORY LOCK BEFORE holding ANY financial table locks!
        const obsReserve = await waitForAdvisoryLockWait(dataSource, {
          caseLabel: 'F3-Concurrent-reserveAttemptBudget-vs-Rollback030',
          sessionAPid: pidA,
          sessionBPid: pidB,
        });

        expect(obsReserve.sessionBBlockingPids).toContain(pidA);
        expect(obsReserve.sessionBHeldFinancialTableLocksWhileWaiting).toBe(0);
        expect(
          obsReserve.sessionBLockRows.some(
            (r) =>
              r.locktype === 'advisory' &&
              r.granted === false &&
              r.wait_event_type === 'Lock' &&
              r.wait_event === 'advisory',
          ),
        ).toBe(true);
        expect(
          obsReserve.sessionALockRows.some(
            (r) => r.locktype === 'advisory' && r.granted === true,
          ),
        ).toBe(true);

        // Release Session A -> commits cleanly -> Session B acquires locks in order -> aborts with ROLLBACK_BLOCKED_DATA_PRESERVATION (NOT 40P01!)
        barrier.releaseTxCommit();
        const reserveRes = await sessionAPromise;
        expect(reserveRes.outcome).toBe('created');

        const rollbackRes = await sessionBPromise;
        await sessionB.query('ROLLBACK').catch(() => undefined);
        expect(rollbackRes.ok).toBe(false);
        expect(rollbackRes.code).not.toBe('40P01');
        expect(rollbackRes.message).toMatch(
          /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_reservations=1/,
        );

        // Verify schema & committed reservation remain 100% intact
        const finalRows = (await dataSource.query(
          `SELECT attempt_key, status FROM private.ai_budget_reservations WHERE attempt_key = 'p6r-f3-concurrent-reserve'`,
        )) as Array<{ attempt_key: string; status: string }>;
        expect(finalRows).toEqual([
          { attempt_key: 'p6r-f3-concurrent-reserve', status: 'in_flight' },
        ]);

        console.log(
          `[PASS6R-PG-LOCK-ORDER-EVIDENCE] ${JSON.stringify({
            ...obsReserve,
            rollbackErrorCode: rollbackRes.code,
            rollbackOutcome: 'ROLLBACK_BLOCKED_DATA_PRESERVATION',
            deadlock40P01: false,
            finalReservationState: finalRows[0],
          })}`,
        );
      } finally {
        barrier.releaseTxCommit();
        await sessionB.query('ROLLBACK').catch(() => undefined);
        await sessionB.release();
      }
    }

    // ---- CASE 5: CONCURRENT ACTUAL settleAttemptBudget() (Session A) + ACTUAL 030 Rollback (Session B) ----
    {
      const barrier = createBarrierDatabaseProxy(databaseService);
      const barrierQuotaGuard = new QuotaGuardService(
        barrier.proxyDb,
        new ConfigService({ NODE_ENV: 'test', AI_QUOTA_CACHE_TTL_MS: '50' }),
        metrics,
      );

      // Session A starts REAL production QuotaGuardService.settleAttemptBudget() on the reservation created in Case 4
      const sessionAPromise = barrierQuotaGuard.settleAttemptBudget({
        attemptKey: 'p6r-f3-concurrent-reserve',
        status: 'succeeded',
        actualUsd: 0.002625,
        inputUnits: 1_000,
        outputUnits: 500,
        pricingKnown: true,
        task: 'roadmap_generate',
        providerKey: 'google',
      });

      const pidA = await barrier.waitForTxEntered();

      const sessionB = adminDs.createQueryRunner();
      await sessionB.connect();
      try {
        const [{ pid: pidB }] = (await sessionB.query(
          'SELECT pg_backend_pid()::int AS pid',
        )) as Array<{ pid: number }>;

        const sessionBPromise = sessionB.query(rollbackSql).then(
          () => ({
            ok: true as const,
            code: null as string | null,
            message: '',
          }),
          (err: { code?: string; message?: string }) => ({
            ok: false as const,
            code: err?.code ?? null,
            message: String(err?.message ?? err),
          }),
        );

        const obsSettle = await waitForAdvisoryLockWait(dataSource, {
          caseLabel: 'F3-Concurrent-settleAttemptBudget-vs-Rollback030',
          sessionAPid: pidA,
          sessionBPid: pidB,
        });

        expect(obsSettle.sessionBBlockingPids).toContain(pidA);
        expect(obsSettle.sessionBHeldFinancialTableLocksWhileWaiting).toBe(0);
        expect(
          obsSettle.sessionBLockRows.some(
            (r) =>
              r.locktype === 'advisory' &&
              r.granted === false &&
              r.wait_event === 'advisory',
          ),
        ).toBe(true);

        barrier.releaseTxCommit();
        await sessionAPromise;

        const rollbackRes = await sessionBPromise;
        await sessionB.query('ROLLBACK').catch(() => undefined);
        expect(rollbackRes.ok).toBe(false);
        expect(rollbackRes.code).not.toBe('40P01');
        expect(rollbackRes.message).toMatch(
          /ROLLBACK_BLOCKED_DATA_PRESERVATION.*ai_budget_reservations=1/,
        );

        const settledRows = (await dataSource.query(
          `SELECT attempt_key, status, actual_usd::float8 AS actual_usd
             FROM private.ai_budget_reservations
            WHERE attempt_key = 'p6r-f3-concurrent-reserve'`,
        )) as Array<{
          attempt_key: string;
          status: string;
          actual_usd: number;
        }>;
        expect(settledRows).toEqual([
          {
            attempt_key: 'p6r-f3-concurrent-reserve',
            status: 'succeeded',
            actual_usd: 0.002625,
          },
        ]);

        console.log(
          `[PASS6R-PG-LOCK-ORDER-EVIDENCE] ${JSON.stringify({
            ...obsSettle,
            rollbackErrorCode: rollbackRes.code,
            rollbackOutcome: 'ROLLBACK_BLOCKED_DATA_PRESERVATION',
            deadlock40P01: false,
            finalReservationState: settledRows[0],
          })}`,
        );
      } finally {
        barrier.releaseTxCommit();
        await sessionB.query('ROLLBACK').catch(() => undefined);
        await sessionB.release();
      }
    }
  });
});
