import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../auth/services/database.service.js';
import { fail } from '../../common/http.js';
import {
  isProductionEnvironment,
  readAiGatewayConfiguration,
  readOpenAiCompatibleProviderConfiguration,
} from '../../config.js';
import type { AiExecutionMode, AiModelRecord, AiTask } from '../ai.types.js';
import { CircuitBreakerService } from './circuit-breaker.service.js';
import {
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  TRUSTED_PRICING_REGISTRY,
  evaluateModelPricing,
  type TrustedPricingRegistry,
} from './quota-guard.service.js';

export interface RouteSelectionResult {
  candidates: AiModelRecord[];
  totalApprovedCount: number;
  quarantinedCount: number;
  unverifiedPricingSkippedCount?: number;
  cooldownSkippedCount?: number;
  probeInFlightSkippedCount?: number;
  skippedHigherRankCount?: number;
  eligibleModelIds?: string[];
  retryAfterSeconds?: number;
}

/**
 * Resolves ordered model candidates from `public.ai_models` (`PRD` §47, `C08` §4.3, §18.1).
 *
 * Enforces:
 * - `is_active = true` and `task = ANY(approved_tasks)`
 * - `real_user` mode: `real_user_data_approved = true AND provider_key <> 'synthetic'`
 * - `synthetic_live` mode: `real_user_data_approved = false AND provider_key <> 'synthetic'`
 * - `synthetic` mode: offline synthetic execution (unchanged)
 * - No silent mode switching between `synthetic_live` and `real_user`
 * - Deterministic ordering by `fallback_rank ASC NULLS LAST`, then lowest input price
 * - `CircuitBreakerService` skip for quarantined (`OPEN`) models
 */
@Injectable()
export class ModelRouterService {
  private readonly defaultMode: AiExecutionMode;
  private readonly isProduction: boolean;
  private readonly openaiCompatConfigured: boolean;
  private readonly openaiCompatLogicalModelId: string | null;
  private readonly trustedPricingRegistry: TrustedPricingRegistry;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(CircuitBreakerService)
    private readonly circuitBreaker: CircuitBreakerService,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
    @Optional()
    @Inject(TRUSTED_PRICING_REGISTRY)
    trustedPricingRegistry?: TrustedPricingRegistry,
  ) {
    const configSource = configService ?? process.env;
    this.isProduction = isProductionEnvironment(configSource);
    const compatCfg = readOpenAiCompatibleProviderConfiguration(configSource);
    this.openaiCompatConfigured =
      compatCfg.configured &&
      Boolean(compatCfg.approvedBinding?.realUserDataApproved);
    this.openaiCompatLogicalModelId =
      compatCfg.approvedBinding?.logicalModelIdentifier ?? null;
    this.trustedPricingRegistry =
      this.isProduction || !trustedPricingRegistry
        ? DEFAULT_TRUSTED_PRICING_REGISTRY
        : trustedPricingRegistry;
    this.defaultMode = readAiGatewayConfiguration(configSource).executionMode;
  }

  private async runRead<T>(
    operation: (db: { query: DatabaseService['query'] }) => Promise<T>,
  ): Promise<T> {
    if (typeof this.database.transaction === 'function') {
      return this.database.transaction(
        null,
        (db) => operation(db),
        false,
        false,
        true,
      );
    }
    return operation(this.database);
  }

  private resolveEffectiveMode(
    requestedMode?: AiExecutionMode,
  ): AiExecutionMode {
    if (this.defaultMode === 'synthetic_live') {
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

    const requestedEffectiveMode =
      (requestedMode ?? this.defaultMode) === 'synthetic'
        ? 'synthetic'
        : 'real_user';
    if (requestedEffectiveMode === 'synthetic' && this.isProduction) {
      fail(
        503,
        'AI_SERVICE_ERROR',
        'AI service encountered an error. Please try again later.',
      );
    }
    return requestedEffectiveMode;
  }

  /**
   * Selects active, task-approved, privacy-compliant models ordered by `fallback_rank`
   * and filters out currently quarantined circuit-breaker entries.
   */
  async selectCandidates(
    task: AiTask,
    requestedMode?: AiExecutionMode,
  ): Promise<RouteSelectionResult> {
    const effectiveMode = this.resolveEffectiveMode(requestedMode);

    const rows = await this.runRead((db) => {
      if (effectiveMode === 'synthetic_live') {
        return db.query<AiModelRecord[]>(
          `SELECT id,
                  provider_key,
                  model_identifier,
                  display_name,
                  input_price_per_m_units::float8 AS input_price_per_m_units,
                  output_price_per_m_units::float8 AS output_price_per_m_units,
                  pricing_status,
                  pricing_verified_at,
                  pricing_source,
                  approved_tasks::text[] AS approved_tasks,
                  real_user_data_approved,
                  fallback_rank,
                  is_active
             FROM public.ai_models
            WHERE is_active = true
              AND $1::public.ai_task = ANY(approved_tasks)
              AND real_user_data_approved = false
              AND provider_key <> 'synthetic'
            ORDER BY fallback_rank ASC NULLS LAST,
                     input_price_per_m_units ASC,
                     id ASC`,
          [task],
        );
      }

      const requireRealUserApproval = effectiveMode !== 'synthetic';
      return db.query<AiModelRecord[]>(
        `SELECT id,
                provider_key,
                model_identifier,
                display_name,
                input_price_per_m_units::float8 AS input_price_per_m_units,
                output_price_per_m_units::float8 AS output_price_per_m_units,
                pricing_status,
                pricing_verified_at,
                pricing_source,
                approved_tasks::text[] AS approved_tasks,
                real_user_data_approved,
                fallback_rank,
                is_active
           FROM public.ai_models
          WHERE is_active = true
            AND $1::public.ai_task = ANY(approved_tasks)
            AND ($2::boolean = false OR (real_user_data_approved = true AND provider_key <> 'synthetic'))
          ORDER BY fallback_rank ASC NULLS LAST,
                   input_price_per_m_units ASC,
                   id ASC`,
        [task, requireRealUserApproval],
      );
    });

    let unverifiedPricingSkippedCount = 0;
    const eligible = (rows ?? [])
      .filter((row) => {
        if (!row || row.is_active === false) {
          return false;
        }
        if (
          Array.isArray(row.approved_tasks) &&
          !row.approved_tasks.includes(task)
        ) {
          return false;
        }
        if (effectiveMode === 'synthetic_live') {
          if (
            row.real_user_data_approved !== false ||
            row.provider_key === 'synthetic'
          ) {
            return false;
          }
        } else if (effectiveMode === 'real_user') {
          if (
            row.real_user_data_approved !== true ||
            row.provider_key === 'synthetic'
          ) {
            return false;
          }
        } else if (
          row.provider_key === 'synthetic' &&
          (this.isProduction || row.real_user_data_approved === true)
        ) {
          return false;
        }

        if (
          row.provider_key === 'openai_compatible' &&
          (!this.openaiCompatConfigured ||
            row.model_identifier !== this.openaiCompatLogicalModelId)
        ) {
          return false;
        }

        // P6-F2: Independent pricing-verification gate (separate from real_user_data_approved).
        // Unverified models (missing/invalid/contradictory pricing provenance) are ineligible
        // for dispatch and never pollute circuit-breaker state.
        const normalizedRow = {
          ...row,
          input_price_per_m_units: Number(row.input_price_per_m_units ?? 0),
          output_price_per_m_units: Number(row.output_price_per_m_units ?? 0),
        };
        if (
          !evaluateModelPricing(normalizedRow, {
            isProduction: this.isProduction,
            trustedPricingRegistry: this.trustedPricingRegistry,
          }).known
        ) {
          unverifiedPricingSkippedCount += 1;
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankA = a.fallback_rank ?? Number.MAX_SAFE_INTEGER;
        const rankB = b.fallback_rank ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) {
          return rankA - rankB;
        }
        const priceA = Number(a.input_price_per_m_units ?? 0);
        const priceB = Number(b.input_price_per_m_units ?? 0);
        if (priceA !== priceB) {
          return priceA - priceB;
        }
        return a.id.localeCompare(b.id);
      });

    const candidates: AiModelRecord[] = [];
    const eligibleModelIds: string[] = [];
    let quarantinedCount = 0;
    let cooldownSkippedCount = 0;
    let probeInFlightSkippedCount = 0;
    let skippedHigherRankCount = 0;
    let minCooldownRemainingMs = Number.POSITIVE_INFINITY;

    for (const model of eligible) {
      eligibleModelIds.push(model.id);
      if (this.circuitBreaker.isAvailable(model.id)) {
        candidates.push({
          ...model,
          input_price_per_m_units: Number(model.input_price_per_m_units ?? 0),
          output_price_per_m_units: Number(model.output_price_per_m_units ?? 0),
        });
      } else {
        quarantinedCount += 1;
        if (candidates.length === 0) {
          skippedHigherRankCount += 1;
        }
        const reason =
          typeof this.circuitBreaker.getUnavailabilityReason === 'function'
            ? this.circuitBreaker.getUnavailabilityReason(model.id)
            : typeof this.circuitBreaker.isInCooldown === 'function' &&
                this.circuitBreaker.isInCooldown(model.id)
              ? 'cooldown_active'
              : null;

        if (reason === 'cooldown_active') {
          cooldownSkippedCount += 1;
          if (typeof this.circuitBreaker.getCooldownState === 'function') {
            const remainingMs = this.circuitBreaker.getCooldownState(
              model.id,
            ).remainingMs;
            if (remainingMs > 0) {
              minCooldownRemainingMs = Math.min(
                minCooldownRemainingMs,
                remainingMs,
              );
            }
          }
        } else if (
          reason === 'cooldown_probe_in_flight' ||
          reason === 'half_open_probe_in_flight'
        ) {
          probeInFlightSkippedCount += 1;
        }
      }
    }

    const retryAfterSeconds =
      candidates.length === 0 &&
      quarantinedCount > 0 &&
      cooldownSkippedCount === quarantinedCount &&
      Number.isFinite(minCooldownRemainingMs) &&
      minCooldownRemainingMs > 0
        ? Math.max(1, Math.ceil(minCooldownRemainingMs / 1_000))
        : undefined;

    return {
      candidates,
      totalApprovedCount: eligible.length,
      quarantinedCount,
      unverifiedPricingSkippedCount,
      cooldownSkippedCount,
      probeInFlightSkippedCount,
      skippedHigherRankCount,
      eligibleModelIds,
      retryAfterSeconds,
    };
  }
}
