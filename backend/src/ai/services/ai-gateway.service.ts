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
import { readAiGatewayConfiguration } from '../../config.js';
import {
  AI_TASKS,
  type AiExecutionMode,
  type AIRequestDTO,
  type AIResponseDTO,
  type AiTask,
} from '../ai.types.js';
import { CircuitBreakerService } from './circuit-breaker.service.js';
import { ContextBuilderService } from './context-builder.service.js';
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
import { QuotaGuardService } from './quota-guard.service.js';
import { SyntheticLiveBoundaryService } from './synthetic-live-boundary.service.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AI_TASK_SET: ReadonlySet<string> = new Set<string>(AI_TASKS);
const VALID_LANGUAGES: ReadonlySet<string> = new Set(['bn', 'en', 'mixed']);
const MAX_TIMEOUT_MS = 120_000;
const SYNC_MULTI_CANDIDATE_MAX_BUDGET_MS = 25_000;
const MULTI_CANDIDATE_PRIMARY_TIMEOUT_CAP_MS = 10_000;

function computeCandidateTimeoutMs(
  totalBudgetMs: number,
  remainingMs: number,
  remainingCandidates: number,
): number {
  if (remainingCandidates <= 1) {
    return Math.max(1, remainingMs);
  }
  if (totalBudgetMs <= SYNC_MULTI_CANDIDATE_MAX_BUDGET_MS) {
    if (totalBudgetMs >= 20_000) {
      const reservedForNext = Math.floor(
        remainingMs / Math.min(remainingCandidates, 2),
      );
      return Math.max(
        1,
        Math.min(MULTI_CANDIDATE_PRIMARY_TIMEOUT_CAP_MS, reservedForNext),
      );
    }
    return Math.max(1, Math.floor(remainingMs / remainingCandidates));
  }
  // Asynchronous heavy tasks (>25s budget): allocate 60% of remaining budget to the
  // current candidate while preserving 40% for fallback candidates (never truncating to 10s).
  return Math.max(1, Math.floor(remainingMs * 0.6));
}

export interface AiGatewayExecuteOptions {
  /** Set false when caller commits `public.ai_generations` atomically inside its own commit gate. */
  persistTelemetry?: boolean;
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
  ) {
    this.configuredExecutionMode = readAiGatewayConfiguration(
      configService ?? process.env,
    ).executionMode;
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

    const { reservationId, telemetryRequestId } =
      await this.quotaGuard.reserveUserQuota(
        userId,
        task,
        request.language,
        dbRequestId,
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
      let chosenModel = route.candidates[0];
      let chosenCanaryToken: string | null = null;
      let chosenGeneration: number | undefined;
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
        providerAttempts += 1;

        try {
          const invocation = await this.providerAdapter.invoke({
            requestId,
            model: candidate,
            task,
            language: request.language,
            systemPrompt: prompt.systemPrompt,
            userEnvelope: builtContext.userEnvelope,
            outputSchemaId: prompt.outputSchemaId,
            maxOutputUnits: request.budget.max_output_units,
            timeoutMs: candidateTimeoutMs,
            mode: effectiveMode,
            signal: options.signal,
          });
          try {
            validatedOutput = this.outputValidator.validate<T>(
              task,
              prompt.outputSchemaId,
              invocation.output,
              request.language,
            );
            lastInvocation = invocation;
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
            if (i + 1 < route.candidates.length) {
              fallbackUsed = true;
            }
            this.logger.warn(
              `AI output validation failed on candidate (task=${task}, model=${candidate.model_identifier}, rank=${candidate.fallback_rank}); attempting fallback if eligible`,
            );
            continue;
          }
        } catch (error) {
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
          await this.quotaGuard.finalizeGenerationFailure(
            persistTelemetry
              ? {
                  requestId: telemetryRequestId,
                  task,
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
                }
              : null,
            reservationId,
            validationCode,
          );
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

      const estimatedCost = Number(
        (
          (lastInvocation.inputUnits * chosenModel.input_price_per_m_units +
            lastInvocation.outputUnits * chosenModel.output_price_per_m_units) /
          1_000_000
        ).toFixed(8),
      );

      const generationId = await this.quotaGuard.finalizeGenerationSuccess(
        persistTelemetry
          ? {
              requestId: telemetryRequestId,
              task,
              providerKey: chosenModel.provider_key,
              modelId: chosenModel.id,
              promptVersionId: prompt.promptVersionId,
              outputSchemaId: prompt.outputSchemaId,
              validationStatus: 'passed',
              fallbackUsed,
              language: request.language,
              inputUnits: lastInvocation.inputUnits,
              outputUnits: lastInvocation.outputUnits,
              latencyMs: lastInvocation.latencyMs,
              output: validatedOutput,
            }
          : null,
        reservationId,
      );
      reservationSettled = true;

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
          input: lastInvocation.inputUnits,
          output: lastInvocation.outputUnits,
        },
        cost: estimatedCost,
        latency_ms: lastInvocation.latencyMs,
        validation_status: 'passed',
        sources: lastInvocation.sources ?? [],
      };
    } catch (error) {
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
