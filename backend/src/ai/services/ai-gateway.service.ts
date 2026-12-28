import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { fail } from '../../common/http.js';
import { sanitizeErrorForLog } from '../../common/redact.js';
import {
  isProductionEnvironment,
  readAiAllowAmbiguousFallback,
  readAiGatewayConfiguration,
} from '../../config.js';
import { MetricsService } from '../../observability/metrics.service.js';
import {
  AI_TASKS,
  type AiExecutionMode,
  type AIRequestDTO,
  type AIResponseDTO,
  type AiTask,
} from '../ai.types.js';
import { CircuitBreakerService } from './circuit-breaker.service.js';
import {
  ContextBuilderService,
  estimateConservativeBillingInputUnits,
} from './context-builder.service.js';
import { ModelRouterService } from './model-router.service.js';
import { OutputValidatorService } from './output-validator.service.js';
import { PromptManagerService } from './prompt-manager.service.js';
import {
  AI_PROVIDER_ADAPTER,
  ProviderInvocationError,
  isTransientCooldownClassification,
  type ProviderAdapter,
  type ProviderFailureClassification,
  type ProviderInvocationResult,
} from './provider.adapter.js';
import {
  QuotaGuardService,
  TASK_TO_FEATURE_KEY,
  calculateVerifiedAttemptCostUsd,
  evaluateModelPricing,
  isModelPricingKnown,
  type BudgetSettlementRequest,
} from './quota-guard.service.js';
import { SyntheticLiveBoundaryService } from './synthetic-live-boundary.service.js';
import { buildCanonicalProviderRequest } from './vercel-ai.adapter.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AI_TASK_SET: ReadonlySet<string> = new Set<string>(AI_TASKS);
const VALID_LANGUAGES: ReadonlySet<string> = new Set(['bn', 'en', 'mixed']);
const MAX_TIMEOUT_MS = 120_000;
const SYNC_MULTI_CANDIDATE_MAX_BUDGET_MS = 25_000;
const MULTI_CANDIDATE_PRIMARY_TIMEOUT_CAP_MS = 10_000;

/**
 * Computes coherent per-candidate timeout within the overall gateway request deadline (`R38-AI-004`).
 * Never starves Candidate #1 by dividing a 10s sync budget equally across N>=3 models (e.g. 3.3s):
 * allocates 70% of remaining budget on sync calls (`<=25s`, capped at 10s) and 60% on heavy async calls
 * (`>25s`), while giving the final remaining candidate the full remaining deadline.
 */
export function computeCandidateTimeoutMs(
  totalBudgetMs: number,
  remainingMs: number,
  remainingCandidates: number,
): number {
  if (remainingCandidates <= 1) {
    return Math.max(1, remainingMs);
  }
  if (totalBudgetMs <= SYNC_MULTI_CANDIDATE_MAX_BUDGET_MS) {
    const primaryShare = Math.floor(remainingMs * 0.7);
    return Math.max(
      1,
      Math.min(MULTI_CANDIDATE_PRIMARY_TIMEOUT_CAP_MS, primaryShare),
    );
  }
  // Asynchronous heavy tasks (>25s budget): allocate 60% of remaining budget to the
  // current candidate while preserving 40% for fallback candidates (never truncating to 10s).
  return Math.max(1, Math.floor(remainingMs * 0.6));
}

export interface AiGatewayExecuteOptions {
  /** Set false when caller commits `public.ai_generations` atomically inside its own commit gate. */
  persistTelemetry?: boolean;
  /** Worker attempt number (`public.ai_requests.attempt_count`) encoded into canonical provider-attempt identity (`R39-REV-011`). */
  workerAttemptCount?: number;
  signal?: AbortSignal;
}

/**
 * Internal AI Gateway (`ADR-008`, `C08` §4–5, `C05` §15.12).
 *
 * Sole egress boundary for all 9 `public.ai_task` workflows. Never exposes HTTP endpoints
 * and never logs raw prompts, `input_payload`, or completions.
 */
@Injectable()
export class AiGatewayService {
  private readonly logger = new Logger(AiGatewayService.name);
  private readonly configuredExecutionMode: AiExecutionMode;
  private readonly isProduction: boolean;
  private readonly allowAmbiguousFallback: boolean;

  constructor(
    @Inject(QuotaGuardService) private readonly quotaGuard: QuotaGuardService,
    @Inject(PromptManagerService)
    private readonly promptManager: PromptManagerService,
    @Inject(ContextBuilderService)
    private readonly contextBuilder: ContextBuilderService,
    @Inject(ModelRouterService)
    private readonly modelRouter: ModelRouterService,
    @Inject(CircuitBreakerService)
    private readonly circuitBreaker: CircuitBreakerService,
    @Inject(OutputValidatorService)
    private readonly outputValidator: OutputValidatorService,
    @Inject(AI_PROVIDER_ADAPTER)
    private readonly providerAdapter: ProviderAdapter,
    @Optional()
    @Inject(SyntheticLiveBoundaryService)
    private readonly syntheticLiveBoundary?: SyntheticLiveBoundaryService,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
    @Optional()
    @Inject(MetricsService)
    private readonly metrics?: MetricsService,
  ) {
    const configSource = configService ?? process.env;
    this.isProduction = isProductionEnvironment(configSource);
    this.configuredExecutionMode =
      readAiGatewayConfiguration(configSource).executionMode;
    this.allowAmbiguousFallback = readAiAllowAmbiguousFallback(configSource);
  }

  private getPricingEvaluationOptions() {
    if (typeof this.quotaGuard?.getPricingEvaluationOptions === 'function') {
      return this.quotaGuard.getPricingEvaluationOptions();
    }
    return { isProduction: this.isProduction };
  }

  private resolveExecutionMode(
    requestedMode?: AiExecutionMode,
  ): AiExecutionMode | undefined {
    if (this.configuredExecutionMode === 'synthetic_live') {
      if (requestedMode && requestedMode !== 'synthetic_live') {
        fail(
          503,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
        );
      }
      return 'synthetic_live';
    }
    if (requestedMode === 'synthetic_live') {
      fail(
        503,
        'AI_SERVICE_ERROR',
        'AI service encountered an error. Please try again later.',
      );
    }
    return requestedMode;
  }

  private validateRequest(request: AIRequestDTO): AiTask {
    if (
      !request ||
      typeof request.task !== 'string' ||
      !VALID_AI_TASK_SET.has(request.task)
    ) {
      fail(422, 'INVALID_ENUM_VALUE', 'Unsupported AI task');
    }
    if (
      typeof request.user_id !== 'string' ||
      !UUID_PATTERN.test(request.user_id.trim())
    ) {
      fail(422, 'VALIDATION_FAILED', 'Valid user_id UUID is required');
    }
    if (
      typeof request.language !== 'string' ||
      !VALID_LANGUAGES.has(request.language)
    ) {
      fail(422, 'UNSUPPORTED_LANGUAGE', 'Unsupported language');
    }
    if (
      typeof request.output_schema !== 'string' ||
      !request.output_schema.trim()
    ) {
      fail(422, 'VALIDATION_FAILED', 'output_schema is required');
    }
    if (
      typeof request.idempotency_key !== 'string' ||
      !request.idempotency_key.trim()
    ) {
      fail(422, 'VALIDATION_FAILED', 'idempotency_key is required');
    }
    const b = request.budget;
    if (
      !b ||
      !Number.isInteger(b.max_input_units) ||
      b.max_input_units <= 0 ||
      !Number.isInteger(b.max_output_units) ||
      b.max_output_units <= 0 ||
      !Number.isInteger(b.timeout_ms) ||
      b.timeout_ms <= 0 ||
      b.timeout_ms > MAX_TIMEOUT_MS
    ) {
      fail(422, 'VALIDATION_FAILED', 'Invalid AI request budget bounds');
    }
    return request.task as AiTask;
  }

  private isTemporarilyUnavailableByCooldownOrProbe(modelId: string): boolean {
    if (typeof this.circuitBreaker.getUnavailabilityReason === 'function') {
      const reason = this.circuitBreaker.getUnavailabilityReason(modelId);
      return (
        reason === 'cooldown_active' ||
        reason === 'cooldown_probe_in_flight' ||
        reason === 'half_open_probe_in_flight'
      );
    }
    return (
      typeof this.circuitBreaker.isInCooldown === 'function' &&
      this.circuitBreaker.isInCooldown(modelId)
    );
  }

  /**
   * Computes bounded `retryAfterSeconds` ONLY when every eligible model in the pool
   * is actively cooling down with a known positive remaining delay. Never invents
   * artificial retry durations when any model is actively probing or healthy.
   */
  private computePoolCooldownRetryAfterSeconds(
    modelIds: readonly string[],
  ): number | undefined {
    if (
      modelIds.length === 0 ||
      typeof this.circuitBreaker.getCooldownState !== 'function'
    ) {
      return undefined;
    }
    let minRemainingMs = Number.POSITIVE_INFINITY;
    for (const modelId of modelIds) {
      const state = this.circuitBreaker.getCooldownState(modelId);
      if (!state.active || state.remainingMs <= 0) {
        return undefined;
      }
      minRemainingMs = Math.min(minRemainingMs, state.remainingMs);
    }
    return Number.isFinite(minRemainingMs) && minRemainingMs > 0
      ? Math.max(1, Math.ceil(minRemainingMs / 1_000))
      : undefined;
  }

  /**
   * Executes one AI workflow through quota guard -> prompt SHA-256 verification ->
   * PII-redacted/injection-isolated context -> approved model routing -> circuit breaker fallback ->
   * strict output schema validation -> content-free telemetry.
   */
  async execute<T = unknown>(
    request: AIRequestDTO,
    options: AiGatewayExecuteOptions = {},
  ): Promise<AIResponseDTO<T>> {
    const task = this.validateRequest(request);
    const dbRequestId =
      typeof request.request_id === 'string' &&
      UUID_PATTERN.test(request.request_id.trim())
        ? request.request_id.trim()
        : null;
    const requestId = dbRequestId ?? randomUUID();
    const userId = request.user_id.trim();
    const outputSchema = request.output_schema.trim();
    const persistTelemetry = options.persistTelemetry ?? true;
    const effectiveMode = this.resolveExecutionMode(request.mode);

    if (effectiveMode === 'synthetic_live') {
      if (!this.syntheticLiveBoundary) {
        fail(
          503,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
        );
      }
      await this.syntheticLiveBoundary.assertSyntheticLiveEligible(
        userId,
        request,
      );
    }

    const resolvedFeatureKey = request.feature_key ?? TASK_TO_FEATURE_KEY[task];
    const requestStartedAtMs = Date.now();
    const executionModeMetric: 'sync' | 'async' = persistTelemetry
      ? 'sync'
      : 'async';
    let metricsRecorded = false;
    let fallbackUsedForMetrics = false;
    const { reservationId, telemetryRequestId } =
      await this.quotaGuard.reserveUserQuota(
        userId,
        task,
        request.language,
        dbRequestId,
        resolvedFeatureKey,
      );
    let reservationSettled = false;
    let activeProbe: { modelId: string; canaryToken: string } | null = null;

    try {
      const prompt = await this.promptManager.resolvePrompt(task, outputSchema);
      const builtContext = this.contextBuilder.buildContext(request);
      const route = await this.modelRouter.selectCandidates(
        task,
        effectiveMode,
      );

      if (route.totalApprovedCount === 0) {
        fail(
          503,
          'AI_BUDGET_EXHAUSTED',
          'AI capacity is temporarily unavailable. Existing data remains accessible.',
          undefined,
          true,
        );
      }

      if (route.candidates.length === 0) {
        const cooldownOrProbeSkippedCount =
          (typeof route.cooldownSkippedCount === 'number'
            ? route.cooldownSkippedCount
            : 0) +
          (typeof route.probeInFlightSkippedCount === 'number'
            ? route.probeInFlightSkippedCount
            : 0);
        const allSkippedByCooldownOrProbe =
          cooldownOrProbeSkippedCount > 0 &&
          cooldownOrProbeSkippedCount === route.quarantinedCount;
        if (allSkippedByCooldownOrProbe) {
          fail(
            503,
            'AI_BUDGET_EXHAUSTED',
            'AI capacity is temporarily unavailable. Existing data remains accessible.',
            undefined,
            true,
            route.retryAfterSeconds,
          );
        }
        fail(
          502,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
          undefined,
          true,
        );
      }

      let lastFailureKind:
        | 'timeout'
        | 'rate_limit'
        | 'provider_error'
        | 'policy_rejected'
        | 'budget_exceeded' = 'provider_error';
      let lastInvocation: ProviderInvocationResult | null = null;
      let validatedOutput: T | undefined;
      let lastValidationError: unknown = null;
      let lastValidationInvocation: ProviderInvocationResult | null = null;
      let lastValidationModel = route.candidates[0];
      let lastValidationFallbackUsed = false;
      let lastValidationCandidateIndex = 0;
      let chosenModel = route.candidates[0];
      let chosenCandidateIndex = 0;
      let chosenAttemptKey = '';
      let chosenBudgetSettlement: BudgetSettlementRequest | null = null;
      let lastValidationAttemptKey = '';
      let lastValidationBudgetSettlement: BudgetSettlementRequest | null = null;
      let chosenCanaryToken: string | null = null;
      let chosenGeneration: number | undefined;
      const attemptScopeId = telemetryRequestId ?? requestId;
      const workerAttemptPrefix =
        typeof options.workerAttemptCount === 'number' &&
        Number.isInteger(options.workerAttemptCount) &&
        options.workerAttemptCount > 0
          ? `${attemptScopeId}:w${options.workerAttemptCount}`
          : attemptScopeId;
      const buildCanonicalAttemptKey = (
        candidateIdx: number,
        modelId: string,
      ): string => `${workerAttemptPrefix}:c${candidateIdx}:${modelId}`;
      const canonicalProviderRequest = buildCanonicalProviderRequest({
        task,
        language: request.language,
        systemPrompt: prompt.systemPrompt,
        userEnvelope: builtContext.userEnvelope,
        outputSchemaId: prompt.outputSchemaId,
        maxOutputUnits: request.budget.max_output_units,
      });
      const billingInputUnitsUpperBound = estimateConservativeBillingInputUnits(
        {
          systemInstruction: canonicalProviderRequest.systemInstruction,
          userEnvelope: canonicalProviderRequest.userEnvelope,
          outputSchemaId: canonicalProviderRequest.outputSchemaId,
        },
      );
      const logicalJobId =
        telemetryRequestId ?? (UUID_PATTERN.test(requestId) ? requestId : null);
      const recordBillableFailedAttempt = async (
        candidateModel: (typeof route.candidates)[number],
        candidateIdx: number,
        inputUnits: number,
        outputUnits: number,
        latencyMs: number,
        stage: 'validation_failed' | 'provider_error',
        isFallback: boolean,
        abortOnPersistenceFailure = true,
        settlement?: BudgetSettlementRequest | null,
      ): Promise<void> => {
        const hasUsage = inputUnits > 0 || outputUnits > 0;
        if (
          typeof this.quotaGuard.recordGenerationTelemetry !== 'function' ||
          !hasUsage
        ) {
          if (
            settlement &&
            typeof this.quotaGuard.settleAttemptBudget === 'function'
          ) {
            await this.quotaGuard.settleAttemptBudget(settlement);
          }
          return;
        }
        const canonicalKey = buildCanonicalAttemptKey(
          candidateIdx,
          candidateModel.id,
        );
        const telemetryPayload = {
          requestId: telemetryRequestId,
          task,
          featureKey: resolvedFeatureKey,
          providerKey: candidateModel.provider_key,
          modelId: candidateModel.id,
          promptVersionId: prompt.promptVersionId,
          outputSchemaId: prompt.outputSchemaId,
          validationStatus: 'failed' as const,
          fallbackUsed: isFallback,
          language: request.language,
          inputUnits,
          outputUnits,
          latencyMs,
          output: null,
          attemptKey: canonicalKey,
          pricingKnown: isModelPricingKnown(
            candidateModel,
            this.getPricingEvaluationOptions(),
          ),
        };
        try {
          if (
            typeof this.quotaGuard.recordFailedBillableAttempt === 'function'
          ) {
            await this.quotaGuard.recordFailedBillableAttempt(
              telemetryPayload,
              settlement ?? null,
            );
          } else {
            await this.quotaGuard.recordGenerationTelemetry(telemetryPayload);
            if (
              settlement &&
              typeof this.quotaGuard.settleAttemptBudget === 'function'
            ) {
              await this.quotaGuard.settleAttemptBudget(settlement);
            }
          }
        } catch (telemetryErr) {
          const safeErr = sanitizeErrorForLog(telemetryErr);
          this.metrics?.recordAiBillingPersistenceFailure(stage);
          this.logger.warn(
            `Failed to persist billable attempt accounting (task=${task}, model=${candidateModel.model_identifier}, stage=${stage}): ${safeErr.name}: ${safeErr.message}`,
          );
          if (abortOnPersistenceFailure) {
            fail(
              503,
              'AI_SERVICE_ERROR',
              'AI service encountered an error. Please try again later.',
              undefined,
              true,
            );
          }
        }
      };
      const skippedHigherRankCount =
        route.skippedHigherRankCount ?? route.quarantinedCount;
      let fallbackUsed = skippedHigherRankCount > 0;
      let providerAttempts = 0;
      let admissionDeniedCount = 0;
      let admissionDeniedByCooldownOrProbeCount = 0;
      const eligibleModelIds =
        route.eligibleModelIds ?? route.candidates.map((c) => c.id);
      const failedAttempts: Array<{
        failedModel: string;
        classification: ProviderFailureClassification;
        cooldownActivated: boolean;
        cooldownMs: number;
      }> = [];

      const gatewayDeadlineMs = Date.now() + request.budget.timeout_ms;
      const skippedProviders = new Set<string>();
      let paidAmbiguousOutcomeEncountered = false;
      const isCandidateVerifiedFree = (
        model: (typeof route.candidates)[number],
      ): boolean => {
        const evalRes = evaluateModelPricing(
          model,
          this.getPricingEvaluationOptions(),
        );
        return evalRes.known && evalRes.status === 'verified_free';
      };

      for (let i = 0; i < route.candidates.length; i += 1) {
        if (options.signal?.aborted) {
          lastFailureKind = 'timeout';
          break;
        }
        const remainingMs = gatewayDeadlineMs - Date.now();
        if (remainingMs <= 0) {
          lastFailureKind = 'timeout';
          break;
        }
        const candidate = route.candidates[i];
        if (skippedProviders.has(candidate.provider_key)) {
          fallbackUsed = true;
          continue;
        }
        const candidateVerifiedFree = isCandidateVerifiedFree(candidate);
        if (paidAmbiguousOutcomeEncountered && !candidateVerifiedFree) {
          // Paid candidate retained billing_unknown: never authorize another paid attempt.
          fallbackUsed = true;
          continue;
        }
        const admission = this.circuitBreaker.acquireAttempt(candidate.id);
        if (!admission.allowed) {
          fallbackUsed = true;
          admissionDeniedCount += 1;
          if (this.isTemporarilyUnavailableByCooldownOrProbe(candidate.id)) {
            admissionDeniedByCooldownOrProbeCount += 1;
          }
          continue;
        }
        activeProbe = admission.canaryToken
          ? { modelId: candidate.id, canaryToken: admission.canaryToken }
          : null;
        chosenModel = candidate;
        chosenCandidateIndex = i;
        chosenCanaryToken = admission.canaryToken;
        chosenGeneration = admission.generation;
        if (i > 0) {
          fallbackUsed = true;
          if (reservationId) {
            try {
              await this.quotaGuard.touchQuotaReservation(reservationId);
            } catch (touchError) {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              throw touchError;
            }
          }
        }

        const postTouchRemainingMs = gatewayDeadlineMs - Date.now();
        if (options.signal?.aborted || postTouchRemainingMs <= 0) {
          this.circuitBreaker.releaseCanary(
            candidate.id,
            admission.canaryToken,
          );
          activeProbe = null;
          lastFailureKind = 'timeout';
          break;
        }

        const remainingCandidates = route.candidates.length - i;
        const candidateTimeoutMs = computeCandidateTimeoutMs(
          request.budget.timeout_ms,
          postTouchRemainingMs,
          remainingCandidates,
        );
        const canonicalAttemptKey = buildCanonicalAttemptKey(i, candidate.id);
        let budgetReserved = false;
        if (typeof this.quotaGuard.reserveAttemptBudget === 'function') {
          try {
            const reservationResult =
              await this.quotaGuard.reserveAttemptBudget({
                attemptKey: canonicalAttemptKey,
                logicalJobId,
                requestId: telemetryRequestId,
                userId,
                task,
                model: candidate,
                maxInputUnits: billingInputUnitsUpperBound,
                maxOutputUnits: canonicalProviderRequest.maxOutputTokens,
                timeoutMs: candidateTimeoutMs,
                allowFreeFallbackAfterBillingUnknown:
                  this.allowAmbiguousFallback &&
                  paidAmbiguousOutcomeEncountered &&
                  candidateVerifiedFree,
              });
            if (
              reservationResult?.outcome &&
              reservationResult.outcome !== 'created'
            ) {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              this.metrics?.recordAiProviderAttempt({
                task,
                provider: candidate.provider_key,
                outcome: 'duplicate_blocked',
              });
              fail(
                409,
                'CONFLICT',
                'Duplicate provider attempt blocked to preserve billing idempotency.',
                undefined,
                false,
              );
            }
            budgetReserved = true;
          } catch (budgetError) {
            this.circuitBreaker.releaseCanary(
              candidate.id,
              admission.canaryToken,
            );
            activeProbe = null;
            if (
              !(budgetError instanceof HttpException) ||
              budgetError.getStatus() !== 409
            ) {
              this.metrics?.recordAiProviderAttempt({
                task,
                provider: candidate.provider_key,
                outcome: 'budget_exhausted',
              });
            }
            throw budgetError;
          }
        }
        providerAttempts += 1;

        try {
          const invocation = await this.providerAdapter.invoke({
            requestId,
            model: candidate,
            task,
            language: request.language,
            systemPrompt: prompt.systemPrompt,
            canonicalSystemInstruction:
              canonicalProviderRequest.systemInstruction,
            userEnvelope: canonicalProviderRequest.userEnvelope,
            outputSchemaId: canonicalProviderRequest.outputSchemaId,
            maxOutputUnits: canonicalProviderRequest.maxOutputTokens,
            timeoutMs: candidateTimeoutMs,
            mode: effectiveMode,
            signal: options.signal,
          });
          const pricingEvalOpts = this.getPricingEvaluationOptions();
          const candidatePricingEval = evaluateModelPricing(
            candidate,
            pricingEvalOpts,
          );
          const candidatePricingKnown = candidatePricingEval.known;
          const candidateIsVerifiedFree =
            candidatePricingKnown &&
            candidatePricingEval.status === 'verified_free';
          const isPaidCandidate = candidate.provider_key !== 'synthetic';
          const hasNonEmptyOutput =
            invocation.output !== null &&
            invocation.output !== undefined &&
            (typeof invocation.output !== 'string' ||
              invocation.output.trim().length > 0);
          const validTokenShapes =
            typeof invocation.inputUnits === 'number' &&
            Number.isSafeInteger(invocation.inputUnits) &&
            invocation.inputUnits >= 0 &&
            typeof invocation.outputUnits === 'number' &&
            Number.isSafeInteger(invocation.outputUnits) &&
            invocation.outputUnits >= 0;
          const usageExplicitlyVerified =
            invocation.usageVerified === true &&
            invocation.usageSource !== 'estimated' &&
            invocation.usageSource !== 'missing';
          const zeroInputRejected =
            isPaidCandidate && validTokenShapes && invocation.inputUnits === 0;
          const zeroOutputWithContentRejected =
            isPaidCandidate &&
            validTokenShapes &&
            hasNonEmptyOutput &&
            invocation.outputUnits === 0;
          const usageVerified =
            usageExplicitlyVerified &&
            validTokenShapes &&
            !zeroInputRejected &&
            !zeroOutputWithContentRejected;
          const costCalc = usageVerified
            ? calculateVerifiedAttemptCostUsd(
                candidate,
                {
                  inputUnits: invocation.inputUnits,
                  outputUnits: invocation.outputUnits,
                  reasoningUnits: invocation.reasoningUnits,
                  cachedInputUnits: invocation.cachedInputUnits,
                },
                pricingEvalOpts,
              )
            : { known: candidatePricingKnown, costUsd: 0 };
          const candidateActualUsd =
            usageVerified && costCalc.known ? costCalc.costUsd : 0;
          const unverifiedUsageReason = !usageVerified
            ? (invocation.usageVerificationReason ??
              (invocation.usageSource === 'estimated'
                ? 'estimated_usage_not_verified'
                : zeroInputRejected
                  ? 'zero_input_usage'
                  : zeroOutputWithContentRejected
                    ? 'zero_output_with_content'
                    : invocation.usageVerified !== true
                      ? 'usage_verification_missing'
                      : 'usage_metadata_missing'))
            : !candidatePricingKnown
              ? 'unknown_model_pricing'
              : null;
          try {
            validatedOutput = this.outputValidator.validate<T>(
              task,
              prompt.outputSchemaId,
              invocation.output,
              request.language,
            );
            lastInvocation = invocation;
            chosenAttemptKey = canonicalAttemptKey;
            chosenBudgetSettlement = budgetReserved
              ? usageVerified && candidatePricingKnown
                ? {
                    attemptKey: canonicalAttemptKey,
                    status: 'succeeded',
                    actualUsd: candidateActualUsd,
                    inputUnits: invocation.inputUnits,
                    outputUnits: invocation.outputUnits,
                    pricingKnown: true,
                    task,
                    providerKey: candidate.provider_key,
                  }
                : {
                    attemptKey: canonicalAttemptKey,
                    status: 'billing_unknown',
                    actualUsd: 0,
                    inputUnits: usageVerified ? invocation.inputUnits : 0,
                    outputUnits: usageVerified ? invocation.outputUnits : 0,
                    pricingKnown: candidatePricingKnown,
                    reconciliationReason: unverifiedUsageReason,
                    task,
                    providerKey: candidate.provider_key,
                  }
              : null;
            this.metrics?.recordAiProviderAttempt({
              task,
              provider: candidate.provider_key,
              outcome: 'succeeded',
            });
            break;
          } catch (validationError) {
            // R37-005: Never mark an invalid candidate as successful; release canary and fail over
            this.circuitBreaker.releaseCanary(
              candidate.id,
              admission.canaryToken,
            );
            activeProbe = null;
            lastValidationError = validationError;
            lastValidationInvocation = invocation;
            lastValidationModel = candidate;
            lastValidationFallbackUsed = i > 0 || skippedHigherRankCount > 0;
            lastValidationCandidateIndex = i;
            lastValidationAttemptKey = canonicalAttemptKey;
            const releaseAmbiguousValidation =
              this.allowAmbiguousFallback &&
              !usageVerified &&
              candidateIsVerifiedFree;
            const validationSettlement: BudgetSettlementRequest | null =
              budgetReserved
                ? usageVerified && candidatePricingKnown
                  ? {
                      attemptKey: canonicalAttemptKey,
                      status: 'failed',
                      actualUsd: candidateActualUsd,
                      inputUnits: invocation.inputUnits,
                      outputUnits: invocation.outputUnits,
                      pricingKnown: true,
                      task,
                      providerKey: candidate.provider_key,
                    }
                  : releaseAmbiguousValidation
                    ? {
                        attemptKey: canonicalAttemptKey,
                        status: 'failed',
                        actualUsd: 0,
                        inputUnits: 0,
                        outputUnits: 0,
                        pricingKnown: true,
                        reconciliationReason: unverifiedUsageReason,
                        task,
                        providerKey: candidate.provider_key,
                      }
                    : {
                        attemptKey: canonicalAttemptKey,
                        status: 'billing_unknown',
                        actualUsd: 0,
                        inputUnits: usageVerified ? invocation.inputUnits : 0,
                        outputUnits: usageVerified ? invocation.outputUnits : 0,
                        pricingKnown: candidatePricingKnown,
                        reconciliationReason: unverifiedUsageReason,
                        task,
                        providerKey: candidate.provider_key,
                      }
                : null;
            lastValidationBudgetSettlement = validationSettlement;
            this.metrics?.recordAiProviderAttempt({
              task,
              provider: candidate.provider_key,
              outcome: 'validation_failed',
            });
            if (validationSettlement?.status === 'billing_unknown') {
              // P4-001C: Paid candidate with ambiguous/unverified billing MUST retain billing_unknown
              // and MUST NOT trigger automatic paid fallback. Only when AI_ALLOW_AMBIGUOUS_FALLBACK=true
              // and a verified_free candidate remains may execution continue to that free fallback
              // without releasing or clearing the paid candidate's billing_unknown reservation.
              const hasVerifiedFreeFallback =
                this.allowAmbiguousFallback &&
                route.candidates
                  .slice(i + 1)
                  .some(
                    (nextCandidate) =>
                      !skippedProviders.has(nextCandidate.provider_key) &&
                      isCandidateVerifiedFree(nextCandidate),
                  );
              if (!hasVerifiedFreeFallback) {
                this.logger.warn(
                  `Stopping candidate failover after ambiguous billing on validation failure (task=${task}, model=${candidate.model_identifier}, reason=${unverifiedUsageReason ?? 'billing_unknown'})`,
                );
                break;
              }
              if (typeof this.quotaGuard.settleAttemptBudget === 'function') {
                await this.quotaGuard.settleAttemptBudget(validationSettlement);
                lastValidationBudgetSettlement = null;
              }
              paidAmbiguousOutcomeEncountered = true;
              fallbackUsed = true;
              fallbackUsedForMetrics = true;
              this.logger.warn(
                `Retaining billing_unknown after validation failure and restricting fallback to verified_free candidates (task=${task}, model=${candidate.model_identifier}, reason=${unverifiedUsageReason ?? 'billing_unknown'})`,
              );
              continue;
            }
            if (i + 1 < route.candidates.length) {
              // R38-AI-003 & R39-REV-001: Atomically persist billable spend & settle reservation
              // before moving to the next model; fail closed if accounting persistence fails.
              await recordBillableFailedAttempt(
                candidate,
                i,
                invocation.inputUnits,
                invocation.outputUnits,
                invocation.latencyMs,
                'validation_failed',
                lastValidationFallbackUsed,
                true,
                validationSettlement,
              );
              fallbackUsed = true;
              fallbackUsedForMetrics = true;
            }
            this.logger.warn(
              `AI output validation failed on candidate (task=${task}, model=${candidate.model_identifier}, rank=${candidate.fallback_rank}); attempting fallback if eligible`,
            );
            continue;
          }
        } catch (error) {
          if (error instanceof HttpException) {
            throw error;
          }
          const attemptOutcome:
            | 'timeout'
            | 'policy_rejected'
            | 'budget_exhausted'
            | 'provider_error' =
            options.signal?.aborted ||
            (error instanceof ProviderInvocationError &&
              error.kind === 'timeout')
              ? 'timeout'
              : error instanceof ProviderInvocationError &&
                  error.kind === 'policy_rejected'
                ? 'policy_rejected'
                : error instanceof ProviderInvocationError &&
                    error.kind === 'budget_exceeded'
                  ? 'budget_exhausted'
                  : 'provider_error';
          this.metrics?.recordAiProviderAttempt({
            task,
            provider: candidate.provider_key,
            outcome: attemptOutcome,
          });
          // P4-001A / P5-001 / P6-F3: Treat provider error usage as confirmed billable ONLY when
          // usageVerified === true explicitly, both counts are safe non-negative integers, and a real
          // paid request reported strictly positive inputUnits. Missing/undefined verification MUST fail closed.
          const isPaidCandidate = candidate.provider_key !== 'synthetic';
          const hasExplicitlyUnverifiedErrorUsage =
            error instanceof ProviderInvocationError &&
            (error.usageVerified === false ||
              (Boolean(error.usageUnits) && error.usageVerified !== true));
          const hasVerifiedErrorUsage =
            error instanceof ProviderInvocationError &&
            error.usageVerified === true &&
            Boolean(error.usageUnits) &&
            Number.isSafeInteger(error.usageUnits!.inputUnits) &&
            error.usageUnits!.inputUnits >= 0 &&
            Number.isSafeInteger(error.usageUnits!.outputUnits) &&
            error.usageUnits!.outputUnits >= 0 &&
            (isPaidCandidate
              ? error.usageUnits!.inputUnits > 0
              : error.usageUnits!.inputUnits > 0 ||
                error.usageUnits!.outputUnits > 0);
          const errorPricingEvalOpts = this.getPricingEvaluationOptions();
          const candidatePricingEval = evaluateModelPricing(
            candidate,
            errorPricingEvalOpts,
          );
          const candidatePricingKnown = candidatePricingEval.known;
          const candidateIsVerifiedFree =
            candidatePricingKnown &&
            candidatePricingEval.status === 'verified_free';
          const failedCostCalc =
            hasVerifiedErrorUsage && error.usageUnits
              ? calculateVerifiedAttemptCostUsd(
                  candidate,
                  {
                    inputUnits: error.usageUnits.inputUnits,
                    outputUnits: error.usageUnits.outputUnits,
                  },
                  errorPricingEvalOpts,
                )
              : { known: candidatePricingKnown, costUsd: 0 };
          const failedActualUsd =
            hasVerifiedErrorUsage && failedCostCalc.known
              ? failedCostCalc.costUsd
              : 0;
          const errorClassification =
            error instanceof ProviderInvocationError
              ? error.classification
              : 'provider_5xx';
          // P5-005: Classify non-billability strictly via explicit `billingOutcome` (`pre_dispatch_non_billable`
          // or `confirmed_non_billable`). Generic HTTP 503 (`provider_unavailable`), timeouts, post-dispatch
          // network drops, and unverified 5xx MUST be treated as `ambiguous_outcome`.
          const isConfirmedNonBillableFailure =
            !hasExplicitlyUnverifiedErrorUsage &&
            !hasVerifiedErrorUsage &&
            error instanceof ProviderInvocationError &&
            (error.billingOutcome === 'pre_dispatch_non_billable' ||
              error.billingOutcome === 'confirmed_non_billable');
          const uncertainBilling =
            hasExplicitlyUnverifiedErrorUsage ||
            (!hasVerifiedErrorUsage && !isConfirmedNonBillableFailure);
          const uncertainReason = hasExplicitlyUnverifiedErrorUsage
            ? (error.usageVerificationReason ??
              (error.usageVerified !== false
                ? 'usage_verification_missing'
                : 'partial_usage'))
            : errorClassification === 'provider_unavailable'
              ? 'provider_503_outcome_unknown'
              : attemptOutcome === 'timeout'
                ? 'provider_timeout_outcome_unknown'
                : 'provider_error_outcome_unknown';
          const releaseAmbiguousForFallback =
            this.allowAmbiguousFallback &&
            uncertainBilling &&
            candidateIsVerifiedFree &&
            !hasVerifiedErrorUsage;
          const failureSettlement: BudgetSettlementRequest | null =
            budgetReserved
              ? {
                  attemptKey: canonicalAttemptKey,
                  status:
                    !candidatePricingKnown ||
                    (uncertainBilling && !releaseAmbiguousForFallback)
                      ? 'billing_unknown'
                      : 'failed',
                  actualUsd:
                    uncertainBilling || !candidatePricingKnown
                      ? 0
                      : failedActualUsd,
                  inputUnits: hasVerifiedErrorUsage
                    ? error.usageUnits!.inputUnits
                    : 0,
                  outputUnits: hasVerifiedErrorUsage
                    ? error.usageUnits!.outputUnits
                    : 0,
                  pricingKnown: candidatePricingKnown,
                  reconciliationReason: uncertainBilling
                    ? uncertainReason
                    : !candidatePricingKnown
                      ? 'unknown_model_pricing'
                      : null,
                  task,
                  providerKey: candidate.provider_key,
                }
              : null;
          if (hasVerifiedErrorUsage && error.usageUnits) {
            await recordBillableFailedAttempt(
              candidate,
              i,
              error.usageUnits.inputUnits,
              error.usageUnits.outputUnits,
              error.latencyMs ?? 1,
              'provider_error',
              i > 0 || skippedHigherRankCount > 0,
              true,
              failureSettlement,
            );
          } else if (
            failureSettlement &&
            typeof this.quotaGuard.settleAttemptBudget === 'function'
          ) {
            await this.quotaGuard.settleAttemptBudget(failureSettlement);
          }
          const paidAmbiguousRetained =
            uncertainBilling &&
            budgetReserved &&
            candidate.provider_key !== 'synthetic' &&
            !releaseAmbiguousForFallback;
          if (paidAmbiguousRetained) {
            paidAmbiguousOutcomeEncountered = true;
          }
          const hasVerifiedFreeFallback =
            this.allowAmbiguousFallback &&
            paidAmbiguousRetained &&
            route.candidates
              .slice(i + 1)
              .some(
                (nextCandidate) =>
                  !skippedProviders.has(nextCandidate.provider_key) &&
                  isCandidateVerifiedFree(nextCandidate),
              );
          const blockAmbiguousPaidFallback =
            paidAmbiguousRetained && !hasVerifiedFreeFallback;
          if (options.signal?.aborted) {
            this.circuitBreaker.releaseCanary(
              candidate.id,
              admission.canaryToken,
            );
            activeProbe = null;
            lastFailureKind = 'timeout';
            break;
          }
          if (error instanceof ProviderInvocationError) {
            lastFailureKind = error.kind;
            const classification = error.classification;

            if (isTransientCooldownClassification(classification)) {
              const cooldown = this.circuitBreaker.recordTransientCooldown(
                candidate.id,
                classification,
                {
                  retryAfterMs: error.retryAfterMs,
                  canaryToken: admission.canaryToken,
                  generation: admission.generation,
                },
              );
              activeProbe = null;
              failedAttempts.push({
                failedModel: candidate.model_identifier,
                classification,
                cooldownActivated: cooldown.activated,
                cooldownMs: cooldown.cooldownMs,
              });
              this.logger.warn(
                `AI candidate transient failure task=${task} failedModel=${candidate.model_identifier} classification=${classification} status=${error.statusCode ?? 'unknown'} cooldownActivated=${cooldown.activated} cooldownMs=${cooldown.cooldownMs} consecutiveFailures=${cooldown.consecutiveFailures}`,
              );
              if (blockAmbiguousPaidFallback) {
                this.logger.warn(
                  `Blocking automatic paid fallback after ambiguous provider outcome (task=${task}, model=${candidate.model_identifier}, reason=${uncertainReason})`,
                );
                break;
              }
              continue;
            }

            if (classification === 'auth_error') {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              skippedProviders.add(candidate.provider_key);
              failedAttempts.push({
                failedModel: candidate.model_identifier,
                classification,
                cooldownActivated: false,
                cooldownMs: 0,
              });
              const hasAlternativeProvider = route.candidates
                .slice(i + 1)
                .some(
                  (nextCandidate) =>
                    !skippedProviders.has(nextCandidate.provider_key),
                );
              this.logger.warn(
                `AI candidate auth failure task=${task} provider=${candidate.provider_key} failedModel=${candidate.model_identifier} status=${error.statusCode ?? 'unknown'} crossProviderFallbackAvailable=${hasAlternativeProvider}`,
              );
              if (hasAlternativeProvider) {
                fallbackUsed = true;
                continue;
              }
              break;
            }

            if (classification === 'invalid_request') {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              failedAttempts.push({
                failedModel: candidate.model_identifier,
                classification,
                cooldownActivated: false,
                cooldownMs: 0,
              });
              this.logger.warn(
                `AI candidate non-transient failure task=${task} failedModel=${candidate.model_identifier} classification=${classification} status=${error.statusCode ?? 'unknown'} cooldownActivated=false`,
              );
              break;
            }

            if (error.kind === 'policy_rejected') {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              failedAttempts.push({
                failedModel: candidate.model_identifier,
                classification,
                cooldownActivated: false,
                cooldownMs: 0,
              });
              if (error.providerScoped) {
                skippedProviders.add(candidate.provider_key);
                const hasAlternativeProvider = route.candidates
                  .slice(i + 1)
                  .some(
                    (nextCandidate) =>
                      !skippedProviders.has(nextCandidate.provider_key),
                  );
                this.logger.warn(
                  `AI provider-scoped policy rejection task=${task} provider=${candidate.provider_key} failedModel=${candidate.model_identifier} crossProviderFallbackAvailable=${hasAlternativeProvider}`,
                );
                if (hasAlternativeProvider) {
                  fallbackUsed = true;
                  continue;
                }
              }
              break;
            }

            if (error.kind === 'budget_exceeded') {
              this.circuitBreaker.releaseCanary(
                candidate.id,
                admission.canaryToken,
              );
              activeProbe = null;
              failedAttempts.push({
                failedModel: candidate.model_identifier,
                classification,
                cooldownActivated: false,
                cooldownMs: 0,
              });
              break;
            }

            // Generic 5xx server failure follows C08 §14.2 5-failure/60s circuit breaker.
            this.circuitBreaker.recordFailure(
              candidate.id,
              admission.canaryToken,
              admission.generation,
            );
            activeProbe = null;
            failedAttempts.push({
              failedModel: candidate.model_identifier,
              classification,
              cooldownActivated: false,
              cooldownMs: 0,
            });
            if (blockAmbiguousPaidFallback) {
              this.logger.warn(
                `Blocking automatic paid fallback after ambiguous provider error (task=${task}, model=${candidate.model_identifier}, reason=${uncertainReason})`,
              );
              break;
            }
            continue;
          }
          lastFailureKind = 'provider_error';
          this.circuitBreaker.recordFailure(
            candidate.id,
            admission.canaryToken,
            admission.generation,
          );
          activeProbe = null;
          failedAttempts.push({
            failedModel: candidate.model_identifier,
            classification: 'provider_5xx',
            cooldownActivated: false,
            cooldownMs: 0,
          });
          if (blockAmbiguousPaidFallback) {
            this.logger.warn(
              `Blocking automatic paid fallback after ambiguous unexpected error (task=${task}, model=${candidate.model_identifier}, reason=${uncertainReason})`,
            );
            break;
          }
        }
      }

      if (!lastInvocation || validatedOutput === undefined) {
        if (lastValidationError !== null && lastValidationInvocation !== null) {
          const validationCode =
            lastValidationError instanceof HttpException &&
            typeof (lastValidationError.getResponse() as { code?: unknown })
              ?.code === 'string'
              ? String(
                  (lastValidationError.getResponse() as { code: string }).code,
                )
              : 'AI_VALIDATION_FAILED';
          const finalValidationAttemptKey =
            lastValidationAttemptKey ||
            buildCanonicalAttemptKey(
              lastValidationCandidateIndex,
              lastValidationModel.id,
            );
          await this.quotaGuard.finalizeGenerationFailure(
            persistTelemetry
              ? {
                  requestId: telemetryRequestId,
                  task,
                  featureKey: resolvedFeatureKey,
                  providerKey: lastValidationModel.provider_key,
                  modelId: lastValidationModel.id,
                  promptVersionId: prompt.promptVersionId,
                  outputSchemaId: prompt.outputSchemaId,
                  validationStatus: 'failed',
                  fallbackUsed: lastValidationFallbackUsed,
                  language: request.language,
                  inputUnits: lastValidationInvocation.inputUnits,
                  outputUnits: lastValidationInvocation.outputUnits,
                  latencyMs: lastValidationInvocation.latencyMs,
                  output: null,
                  attemptKey: finalValidationAttemptKey,
                  pricingKnown: isModelPricingKnown(
                    lastValidationModel,
                    this.getPricingEvaluationOptions(),
                  ),
                }
              : null,
            reservationId,
            validationCode,
            persistTelemetry ? lastValidationBudgetSettlement : null,
          );
          if (!persistTelemetry) {
            // Async worker callers rollback/discard artifacts on validation failure; still atomically record
            // the billable failed-validation attempt & settle reservation (`R38-AI-003`, `R39-REV-001`).
            await recordBillableFailedAttempt(
              lastValidationModel,
              lastValidationCandidateIndex,
              lastValidationInvocation.inputUnits,
              lastValidationInvocation.outputUnits,
              lastValidationInvocation.latencyMs,
              'validation_failed',
              lastValidationFallbackUsed,
              false,
              lastValidationBudgetSettlement,
            );
          }
          reservationSettled = true;
          if (lastValidationError instanceof HttpException) {
            throw lastValidationError;
          }
          fail(
            502,
            'AI_VALIDATION_FAILED',
            'AI output failed validation and was discarded. Please try again.',
            undefined,
            true,
          );
        }
        if (lastFailureKind === 'timeout') {
          fail(
            504,
            'AI_TIMEOUT',
            'AI generation timed out. Please try again.',
            undefined,
            true,
          );
        }
        const routeSkippedByCooldownOrProbe =
          (typeof route.cooldownSkippedCount === 'number'
            ? route.cooldownSkippedCount
            : 0) +
          (typeof route.probeInFlightSkippedCount === 'number'
            ? route.probeInFlightSkippedCount
            : 0);
        const allCandidatesTemporarilyUnavailable =
          providerAttempts === 0 &&
          admissionDeniedCount > 0 &&
          admissionDeniedByCooldownOrProbeCount === admissionDeniedCount &&
          routeSkippedByCooldownOrProbe === route.quarantinedCount;
        if (
          allCandidatesTemporarilyUnavailable ||
          lastFailureKind === 'rate_limit' ||
          lastFailureKind === 'budget_exceeded'
        ) {
          const retryAfterSeconds =
            this.computePoolCooldownRetryAfterSeconds(eligibleModelIds);
          fail(
            503,
            'AI_BUDGET_EXHAUSTED',
            'AI capacity is temporarily unavailable. Existing data remains accessible.',
            undefined,
            true,
            retryAfterSeconds,
          );
        }
        fail(
          502,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
          undefined,
          true,
        );
      }

      this.circuitBreaker.recordSuccess(
        chosenModel.id,
        chosenCanaryToken,
        chosenGeneration,
      );
      activeProbe = null;

      if (fallbackUsed) {
        const attemptSummary =
          failedAttempts.length > 0
            ? failedAttempts
                .map(
                  (a) =>
                    `${a.failedModel}:${a.classification}:cooldown=${a.cooldownActivated}(${a.cooldownMs}ms)`,
                )
                .join(',')
            : 'skipped_prior_cooldown_or_quarantine';
        this.logger.log(
          `AI fallback selected task=${task} selectedModel=${chosenModel.model_identifier} fallbackUsed=true skippedHigherRank=${skippedHigherRankCount} failedAttempts=${attemptSummary}`,
        );
      }

      const chosenPricingEvalOpts = this.getPricingEvaluationOptions();
      const pricingKnown = isModelPricingKnown(
        chosenModel,
        chosenPricingEvalOpts,
      );
      const chosenIsPaid = chosenModel.provider_key !== 'synthetic';
      const chosenUsageVerified =
        lastInvocation.usageVerified === true &&
        lastInvocation.usageSource !== 'estimated' &&
        lastInvocation.usageSource !== 'missing' &&
        typeof lastInvocation.inputUnits === 'number' &&
        Number.isSafeInteger(lastInvocation.inputUnits) &&
        (chosenIsPaid
          ? lastInvocation.inputUnits > 0
          : lastInvocation.inputUnits >= 0) &&
        typeof lastInvocation.outputUnits === 'number' &&
        Number.isSafeInteger(lastInvocation.outputUnits) &&
        lastInvocation.outputUnits >= 0 &&
        !(
          chosenIsPaid &&
          lastInvocation.outputUnits === 0 &&
          validatedOutput !== null &&
          validatedOutput !== undefined &&
          (typeof validatedOutput !== 'string' ||
            validatedOutput.trim().length > 0)
        );
      const verifiedInputUnits = chosenUsageVerified
        ? lastInvocation.inputUnits
        : 0;
      const verifiedOutputUnits = chosenUsageVerified
        ? lastInvocation.outputUnits
        : 0;
      const chosenCostCalc =
        pricingKnown && chosenUsageVerified
          ? calculateVerifiedAttemptCostUsd(
              chosenModel,
              {
                inputUnits: verifiedInputUnits,
                outputUnits: verifiedOutputUnits,
                reasoningUnits: lastInvocation.reasoningUnits,
                cachedInputUnits: lastInvocation.cachedInputUnits,
              },
              chosenPricingEvalOpts,
            )
          : { known: false, costUsd: 0 };
      const estimatedCost =
        pricingKnown && chosenUsageVerified && chosenCostCalc.known
          ? chosenCostCalc.costUsd
          : 0;

      const finalChosenAttemptKey =
        chosenAttemptKey ||
        buildCanonicalAttemptKey(chosenCandidateIndex, chosenModel.id);

      const generationTelemetry = persistTelemetry
        ? {
            requestId: telemetryRequestId,
            task,
            featureKey: resolvedFeatureKey,
            providerKey: chosenModel.provider_key,
            modelId: chosenModel.id,
            promptVersionId: prompt.promptVersionId,
            outputSchemaId: prompt.outputSchemaId,
            validationStatus: 'passed' as const,
            fallbackUsed,
            language: request.language,
            inputUnits: verifiedInputUnits,
            outputUnits: verifiedOutputUnits,
            latencyMs: lastInvocation.latencyMs,
            output: validatedOutput,
            attemptKey: finalChosenAttemptKey,
            pricingKnown: pricingKnown && chosenUsageVerified,
          }
        : null;
      const generationId = chosenBudgetSettlement
        ? await this.quotaGuard.finalizeGenerationSuccess(
            generationTelemetry,
            reservationId,
            chosenBudgetSettlement,
          )
        : await this.quotaGuard.finalizeGenerationSuccess(
            generationTelemetry,
            reservationId,
          );
      reservationSettled = true;
      fallbackUsedForMetrics = fallbackUsed;
      this.metrics?.recordAiCall({
        task,
        status: 'succeeded',
        fallbackUsed,
        latencyMs: Date.now() - requestStartedAtMs,
        mode: executionModeMetric,
        inputUnits: lastInvocation.inputUnits,
        outputUnits: lastInvocation.outputUnits,
      });
      metricsRecorded = true;

      return {
        request_id: requestId,
        generation_id: generationId,
        status: 'ok',
        output: validatedOutput,
        provider_id: chosenModel.provider_key,
        model_id: chosenModel.id,
        fallback_used: fallbackUsed,
        prompt_version_id: prompt.promptVersionId,
        usage_units: {
          input: verifiedInputUnits,
          output: verifiedOutputUnits,
        },
        cost: estimatedCost,
        pricing_known: pricingKnown && chosenUsageVerified,
        attempt_key: finalChosenAttemptKey,
        latency_ms: lastInvocation.latencyMs,
        validation_status: 'passed',
        sources: lastInvocation.sources ?? [],
      };
    } catch (error) {
      if (!metricsRecorded) {
        this.metrics?.recordAiCall({
          task,
          status: 'failed',
          fallbackUsed: fallbackUsedForMetrics,
          latencyMs: Date.now() - requestStartedAtMs,
          mode: executionModeMetric,
        });
      }
      if (!reservationSettled) {
        const errorCode =
          error instanceof HttpException &&
          typeof (error.getResponse() as { code?: unknown })?.code === 'string'
            ? String((error.getResponse() as { code: string }).code)
            : 'AI_GENERATION_FAILED';
        try {
          await this.quotaGuard.failQuotaReservation(reservationId, errorCode);
        } catch {
          this.logger.warn(
            `Failed to settle AI quota reservation for request ${requestId} (QUOTA_CLEANUP_FAILED)`,
          );
        }
      }
      throw error;
    } finally {
      if (activeProbe) {
        this.circuitBreaker.releaseCanary(
          activeProbe.modelId,
          activeProbe.canaryToken,
        );
      }
    }
  }
}
