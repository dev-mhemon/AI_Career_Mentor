import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import type { AiModelRecord } from './ai.types.js';
import {
  AiGatewayService,
  computeCandidateTimeoutMs,
} from './services/ai-gateway.service.js';
import { CircuitBreakerService } from './services/circuit-breaker.service.js';
import {
  ContextBuilderService,
  normalizeBanglaDigits,
  redactPiiText,
  sanitizeContextValue,
} from './services/context-builder.service.js';
import { ModelRouterService } from './services/model-router.service.js';
import { OutputValidatorService } from './services/output-validator.service.js';
import { PromptManagerService } from './services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  type ProviderAdapter,
} from './services/provider.adapter.js';
import {
  DAILY_USD_CEILING_CONFIG_KEY,
  MONTHLY_USD_CEILING_CONFIG_KEY,
  QuotaGuardService,
  TASK_TO_FEATURE_KEY,
} from './services/quota-guard.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_1_ID = '33333333-3333-4333-8333-333333333331';
const MODEL_2_ID = '33333333-3333-4333-8333-333333333332';
const PROMPT_ID = '44444444-4444-4444-8444-444444444444';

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
    approved_tasks: ['mentor_chat', 'goal_interpretation', 'roadmap_generate'],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

describe('R39 Wave 2 — AI Budget, Cost Accounting, Timeout Allocation & Bangla PII', () => {
  describe('R38-AI-001 & R38-AI-003: Budget ceilings, race-safe locking & monthly cap', () => {
    it('keeps ai_budget.daily_usd_ceiling fail-closed when unconfigured, reports readiness honestly, and enforces optional monthly ceiling under global advisory lock', async () => {
      const sqlLog: string[] = [];
      const configs: Record<string, unknown> = {};
      let monthlySpend = 0;
      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        sqlLog.push(sql);
        if (sql.includes('FROM public.system_configurations')) {
          const key = String(params?.[0] ?? '');
          return configs[key] !== undefined
            ? [{ config_value: configs[key] }]
            : [];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: 1.5 }];
        }
        if (sql.includes('monthly_spend_usd')) {
          return [{ monthly_spend_usd: monthlySpend }];
        }
        if (sql.includes('AS used_count')) {
          return [{ used_count: 0 }];
        }
        if (sql.includes('INSERT INTO public.ai_requests')) {
          return [{ id: REQ_ID }];
        }
        return [];
      });
      const db = {
        query,
        transaction: vi.fn(async (_uid, op) => op({ query })),
      } as unknown as DatabaseService;
      const quotaGuard = new QuotaGuardService(
        db,
        new ConfigService({ AI_QUOTA_CACHE_TTL_MS: '100' }),
      );

      // Unconfigured daily ceiling -> readiness false, background throttled (fail-closed)
      const readinessBefore = await quotaGuard.getBudgetReadinessStatus();
      expect(readinessBefore).toEqual({
        dailyCeilingConfigured: false,
        monthlyCeilingConfigured: false,
      });
      await expect(
        quotaGuard.reserveUserQuota(USER_ID, 'roadmap_generate', 'en'),
      ).rejects.toThrow();
      expect(sqlLog.some((s) => s.includes("'ai_budget:global'"))).toBe(true);

      // Configure daily + monthly ceilings -> monthly ceiling exceeded throttles background
      configs[DAILY_USD_CEILING_CONFIG_KEY] = 10;
      configs[MONTHLY_USD_CEILING_CONFIG_KEY] = 50;
      monthlySpend = 51.25;
      quotaGuard.invalidateCache();

      const readinessAfter = await quotaGuard.getBudgetReadinessStatus();
      expect(readinessAfter).toEqual({
        dailyCeilingConfigured: true,
        monthlyCeilingConfigured: true,
      });
      await expect(
        quotaGuard.reserveUserQuota(USER_ID, 'roadmap_generate', 'en'),
      ).rejects.toThrow();

      // Interactive mentor_chat remains exempt at 100% monthly spend
      const interactive = await quotaGuard.reserveUserQuota(
        USER_ID,
        'mentor_chat',
        'bn',
      );
      expect(interactive.reservationId).toBe(REQ_ID);
    });
  });

  describe('R38-AI-002: Synchronous AI usage persistence on public.ai_requests for EP-AD08', () => {
    it('writes feature_key on reserveUserQuota and provider/model/units/latency/validation on finalizeGenerationSuccess', async () => {
      const insertCalls: Array<{ sql: string; params?: unknown[] }> = [];
      const updateCalls: Array<{ sql: string; params?: unknown[] }> = [];

      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.system_configurations')) {
          if (params?.[0] === DAILY_USD_CEILING_CONFIG_KEY) {
            return [{ config_value: 25 }];
          }
          return [];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: 0 }];
        }
        if (sql.includes('AS used_count')) {
          return [{ used_count: 0 }];
        }
        if (sql.includes('INSERT INTO public.ai_requests')) {
          insertCalls.push({ sql, params });
          return [{ id: REQ_ID }];
        }
        if (sql.includes('INSERT INTO public.ai_generations')) {
          insertCalls.push({ sql, params });
          return [{ id: '55555555-5555-4555-8555-555555555555' }];
        }
        if (sql.includes('UPDATE public.ai_requests')) {
          updateCalls.push({ sql, params });
          return [[{ id: REQ_ID }], 1];
        }
        return [];
      });

      const db = {
        query,
        transaction: vi.fn(async (_uid, op) => op({ query })),
      } as unknown as DatabaseService;
      const quotaGuard = new QuotaGuardService(db, new ConfigService({}));

      const reserved = await quotaGuard.reserveUserQuota(
        USER_ID,
        'mentor_chat',
        'bn',
      );
      expect(reserved.reservationId).toBe(REQ_ID);
      expect(insertCalls[0]?.sql).toContain('feature_key');
      expect(insertCalls[0]?.params?.[2]).toBe(TASK_TO_FEATURE_KEY.mentor_chat);

      await quotaGuard.finalizeGenerationSuccess(
        {
          requestId: REQ_ID,
          task: 'mentor_chat',
          featureKey: 'ai_mentor',
          providerKey: 'google',
          modelId: MODEL_1_ID,
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'mentor_chat.v1',
          validationStatus: 'passed',
          fallbackUsed: false,
          language: 'bn',
          inputUnits: 420,
          outputUnits: 180,
          latencyMs: 1_250,
          output: { reply: 'ok', language: 'bn' },
          attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}:passed`,
          pricingKnown: true,
        },
        REQ_ID,
      );

      expect(updateCalls).toHaveLength(1);
      expect(updateCalls[0]?.sql).toContain('provider_key = COALESCE($3');
      expect(updateCalls[0]?.sql).toContain('model_id = COALESCE($4::uuid');
      expect(updateCalls[0]?.sql).toContain('input_units = COALESCE($7');
      expect(updateCalls[0]?.sql).toContain('output_units = COALESCE($8');
      expect(updateCalls[0]?.params).toEqual([
        REQ_ID,
        'ai_mentor',
        'google',
        MODEL_1_ID,
        PROMPT_ID,
        false,
        420,
        180,
        1_250,
        'passed',
      ]);
    });
  });

  describe('R38-AI-003: Fallback-chain & failed-provider billable attempt accounting + unknown pricing', () => {
    it('records validation-failed Candidate #1 AND winning Candidate #2 with distinct idempotent attemptKeys and explicit pricingKnown', async () => {
      const recordedAttempts: Array<{
        modelId: string;
        validationStatus: string;
        inputUnits: number;
        outputUnits: number;
        attemptKey?: string | null;
        pricingKnown?: boolean;
      }> = [];

      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: REQ_ID,
          telemetryRequestId: REQ_ID,
        }),
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi.fn(async (input) => {
          recordedAttempts.push({
            modelId: input.modelId,
            validationStatus: input.validationStatus,
            inputUnits: input.inputUnits,
            outputUnits: input.outputUnits,
            attemptKey: input.attemptKey,
            pricingKnown: input.pricingKnown,
          });
          return 'gen-failed-1';
        }),
        finalizeGenerationSuccess: vi.fn(async (input) => {
          if (input) {
            recordedAttempts.push({
              modelId: input.modelId,
              validationStatus: input.validationStatus,
              inputUnits: input.inputUnits,
              outputUnits: input.outputUnits,
              attemptKey: input.attemptKey,
              pricingKnown: input.pricingKnown,
            });
          }
          return 'gen-win-2';
        }),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const model1 = makeModel({
        id: MODEL_1_ID,
        fallback_rank: 1,
        input_price_per_m_units: 0.75,
        output_price_per_m_units: 3.75,
      });
      const model2 = makeModel({
        id: MODEL_2_ID,
        model_identifier: 'gemini-unpriced-fallback',
        fallback_rank: 2,
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
      });

      const providerAdapter: ProviderAdapter = {
        invoke: vi
          .fn()
          .mockResolvedValueOnce({
            // Fails validation (wrong language)
            output: {
              content: 'Hello in English only',
              language: 'en',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 300,
            outputUnits: 120,
            usageVerified: true,
            latencyMs: 900,
          })
          .mockResolvedValueOnce({
            output: {
              content: 'আপনি প্রথমে SQL এবং API বেসিক শিখুন।',
              language: 'bn',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 310,
            outputUnits: 140,
            usageVerified: true,
            latencyMs: 850,
          }),
      };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'system',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [model1, model2],
            totalApprovedCount: 2,
            quarantinedCount: 0,
            skippedHigherRankCount: 0,
            eligibleModelIds: [MODEL_1_ID, MODEL_2_ID],
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        new OutputValidatorService(),
        providerAdapter,
        undefined,
        new ConfigService({ AI_EXECUTION_MODE: 'real_user' }),
      );

      const res = await gateway.execute({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { role: 'backend' },
        untrusted_inputs: ['আমি ব্যাকএন্ড শিখতে চাই'],
        output_schema: 'mentor_chat.v1',
        language: 'bn',
        idempotency_key: 'idem-r39-fallback',
        budget: {
          max_input_units: 4000,
          max_output_units: 1000,
          timeout_ms: 10_000,
        },
      });

      expect(res.fallback_used).toBe(true);
      expect(recordedAttempts).toHaveLength(2);
      expect(recordedAttempts[0]).toMatchObject({
        modelId: MODEL_1_ID,
        validationStatus: 'failed',
        inputUnits: 300,
        outputUnits: 120,
        attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
        pricingKnown: true,
      });
      expect(recordedAttempts[1]).toMatchObject({
        modelId: MODEL_2_ID,
        validationStatus: 'passed',
        inputUnits: 310,
        outputUnits: 140,
        attemptKey: `${REQ_ID}:c1:${MODEL_2_ID}`,
        pricingKnown: false,
      });
    });

    it('records billable failed provider attempt when ProviderInvocationError reports actual usageUnits, and does NOT fabricate usage when absent', async () => {
      const recorded: unknown[] = [];
      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: REQ_ID,
          telemetryRequestId: REQ_ID,
        }),
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi.fn(async (input) => {
          recorded.push(input);
          return 'gen-err-1';
        }),
        finalizeGenerationSuccess: vi.fn().mockResolvedValue('gen-ok'),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const model1 = makeModel({ id: MODEL_1_ID, fallback_rank: 1 });
      const model2 = makeModel({ id: MODEL_2_ID, fallback_rank: 2 });

      const providerAdapter: ProviderAdapter = {
        invoke: vi
          .fn()
          .mockRejectedValueOnce(
            new ProviderInvocationError(
              'provider_error',
              'Malformed JSON after generation',
              502,
              undefined,
              {
                classification: 'provider_5xx',
                usageUnits: { inputUnits: 250, outputUnits: 90 },
                usageVerified: true,
                latencyMs: 700,
              },
            ),
          )
          .mockRejectedValueOnce(
            new ProviderInvocationError('timeout', 'Network timeout', 504),
          ),
      };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'system',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [model1, model2],
            totalApprovedCount: 2,
            quarantinedCount: 0,
            skippedHigherRankCount: 0,
            eligibleModelIds: [MODEL_1_ID, MODEL_2_ID],
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        new OutputValidatorService(),
        providerAdapter,
        undefined,
        new ConfigService({ AI_EXECUTION_MODE: 'real_user' }),
      );

      await expect(
        gateway.execute({
          task: 'mentor_chat',
          user_id: USER_ID,
          context: {},
          untrusted_inputs: ['hello'],
          output_schema: 'mentor_chat.v1',
          language: 'en',
          idempotency_key: 'idem-r39-err',
          budget: {
            max_input_units: 4000,
            max_output_units: 1000,
            timeout_ms: 10_000,
          },
        }),
      ).rejects.toThrow();

      // Only model1 (with real reported usage) was persisted; model2 (timeout without usage) was NOT fabricated.
      expect(recorded).toHaveLength(1);
      expect(recorded[0]).toMatchObject({
        modelId: MODEL_1_ID,
        inputUnits: 250,
        outputUnits: 90,
        attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
      });
    });
  });

  describe('R38-AI-004: Coherent synchronous 10s timeout allocation', () => {
    it('allocates 7,000ms (70%) to Candidate #1 on a 10s sync budget with 3 models instead of starving it to 3,333ms', () => {
      expect(computeCandidateTimeoutMs(10_000, 10_000, 3)).toBe(7_000);
      expect(computeCandidateTimeoutMs(10_000, 9_500, 2)).toBe(6_650);
      expect(computeCandidateTimeoutMs(10_000, 3_000, 1)).toBe(3_000);
      // Heavy async budget (>25s) preserves 60% allocation
      expect(computeCandidateTimeoutMs(90_000, 90_000, 3)).toBe(54_000);
    });
  });

  describe('R38-AI-005: Bangla & English free-text PII detection without Unix timestamp false positives', () => {
    it('redacts Bangla-digit BD phones, Bangla NIDs, emails, secrets, and payment cards without exposing sensitive values', () => {
      expect(normalizeBanglaDigits('০১৭১২৩৪৫৬৭৮')).toBe('01712345678');

      const banglaPhoneSample = 'আমার নম্বর ০১৭১২৩৪৫৬৭৮ এবং +৮৮০ ১৮১২-৩৪৫৬৭৮';
      const redactedPhone = redactPiiText(banglaPhoneSample);
      expect(redactedPhone.includes('[REDACTED_PHONE]')).toBe(true);
      expect(/০১৭১২৩৪৫৬৭৮|১৮১২/.test(redactedPhone)).toBe(false);

      const banglaNidSample =
        'আমার এনআইডি ১৯৯৫১২৩৪৫৬৭৮৯০১২৩ এবং স্মার্ট কার্ড ৫১২৩৪৫৬৭৮৯';
      const redactedNid = redactPiiText(banglaNidSample);
      expect(redactedNid.includes('[REDACTED_NID]')).toBe(true);
      expect(/১৯৯৫১২৩৪৫৬৭৮৯০১২৩|৫১২৩৪৫৬৭৮৯/.test(redactedNid)).toBe(false);

      const secretSample =
        'Key AKIAIOSFODNN7EXAMPLE and re_abcdefghijklmnopqrstuv and -----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';
      const redactedSecret = redactPiiText(secretSample);
      expect(
        /AKIAIOSFODNN7EXAMPLE|re_abcdef|BEGIN PRIVATE KEY/.test(redactedSecret),
      ).toBe(false);
    });

    it('preserves 10-digit and 13-digit Unix timestamps in technical context while still redacting labeled NIDs', () => {
      const techSample =
        'Use timestamp=1700000000 and Date.now()=1700000000123 ms or `1733550000` in SQL.';
      const result = redactPiiText(techSample);
      expect(result).toContain('1700000000');
      expect(result).toContain('1700000000123');
      expect(result).toContain('`1733550000`');

      // Explicit NID label MUST redact even if numeric value overlaps Unix epoch range
      const labeledNid = redactPiiText('My NID: 1700000000');
      expect(labeledNid).toBe('My NID: [REDACTED_NID]');

      // Expanded SENSITIVE_OBJECT_KEYS stripped cleanly
      const sanitized = sanitizeContextValue({
        firstName: 'Rahim',
        lastName: 'Uddin',
        address: 'Dhaka',
        birthDate: '1998-01-01',
        cookie: 'session=abc',
        jwt: 'tok',
        safeField: 'backend-engineer',
      }) as Record<string, unknown>;
      expect(Object.keys(sanitized)).toEqual(['safeField']);
    });
  });
});
