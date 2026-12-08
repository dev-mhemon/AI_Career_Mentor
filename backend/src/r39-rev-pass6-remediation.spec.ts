import { HttpException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_TASKS, type AiModelRecord, type AiTask } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from './ai/services/context-builder.service.js';
import { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  SyntheticProviderAdapter,
  type ProviderAdapter,
  type ProviderInvocationResult,
} from './ai/services/provider.adapter.js';
import {
  AI_TASK_BUDGET_POLICY,
  DAILY_USD_CEILING_CONFIG_KEY,
  INTERACTIVE_BUDGET_EXEMPT_TASKS,
  QuotaGuardService,
  SYSTEM_BUDGET_GATED_AI_TASKS,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  evaluateModelPricing,
  isInteractiveBudgetExemptTask,
  isMeaningfulPricingSource,
  isSystemBudgetGatedTask,
  type BudgetSettlementRequest,
} from './ai/services/quota-guard.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { readAiGatewayConfiguration } from './config.js';

const {
  generateTextMock,
  createGoogleMock,
  createOpenAiMock,
  createAnthropicMock,
} = vi.hoisted(() => {
  const genText = vi.fn();
  const googleModel = vi.fn((id: string) => ({ provider: 'google', id }));
  const openaiModel = vi.fn((id: string) => ({ provider: 'openai', id }));
  const anthropicModel = vi.fn((id: string) => ({ provider: 'anthropic', id }));
  return {
    generateTextMock: genText,
    createGoogleMock: vi.fn(() => googleModel),
    createOpenAiMock: vi.fn(() => openaiModel),
    createAnthropicMock: vi.fn(() => anthropicModel),
  };
});

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: generateTextMock,
  };
});

vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: createGoogleMock,
}));

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: createOpenAiMock,
}));

vi.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: createAnthropicMock,
}));

import { APICallError } from 'ai';
import {
  VercelAiProviderAdapter,
  isPreDispatchNetworkError,
  verifyProviderUsage,
} from './ai/services/vercel-ai.adapter.js';

const USER_ID = '66660000-0000-4000-8000-000000000001';
const PROMPT_ID = '66660000-0000-4000-8000-000000000002';
const MODEL_GOOGLE_ID = '66660000-0000-4000-8000-000000000011';
const MODEL_OPENAI_ID = '66660000-0000-4000-8000-000000000012';
const MODEL_ANTHROPIC_ID = '66660000-0000-4000-8000-000000000013';
const MODEL_SYNTHETIC_ID = '66660000-0000-4000-8000-000000000014';

function makeVerifiedModel(
  overrides: Partial<AiModelRecord> = {},
): AiModelRecord {
  const provider = overrides.provider_key ?? 'google';
  const defaults =
    provider === 'openai'
      ? {
          model_identifier: 'gpt-4o-mini',
          display_name: 'OpenAI GPT-4o Mini',
          input_price_per_m_units: 0.15,
          output_price_per_m_units: 0.6,
          pricing_source: 'https://openai.com/api/pricing',
        }
      : provider === 'anthropic'
        ? {
            model_identifier: 'claude-sonnet-4-6',
            display_name: 'Anthropic Claude Sonnet 4.6',
            input_price_per_m_units: 3.0,
            output_price_per_m_units: 15.0,
            pricing_source:
              'https://docs.anthropic.com/en/docs/about-claude/pricing',
          }
        : {
            model_identifier: 'gemini-3.8-flash',
            display_name: 'Google Gemini 3.8 Flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
          };
  return {
    id: MODEL_GOOGLE_ID,
    provider_key: provider,
    ...defaults,
    pricing_status: 'verified',
    pricing_verified_at: new Date().toISOString(),
    approved_tasks: [...AI_TASKS],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

function makeGatewayWithMocks(opts: {
  candidates: AiModelRecord[];
  providerAdapter: ProviderAdapter;
  quotaGuard?: Partial<QuotaGuardService>;
  circuitBreaker?: CircuitBreakerService;
  validate?: (task: AiTask, schema: string, output: unknown) => unknown;
}) {
  const settleAttemptBudget =
    opts.quotaGuard?.settleAttemptBudget ?? vi.fn(async () => undefined);
  const reserveAttemptBudget =
    opts.quotaGuard?.reserveAttemptBudget ??
    vi.fn(async (req: { attemptKey: string }) => ({
      outcome: 'created' as const,
      attemptKey: req.attemptKey,
      reservedUsd: 0.15,
      pricingKnown: true,
    }));
  const finalizeGenerationSuccess =
    opts.quotaGuard?.finalizeGenerationSuccess ?? vi.fn(async () => 'gen-p6-1');
  const finalizeGenerationFailure =
    opts.quotaGuard?.finalizeGenerationFailure ?? vi.fn(async () => undefined);

  const quotaGuard = {
    reserveUserQuota: vi.fn(async () => ({
      reservationId: '66669999-9999-4999-8999-999999999991',
      telemetryRequestId: '66669999-9999-4999-8999-999999999991',
    })),
    touchQuotaReservation: vi.fn(async () => undefined),
    reserveAttemptBudget,
    settleAttemptBudget,
    finalizeGenerationSuccess,
    finalizeGenerationFailure,
    failQuotaReservation: vi.fn(async () => undefined),
    recordGenerationTelemetry: vi.fn(async () => 'gen-fail-p6'),
    recordFailedBillableAttempt: vi.fn(
      async (_t: unknown, s: BudgetSettlementRequest | null) => {
        if (s) {
          await (
            settleAttemptBudget as unknown as (
              req: BudgetSettlementRequest,
            ) => Promise<void>
          )(s);
        }
      },
    ),
    ...opts.quotaGuard,
  } as unknown as QuotaGuardService;

  const circuitBreaker = opts.circuitBreaker ?? new CircuitBreakerService();
  const gateway = new AiGatewayService(
    quotaGuard,
    {
      resolvePrompt: vi.fn().mockResolvedValue({
        promptVersionId: PROMPT_ID,
        outputSchemaId: 'mentor_chat.v1',
        systemPrompt: 'Base prompt',
        templateHash: 'hash-p6',
      }),
    } as unknown as PromptManagerService,
    new ContextBuilderService(),
    {
      selectCandidates: vi.fn().mockResolvedValue({
        candidates: opts.candidates,
        totalApprovedCount: opts.candidates.length,
        quarantinedCount: 0,
      }),
    } as unknown as ModelRouterService,
    circuitBreaker,
    {
      validate: vi.fn(opts.validate ?? ((_t, _s, output) => output)),
    } as unknown as OutputValidatorService,
    opts.providerAdapter,
    undefined,
    new ConfigService({}),
  );

  return {
    gateway,
    circuitBreaker,
    settleAttemptBudget,
    reserveAttemptBudget,
    finalizeGenerationSuccess,
    finalizeGenerationFailure,
  };
}

describe('R39-REV Pass-6 — Minimal Targeted Remediation Suite (Findings 1–5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Finding 1 (P0): Explicit AI Task Budget Policy, C08 Interactive Exemptions & Reservation Lifecycle', () => {
    it('exhaustively classifies all 9 AI tasks without implicit synchronous bypasses', () => {
      expect(Object.keys(AI_TASK_BUDGET_POLICY).sort()).toEqual(
        [...AI_TASKS].sort(),
      );

      // Explicitly C08 §15 exempt interactive tasks: ONLY mentor_chat & practice_review
      expect([...INTERACTIVE_BUDGET_EXEMPT_TASKS].sort()).toEqual([
        'mentor_chat',
        'practice_review',
      ]);
      expect(isInteractiveBudgetExemptTask('mentor_chat')).toBe(true);
      expect(isInteractiveBudgetExemptTask('practice_review')).toBe(true);
      expect(isSystemBudgetGatedTask('mentor_chat')).toBe(false);
      expect(isSystemBudgetGatedTask('practice_review')).toBe(false);

      // goal_interpretation is NOT exempted by C01 §47 / C05 / C08 §15 -> system_budget_gated
      expect(AI_TASK_BUDGET_POLICY.goal_interpretation.admissionMode).toBe(
        'system_budget_gated',
      );
      expect(isSystemBudgetGatedTask('goal_interpretation')).toBe(true);
      expect(isInteractiveBudgetExemptTask('goal_interpretation')).toBe(false);

      // All 6 background jobs + goal_interpretation = 7 gated tasks
      expect([...SYSTEM_BUDGET_GATED_AI_TASKS].sort()).toEqual([
        'goal_interpretation',
        'merge_proposal',
        'quiz_generate',
        'roadmap_generate',
        'roadmap_revision',
        'technology_update',
        'topic_content',
      ]);
      for (const gatedTask of SYSTEM_BUDGET_GATED_AI_TASKS) {
        expect(isSystemBudgetGatedTask(gatedTask)).toBe(true);
        expect(isInteractiveBudgetExemptTask(gatedTask)).toBe(false);
      }

      // Unknown task string fails closed to system_budget_gated
      expect(isSystemBudgetGatedTask('unrecognized_task' as AiTask)).toBe(true);
    });

    it('enforces below/at/above budget threshold for gated tasks (including goal_interpretation), preserves C08 interactive exemptions at 100%, and enforces per-user interactive quota exhaustion', async () => {
      let dailySpendUsd = 0.5;
      let usedCount = 0;
      const configs: Record<string, unknown> = {
        [DAILY_USD_CEILING_CONFIG_KEY]: 1.0,
        'ai_quota.mentor_messages_per_24h': 2,
        'ai_quota.practice_reviews_per_24h': 2,
        'ai_quota.goal_interpretations_per_24h': 20,
        'ai_quota.roadmap_drafts_per_24h': 5,
      };
      const reservations = new Map<
        string,
        {
          status: string;
          reserved_usd: number;
          actual_usd: number;
          input_units: number;
          output_units: number;
          pricing_known: boolean;
        }
      >();

      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.system_configurations')) {
          const key = String(params?.[0] ?? '');
          return configs[key] !== undefined
            ? [{ config_value: configs[key] }]
            : [];
        }
        if (sql.includes('FROM private.ai_budget_state')) {
          return [{ id: 'global', breached_at: null, cleared_at: null }];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: dailySpendUsd }];
        }
        if (sql.includes('AS used_count')) {
          return [{ used_count: usedCount }];
        }
        if (sql.includes('INSERT INTO public.ai_requests')) {
          return [{ id: '66660000-0000-4000-8000-000000000099' }];
        }
        if (
          sql.includes('FROM private.reconcile_expired_ai_budget_reservations')
        ) {
          return [];
        }
        if (
          sql.includes('FROM private.ai_budget_reservations') &&
          sql.includes('logical_job_id =')
        ) {
          return [];
        }
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          const key = String(params?.[0]);
          const reserved = Number(params?.[7] ?? 0);
          if (reservations.has(key)) {
            return [];
          }
          reservations.set(key, {
            status: 'in_flight',
            reserved_usd: reserved,
            actual_usd: 0,
            input_units: 0,
            output_units: 0,
            pricing_known: Boolean(params?.[8]),
          });
          return [{ id: 'res-id-1' }];
        }
        if (
          sql.includes('FROM private.ai_budget_reservations') &&
          sql.includes('FOR UPDATE')
        ) {
          const key = String(params?.[0]);
          const existing = reservations.get(key);
          return existing ? [{ id: 'res-id-1', ...existing }] : [];
        }
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          const key = String(params?.[0]);
          const nextStatus = String(params?.[1]);
          const nextActual = Number(params?.[2] ?? 0);
          const existing = reservations.get(key);
          if (!existing) return [];
          existing.status = nextStatus;
          existing.actual_usd = nextActual;
          existing.input_units = Number(params?.[3] ?? 0);
          existing.output_units = Number(params?.[4] ?? 0);
          existing.pricing_known = Boolean(params?.[5]);
          return [
            {
              id: 'res-id-1',
              reserved_usd: existing.reserved_usd,
              actual_usd: existing.actual_usd,
              overrun_usd: Math.max(
                0,
                existing.actual_usd - existing.reserved_usd,
              ),
            },
          ];
        }
        return [];
      });

      const db = {
        query,
        transaction: vi.fn(async (_u, op) => op({ query })),
      } as unknown as DatabaseService;
      const testRegistry020 = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.8-flash:test-020:2026-12',
          evidenceVersion: '2026-12.test',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
          pricingStatus: 'verified',
          inputPricePerMUnits: 0.2,
          outputPricePerMUnits: 0.2,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
      ]);
      const quotaGuard = new QuotaGuardService(
        db,
        new ConfigService({}),
        undefined,
        testRegistry020,
      );
      const model020 = makeVerifiedModel({
        input_price_per_m_units: 0.2,
        output_price_per_m_units: 0.2,
      });

      // 1. Background task below budget threshold ($0.50 + $0.20 <= $1.00) -> ADMITTED
      const bgBelow = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6-f1-bg-below',
        task: 'roadmap_generate',
        model: model020,
        maxInputUnits: 500_000,
        maxOutputUnits: 500_000,
        timeoutMs: 10_000,
      });
      expect(bgBelow.outcome).toBe('created');
      expect(bgBelow.reservedUsd).toBeCloseTo(0.2, 6);

      // 2. Background task AT budget threshold ($1.00 == $1.00) -> REJECTED
      dailySpendUsd = 1.0;
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6-f1-bg-at',
          task: 'roadmap_generate',
          model: model020,
          maxInputUnits: 500_000,
          maxOutputUnits: 500_000,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });

      // 3. Background task ABOVE budget threshold ($1.25 > $1.00) -> REJECTED
      dailySpendUsd = 1.25;
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6-f1-bg-above',
          task: 'topic_content',
          model: model020,
          maxInputUnits: 500_000,
          maxOutputUnits: 500_000,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });

      // 4. goal_interpretation AT system budget threshold -> REJECTED (no silent synchronous bypass)
      dailySpendUsd = 1.0;
      await expect(
        quotaGuard.reserveAttemptBudget({
          attemptKey: 'p6-f1-goal-at',
          task: 'goal_interpretation',
          model: model020,
          maxInputUnits: 500_000,
          maxOutputUnits: 500_000,
          timeoutMs: 10_000,
        }),
      ).rejects.toMatchObject({ status: 503 });
      await expect(
        quotaGuard.reserveUserQuota(USER_ID, 'goal_interpretation', 'en'),
      ).rejects.toMatchObject({ status: 503 });

      // 5. Interactive mentor_chat & practice_review AT 100% system budget threshold -> PRESERVED (C08 §15)
      const chatQuota = await quotaGuard.reserveUserQuota(
        USER_ID,
        'mentor_chat',
        'en',
      );
      expect(chatQuota.reservationId).toBeTruthy();
      const chatRes = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6-f1-chat-at-cap',
        task: 'mentor_chat',
        model: model020,
        maxInputUnits: 500_000,
        maxOutputUnits: 500_000,
        timeoutMs: 10_000,
      });
      expect(chatRes.outcome).toBe('created');

      const reviewQuota = await quotaGuard.reserveUserQuota(
        USER_ID,
        'practice_review',
        'en',
      );
      expect(reviewQuota.reservationId).toBeTruthy();
      const reviewRes = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'p6-f1-review-at-cap',
        task: 'practice_review',
        model: model020,
        maxInputUnits: 500_000,
        maxOutputUnits: 500_000,
        timeoutMs: 10_000,
      });
      expect(reviewRes.outcome).toBe('created');

      // 6. Settling C08-exempt interactive chat above 100% ceiling MUST NOT falsely trip global breach
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6-f1-chat-at-cap',
        status: 'succeeded',
        actualUsd: 0.05,
        inputUnits: 125_000,
        outputUnits: 125_000,
        pricingKnown: true,
        task: 'mentor_chat',
        providerKey: 'google',
      });
      expect(
        query.mock.calls.some(([sql]) =>
          String(sql).includes('UPDATE private.ai_budget_state'),
        ),
      ).toBe(false);

      // 7. Per-user interactive quota exhaustion STILL blocks mentor_chat & practice_review
      usedCount = 2;
      await expect(
        quotaGuard.reserveUserQuota(USER_ID, 'mentor_chat', 'en'),
      ).rejects.toMatchObject({ status: 503 });
      await expect(
        quotaGuard.reserveUserQuota(USER_ID, 'practice_review', 'en'),
      ).rejects.toMatchObject({ status: 503 });

      // 8. Duplicate settlement & duplicate reservation release idempotency + conflict rejection
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6-f1-chat-at-cap',
        status: 'succeeded',
        actualUsd: 0.05,
        inputUnits: 125_000,
        outputUnits: 125_000,
        pricingKnown: true,
        task: 'mentor_chat',
        providerKey: 'google',
      }); // idempotent no-op

      // Pre-dispatch release on p6-f1-bg-below
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6-f1-bg-below',
        status: 'failed',
        actualUsd: 0,
        inputUnits: 0,
        outputUnits: 0,
        pricingKnown: true,
      });
      // Duplicate release -> idempotent no-op
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6-f1-bg-below',
        status: 'failed',
        actualUsd: 0,
        inputUnits: 0,
        outputUnits: 0,
        pricingKnown: true,
      });
      // Ambiguous dispatch on p6-f1-review-at-cap -> billing_unknown; unverified release MUST reject (409)
      await quotaGuard.settleAttemptBudget({
        attemptKey: 'p6-f1-review-at-cap',
        status: 'billing_unknown',
        reconciliationReason: 'provider_error_outcome_unknown',
      });
      await expect(
        quotaGuard.settleAttemptBudget({
          attemptKey: 'p6-f1-review-at-cap',
          status: 'failed',
          actualUsd: 0,
          inputUnits: 0,
          outputUnits: 0,
          pricingKnown: true,
        }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('Finding 2 (P0): Real Provider verified_free Provenance, Synthetic Boundaries & Model Router / Circuit Breaker', () => {
    it('enforces the complete pricing provenance matrix for real providers and synthetic exceptions', () => {
      const nowIso = new Date().toISOString();

      // 1. Real Google model, zero price, missing source -> REJECT
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: nowIso,
          pricing_source: undefined,
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // 2. Real Google model, zero price, missing verification date -> REJECT
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: null,
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // 3. Real provider, empty / placeholder / synthetic-only pricing source -> REJECT
      for (const badSource of [
        '',
        '   ',
        'free',
        'todo',
        'placeholder',
        'ok',
        'internal_synthetic_offline',
        'http://ai.google.dev/pricing',
        'https://localhost/pricing',
      ]) {
        expect(isMeaningfulPricingSource(badSource, 'google')).toBe(false);
        expect(
          evaluateModelPricing({
            provider_key: 'google',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: 'verified_free',
            pricing_verified_at: nowIso,
            pricing_source: badSource,
          }),
        ).toMatchObject({ known: false });
      }

      // 4. Real provider, contradictory pricing metadata -> REJECT
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          reasoning_price_per_m_units: 1.5,
          pricing_status: 'verified_free',
          pricing_verified_at: nowIso,
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: new Date(Date.now() + 86_400_000).toISOString(),
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'verified',
          pricing_verified_at: undefined,
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: false, status: 'stale' });

      // 5. Real provider, valid verified-free provenance -> ACCEPT
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          model_identifier: 'gemini-3.1-flash-lite',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: nowIso,
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: true, status: 'verified_free' });

      // 6. Real provider, valid verified-paid provenance -> ACCEPT
      expect(evaluateModelPricing(makeVerifiedModel())).toMatchObject({
        known: true,
        status: 'verified',
      });

      // 7. Unverified real provider -> REJECT
      expect(
        evaluateModelPricing(makeVerifiedModel({ pricing_status: 'unknown' })),
      ).toMatchObject({ known: false, status: 'unknown' });

      // 8. Offline synthetic fixture -> ACCEPT under test-only non-production conditions with real_user_data_approved=false
      expect(
        evaluateModelPricing(
          {
            provider_key: 'synthetic',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            real_user_data_approved: false,
          },
          { isProduction: false },
        ),
      ).toMatchObject({ known: true, status: 'verified_free' });

      // Synthetic fixture approving real user data -> REJECT
      expect(
        evaluateModelPricing(
          {
            provider_key: 'synthetic',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            real_user_data_approved: true,
          },
          { isProduction: false },
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // 9. Synthetic provider in production -> REJECT (both pricing evaluator & config validator)
      expect(
        evaluateModelPricing(
          {
            provider_key: 'synthetic',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            real_user_data_approved: false,
          },
          { isProduction: true },
        ),
      ).toMatchObject({ known: false, status: 'unknown' });

      expect(() =>
        readAiGatewayConfiguration({
          NODE_ENV: 'production',
          AI_EXECUTION_MODE: 'synthetic',
        }),
      ).toThrow(/AI_EXECUTION_MODE=synthetic is forbidden in production/);
    });

    it('excludes unverified verified_free real models in ModelRouterService without polluting CircuitBreakerService and keeps real_user_data_approved independent', async () => {
      const unverifiedFreeRank1 = makeVerifiedModel({
        id: '66660000-0000-4000-8000-000000000021',
        model_identifier: 'gemini-unverified-free',
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
        pricing_status: 'verified_free',
        pricing_verified_at: null,
        pricing_source: null,
        real_user_data_approved: true,
        fallback_rank: 1,
      });
      const verifiedFreeUnapprovedDataRank2 = makeVerifiedModel({
        id: '66660000-0000-4000-8000-000000000022',
        model_identifier: 'gemini-3.1-flash-lite',
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
        pricing_status: 'verified_free',
        pricing_verified_at: new Date().toISOString(),
        pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        real_user_data_approved: false,
        fallback_rank: 2,
      });
      const verifiedPaidRank3 = makeVerifiedModel({
        id: '66660000-0000-4000-8000-000000000023',
        model_identifier: 'gemini-3.8-flash',
        real_user_data_approved: true,
        fallback_rank: 3,
      });

      const db = {
        query: vi.fn(async () => [
          unverifiedFreeRank1,
          verifiedFreeUnapprovedDataRank2,
          verifiedPaidRank3,
        ]),
        transaction: vi.fn(async (_u, op) =>
          op({
            query: vi.fn(async () => [
              unverifiedFreeRank1,
              verifiedFreeUnapprovedDataRank2,
              verifiedPaidRank3,
            ]),
          }),
        ),
      } as unknown as DatabaseService;

      const circuitBreaker = new CircuitBreakerService();
      const router = new ModelRouterService(
        db,
        circuitBreaker,
        new ConfigService({ NODE_ENV: 'test', AI_EXECUTION_MODE: 'real_user' }),
      );

      const selected = await router.selectCandidates(
        'mentor_chat',
        'real_user',
      );
      expect(selected.candidates.map((c) => c.id)).toEqual([
        verifiedPaidRank3.id,
      ]);
      expect(selected.unverifiedPricingSkippedCount).toBe(1);
      // CircuitBreaker was never opened or polluted by the ineligible unverified model
      expect(circuitBreaker.getState(unverifiedFreeRank1.id)).toBe('CLOSED');

      // In production, requesting synthetic mode through ModelRouterService fails closed (503)
      const prodRouter = new ModelRouterService(
        db,
        new CircuitBreakerService(),
        new ConfigService({
          NODE_ENV: 'production',
          AI_EXECUTION_MODE: 'real_user',
        }),
      );
      await expect(
        prodRouter.selectCandidates('mentor_chat', 'synthetic'),
      ).rejects.toMatchObject({ status: 503 });
    });
  });

  describe('Finding 3 (P1): Explicit Provider Usage Verification (usageVerified === true)', () => {
    it('fails closed when usageVerified is undefined, false, or estimated; settles only when usageVerified === true', async () => {
      const baseReq = {
        request_id: '66661111-1111-4111-8111-111111111111',
        task: 'mentor_chat' as const,
        user_id: USER_ID,
        context: { topic: 'usage-verification' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-p6-f3',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      };
      const validReply = {
        content: 'Verified response',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      };
      const model1 = makeVerifiedModel({
        id: MODEL_GOOGLE_ID,
        fallback_rank: 1,
      });
      const model2 = makeVerifiedModel({
        id: MODEL_OPENAI_ID,
        provider_key: 'openai',
        model_identifier: 'gpt-4o-mini',
        fallback_rank: 2,
      });

      // 1. usageVerified === true -> settled as succeeded with verified actual cost
      {
        const finalizeSuccessSpy = vi.fn<
          (
            tel: unknown,
            resId: unknown,
            settlement?: BudgetSettlementRequest | null,
          ) => Promise<string>
        >(async () => 'gen-verified');
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1],
          quotaGuard: { finalizeGenerationSuccess: finalizeSuccessSpy },
          providerAdapter: {
            invoke: vi.fn(async () => ({
              output: validReply,
              inputUnits: 200,
              outputUnits: 100,
              usageVerified: true,
              usageSource: 'provider_authoritative' as const,
              latencyMs: 20,
            })),
          },
        });
        const res = await gateway.execute(baseReq);
        expect(res.cost).toBeGreaterThan(0);
        expect(res.usage_units).toEqual({ input: 200, output: 100 });
        expect(res.pricing_known).toBe(true);
        const settlement = finalizeSuccessSpy.mock.calls[0]?.[2];
        expect(settlement?.status).toBe('succeeded');
        expect(settlement?.actualUsd).toBeGreaterThan(0);
      }

      // 2. usageVerified === undefined (runtime omission) -> MUST fail closed to billing_unknown (cost = 0)
      {
        const finalizeSuccessSpy = vi.fn<
          (
            tel: unknown,
            resId: unknown,
            settlement?: BudgetSettlementRequest | null,
          ) => Promise<string>
        >(async () => 'gen-undef');
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1],
          quotaGuard: { finalizeGenerationSuccess: finalizeSuccessSpy },
          providerAdapter: {
            invoke: vi.fn(
              async () =>
                ({
                  output: validReply,
                  inputUnits: 200,
                  outputUnits: 100,
                  latencyMs: 20,
                }) as unknown as ProviderInvocationResult,
            ),
          },
        });
        const res = await gateway.execute(baseReq);
        expect(res.cost).toBe(0);
        expect(res.usage_units).toEqual({ input: 0, output: 0 });
        expect(res.pricing_known).toBe(false);
        const settlement = finalizeSuccessSpy.mock.calls[0]?.[2];
        expect(settlement?.status).toBe('billing_unknown');
        expect(settlement?.reconciliationReason).toBe(
          'usage_verification_missing',
        );
      }

      // 3. usageVerified === false -> MUST settle as billing_unknown
      {
        const finalizeSuccessSpy = vi.fn<
          (
            tel: unknown,
            resId: unknown,
            settlement?: BudgetSettlementRequest | null,
          ) => Promise<string>
        >(async () => 'gen-false');
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1],
          quotaGuard: { finalizeGenerationSuccess: finalizeSuccessSpy },
          providerAdapter: {
            invoke: vi.fn(async () => ({
              output: validReply,
              inputUnits: 200,
              outputUnits: 100,
              usageVerified: false,
              usageVerificationReason: 'missing_usage' as const,
              latencyMs: 20,
            })),
          },
        });
        const res = await gateway.execute(baseReq);
        expect(res.cost).toBe(0);
        const settlement = finalizeSuccessSpy.mock.calls[0]?.[2];
        expect(settlement?.status).toBe('billing_unknown');
        expect(settlement?.reconciliationReason).toBe('missing_usage');
      }

      // 4. Estimated usage (`usageSource: 'estimated'`), even if `usageVerified: true`, MUST fail closed
      {
        const finalizeSuccessSpy = vi.fn<
          (
            tel: unknown,
            resId: unknown,
            settlement?: BudgetSettlementRequest | null,
          ) => Promise<string>
        >(async () => 'gen-est');
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1],
          quotaGuard: { finalizeGenerationSuccess: finalizeSuccessSpy },
          providerAdapter: {
            invoke: vi.fn(async () => ({
              output: validReply,
              inputUnits: 200,
              outputUnits: 100,
              usageVerified: true,
              usageSource: 'estimated' as const,
              latencyMs: 20,
            })),
          },
        });
        const res = await gateway.execute(baseReq);
        expect(res.cost).toBe(0);
        expect(res.usage_units).toEqual({ input: 0, output: 0 });
        const settlement = finalizeSuccessSpy.mock.calls[0]?.[2];
        expect(settlement?.status).toBe('billing_unknown');
        expect(settlement?.reconciliationReason).toBe(
          'estimated_usage_not_verified',
        );
      }

      // 5. Missing usageVerified on validation failure MUST block automatic paid fallback (1 call only)
      {
        const invoke = vi.fn(
          async () =>
            ({
              output: { bad: true },
              inputUnits: 150,
              outputUnits: 50,
              latencyMs: 15,
            }) as unknown as ProviderInvocationResult,
        );
        const finalizeFailureSpy = vi.fn<
          (
            tel: unknown,
            resId: unknown,
            code?: string,
            settlement?: BudgetSettlementRequest | null,
          ) => Promise<void>
        >(async () => undefined);
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1, model2],
          quotaGuard: { finalizeGenerationFailure: finalizeFailureSpy },
          providerAdapter: { invoke },
          validate: () => {
            throw new Error('validation failed');
          },
        });
        await expect(gateway.execute(baseReq)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        const settlement = finalizeFailureSpy.mock.calls[0]?.[3];
        expect(settlement?.status).toBe('billing_unknown');
        expect(settlement?.reconciliationReason).toBe(
          'usage_verification_missing',
        );
      }

      // 6. ProviderInvocationError with usageUnits but usageVerified omitted -> ambiguous_outcome, no fallback
      {
        const err = new ProviderInvocationError(
          'provider_error',
          'Unverified error usage',
          502,
          undefined,
          { usageUnits: { inputUnits: 120, outputUnits: 40 } },
        );
        expect(err.billingOutcome).toBe('ambiguous_outcome');
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi.fn(async () => {
          throw err;
        });
        const { gateway } = makeGatewayWithMocks({
          candidates: [model1, model2],
          quotaGuard: { settleAttemptBudget: settleSpy },
          providerAdapter: { invoke },
        });
        await expect(gateway.execute(baseReq)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'billing_unknown',
            reconciliationReason: 'usage_verification_missing',
          }),
        );
      }
    });

    it('explicitly sets usageVerified and usageSource across Google, OpenAI, Anthropic, and Synthetic adapters', async () => {
      const adapter = new VercelAiProviderAdapter({
        googleApiKey: 'test-google-key-synthetic',
        openaiApiKey: 'test-openai-key-synthetic',
        anthropicApiKey: 'test-anthropic-key-synthetic',
        allowedMode: 'real_user',
      });
      const validOutput = {
        content: 'Authoritative usage reply',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      };

      const providerModels = [
        makeVerifiedModel({
          id: MODEL_GOOGLE_ID,
          provider_key: 'google',
          model_identifier: 'gemini-3.8-flash',
        }),
        makeVerifiedModel({
          id: MODEL_OPENAI_ID,
          provider_key: 'openai',
          model_identifier: 'gpt-4o-mini',
        }),
        makeVerifiedModel({
          id: MODEL_ANTHROPIC_ID,
          provider_key: 'anthropic',
          model_identifier: 'claude-sonnet-4-6',
        }),
      ];

      for (const model of providerModels) {
        // Authoritative usage
        generateTextMock.mockResolvedValueOnce({
          text: JSON.stringify(validOutput),
          output: validOutput,
          usage: { inputTokens: 150, outputTokens: 60, totalTokens: 210 },
        });
        const verifiedRes = await adapter.invoke({
          requestId: '66662222-2222-4222-8222-222222222222',
          model,
          task: 'mentor_chat',
          language: 'en',
          systemPrompt: 'Base prompt',
          userEnvelope: 'Hello',
          outputSchemaId: 'mentor_chat.v1',
          maxOutputUnits: 500,
          timeoutMs: 8000,
          mode: 'real_user',
        });
        expect(verifiedRes.usageVerified).toBe(true);
        expect(verifiedRes.usageSource).toBe('provider_authoritative');
        expect(verifiedRes.inputUnits).toBe(150);
        expect(verifiedRes.outputUnits).toBe(60);

        // Missing usage -> fails closed
        generateTextMock.mockResolvedValueOnce({
          text: JSON.stringify(validOutput),
          output: validOutput,
          usage: undefined,
        });
        const missingRes = await adapter.invoke({
          requestId: '66662222-2222-4222-8222-222222222223',
          model,
          task: 'mentor_chat',
          language: 'en',
          systemPrompt: 'Base prompt',
          userEnvelope: 'Hello',
          outputSchemaId: 'mentor_chat.v1',
          maxOutputUnits: 500,
          timeoutMs: 8000,
          mode: 'real_user',
        });
        expect(missingRes.usageVerified).toBe(false);
        expect(missingRes.usageSource).toBe('missing');
        expect(missingRes.usageVerificationReason).toBe('missing_usage');
      }

      // Synthetic adapter explicitly returns usageVerified: true & synthetic_deterministic
      const syntheticAdapter = new SyntheticProviderAdapter();
      const synthRes = await syntheticAdapter.invoke({
        requestId: '66662222-2222-4222-8222-222222222224',
        model: makeVerifiedModel({
          id: MODEL_SYNTHETIC_ID,
          provider_key: 'synthetic',
          model_identifier: 'synthetic-offline-v1',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_source: 'internal_synthetic_offline',
          real_user_data_approved: false,
        }),
        task: 'mentor_chat',
        language: 'en',
        systemPrompt: 'Base prompt',
        userEnvelope: 'Hello',
        outputSchemaId: 'mentor_chat.v1',
        maxOutputUnits: 500,
        timeoutMs: 8000,
        mode: 'synthetic',
      });
      expect(synthRes.usageVerified).toBe(true);
      expect(synthRes.usageSource).toBe('synthetic_deterministic');
      expect(
        verifyProviderUsage(undefined, { providerKey: 'google' }).usageVerified,
      ).toBe(false);
    });
  });

  describe('Finding 5 (P1): Provider EPROTO & Transport-Phase Classification Hardening', () => {
    it('classifies confirmed pre-dispatch TLS/connect failures as PRE_DISPATCH and generic EPROTO / post-dispatch errors as AMBIGUOUS', async () => {
      // Confirmed TLS handshake failures BEFORE dispatch -> PRE_DISPATCH
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('certificate has expired'), {
            code: 'CERT_HAS_EXPIRED',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('Hostname/IP does not match certificate'), {
            code: 'ERR_TLS_CERT_ALTNAME_INVALID',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('wrong version number'), {
            code: 'ERR_SSL_WRONG_VERSION_NUMBER',
          }),
        ),
      ).toBe(true);

      // Confirmed connection / DNS failures BEFORE dispatch -> PRE_DISPATCH
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), {
            code: 'ECONNREFUSED',
            syscall: 'connect',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('getaddrinfo ENOTFOUND api.google.invalid'), {
            code: 'ENOTFOUND',
            syscall: 'getaddrinfo',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('connect ETIMEDOUT 10.0.0.1:443'), {
            code: 'ETIMEDOUT',
            syscall: 'connect',
          }),
        ),
      ).toBe(true);

      // Generic EPROTO -> AMBIGUOUS (NEVER unconditionally PRE_DISPATCH!)
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('write EPROTO 140234:error:routines'), {
            code: 'EPROTO',
          }),
        ),
      ).toBe(false);
      expect(
        isPreDispatchNetworkError(
          new Error('fetch failed', {
            cause: Object.assign(new Error('protocol error'), {
              code: 'EPROTO',
            }),
          }),
        ),
      ).toBe(false);

      // Bare ETIMEDOUT without connect syscall & post-dispatch socket hangup -> AMBIGUOUS
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('read ETIMEDOUT'), { code: 'ETIMEDOUT' }),
        ),
      ).toBe(false);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
        ),
      ).toBe(false);

      // Test actual VercelAiProviderAdapter mapping + content-free operational telemetry
      const warnSpy = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => {});
      const adapter = new VercelAiProviderAdapter({
        googleApiKey: 'test-google-key-synthetic',
        allowedMode: 'real_user',
      });
      const req = {
        requestId: '66663333-3333-4333-8333-333333333333',
        model: makeVerifiedModel(),
        task: 'mentor_chat' as const,
        language: 'en' as const,
        systemPrompt: 'Base prompt',
        userEnvelope: 'Sensitive learner input MUST NOT be logged',
        outputSchemaId: 'mentor_chat.v1',
        maxOutputUnits: 500,
        timeoutMs: 8000,
        mode: 'real_user' as const,
      };

      // 1. Generic EPROTO through adapter -> billingOutcome = ambiguous_outcome
      generateTextMock.mockRejectedValueOnce(
        new Error('fetch failed', {
          cause: Object.assign(new Error('write EPROTO'), { code: 'EPROTO' }),
        }),
      );
      await expect(adapter.invoke(req)).rejects.toMatchObject({
        kind: 'provider_error',
        classification: 'network_error',
        billingOutcome: 'ambiguous_outcome',
      });

      // 2. Confirmed TLS handshake failure through adapter -> pre_dispatch_non_billable
      generateTextMock.mockRejectedValueOnce(
        new Error('fetch failed', {
          cause: Object.assign(new Error('certificate has expired'), {
            code: 'CERT_HAS_EXPIRED',
          }),
        }),
      );
      await expect(adapter.invoke(req)).rejects.toMatchObject({
        kind: 'provider_error',
        classification: 'network_error',
        billingOutcome: 'pre_dispatch_non_billable',
      });

      // 3. Post-dispatch timeout -> ambiguous_outcome
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      generateTextMock.mockRejectedValueOnce(abortErr);
      await expect(adapter.invoke(req)).rejects.toMatchObject({
        kind: 'timeout',
        classification: 'timeout',
        billingOutcome: 'ambiguous_outcome',
      });

      // 4. Provider response 429 -> rate_limit + confirmed_non_billable
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: 'Too many requests',
          url: 'https://generativelanguage.googleapis.com/v1beta/models',
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { 'retry-after': '15' },
          responseBody: '{"error":{"status":"RESOURCE_EXHAUSTED"}}',
          isRetryable: true,
        }),
      );
      await expect(adapter.invoke(req)).rejects.toMatchObject({
        kind: 'rate_limit',
        classification: 'rate_limit',
        billingOutcome: 'confirmed_non_billable',
      });

      // 5. Provider response 500 -> provider_5xx + ambiguous_outcome
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: 'Internal error',
          url: 'https://generativelanguage.googleapis.com/v1beta/models',
          requestBodyValues: {},
          statusCode: 500,
          responseHeaders: {},
          responseBody: '{"error":{"message":"internal"}}',
          isRetryable: true,
        }),
      );
      await expect(adapter.invoke(req)).rejects.toMatchObject({
        kind: 'provider_error',
        classification: 'provider_5xx',
        billingOutcome: 'ambiguous_outcome',
      });

      // Verify content-free telemetry logged billingOutcome without leaking prompt content
      const loggedText = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(loggedText).toContain('billingOutcome=ambiguous_outcome');
      expect(loggedText).toContain('billingOutcome=pre_dispatch_non_billable');
      expect(loggedText).toContain('billingOutcome=confirmed_non_billable');
      expect(loggedText).not.toContain('Sensitive learner input');
    });

    it('blocks automatic paid fallback on generic EPROTO while permitting approved fallback on confirmed pre-dispatch failure and 429', async () => {
      const adapter = new VercelAiProviderAdapter({
        googleApiKey: 'test-google-key-synthetic',
        openaiApiKey: 'test-openai-key-synthetic',
        allowedMode: 'real_user',
      });
      const primary = makeVerifiedModel({
        id: MODEL_GOOGLE_ID,
        provider_key: 'google',
        fallback_rank: 1,
      });
      const fallback = makeVerifiedModel({
        id: MODEL_OPENAI_ID,
        provider_key: 'openai',
        model_identifier: 'gpt-4o-mini',
        fallback_rank: 2,
      });
      const baseReq = {
        request_id: '66664444-4444-4444-8444-444444444444',
        task: 'mentor_chat' as const,
        user_id: USER_ID,
        context: { topic: 'eproto-fallback-test' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-p6-f5',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
        mode: 'real_user' as const,
      };
      const validReply = {
        content: 'Approved fallback succeeded',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      };

      // A. Generic EPROTO on primary -> NO automatic paid fallback (generateText called ONCE)
      {
        generateTextMock.mockReset();
        generateTextMock.mockRejectedValueOnce(
          new Error('fetch failed', {
            cause: Object.assign(new Error('write EPROTO'), { code: 'EPROTO' }),
          }),
        );
        const settleSpy = vi.fn(async () => undefined);
        const { gateway } = makeGatewayWithMocks({
          candidates: [primary, fallback],
          quotaGuard: { settleAttemptBudget: settleSpy },
          providerAdapter: adapter,
        });
        await expect(gateway.execute(baseReq)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(generateTextMock).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'billing_unknown' }),
        );
      }

      // B. Confirmed pre-dispatch ECONNREFUSED on primary -> approved fallback permitted (2 calls)
      {
        generateTextMock.mockReset();
        generateTextMock
          .mockRejectedValueOnce(
            new Error('fetch failed', {
              cause: Object.assign(new Error('connect ECONNREFUSED'), {
                code: 'ECONNREFUSED',
                syscall: 'connect',
              }),
            }),
          )
          .mockResolvedValueOnce({
            text: JSON.stringify(validReply),
            output: validReply,
            usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 },
          });
        const settleSpy = vi.fn(async () => undefined);
        const { gateway } = makeGatewayWithMocks({
          candidates: [primary, fallback],
          quotaGuard: { settleAttemptBudget: settleSpy },
          providerAdapter: adapter,
        });
        const res = await gateway.execute(baseReq);
        expect(res.fallback_used).toBe(true);
        expect(res.provider_id).toBe('openai');
        expect(generateTextMock).toHaveBeenCalledTimes(2);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'failed', actualUsd: 0 }),
        );
      }

      // C. HTTP 429 on primary -> approved rate-limit fallback permitted (2 calls)
      {
        generateTextMock.mockReset();
        generateTextMock
          .mockRejectedValueOnce(
            new APICallError({
              message: 'Rate limit exceeded',
              url: 'https://generativelanguage.googleapis.com/v1beta/models',
              requestBodyValues: {},
              statusCode: 429,
              responseHeaders: { 'retry-after': '10' },
              responseBody: '{"error":{"status":"RESOURCE_EXHAUSTED"}}',
              isRetryable: true,
            }),
          )
          .mockResolvedValueOnce({
            text: JSON.stringify(validReply),
            output: validReply,
            usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 },
          });
        const { gateway } = makeGatewayWithMocks({
          candidates: [primary, fallback],
          providerAdapter: adapter,
        });
        const res = await gateway.execute(baseReq);
        expect(res.fallback_used).toBe(true);
        expect(res.provider_id).toBe('openai');
        expect(generateTextMock).toHaveBeenCalledTimes(2);
      }
    });
  });
});
