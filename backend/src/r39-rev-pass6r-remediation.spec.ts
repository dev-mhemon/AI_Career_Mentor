import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_TASKS, type AiModelRecord, type AiTask } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from './ai/services/context-builder.service.js';
import { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import type { ProviderAdapter } from './ai/services/provider.adapter.js';
import {
  BUDGET_BREACH_REASON_DAILY_CEILING,
  BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
  DAILY_USD_CEILING_CONFIG_KEY,
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  QuotaGuardService,
  classifyBudgetBreachState,
  computePricingEvidenceDigest,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  evaluateBudgetBreachForTask,
  evaluateModelPricing,
  isApprovedProviderPricingUrl,
  isMeaningfulPricingSource,
  parseBudgetBreachState,
  type TrustedPricingRegistry,
} from './ai/services/quota-guard.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { MetricsService } from './observability/metrics.service.js';

const USER_ID = '77770000-0000-4000-8000-000000000001';
const PROMPT_ID = '77770000-0000-4000-8000-000000000002';
const MODEL_GOOGLE_ID = '77770000-0000-4000-8000-000000000011';
const MODEL_OPENAI_ID = '77770000-0000-4000-8000-000000000012';
const MODEL_ANTHROPIC_ID = '77770000-0000-4000-8000-000000000013';
const MODEL_GOOGLE_FREE_ID = '77770000-0000-4000-8000-000000000014';

function makeGoogleModel(
  overrides: Partial<AiModelRecord> = {},
): AiModelRecord {
  return {
    id: MODEL_GOOGLE_ID,
    provider_key: 'google',
    model_identifier: 'gemini-3.8-flash',
    display_name: 'Google Gemini 3.8 Flash',
    input_price_per_m_units: 0.75,
    output_price_per_m_units: 3.75,
    pricing_status: 'verified',
    pricing_verified_at: new Date().toISOString(),
    pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    approved_tasks: [...AI_TASKS],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

interface MockBudgetStateRow {
  id: string;
  breached_at: string | null;
  breach_reason: string | null;
  breach_period_day: string | null;
  breach_attempt_key: string | null;
  breach_overrun_usd: number | string | null;
  cleared_at: string | null;
  cleared_by: string | null;
}

function makeStatefulBudgetDb(initial?: {
  budgetState?: Partial<MockBudgetStateRow>;
  dailyCeiling?: number;
  dailySpendUsd?: number;
  usedQuotaCount?: number;
  userQuotaLimit?: number;
}) {
  const state: MockBudgetStateRow = {
    id: 'global',
    breached_at: null,
    breach_reason: null,
    breach_period_day: null,
    breach_attempt_key: null,
    breach_overrun_usd: 0,
    cleared_at: null,
    cleared_by: null,
    ...initial?.budgetState,
  };
  let dailySpendUsd = initial?.dailySpendUsd ?? 1.05;
  let usedQuotaCount = initial?.usedQuotaCount ?? 0;
  const dailyCeiling = initial?.dailyCeiling ?? 1.0;
  const userQuotaLimit = initial?.userQuotaLimit ?? 2;
  const reservations = new Map<
    string,
    {
      status: string;
      reserved_usd: number;
      actual_usd: number;
      overrun_usd: number;
      input_units: number;
      output_units: number;
      pricing_known: boolean;
    }
  >();

  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM public.system_configurations')) {
      const key = String(params?.[0] ?? '');
      if (key === DAILY_USD_CEILING_CONFIG_KEY) {
        return [{ config_value: dailyCeiling }];
      }
      if (key.startsWith('ai_quota.')) {
        return [{ config_value: userQuotaLimit }];
      }
      return [];
    }
    if (sql.includes('FROM private.ai_budget_state')) {
      return [{ ...state }];
    }
    if (sql.includes('UPDATE private.ai_budget_state')) {
      const isOverrunUpdate = sql.includes(
        `'${BUDGET_BREACH_REASON_RESERVATION_OVERRUN}'`,
      );
      const isDailyCeilingUpdate = sql.includes(
        `'${BUDGET_BREACH_REASON_DAILY_CEILING}'`,
      );
      if (isOverrunUpdate) {
        const attemptKey = String(params?.[0] ?? '');
        const overrunUsd = Number(params?.[1] ?? 0);
        const alreadyActive =
          state.breached_at !== null && state.cleared_at === null;
        const alreadyOverrun =
          alreadyActive &&
          state.breach_reason === BUDGET_BREACH_REASON_RESERVATION_OVERRUN;
        if (!alreadyActive) {
          state.breached_at = new Date().toISOString();
          state.breach_period_day = new Date().toISOString().slice(0, 10);
        }
        state.breach_reason = BUDGET_BREACH_REASON_RESERVATION_OVERRUN;
        if (!alreadyOverrun || !state.breach_attempt_key) {
          state.breach_attempt_key = attemptKey;
        }
        state.breach_overrun_usd = alreadyOverrun
          ? Math.max(Number(state.breach_overrun_usd ?? 0), overrunUsd)
          : overrunUsd;
        state.cleared_at = null;
        state.cleared_by = null;
      } else if (isDailyCeilingUpdate) {
        const hasActive =
          state.breached_at !== null && state.cleared_at === null;
        if (!hasActive) {
          state.breached_at = new Date().toISOString();
          state.breach_reason = BUDGET_BREACH_REASON_DAILY_CEILING;
          state.breach_period_day = new Date().toISOString().slice(0, 10);
          state.breach_attempt_key = String(params?.[0] ?? '');
          state.breach_overrun_usd = 0;
          state.cleared_at = null;
          state.cleared_by = null;
        }
      } else if (sql.includes('SET cleared_at =')) {
        state.cleared_at = new Date().toISOString();
        state.cleared_by = String(params?.[0] ?? 'owner');
        return [[{ ...state }], 1];
      }
      return [];
    }
    if (sql.includes('daily_spend_usd')) {
      return [{ daily_spend_usd: dailySpendUsd }];
    }
    if (sql.includes('AS used_count')) {
      return [{ used_count: usedQuotaCount }];
    }
    if (sql.includes('INSERT INTO public.ai_requests')) {
      return [{ id: '77770000-0000-4000-8000-000000000099' }];
    }
    if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
      const key = String(params?.[0]);
      const reservedUsd = Number(params?.[7] ?? 0);
      if (reservations.has(key)) return [];
      reservations.set(key, {
        status: 'in_flight',
        reserved_usd: reservedUsd,
        actual_usd: 0,
        overrun_usd: 0,
        input_units: 0,
        output_units: 0,
        pricing_known: Boolean(params?.[8]),
      });
      return [{ id: `res-${key}` }];
    }
    if (
      sql.includes('FROM private.ai_budget_reservations') &&
      sql.includes('FOR UPDATE')
    ) {
      const key = String(params?.[0]);
      const existing = reservations.get(key);
      return existing ? [{ id: `res-${key}`, ...existing }] : [];
    }
    if (sql.includes('UPDATE private.ai_budget_reservations')) {
      const key = String(params?.[0]);
      const nextStatus = String(params?.[1]);
      const nextActual = Number(params?.[2] ?? 0);
      const existing = reservations.get(key);
      if (!existing) return [];
      existing.status = nextStatus;
      existing.actual_usd = nextStatus === 'billing_unknown' ? 0 : nextActual;
      existing.overrun_usd =
        nextStatus === 'billing_unknown'
          ? 0
          : Math.max(0, nextActual - existing.reserved_usd);
      existing.input_units = Number(params?.[3] ?? 0);
      existing.output_units = Number(params?.[4] ?? 0);
      existing.pricing_known = Boolean(params?.[5]);
      return [
        {
          id: `res-${key}`,
          reserved_usd: existing.reserved_usd,
          actual_usd: existing.actual_usd,
          overrun_usd: existing.overrun_usd,
        },
      ];
    }
    return [];
  });

  const db = {
    query,
    transaction: vi.fn(async (_u, op) => op({ query })),
  } as unknown as DatabaseService;

  return {
    db,
    query,
    state,
    reservations,
    setDailySpend: (v: number) => {
      dailySpendUsd = v;
    },
    setUsedQuotaCount: (v: number) => {
      usedQuotaCount = v;
    },
  };
}

describe('R39-REV Pass-6R — Three-Finding Minimal Corrective Remediation Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Finding 1 (P0): Reason-Aware Budget Circuit-Breaker & C08 Interactive Exemptions', () => {
    it('classifies daily-ceiling-only, reservation-overrun, cleared, unknown, and contradictory breach states deterministically', () => {
      const nowIso = new Date().toISOString();

      // Case A: clean daily-ceiling-only breach
      const dailyOnly = parseBudgetBreachState({
        id: 'global',
        breached_at: nowIso,
        breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
        breach_period_day: '2026-12-08',
        breach_attempt_key: 'bg-1',
        breach_overrun_usd: 0,
        cleared_at: null,
        cleared_by: null,
      });
      expect(classifyBudgetBreachState(dailyOnly)).toBe('daily_ceiling_only');
      expect(evaluateBudgetBreachForTask(dailyOnly, 'mentor_chat')).toEqual({
        allowed: true,
        classification: 'daily_ceiling_only',
        reason: 'c08_interactive_exempt_daily_ceiling_only',
      });
      expect(evaluateBudgetBreachForTask(dailyOnly, 'practice_review')).toEqual(
        {
          allowed: true,
          classification: 'daily_ceiling_only',
          reason: 'c08_interactive_exempt_daily_ceiling_only',
        },
      );
      for (const gated of [
        'goal_interpretation',
        'roadmap_generate',
        'roadmap_revision',
        'merge_proposal',
        'topic_content',
        'quiz_generate',
        'technology_update',
      ] as AiTask[]) {
        expect(evaluateBudgetBreachForTask(dailyOnly, gated)).toEqual({
          allowed: false,
          classification: 'daily_ceiling_only',
          reason: 'daily_ceiling_breach_blocks_gated_task',
        });
      }

      // Case B: actual reservation overrun -> blocks ALL tasks including interactive
      const overrun = parseBudgetBreachState({
        id: 'global',
        breached_at: nowIso,
        breach_reason: BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
        breach_period_day: '2026-12-08',
        breach_attempt_key: 'ov-1',
        breach_overrun_usd: 0.25,
        cleared_at: null,
        cleared_by: null,
      });
      expect(classifyBudgetBreachState(overrun)).toBe('reservation_overrun');
      for (const task of AI_TASKS) {
        expect(evaluateBudgetBreachForTask(overrun, task)).toEqual({
          allowed: false,
          classification: 'reservation_overrun',
          reason: 'reservation_overrun_blocks_all_paid',
        });
      }

      // Case C: unknown / missing breach reason -> fail closed for ALL tasks
      for (const badReason of [null, '', 'manual_unknown_breach', 'other']) {
        const unknown = parseBudgetBreachState({
          id: 'global',
          breached_at: nowIso,
          breach_reason: badReason,
          breach_overrun_usd: 0,
          cleared_at: null,
          cleared_by: null,
        });
        expect(classifyBudgetBreachState(unknown)).toBe(
          'unknown_or_contradictory',
        );
        expect(
          evaluateBudgetBreachForTask(unknown, 'mentor_chat').allowed,
        ).toBe(false);
        expect(
          evaluateBudgetBreachForTask(unknown, 'practice_review').allowed,
        ).toBe(false);
      }

      // Case C/D: contradictory breach metadata -> fail closed for ALL tasks
      const contradictoryCases = [
        // daily_ceiling_exceeded_after_settlement with positive breach_overrun_usd
        {
          id: 'global',
          breached_at: nowIso,
          breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
          breach_overrun_usd: 0.15,
          cleared_at: null,
          cleared_by: null,
        },
        // breach metadata present without breached_at
        {
          id: 'global',
          breached_at: null,
          breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
          breach_overrun_usd: 0,
          cleared_at: null,
          cleared_by: null,
        },
        // cleared_by set without cleared_at
        {
          id: 'global',
          breached_at: nowIso,
          breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
          breach_overrun_usd: 0,
          cleared_at: null,
          cleared_by: 'owner',
        },
        // cleared_at earlier than breached_at
        {
          id: 'global',
          breached_at: '2026-12-08T12:00:00.000Z',
          breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
          breach_overrun_usd: 0,
          cleared_at: '2026-12-08T11:00:00.000Z',
          cleared_by: 'owner',
        },
        // negative overrun amount
        {
          id: 'global',
          breached_at: nowIso,
          breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
          breach_overrun_usd: -0.05,
          cleared_at: null,
          cleared_by: null,
        },
        // reservation_overrun with 0 overrun amount (still fails closed!)
        {
          id: 'global',
          breached_at: nowIso,
          breach_reason: BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
          breach_overrun_usd: 0,
          cleared_at: null,
          cleared_by: null,
        },
      ];
      for (const row of contradictoryCases) {
        const parsed = parseBudgetBreachState(row);
        expect(parsed.hasContradictoryMetadata).toBe(true);
        expect(classifyBudgetBreachState(parsed)).toBe(
          'unknown_or_contradictory',
        );
        expect(evaluateBudgetBreachForTask(parsed, 'mentor_chat').allowed).toBe(
          false,
        );
        expect(
          evaluateBudgetBreachForTask(parsed, 'practice_review').allowed,
        ).toBe(false);
      }

      // Cleanly cleared historical breach -> none (allowed)
      const cleared = parseBudgetBreachState({
        id: 'global',
        breached_at: '2026-12-08T10:00:00.000Z',
        breach_reason: BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
        breach_attempt_key: 'ov-old',
        breach_overrun_usd: 0.4,
        cleared_at: '2026-12-08T11:00:00.000Z',
        cleared_by: 'owner-admin',
      });
      expect(cleared.active).toBe(false);
      expect(cleared.hasContradictoryMetadata).toBe(false);
      expect(classifyBudgetBreachState(cleared)).toBe('none');
      expect(
        evaluateBudgetBreachForTask(cleared, 'roadmap_generate').allowed,
      ).toBe(true);
    });

    it('enforces all 13 mandatory §4.5 circuit-breaker admission scenarios + content-free telemetry', async () => {
      const model = makeGoogleModel();
      const nowIso = new Date().toISOString();

      // Scenarios 1–4 & 10–13: Active daily-only breach
      {
        const mock = makeStatefulBudgetDb({
          budgetState: {
            breached_at: nowIso,
            breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
            breach_period_day: '2026-12-08',
            breach_attempt_key: 'bg-daily-1',
            breach_overrun_usd: 0,
            cleared_at: null,
            cleared_by: null,
          },
          dailyCeiling: 1.0,
          dailySpendUsd: 1.05,
          usedQuotaCount: 0,
          userQuotaLimit: 2,
        });
        const metrics = new MetricsService();
        const quotaGuard = new QuotaGuardService(
          mock.db,
          new ConfigService({}),
          metrics,
        );

        // 1 & 10. Daily-only breach + verified pricing + mentor_chat -> ALLOW
        const chatRes = await quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6r-f1-daily-chat',
          task: 'mentor_chat',
          model,
          maxInputUnits: 1_000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        });
        expect(chatRes.outcome).toBe('created');
        expect(chatRes.reservedUsd).toBeGreaterThan(0);

        // 2 & 10. Daily-only breach + verified pricing + practice_review -> ALLOW
        const reviewRes = await quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6r-f1-daily-review',
          task: 'practice_review',
          model,
          maxInputUnits: 1_000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        });
        expect(reviewRes.outcome).toBe('created');

        // 3. Daily-only breach + roadmap_generate -> BLOCK
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: 'p6r-f1-daily-roadmap',
            task: 'roadmap_generate',
            model,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });

        // 4. Daily-only breach + goal_interpretation -> BLOCK
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: 'p6r-f1-daily-goal',
            task: 'goal_interpretation',
            model,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });

        // 11. Daily-only breach + unverified pricing -> BLOCK (even for mentor_chat)
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: 'p6r-f1-daily-unverified',
            task: 'mentor_chat',
            model: makeGoogleModel({ pricing_status: 'unknown' }),
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });

        // 12. Daily-only breach + exhausted per-user 24h quota -> BLOCK (even for mentor_chat / practice_review)
        mock.setUsedQuotaCount(2);
        await expect(
          quotaGuard.reserveUserQuota(USER_ID, 'mentor_chat', 'en'),
        ).rejects.toMatchObject({ status: 503 });
        await expect(
          quotaGuard.reserveUserQuota(USER_ID, 'practice_review', 'en'),
        ).rejects.toMatchObject({ status: 503 });

        // 13. Daily-only breach + insufficient reservation bounds -> BLOCK (even for mentor_chat)
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: 'p6r-f1-daily-bad-bounds-in',
            task: 'mentor_chat',
            model,
            maxInputUnits: 0,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: 'p6r-f1-daily-bad-bounds-out',
            task: 'practice_review',
            model,
            maxInputUnits: 1_000,
            maxOutputUnits: 0,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });
      }

      // Scenarios 5–7: Actual reservation overrun -> BLOCK ALL paid tasks
      {
        const mock = makeStatefulBudgetDb({
          budgetState: {
            breached_at: nowIso,
            breach_reason: BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
            breach_period_day: '2026-12-08',
            breach_attempt_key: 'ov-attempt-1',
            breach_overrun_usd: 0.42,
            cleared_at: null,
            cleared_by: null,
          },
          dailyCeiling: 10.0,
          dailySpendUsd: 0.5,
        });
        const quotaGuard = new QuotaGuardService(
          mock.db,
          new ConfigService({}),
          new MetricsService(),
        );

        for (const task of [
          'mentor_chat',
          'practice_review',
          'roadmap_generate',
        ] as AiTask[]) {
          await expect(
            quotaGuard.reserveAttemptBudget({
              attemptKey: `p6r-f1-overrun-${task}`,
              task,
              model,
              maxInputUnits: 1_000,
              maxOutputUnits: 500,
              timeoutMs: 10_000,
            }),
          ).rejects.toMatchObject({ status: 503 });
        }
      }

      // Scenarios 8 & 9: Unknown breach reason & contradictory metadata -> FAIL CLOSED + telemetry
      for (const [label, badState] of [
        [
          'unknown-reason',
          {
            breached_at: nowIso,
            breach_reason: 'unrecognized_vendor_incident',
            breach_overrun_usd: 0,
            cleared_at: null,
            cleared_by: null,
          },
        ],
        [
          'contradictory-daily-with-overrun',
          {
            breached_at: nowIso,
            breach_reason: BUDGET_BREACH_REASON_DAILY_CEILING,
            breach_overrun_usd: 0.25,
            cleared_at: null,
            cleared_by: null,
          },
        ],
      ] as const) {
        const mock = makeStatefulBudgetDb({
          budgetState: { ...badState },
          dailyCeiling: 10.0,
          dailySpendUsd: 0.1,
        });
        const metrics = new MetricsService();
        const quotaGuard = new QuotaGuardService(
          mock.db,
          new ConfigService({}),
          metrics,
        );

        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: `p6r-f1-${label}`,
            task: 'mentor_chat',
            model,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });

        expect(metrics.renderPrometheus()).toContain(
          'acm_ai_budget_reconciliations_total{reason="breach_state_unclassified_fail_closed"} 1',
        );
      }
    });

    it('preserves daily-only breach across interactive settlements, escalates on interactive overrun, never downgrades unresolved overrun, and keeps duplicate settlements idempotent (§4.4)', async () => {
      const model = makeGoogleModel();
      const mock = makeStatefulBudgetDb({
        dailyCeiling: 1.0,
        dailySpendUsd: 0.9,
      });
      const quotaGuard = new QuotaGuardService(
        mock.db,
        new ConfigService({}),
        new MetricsService(),
      );

      // 1. Background task reserves & settles when postSpendUsd exceeds daily ceiling (no reservation overrun)
      const bgRes = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6r-settle-bg-1',
        task: 'roadmap_generate',
        model,
        maxInputUnits: 10_000,
        maxOutputUnits: 5_000,
        timeoutMs: 10_000,
      });
      expect(bgRes.outcome).toBe('created');
      mock.setDailySpend(1.02);
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6r-settle-bg-1',
        status: 'succeeded',
        actualUsd: bgRes.reservedUsd,
        inputUnits: 5_000,
        outputUnits: 2_000,
        pricingKnown: true,
        task: 'roadmap_generate',
        providerKey: 'google',
      });
      expect(mock.state.breach_reason).toBe(BUDGET_BREACH_REASON_DAILY_CEILING);
      expect(Number(mock.state.breach_overrun_usd)).toBe(0);
      expect(mock.state.cleared_at).toBeNull();

      // 2. Interactive mentor_chat admitted during daily-only breach and settles cleanly within reservation
      const chatRes = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6r-settle-chat-ok',
        task: 'mentor_chat',
        model,
        maxInputUnits: 10_000,
        maxOutputUnits: 5_000,
        timeoutMs: 10_000,
      });
      expect(chatRes.outcome).toBe('created');
      mock.setDailySpend(1.05);
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6r-settle-chat-ok',
        status: 'succeeded',
        actualUsd: chatRes.reservedUsd,
        inputUnits: 4_000,
        outputUnits: 2_000,
        pricingKnown: true,
        task: 'mentor_chat',
        providerKey: 'google',
      });
      // Existing daily-only breach remains intact (no automatic clear, no mutation)
      expect(mock.state.breach_reason).toBe(BUDGET_BREACH_REASON_DAILY_CEILING);
      expect(mock.state.breach_attempt_key).toBe('p6r-settle-bg-1');
      expect(Number(mock.state.breach_overrun_usd)).toBe(0);

      // Duplicate identical settlement is an idempotent no-op
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6r-settle-chat-ok',
        status: 'succeeded',
        actualUsd: chatRes.reservedUsd,
        inputUnits: 4_000,
        outputUnits: 2_000,
        pricingKnown: true,
        task: 'mentor_chat',
        providerKey: 'google',
      });

      // 3. Interactive mentor_chat incurs ACTUAL reservation overrun -> escalates to hard overrun breach!
      const chatOverrunRes = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6r-settle-chat-overrun',
        task: 'mentor_chat',
        model,
        maxInputUnits: 10_000,
        maxOutputUnits: 5_000,
        timeoutMs: 10_000,
      });
      const overrunActualUsd = Number(
        (chatOverrunRes.reservedUsd + 0.25).toFixed(8),
      );
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6r-settle-chat-overrun',
        status: 'succeeded',
        actualUsd: overrunActualUsd,
        inputUnits: 100_000,
        outputUnits: 50_000,
        pricingKnown: true,
        task: 'mentor_chat',
        providerKey: 'google',
      });
      expect(mock.state.breach_reason).toBe(
        BUDGET_BREACH_REASON_RESERVATION_OVERRUN,
      );
      expect(mock.state.breach_attempt_key).toBe('p6r-settle-chat-overrun');
      expect(Number(mock.state.breach_overrun_usd)).toBeCloseTo(0.25, 6);

      // Subsequent interactive mentor_chat is now BLOCKED by escalated overrun breaker!
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6r-settle-chat-blocked-after-escalation',
          task: 'mentor_chat',
          model,
          maxInputUnits: 1_000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });
    });
  });

  describe('Finding 2 (P0): Provider-Specific Trusted Pricing Provenance & Complete Gateway Path', () => {
    it('enforces all 16 mandatory §5.3 pricing provenance acceptance & rejection scenarios', () => {
      const nowIso = new Date().toISOString();

      // 1. Fabricated external HTTPS URL -> REJECT
      expect(
        isApprovedProviderPricingUrl(
          'https://attacker.example.com/fake-pricing',
          'google',
        ),
      ).toBe(false);
      expect(
        isMeaningfulPricingSource(
          'https://attacker.example.com/fake-pricing',
          'google',
        ),
      ).toBe(false);
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            pricing_source: 'https://attacker.example.com/fake-pricing',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unapproved_provider_url',
      });

      // 2. Arbitrary non-provider domain -> REJECT
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            pricing_source: 'https://llm-price-list.thirdparty.io/gemini',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unapproved_provider_url',
      });

      // 3. Official domain but unapproved page (or query string / subdomain) -> REJECT
      for (const badOfficialUrl of [
        'https://ai.google.dev/blog/not-a-pricing-page',
        'https://ai.google.dev/gemini-api/docs/pricing?discount=free',
        'https://evil.ai.google.dev/gemini-api/docs/pricing',
        'https://openai.com/blog/new-model',
        'https://docs.anthropic.com/en/docs/welcome',
      ]) {
        expect(
          evaluateModelPricing(
            makeGoogleModel({ pricing_source: badOfficialUrl }),
          ),
        ).toMatchObject({
          known: false,
          rejectionReason: 'unapproved_provider_url',
        });
      }

      // 4. Arbitrary structured identifier -> REJECT
      for (const fakeId of [
        'fabricated_pricing_ref_2026',
        'owner_verified_catalog_v1',
        'google_verified_2026_fake',
      ]) {
        expect(isMeaningfulPricingSource(fakeId, 'google')).toBe(false);
        expect(
          evaluateModelPricing(makeGoogleModel({ pricing_source: fakeId })),
        ).toMatchObject({
          known: false,
          rejectionReason: 'unknown_registry_identifier',
        });
      }

      // 5. Unknown registry identifier -> REJECT
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            pricing_source: 'google:gemini-9.9-nonexistent:paid:2026-04',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unknown_registry_identifier',
      });

      // 6. Cross-provider evidence (OpenAI URL & OpenAI evidenceId on Google model) -> REJECT
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            provider_key: 'google',
            pricing_source: 'https://openai.com/api/pricing',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unapproved_provider_url',
      });
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            provider_key: 'google',
            pricing_source: 'openai:gpt-4o-mini:paid:2026-12',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'cross_provider_evidence',
      });

      // 7. Cross-model evidence (gemini-3.5-flash-lite evidenceId on gemini-3.8-flash) -> REJECT
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            model_identifier: 'gemini-3.8-flash',
            pricing_source: 'google:gemini-3.5-flash-lite:paid:2026-12',
          }),
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'cross_model_evidence',
      });

      // 8. Mismatched rate card (wrong input/output/reasoning/cached rates) -> REJECT
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.01,
            output_price_per_m_units: 0.01,
            pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
          }),
        ),
      ).toMatchObject({ known: false, rejectionReason: 'rate_card_mismatch' });
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            reasoning_price_per_m_units: 0.5,
            pricing_source: 'google:gemini-3.8-flash:paid:2026-12',
          }),
        ),
      ).toMatchObject({ known: false, rejectionReason: 'rate_card_mismatch' });

      // 9. Invalid evidence hash (tampered SHA-256 digest) -> REJECT
      const baseRecord = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
        'google:gemini-3.8-flash:paid:2026-12',
      )!;
      expect(baseRecord.evidenceDigestSha256).toBe(
        computePricingEvidenceDigest(baseRecord),
      );
      const tamperedHashRegistry: TrustedPricingRegistry =
        createTrustedPricingRegistry([
          {
            ...baseRecord,
            evidenceDigestSha256: '0'.repeat(64),
          },
        ]);
      expect(
        evaluateModelPricing(makeGoogleModel(), {
          isProduction: false,
          trustedPricingRegistry: tamperedHashRegistry,
        }),
      ).toMatchObject({
        known: false,
        rejectionReason: 'invalid_evidence_digest',
      });

      // 10. Revoked approval (and pending approval) -> REJECT
      const revokedRegistry = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.8-flash:revoked:2026-12',
          evidenceVersion: '2026-12.revoked',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
          pricingStatus: 'verified',
          inputPricePerMUnits: 0.75,
          outputPricePerMUnits: 3.75,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'revoked',
        }),
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.5-flash-lite:pending:2026-12',
          evidenceVersion: '2026-12.pending',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.5-flash-lite',
          pricingStatus: 'verified',
          inputPricePerMUnits: 0.3,
          outputPricePerMUnits: 2.5,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'pending',
        }),
      ]);
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            pricing_source: 'google:gemini-3.8-flash:revoked:2026-12',
          }),
          { isProduction: false, trustedPricingRegistry: revokedRegistry },
        ),
      ).toMatchObject({ known: false, rejectionReason: 'revoked_approval' });
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            model_identifier: 'gemini-3.5-flash-lite',
            input_price_per_m_units: 0.3,
            output_price_per_m_units: 2.5,
            pricing_source: 'google:gemini-3.5-flash-lite:pending:2026-12',
          }),
          { isProduction: false, trustedPricingRegistry: revokedRegistry },
        ),
      ).toMatchObject({ known: false, rejectionReason: 'unapproved_evidence' });

      // 11. Approved Google pricing evidence (official URL AND evidenceId) -> ACCEPT
      expect(evaluateModelPricing(makeGoogleModel())).toMatchObject({
        known: true,
        status: 'verified',
        evidenceId: 'google:gemini-3.8-flash:paid:2026-12',
      });
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            pricing_source: 'google:gemini-3.8-flash:paid:2026-12',
          }),
        ),
      ).toMatchObject({
        known: true,
        status: 'verified',
        evidenceId: 'google:gemini-3.8-flash:paid:2026-12',
      });

      // 12. Approved OpenAI pricing evidence -> ACCEPT
      expect(
        evaluateModelPricing({
          provider_key: 'openai',
          model_identifier: 'gpt-4o-mini',
          input_price_per_m_units: 0.15,
          output_price_per_m_units: 0.6,
          pricing_status: 'verified',
          pricing_verified_at: nowIso,
          pricing_source: 'https://openai.com/api/pricing',
        }),
      ).toMatchObject({
        known: true,
        status: 'verified',
        evidenceId: 'openai:gpt-4o-mini:paid:2026-12',
      });

      // 13. Approved Anthropic pricing evidence -> ACCEPT
      expect(
        evaluateModelPricing({
          provider_key: 'anthropic',
          model_identifier: 'claude-sonnet-4-6',
          input_price_per_m_units: 3.0,
          output_price_per_m_units: 15.0,
          pricing_status: 'verified',
          pricing_verified_at: nowIso,
          pricing_source:
            'https://docs.anthropic.com/en/docs/about-claude/pricing',
        }),
      ).toMatchObject({
        known: true,
        status: 'verified',
        evidenceId: 'anthropic:claude-sonnet-4-6:paid:2026-12',
      });

      // 14. Approved real-provider free evidence -> ACCEPT
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          model_identifier: 'gemini-3.1-flash-lite',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          reasoning_price_per_m_units: 0,
          cached_input_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: nowIso,
          pricing_source: 'google:gemini-3.1-flash-lite:free-tier:2026-12',
        }),
      ).toMatchObject({
        known: true,
        status: 'verified_free',
        evidenceId: 'google:gemini-3.1-flash-lite:free-tier:2026-12',
      });

      // 15. Synthetic fixture in permitted test mode -> ACCEPT
      expect(
        evaluateModelPricing(
          {
            provider_key: 'synthetic',
            model_identifier: 'synthetic-offline-v1',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            real_user_data_approved: false,
          },
          { isProduction: false },
        ),
      ).toMatchObject({ known: true, status: 'verified_free' });

      // 16. Synthetic-only approval in production -> REJECT (AND custom test registry ignored in prod!)
      expect(
        evaluateModelPricing(
          {
            provider_key: 'synthetic',
            model_identifier: 'synthetic-offline-v1',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            real_user_data_approved: false,
          },
          { isProduction: true },
        ),
      ).toMatchObject({ known: false, status: 'unknown' });

      const customNonDefaultRegistry = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-fake-prod-inject:paid:2026-12',
          evidenceVersion: '2026-12.inject',
          providerKey: 'google',
          modelIdentifier: 'gemini-fake-prod-inject',
          pricingStatus: 'verified',
          inputPricePerMUnits: 0.1,
          outputPricePerMUnits: 0.1,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
      ]);
      expect(
        evaluateModelPricing(
          makeGoogleModel({
            model_identifier: 'gemini-fake-prod-inject',
            input_price_per_m_units: 0.1,
            output_price_per_m_units: 0.1,
            pricing_source: 'google:gemini-fake-prod-inject:paid:2026-12',
          }),
          {
            isProduction: true,
            trustedPricingRegistry: customNonDefaultRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unknown_registry_identifier',
      });
    });

    it('enforces trusted pricing provenance end-to-end through ModelRouterService -> QuotaGuardService -> AiGatewayService', async () => {
      const nowIso = new Date().toISOString();
      const fabricatedUrlModel = makeGoogleModel({
        id: '77770000-0000-4000-8000-000000000021',
        pricing_source: 'https://attacker.example.com/fake-pricing',
        fallback_rank: 1,
      });
      const fakeStructuredModel = makeGoogleModel({
        id: '77770000-0000-4000-8000-000000000022',
        pricing_source: 'fabricated_pricing_ref_2026',
        fallback_rank: 2,
      });
      const mismatchedRateModel = makeGoogleModel({
        id: '77770000-0000-4000-8000-000000000023',
        input_price_per_m_units: 0.01,
        output_price_per_m_units: 0.01,
        pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        fallback_rank: 3,
      });
      const approvedOpenAiModel: AiModelRecord = {
        id: MODEL_OPENAI_ID,
        provider_key: 'openai',
        model_identifier: 'gpt-4o-mini',
        display_name: 'OpenAI GPT-4o Mini',
        input_price_per_m_units: 0.15,
        output_price_per_m_units: 0.6,
        pricing_status: 'verified',
        pricing_verified_at: nowIso,
        pricing_source: 'openai:gpt-4o-mini:paid:2026-12',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 4,
        is_active: true,
      };
      const approvedAnthropicModel: AiModelRecord = {
        id: MODEL_ANTHROPIC_ID,
        provider_key: 'anthropic',
        model_identifier: 'claude-sonnet-4-6',
        display_name: 'Anthropic Claude Sonnet 4.6',
        input_price_per_m_units: 3.0,
        output_price_per_m_units: 15.0,
        pricing_status: 'verified',
        pricing_verified_at: nowIso,
        pricing_source:
          'https://docs.anthropic.com/en/docs/about-claude/pricing',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 5,
        is_active: true,
      };
      const approvedFreeGoogleModel: AiModelRecord = {
        id: MODEL_GOOGLE_FREE_ID,
        provider_key: 'google',
        model_identifier: 'gemini-3.1-flash-lite',
        display_name: 'Google Gemini 3.1 Flash-Lite Free',
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
        pricing_status: 'verified_free',
        pricing_verified_at: nowIso,
        pricing_source: 'google:gemini-3.1-flash-lite:free-tier:2026-12',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 6,
        is_active: true,
      };

      const dbModels: AiModelRecord[] = [
        fabricatedUrlModel,
        fakeStructuredModel,
        mismatchedRateModel,
        approvedOpenAiModel,
        approvedAnthropicModel,
        approvedFreeGoogleModel,
      ];

      const mock = makeStatefulBudgetDb({
        dailyCeiling: 10.0,
        dailySpendUsd: 0,
        userQuotaLimit: 50,
      });
      const baseQuery = mock.query;
      const combinedQuery = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.ai_models')) {
          return dbModels;
        }
        if (sql.includes('INSERT INTO public.ai_generations')) {
          return [{ id: 'gen-p6r-1' }];
        }
        if (sql.includes('UPDATE public.ai_requests')) {
          return [[{ id: '77770000-0000-4000-8000-000000000099' }], 1];
        }
        return baseQuery(sql, params);
      });
      const combinedDb = {
        query: combinedQuery,
        transaction: vi.fn(async (_u, op) => op({ query: combinedQuery })),
      } as unknown as DatabaseService;

      const config = new ConfigService({
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'real_user',
      });
      const circuitBreaker = new CircuitBreakerService();
      const modelRouter = new ModelRouterService(
        combinedDb,
        circuitBreaker,
        config,
      );
      const quotaGuard = new QuotaGuardService(
        combinedDb,
        config,
        new MetricsService(),
      );
      const invokeSpy = vi.fn(async () => ({
        output: {
          content: 'Trusted pricing gateway response',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 500,
        outputUnits: 200,
        usageVerified: true,
        usageSource: 'provider_authoritative' as const,
        latencyMs: 25,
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
      );

      // 1. Complete gateway execution skips all 3 untrusted models and dispatches ONLY approvedOpenAiModel
      const res = await gateway.execute({
        request_id: '77771111-1111-4111-8111-111111111111',
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'trusted-pricing' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-p6r-f2-e2e',
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 8_000,
        },
        mode: 'real_user',
      });

      expect(res.status).toBe('ok');
      expect(res.model_id).toBe(MODEL_OPENAI_ID);
      expect(res.provider_id).toBe('openai');
      expect(res.pricing_known).toBe(true);
      expect(res.cost).toBeGreaterThan(0);
      expect(invokeSpy).toHaveBeenCalledTimes(1);
      // Untrusted models never polluted CircuitBreakerService
      expect(circuitBreaker.getState(fabricatedUrlModel.id)).toBe('CLOSED');
      expect(circuitBreaker.getState(fakeStructuredModel.id)).toBe('CLOSED');
      expect(circuitBreaker.getState(mismatchedRateModel.id)).toBe('CLOSED');

      // 2. Direct defense-in-depth check: even if ModelRouter were bypassed, QuotaGuardService rejects all 3 untrusted models!
      for (const untrusted of [
        fabricatedUrlModel,
        fakeStructuredModel,
        mismatchedRateModel,
      ]) {
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: `p6r-direct-untrusted-${untrusted.id}`,
            task: 'mentor_chat',
            model: untrusted,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });
      }
    });
  });
});
