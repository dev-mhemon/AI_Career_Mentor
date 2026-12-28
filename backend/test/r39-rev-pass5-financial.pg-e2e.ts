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
import type { ModelRouterService } from '../src/ai/services/model-router.service.js';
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

const USER_ID = '55550000-0000-4000-8000-000000000010';
const PROMPT_ID = '55550000-0000-4000-8000-000000000020';

describe('R39-REV Pass-5 — Real PostgreSQL 17 Financial Hard-Cap, Overrun Circuit-Breaker, Pricing & Rollback TOCTOU', () => {
  let dataSource: DataSource;
  let databaseService: DatabaseService;
  let quotaGuard: QuotaGuardService;
  let pass5TestRegistry: TrustedPricingRegistry;
  let metrics: MetricsService;
  let verifiedModel: AiModelRecord;
  let legacyUnverifiedModel: AiModelRecord;

  const readMigration030 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/migrations/030_r39_zero_cost_remediation.sql',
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
  const readRollback030 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/rollbacks/030_r39_zero_cost_remediation_down.sql',
      ),
      'utf8',
    );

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
      extra: { max: 16 },
    });
    await dataSource.initialize();
    await assertDisposablePostgresConnection((sql: string) =>
      dataSource.query(sql),
    );

    databaseService = new DatabaseService(dataSource);
    metrics = new MetricsService();
    pass5TestRegistry = createTrustedPricingRegistry([
      ...DEFAULT_TRUSTED_PRICING_REGISTRY.listRecords(),
      ...[0.1, 0.25, 0.3, 0.5].map((rate) =>
        createTrustedPricingEvidenceRecord({
          evidenceId: `google:gemini-pass5-verified-test:p5-${rate}:2026-12`,
          evidenceVersion: '2026-12.test',
          providerKey: 'google',
          modelIdentifier: 'gemini-pass5-verified-test',
          pricingStatus: 'verified',
          inputPricePerMUnits: rate,
          outputPricePerMUnits: rate,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
      ),
    ]);
    quotaGuard = new QuotaGuardService(
      databaseService,
      new ConfigService({}),
      metrics,
      pass5TestRegistry,
    );

    await dataSource.query(
      `INSERT INTO auth.users (id, email)
         VALUES ($1::uuid, 'pass5-pg-test@example.test')
         ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.users (id, email, status)
         VALUES ($1::uuid, 'pass5-pg-test@example.test', 'active')
         ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );

    // Insert a nonzero model without explicit pricing_status (MUST default to 'unknown' per P5-004)
    const legacyRows = (await dataSource.query(
      `INSERT INTO public.ai_models (
           id, provider_key, model_identifier, display_name,
           input_price_per_m_units, output_price_per_m_units,
           approved_tasks, real_user_data_approved, fallback_rank, is_active
         ) VALUES (
           '55550000-0000-4000-8000-000000000030'::uuid,
           'google',
           'gemini-pass5-legacy-unknown-test',
           'Pass5 Legacy Unverified Test Model',
           0.75, 3.75,
           ARRAY['mentor_chat','roadmap_generate']::public.ai_task[],
           true, 20, true
         )
         ON CONFLICT (provider_key, model_identifier) DO UPDATE SET
           pricing_status = 'unknown',
           pricing_verified_at = NULL,
           pricing_source = NULL
         RETURNING id, provider_key, model_identifier, display_name,
                   input_price_per_m_units::float8 AS input_price_per_m_units,
                   output_price_per_m_units::float8 AS output_price_per_m_units,
                   pricing_status, pricing_verified_at, pricing_source,
                   approved_tasks::text[] AS approved_tasks,
                   real_user_data_approved, fallback_rank, is_active`,
    )) as AiModelRecord[];
    expect(legacyRows.length).toBe(1);
    legacyUnverifiedModel = legacyRows[0]!;

    // Insert an explicitly owner-verified model with full provenance for Pass-5 financial tests
    const verifiedRows = (await dataSource.query(
      `INSERT INTO public.ai_models (
           id, provider_key, model_identifier, display_name,
           input_price_per_m_units, output_price_per_m_units,
           pricing_status, pricing_verified_at, pricing_source,
           approved_tasks, real_user_data_approved, fallback_rank, is_active
         ) VALUES (
           '55550000-0000-4000-8000-000000000031'::uuid,
           'google',
           'gemini-pass5-verified-test',
           'Pass5 Verified Test Model',
           0.50, 0.50,
           'verified', now(), 'https://ai.google.dev/gemini-api/docs/pricing',
           ARRAY['mentor_chat','roadmap_generate']::public.ai_task[],
           true, 1, true
         )
         ON CONFLICT (provider_key, model_identifier) DO UPDATE SET
           pricing_status = 'verified',
           pricing_verified_at = now(),
           pricing_source = 'https://ai.google.dev/gemini-api/docs/pricing'
         RETURNING id, provider_key, model_identifier, display_name,
                   input_price_per_m_units::float8 AS input_price_per_m_units,
                   output_price_per_m_units::float8 AS output_price_per_m_units,
                   pricing_status, pricing_verified_at, pricing_source,
                   approved_tasks::text[] AS approved_tasks,
                   real_user_data_approved, fallback_rank, is_active`,
    )) as AiModelRecord[];
    verifiedModel = verifiedRows[0]!;

    await dataSource.query(
      `INSERT INTO public.prompt_versions (id, task, name, version, template_ref, template_hash, output_schema_id, is_active)
         VALUES ($1::uuid, 'mentor_chat', 'pass5-pg-prompt', 1, 'prompts/mentor_chat.v1.md', 'hash-p5', 'mentor_chat.v1', true)
         ON CONFLICT (id) DO NOTHING`,
      [PROMPT_ID],
    );
  });

  beforeEach(async () => {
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
         VALUES ('ai_budget.daily_usd_ceiling', '1.00'::jsonb, 'Pass-5 test daily ceiling')
         ON CONFLICT (config_key) DO UPDATE SET config_value = '1.00'::jsonb`,
    );
    quotaGuard.invalidateCache();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query('DELETE FROM private.ai_budget_reservations');
      await dataSource.query('DELETE FROM private.oauth_revocation_tokens');
      await dataSource.query('DELETE FROM public.ai_generations');
      await dataSource.query('DELETE FROM public.ai_requests');
      await dataSource.query(
        `UPDATE private.ai_budget_state
              SET breached_at = NULL, breach_reason = NULL, breach_period_day = NULL,
                  breach_attempt_key = NULL, breach_overrun_usd = 0,
                  cleared_at = NULL, cleared_by = NULL
            WHERE id = 'global'`,
      );
      await dataSource.query(
        `DELETE FROM public.ai_models WHERE id IN (
           '55550000-0000-4000-8000-000000000030'::uuid,
           '55550000-0000-4000-8000-000000000031'::uuid
         )`,
      );
      await dataSource.query(readMigration031()).catch(() => undefined);
      await dataSource.destroy();
    }
  });

  function modelWithExactReserve(usd: number): AiModelRecord {
    // With maxInputUnits=500_000 and maxOutputUnits=500_000 (1M total), rate=usd => exact reserved_usd=usd
    return {
      ...verifiedModel,
      input_price_per_m_units: usd,
      output_price_per_m_units: usd,
    };
  }

  it('P5-004: Legacy seeded nonzero Gemini model remains unknown (never auto-promoted), fails closed for interactive & background with 0 reservations, and DB constraint rejects verified without provenance', async () => {
    expect(legacyUnverifiedModel.pricing_status).toBe('unknown');

    for (const task of ['mentor_chat', 'roadmap_generate'] as const) {
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: `p5-pg-unverified-${task}`,
          task,
          model: legacyUnverifiedModel,
          maxInputUnits: 1000,
          maxOutputUnits: 500,
          timeoutMs: 8000,
        }),
      ).rejects.toMatchObject({ status: 503 });
    }

    const countRows = (await dataSource.query(
      `SELECT count(*)::int AS c FROM private.ai_budget_reservations`,
    )) as Array<{ c: number }>;
    expect(countRows[0]!.c).toBe(0);

    // DB check constraint MUST reject setting pricing_status='verified' without provenance
    await expect(
      dataSource.query(
        `UPDATE public.ai_models SET pricing_status = 'verified' WHERE id = $1::uuid`,
        [legacyUnverifiedModel.id],
      ),
    ).rejects.toThrow(/ck_ai_models_verified_pricing_provenance/);
  });

  it('P5-002: Persists full overrun without capping, trips durable circuit-breaker blocking subsequent paid dispatches across restarts, preserves unresolved exposure across UTC midnight, and enforces owner-controlled breach clearing', async () => {
    // 1. Reserve $0.25 under $1.00 ceiling, settle at $0.75 (simulated provider upper-bound violation -> $0.50 overrun)
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p5-overrun-cb-1',
      task: 'roadmap_generate',
      model: modelWithExactReserve(0.25),
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 15_000,
    });

    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p5-overrun-cb-1',
      status: 'succeeded',
      actualUsd: 0.75,
      inputUnits: 1_500_000,
      outputUnits: 1_500_000,
      pricingKnown: true,
      task: 'roadmap_generate',
      providerKey: 'google',
    });

    // Full actual cost and exact overrun preserved without capping
    const row = (await dataSource.query(
      `SELECT actual_usd::float8 AS actual_usd, overrun_usd::float8 AS overrun_usd, reconciliation_reason
           FROM private.ai_budget_reservations WHERE attempt_key = 'p5-overrun-cb-1'`,
    )) as Array<{
      actual_usd: number;
      overrun_usd: number;
      reconciliation_reason: string;
    }>;
    expect(row[0]).toEqual({
      actual_usd: 0.75,
      overrun_usd: 0.5,
      reconciliation_reason: 'actual_cost_exceeded_reservation',
    });

    // Circuit-breaker MUST be tripped durably in DB
    const breachState = await quotaGuard.getBudgetBreachState();
    expect(breachState.active).toBe(true);
    expect(breachState.breachReason).toBe('actual_cost_exceeded_reservation');
    expect(breachState.breachAttemptKey).toBe('p5-overrun-cb-1');
    expect(breachState.breachOverrunUsd).toBeCloseTo(0.5, 6);

    // Even a brand-new QuotaGuardService instance (worker restart) MUST block subsequent paid dispatches
    // (both background AND interactive!) even though $0.75 + $0.10 = $0.85 < $1.00!
    const restartedQuotaGuard = new QuotaGuardService(
      databaseService,
      new ConfigService({}),
      metrics,
      pass5TestRegistry,
    );
    for (const task of ['roadmap_generate', 'mentor_chat'] as const) {
      await expect(
        restartedQuotaGuard.reserveAttemptBudget({
          attemptKey: `p5-blocked-after-overrun-${task}`,
          task,
          model: modelWithExactReserve(0.1),
          maxInputUnits: 500_000,
          maxOutputUnits: 500_000,
          timeoutMs: 15_000,
        }),
      ).rejects.toMatchObject({ status: 503 });
    }

    // 2. Daily boundary test: insert an unresolved billing_unknown from 2 days ago (crossed midnight!)
    await dataSource.query(
      `INSERT INTO private.ai_budget_reservations (
           attempt_key, task, provider_key, model_id, status,
           reserved_usd, actual_usd, overrun_usd, pricing_known,
           expires_at, reconciled_at, reconciliation_reason, created_at
         ) VALUES (
           'p5-prior-day-unknown', 'roadmap_generate', 'google', $1::uuid, 'billing_unknown',
           0.40, 0, 0, true,
           now() - interval '47 hours', now() - interval '47 hours', 'lease_expired_outcome_unknown',
           now() - interval '48 hours'
         )`,
      [verifiedModel.id],
    );

    // Prior-day billing_unknown ($0.40) MUST still be counted alongside today's $0.75 => $1.15!
    const dailyExposure = await restartedQuotaGuard.getCurrentDailySpendUsd();
    expect(dailyExposure).toBeCloseTo(1.15, 6);

    // clearBudgetBreach MUST refuse (409) while unresolved billing_unknown remains
    await expect(
      restartedQuotaGuard.clearBudgetBreach({
        clearedBy: 'owner-admin',
        reason: 'attempted premature clear',
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Explicitly reconcile the prior-day billing_unknown to confirmed $0.10, then clear breach
    await restartedQuotaGuard.settleAttemptBudget({
      attemptKey: 'p5-prior-day-unknown',
      status: 'succeeded',
      actualUsd: 0.1,
      inputUnits: 100_000,
      outputUnits: 100_000,
      pricingKnown: true,
      allowReconciliation: true,
      reconciliationReason: 'owner_invoice_reconciled',
    });
    const cleared = await restartedQuotaGuard.clearBudgetBreach({
      clearedBy: 'owner-admin',
      reason: 'overrun investigated and reconciled',
    });
    expect(cleared.active).toBe(false);
    expect(cleared.clearedBy).toBe('owner-admin');
    expect(cleared.breachOverrunUsd).toBeCloseTo(0.5, 6);

    // Now a small $0.10 reservation under the remaining $0.15 headroom ($0.75 + $0.10 + $0.10 = $0.95 <= $1.00) succeeds!
    const admitted = await restartedQuotaGuard.reserveAttemptBudget({
      attemptKey: 'p5-after-clear-ok',
      task: 'roadmap_generate',
      model: modelWithExactReserve(0.1),
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 15_000,
    });
    expect(admitted.outcome).toBe('created');
  });

  it('P5-001 & P5-005: Real PostgreSQL integration verifies zero-token -> billing_unknown, generic HTTP 503 -> billing_unknown with no paid fallback, and logical-job duplicate retry block', async () => {
    // 1. Paid gateway returns (0, 0) -> persisted as billing_unknown with reserved_usd > 0
    const zeroAdapter: ProviderAdapter = {
      invoke: vi.fn(async () => ({
        output: {
          content: 'Zero token reply',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 0,
        outputUnits: 0,
        usageVerified: true,
        latencyMs: 15,
      })),
    };
    const buildGw = (adapter: ProviderAdapter, candidates: AiModelRecord[]) =>
      new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'Base prompt',
            templateHash: 'hash-p5',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates,
            totalApprovedCount: candidates.length,
            quarantinedCount: 0,
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        {
          validate: vi.fn((_t, _s, o) => o),
        } as unknown as OutputValidatorService,
        adapter,
        undefined,
        new ConfigService({}),
        metrics,
      );

    const zeroRes = await buildGw(zeroAdapter, [verifiedModel]).execute(
      {
        request_id: '55551001-0001-4001-8001-000000000001',
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'zero-token-pg' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-p5-pg-zero',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      },
      { persistTelemetry: false },
    );

    const zeroRows = (await dataSource.query(
      `SELECT status, reserved_usd::float8 AS reserved_usd, actual_usd::float8 AS actual_usd, reconciliation_reason
           FROM private.ai_budget_reservations WHERE attempt_key = $1`,
      [zeroRes.attempt_key],
    )) as Array<{
      status: string;
      reserved_usd: number;
      actual_usd: number;
      reconciliation_reason: string;
    }>;
    expect(zeroRows).toHaveLength(1);
    expect(zeroRows[0]!.status).toBe('billing_unknown');
    expect(zeroRows[0]!.reserved_usd).toBeGreaterThan(0);
    expect(zeroRows[0]!.actual_usd).toBe(0);
    expect(zeroRows[0]!.reconciliation_reason).toBe('zero_input_usage');

    // 2. Generic HTTP 503 after dispatch -> NO paid fallback (1 call), billing_unknown persisted
    const invoke503 = vi.fn(async () => {
      throw new ProviderInvocationError(
        'rate_limit',
        'Google Gemini provider temporarily unavailable',
        503,
        undefined,
        { classification: 'provider_unavailable' },
      );
    });
    const fallbackModel: AiModelRecord = {
      ...verifiedModel,
      id: '55550000-0000-4000-8000-000000000032',
      fallback_rank: 2,
    };
    await expect(
      buildGw({ invoke: invoke503 }, [verifiedModel, fallbackModel]).execute(
        {
          request_id: '55551005-0005-4005-8005-000000000005',
          task: 'mentor_chat',
          user_id: USER_ID,
          context: { topic: 'http-503-pg' },
          output_schema: 'mentor_chat.v1',
          language: 'en',
          idempotency_key: 'idem-p5-pg-503',
          budget: {
            max_input_units: 2000,
            max_output_units: 500,
            timeout_ms: 8000,
          },
        },
        { persistTelemetry: false },
      ),
    ).rejects.toBeInstanceOf(HttpException);
    expect(invoke503).toHaveBeenCalledTimes(1);

    const rows503 = (await dataSource.query(
      `SELECT logical_job_id, status, reserved_usd::float8 AS reserved_usd, reconciliation_reason
           FROM private.ai_budget_reservations
          WHERE reconciliation_reason = 'provider_503_outcome_unknown'`,
    )) as Array<{
      logical_job_id: string;
      status: string;
      reserved_usd: number;
      reconciliation_reason: string;
    }>;
    expect(rows503).toHaveLength(1);
    expect(rows503[0]!.status).toBe('billing_unknown');
    expect(rows503[0]!.reserved_usd).toBeGreaterThan(0);

    // Duplicate retry for the exact same logical_job_id MUST be blocked (already_billing_unknown)
    const blockedRetry = await quotaGuard.reserveAttemptBudget({
      attemptKey: `${rows503[0]!.logical_job_id}:w2:c0:${verifiedModel.id}`,
      logicalJobId: rows503[0]!.logical_job_id,
      task: 'mentor_chat',
      model: verifiedModel,
      maxInputUnits: 1000,
      maxOutputUnits: 500,
      timeoutMs: 8000,
    });
    expect(blockedRetry.outcome).toBe('already_billing_unknown');
    expect(blockedRetry.logicalJobBlocked).toBe(true);
  });

  it('P5-003: Real PostgreSQL concurrency tests prove rollback ACCESS EXCLUSIVE locks eliminate TOCTOU in BOTH Case A (writer commits first) and Case B (rollback locks first)', async () => {
    const rollbackSql = readRollback030();
    const migrationSql = readMigration030();

    const adminDs = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '56433'),
      username: process.env.DB_ADMIN_USER ?? 'supabase_admin',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME ?? 'r37_w4_e2e_r39_rev',
      extra: { max: 4 },
    });
    await adminDs.initialize();

    try {
      // ---- CASE A: Concurrent writer opens tx & inserts protected row BEFORE rollback runs ----
      // Rollback MUST wait for writer (blocked on ACCESS EXCLUSIVE), see committed row, and abort with ROLLBACK_BLOCKED_DATA_PRESERVATION!
      const writerQr = dataSource.createQueryRunner();
      const rollbackQr = adminDs.createQueryRunner();
      await writerQr.connect();
      await rollbackQr.connect();

      try {
        await writerQr.query('BEGIN');
        await writerQr.query(
          `INSERT INTO private.ai_budget_reservations (
               attempt_key, task, provider_key, model_id, status,
               reserved_usd, actual_usd, overrun_usd, pricing_known, expires_at
             ) VALUES (
               'p5-toctou-case-a', 'roadmap_generate', 'google', $1::uuid, 'in_flight',
               0.30, 0, 0, true, now() + interval '5 minutes'
             )`,
          [verifiedModel.id],
        );

        let rollbackFinished = false;
        const rollbackResultPromise = rollbackQr
          .query(rollbackSql)
          .then(
            () => ({ ok: true as const, err: null }),
            (err: unknown) => ({ ok: false as const, err }),
          )
          .finally(() => {
            rollbackFinished = true;
          });

        // Give rollback 150ms to reach LOCK TABLE ... IN ACCESS EXCLUSIVE MODE and verify it waits
        await new Promise((r) => setTimeout(r, 150));
        expect(rollbackFinished).toBe(false);

        // Writer commits protected evidence -> rollback unblocks, observes count=1, and MUST abort!
        await writerQr.query('COMMIT');
        const rollbackRes = await rollbackResultPromise;
        expect(rollbackRes.ok).toBe(false);
        expect(
          String((rollbackRes.err as Error)?.message ?? rollbackRes.err),
        ).toMatch(/ROLLBACK_BLOCKED_DATA_PRESERVATION/);
        await rollbackQr.query('ROLLBACK').catch(() => undefined);

        const preserved = (await dataSource.query(
          `SELECT count(*)::int AS c FROM private.ai_budget_reservations WHERE attempt_key = 'p5-toctou-case-a'`,
        )) as Array<{ c: number }>;
        expect(preserved[0]!.c).toBe(1);
      } finally {
        await writerQr.query('ROLLBACK').catch(() => undefined);
        await rollbackQr.query('ROLLBACK').catch(() => undefined);
        await writerQr.release();
        await rollbackQr.release();
      }

      // Clear test evidence (including verified pricing provenance on all non-synthetic models per P6-F4) so DB is clean for Case B
      await dataSource.query('DELETE FROM private.ai_budget_reservations');
      await dataSource.query('DELETE FROM private.oauth_revocation_tokens');
      await dataSource.query('DELETE FROM public.ai_generations');
      await dataSource.query(
        `UPDATE public.ai_models
            SET pricing_status = 'unknown',
                pricing_verified_at = NULL,
                pricing_source = NULL
          WHERE provider_key <> 'synthetic'`,
      );

      // ---- CASE B: Rollback acquires ACCESS EXCLUSIVE locks FIRST; concurrent writer CANNOT silently commit into table being dropped ----
      const lockHolderQr = adminDs.createQueryRunner();
      const concurrentWriterQr = dataSource.createQueryRunner();
      await lockHolderQr.connect();
      await concurrentWriterQr.connect();

      try {
        await lockHolderQr.query('BEGIN');
        await lockHolderQr.query(
          'LOCK TABLE private.ai_budget_reservations IN ACCESS EXCLUSIVE MODE',
        );
        await lockHolderQr.query(
          'LOCK TABLE private.ai_budget_state IN ACCESS EXCLUSIVE MODE',
        );
        await lockHolderQr.query(
          'LOCK TABLE private.oauth_revocation_tokens IN ACCESS EXCLUSIVE MODE',
        );
        await lockHolderQr.query(
          'LOCK TABLE public.ai_generations IN ACCESS EXCLUSIVE MODE',
        );
        await lockHolderQr.query(
          'LOCK TABLE public.ai_models IN ACCESS EXCLUSIVE MODE',
        );

        let writerSettled = false;
        const writerResultPromise = concurrentWriterQr
          .query(
            `INSERT INTO private.ai_budget_reservations (
                 attempt_key, task, provider_key, model_id, status,
                 reserved_usd, actual_usd, overrun_usd, pricing_known, expires_at
               ) VALUES (
                 'p5-toctou-case-b', 'roadmap_generate', 'google', $1::uuid, 'in_flight',
                 0.20, 0, 0, true, now() + interval '5 minutes'
               )`,
            [verifiedModel.id],
          )
          .then(
            () => ({ ok: true as const, err: null }),
            (err: unknown) => ({ ok: false as const, err }),
          )
          .finally(() => {
            writerSettled = true;
          });

        // Writer MUST remain blocked while rollback holds ACCESS EXCLUSIVE lock
        await new Promise((r) => setTimeout(r, 150));
        expect(writerSettled).toBe(false);

        // Execute the real rollback body inside the SAME locked transaction
        const rollbackBody = rollbackSql
          .replace(/^\s*BEGIN;\s*/m, '')
          .replace(/\s*COMMIT;\s*$/m, '');
        await lockHolderQr.query(rollbackBody);
        await lockHolderQr.query('COMMIT');

        // Concurrent writer MUST fail deterministically (table dropped) rather than silently committing lost evidence!
        const writerRes = await writerResultPromise;
        expect(writerRes.ok).toBe(false);
        expect(
          String((writerRes.err as Error)?.message ?? writerRes.err),
        ).toMatch(/does not exist|relation/i);

        // Cleanly reapply migration 030 as migration owner so the disposable DB is restored
        const reapplyQr = adminDs.createQueryRunner();
        await reapplyQr.connect();
        try {
          await reapplyQr.query(migrationSql);
          await reapplyQr.query(
            `UPDATE public.ai_models
                  SET pricing_status = 'verified',
                      pricing_verified_at = now(),
                      pricing_source = 'https://ai.google.dev/gemini-api/docs/pricing'
                WHERE id = $1::uuid`,
            [verifiedModel.id],
          );
        } finally {
          await reapplyQr.release();
        }
      } finally {
        await lockHolderQr.query('ROLLBACK').catch(() => undefined);
        await concurrentWriterQr.query('ROLLBACK').catch(() => undefined);
        await lockHolderQr.release();
        await concurrentWriterQr.release();
      }
    } finally {
      await adminDs.destroy();
    }
  });
});
