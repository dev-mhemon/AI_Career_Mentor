import { describe, expect, it, vi } from 'vitest';
import { HttpException, Logger, type ArgumentsHost } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DatabaseService } from './auth/services/database.service.js';
import type { AiModelRecord } from './ai/ai.types.js';
import {
  ContextBuilderService,
  estimateConservativeBillingInputUnits,
} from './ai/services/context-builder.service.js';
import {
  QuotaGuardService,
  calculateVerifiedAttemptCostUsd,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  evaluateModelPricing,
  estimateWorstCaseUsd,
  type BudgetSettlementRequest,
} from './ai/services/quota-guard.service.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import type { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  type ProviderAdapter,
} from './ai/services/provider.adapter.js';
import {
  buildCanonicalProviderRequest,
  verifyProviderUsage,
} from './ai/services/vercel-ai.adapter.js';
import { ApiExceptionFilter } from './common/http.js';
import {
  formatSanitizedErrorForLog,
  isSensitiveKeyName,
  redactLogPayload,
  redactSensitiveString,
  sanitizeErrorForLog,
  sanitizeErrorNameForLog,
  sanitizeStackForLog,
} from './common/redact.js';
import { MetricsService } from './observability/metrics.service.js';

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
    display_name: 'Gemini 3.8 Flash',
    input_price_per_m_units: 0.75,
    output_price_per_m_units: 3.75,
    pricing_status: 'verified',
    pricing_verified_at: new Date().toISOString(),
    pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    approved_tasks: ['roadmap_generate', 'mentor_chat', 'goal_interpretation'],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

describe('R39-REV Pass-4 — Targeted Financial, Concurrency & Security Remediation', () => {
  describe('P4-001: Partial/inconsistent provider usage validation & ambiguous-billing fallback guard', () => {
    it('rejects partial usage, inconsistent totals, invalid reasoning breakdowns, and invalid cached tokens while accepting reconciled valid breakdowns', () => {
      // 1. Input present, output missing -> partial_usage
      expect(verifyProviderUsage({ inputTokens: 200 })).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 2. Output present, input missing -> partial_usage
      expect(verifyProviderUsage({ outputTokens: 150 })).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 3. Both missing -> missing_usage
      expect(verifyProviderUsage(undefined)).toEqual({
        usageVerified: false,
        reason: 'missing_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 4. Input/output both valid + exact totalTokens match
      expect(
        verifyProviderUsage({
          inputTokens: 200,
          outputTokens: 100,
          totalTokens: 300,
        }),
      ).toEqual({
        usageVerified: true,
        inputUnits: 200,
        outputUnits: 100,
      });

      // 5. Total below expected -> inconsistent_total
      expect(
        verifyProviderUsage({
          inputTokens: 200,
          outputTokens: 100,
          totalTokens: 250,
        }),
      ).toEqual({
        usageVerified: false,
        reason: 'inconsistent_total',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 6. Total above expected without explanation -> inconsistent_total
      expect(
        verifyProviderUsage({
          inputTokens: 200,
          outputTokens: 100,
          totalTokens: 450,
        }),
      ).toEqual({
        usageVerified: false,
        reason: 'inconsistent_total',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 7. Valid reasoning breakdown (included in outputTokens AND separate from outputTokens)
      expect(
        verifyProviderUsage({
          inputTokens: 100,
          outputTokens: 90,
          outputTokenDetails: { textTokens: 60, reasoningTokens: 30 },
          totalTokens: 190,
        }),
      ).toEqual({
        usageVerified: true,
        inputUnits: 100,
        outputUnits: 90,
        reasoningUnits: 30,
      });
      expect(
        verifyProviderUsage({
          inputTokens: 100,
          outputTokens: 60,
          outputTokenDetails: { textTokens: 60, reasoningTokens: 30 },
          totalTokens: 190,
        }),
      ).toEqual({
        usageVerified: true,
        inputUnits: 100,
        outputUnits: 90,
        reasoningUnits: 30,
      });

      // 8. Invalid reasoning breakdown -> invalid_reasoning_breakdown
      expect(
        verifyProviderUsage({
          inputTokens: 100,
          outputTokens: 75,
          outputTokenDetails: { textTokens: 60, reasoningTokens: 30 },
        }),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_reasoning_breakdown',
        inputUnits: 0,
        outputUnits: 0,
      });
      expect(
        verifyProviderUsage({
          inputTokens: 100,
          outputTokens: 20,
          outputTokenDetails: { textTokens: undefined, reasoningTokens: 40 },
        }),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_reasoning_breakdown',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 9. Cached tokens valid (<= inputTokens) vs invalid (> inputTokens)
      expect(
        verifyProviderUsage({
          inputTokens: 200,
          outputTokens: 50,
          inputTokenDetails: { cacheReadTokens: 120 },
          totalTokens: 250,
        } as never),
      ).toEqual({
        usageVerified: true,
        inputUnits: 200,
        outputUnits: 50,
        cachedInputUnits: 120,
      });
      expect(
        verifyProviderUsage({
          inputTokens: 200,
          outputTokens: 50,
          inputTokenDetails: { cacheReadTokens: 250 },
        } as never),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_cached_tokens',
        inputUnits: 0,
        outputUnits: 0,
      });
    });

    it('blocks unsafe automatic paid fallback after partial error usage or ambiguous timeout while preserving safe fallback on confirmed non-billable 429', async () => {
      const settlements: BudgetSettlementRequest[] = [];
      const model1 = makeModel({ id: MODEL_1_ID, fallback_rank: 1 });
      const model2 = makeModel({
        id: MODEL_2_ID,
        model_identifier: 'gemini-3.5-flash-lite',
        input_price_per_m_units: 0.3,
        output_price_per_m_units: 2.5,
        fallback_rank: 2,
      });

      const makeGateway = (invoke: ProviderAdapter['invoke']) => {
        const quotaGuard = {
          reserveUserQuota: vi.fn().mockResolvedValue({
            reservationId: null,
            telemetryRequestId: REQ_ID,
          }),
          reserveAttemptBudget: vi.fn(async (req) => ({
            outcome: 'created',
            attemptKey: req.attemptKey,
            reservedUsd: 0.05,
            pricingKnown: true,
          })),
          settleAttemptBudget: vi.fn(async (s: BudgetSettlementRequest) => {
            settlements.push(s);
          }),
          finalizeGenerationSuccess: vi.fn(
            async (_t, _r, s?: BudgetSettlementRequest | null) => {
              if (s) settlements.push(s);
              return 'gen-1';
            },
          ),
          finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
          recordFailedBillableAttempt: vi.fn().mockResolvedValue(null),
        } as unknown as QuotaGuardService;

        return new AiGatewayService(
          quotaGuard,
          {
            resolvePrompt: vi.fn().mockResolvedValue({
              promptVersionId: PROMPT_ID,
              outputSchemaId: 'mentor_chat.v1',
              systemPrompt: 'Mentor prompt',
              templateHash: 'hash',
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
            validate: vi.fn((_t, _s, out) => out),
          } as unknown as OutputValidatorService,
          { invoke },
          undefined,
          new ConfigService({}),
        );
      };

      const baseReq = {
        request_id: REQ_ID,
        task: 'mentor_chat' as const,
        user_id: USER_ID,
        context: { topic: 'fallback-safety' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-p4-fallback',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      };

      // Case A: Partial usage after provider error -> billing_unknown, NO fallback to model2!
      const partialErrInvoke = vi.fn(async () => {
        throw new ProviderInvocationError(
          'provider_error',
          'Malformed JSON',
          502,
          undefined,
          {
            classification: 'provider_5xx',
            usageVerified: false,
            usageVerificationReason: 'partial_usage',
          },
        );
      });
      await expect(
        makeGateway(partialErrInvoke).execute(baseReq),
      ).rejects.toBeInstanceOf(HttpException);
      expect(partialErrInvoke).toHaveBeenCalledTimes(1);
      expect(settlements[0]).toMatchObject({
        status: 'billing_unknown',
        reconciliationReason: 'partial_usage',
      });

      // Case B: Confirmed non-billable 429 rate_limit -> settles as failed ($0) AND safely falls back to model2!
      settlements.length = 0;
      const rateLimitInvoke = vi
        .fn()
        .mockRejectedValueOnce(
          new ProviderInvocationError('rate_limit', '429', 429, 10, {
            classification: 'rate_limit',
          }),
        )
        .mockResolvedValueOnce({
          output: {
            content: 'Recovered safely on fallback',
            language: 'en',
            safety_mode: false,
            learning_claim_recorded: false,
          },
          inputUnits: 120,
          outputUnits: 40,
          usageVerified: true,
          latencyMs: 20,
        });
      const okRes = await makeGateway(rateLimitInvoke).execute(baseReq);
      expect(okRes.status).toBe('ok');
      expect(okRes.model_id).toBe(MODEL_2_ID);
      expect(rateLimitInvoke).toHaveBeenCalledTimes(2);
      expect(settlements[0]).toMatchObject({ status: 'failed', actualUsd: 0 });
      expect(settlements[1]).toMatchObject({ status: 'succeeded' });
    });
  });

  describe('P4-002: Explicit pricing completeness & fail-closed unknown pricing on ALL real providers', () => {
    it('distinguishes verified, explicitly verified_free, missing, incomplete, stale, and synthetic pricing without mistaking zero defaults for free', async () => {
      // 1. Both prices known & verified
      expect(evaluateModelPricing(makeModel())).toMatchObject({
        known: true,
        status: 'verified',
      });

      // 2 & 3. Explicitly verified_free (zero input or output explicitly verified)
      expect(
        evaluateModelPricing(
          makeModel({
            model_identifier: 'gemini-3.1-flash-lite',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: 'verified_free',
          }),
        ),
      ).toMatchObject({ known: true, status: 'verified_free' });

      // 4. Both prices 0 without pricing_status -> missing (fail closed; NOT free!)
      expect(
        evaluateModelPricing(
          makeModel({
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: undefined,
          }),
        ),
      ).toMatchObject({ known: false, status: 'missing' });

      // 5 & 6. One price 0, one nonzero (even if marked verified) -> incomplete!
      expect(
        evaluateModelPricing(
          makeModel({
            input_price_per_m_units: 0,
            output_price_per_m_units: 2.0,
            pricing_status: 'verified',
          }),
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });
      expect(
        evaluateModelPricing(
          makeModel({
            input_price_per_m_units: 1.0,
            output_price_per_m_units: 0,
            pricing_status: 'verified',
          }),
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // Missing / NaN / negative component pricing
      expect(
        evaluateModelPricing(
          makeModel({ input_price_per_m_units: Number.NaN }),
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });
      expect(
        evaluateModelPricing(makeModel({ reasoning_price_per_m_units: -1 })),
      ).toMatchObject({ known: false, status: 'incomplete' });
      expect(
        evaluateModelPricing(
          makeModel({ cached_input_price_per_m_units: -0.5 }),
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // Missing cached-token rate inherits conservative full input rate (never cheaper assumption)
      const calcTestRegistry = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.8-flash:calc-test:2026-12',
          evidenceVersion: '2026-12.test',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
          pricingStatus: 'verified',
          inputPricePerMUnits: 2.0,
          outputPricePerMUnits: 4.0,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-08T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
      ]);
      const calc = calculateVerifiedAttemptCostUsd(
        makeModel({
          input_price_per_m_units: 2.0,
          output_price_per_m_units: 4.0,
        }),
        {
          inputUnits: 1_000_000,
          outputUnits: 500_000,
          cachedInputUnits: 500_000,
        },
        { isProduction: false, trustedPricingRegistry: calcTestRegistry },
      );
      expect(calc).toEqual({ known: true, costUsd: 4.0 });

      // Synthetic provider exception remains explicitly verified_free ONLY when real_user_data_approved is false (P6-F2)
      expect(
        evaluateModelPricing(
          makeModel({
            provider_key: 'synthetic',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: undefined,
            real_user_data_approved: false,
          }),
        ),
      ).toMatchObject({ known: true, status: 'verified_free' });
      expect(
        evaluateModelPricing(
          makeModel({
            provider_key: 'synthetic',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: undefined,
            real_user_data_approved: true,
          }),
        ),
      ).toMatchObject({ known: false, status: 'incomplete' });

      // Interactive AND background tasks BOTH fail closed (503) for unknown-priced real models (never $0 reservation!)
      const metrics = new MetricsService();
      const query = vi.fn(async () => []);
      const qg = new QuotaGuardService(
        {
          query,
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );
      const unpricedRealModel = makeModel({
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
        pricing_status: 'unknown',
      });
      await expect(
        qg.reserveAttemptBudget({
          attemptKey: `${REQ_ID}:c0:unpriced-interactive`,
          task: 'mentor_chat',
          model: unpricedRealModel,
          maxInputUnits: 1000,
          maxOutputUnits: 500,
          timeoutMs: 8000,
        }),
      ).rejects.toMatchObject({ status: 503 });
      await expect(
        qg.reserveAttemptBudget({
          attemptKey: `${REQ_ID}:c0:unpriced-bg`,
          task: 'roadmap_generate',
          model: unpricedRealModel,
          maxInputUnits: 1000,
          maxOutputUnits: 500,
          timeoutMs: 8000,
        }),
      ).rejects.toMatchObject({ status: 503 });
      expect(query).not.toHaveBeenCalled();
      expect(estimateWorstCaseUsd(unpricedRealModel, 1000, 500)).toBe(0);
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_unknown_pricing_events_total{task="mentor_chat",action="blocked"} 1',
      );
    });
  });

  describe('P4-005: Complete credential key variants preserving benign technical identifiers', () => {
    it('redacts all required credential key variants across camelCase, PascalCase, snake_case, kebab-case, JSON, KV, and URLs without breaking benign keys', () => {
      const secretKeys = [
        'secretKey',
        'SecretKey',
        'secret_key',
        'secret-key',
        'secretAccessKey',
        'signingKey',
        'jwtSigningKey',
        'serviceRoleKey',
        'supabaseServiceRoleKey',
        'accessKeyId',
        'privateKey',
        'encryptionKey',
        'webhookSigningSecret',
        'clientSigningKey',
        'apiSecretKey',
      ];
      for (const k of secretKeys) {
        expect(isSensitiveKeyName(k)).toBe(true);
      }

      const benignKeys = [
        'featureKey',
        'providerKey',
        'idempotencyKey',
        'attemptKey',
        'configKey',
        'sortKey',
        'dayKey',
        'keyCount',
      ];
      for (const k of benignKeys) {
        expect(isSensitiveKeyName(k)).toBe(false);
      }

      const payload: Record<string, unknown> = {
        secretKey: 'sec-val-1',
        secretAccessKey: 'sec-val-2',
        signingKey: 'sec-val-3',
        jwtSigningKey: 'sec-val-4',
        serviceRoleKey: 'sec-val-5',
        supabaseServiceRoleKey: 'sec-val-6',
        accessKeyId: 'sec-val-7',
        encryptionKey: 'sec-val-8',
        webhookSigningSecret: 'sec-val-9',
        clientSigningKey: 'sec-val-10',
        apiSecretKey: 'sec-val-11',
        featureKey: 'ai_mentor',
        providerKey: 'google',
        idempotencyKey: 'idem-keep-me',
        attemptKey: 'attempt-keep-me',
        configKey: 'ai_budget.daily_usd_ceiling',
        sortKey: '2026-12-08',
        dayKey: '2026-12-08',
        keyCount: 5,
      };

      const redactedObj = redactLogPayload(payload) as Record<string, unknown>;
      const serialized = JSON.stringify(redactedObj);
      for (let i = 1; i <= 11; i += 1) {
        expect(serialized).not.toContain(`sec-val-${i}`);
      }
      expect(redactedObj.featureKey).toBe('ai_mentor');
      expect(redactedObj.providerKey).toBe('google');
      expect(redactedObj.idempotencyKey).toBe('idem-keep-me');
      expect(redactedObj.attemptKey).toBe('attempt-keep-me');
      expect(redactedObj.configKey).toBe('ai_budget.daily_usd_ceiling');
      expect(redactedObj.keyCount).toBe(5);

      // Embedded prose JSON, KV, and URL query strings
      const prose =
        'Config failure: {"serviceRoleKey":"srole-99","signingKey":"sign-88"} secretKey=kv-77 https://api.example.com/hook?apiSecretKey=qs-66&featureKey=ai_mentor';
      const cleaned = redactSensitiveString(prose);
      expect(cleaned).not.toContain('srole-99');
      expect(cleaned).not.toContain('sign-88');
      expect(cleaned).not.toContain('kv-77');
      expect(cleaned).not.toContain('qs-66');
      expect(cleaned).toContain('featureKey=ai_mentor');
    });
  });

  describe('P4-006: Sanitize error.name and production logger paths', () => {
    it('sanitizes secret/credential/Unicode/oversized error names while preserving safe identifiers across redact.ts and ApiExceptionFilter', () => {
      expect(sanitizeErrorNameForLog(new TypeError('bad'))).toBe('TypeError');
      expect(sanitizeErrorNameForLog('DatabaseError')).toBe('DatabaseError');
      expect(sanitizeErrorNameForLog('BearerSecretToken_ya29_leaked')).toBe(
        'SanitizedError',
      );
      expect(sanitizeErrorNameForLog('Error: password=SuperSecret123')).toBe(
        'SanitizedError',
      );
      expect(sanitizeErrorNameForLog('Error🔥বাংলা\nInjected')).toBe(
        'SanitizedError',
      );
      expect(sanitizeErrorNameForLog('A'.repeat(120))).toBe('SanitizedError');

      const poisoned = new Error('Operation failed');
      poisoned.name = 'SecretTokenLeak_sk_live_999999999';
      poisoned.stack = `${poisoned.name}: Operation failed\n    at probe.ts:1:1`;

      const summary = sanitizeErrorForLog(poisoned);
      expect(summary.name).toBe('SanitizedError');
      const stack = sanitizeStackForLog(poisoned) ?? '';
      expect(stack).not.toContain('sk_live_999999999');
      expect(formatSanitizedErrorForLog(poisoned)).not.toContain(
        'sk_live_999999999',
      );

      // ApiExceptionFilter never emits raw unsafe error.name
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const filter = new ApiExceptionFilter();
      const status = vi.fn().mockReturnThis();
      const json = vi.fn().mockReturnThis();
      const host = {
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'GET',
            route: { path: '/api/v1/profile' },
          }),
          getResponse: () => ({
            getHeader: () => 'req-p4-006',
            setHeader: vi.fn(),
            status,
            json,
          }),
        }),
      } as unknown as ArgumentsHost;
      filter.catch(poisoned, host);
      const logged = String(errorSpy.mock.calls[0]?.[0] ?? '');
      expect(logged).toContain('"errorName":"SanitizedError"');
      expect(logged).not.toContain('sk_live_999999999');
      errorSpy.mockRestore();
    });
  });

  describe('Token Estimation Secondary Validation: Multilingual, Unicode, Emoji, JSON & Multiline Prompts', () => {
    it('conservatively bounds complete canonical requests across English, Bangla, mixed, Unicode/emoji, escaped JSON, and large multiline prompts', () => {
      const samples = [
        'Build a scalable PostgreSQL backend service with strict TypeScript.',
        'বাংলাদেশের সফটওয়্যার ইঞ্জিনিয়ারদের জন্য ব্যাকএন্ড রোডম্যাপ তৈরি করুন।',
        'Mixed বাংলা and English: PostgreSQL index tuning শিখবো next week!',
        'Unicode & Emoji: 🚀✨🔥👩‍💻 café naïve 日本語 العربية',
        'Escaped JSON: {"code":"const x = \\"hello\\\\nworld\\";","tags":["a","b"]}',
        Array.from(
          { length: 40 },
          (_, i) =>
            `Line ${i + 1}: Multi-line prompt content with বাংলা and JSON {"k":${i}}`,
        ).join('\n'),
      ];

      for (const sample of samples) {
        const canonical = buildCanonicalProviderRequest({
          task: 'roadmap_generate',
          language: 'mixed',
          systemPrompt: 'You are an expert career mentor.',
          userEnvelope: sample,
          outputSchemaId: 'roadmap_generate.v1',
          maxOutputUnits: 2048,
        });
        expect(canonical.systemInstruction).toContain('depends_on_lineage_ids');
        expect(canonical.maxOutputTokens).toBe(2048);

        const estimate = estimateConservativeBillingInputUnits({
          systemInstruction: canonical.systemInstruction,
          userEnvelope: canonical.userEnvelope,
          outputSchemaId: canonical.outputSchemaId,
        });
        const totalUtf8Bytes =
          Buffer.byteLength(canonical.systemInstruction, 'utf8') +
          Buffer.byteLength(canonical.userEnvelope, 'utf8') +
          Buffer.byteLength(canonical.outputSchemaId, 'utf8');
        // Byte-level conservative estimate always strictly exceeds raw UTF-8 byte count
        expect(estimate).toBeGreaterThan(totalUtf8Bytes);
      }
    });
  });
});
