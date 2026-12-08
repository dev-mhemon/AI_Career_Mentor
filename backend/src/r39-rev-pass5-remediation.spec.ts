import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AiModelRecord } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from './ai/services/context-builder.service.js';
import type { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import {
  ProviderInvocationError,
  type ProviderAdapter,
} from './ai/services/provider.adapter.js';
import {
  evaluateModelPricing,
  QuotaGuardService,
  type BudgetSettlementRequest,
} from './ai/services/quota-guard.service.js';
import {
  isPreDispatchNetworkError,
  verifyProviderUsage,
} from './ai/services/vercel-ai.adapter.js';
import type { DatabaseService } from './auth/services/database.service.js';

const VERIFIED_PRIMARY: AiModelRecord = {
  id: '55551111-1111-4111-8111-111111111111',
  provider_key: 'google',
  model_identifier: 'gemini-3.8-flash',
  display_name: 'Google Gemini 3.8 Flash',
  input_price_per_m_units: 0.75,
  output_price_per_m_units: 3.75,
  pricing_status: 'verified',
  pricing_verified_at: new Date().toISOString(),
  pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
  approved_tasks: ['mentor_chat', 'roadmap_generate'],
  real_user_data_approved: true,
  fallback_rank: 1,
  is_active: true,
};

const VERIFIED_FALLBACK: AiModelRecord = {
  ...VERIFIED_PRIMARY,
  id: '55552222-2222-4222-8222-222222222222',
  model_identifier: 'gemini-3.5-flash-lite',
  input_price_per_m_units: 0.3,
  output_price_per_m_units: 2.5,
  fallback_rank: 2,
};

function makeGateway(opts: {
  candidates: AiModelRecord[];
  providerAdapter: ProviderAdapter;
  settleSpy?: ReturnType<typeof vi.fn>;
  reserveSpy?: ReturnType<typeof vi.fn>;
  finalizeSuccessSpy?: ReturnType<typeof vi.fn>;
  finalizeFailureSpy?: ReturnType<typeof vi.fn>;
}) {
  const settleAttemptBudget = opts.settleSpy ?? vi.fn(async () => undefined);
  const reserveAttemptBudget =
    opts.reserveSpy ??
    vi.fn(async (req: { attemptKey: string }) => ({
      outcome: 'created' as const,
      attemptKey: req.attemptKey,
      reservedUsd: 0.15,
      pricingKnown: true,
    }));
  const finalizeGenerationSuccess =
    opts.finalizeSuccessSpy ?? vi.fn(async () => 'gen-p5-1');
  const finalizeGenerationFailure =
    opts.finalizeFailureSpy ?? vi.fn(async () => undefined);

  const quotaGuard = {
    reserveUserQuota: vi.fn(async () => ({
      reservationId: 'res-p5-1',
      telemetryRequestId: '55559999-9999-4999-8999-999999999999',
    })),
    touchQuotaReservation: vi.fn(async () => undefined),
    reserveAttemptBudget,
    settleAttemptBudget,
    finalizeGenerationSuccess,
    finalizeGenerationFailure,
    failQuotaReservation: vi.fn(async () => undefined),
    recordGenerationTelemetry: vi.fn(async () => 'gen-fail-1'),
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
  } as unknown as QuotaGuardService;

  const gateway = new AiGatewayService(
    quotaGuard,
    {
      resolvePrompt: vi.fn().mockResolvedValue({
        promptVersionId: '55558888-8888-4888-8888-888888888888',
        outputSchemaId: 'mentor_chat.v1',
        systemPrompt: 'Base prompt',
        templateHash: 'hash-p5',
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
    new CircuitBreakerService(),
    {
      validate: vi.fn((_t, _s, output) => output),
    } as unknown as OutputValidatorService,
    opts.providerAdapter,
    undefined,
    new ConfigService({}),
  );

  return {
    gateway,
    settleAttemptBudget,
    reserveAttemptBudget,
    finalizeGenerationSuccess,
    finalizeGenerationFailure,
  };
}

describe('R39-REV Pass-5 — Targeted Financial & Security Remediation', () => {
  describe('P5-001: Zero-Token and Unverified Provider Usage', () => {
    it('rejects zero-input, missing, partial, negative, fractional, unsafe, inconsistent-total, invalid-cached, invalid-reasoning, and zero-output-with-content usage while permitting explicit zero-output when semantics support it', () => {
      // 1. Non-empty paid request with (0, 0) MUST fail verification
      expect(
        verifyProviderUsage(
          { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
          { providerKey: 'google', requirePositiveInput: true },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'zero_input_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 2. Missing usage
      expect(verifyProviderUsage(undefined, { providerKey: 'google' })).toEqual(
        {
          usageVerified: false,
          reason: 'missing_usage',
          inputUnits: 0,
          outputUnits: 0,
        },
      );

      // 3. Partial usage (missing output or missing input)
      expect(
        verifyProviderUsage({ inputTokens: 150 }, { providerKey: 'google' }),
      ).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });
      expect(
        verifyProviderUsage({ outputTokens: 40 }, { providerKey: 'google' }),
      ).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 4. Negative token values
      expect(
        verifyProviderUsage(
          { inputTokens: -10, outputTokens: 20 },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 5. Fractional & unsafe integer token values
      expect(
        verifyProviderUsage(
          { inputTokens: 100.5, outputTokens: 20 },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_usage',
        inputUnits: 0,
        outputUnits: 0,
      });
      expect(
        verifyProviderUsage(
          { inputTokens: Number.MAX_SAFE_INTEGER + 10, outputTokens: 20 },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 6. Inconsistent total token count
      expect(
        verifyProviderUsage(
          { inputTokens: 100, outputTokens: 50, totalTokens: 180 },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'inconsistent_total',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 7. Invalid cached-token breakdown
      expect(
        verifyProviderUsage(
          {
            inputTokens: 100,
            outputTokens: 50,
            inputTokenDetails: {
              cacheReadTokens: 150,
              noCacheTokens: undefined,
              cacheWriteTokens: undefined,
            },
          },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_cached_tokens',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 8. Invalid reasoning-token breakdown
      expect(
        verifyProviderUsage(
          {
            inputTokens: 100,
            outputTokens: 30,
            outputTokenDetails: { textTokens: 20, reasoningTokens: 25 },
          },
          { providerKey: 'google' },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'invalid_reasoning_breakdown',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 9. Zero output with non-empty output content MUST fail
      expect(
        verifyProviderUsage(
          { inputTokens: 120, outputTokens: 0, totalTokens: 120 },
          {
            providerKey: 'google',
            requirePositiveInput: true,
            hasOutputContent: true,
          },
        ),
      ).toEqual({
        usageVerified: false,
        reason: 'zero_output_with_content',
        inputUnits: 0,
        outputUnits: 0,
      });

      // 10. Legitimate explicit zero-output response (e.g., empty/refusal finish) with positive input
      expect(
        verifyProviderUsage(
          { inputTokens: 120, outputTokens: 0, totalTokens: 120 },
          {
            providerKey: 'google',
            requirePositiveInput: true,
            hasOutputContent: false,
          },
        ),
      ).toEqual({
        usageVerified: true,
        inputUnits: 120,
        outputUnits: 0,
      });

      // 11. Valid complete provider usage
      expect(
        verifyProviderUsage(
          { inputTokens: 250, outputTokens: 80, totalTokens: 330 },
          {
            providerKey: 'google',
            requirePositiveInput: true,
            hasOutputContent: true,
          },
        ),
      ).toEqual({
        usageVerified: true,
        inputUnits: 250,
        outputUnits: 80,
      });
    });

    it('never settles (0, 0) paid provider usage as $0 succeeded in AiGatewayService; retains billing_unknown', async () => {
      const finalizeSuccessSpy = vi.fn<
        (
          tel: unknown,
          resId: unknown,
          settlement?: BudgetSettlementRequest | null,
        ) => Promise<string>
      >(async () => 'gen-p5-zero');
      const { gateway } = makeGateway({
        candidates: [VERIFIED_PRIMARY],
        finalizeSuccessSpy,
        providerAdapter: {
          invoke: vi.fn(async () => ({
            output: {
              content: 'Non-empty reply',
              language: 'en',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 0,
            outputUnits: 0,
            usageVerified: true,
            latencyMs: 20,
          })),
        },
      });

      await gateway.execute({
        request_id: '55550001-0001-4001-8001-000000000001',
        task: 'mentor_chat',
        user_id: '55550001-0001-4001-8001-000000000099',
        context: { topic: 'zero-token-guard' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-p5-zero',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      });

      expect(finalizeSuccessSpy).toHaveBeenCalledTimes(1);
      const settlementArg = finalizeSuccessSpy.mock.calls[0]?.[2] as
        BudgetSettlementRequest | undefined;
      expect(settlementArg?.status).toBe('billing_unknown');
      expect(settlementArg?.reconciliationReason).toBe('zero_input_usage');
    });
  });

  describe('P5-004: Pricing Verification Fail-Closed (No Fail-Open on Missing Status)', () => {
    it('fails closed for missing, null, unknown, incomplete, stale, and invalid pricing across interactive and background tasks without creating reservations or calling providers', async () => {
      // Missing pricing_status with nonzero prices MUST fail closed (never auto-verify)
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
        }),
      ).toMatchObject({ known: false, status: 'missing' });

      // Null pricing_status with nonzero prices MUST fail closed
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: null,
        }),
      ).toMatchObject({ known: false, status: 'missing' });

      // Unknown, incomplete, stale, invalid negative, and stale provenance MUST fail closed
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'unknown',
        }),
      ).toMatchObject({ known: false, status: 'unknown' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'incomplete',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'stale',
        }),
      ).toMatchObject({ known: false, status: 'stale' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: -0.5,
          output_price_per_m_units: 3.75,
          pricing_status: 'verified',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'verified',
          pricing_verified_at: '2020-01-01T00:00:00Z',
          pricing_source: 'old_catalog',
        }),
      ).toMatchObject({ known: false, status: 'stale' });

      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'verified',
          pricing_verified_at: null,
          pricing_source: 'catalog',
        }),
      ).toMatchObject({ known: false, status: 'stale' });

      // Verified paid model with fresh provenance -> eligible
      expect(evaluateModelPricing(VERIFIED_PRIMARY)).toMatchObject({
        known: true,
        status: 'verified',
        inputRatePerM: 0.75,
        outputRatePerM: 3.75,
      });

      // Explicit verified_free (0/0) with full provenance and synthetic -> eligible; missing provenance or nonzero -> rejected (P6-F2)
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          model_identifier: 'gemini-3.1-flash-lite',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
          pricing_verified_at: new Date().toISOString(),
          pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
        }),
      ).toMatchObject({ known: true, status: 'verified_free' });
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });
      expect(
        evaluateModelPricing({
          provider_key: 'google',
          input_price_per_m_units: 0.5,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free',
        }),
      ).toMatchObject({ known: false, status: 'incomplete' });
      expect(
        evaluateModelPricing({
          provider_key: 'synthetic',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
        }),
      ).toMatchObject({ known: true, status: 'verified_free' });

      // Legacy nonzero-priced model without pricing_status MUST NOT touch DB or dispatch provider
      const dbQuerySpy = vi.fn();
      const dbMock = {
        query: dbQuerySpy,
        transaction: vi.fn(async (_u, fn) => fn({ query: dbQuerySpy })),
      } as unknown as DatabaseService;
      const quotaGuard = new QuotaGuardService(dbMock, new ConfigService({}));
      const legacyModel: AiModelRecord = {
        ...VERIFIED_PRIMARY,
        pricing_status: undefined,
      };

      for (const task of ['mentor_chat', 'roadmap_generate'] as const) {
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: `p5-legacy-block-${task}`,
            task,
            model: legacyModel,
            maxInputUnits: 1000,
            maxOutputUnits: 500,
            timeoutMs: 5000,
          }),
        ).rejects.toMatchObject({ status: 503 });
      }
      expect(dbQuerySpy).not.toHaveBeenCalled();
    });
  });

  describe('P5-005: HTTP 503 Ambiguous Provider Outcome vs Pre-Dispatch / Confirmed Non-Billable', () => {
    it('distinguishes pre-dispatch DNS/connect/TLS failures from post-dispatch socket drops', () => {
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:443'), {
            code: 'ECONNREFUSED',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('getaddrinfo ENOTFOUND api.example.com'), {
            code: 'ENOTFOUND',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('certificate has expired'), {
            code: 'CERT_HAS_EXPIRED',
          }),
        ),
      ).toBe(true);
      expect(
        isPreDispatchNetworkError(
          Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
        ),
      ).toBe(false);
    });

    it('blocks automatic paid fallback on generic HTTP 503, timeout, unverified 5xx, and partial usage while permitting safe fallback on proven pre-dispatch and confirmed non-billable failures', async () => {
      const baseRequest = {
        request_id: '55550005-0005-4005-8005-000000000005',
        task: 'mentor_chat' as const,
        user_id: '55550005-0005-4005-8005-000000000099',
        context: { topic: 'http-503-ambiguity' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-p5-503',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      };

      // 1. Generic HTTP 503 after dispatch -> NO paid fallback (1 call), billing_unknown retained
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi.fn(async () => {
          throw new ProviderInvocationError(
            'rate_limit',
            'Google Gemini provider temporarily unavailable',
            503,
            undefined,
            { classification: 'provider_unavailable' },
          );
        });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        await expect(gateway.execute(baseRequest)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'billing_unknown',
            reconciliationReason: 'provider_503_outcome_unknown',
          }),
        );
      }

      // 2. Timeout after dispatch -> NO paid fallback (1 call), billing_unknown retained
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi.fn(async () => {
          throw new ProviderInvocationError('timeout', 'Timed out', 504);
        });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        await expect(gateway.execute(baseRequest)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'billing_unknown' }),
        );
      }

      // 3. Unverified provider 5xx -> NO paid fallback (1 call)
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi.fn(async () => {
          throw new ProviderInvocationError('provider_error', '500', 500);
        });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        await expect(gateway.execute(baseRequest)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'billing_unknown' }),
        );
      }

      // 4. Partial usage on error -> NO paid fallback (1 call)
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi.fn(async () => {
          throw new ProviderInvocationError(
            'provider_error',
            'Partial',
            502,
            undefined,
            {
              usageVerified: false,
              usageVerificationReason: 'partial_usage',
            },
          );
        });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        await expect(gateway.execute(baseRequest)).rejects.toBeInstanceOf(
          HttpException,
        );
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'billing_unknown',
            reconciliationReason: 'partial_usage',
          }),
        );
      }

      // 5. Connection failure BEFORE dispatch (`pre_dispatch_non_billable`) -> SAFE fallback (2 calls)
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi
          .fn()
          .mockRejectedValueOnce(
            new ProviderInvocationError(
              'provider_error',
              'Pre-dispatch connect refused',
              502,
              undefined,
              {
                classification: 'network_error',
                billingOutcome: 'pre_dispatch_non_billable',
              },
            ),
          )
          .mockResolvedValueOnce({
            output: {
              content: 'Fallback succeeded',
              language: 'en',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 100,
            outputUnits: 40,
            usageVerified: true,
            latencyMs: 30,
          });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        const res = await gateway.execute(baseRequest);
        expect(res.fallback_used).toBe(true);
        expect(invoke).toHaveBeenCalledTimes(2);
        expect(settleSpy).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'failed', actualUsd: 0 }),
        );
      }

      // 6. Explicit provider-verified non-billable guarantee (`confirmed_non_billable`) -> SAFE fallback (2 calls)
      {
        const settleSpy = vi.fn(async () => undefined);
        const invoke = vi
          .fn()
          .mockRejectedValueOnce(
            new ProviderInvocationError(
              'rate_limit',
              'Documented pre-execution non-billable 503',
              503,
              undefined,
              {
                classification: 'provider_unavailable',
                billingOutcome: 'confirmed_non_billable',
              },
            ),
          )
          .mockResolvedValueOnce({
            output: {
              content: 'Fallback succeeded',
              language: 'en',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 100,
            outputUnits: 40,
            usageVerified: true,
            latencyMs: 25,
          });
        const { gateway } = makeGateway({
          candidates: [VERIFIED_PRIMARY, VERIFIED_FALLBACK],
          providerAdapter: { invoke },
          settleSpy,
        });
        const res = await gateway.execute(baseRequest);
        expect(res.fallback_used).toBe(true);
        expect(invoke).toHaveBeenCalledTimes(2);
      }
    });
  });
});
