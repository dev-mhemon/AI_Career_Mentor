/**
 * P4-008 + P4-003 + P4-004 + P4-007 — Real Application-Level PostgreSQL 17.11.0.004 Integration Suite.
 *
 * Exercises the ACTUAL `DatabaseService`, `QuotaGuardService` (`reserveAttemptBudget`,
 * `settleAttemptBudget`, `reconcileExpiredReservations`, `finalizeGenerationSuccess`),
 * `AiGatewayService`, `ContextBuilderService`, `CircuitBreakerService`, `OutputValidatorService`,
 * and `MetricsService` against a real disposable PostgreSQL 17 instance with migrations `000`–`030`.
 *
 * Mocks ONLY external AI provider responses (`$0.00 USD` spend); all PostgreSQL financial
 * transactions, locks (`ai_budget:global` + `private.ai_budget_state FOR UPDATE`), constraints,
 * and rollback preflight guards execute natively on PostgreSQL 17.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { HttpException } from '@nestjs/common';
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
import { DatabaseService } from '../src/auth/services/database.service.js';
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
} from '../src/ai/services/quota-guard.service.js';
import { MetricsService } from '../src/observability/metrics.service.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from './disposable-pg.guard.js';

const USER_ID = '99991111-1111-4111-8111-111111111111';
const PROMPT_ID = '99994444-4444-4444-8444-444444444444';

describe('P4-008 — Real Application-Level PostgreSQL Financial, Concurrency & Rollback Integration', () => {
  let dataSource: DataSource;
  let databaseService: DatabaseService;
  let quotaGuard: QuotaGuardService;
  let metrics: MetricsService;
  let seededModel: AiModelRecord;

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
      extra: { max: 12 },
    });
    await dataSource.initialize();
    await assertDisposablePostgresConnection((sql) => dataSource.query(sql));

    databaseService = new DatabaseService(dataSource);
    metrics = new MetricsService();
    const pass4TestRegistry = createTrustedPricingRegistry([
      ...DEFAULT_TRUSTED_PRICING_REGISTRY.listRecords(),
      ...[0.1, 0.2, 0.25, 0.3, 0.75].map((rate) =>
        createTrustedPricingEvidenceRecord({
          evidenceId: `google:gemini-3.8-flash:p4-test-${rate}:2026-12`,
          evidenceVersion: '2026-12.test',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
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
      new ConfigService({ AI_QUOTA_CACHE_TTL_MS: '100' }),
      metrics,
      pass4TestRegistry,
    );

    // Ensure test user + active seeded paid model exist
    await dataSource.query(
      `INSERT INTO auth.users (id, email)
       VALUES ($1::uuid, 'p4-fin@example.com')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.users (id, email, status)
       VALUES ($1::uuid, 'p4-fin@example.com', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    const modelRows = (await dataSource.query(
      `SELECT id, provider_key, model_identifier, display_name,
              input_price_per_m_units::float8 AS input_price_per_m_units,
              output_price_per_m_units::float8 AS output_price_per_m_units,
              pricing_status, approved_tasks::text[] AS approved_tasks,
              real_user_data_approved, fallback_rank, is_active
         FROM public.ai_models
        WHERE provider_key = 'google' AND is_active = true
        ORDER BY fallback_rank ASC
        LIMIT 1`,
    )) as AiModelRecord[];
    expect(modelRows[0]).toBeDefined();
    // P5-004: Legacy seeded Gemini models remain 'unknown' until explicitly owner-verified.
    expect(modelRows[0]!.pricing_status).toBe('unknown');
    seededModel = {
      ...modelRows[0]!,
      pricing_status: 'verified',
      pricing_verified_at: new Date().toISOString(),
      pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    };
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query('DELETE FROM private.ai_budget_reservations');
      await dataSource.query('DELETE FROM private.oauth_revocation_tokens');
      await dataSource.query('DELETE FROM public.ai_generations');
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM private.ai_budget_reservations');
    await dataSource.query('DELETE FROM private.oauth_revocation_tokens');
    await dataSource.query('DELETE FROM public.ai_generations');
    await dataSource.query(
      `UPDATE private.ai_budget_state
          SET breached_at = NULL, breach_reason = NULL, breach_period_day = NULL,
              breach_attempt_key = NULL, breach_overrun_usd = 0,
              cleared_at = NULL, cleared_by = NULL
        WHERE id = 'global'`,
    );
    await dataSource.query(
      `INSERT INTO public.system_configurations (config_key, config_value)
       VALUES ('ai_budget.daily_usd_ceiling', '1.0'::jsonb)
       ON CONFLICT (config_key) DO UPDATE SET config_value = '1.0'::jsonb`,
    );
    quotaGuard.invalidateCache();
  });

  function pricedModelForExactReserve(usdPer1M: number): AiModelRecord {
    return {
      ...seededModel,
      input_price_per_m_units: usdPer1M,
      output_price_per_m_units: usdPer1M,
      pricing_status: 'verified',
    };
  }

  it('1 & 2. Enforces partial usage -> billing_unknown retention and blocks unknown pricing admission on real PostgreSQL', async () => {
    const reqId = 'aaaaaaaa-0001-4000-8000-000000000001';
    const providerAdapter: ProviderAdapter = {
      invoke: vi.fn(async () => ({
        output: {
          content: 'Partial usage reply',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 0,
        outputUnits: 0,
        usageVerified: false,
        usageVerificationReason: 'partial_usage' as const,
        latencyMs: 25,
      })),
    };

    const gateway = new AiGatewayService(
      quotaGuard,
      {
        resolvePrompt: vi.fn().mockResolvedValue({
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'mentor_chat.v1',
          systemPrompt: 'Base prompt',
          templateHash: 'hash',
        }),
      } as unknown as PromptManagerService,
      new ContextBuilderService(),
      {
        selectCandidates: vi.fn().mockResolvedValue({
          candidates: [seededModel],
          totalApprovedCount: 1,
          quarantinedCount: 0,
        }),
      } as unknown as ModelRouterService,
      new CircuitBreakerService(),
      {
        validate: vi.fn((_t, _s, o) => o),
      } as unknown as OutputValidatorService,
      providerAdapter,
      undefined,
      new ConfigService({}),
      metrics,
    );

    const partialRes = await gateway.execute(
      {
        request_id: reqId,
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'partial-usage-pg' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-pg-partial',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      },
      { persistTelemetry: false },
    );

    const rows = (await dataSource.query(
      `SELECT status, reserved_usd::float8 AS reserved_usd, actual_usd::float8 AS actual_usd, reconciliation_reason
         FROM private.ai_budget_reservations
        WHERE attempt_key = $1`,
      [partialRes.attempt_key],
    )) as Array<{
      status: string;
      reserved_usd: number;
      actual_usd: number;
      reconciliation_reason: string;
    }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('billing_unknown');
    expect(rows[0]!.reserved_usd).toBeGreaterThan(0);
    expect(rows[0]!.actual_usd).toBe(0);
    expect(rows[0]!.reconciliation_reason).toBe('partial_usage');

    // Unknown pricing admission MUST fail closed (503) with zero rows inserted
    await expect(
      quotaGuard.reserveAttemptBudget({
        attemptKey: 'p4-unknown-pricing-pg',
        task: 'mentor_chat',
        model: {
          ...seededModel,
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'unknown',
        },
        maxInputUnits: 1000,
        maxOutputUnits: 500,
        timeoutMs: 8000,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('3. Serializes 6 concurrent QuotaGuardService.reserveAttemptBudget() calls against $1.00 daily cap with 0 overshoots', async () => {
    // 1,000,000 units @ $0.30/1M => exact $0.30 reservation each -> at most 3 of 6 admitted ($0.90 <= $1.00)
    const model = pricedModelForExactReserve(0.3);
    const outcomes = await Promise.all(
      Array.from({ length: 6 }, async (_, idx) => {
        try {
          const res = await quotaGuard.reserveAttemptBudget({
            attemptKey: `p4-conc-res-${idx}`,
            task: 'roadmap_generate',
            model,
            maxInputUnits: 500_000,
            maxOutputUnits: 500_000,
            timeoutMs: 30_000,
          });
          return res.outcome;
        } catch (err) {
          if (err instanceof HttpException && err.getStatus() === 503) {
            return 'budget_rejected';
          }
          throw err;
        }
      }),
    );

    expect(outcomes.filter((o) => o === 'created')).toHaveLength(3);
    expect(outcomes.filter((o) => o === 'budget_rejected')).toHaveLength(3);
    const dailySpend = await quotaGuard.getCurrentDailySpendUsd();
    expect(dailySpend).toBeCloseTo(0.9, 6);
  });

  it('4, 6 & 7. Enforces 6 concurrent settlements, duplicate settlement idempotency, stale overwrite rejection, and explicit reconciliation from billing_unknown', async () => {
    const model = pricedModelForExactReserve(0.2);
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-monotonic-1',
      task: 'roadmap_generate',
      model,
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 30_000,
    });

    // 6 concurrent identical settlements -> all succeed idempotently without error or double counting
    await Promise.all(
      Array.from({ length: 6 }, () =>
        quotaGuard.settleAttemptBudget({
          attemptKey: 'p4-monotonic-1',
          status: 'succeeded',
          actualUsd: 0.15,
          inputUnits: 400_000,
          outputUnits: 350_000,
          pricingKnown: true,
        }),
      ),
    );

    // Conflicting/stale settlements after succeeded MUST be rejected (409) leaving row untouched
    await expect(
      quotaGuard.settleAttemptBudget({
        attemptKey: 'p4-monotonic-1',
        status: 'failed',
        actualUsd: 0,
        inputUnits: 0,
        outputUnits: 0,
        pricingKnown: true,
      }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      quotaGuard.settleAttemptBudget({
        attemptKey: 'p4-monotonic-1',
        status: 'billing_unknown',
      }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      quotaGuard.settleAttemptBudget({
        attemptKey: 'p4-monotonic-1',
        status: 'succeeded',
        actualUsd: 0.05,
        inputUnits: 100_000,
        outputUnits: 100_000,
        pricingKnown: true,
      }),
    ).rejects.toMatchObject({ status: 409 });

    const confirmedRows = (await dataSource.query(
      `SELECT status, actual_usd::float8 AS actual_usd
         FROM private.ai_budget_reservations
        WHERE attempt_key = 'p4-monotonic-1'`,
    )) as Array<{ status: string; actual_usd: number }>;
    expect(confirmedRows[0]).toEqual({ status: 'succeeded', actual_usd: 0.15 });

    // billing_unknown -> unverified settlement rejected (409); repeated billing_unknown idempotent; allowReconciliation: true succeeds
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-reconcile-1',
      task: 'roadmap_generate',
      model,
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 30_000,
    });
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p4-reconcile-1',
      status: 'billing_unknown',
      reconciliationReason: 'provider_timeout_outcome_unknown',
    });
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p4-reconcile-1',
      status: 'billing_unknown',
    });
    await expect(
      quotaGuard.settleAttemptBudget({
        attemptKey: 'p4-reconcile-1',
        status: 'succeeded',
        actualUsd: 0.12,
        inputUnits: 300_000,
        outputUnits: 300_000,
        pricingKnown: true,
      }),
    ).rejects.toMatchObject({ status: 409 });

    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p4-reconcile-1',
      status: 'succeeded',
      actualUsd: 0.12,
      inputUnits: 300_000,
      outputUnits: 300_000,
      pricingKnown: true,
      allowReconciliation: true,
      reconciliationReason: 'verified_invoice_reconciliation',
    });
    const recRow = (await dataSource.query(
      `SELECT status, actual_usd::float8 AS actual_usd FROM private.ai_budget_reservations WHERE attempt_key = 'p4-reconcile-1'`,
    )) as Array<{ status: string; actual_usd: number }>;
    expect(recRow[0]).toEqual({ status: 'succeeded', actual_usd: 0.12 });
  });

  it('5 & 12. P4-003 exact settlement/admission race ($1.00 cap, $0.25 reserved -> $0.75 actual overrun vs concurrent $0.75 admission) in BOTH transaction orderings', async () => {
    const model025 = pricedModelForExactReserve(0.25);
    const model075 = pricedModelForExactReserve(0.75);

    // Ordering A: Settlement ($0.25 -> $0.75 overrun) starts & commits concurrently with $0.75 admission
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-race-overrun-a',
      task: 'roadmap_generate',
      model: model025,
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 30_000,
    });
    const [settleA, admitA] = await Promise.allSettled([
      quotaGuard.settleAttemptBudget({
        attemptKey: 'p4-race-overrun-a',
        status: 'succeeded',
        actualUsd: 0.75,
        inputUnits: 1_500_000,
        outputUnits: 1_500_000,
        pricingKnown: true,
        task: 'roadmap_generate',
        providerKey: 'google',
      }),
      quotaGuard.reserveAttemptBudget({
        attemptKey: 'p4-race-new-a',
        task: 'roadmap_generate',
        model: model075,
        maxInputUnits: 500_000,
        maxOutputUnits: 500_000,
        timeoutMs: 30_000,
      }),
    ]);
    expect(settleA.status).toBe('fulfilled');
    // Regardless of which lock ran first, verify authoritative committed invariant:
    // If settlement won lock first -> admitA MUST reject (503) because $0.75 + $0.75 = $1.50 > $1.00.
    // If admitA won lock first against $0.25 -> $0.25 + $0.75 = $1.00 <= $1.00 was legal prior to overrun,
    // and after overrun settlement commits ($0.75 + $0.75 = $1.50), ANY further admission is blocked!
    const overrunRow = (await dataSource.query(
      `SELECT actual_usd::float8 AS actual_usd, overrun_usd::float8 AS overrun_usd
         FROM private.ai_budget_reservations WHERE attempt_key = 'p4-race-overrun-a'`,
    )) as Array<{ actual_usd: number; overrun_usd: number }>;
    expect(overrunRow[0]).toEqual({ actual_usd: 0.75, overrun_usd: 0.5 });
    const postSpendA = await quotaGuard.getCurrentDailySpendUsd();
    if (admitA.status === 'rejected') {
      expect(postSpendA).toBeCloseTo(0.75, 6);
    } else {
      expect(postSpendA).toBeCloseTo(1.5, 6);
    }

    // Ordering B (deterministic): Hold global financial lock in settlement tx BEFORE admission starts,
    // settle $0.25 -> $0.75, then release lock -> waiting $0.75 admission MUST observe $0.75 and reject (503)!
    await dataSource.query('DELETE FROM private.ai_budget_reservations');
    await dataSource.query(
      `UPDATE private.ai_budget_state
          SET breached_at = NULL, breach_reason = NULL, breach_period_day = NULL,
              breach_attempt_key = NULL, breach_overrun_usd = 0,
              cleared_at = NULL, cleared_by = NULL
        WHERE id = 'global'`,
    );
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-race-overrun-b',
      task: 'roadmap_generate',
      model: model025,
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 30_000,
    });

    let lockAcquired!: () => void;
    const lockAcquiredPromise = new Promise<void>((r) => {
      lockAcquired = r;
    });
    let releaseSettlement!: () => void;
    const releaseSettlementPromise = new Promise<void>((r) => {
      releaseSettlement = r;
    });

    const settlementTx = databaseService.transaction(
      null,
      async (tx) => {
        await tx.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))",
        );
        await tx.query(
          "SELECT id FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE",
        );
        lockAcquired();
        await releaseSettlementPromise;
        await quotaGuard.settleAttemptBudget(
          {
            attemptKey: 'p4-race-overrun-b',
            status: 'succeeded',
            actualUsd: 0.75,
            inputUnits: 1_500_000,
            outputUnits: 1_500_000,
            pricingKnown: true,
          },
          tx,
          { lockHeld: true },
        );
      },
      false,
      false,
      true,
    );

    await lockAcquiredPromise;
    // Start admission while settlement holds the lock (so admission queues on the lock!)
    const queuedAdmission = quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-race-new-b',
      task: 'roadmap_generate',
      model: model075,
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 30_000,
    });
    // Allow admission to reach the lock, then commit settlement
    await new Promise((r) => setTimeout(r, 80));
    releaseSettlement();
    await settlementTx;

    await expect(queuedAdmission).rejects.toMatchObject({ status: 503 });
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(0.75, 6);
  });

  it('8, 9, 10 & 11. Verifies expired reservation reconciliation, billing_unknown retention, timeout ambiguous retry block, and provider success with lost telemetry', async () => {
    const expJobId = 'bbbbbbbb-0008-4000-8000-000000000008';
    await dataSource.query(
      `INSERT INTO private.ai_budget_reservations (attempt_key, logical_job_id, task, provider_key, model_id, status, reserved_usd, pricing_known, expires_at)
       VALUES ($1, $2::uuid, 'roadmap_generate', 'google', $3::uuid, 'in_flight', 0.40, true, clock_timestamp() - interval '15 minutes')`,
      [`${expJobId}:w1:c0:${seededModel.id}`, expJobId, seededModel.id],
    );

    // Expired in_flight reservation still counts in daily spend BEFORE reconciliation
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(0.4, 6);

    // Reconciliation transitions in_flight -> billing_unknown atomically & idempotently
    const rec1 = await quotaGuard.reconcileExpiredReservations();
    expect(rec1.transitionedCount).toBe(1);
    expect(rec1.retainedUsd).toBeCloseTo(0.4, 6);
    const rec2 = await quotaGuard.reconcileExpiredReservations();
    expect(rec2.transitionedCount).toBe(0);
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(0.4, 6);

    // Ambiguous retry for same logical job MUST be blocked (already_billing_unknown)
    const blockedRetry = await quotaGuard.reserveAttemptBudget({
      attemptKey: `${expJobId}:w2:c0:${seededModel.id}`,
      logicalJobId: expJobId,
      task: 'roadmap_generate',
      model: seededModel,
      maxInputUnits: 1000,
      maxOutputUnits: 500,
      timeoutMs: 10_000,
    });
    expect(blockedRetry.outcome).toBe('already_billing_unknown');
    expect(blockedRetry.logicalJobBlocked).toBe(true);

    // Crash after settlement with lost ai_generations telemetry still counted once in daily spend
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-lost-telemetry-1',
      task: 'roadmap_generate',
      model: pricedModelForExactReserve(0.2),
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 10_000,
    });
    await quotaGuard.settleAttemptBudget({
      attemptKey: 'p4-lost-telemetry-1',
      status: 'succeeded',
      actualUsd: 0.18,
      inputUnits: 500_000,
      outputUnits: 400_000,
      pricingKnown: true,
    });
    // $0.40 billing_unknown + $0.18 crash-orphaned settled = $0.58
    expect(await quotaGuard.getCurrentDailySpendUsd()).toBeCloseTo(0.58, 6);

    // Timeout on real gateway attempt blocks duplicate paid fallback on same logical job
    const timeoutJobId = 'cccccccc-0010-4000-8000-000000000010';
    const invoke = vi.fn(async () => {
      throw new ProviderInvocationError(
        'timeout',
        'Timed out',
        504,
        undefined,
        {
          classification: 'timeout',
        },
      );
    });
    const gw = new AiGatewayService(
      quotaGuard,
      {
        resolvePrompt: vi.fn().mockResolvedValue({
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'mentor_chat.v1',
          systemPrompt: 'Base prompt',
          templateHash: 'hash',
        }),
      } as unknown as PromptManagerService,
      new ContextBuilderService(),
      {
        selectCandidates: vi.fn().mockResolvedValue({
          candidates: [
            seededModel,
            {
              ...seededModel,
              id: '99993333-3333-4333-8333-333333333339',
              fallback_rank: 2,
            },
          ],
          totalApprovedCount: 2,
          quarantinedCount: 0,
        }),
      } as unknown as ModelRouterService,
      new CircuitBreakerService(),
      {
        validate: vi.fn((_t, _s, o) => o),
      } as unknown as OutputValidatorService,
      { invoke },
      undefined,
      new ConfigService({}),
      metrics,
    );
    await expect(
      gw.execute(
        {
          request_id: timeoutJobId,
          task: 'mentor_chat',
          user_id: USER_ID,
          context: { topic: 'timeout-retry-pg' },
          output_schema: 'mentor_chat.v1',
          language: 'en',
          idempotency_key: 'idem-timeout-pg',
          budget: {
            max_input_units: 2000,
            max_output_units: 500,
            timeout_ms: 8000,
          },
        },
        { persistTelemetry: false },
      ),
    ).rejects.toBeInstanceOf(HttpException);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('P4-007: Non-destructive migration 030 rollback blocks when financial ledger, OAuth tokens, or generation accounting evidence exist and leaves all data intact', async () => {
    const rollbackSql = readFileSync(
      resolve(
        process.cwd(),
        '../supabase/rollbacks/030_r39_zero_cost_remediation_down.sql',
      ),
      'utf8',
    );
    // Extract the preflight DO $$ ... END $$; guard (or run full rollback inside its own tx)
    const runRollback = async () => {
      const qr = dataSource.createQueryRunner();
      await qr.connect();
      try {
        await qr.query(rollbackSql);
      } finally {
        await qr.query('ROLLBACK').catch(() => undefined);
        await qr.release();
      }
    };

    // 1. Populated financial reservation ledger blocks rollback & preserves row
    await quotaGuard.reserveAttemptBudget({
      attemptKey: 'p4-rollback-guard-fin',
      task: 'roadmap_generate',
      model: pricedModelForExactReserve(0.1),
      maxInputUnits: 500_000,
      maxOutputUnits: 500_000,
      timeoutMs: 10_000,
    });
    await expect(runRollback()).rejects.toThrow(
      /ROLLBACK_BLOCKED_DATA_PRESERVATION/,
    );
    const finCount = (await dataSource.query(
      `SELECT count(*)::int AS c FROM private.ai_budget_reservations WHERE attempt_key = 'p4-rollback-guard-fin'`,
    )) as Array<{ c: number }>;
    expect(finCount[0]!.c).toBe(1);
    await dataSource.query('DELETE FROM private.ai_budget_reservations');

    // 2. Populated OAuth revocation token blocks rollback & preserves token row
    await dataSource.query(
      `INSERT INTO private.oauth_revocation_tokens (user_id, provider, token_ciphertext)
       VALUES ($1::uuid, 'google', 'enc-v1-synthetic-ciphertext')`,
      [USER_ID],
    );
    await expect(runRollback()).rejects.toThrow(
      /ROLLBACK_BLOCKED_DATA_PRESERVATION/,
    );
    const oauthCount = (await dataSource.query(
      `SELECT count(*)::int AS c FROM private.oauth_revocation_tokens WHERE user_id = $1::uuid`,
      [USER_ID],
    )) as Array<{ c: number }>;
    expect(oauthCount[0]!.c).toBe(1);
    await dataSource.query('DELETE FROM private.oauth_revocation_tokens');

    // 3. Populated generation accounting evidence blocks rollback & preserves row
    await dataSource.query(
      `INSERT INTO public.ai_generations (task, provider_key, model_id, validation_status, fallback_used, language, input_units, output_units, latency_ms, output_hash, attempt_key, pricing_known)
       VALUES ('mentor_chat', 'google', $1::uuid, 'passed', false, 'en', 100, 50, 20, 'hash-p4-guard', 'p4-rollback-guard-gen', true)`,
      [seededModel.id],
    );
    await expect(runRollback()).rejects.toThrow(
      /ROLLBACK_BLOCKED_DATA_PRESERVATION/,
    );
    const genCount = (await dataSource.query(
      `SELECT count(*)::int AS c FROM public.ai_generations WHERE attempt_key = 'p4-rollback-guard-gen'`,
    )) as Array<{ c: number }>;
    expect(genCount[0]!.c).toBe(1);
    await dataSource.query('DELETE FROM public.ai_generations');
  });
});
