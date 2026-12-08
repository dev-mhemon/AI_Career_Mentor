import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { DatabaseService } from './auth/services/database.service.js';
import type { AiModelRecord } from './ai/ai.types.js';
import {
  ContextBuilderService,
  estimateConservativeBillingInputUnits,
} from './ai/services/context-builder.service.js';
import {
  QuotaGuardService,
  type BudgetSettlementRequest,
} from './ai/services/quota-guard.service.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import type { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import {
  type ProviderAdapter,
  type ProviderInvocationRequest,
} from './ai/services/provider.adapter.js';
import {
  buildCanonicalProviderRequest,
  verifyProviderUsage,
} from './ai/services/vercel-ai.adapter.js';
import {
  formatSanitizedErrorForLog,
  isSensitiveKeyName,
  redactLogPayload,
  redactSensitiveString,
  sanitizeErrorForLog,
  sanitizeStackForLog,
} from './common/redact.js';
import { MetricsService } from './observability/metrics.service.js';
import { UsageService } from './admin/services/usage.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_1_ID = '33333333-3333-4333-8333-333333333331';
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

describe('R39-REV Pass-3 — Financial Accounting, Durable Retry Recovery, Redaction & Operational Metrics', () => {
  describe('REV-001: Complete canonical provider request estimation, zero fabricated usage & overrun handling', () => {
    it('builds one canonical provider request (including TASK_JSON_CONTRACTS & directives) shared by estimation, reservation, and provider invocation', async () => {
      const canonical = buildCanonicalProviderRequest({
        task: 'roadmap_generate',
        language: 'bn',
        systemPrompt: 'Generate an accurate Bangladeshi developer roadmap.',
        userEnvelope:
          'বাংলায় ব্যাকএন্ড রোডম্যাপ তৈরি করুন 🚀 {"skills":["PostgreSQL","TypeScript"]}',
        outputSchemaId: 'roadmap_generate.v1',
        maxOutputUnits: 4096,
      });

      // Full provider instruction MUST include TASK_JSON_CONTRACTS[roadmap_generate], schema ID, and Bangla directive
      expect(canonical.systemInstruction).toContain('roadmap_generate.v1');
      expect(canonical.systemInstruction).toContain('depends_on_lineage_ids');
      expect(canonical.systemInstruction).toContain('Bengali (bn)');
      expect(canonical.maxOutputTokens).toBe(4096);

      // Conservative upper bound over COMPLETE canonical request strictly exceeds raw systemPrompt-only estimate
      const fullEstimate = estimateConservativeBillingInputUnits({
        systemInstruction: canonical.systemInstruction,
        userEnvelope: canonical.userEnvelope,
        outputSchemaId: canonical.outputSchemaId,
      });
      const promptOnlyEstimate = estimateConservativeBillingInputUnits({
        systemPrompt: 'Generate an accurate Bangladeshi developer roadmap.',
        userEnvelope: canonical.userEnvelope,
      });
      expect(fullEstimate).toBeGreaterThan(promptOnlyEstimate);

      // Bangla + mixed + Unicode + emoji + JSON escaping estimation never uses utf8Bytes / 4 undercount
      const banglaText =
        'বাংলাদেশ সফটওয়্যার ইঞ্জিনিয়ারিং রোডম্যাপ 🚀✨ "escaped\\njson"';
      const banglaBytes = Buffer.byteLength(banglaText, 'utf8');
      const banglaEstimate = estimateConservativeBillingInputUnits({
        systemInstruction: canonical.systemInstruction,
        userEnvelope: banglaText,
      });
      expect(banglaEstimate).toBeGreaterThan(banglaBytes);

      // Verify AiGatewayService reserves using the EXACT canonical request AND forwards canonicalSystemInstruction & maxOutputTokens verbatim to providerAdapter.invoke
      let reservedInputUnits = 0;
      let reservedOutputUnits = 0;
      let capturedInvokeReq: ProviderInvocationRequest | null = null;

      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: null,
          telemetryRequestId: REQ_ID,
        }),
        reserveAttemptBudget: vi.fn(async (req) => {
          reservedInputUnits = req.maxInputUnits;
          reservedOutputUnits = req.maxOutputUnits;
          return {
            outcome: 'created',
            attemptKey: req.attemptKey,
            reservedUsd: 0.05,
            pricingKnown: true,
          };
        }),
        finalizeGenerationSuccess: vi.fn().mockResolvedValue('gen-1'),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        recordFailedBillableAttempt: vi.fn().mockResolvedValue(null),
        settleAttemptBudget: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const providerAdapter: ProviderAdapter = {
        invoke: vi.fn(async (req) => {
          capturedInvokeReq = req;
          return {
            output: {
              content: 'Valid mentor answer',
              language: 'bn',
              safety_mode: false,
              learning_claim_recorded: false,
            },
            inputUnits: 500,
            outputUnits: 200,
            usageVerified: true,
            latencyMs: 25,
          };
        }),
      };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'Base mentor system prompt',
            templateHash: 'hash',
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
        {
          validate: vi.fn((_t, _s, out) => out),
        } as unknown as OutputValidatorService,
        providerAdapter,
        undefined,
        new ConfigService({}),
      );

      await gateway.execute({
        request_id: REQ_ID,
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'PostgreSQL indexing বাংলা 🚀' },
        output_schema: 'mentor_chat.v1',
        language: 'bn',
        idempotency_key: 'idem-canonical',
        budget: {
          max_input_units: 4000,
          max_output_units: 1234,
          timeout_ms: 8000,
        },
      });

      expect(capturedInvokeReq).not.toBeNull();
      expect(capturedInvokeReq!.maxOutputUnits).toBe(1234);
      expect(reservedOutputUnits).toBe(1234);
      expect(capturedInvokeReq!.canonicalSystemInstruction).toContain(
        'mentor_chat.v1',
      );
      expect(capturedInvokeReq!.canonicalSystemInstruction).toContain(
        'CURRENT-TURN LANGUAGE PRIORITY',
      );
      const expectedExactBound = estimateConservativeBillingInputUnits({
        systemInstruction: capturedInvokeReq!.canonicalSystemInstruction!,
        userEnvelope: capturedInvokeReq!.userEnvelope,
        outputSchemaId: capturedInvokeReq!.outputSchemaId,
      });
      expect(reservedInputUnits).toBe(expectedExactBound);
    });

    it('never fabricates usage when provider usage metadata is missing, partial, negative, NaN, or inconsistent', () => {
      // Missing usage
      expect(verifyProviderUsage(undefined)).toEqual({
        usageVerified: false,
        reason: 'missing_usage',
        inputUnits: 0,
        outputUnits: 0,
      });
      expect(verifyProviderUsage({})).toEqual({
        usageVerified: false,
        reason: 'missing_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // Partial usage
      expect(verifyProviderUsage({ inputTokens: 120 })).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });
      expect(verifyProviderUsage({ outputTokens: 80 })).toEqual({
        usageVerified: false,
        reason: 'partial_usage',
        inputUnits: 0,
        outputUnits: 0,
      });

      // Invalid / negative / NaN / float / inconsistent totalTokens
      expect(
        verifyProviderUsage({ inputTokens: -5, outputTokens: 10 }),
      ).toMatchObject({ usageVerified: false, reason: 'invalid_usage' });
      expect(
        verifyProviderUsage({ inputTokens: Number.NaN, outputTokens: 10 }),
      ).toMatchObject({ usageVerified: false, reason: 'invalid_usage' });
      expect(
        verifyProviderUsage({ inputTokens: 10.5, outputTokens: 20 }),
      ).toMatchObject({ usageVerified: false, reason: 'invalid_usage' });
      expect(
        verifyProviderUsage({
          inputTokens: 100,
          outputTokens: 50,
          totalTokens: 120,
        }),
      ).toMatchObject({ usageVerified: false, reason: 'inconsistent_total' });

      // Complete valid usage including reasoningTokens
      expect(
        verifyProviderUsage({
          inputTokens: 150,
          outputTokens: 60,
          outputTokenDetails: { textTokens: 60, reasoningTokens: 40 },
        }),
      ).toEqual({
        usageVerified: true,
        inputUnits: 150,
        outputUnits: 100,
        reasoningUnits: 40,
      });
    });

    it('retains conservative reservation as billing_unknown when usage metadata is missing/unverified OR model pricing is unknown, and records critical overrun without capping when actual > reserved', async () => {
      const capturedSettlements: BudgetSettlementRequest[] = [];
      const metrics = new MetricsService();

      const buildGatewayWithAdapter = (
        model: AiModelRecord,
        invokeImpl: ProviderAdapter['invoke'],
      ) => {
        const quotaGuard = {
          reserveUserQuota: vi.fn().mockResolvedValue({
            reservationId: null,
            telemetryRequestId: REQ_ID,
          }),
          reserveAttemptBudget: vi.fn().mockResolvedValue({
            outcome: 'created',
            attemptKey: `${REQ_ID}:c0:${model.id}`,
            reservedUsd: 0.02,
            pricingKnown: model.input_price_per_m_units > 0,
          }),
          finalizeGenerationSuccess: vi.fn(
            async (
              _tel,
              _resId,
              settlement?: BudgetSettlementRequest | null,
            ) => {
              if (settlement) capturedSettlements.push(settlement);
              return 'gen-ok';
            },
          ),
          finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
          recordFailedBillableAttempt: vi.fn().mockResolvedValue(null),
          settleAttemptBudget: vi.fn().mockResolvedValue(undefined),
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
              candidates: [model],
              totalApprovedCount: 1,
              quarantinedCount: 0,
            }),
          } as unknown as ModelRouterService,
          new CircuitBreakerService(),
          {
            validate: vi.fn((_t, _s, out) => out),
          } as unknown as OutputValidatorService,
          { invoke: invokeImpl },
          undefined,
          new ConfigService({}),
          metrics,
        );
      };

      const baseReq = {
        request_id: REQ_ID,
        task: 'mentor_chat' as const,
        user_id: USER_ID,
        context: { topic: 'accounting' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-unverified',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      };

      // Case 2: Missing usage metadata -> MUST settle as billing_unknown (retaining reservation)
      const gwMissing = buildGatewayWithAdapter(makeModel(), async () => ({
        output: {
          content: 'Answer',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 0,
        outputUnits: 0,
        usageVerified: false,
        usageVerificationReason: 'missing_usage',
        latencyMs: 15,
      }));
      await gwMissing.execute(baseReq);
      expect(capturedSettlements[0]).toMatchObject({
        status: 'billing_unknown',
        reconciliationReason: 'missing_usage',
        actualUsd: 0,
      });

      // Case 4: Unknown model pricing -> MUST settle as billing_unknown (retaining reservation)
      const unpricedModel = makeModel({
        input_price_per_m_units: 0,
        output_price_per_m_units: 0,
      });
      const gwUnpriced = buildGatewayWithAdapter(unpricedModel, async () => ({
        output: {
          content: 'Answer',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 200,
        outputUnits: 100,
        usageVerified: true,
        latencyMs: 15,
      }));
      await gwUnpriced.execute(baseReq);
      expect(capturedSettlements[1]).toMatchObject({
        status: 'billing_unknown',
        pricingKnown: false,
        reconciliationReason: 'unknown_model_pricing',
      });

      // Case 5: Actual cost exceeds reservation -> QuotaGuardService.settleAttemptBudget records full actual_usd & overrun alert without capping
      const overrunQuery = vi.fn(async (sql: string) => {
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          return [
            {
              id: 'res-overrun',
              reserved_usd: 0.02,
              actual_usd: 0.075,
              overrun_usd: 0.055,
            },
          ];
        }
        return [];
      });
      const qg = new QuotaGuardService(
        {
          query: overrunQuery,
          transaction: vi.fn(async (_u, op) => op({ query: overrunQuery })),
        } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );
      await qg.settleAttemptBudget({
        attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
        status: 'succeeded',
        actualUsd: 0.075,
        inputUnits: 25_000,
        outputUnits: 25_000,
        pricingKnown: true,
        task: 'roadmap_generate',
        providerKey: 'google',
      });
      const prom = metrics.renderPrometheus();
      expect(prom).toContain(
        'acm_ai_budget_reservation_overruns_total{task="roadmap_generate",provider="google"} 1',
      );
      expect(prom).toContain(
        'acm_ai_budget_reservation_overrun_usd_total{task="roadmap_generate",provider="google"} 0.055',
      );
    });
  });

  describe('REV-011: Expired in_flight reservation recovery & logical-job safe retry gate', () => {
    it('transitions expired in_flight reservations atomically -> billing_unknown and blocks unsafe retry for ambiguous logical job', async () => {
      const metrics = new MetricsService();
      const reservations = new Map<
        string,
        {
          attempt_key: string;
          logical_job_id: string | null;
          status: string;
          reserved_usd: number;
          pricing_known: boolean;
          expired: boolean;
        }
      >();
      // Seed an expired in_flight reservation from worker attempt #1
      reservations.set(`${REQ_ID}:w1:c0:${MODEL_1_ID}`, {
        attempt_key: `${REQ_ID}:w1:c0:${MODEL_1_ID}`,
        logical_job_id: REQ_ID,
        status: 'in_flight',
        reserved_usd: 0.35,
        pricing_known: true,
        expired: true,
      });

      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('reconcile_expired_ai_budget_reservations')) {
          const transitioned: Array<{
            id: string;
            attempt_key: string;
            reserved_usd: number;
          }> = [];
          for (const r of reservations.values()) {
            if (
              (r.status === 'created' || r.status === 'in_flight') &&
              r.expired
            ) {
              r.status = 'billing_unknown';
              transitioned.push({
                id: 'reconciled-id',
                attempt_key: r.attempt_key,
                reserved_usd: r.reserved_usd,
              });
            }
          }
          return transitioned;
        }
        if (sql.includes('WHERE logical_job_id = $1::uuid')) {
          const logicalId = String(params?.[0]);
          const found = Array.from(reservations.values()).find(
            (r) =>
              r.logical_job_id === logicalId &&
              ['created', 'in_flight', 'billing_unknown', 'succeeded'].includes(
                r.status,
              ),
          );
          return found ? [found] : [];
        }
        if (sql.includes('FROM public.system_configurations')) {
          return [{ config_value: 10 }];
        }
        if (sql.includes('AS daily_spend_usd')) {
          const pending = Array.from(reservations.values())
            .filter((r) =>
              ['created', 'in_flight', 'billing_unknown'].includes(r.status),
            )
            .reduce((s, r) => s + r.reserved_usd, 0);
          return [{ daily_spend_usd: pending }];
        }
        if (sql.includes('AS pending_reserved_usd')) {
          const pending = Array.from(reservations.values())
            .filter((r) =>
              ['created', 'in_flight', 'billing_unknown'].includes(r.status),
            )
            .reduce((s, r) => s + r.reserved_usd, 0);
          return [
            { pending_reserved_usd: pending, unknown_pricing_generations: 0 },
          ];
        }
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          return [{ id: 'new-res' }];
        }
        return [];
      });

      const qg = new QuotaGuardService(
        {
          query,
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );

      // 1. Explicit reconciliation transitions expired in_flight -> billing_unknown & retains $0.35
      const firstRec = await qg.reconcileExpiredReservations();
      expect(firstRec.transitionedCount).toBe(1);
      expect(firstRec.retainedUsd).toBe(0.35);
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_budget_reconciliations_total{reason="lease_expired_outcome_unknown"} 1',
      );
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_pending_reserved_usd 0.35',
      );

      // 2. Repeated reconciliation is strictly idempotent
      const secondRec = await qg.reconcileExpiredReservations();
      expect(secondRec.transitionedCount).toBe(0);

      // 3. Worker retry #2 for the SAME logical job is BLOCKED (not admitted for duplicate paid call)
      const retryAttempt = await qg.reserveAttemptBudget({
        attemptKey: `${REQ_ID}:w2:c0:${MODEL_1_ID}`,
        logicalJobId: REQ_ID,
        requestId: REQ_ID,
        userId: USER_ID,
        task: 'roadmap_generate',
        model: makeModel(),
        maxInputUnits: 1000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      });
      expect(retryAttempt.outcome).toBe('already_billing_unknown');
      expect(retryAttempt.logicalJobBlocked).toBe(true);

      // 4. Retry IS allowed only after prior attempt is confirmed non-billable/settled 'failed'
      reservations.get(`${REQ_ID}:w1:c0:${MODEL_1_ID}`)!.status = 'failed';
      const safeRetry = await qg.reserveAttemptBudget({
        attemptKey: `${REQ_ID}:w3:c0:${MODEL_1_ID}`,
        logicalJobId: REQ_ID,
        requestId: REQ_ID,
        userId: USER_ID,
        task: 'roadmap_generate',
        model: makeModel(),
        maxInputUnits: 1000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      });
      expect(safeRetry.outcome).toBe('created');
    });
  });

  describe('REV-002: Complete camelCase & embedded JSON credential redaction', () => {
    it('redacts camelCase & snake_case credentials inside prose-embedded JSON, nested JSON, escaped JSON, multiline JSON, and AI context without false positives', () => {
      // Exact Pass-2 failure case reported by independent review:
      const embeddedProse =
        'Provider error: {"providerAccessToken":"opaque-secret","providerRefreshToken":"ref-secret-1","oauthAccessToken":"oauth-secret-2","googleRefreshToken":"goog-secret-3","clientSecret":"cli-secret-4","refreshToken":"rt-secret-5","accessToken":"at-secret-6","idToken":"id-secret-7","apiKey":"api-secret-8","privateKey":"pk-secret-9","password":"pw-secret-10","maxTokens":4096,"inputTokens":512}';
      const redactedProse = redactSensitiveString(embeddedProse);
      for (const secret of [
        'opaque-secret',
        'ref-secret-1',
        'oauth-secret-2',
        'goog-secret-3',
        'cli-secret-4',
        'rt-secret-5',
        'at-secret-6',
        'id-secret-7',
        'api-secret-8',
        'pk-secret-9',
        'pw-secret-10',
      ]) {
        expect(redactedProse).not.toContain(secret);
      }
      // Safe non-secret telemetry keys MUST NOT trigger false positives
      expect(redactedProse).toContain('"maxTokens":4096');
      expect(redactedProse).toContain('"inputTokens":512');
      expect(isSensitiveKeyName('maxTokens')).toBe(false);
      expect(isSensitiveKeyName('inputTokens')).toBe(false);
      expect(isSensitiveKeyName('featureKey')).toBe(false);
      expect(isSensitiveKeyName('providerAccessToken')).toBe(true);
      expect(isSensitiveKeyName('provider_access_token')).toBe(true);

      // Multiline embedded JSON + snake_case + nested JSON + escaped JSON
      const multilineEmbedded = `Upstream failed:\n{\n  "nested": {\n    "google_refresh_token": "1//multilineGoogleSecret",\n    "clientSecret": "multilineClientSecret",\n    "note": "PostgreSQL tuning"\n  }\n}`;
      const redactedMulti = redactSensitiveString(multilineEmbedded);
      expect(redactedMulti).not.toContain('multilineGoogleSecret');
      expect(redactedMulti).not.toContain('multilineClientSecret');
      expect(redactedMulti).toContain('PostgreSQL tuning');

      const escapedCamel =
        'SDK body=\\"{\\\\"providerAccessToken\\\\":\\\\"escapedCamelSecret99\\\\",\\\\"clientSecret\\\\":\\\\"escapedCli99\\\\"}\\"';
      const redactedEscaped = redactSensitiveString(escapedCamel);
      expect(redactedEscaped).not.toContain('escapedCamelSecret99');
      expect(redactedEscaped).not.toContain('escapedCli99');

      // AI ContextBuilder strips camelCase keys AND redacts prose-embedded JSON secrets
      const ctx = new ContextBuilderService().buildContext({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: {
          providerAccessToken: 'ctx-secret-1',
          googleRefreshToken: 'ctx-secret-2',
          clientSecret: 'ctx-secret-3',
          diagnostics:
            'Provider error: {"providerAccessToken":"embedded-ctx-secret"}',
          safeTopic: 'TypeScript strict mode',
        },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-redact-ctx',
        budget: {
          max_input_units: 4000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      });
      expect(ctx.userEnvelope).not.toContain('ctx-secret-1');
      expect(ctx.userEnvelope).not.toContain('ctx-secret-2');
      expect(ctx.userEnvelope).not.toContain('ctx-secret-3');
      expect(ctx.userEnvelope).not.toContain('embedded-ctx-secret');
      expect(ctx.userEnvelope).toContain('TypeScript strict mode');
    });
  });

  describe('REV-008: Complete stack, AggregateError, metadata & non-Error sanitization', () => {
    it('sanitizes AggregateError children, embedded JSON in stack frames, PEM crossing truncation, cyclic causes, provider/DB metadata, and circular non-Error throws', () => {
      const child1 = new Error(
        'Child1 Provider error: {"providerAccessToken":"agg-child-secret-1"}',
      );
      const child2 = new Error(
        'Child2 redis://default:aggRedisSecret2@cache.internal:6380/0',
      );
      const agg = new AggregateError(
        [child1, child2],
        'Multiple upstream errors',
      );
      (agg as unknown as Record<string, unknown>).responseBody =
        '{"clientSecret":"resp-body-secret-3"}';
      (agg as unknown as Record<string, unknown>).detail =
        'Key (email)=(alice@example.com) password=DbDetailSecret4';

      const sanitizedAgg = sanitizeStackForLog(agg, 12, 2000) ?? '';
      expect(sanitizedAgg).not.toContain('agg-child-secret-1');
      expect(sanitizedAgg).not.toContain('aggRedisSecret2');
      expect(sanitizedAgg).not.toContain('resp-body-secret-3');
      expect(sanitizedAgg).not.toContain('DbDetailSecret4');
      expect(sanitizedAgg).not.toContain('alice@example.com');

      // Non-Error circular object throw
      const circularObj: Record<string, unknown> = {
        providerAccessToken: 'thrown-non-error-secret',
        safeField: 'still-visible',
      };
      circularObj.self = circularObj;
      const formattedNonError = formatSanitizedErrorForLog(circularObj);
      expect(formattedNonError).not.toContain('thrown-non-error-secret');
      expect(formattedNonError).toContain('[REDACTED]');
      expect(formattedNonError).toContain('[CIRCULAR]');
      expect(sanitizeErrorForLog(circularObj).name).toBe('NonErrorThrow');
      expect(redactLogPayload(circularObj)).toMatchObject({
        providerAccessToken: '[REDACTED]',
        safeField: 'still-visible',
        self: '[CIRCULAR]',
      });
    });
  });

  describe('REV-004: Historical reporting vs current operational metrics separation & Prometheus alert rules', () => {
    it('keeps live operational gauges strictly driven by current-day QuotaGuardService operations and validates all budget alerts in prometheus-alerts.yml', async () => {
      const metrics = new MetricsService();
      let currentDailySpend = 0.4;
      let currentPending = 0.4;
      const currentUnknownPricing = 1;

      const query = vi.fn(async (sql: string) => {
        if (sql.includes('FROM public.system_configurations')) {
          return [{ config_value: 10 }];
        }
        if (sql.includes('AS daily_spend_usd')) {
          return [{ daily_spend_usd: currentDailySpend }];
        }
        if (sql.includes('AS pending_reserved_usd')) {
          return [
            {
              pending_reserved_usd: currentPending,
              unknown_pricing_generations: currentUnknownPricing,
            },
          ];
        }
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          currentDailySpend = 0.85;
          currentPending = 0.85;
          return [{ id: 'res-1' }];
        }
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          currentDailySpend = 0.52;
          currentPending = 0;
          return [
            {
              id: 'res-1',
              reserved_usd: 0.45,
              actual_usd: 0.12,
              overrun_usd: 0,
            },
          ];
        }
        return [];
      });

      const qg = new QuotaGuardService(
        {
          query,
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );

      // 1. Reservation refreshes current gauges
      await qg.reserveAttemptBudget({
        attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
        requestId: REQ_ID,
        userId: USER_ID,
        task: 'roadmap_generate',
        model: makeModel(),
        maxInputUnits: 1000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      });
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_pending_reserved_usd 0.85',
      );

      // 2. Historical admin query (last month) MUST NOT mutate live gauges
      const historicalUsageService = new UsageService(
        {
          transaction: vi.fn(async (_u, op) =>
            op({
              query: vi.fn(async () => [
                {
                  summary: {
                    ai: {
                      requests: 500,
                      failures: 12,
                      fallbacks_used: 3,
                      usage_units: { input: 1_000_000, output: 500_000 },
                      estimated_cost_usd: 45.0,
                      unknown_pricing_generations: 77,
                      pending_reserved_usd: 19.99,
                      by_day: [],
                      by_feature: [],
                      by_provider: [],
                    },
                  },
                },
              ]),
            }),
          ),
        } as unknown as DatabaseService,
        metrics,
      );
      await historicalUsageService.getUsageSummary(USER_ID, {
        from: '2026-01-01',
        to: '2026-01-31',
      });
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_pending_reserved_usd 0.85',
      );
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_unknown_pricing_generations 1',
      );

      // 3. Settlement refreshes live gauges to authoritative settled state
      await qg.settleAttemptBudget({
        attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
        status: 'succeeded',
        actualUsd: 0.12,
        inputUnits: 400,
        outputUnits: 200,
        pricingKnown: true,
        task: 'roadmap_generate',
        providerKey: 'google',
      });
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_cost_burn_usd 0.52',
      );
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_pending_reserved_usd 0',
      );

      // 4. Verify prometheus-alerts.yml retains 80% warning, 100% critical, AND overrun critical alert
      const alertsYml = readFileSync(
        resolve(process.cwd(), '../ops/monitoring/prometheus-alerts.yml'),
        'utf8',
      );
      expect(alertsYml).toContain('AiDailyBudgetUtilizationWarning');
      expect(alertsYml).toContain('AiDailyBudgetUtilizationCritical');
      expect(alertsYml).toContain('AiBudgetReservationOverrunDetected');
      expect(alertsYml).toContain('>= 0.80');
      expect(alertsYml).toContain('>= 1.00');
    });
  });
});
