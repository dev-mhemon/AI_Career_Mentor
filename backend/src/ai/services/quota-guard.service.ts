import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../../auth/services/database.service.js';
import { fail } from '../../common/http.js';
import {
  isProductionEnvironment,
  readAiGatewayConfiguration,
} from '../../config.js';
import { MetricsService } from '../../observability/metrics.service.js';
import { getCurrentRequestId } from '../../observability/request-context.js';
import type {
  AiModelPricingStatus,
  AiModelRecord,
  AiTask,
  FeatureKey,
  UiLanguage,
} from '../ai.types.js';
import {
  APPROVED_OPENAI_COMPAT_FREE_BINDINGS,
  APPROVED_PROVIDER_PRICING_SOURCES,
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  OPENAI_COMPAT_LOGICAL_MODEL_ID,
  TRUSTED_PRICING_MAX_AGE_DAYS,
  TRUSTED_PRICING_MAX_AGE_MS,
  TRUSTED_PRICING_REGISTRY,
  computePricingEvidenceDigest,
  computePricingSnapshotDigest,
  createOfficialPricingSnapshot,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  getOfficialPricingSnapshot,
  isApprovedProviderPricingUrl,
  isSupportedRealPricingProvider,
  listOfficialPricingSnapshots,
  normalizeCanonicalPricingUrl,
  normalizeOpenAiCompatBaseUrl,
  resolveApprovedOpenAiCompatBinding,
  verifyModelAgainstTrustedPricingRegistry,
  verifyPricingEvidenceRecordIntegrity,
  type ApprovedOpenAiCompatBinding,
  type ApprovedProviderPricingSource,
  type CreateTrustedPricingEvidenceInput,
  type ModelAvailabilityStatus,
  type OfficialPricingEvidenceSnapshot,
  type OfficialPricingEvidenceSnapshotPayload,
  type PricingEvidenceApprovalStatus,
  type SupportedRealPricingProvider,
  type TrustedPricingEvidencePayload,
  type TrustedPricingEvidenceRecord,
  type TrustedPricingRateCard,
  type TrustedPricingRegistry,
  type TrustedPricingRejectionReason,
  type TrustedPricingSourceMetadata,
  type TrustedPricingVerificationResult,
  type VerifyPricingEvidenceOptions,
} from './trusted-pricing-registry.js';

export {
  APPROVED_OPENAI_COMPAT_FREE_BINDINGS,
  APPROVED_PROVIDER_PRICING_SOURCES,
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  OPENAI_COMPAT_LOGICAL_MODEL_ID,
  TRUSTED_PRICING_MAX_AGE_DAYS,
  TRUSTED_PRICING_MAX_AGE_MS,
  TRUSTED_PRICING_REGISTRY,
  computePricingEvidenceDigest,
  computePricingSnapshotDigest,
  createOfficialPricingSnapshot,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  getOfficialPricingSnapshot,
  isApprovedProviderPricingUrl,
  isSupportedRealPricingProvider,
  listOfficialPricingSnapshots,
  normalizeCanonicalPricingUrl,
  normalizeOpenAiCompatBaseUrl,
  resolveApprovedOpenAiCompatBinding,
  verifyModelAgainstTrustedPricingRegistry,
  verifyPricingEvidenceRecordIntegrity,
  type ApprovedOpenAiCompatBinding,
  type ApprovedProviderPricingSource,
  type CreateTrustedPricingEvidenceInput,
  type ModelAvailabilityStatus,
  type OfficialPricingEvidenceSnapshot,
  type OfficialPricingEvidenceSnapshotPayload,
  type PricingEvidenceApprovalStatus,
  type SupportedRealPricingProvider,
  type TrustedPricingEvidencePayload,
  type TrustedPricingEvidenceRecord,
  type TrustedPricingRateCard,
  type TrustedPricingRegistry,
  type TrustedPricingRejectionReason,
  type TrustedPricingSourceMetadata,
  type TrustedPricingVerificationResult,
  type VerifyPricingEvidenceOptions,
};

export const R26_MIN_OPERATIONAL_LIMIT = 1;
export const R26_MAX_OPERATIONAL_LIMIT = 10_000;
export const DAILY_USD_CEILING_CONFIG_KEY = 'ai_budget.daily_usd_ceiling';
export const MONTHLY_USD_CEILING_CONFIG_KEY = 'ai_budget.monthly_usd_ceiling';
export const DAILY_BUDGET_WARNING_RATIO = 0.8;
export const DAILY_BUDGET_CRITICAL_RATIO = 1.0;

/** Canonical `public.ai_task` -> `public.feature_key` mapping (`R38-AI-002`). */
export const TASK_TO_FEATURE_KEY: Readonly<Record<AiTask, FeatureKey>> = {
  goal_interpretation: 'roadmap_generator',
  roadmap_generate: 'roadmap_generator',
  roadmap_revision: 'roadmap_generator',
  merge_proposal: 'roadmap_generator',
  topic_content: 'daily_plan',
  quiz_generate: 'quiz_practice',
  practice_review: 'ai_practice_review',
  mentor_chat: 'ai_mentor',
  technology_update: 'technology_update',
};

export type AiTaskBudgetAdmissionMode =
  'system_budget_gated' | 'c08_interactive_exempt';

export type AiTaskExecutionClass =
  | 'background_job'
  | 'synchronous_onboarding'
  | 'interactive_chat'
  | 'interactive_grading';

export interface AiTaskBudgetPolicy {
  readonly admissionMode: AiTaskBudgetAdmissionMode;
  readonly executionClass: AiTaskExecutionClass;
  readonly contractAuthority: string;
}

/**
 * Explicit, auditable per-task system-budget admission policy (`C01 §47`, `C08 §15`, `P6-F1`).
 *
 * - `c08_interactive_exempt`: ONLY `mentor_chat` (interactive chat) and `practice_review`
 *   (quiz grading) are explicitly exempted from 100% daily/monthly ceiling throttling by `C08 §15`.
 *   They remain subject to per-user 24h quotas, verified pricing provenance, positive pre-dispatch
 *   reservation bounds, durable spend tracking, and the reservation-overrun circuit-breaker.
 * - `system_budget_gated`: All background generation jobs AND `goal_interpretation` (not exempted
 *   by `C01 §47`, `C05`, or `C08 §15`; owner contract decision required if exemption is ever desired)
 *   must pass concurrency-safe daily/monthly budget admission before provider dispatch.
 *
 * Because `C08 §15` explicitly preserves interactive chat and quiz grading, this policy provides a
 * concurrency-safe system budget gate for gated tasks with explicit C08 interactive exemptions — NOT
 * an absolute global hard cap covering every paid AI request.
 */
export const AI_TASK_BUDGET_POLICY: Readonly<
  Record<AiTask, AiTaskBudgetPolicy>
> = {
  mentor_chat: {
    admissionMode: 'c08_interactive_exempt',
    executionClass: 'interactive_chat',
    contractAuthority:
      'C08 §15: preserves interactive chat at 100% daily ceiling; per-user 24h quota enforced',
  },
  practice_review: {
    admissionMode: 'c08_interactive_exempt',
    executionClass: 'interactive_grading',
    contractAuthority:
      'C08 §15: preserves quiz grading at 100% daily ceiling; per-user 24h quota enforced',
  },
  goal_interpretation: {
    admissionMode: 'system_budget_gated',
    executionClass: 'synchronous_onboarding',
    contractAuthority:
      'C01 §47 / C08 §15: no explicit interactive exemption; subject to system budget gate unless owner amends contract',
  },
  roadmap_generate: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
  roadmap_revision: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
  merge_proposal: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
  topic_content: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
  quiz_generate: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
  technology_update: {
    admissionMode: 'system_budget_gated',
    executionClass: 'background_job',
    contractAuthority:
      'C08 §15: background job throttled at 100% daily ceiling',
  },
};

/** Background generation jobs (`C08 §15`). */
export const BACKGROUND_GENERATION_AI_TASKS: ReadonlySet<AiTask> =
  new Set<AiTask>(
    (Object.keys(AI_TASK_BUDGET_POLICY) as AiTask[]).filter(
      (task) => AI_TASK_BUDGET_POLICY[task].executionClass === 'background_job',
    ),
  );

/** All tasks subject to system-level daily/monthly budget admission (`P6-F1`). */
export const SYSTEM_BUDGET_GATED_AI_TASKS: ReadonlySet<AiTask> =
  new Set<AiTask>(
    (Object.keys(AI_TASK_BUDGET_POLICY) as AiTask[]).filter(
      (task) =>
        AI_TASK_BUDGET_POLICY[task].admissionMode === 'system_budget_gated',
    ),
  );

/** Explicitly exempt interactive tasks preserved even when daily spend reaches 100% (`C08 §15`). */
export const INTERACTIVE_BUDGET_EXEMPT_TASKS: ReadonlySet<AiTask> =
  new Set<AiTask>(
    (Object.keys(AI_TASK_BUDGET_POLICY) as AiTask[]).filter(
      (task) =>
        AI_TASK_BUDGET_POLICY[task].admissionMode === 'c08_interactive_exempt',
    ),
  );

/** Returns true when `task` must pass system-level daily/monthly budget admission (fails closed for unknown tasks). */
export function isSystemBudgetGatedTask(task: AiTask): boolean {
  const policy = AI_TASK_BUDGET_POLICY[task];
  return !policy || policy.admissionMode === 'system_budget_gated';
}

/** Returns true ONLY for tasks explicitly exempted from 100% system ceiling throttling by `C08 §15`. */
export function isInteractiveBudgetExemptTask(task: AiTask): boolean {
  return (
    AI_TASK_BUDGET_POLICY[task]?.admissionMode === 'c08_interactive_exempt'
  );
}

export type DailySpendStatus =
  'normal' | 'warning' | 'critical' | 'unconfigured';

export interface DailySpendEvaluation {
  status: DailySpendStatus;
  dailySpendUsd: number;
  ceilingUsd: number | null;
  utilizationRatio: number | null;
  throttled: boolean;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractUpdatedRowCount(result: unknown): number {
  if (!Array.isArray(result)) {
    return 0;
  }
  if (
    result.length === 2 &&
    Array.isArray(result[0]) &&
    (typeof result[1] === 'number' ||
      result[1] === null ||
      result[1] === undefined)
  ) {
    return typeof result[1] === 'number'
      ? Math.max(result[0].length, result[1])
      : result[0].length;
  }
  return result.length;
}

interface BoundedConfigSpec {
  defaultValue: number;
  min: number;
  max: number;
}

export const SYSTEM_CONFIG_SPECS: Readonly<Record<string, BoundedConfigSpec>> =
  {
    'ai_quota.roadmap_drafts_per_24h': {
      defaultValue: 5,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.mentor_messages_per_24h': {
      defaultValue: 50,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.goal_interpretations_per_24h': {
      defaultValue: 20,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.roadmap_revisions_per_24h': {
      defaultValue: 5,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.merge_proposals_per_24h': {
      defaultValue: 10,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.topic_content_per_24h': {
      defaultValue: 30,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.quiz_generations_per_24h': {
      defaultValue: 10,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.practice_reviews_per_24h': {
      defaultValue: 20,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'ai_quota.technology_updates_per_24h': {
      defaultValue: 1,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'quiz.retry_limit': {
      defaultValue: 1,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
    'roadmap.soft_size_max_topics': {
      defaultValue: 45,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    },
  };

export const TASK_TO_QUOTA_KEY: Readonly<Record<AiTask, string>> = {
  goal_interpretation: 'ai_quota.goal_interpretations_per_24h',
  roadmap_generate: 'ai_quota.roadmap_drafts_per_24h',
  roadmap_revision: 'ai_quota.roadmap_revisions_per_24h',
  merge_proposal: 'ai_quota.merge_proposals_per_24h',
  topic_content: 'ai_quota.topic_content_per_24h',
  quiz_generate: 'ai_quota.quiz_generations_per_24h',
  practice_review: 'ai_quota.practice_reviews_per_24h',
  mentor_chat: 'ai_quota.mentor_messages_per_24h',
  technology_update: 'ai_quota.technology_updates_per_24h',
};

interface CachedConfigEntry {
  value: number;
  expiresAtMs: number;
}

interface CachedCeilingEntry {
  value: number | null;
  expiresAtMs: number;
}

export interface GenerationTelemetryInput {
  requestId: string | null;
  task: AiTask;
  featureKey?: FeatureKey | null;
  providerKey: string;
  modelId: string;
  promptVersionId: string;
  outputSchemaId: string;
  validationStatus: 'passed' | 'failed';
  fallbackUsed: boolean;
  language: UiLanguage | null;
  inputUnits: number;
  outputUnits: number;
  latencyMs: number;
  output: unknown;
  /** Deterministic per-attempt deduplication key (`R38-AI-003`). */
  attemptKey?: string | null;
  /** False when model pricing metadata is unknown rather than silently treated as $0 (`R38-AI-003`). */
  pricingKnown?: boolean;
}

export interface SyncRequestUsageUpdate {
  featureKey?: FeatureKey | null;
  providerKey?: string | null;
  modelId?: string | null;
  promptVersionId?: string | null;
  fallbackUsed?: boolean;
  inputUnits?: number;
  outputUnits?: number;
  latencyMs?: number;
  validationStatus?: 'passed' | 'failed';
}

export interface MonthlySpendEvaluation {
  status: DailySpendStatus;
  monthlySpendUsd: number;
  ceilingUsd: number | null;
  utilizationRatio: number | null;
  throttled: boolean;
}

export interface BudgetReservationRequest {
  attemptKey: string;
  /** Durable logical job/request identity separated from per-attempt `attemptKey` (`R39-REV-011`). */
  logicalJobId?: string | null;
  requestId?: string | null;
  userId?: string | null;
  task: AiTask;
  model: Pick<
    AiModelRecord,
    | 'id'
    | 'provider_key'
    | 'input_price_per_m_units'
    | 'output_price_per_m_units'
    | 'pricing_status'
    | 'pricing_verified_at'
    | 'pricing_source'
    | 'reasoning_price_per_m_units'
    | 'cached_input_price_per_m_units'
  > & {
    model_identifier?: string | null;
    real_user_data_approved?: boolean | null;
  };
  maxInputUnits: number;
  maxOutputUnits: number;
  timeoutMs: number;
  /**
   * Opt-in gate allowing ONLY a `$0` `verified_free` fallback candidate to reserve after a prior
   * candidate on the same `logicalJobId` retained `billing_unknown` (never clears or modifies
   * the `billing_unknown` reservation and never permits a second paid attempt).
   */
  allowFreeFallbackAfterBillingUnknown?: boolean;
}

export type BudgetReservationOutcome =
  | 'created'
  | 'existing_in_flight'
  | 'already_succeeded'
  | 'already_failed'
  | 'already_billing_unknown'
  | 'conflict';

export interface BudgetReservationResult {
  outcome: BudgetReservationOutcome;
  attemptKey: string;
  reservedUsd: number;
  pricingKnown: boolean;
  /** True when blocked because a prior attempt for the same logical job is unresolved or succeeded (`R39-REV-011`). */
  logicalJobBlocked?: boolean;
}

export interface BudgetSettlementRequest {
  attemptKey: string;
  status: 'succeeded' | 'failed' | 'billing_unknown';
  actualUsd?: number;
  inputUnits?: number;
  outputUnits?: number;
  pricingKnown?: boolean;
  reconciliationReason?: string | null;
  /**
   * Must be explicitly `true` to transition a `billing_unknown` (or reconciled `failed`)
   * reservation to a confirmed settled state with verified billing evidence (`P4-004`).
   */
  allowReconciliation?: boolean;
  task?: AiTask;
  providerKey?: string;
}

export interface ReconcileExpiredReservationsResult {
  transitionedCount: number;
  retainedUsd: number;
  attemptKeys: string[];
}

export type PricingEvaluationStatus =
  'verified' | 'verified_free' | 'missing' | 'incomplete' | 'stale' | 'unknown';

export interface ModelPricingEvaluation {
  known: boolean;
  status: PricingEvaluationStatus;
  inputRatePerM: number;
  outputRatePerM: number;
  reasoningRatePerM: number;
  cachedInputRatePerM: number;
  evidenceId?: string | null;
  evidenceVersion?: string | null;
  evidenceDigestSha256?: string | null;
  evidenceSnapshotSha256?: string | null;
  availabilityStatus?: ModelAvailabilityStatus;
  rejectionReason?: TrustedPricingRejectionReason;
}

export const PRICING_MAX_AGE_DAYS = 180;
const PRICING_MAX_AGE_MS = PRICING_MAX_AGE_DAYS * 86_400_000;

export const BUDGET_BREACH_REASON_DAILY_CEILING =
  'daily_ceiling_exceeded_after_settlement' as const;
export const BUDGET_BREACH_REASON_RESERVATION_OVERRUN =
  'actual_cost_exceeded_reservation' as const;

export type BudgetBreachClassification =
  | 'none'
  | 'daily_ceiling_only'
  | 'reservation_overrun'
  | 'unknown_or_contradictory';

export interface BudgetBreachAdmissionDecision {
  allowed: boolean;
  classification: BudgetBreachClassification;
  reason:
    | 'no_active_breach'
    | 'c08_interactive_exempt_daily_ceiling_only'
    | 'daily_ceiling_breach_blocks_gated_task'
    | 'reservation_overrun_blocks_all_paid'
    | 'unknown_or_contradictory_breach_fail_closed';
}

export interface BudgetBreachState {
  active: boolean;
  breachedAt: string | null;
  breachReason: string | null;
  breachPeriodDay: string | null;
  breachAttemptKey: string | null;
  breachOverrunUsd: number;
  clearedAt: string | null;
  clearedBy: string | null;
  hasContradictoryMetadata: boolean;
  contradictionReasons: string[];
}

interface RawBudgetStateRow {
  id?: string;
  breached_at?: string | Date | null;
  breach_reason?: string | null;
  breach_period_day?: string | Date | null;
  breach_attempt_key?: string | null;
  breach_overrun_usd?: number | string | null;
  cleared_at?: string | Date | null;
  cleared_by?: string | null;
}

function toIsoOrNull(val: string | Date | null | undefined): string | null {
  if (val === null || val === undefined) {
    return null;
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const str = String(val).trim();
  return str.length > 0 ? str : null;
}

export function parseBudgetBreachState(
  row?: RawBudgetStateRow,
): BudgetBreachState {
  const breachedAt = toIsoOrNull(row?.breached_at);
  const clearedAt = toIsoOrNull(row?.cleared_at);
  const breachReason =
    typeof row?.breach_reason === 'string' && row.breach_reason.trim()
      ? row.breach_reason.trim()
      : null;
  const breachPeriodDay = toIsoOrNull(row?.breach_period_day);
  const breachAttemptKey =
    typeof row?.breach_attempt_key === 'string' && row.breach_attempt_key.trim()
      ? row.breach_attempt_key.trim()
      : null;
  const clearedBy =
    typeof row?.cleared_by === 'string' && row.cleared_by.trim()
      ? row.cleared_by.trim()
      : null;

  const hasRawOverrun =
    row?.breach_overrun_usd !== null && row?.breach_overrun_usd !== undefined;
  const rawOverrun = hasRawOverrun ? Number(row?.breach_overrun_usd) : 0;
  const rawOverrunInvalid =
    hasRawOverrun && (!Number.isFinite(rawOverrun) || rawOverrun < 0);
  const breachOverrunUsd =
    Number.isFinite(rawOverrun) && rawOverrun >= 0 ? rawOverrun : 0;

  const contradictionReasons: string[] = [];

  if (
    row?.breached_at !== null &&
    row?.breached_at !== undefined &&
    breachedAt === null
  ) {
    contradictionReasons.push('invalid_breached_at_timestamp');
  }
  if (
    row?.cleared_at !== null &&
    row?.cleared_at !== undefined &&
    clearedAt === null
  ) {
    contradictionReasons.push('invalid_cleared_at_timestamp');
  }
  if (rawOverrunInvalid) {
    contradictionReasons.push('invalid_breach_overrun_usd');
  }
  if (
    breachedAt === null &&
    (breachReason !== null ||
      breachPeriodDay !== null ||
      breachAttemptKey !== null ||
      breachOverrunUsd > 0 ||
      clearedAt !== null ||
      clearedBy !== null)
  ) {
    contradictionReasons.push('breach_metadata_without_breached_at');
  }
  if (clearedAt === null && clearedBy !== null) {
    contradictionReasons.push('cleared_by_without_cleared_at');
  }
  if (breachedAt !== null && clearedAt !== null) {
    const breachedMs = Date.parse(breachedAt);
    const clearedMs = Date.parse(clearedAt);
    if (
      !Number.isFinite(breachedMs) ||
      !Number.isFinite(clearedMs) ||
      clearedMs < breachedMs
    ) {
      contradictionReasons.push('cleared_before_breached');
    }
  }

  const active = breachedAt !== null && clearedAt === null;
  if (
    active &&
    breachReason === BUDGET_BREACH_REASON_DAILY_CEILING &&
    (breachOverrunUsd > 0 || rawOverrunInvalid)
  ) {
    contradictionReasons.push('daily_ceiling_breach_with_positive_overrun');
  }
  if (
    active &&
    breachReason === BUDGET_BREACH_REASON_RESERVATION_OVERRUN &&
    breachOverrunUsd <= 0
  ) {
    contradictionReasons.push('reservation_overrun_without_positive_amount');
  }

  return {
    active,
    breachedAt,
    breachReason,
    breachPeriodDay,
    breachAttemptKey,
    breachOverrunUsd,
    clearedAt,
    clearedBy,
    hasContradictoryMetadata: contradictionReasons.length > 0,
    contradictionReasons,
  };
}

/**
 * Classifies persistent `private.ai_budget_state` breach records using reason-aware,
 * fail-closed financial safety rules (`P6R-F1`, `C08 §15`).
 */
export function classifyBudgetBreachState(
  state: BudgetBreachState,
): BudgetBreachClassification {
  if (state.hasContradictoryMetadata) {
    return 'unknown_or_contradictory';
  }
  if (!state.active) {
    return 'none';
  }
  if (state.breachReason === BUDGET_BREACH_REASON_RESERVATION_OVERRUN) {
    return 'reservation_overrun';
  }
  if (
    state.breachReason === BUDGET_BREACH_REASON_DAILY_CEILING &&
    state.breachOverrunUsd === 0
  ) {
    return 'daily_ceiling_only';
  }
  return 'unknown_or_contradictory';
}

/**
 * Reason-aware financial circuit-breaker admission decision for paid AI dispatches (`P6R-F1`):
 * - Case A (`daily_ceiling_only`): blocks system-budget-gated tasks; preserves C08 §15 exempt
 *   interactive tasks (`mentor_chat`, `practice_review`) while keeping all other safeguards active.
 * - Case B (`reservation_overrun`): blocks ALL paid dispatches including interactive tasks.
 * - Case C (`unknown_or_contradictory`): fails closed for ALL paid dispatches.
 */
export function evaluateBudgetBreachForTask(
  state: BudgetBreachState,
  task: AiTask,
): BudgetBreachAdmissionDecision {
  const classification = classifyBudgetBreachState(state);
  if (classification === 'none') {
    return {
      allowed: true,
      classification,
      reason: 'no_active_breach',
    };
  }
  if (classification === 'daily_ceiling_only') {
    if (isInteractiveBudgetExemptTask(task)) {
      return {
        allowed: true,
        classification,
        reason: 'c08_interactive_exempt_daily_ceiling_only',
      };
    }
    return {
      allowed: false,
      classification,
      reason: 'daily_ceiling_breach_blocks_gated_task',
    };
  }
  if (classification === 'reservation_overrun') {
    return {
      allowed: false,
      classification,
      reason: 'reservation_overrun_blocks_all_paid',
    };
  }
  return {
    allowed: false,
    classification,
    reason: 'unknown_or_contradictory_breach_fail_closed',
  };
}

export type PriceableModel = {
  provider_key: string;
  model_identifier?: string | null;
  input_price_per_m_units: number;
  output_price_per_m_units: number;
  pricing_status?: AiModelPricingStatus | null;
  pricing_verified_at?: string | Date | null;
  pricing_source?: string | null;
  pricing_evidence_version?: string | null;
  pricing_evidence_digest_sha256?: string | null;
  reasoning_price_per_m_units?: number | null;
  cached_input_price_per_m_units?: number | null;
  real_user_data_approved?: boolean | null;
};

export interface EvaluateModelPricingOptions {
  nowMs?: number;
  /**
   * When `true` (defaults to `isProductionEnvironment(process.env)`), synthetic-only pricing
   * approval paths AND custom test registries are unconditionally rejected (`P6-F2`, `P6R-F2`).
   */
  isProduction?: boolean;
  /**
   * Optional test-only override registry for non-production test suites.
   * Strictly ignored when `isProduction === true` (production always enforces frozen
   * `DEFAULT_TRUSTED_PRICING_REGISTRY`).
   */
  trustedPricingRegistry?: TrustedPricingRegistry;
}

const PRICING_FUTURE_SKEW_MS = 5 * 60_000;

function resolveActivePricingRegistry(
  isProd: boolean,
  candidate?: TrustedPricingRegistry,
): TrustedPricingRegistry {
  if (isProd || !candidate) {
    return DEFAULT_TRUSTED_PRICING_REGISTRY;
  }
  return candidate;
}

/**
 * Validates that `pricing_source` identifies a provider-specific trusted pricing source (`P6R-F2`):
 *
 * Accepts ONLY:
 * 1. An exact approved official provider-owned pricing documentation URL for `providerKey`
 *    (exact host + exact canonical pricing-page path; no broad domain match, no arbitrary HTTPS URLs), OR
 * 2. An exact approved `evidenceId` present in the trusted pricing registry for `providerKey`
 *    whose approval status is `'approved'` and whose SHA-256 evidence digest verifies cleanly.
 *
 * Arbitrary external HTTPS URLs, official domains on unapproved paths, arbitrary structured strings,
 * unknown registry identifiers, synthetic-only sources, and cross-provider sources are ALL rejected.
 */
export function isMeaningfulPricingSource(
  source: unknown,
  providerKey: string,
  options?: Pick<
    EvaluateModelPricingOptions,
    'nowMs' | 'isProduction' | 'trustedPricingRegistry'
  >,
): boolean {
  if (typeof source !== 'string') {
    return false;
  }
  const trimmed = source.trim();
  if (!trimmed || !isSupportedRealPricingProvider(providerKey)) {
    return false;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return isApprovedProviderPricingUrl(trimmed, providerKey);
  }
  const isProd = options?.isProduction ?? isProductionEnvironment(process.env);
  const registry = resolveActivePricingRegistry(
    isProd,
    options?.trustedPricingRegistry,
  );
  const atIdx = trimmed.indexOf('@');
  const evidenceId = atIdx === -1 ? trimmed : trimmed.slice(0, atIdx).trim();
  const pinnedVersion =
    atIdx === -1 ? null : trimmed.slice(atIdx + 1).trim() || null;
  const record = registry.getByEvidenceId(evidenceId);
  if (!record || record.providerKey !== providerKey) {
    return false;
  }
  if (pinnedVersion !== null && record.evidenceVersion !== pinnedVersion) {
    return false;
  }
  return verifyPricingEvidenceRecordIntegrity(record, {
    nowMs: options?.nowMs,
  }).valid;
}

function parseVerifiedPricingTimestamp(
  raw: string | Date | null | undefined,
  nowMs: number,
): { valid: true; verifiedMs: number } | { valid: false } {
  if (raw === undefined || raw === null) {
    return { valid: false };
  }
  const verifiedMs =
    raw instanceof Date ? raw.getTime() : Date.parse(String(raw).trim());
  if (!Number.isFinite(verifiedMs) || verifiedMs <= 0) {
    return { valid: false };
  }
  if (verifiedMs > nowMs + PRICING_FUTURE_SKEW_MS) {
    return { valid: false };
  }
  return { valid: true, verifiedMs };
}

/**
 * Strictly evaluates model pricing verification and completeness (`P4-002`, `P5-004`, `P6-F2`, `P6R-F2`).
 *
 * Fail-closed rules:
 * - Offline `synthetic` provider retains its explicit test/development-only `verified_free`
 *   exception ONLY when NOT running in production AND `real_user_data_approved !== true`.
 * - ALL real providers MUST carry an explicit `pricing_status` of `'verified'` or `'verified_free'`
 *   backed by valid non-future `pricing_verified_at` AND verified provider-specific trusted
 *   pricing evidence in the controlled registry (binding provider, exact `model_identifier`,
 *   exact rates, official provider pricing URL, SHA-256 digest, effective date, and `approved` status).
 * - Syntactically valid external URLs, official domains on non-pricing paths, invented structured
 *   identifiers, cross-provider/cross-model references, rate mismatches, invalid hashes, and
 *   revoked/pending approvals ALWAYS fail closed.
 * - `'verified'` requires strictly positive finite input & output rates plus freshness (`<= 180`d).
 * - `'verified_free'` requires explicit `0` input, output, reasoning, and cached-input rates plus
 *   approved free-tier registry evidence (never inferred from zero values).
 * - Pricing verification is strictly independent from `real_user_data_approved`.
 */
export function evaluateModelPricing(
  model: PriceableModel,
  nowMsOrOptions: number | EvaluateModelPricingOptions = Date.now(),
): ModelPricingEvaluation {
  const nowMs =
    typeof nowMsOrOptions === 'number'
      ? nowMsOrOptions
      : (nowMsOrOptions.nowMs ?? Date.now());
  const isProd =
    typeof nowMsOrOptions === 'number'
      ? isProductionEnvironment(process.env)
      : (nowMsOrOptions.isProduction ?? isProductionEnvironment(process.env));
  const activeRegistry = resolveActivePricingRegistry(
    isProd,
    typeof nowMsOrOptions === 'number'
      ? undefined
      : nowMsOrOptions.trustedPricingRegistry,
  );

  const invalidEval = (
    status: PricingEvaluationStatus,
    rejectionReason?: TrustedPricingRejectionReason,
  ): ModelPricingEvaluation => ({
    known: false,
    status,
    inputRatePerM: 0,
    outputRatePerM: 0,
    reasoningRatePerM: 0,
    cachedInputRatePerM: 0,
    ...(rejectionReason ? { rejectionReason } : {}),
  });

  if (model.provider_key === 'synthetic') {
    if (isProd) {
      return invalidEval('unknown');
    }
    if (model.real_user_data_approved === true) {
      return invalidEval('incomplete');
    }
    return {
      known: true,
      status: 'verified_free',
      inputRatePerM: 0,
      outputRatePerM: 0,
      reasoningRatePerM: 0,
      cachedInputRatePerM: 0,
    };
  }

  // P5-004: Missing or null pricing_status MUST fail closed — never infer verified from nonzero prices.
  if (model.pricing_status === undefined || model.pricing_status === null) {
    return invalidEval('missing');
  }
  if (
    model.pricing_status === 'unknown' ||
    model.pricing_status === 'incomplete' ||
    model.pricing_status === 'stale'
  ) {
    return invalidEval(model.pricing_status);
  }
  if (
    model.pricing_status !== 'verified' &&
    model.pricing_status !== 'verified_free'
  ) {
    return invalidEval('unknown');
  }

  const validInput =
    typeof model.input_price_per_m_units === 'number' &&
    Number.isFinite(model.input_price_per_m_units) &&
    model.input_price_per_m_units >= 0;
  const validOutput =
    typeof model.output_price_per_m_units === 'number' &&
    Number.isFinite(model.output_price_per_m_units) &&
    model.output_price_per_m_units >= 0;
  if (!validInput || !validOutput) {
    return invalidEval('incomplete');
  }

  if (
    model.reasoning_price_per_m_units !== undefined &&
    model.reasoning_price_per_m_units !== null &&
    (typeof model.reasoning_price_per_m_units !== 'number' ||
      !Number.isFinite(model.reasoning_price_per_m_units) ||
      model.reasoning_price_per_m_units < 0)
  ) {
    return invalidEval('incomplete');
  }

  if (
    model.cached_input_price_per_m_units !== undefined &&
    model.cached_input_price_per_m_units !== null &&
    (typeof model.cached_input_price_per_m_units !== 'number' ||
      !Number.isFinite(model.cached_input_price_per_m_units) ||
      model.cached_input_price_per_m_units < 0)
  ) {
    return invalidEval('incomplete');
  }

  const inputRate = model.input_price_per_m_units;
  const outputRate = model.output_price_per_m_units;

  // P6-F2: Mandatory non-future pricing verification timestamp for BOTH verified_free and verified.
  const parsedTimestamp = parseVerifiedPricingTimestamp(
    model.pricing_verified_at,
    nowMs,
  );
  if (!parsedTimestamp.valid) {
    return invalidEval(
      model.pricing_status === 'verified' ? 'stale' : 'incomplete',
    );
  }

  if (model.pricing_status === 'verified_free') {
    const reasoningRate =
      typeof model.reasoning_price_per_m_units === 'number'
        ? model.reasoning_price_per_m_units
        : 0;
    const cachedRate =
      typeof model.cached_input_price_per_m_units === 'number'
        ? model.cached_input_price_per_m_units
        : 0;
    if (
      inputRate !== 0 ||
      outputRate !== 0 ||
      reasoningRate !== 0 ||
      cachedRate !== 0
    ) {
      return invalidEval('incomplete');
    }
  } else {
    // `pricing_status === 'verified'`: paid model requires strictly positive rates and freshness.
    if (inputRate <= 0 || outputRate <= 0) {
      return invalidEval('incomplete');
    }
    if (nowMs - parsedTimestamp.verifiedMs > PRICING_MAX_AGE_MS) {
      return invalidEval('stale');
    }
  }

  // P6R-F2 & P6R2-F2A/B/C/D: Provider-specific immutable trusted pricing registry verification
  // (exact provider, model, status, lifecycle active, approved official URL or registered evidenceId,
  // evidence-version & digest binding, exact rates, snapshot SHA-256, and 180-day registry freshness).
  const trustedVerification = verifyModelAgainstTrustedPricingRegistry(
    {
      provider_key: model.provider_key,
      model_identifier: model.model_identifier,
      pricing_status: model.pricing_status,
      pricing_source: model.pricing_source,
      pricing_evidence_version: model.pricing_evidence_version,
      pricing_evidence_digest_sha256: model.pricing_evidence_digest_sha256,
      input_price_per_m_units: inputRate,
      output_price_per_m_units: outputRate,
      reasoning_price_per_m_units: model.reasoning_price_per_m_units,
      cached_input_price_per_m_units: model.cached_input_price_per_m_units,
    },
    activeRegistry,
    { nowMs },
  );
  if (!trustedVerification.valid) {
    const failedStatus: PricingEvaluationStatus =
      trustedVerification.reason === 'stale_registry_evidence' ||
      trustedVerification.reason === 'future_registry_timestamp'
        ? 'stale'
        : 'incomplete';
    return invalidEval(failedStatus, trustedVerification.reason);
  }

  if (model.pricing_status === 'verified_free') {
    return {
      known: true,
      status: 'verified_free',
      inputRatePerM: 0,
      outputRatePerM: 0,
      reasoningRatePerM: 0,
      cachedInputRatePerM: 0,
      evidenceId: trustedVerification.record.evidenceId,
      evidenceVersion: trustedVerification.record.evidenceVersion,
      evidenceDigestSha256: trustedVerification.record.evidenceDigestSha256,
      evidenceSnapshotSha256: trustedVerification.record.evidenceSnapshotSha256,
      availabilityStatus: trustedVerification.record.availabilityStatus,
    };
  }

  const effectiveReasoningInput =
    typeof model.reasoning_price_per_m_units === 'number'
      ? model.reasoning_price_per_m_units
      : trustedVerification.record.reasoningPricePerMUnits;
  const reasoningRate =
    typeof effectiveReasoningInput === 'number'
      ? Math.max(effectiveReasoningInput, outputRate)
      : outputRate;
  const effectiveCachedInput =
    typeof model.cached_input_price_per_m_units === 'number'
      ? model.cached_input_price_per_m_units
      : trustedVerification.record.cachedInputPricePerMUnits;
  const cachedRate =
    typeof effectiveCachedInput === 'number' ? effectiveCachedInput : inputRate;

  return {
    known: true,
    status: 'verified',
    inputRatePerM: inputRate,
    outputRatePerM: outputRate,
    reasoningRatePerM: reasoningRate,
    cachedInputRatePerM: cachedRate,
    evidenceId: trustedVerification.record.evidenceId,
    evidenceVersion: trustedVerification.record.evidenceVersion,
    evidenceDigestSha256: trustedVerification.record.evidenceDigestSha256,
    evidenceSnapshotSha256: trustedVerification.record.evidenceSnapshotSha256,
    availabilityStatus: trustedVerification.record.availabilityStatus,
  };
}

export function isModelPricingKnown(
  model: PriceableModel,
  options?: number | EvaluateModelPricingOptions,
): boolean {
  return evaluateModelPricing(model, options).known;
}

export function calculateVerifiedAttemptCostUsd(
  model: PriceableModel,
  usage: {
    inputUnits: number;
    outputUnits: number;
    reasoningUnits?: number;
    cachedInputUnits?: number;
  },
  options?: number | EvaluateModelPricingOptions,
): { known: boolean; costUsd: number } {
  const evalPricing = evaluateModelPricing(model, options);
  if (!evalPricing.known) {
    return { known: false, costUsd: 0 };
  }
  const totalInput = Math.max(0, Math.trunc(usage.inputUnits));
  const cachedInput = Math.min(
    totalInput,
    Math.max(0, Math.trunc(usage.cachedInputUnits ?? 0)),
  );
  const nonCachedInput = totalInput - cachedInput;
  const totalOutput = Math.max(0, Math.trunc(usage.outputUnits));
  const reasoning = Math.min(
    totalOutput,
    Math.max(0, Math.trunc(usage.reasoningUnits ?? 0)),
  );
  const textOutput = totalOutput - reasoning;

  const costUsd = Number(
    (
      (nonCachedInput * evalPricing.inputRatePerM +
        cachedInput * evalPricing.cachedInputRatePerM +
        textOutput * evalPricing.outputRatePerM +
        reasoning * evalPricing.reasoningRatePerM) /
      1_000_000
    ).toFixed(8),
  );
  return { known: true, costUsd };
}

export function estimateWorstCaseUsd(
  model: PriceableModel,
  maxInputUnits: number,
  maxOutputUnits: number,
  options?: number | EvaluateModelPricingOptions,
): number {
  const evalPricing = evaluateModelPricing(model, options);
  if (!evalPricing.known || model.provider_key === 'synthetic') {
    return 0;
  }
  const safeIn = Math.max(0, Math.trunc(maxInputUnits));
  const safeOut = Math.max(0, Math.trunc(maxOutputUnits));
  return Number(
    (
      (safeIn * evalPricing.inputRatePerM +
        safeOut *
          Math.max(evalPricing.outputRatePerM, evalPricing.reasoningRatePerM)) /
      1_000_000
    ).toFixed(8),
  );
}

export interface TelemetryQueryExecutor {
  query<T = unknown>(query: string, parameters?: unknown[]): Promise<T>;
}

/**
 * Enforces `R26` (`1..10000` integer bounds, `<= 5s` cache TTL, safe fallback never unlimited)
 * over `public.system_configurations`, checks per-user 24h AI quotas (`503 AI_BUDGET_EXHAUSTED`),
 * and records content-free telemetry in `public.ai_generations` (`output_hash` only).
 */
@Injectable()
export class QuotaGuardService {
  private readonly logger = new Logger(QuotaGuardService.name);
  private readonly cache = new Map<string, CachedConfigEntry>();
  private budgetCeilingCache: CachedCeilingEntry | null = null;
  private monthlyCeilingCache: CachedCeilingEntry | null = null;
  private readonly isProduction: boolean;
  private readonly trustedPricingRegistry: TrustedPricingRegistry;
  readonly cacheTtlMs: number;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
    @Optional()
    @Inject(MetricsService)
    private readonly metrics?: MetricsService,
    @Optional()
    @Inject(TRUSTED_PRICING_REGISTRY)
    trustedPricingRegistry?: TrustedPricingRegistry,
  ) {
    const configSource = configService ?? process.env;
    this.isProduction = isProductionEnvironment(configSource);
    this.trustedPricingRegistry = resolveActivePricingRegistry(
      this.isProduction,
      trustedPricingRegistry,
    );
    this.cacheTtlMs = Math.min(
      readAiGatewayConfiguration(configSource).quotaCacheTtlMs,
      5_000,
    );
  }

  /** Returns the active pricing evaluation options (production always enforces frozen default registry). */
  getPricingEvaluationOptions(): EvaluateModelPricingOptions {
    return {
      isProduction: this.isProduction,
      trustedPricingRegistry: this.trustedPricingRegistry,
    };
  }

  private async runTx<T>(
    operation: (db: TelemetryQueryExecutor) => Promise<T>,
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

  /**
   * Acquires the canonical transaction-level global financial serialization lock (`P4-003`):
   * 1. `pg_advisory_xact_lock('ai_budget:global')`
   * 2. `private.ai_budget_state ('global') FOR UPDATE`
   *
   * Used consistently by reservation creation, actual settlement, overrun recording,
   * and expired-reservation reconciliation so no transaction interleaving can admit a new
   * reservation against stale financial exposure.
   */
  private async acquireGlobalFinancialLock(
    db: TelemetryQueryExecutor,
  ): Promise<BudgetBreachState> {
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))",
    );
    const rows = await db.query<Array<RawBudgetStateRow>>(
      `SELECT id,
              breached_at,
              breach_reason,
              breach_period_day,
              breach_attempt_key,
              breach_overrun_usd,
              cleared_at,
              cleared_by
         FROM private.ai_budget_state
        WHERE id = 'global'
          FOR UPDATE`,
    );
    const row = Array.isArray(rows) ? rows[0] : undefined;
    return parseBudgetBreachState(row);
  }

  /**
   * Reads durable overrun/ceiling circuit-breaker state from `private.ai_budget_state` (`P5-002`).
   */
  async getBudgetBreachState(
    tx?: TelemetryQueryExecutor,
  ): Promise<BudgetBreachState> {
    const read = async (db: TelemetryQueryExecutor) => {
      const rows = await db.query<Array<RawBudgetStateRow>>(
        `SELECT id,
                breached_at,
                breach_reason,
                breach_period_day,
                breach_attempt_key,
                breach_overrun_usd,
                cleared_at,
                cleared_by
           FROM private.ai_budget_state
          WHERE id = 'global'`,
      );
      return parseBudgetBreachState(Array.isArray(rows) ? rows[0] : undefined);
    };
    return tx ? read(tx) : this.runTx(read);
  }

  /**
   * Explicitly clears an active budget overrun/breach circuit-breaker under owner control (`P5-002`).
   * Refuses to clear while unresolved `billing_unknown` reservations remain unless the operator
   * explicitly passes `allowUnresolvedExposure: true`. Preserves historical breach metadata.
   */
  async clearBudgetBreach(input: {
    clearedBy: string;
    reason: string;
    allowUnresolvedExposure?: boolean;
  }): Promise<BudgetBreachState> {
    const clearedBy = input.clearedBy.trim().slice(0, 128);
    const reason = input.reason.trim().slice(0, 255);
    if (!clearedBy || !reason) {
      fail(
        422,
        'VALIDATION_FAILED',
        'clearedBy and reason are required to clear a financial budget breach.',
        undefined,
        false,
      );
    }
    return this.runTx(async (db) => {
      await this.acquireGlobalFinancialLock(db);
      if (!input.allowUnresolvedExposure) {
        const unresolvedRows = await db.query<Array<{ cnt?: number | string }>>(
          `SELECT COUNT(*)::int AS cnt
             FROM private.ai_budget_reservations
            WHERE status = 'billing_unknown'`,
        );
        const unresolvedCount = Number(
          (Array.isArray(unresolvedRows) ? unresolvedRows[0]?.cnt : 0) ?? 0,
        );
        if (unresolvedCount > 0) {
          fail(
            409,
            'CONFLICT',
            'Cannot clear budget breach while unresolved billing_unknown reservations remain.',
            undefined,
            false,
          );
        }
      }
      const updated = await db.query<
        Array<RawBudgetStateRow> | [Array<RawBudgetStateRow>, number]
      >(
        `UPDATE private.ai_budget_state
            SET cleared_at = clock_timestamp(),
                cleared_by = $1::text,
                updated_at = clock_timestamp()
          WHERE id = 'global'
         RETURNING id, breached_at, breach_reason, breach_period_day, breach_attempt_key, breach_overrun_usd, cleared_at, cleared_by`,
        [clearedBy],
      );
      const row = Array.isArray(updated)
        ? Array.isArray(updated[0])
          ? (updated[0] as RawBudgetStateRow[])[0]
          : (updated[0] as RawBudgetStateRow | undefined)
        : undefined;
      this.logger.warn(
        `AI budget circuit-breaker explicitly cleared by=${clearedBy} reason=${reason}`,
      );
      return parseBudgetBreachState(row);
    });
  }

  /** Clears cached `system_configurations` entries after approved configuration updates (`R26`). */
  invalidateCache(configKey?: string): void {
    if (configKey) {
      this.cache.delete(configKey);
      if (configKey === DAILY_USD_CEILING_CONFIG_KEY) {
        this.budgetCeilingCache = null;
      }
      if (configKey === MONTHLY_USD_CEILING_CONFIG_KEY) {
        this.monthlyCeilingCache = null;
      }
      return;
    }
    this.cache.clear();
    this.budgetCeilingCache = null;
    this.monthlyCeilingCache = null;
  }

  /**
   * Reads `ai_budget.daily_usd_ceiling` from `public.system_configurations` (`C08 §15`, `R37-016`).
   * Never invents an owner-approved monetary ceiling: missing or invalid values return `null` so
   * background generation fails closed while explicitly exempt interactive tasks remain available.
   * Cached for at most `cacheTtlMs` (`<= 5s`).
   */
  async getDailyUsdCeiling(
    tx?: TelemetryQueryExecutor,
  ): Promise<number | null> {
    const now = Date.now();
    if (this.budgetCeilingCache && now < this.budgetCeilingCache.expiresAtMs) {
      return this.budgetCeilingCache.value;
    }

    let resolved: number | null = null;
    try {
      const readCeiling = (db: TelemetryQueryExecutor) =>
        db.query<Array<{ config_value: unknown }>>(
          `SELECT config_value
             FROM public.system_configurations
            WHERE config_key = $1`,
          [DAILY_USD_CEILING_CONFIG_KEY],
        );
      const rows = tx ? await readCeiling(tx) : await this.runTx(readCeiling);
      const raw = Array.isArray(rows) ? rows[0]?.config_value : undefined;
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        resolved = raw;
      }
    } catch {
      resolved = null;
    }

    this.budgetCeilingCache = {
      value: resolved,
      expiresAtMs: now + this.cacheTtlMs,
    };
    this.metrics?.setDailyBudgetCeilingUsd(resolved);
    return resolved;
  }

  /**
   * Queries authoritative UTC daily USD spend combining committed `public.ai_generations`
   * expenditure with ALL unresolved `private.ai_budget_reservations` (`created`, `in_flight`,
   * `billing_unknown` — INCLUDING expired leases so unresolved exposure never vanishes),
   * crash-orphaned settled reservations not yet backed by a matching `public.ai_generations` row,
   * and any positive reservation overrun discrepancy (`R39-REV-001`, `R39-REV-011`).
   */
  async getCurrentDailySpendUsd(tx?: TelemetryQueryExecutor): Promise<number> {
    const runQuery = async (
      executor: TelemetryQueryExecutor,
    ): Promise<number> => {
      const rows = await executor.query<
        Array<{ daily_spend_usd: number | string | null }>
      >(
        `SELECT (
           COALESCE((
             SELECT SUM(cost_usd)
               FROM public.ai_generations
              WHERE created_at >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           ), 0)
           +
           COALESCE((
             SELECT SUM(
               CASE
                 WHEN br.status IN ('created', 'in_flight', 'billing_unknown')
                   THEN br.reserved_usd
                 WHEN br.status IN ('succeeded', 'failed')
                      AND COALESCE(br.settled_at, br.created_at) >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                      AND br.actual_usd > 0
                      AND NOT EXISTS (
                        SELECT 1 FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
                      )
                   THEN br.actual_usd
                 WHEN br.status IN ('succeeded', 'failed')
                      AND COALESCE(br.settled_at, br.created_at) >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                      AND br.actual_usd > 0
                   THEN GREATEST(
                     0,
                     br.actual_usd - COALESCE((
                       SELECT SUM(g.cost_usd) FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
                     ), 0)
                   )
                 ELSE 0
               END
             )
               FROM private.ai_budget_reservations br
              WHERE br.status IN ('created', 'in_flight', 'billing_unknown')
                 OR COALESCE(br.settled_at, br.created_at) >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           ), 0)
         )::double precision AS daily_spend_usd`,
      );
      const raw = Array.isArray(rows) ? rows[0]?.daily_spend_usd : 0;
      const numeric = Number(raw ?? 0);
      const safe = Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
      this.metrics?.setDailyCostBurnUsd(safe);
      return safe;
    };
    if (tx) {
      return runQuery(tx);
    }
    return this.runTx(runQuery);
  }

  /**
   * Evaluates C08 §15 daily spend thresholds (80% warning, 100% critical) for `task` using the
   * explicit `AI_TASK_BUDGET_POLICY` (`P6-F1`).
   * System-budget-gated tasks (background generation jobs and `goal_interpretation`) are throttled
   * when spend reaches 100% of ceiling OR when no valid ceiling is configured; ONLY C08-exempt
   * interactive chat (`mentor_chat`) and quiz grading (`practice_review`) remain available.
   */
  async evaluateDailySpendCeiling(
    task: AiTask,
    tx?: TelemetryQueryExecutor,
  ): Promise<DailySpendEvaluation> {
    const ceilingUsd = await this.getDailyUsdCeiling();
    const isBudgetGated = isSystemBudgetGatedTask(task);

    if (ceilingUsd === null) {
      this.logger.warn(
        `AI daily spend ceiling (${DAILY_USD_CEILING_CONFIG_KEY}) is unconfigured or invalid; task=${task} budgetGatedThrottled=${isBudgetGated}`,
      );
      return {
        status: 'unconfigured',
        dailySpendUsd: 0,
        ceilingUsd: null,
        utilizationRatio: null,
        throttled: isBudgetGated,
      };
    }

    const dailySpendUsd = await this.getCurrentDailySpendUsd(tx);
    const utilizationRatio = dailySpendUsd / ceilingUsd;

    if (utilizationRatio >= DAILY_BUDGET_CRITICAL_RATIO) {
      this.logger.error(
        `AI daily spend ceiling CRITICAL (>=100%): spendUsd=${dailySpendUsd.toFixed(4)} ceilingUsd=${ceilingUsd.toFixed(4)} utilization=${(utilizationRatio * 100).toFixed(1)}% task=${task} budgetGatedThrottled=${isBudgetGated}`,
      );
      return {
        status: 'critical',
        dailySpendUsd,
        ceilingUsd,
        utilizationRatio,
        throttled: isBudgetGated,
      };
    }

    if (utilizationRatio >= DAILY_BUDGET_WARNING_RATIO) {
      this.logger.warn(
        `AI daily spend ceiling WARNING (>=80%): spendUsd=${dailySpendUsd.toFixed(4)} ceilingUsd=${ceilingUsd.toFixed(4)} utilization=${(utilizationRatio * 100).toFixed(1)}% task=${task}`,
      );
      return {
        status: 'warning',
        dailySpendUsd,
        ceilingUsd,
        utilizationRatio,
        throttled: false,
      };
    }

    return {
      status: 'normal',
      dailySpendUsd,
      ceilingUsd,
      utilizationRatio,
      throttled: false,
    };
  }

  /**
   * Reads optional `ai_budget.monthly_usd_ceiling` from `public.system_configurations` (`R38-AI-003`).
   * Never invents a monetary ceiling: returns `null` when absent or invalid.
   */
  async getMonthlyUsdCeiling(): Promise<number | null> {
    const now = Date.now();
    if (
      this.monthlyCeilingCache &&
      now < this.monthlyCeilingCache.expiresAtMs
    ) {
      return this.monthlyCeilingCache.value;
    }

    let resolved: number | null = null;
    try {
      const rows = await this.runTx((db) =>
        db.query<Array<{ config_value: unknown }>>(
          `SELECT config_value
             FROM public.system_configurations
            WHERE config_key = $1`,
          [MONTHLY_USD_CEILING_CONFIG_KEY],
        ),
      );
      const raw = Array.isArray(rows) ? rows[0]?.config_value : undefined;
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        resolved = raw;
      }
    } catch {
      resolved = null;
    }

    this.monthlyCeilingCache = {
      value: resolved,
      expiresAtMs: now + this.cacheTtlMs,
    };
    return resolved;
  }

  /**
   * Queries authoritative UTC monthly USD spend combining committed `public.ai_generations`
   * expenditure with ALL unresolved `private.ai_budget_reservations` (`created`, `in_flight`,
   * `billing_unknown` — INCLUDING expired leases), crash-orphaned settled reservations, and
   * any positive reservation overrun discrepancy (`R39-REV-001`, `R39-REV-011`).
   */
  async getCurrentMonthlySpendUsd(
    tx?: TelemetryQueryExecutor,
  ): Promise<number> {
    const runQuery = async (
      executor: TelemetryQueryExecutor,
    ): Promise<number> => {
      const rows = await executor.query<
        Array<{ monthly_spend_usd: number | string | null }>
      >(
        `SELECT (
           COALESCE((
             SELECT SUM(cost_usd)
               FROM public.ai_generations
              WHERE created_at >= date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           ), 0)
           +
           COALESCE((
             SELECT SUM(
               CASE
                 WHEN br.status IN ('created', 'in_flight', 'billing_unknown')
                   THEN br.reserved_usd
                 WHEN br.status IN ('succeeded', 'failed')
                      AND COALESCE(br.settled_at, br.created_at) >= date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                      AND br.actual_usd > 0
                      AND NOT EXISTS (
                        SELECT 1 FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
                      )
                   THEN br.actual_usd
                 WHEN br.status IN ('succeeded', 'failed')
                      AND COALESCE(br.settled_at, br.created_at) >= date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                      AND br.actual_usd > 0
                   THEN GREATEST(
                     0,
                     br.actual_usd - COALESCE((
                       SELECT SUM(g.cost_usd) FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
                     ), 0)
                   )
                 ELSE 0
               END
             )
               FROM private.ai_budget_reservations br
              WHERE br.status IN ('created', 'in_flight', 'billing_unknown')
                 OR COALESCE(br.settled_at, br.created_at) >= date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           ), 0)
         )::double precision AS monthly_spend_usd`,
      );
      const raw = Array.isArray(rows) ? rows[0]?.monthly_spend_usd : 0;
      const numeric = Number(raw ?? 0);
      return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
    };
    if (tx) {
      return runQuery(tx);
    }
    return this.runTx(runQuery);
  }

  /**
   * Evaluates optional monthly USD spend thresholds when `ai_budget.monthly_usd_ceiling` is configured.
   */
  async evaluateMonthlySpendCeiling(
    task: AiTask,
    tx?: TelemetryQueryExecutor,
  ): Promise<MonthlySpendEvaluation> {
    const ceilingUsd = await this.getMonthlyUsdCeiling();
    const isBudgetGated = isSystemBudgetGatedTask(task);

    if (ceilingUsd === null) {
      return {
        status: 'unconfigured',
        monthlySpendUsd: 0,
        ceilingUsd: null,
        utilizationRatio: null,
        throttled: false,
      };
    }

    const monthlySpendUsd = await this.getCurrentMonthlySpendUsd(tx);
    const utilizationRatio = monthlySpendUsd / ceilingUsd;

    if (utilizationRatio >= DAILY_BUDGET_CRITICAL_RATIO) {
      this.logger.error(
        `AI monthly spend ceiling CRITICAL (>=100%): spendUsd=${monthlySpendUsd.toFixed(4)} ceilingUsd=${ceilingUsd.toFixed(4)} utilization=${(utilizationRatio * 100).toFixed(1)}% task=${task} budgetGatedThrottled=${isBudgetGated}`,
      );
      return {
        status: 'critical',
        monthlySpendUsd,
        ceilingUsd,
        utilizationRatio,
        throttled: isBudgetGated,
      };
    }

    if (utilizationRatio >= DAILY_BUDGET_WARNING_RATIO) {
      this.logger.warn(
        `AI monthly spend ceiling WARNING (>=80%): spendUsd=${monthlySpendUsd.toFixed(4)} ceilingUsd=${ceilingUsd.toFixed(4)} utilization=${(utilizationRatio * 100).toFixed(1)}% task=${task}`,
      );
      return {
        status: 'warning',
        monthlySpendUsd,
        ceilingUsd,
        utilizationRatio,
        throttled: false,
      };
    }

    return {
      status: 'normal',
      monthlySpendUsd,
      ceilingUsd,
      utilizationRatio,
      throttled: false,
    };
  }

  /**
   * Non-mutating readiness diagnostic indicating whether an owner-approved daily USD ceiling
   * is configured in `public.system_configurations` (`R38-AI-001`).
   */
  async getBudgetReadinessStatus(): Promise<{
    dailyCeilingConfigured: boolean;
    monthlyCeilingConfigured: boolean;
  }> {
    const [daily, monthly] = await Promise.all([
      this.getDailyUsdCeiling(),
      this.getMonthlyUsdCeiling(),
    ]);
    return {
      dailyCeilingConfigured: daily !== null,
      monthlyCeilingConfigured: monthly !== null,
    };
  }

  /**
   * Reads a bounded integer setting from `public.system_configurations` (`R26`).
   * Rejects strings, `null`, booleans, floats, and out-of-range integers -> returns safe default.
   */
  async getBoundedConfigInteger(configKey: string): Promise<number> {
    const spec = SYSTEM_CONFIG_SPECS[configKey] ?? {
      defaultValue: 5,
      min: R26_MIN_OPERATIONAL_LIMIT,
      max: R26_MAX_OPERATIONAL_LIMIT,
    };

    const now = Date.now();
    const cached = this.cache.get(configKey);
    if (cached && now < cached.expiresAtMs) {
      return cached.value;
    }

    let resolved = spec.defaultValue;
    try {
      const rows = await this.runTx((db) =>
        db.query<Array<{ config_value: unknown }>>(
          `SELECT config_value
             FROM public.system_configurations
            WHERE config_key = $1`,
          [configKey],
        ),
      );
      const raw = Array.isArray(rows) ? rows[0]?.config_value : undefined;
      if (
        typeof raw === 'number' &&
        Number.isInteger(raw) &&
        raw >= spec.min &&
        raw <= spec.max
      ) {
        resolved = raw;
      }
    } catch {
      resolved = spec.defaultValue;
    }

    this.cache.set(configKey, {
      value: resolved,
      expiresAtMs: now + this.cacheTtlMs,
    });
    return resolved;
  }

  /**
   * Atomically serializes 24h rolling quota admission for `(userId, task)` using a canonicalized
   * per-user/task transaction advisory lock (`($1::uuid)::text`). When `existingRequestId` is
   * supplied, verifies in SQL that an owned, active `'preparing'` `public.ai_requests` row already
   * exists for `(id, userId, task)` before skipping a new reservation; unpersisted, foreign, or
   * already-completed (`'succeeded'`) UUIDs NEVER bypass quota reservation.
   * Returns both `reservationId` (set only when this call created a new sync reservation row) and
   * `telemetryRequestId` (the verified persisted `public.ai_requests.id` safe for FK binding, or `null`).
   * Throws `503 AI_BUDGET_EXHAUSTED` when exceeded (`PRD` §47: existing reads stay unaffected).
   */
  async reserveUserQuota(
    userId: string,
    task: AiTask,
    language: UiLanguage | null = null,
    existingRequestId: string | null = null,
    featureKey?: FeatureKey | null,
    httpRequestId?: string | null,
  ): Promise<{
    reservationId: string | null;
    telemetryRequestId: string | null;
  }> {
    const normalizedUserId = userId.trim().toLowerCase();
    const normalizedExistingId =
      typeof existingRequestId === 'string' &&
      UUID_PATTERN.test(existingRequestId.trim())
        ? existingRequestId.trim().toLowerCase()
        : null;
    const resolvedFeatureKey: FeatureKey =
      featureKey ?? TASK_TO_FEATURE_KEY[task];
    const effectiveHttpRequestId = httpRequestId ?? getCurrentRequestId();
    const normalizedHttpRequestId =
      typeof effectiveHttpRequestId === 'string' &&
      UUID_PATTERN.test(effectiveHttpRequestId.trim())
        ? effectiveHttpRequestId.trim().toLowerCase()
        : null;

    const configKey = TASK_TO_QUOTA_KEY[task];
    const limit = await this.getBoundedConfigInteger(configKey);

    return this.runTx(async (db) => {
      if (isSystemBudgetGatedTask(task)) {
        // Race-safe global budget serialization for all system-budget-gated admissions (`R38-AI-003`, `R39-REV-001`, `P6-F1`).
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))",
        );
        await db.query(
          "SELECT id FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE",
        );
      }

      const dailySpendEval = await this.evaluateDailySpendCeiling(task, db);
      if (dailySpendEval.throttled) {
        fail(
          503,
          'AI_BUDGET_EXHAUSTED',
          'AI capacity is temporarily unavailable. Existing data remains accessible.',
          undefined,
          true,
        );
      }

      const monthlySpendEval = await this.evaluateMonthlySpendCeiling(task, db);
      if (monthlySpendEval.throttled) {
        fail(
          503,
          'AI_BUDGET_EXHAUSTED',
          'AI capacity is temporarily unavailable. Existing data remains accessible.',
          undefined,
          true,
        );
      }

      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('ai_quota:' || ($1::uuid)::text || ':' || $2, 0))",
        [normalizedUserId, task],
      );

      let verifiedExistingId: string | null = null;
      if (normalizedExistingId !== null) {
        const existingRows = await db.query<Array<{ id?: string }>>(
          `SELECT id
             FROM public.ai_requests
            WHERE id = $1
              AND user_id = $2
              AND task = $3::public.ai_task
              AND status = 'preparing'
              AND created_at > clock_timestamp() - interval '24 hours'
            LIMIT 1`,
          [normalizedExistingId, normalizedUserId, task],
        );
        if (Array.isArray(existingRows) && existingRows.length > 0) {
          verifiedExistingId = normalizedExistingId;
        }
      }

      const rows = await db.query<Array<{ used_count: number | string }>>(
        `SELECT count(*)::int AS used_count
           FROM public.ai_requests
          WHERE user_id = $1
            AND task = $2::public.ai_task
            AND status <> 'failed'
            AND created_at > clock_timestamp() - interval '24 hours'
            AND ($3::uuid IS NULL OR id <> $3::uuid)`,
        [normalizedUserId, task, verifiedExistingId],
      );
      const usedCount = Number(
        Array.isArray(rows) ? (rows[0]?.used_count ?? 0) : 0,
      );
      if (Number.isFinite(usedCount) && usedCount >= limit) {
        fail(
          503,
          'AI_BUDGET_EXHAUSTED',
          'AI capacity is temporarily unavailable. Existing data remains accessible.',
          undefined,
          true,
        );
      }

      if (verifiedExistingId !== null) {
        return {
          reservationId: null,
          telemetryRequestId: verifiedExistingId,
        };
      }

      const inserted = await db.query<Array<{ id: string }>>(
        `INSERT INTO public.ai_requests (
           user_id,
           task,
           feature_key,
           is_async,
           status,
           language,
           http_request_id,
           started_at
         )
         VALUES (
           $1,
           $2::public.ai_task,
           $3::public.feature_key,
           false,
           'preparing'::public.job_status,
           $4::public.ui_language,
           $5::uuid,
           clock_timestamp()
         )
         RETURNING id`,
        [
          normalizedUserId,
          task,
          resolvedFeatureKey,
          language,
          normalizedHttpRequestId,
        ],
      );
      const reservationId = Array.isArray(inserted)
        ? (inserted[0]?.id ?? null)
        : null;
      return {
        reservationId,
        telemetryRequestId: reservationId,
      };
    });
  }

  /**
   * Refreshes `locked_at` on an active synchronous quota reservation row (`is_async = false`,
   * `status = 'preparing'`) so multi-fallback invocations stay alive past the reaper lease window.
   */
  async touchQuotaReservation(reservationId: string | null): Promise<void> {
    if (!reservationId || !UUID_PATTERN.test(reservationId)) {
      return;
    }
    await this.runTx(async (tx) => {
      await tx.query(
        `UPDATE public.ai_requests
            SET locked_at = clock_timestamp()
          WHERE id = $1
            AND is_async = false
            AND status = 'preparing'`,
        [reservationId],
      );
    });
  }

  /**
   * Marks a synchronous quota reservation row `'succeeded'` after validated gateway completion.
   * Throws `503 AI_SERVICE_ERROR` if 0 rows matched (e.g. reaped before completion) so enclosing
   * `finalizeGenerationSuccess` rolls back `public.ai_generations` telemetry atomically.
   */
  async completeQuotaReservation(
    reservationId: string | null,
    tx?: TelemetryQueryExecutor,
    usage?: SyncRequestUsageUpdate | null,
  ): Promise<void> {
    if (!reservationId || !UUID_PATTERN.test(reservationId)) {
      return;
    }
    const runUpdate = async (
      executor: TelemetryQueryExecutor,
    ): Promise<void> => {
      const normalizedModelId =
        typeof usage?.modelId === 'string' &&
        UUID_PATTERN.test(usage.modelId.trim())
          ? usage.modelId.trim()
          : null;
      const normalizedPromptId =
        typeof usage?.promptVersionId === 'string' &&
        UUID_PATTERN.test(usage.promptVersionId.trim())
          ? usage.promptVersionId.trim()
          : null;
      const updated = await executor.query<unknown>(
        `UPDATE public.ai_requests
            SET status = 'succeeded',
                feature_key = COALESCE($2::public.feature_key, feature_key),
                provider_key = COALESCE($3, provider_key),
                model_id = COALESCE($4::uuid, model_id),
                prompt_version_id = COALESCE($5::uuid, prompt_version_id),
                fallback_used = COALESCE($6, fallback_used),
                input_units = COALESCE($7, input_units),
                output_units = COALESCE($8, output_units),
                latency_ms = COALESCE($9, latency_ms),
                validation_status = COALESCE($10::public.ai_validation_status, validation_status),
                finished_at = clock_timestamp()
          WHERE id = $1
            AND is_async = false
            AND status = 'preparing'
         RETURNING id`,
        [
          reservationId,
          usage?.featureKey ?? null,
          usage?.providerKey ?? null,
          normalizedModelId,
          normalizedPromptId,
          typeof usage?.fallbackUsed === 'boolean' ? usage.fallbackUsed : null,
          typeof usage?.inputUnits === 'number'
            ? Math.max(0, Math.trunc(usage.inputUnits))
            : null,
          typeof usage?.outputUnits === 'number'
            ? Math.max(0, Math.trunc(usage.outputUnits))
            : null,
          typeof usage?.latencyMs === 'number'
            ? Math.max(0, Math.trunc(usage.latencyMs))
            : null,
          usage?.validationStatus ?? null,
        ],
      );
      if (extractUpdatedRowCount(updated) === 0) {
        fail(
          503,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
          undefined,
          true,
        );
      }
    };
    if (tx) {
      await runUpdate(tx);
      return;
    }
    await this.runTx(runUpdate);
  }

  /** Marks a synchronous quota reservation row `'failed'` so failed calls stop counting toward 24h quota,
   * while preserving billable usage telemetry if a provider call incurred token spend (`R38-AI-002`/`R38-AI-003`). */
  async failQuotaReservation(
    reservationId: string | null,
    errorCode = 'AI_GENERATION_FAILED',
    tx?: TelemetryQueryExecutor,
    usage?: SyncRequestUsageUpdate | null,
  ): Promise<void> {
    if (!reservationId || !UUID_PATTERN.test(reservationId)) {
      return;
    }
    const runUpdate = async (
      executor: TelemetryQueryExecutor,
    ): Promise<void> => {
      const normalizedModelId =
        typeof usage?.modelId === 'string' &&
        UUID_PATTERN.test(usage.modelId.trim())
          ? usage.modelId.trim()
          : null;
      const normalizedPromptId =
        typeof usage?.promptVersionId === 'string' &&
        UUID_PATTERN.test(usage.promptVersionId.trim())
          ? usage.promptVersionId.trim()
          : null;
      await executor.query(
        `UPDATE public.ai_requests
            SET status = 'failed',
                error_code = $2,
                error_message = 'AI request failed before completion',
                retryable = false,
                feature_key = COALESCE($3::public.feature_key, feature_key),
                provider_key = COALESCE($4, provider_key),
                model_id = COALESCE($5::uuid, model_id),
                prompt_version_id = COALESCE($6::uuid, prompt_version_id),
                fallback_used = COALESCE($7, fallback_used),
                input_units = COALESCE($8, input_units),
                output_units = COALESCE($9, output_units),
                latency_ms = COALESCE($10, latency_ms),
                validation_status = COALESCE($11::public.ai_validation_status, validation_status),
                finished_at = clock_timestamp()
          WHERE id = $1
            AND is_async = false
            AND status = 'preparing'`,
        [
          reservationId,
          errorCode,
          usage?.featureKey ?? null,
          usage?.providerKey ?? null,
          normalizedModelId,
          normalizedPromptId,
          typeof usage?.fallbackUsed === 'boolean' ? usage.fallbackUsed : null,
          typeof usage?.inputUnits === 'number'
            ? Math.max(0, Math.trunc(usage.inputUnits))
            : null,
          typeof usage?.outputUnits === 'number'
            ? Math.max(0, Math.trunc(usage.outputUnits))
            : null,
          typeof usage?.latencyMs === 'number'
            ? Math.max(0, Math.trunc(usage.latencyMs))
            : null,
          usage?.validationStatus ?? null,
        ],
      );
    };
    if (tx) {
      await runUpdate(tx);
      return;
    }
    await this.runTx(runUpdate);
  }

  /**
   * Atomically persists optional `public.ai_generations` telemetry, settles any matching
   * `private.ai_budget_reservations` row, and completes the synchronous quota reservation row
   * in ONE database transaction so a crash cannot lose settled expenditure or double count (`R39-REV-001`).
   */
  async finalizeGenerationSuccess(
    telemetry: GenerationTelemetryInput | null,
    reservationId: string | null,
    budgetSettlement?: BudgetSettlementRequest | null,
  ): Promise<string | null> {
    const hasReservation = Boolean(
      reservationId && UUID_PATTERN.test(reservationId),
    );
    if (!telemetry && !hasReservation && !budgetSettlement) {
      return null;
    }
    return this.runTx(async (tx) => {
      if (budgetSettlement) {
        // Acquire global financial lock FIRST in consistent lock order (`P4-003`) before any
        // telemetry/settlement writes so concurrent admissions never see stale exposure.
        await this.acquireGlobalFinancialLock(tx);
      }
      const generationId = telemetry
        ? await this.recordGenerationTelemetry(telemetry, tx)
        : null;
      if (budgetSettlement) {
        await this.settleAttemptBudget(budgetSettlement, tx, {
          lockHeld: true,
        });
      }
      if (hasReservation) {
        const usageUpdate: SyncRequestUsageUpdate | null = telemetry
          ? {
              featureKey:
                telemetry.featureKey ?? TASK_TO_FEATURE_KEY[telemetry.task],
              providerKey: telemetry.providerKey,
              modelId: telemetry.modelId,
              promptVersionId: telemetry.promptVersionId,
              fallbackUsed: telemetry.fallbackUsed,
              inputUnits: telemetry.inputUnits,
              outputUnits: telemetry.outputUnits,
              latencyMs: telemetry.latencyMs,
              validationStatus: telemetry.validationStatus,
            }
          : null;
        await this.completeQuotaReservation(reservationId, tx, usageUpdate);
      }
      if (this.metrics) {
        await this.refreshOperationalBudgetMetrics(tx).catch(() => undefined);
      }
      return generationId;
    });
  }

  /**
   * Atomically persists optional failed-validation telemetry, settles any matching
   * `private.ai_budget_reservations` row, and marks the synchronous quota reservation row
   * `'failed'` in ONE database transaction (`R39-REV-001`, `P4-003`).
   */
  async finalizeGenerationFailure(
    telemetry: GenerationTelemetryInput | null,
    reservationId: string | null,
    errorCode = 'AI_GENERATION_FAILED',
    budgetSettlement?: BudgetSettlementRequest | null,
  ): Promise<void> {
    const hasReservation = Boolean(
      reservationId && UUID_PATTERN.test(reservationId),
    );
    if (!telemetry && !hasReservation && !budgetSettlement) {
      return;
    }
    await this.runTx(async (tx) => {
      if (budgetSettlement) {
        await this.acquireGlobalFinancialLock(tx);
      }
      if (telemetry) {
        await this.recordGenerationTelemetry(telemetry, tx);
      }
      if (budgetSettlement) {
        await this.settleAttemptBudget(budgetSettlement, tx, {
          lockHeld: true,
        });
      }
      if (hasReservation) {
        const usageUpdate: SyncRequestUsageUpdate | null = telemetry
          ? {
              featureKey:
                telemetry.featureKey ?? TASK_TO_FEATURE_KEY[telemetry.task],
              providerKey: telemetry.providerKey,
              modelId: telemetry.modelId,
              promptVersionId: telemetry.promptVersionId,
              fallbackUsed: telemetry.fallbackUsed,
              inputUnits: telemetry.inputUnits,
              outputUnits: telemetry.outputUnits,
              latencyMs: telemetry.latencyMs,
              validationStatus: telemetry.validationStatus,
            }
          : null;
        await this.failQuotaReservation(
          reservationId,
          errorCode,
          tx,
          usageUpdate,
        );
      }
      if (this.metrics) {
        await this.refreshOperationalBudgetMetrics(tx).catch(() => undefined);
      }
    });
  }

  /**
   * Atomically persists an intermediate failed billable attempt's `public.ai_generations` row
   * AND settles its `private.ai_budget_reservations` row in a single database transaction (`R39-REV-001`, `P4-003`).
   */
  async recordFailedBillableAttempt(
    telemetry: GenerationTelemetryInput,
    budgetSettlement?: BudgetSettlementRequest | null,
  ): Promise<string | null> {
    return this.runTx(async (tx) => {
      if (budgetSettlement) {
        await this.acquireGlobalFinancialLock(tx);
      }
      const generationId = await this.recordGenerationTelemetry(telemetry, tx);
      if (budgetSettlement) {
        await this.settleAttemptBudget(budgetSettlement, tx, {
          lockHeld: true,
        });
      }
      if (this.metrics) {
        await this.refreshOperationalBudgetMetrics(tx).catch(() => undefined);
      }
      return generationId;
    });
  }

  /**
   * Inserts a permanent content-free telemetry record into `public.ai_generations`
   * storing SHA-256 `output_hash`, idempotent `attempt_key` (`ON CONFLICT DO NOTHING`),
   * explicit `pricing_known`, and unit counts while letting DB triggers compute `total_units`/`cost_usd`.
   */
  async recordGenerationTelemetry(
    input: GenerationTelemetryInput,
    tx?: TelemetryQueryExecutor,
  ): Promise<string | null> {
    const normalizedRequestId =
      typeof input.requestId === 'string' &&
      UUID_PATTERN.test(input.requestId.trim())
        ? input.requestId.trim()
        : null;
    const normalizedAttemptKey =
      typeof input.attemptKey === 'string' && input.attemptKey.trim().length > 0
        ? input.attemptKey.trim().slice(0, 255)
        : null;
    const pricingKnown = input.pricingKnown !== false;
    const outputHash = createHash('sha256')
      .update(JSON.stringify(input.output ?? null), 'utf8')
      .digest('hex');

    const runInsert = async (
      executor: TelemetryQueryExecutor,
    ): Promise<string | null> => {
      const rows = await executor.query<Array<{ id: string }>>(
        `INSERT INTO public.ai_generations (
           request_id,
           task,
           provider_key,
           model_id,
           prompt_version_id,
           output_schema_id,
           validation_status,
           fallback_used,
           language,
           input_units,
           output_units,
           latency_ms,
           output_hash,
           attempt_key,
           pricing_known
         )
         VALUES (
           $1,
           $2::public.ai_task,
           $3,
           $4,
           $5,
           $6,
           $7::public.ai_validation_status,
           $8,
           $9::public.ui_language,
           $10,
           $11,
           $12,
           $13,
           $14,
           $15
         )
         ON CONFLICT (attempt_key) WHERE attempt_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [
          normalizedRequestId,
          input.task,
          input.providerKey,
          input.modelId,
          input.promptVersionId,
          input.outputSchemaId,
          input.validationStatus,
          input.fallbackUsed,
          input.language,
          Math.max(0, Math.trunc(input.inputUnits)),
          Math.max(0, Math.trunc(input.outputUnits)),
          Math.max(0, Math.trunc(input.latencyMs)),
          outputHash,
          normalizedAttemptKey,
          pricingKnown,
        ],
      );
      if (Array.isArray(rows) && rows[0]?.id) {
        return rows[0].id;
      }
      if (normalizedAttemptKey !== null) {
        const existing = await executor.query<Array<{ id: string }>>(
          `SELECT id FROM public.ai_generations WHERE attempt_key = $1 LIMIT 1`,
          [normalizedAttemptKey],
        );
        return Array.isArray(existing) ? (existing[0]?.id ?? null) : null;
      }
      return null;
    };

    if (tx) {
      return runInsert(tx);
    }
    return this.runTx(runInsert);
  }

  /**
   * Atomically and idempotently transitions expired `'created'`/`'in_flight'` reservations to
   * `'billing_unknown'` while preserving `reserved_usd`, recording `reconciled_at` and
   * `reconciliation_reason = 'lease_expired_outcome_unknown'`, and refreshing operational gauges
   * (`R39-REV-011`). Expired reservations NEVER silently vanish from daily/monthly spend.
   */
  async reconcileExpiredReservations(
    tx?: TelemetryQueryExecutor,
    options?: { lockHeld?: boolean },
  ): Promise<ReconcileExpiredReservationsResult> {
    const runReconcile = async (
      executor: TelemetryQueryExecutor,
    ): Promise<ReconcileExpiredReservationsResult> => {
      if (!options?.lockHeld) {
        await this.acquireGlobalFinancialLock(executor);
      }
      const rows = await executor.query<
        Array<{
          id?: string;
          attempt_key?: string;
          reserved_usd?: number | string | null;
        }>
      >(
        `SELECT id, attempt_key, reserved_usd
           FROM private.reconcile_expired_ai_budget_reservations()`,
      );
      const transitioned = Array.isArray(rows)
        ? rows.filter((r) => typeof r?.attempt_key === 'string')
        : [];
      const attemptKeys = transitioned.map((r) => String(r.attempt_key));
      const retainedUsd = Number(
        transitioned
          .reduce((sum, r) => {
            const val = Number(r.reserved_usd ?? 0);
            return sum + (Number.isFinite(val) && val > 0 ? val : 0);
          }, 0)
          .toFixed(8),
      );
      if (transitioned.length > 0) {
        this.metrics?.recordAiBudgetReconciliation(
          'lease_expired_outcome_unknown',
          transitioned.length,
        );
        this.logger.warn(
          `Reconciled ${transitioned.length} expired in_flight AI budget reservation(s) -> billing_unknown (retainedUsd=${retainedUsd.toFixed(6)})`,
        );
      }
      if (this.metrics && !tx) {
        await this.refreshOperationalBudgetMetrics(executor).catch(
          () => undefined,
        );
      }
      return {
        transitionedCount: transitioned.length,
        retainedUsd,
        attemptKeys,
      };
    };
    if (tx) {
      return runReconcile(tx);
    }
    return this.runTx(runReconcile);
  }

  /**
   * Atomically reserves conservative worst-case USD budget in `private.ai_budget_reservations`
   * under row-level `private.ai_budget_state ('global') FOR UPDATE` + advisory lock BEFORE
   * invoking an external AI provider (`R39-REV-001`, `R39-REV-011`).
   *
   * - Never allows unknown-priced real provider models to bypass background ceilings as `$0`.
   * - Atomically reconciles expired `in_flight` reservations -> `billing_unknown` under lock.
   * - Separates logical job identity (`logical_job_id`) from provider-attempt identity (`attempt_key`):
   *   blocks unsafe duplicate paid dispatch whenever the same logical job already has an
   *   unresolved (`created`/`in_flight`/`billing_unknown`) or `succeeded` reservation.
   * - Enforces both daily and optional monthly hard caps across concurrent requests/workers.
   */
  async reserveAttemptBudget(
    input: BudgetReservationRequest,
  ): Promise<BudgetReservationResult> {
    const attemptKey = input.attemptKey.trim().slice(0, 255);
    const pricingOptions = this.getPricingEvaluationOptions();
    const pricingEval = evaluateModelPricing(input.model, pricingOptions);
    const pricingKnown = pricingEval.known;
    const reservedUsd = estimateWorstCaseUsd(
      input.model,
      input.maxInputUnits,
      input.maxOutputUnits,
      pricingOptions,
    );
    const isBudgetGatedTask = isSystemBudgetGatedTask(input.task);

    // P4-002 & P5-004: NEVER authorize a $0 reservation or paid provider call for ANY real provider
    // model with unknown, missing, incomplete, or stale pricing (applies to both background AND
    // interactive tasks; C08 interactive budget-exemption applies only to models with verified pricing).
    if (!pricingKnown) {
      this.metrics?.recordAiUnknownPricingEvent(input.task, 'blocked');
      this.logger.error(
        `Blocked AI attempt with unverified model pricing (status=${pricingEval.status}, task=${input.task}, provider=${input.model.provider_key}, modelId=${input.model.id})`,
      );
      fail(
        503,
        'AI_BUDGET_EXHAUSTED',
        'AI capacity is temporarily unavailable. Existing data remains accessible.',
        undefined,
        true,
      );
    }

    // P5-002B: Real paid provider requests MUST carry a finite, positive, defensible pre-dispatch
    // token & USD upper bound. Fail closed if bounds cannot be computed reliably.
    const isPaidModel =
      input.model.provider_key !== 'synthetic' &&
      pricingEval.status === 'verified';
    const isVerifiedFreeModel =
      pricingKnown && pricingEval.status === 'verified_free';
    if (
      isPaidModel &&
      (!Number.isSafeInteger(input.maxInputUnits) ||
        input.maxInputUnits <= 0 ||
        !Number.isSafeInteger(input.maxOutputUnits) ||
        input.maxOutputUnits <= 0 ||
        !Number.isFinite(reservedUsd) ||
        reservedUsd <= 0)
    ) {
      this.logger.error(
        `Blocked paid AI attempt with unbounded or non-positive reservation estimate (task=${input.task}, provider=${input.model.provider_key}, maxIn=${input.maxInputUnits}, maxOut=${input.maxOutputUnits}, reservedUsd=${reservedUsd})`,
      );
      fail(
        503,
        'AI_BUDGET_EXHAUSTED',
        'AI capacity is temporarily unavailable. Existing data remains accessible.',
        undefined,
        true,
      );
    }

    const normalizedRequestId =
      typeof input.requestId === 'string' &&
      UUID_PATTERN.test(input.requestId.trim())
        ? input.requestId.trim()
        : null;
    const normalizedLogicalJobId =
      typeof input.logicalJobId === 'string' &&
      UUID_PATTERN.test(input.logicalJobId.trim())
        ? input.logicalJobId.trim()
        : normalizedRequestId;
    const normalizedUserId =
      typeof input.userId === 'string' && UUID_PATTERN.test(input.userId.trim())
        ? input.userId.trim()
        : null;
    const normalizedModelId =
      typeof input.model.id === 'string' &&
      UUID_PATTERN.test(input.model.id.trim())
        ? input.model.id.trim()
        : null;
    const leaseSeconds = Math.max(
      15,
      Math.min(600, Math.ceil(Math.max(1_000, input.timeoutMs) / 1_000) + 30),
    );

    const dailyCeiling = await this.getDailyUsdCeiling();
    const monthlyCeiling = await this.getMonthlyUsdCeiling();

    const mapReservationStatus = (
      status?: string,
    ): BudgetReservationOutcome => {
      if (status === 'created' || status === 'in_flight') {
        return 'existing_in_flight';
      }
      if (status === 'succeeded') {
        return 'already_succeeded';
      }
      if (status === 'failed') {
        return 'already_failed';
      }
      if (status === 'billing_unknown') {
        return 'already_billing_unknown';
      }
      return 'conflict';
    };

    return this.runTx(async (db) => {
      const budgetState = await this.acquireGlobalFinancialLock(db);

      // P5-002D & P6R-F1: Reason-aware persistent financial safety circuit-breaker.
      // - `daily_ceiling_only` (`breach_reason = 'daily_ceiling_exceeded_after_settlement'`,
      //   `breach_overrun_usd = 0`, no contradictory metadata): blocks system-budget-gated tasks
      //   while preserving C08 §15 interactive exemptions (`mentor_chat`, `practice_review`).
      // - `reservation_overrun` (`actual_cost_exceeded_reservation`): blocks ALL paid dispatches.
      // - `unknown_or_contradictory`: fails closed for ALL paid dispatches with content-free telemetry.
      if (isPaidModel) {
        const breachDecision = evaluateBudgetBreachForTask(
          budgetState,
          input.task,
        );
        if (!breachDecision.allowed) {
          if (breachDecision.classification === 'unknown_or_contradictory') {
            this.metrics?.recordAiBudgetReconciliation(
              'breach_state_unclassified_fail_closed',
            );
            this.logger.error(
              `Blocked paid AI attempt due to unclassified/contradictory budget breach state (classification=${breachDecision.classification}, reason=${budgetState.breachReason ?? 'missing'}, contradictions=${budgetState.contradictionReasons.join(',') || 'unknown_reason'}, overrunUsd=${budgetState.breachOverrunUsd.toFixed(6)}, task=${input.task})`,
            );
          } else {
            this.logger.error(
              `Blocked paid AI attempt due to active budget circuit-breaker (classification=${breachDecision.classification}, decision=${breachDecision.reason}, reason=${budgetState.breachReason ?? 'unknown'}, breachAttempt=${budgetState.breachAttemptKey ?? 'unknown'}, overrunUsd=${budgetState.breachOverrunUsd.toFixed(6)}, task=${input.task})`,
            );
          }
          fail(
            503,
            'AI_BUDGET_EXHAUSTED',
            'AI capacity is temporarily unavailable. Existing data remains accessible.',
            undefined,
            true,
          );
        }
      }

      // Durably transition any expired in_flight/created leases to billing_unknown under lock
      // before checking logical-job safety and remaining daily/monthly capacity (`R39-REV-011`, `P4-003`).
      await this.reconcileExpiredReservations(db, { lockHeld: true }).catch(
        () => undefined,
      );

      // Safe retry gate (`R39-REV-011`): a logical job with an existing in-flight, unresolved
      // billing_unknown, or already-succeeded provider attempt MUST NOT authorize a duplicate
      // paid provider call — even under a new worker retry attempt_key.
      // When `allowFreeFallbackAfterBillingUnknown === true` AND the current candidate is
      // strictly `$0` `verified_free`, a prior `billing_unknown` row is preserved untouched while
      // still blocking any `created`, `in_flight`, or `succeeded` duplicate attempt.
      if (normalizedLogicalJobId !== null) {
        const allowFreeAfterUnknown =
          input.allowFreeFallbackAfterBillingUnknown === true &&
          isVerifiedFreeModel;
        const logicalRows = await db.query<
          Array<{
            attempt_key?: string;
            status?: string;
            reserved_usd?: number | string | null;
            pricing_known?: boolean;
          }>
        >(
          allowFreeAfterUnknown
            ? `SELECT attempt_key, status, reserved_usd, pricing_known
                 FROM private.ai_budget_reservations
                WHERE logical_job_id = $1::uuid
                  AND status IN ('created', 'in_flight', 'succeeded')
                ORDER BY created_at DESC
                LIMIT 1`
            : `SELECT attempt_key, status, reserved_usd, pricing_known
                 FROM private.ai_budget_reservations
                WHERE logical_job_id = $1::uuid
                  AND status IN ('created', 'in_flight', 'billing_unknown', 'succeeded')
                ORDER BY created_at DESC
                LIMIT 1`,
          [normalizedLogicalJobId],
        );
        const prior = Array.isArray(logicalRows) ? logicalRows[0] : undefined;
        if (prior && typeof prior.status === 'string') {
          const priorReserved = Number(prior.reserved_usd ?? reservedUsd);
          return {
            outcome: mapReservationStatus(prior.status),
            attemptKey,
            reservedUsd:
              Number.isFinite(priorReserved) && priorReserved >= 0
                ? priorReserved
                : reservedUsd,
            pricingKnown:
              typeof prior.pricing_known === 'boolean'
                ? prior.pricing_known
                : pricingKnown,
            logicalJobBlocked: prior.attempt_key !== attemptKey,
          };
        }
      }

      if (isBudgetGatedTask) {
        if (dailyCeiling === null) {
          fail(
            503,
            'AI_BUDGET_EXHAUSTED',
            'AI capacity is temporarily unavailable. Existing data remains accessible.',
            undefined,
            true,
          );
        }
        const dailySpendUsd = await this.getCurrentDailySpendUsd(db);
        if (
          dailySpendUsd >= dailyCeiling ||
          dailySpendUsd + reservedUsd > dailyCeiling
        ) {
          this.logger.error(
            `AI daily budget reservation rejected: spend+reserved=${(dailySpendUsd + reservedUsd).toFixed(6)} ceiling=${dailyCeiling.toFixed(6)} task=${input.task}`,
          );
          fail(
            503,
            'AI_BUDGET_EXHAUSTED',
            'AI capacity is temporarily unavailable. Existing data remains accessible.',
            undefined,
            true,
          );
        }
        if (monthlyCeiling !== null) {
          const monthlySpendUsd = await this.getCurrentMonthlySpendUsd(db);
          if (
            monthlySpendUsd >= monthlyCeiling ||
            monthlySpendUsd + reservedUsd > monthlyCeiling
          ) {
            this.logger.error(
              `AI monthly budget reservation rejected: spend+reserved=${(monthlySpendUsd + reservedUsd).toFixed(6)} ceiling=${monthlyCeiling.toFixed(6)} task=${input.task}`,
            );
            fail(
              503,
              'AI_BUDGET_EXHAUSTED',
              'AI capacity is temporarily unavailable. Existing data remains accessible.',
              undefined,
              true,
            );
          }
        }
      }

      const inserted = await db.query<Array<{ id?: string }>>(
        `INSERT INTO private.ai_budget_reservations (
           attempt_key,
           logical_job_id,
           request_id,
           user_id,
           task,
           provider_key,
           model_id,
           status,
           reserved_usd,
           pricing_known,
           expires_at
         )
         VALUES (
           $1,
           $2::uuid,
           $3::uuid,
           $4::uuid,
           $5::public.ai_task,
           $6,
           $7::uuid,
           'in_flight',
           $8,
           $9,
           clock_timestamp() + ($10 * interval '1 second')
         )
         ON CONFLICT (attempt_key) DO NOTHING
         RETURNING id`,
        [
          attemptKey,
          normalizedLogicalJobId,
          normalizedRequestId,
          normalizedUserId,
          input.task,
          input.model.provider_key,
          normalizedModelId,
          reservedUsd,
          pricingKnown,
          leaseSeconds,
        ],
      );

      if (extractUpdatedRowCount(inserted) === 0) {
        const existingRows = await db.query<
          Array<{
            status?: string;
            reserved_usd?: number | string | null;
            pricing_known?: boolean;
          }>
        >(
          `SELECT status, reserved_usd, pricing_known
             FROM private.ai_budget_reservations
            WHERE attempt_key = $1
            LIMIT 1`,
          [attemptKey],
        );
        const existing = Array.isArray(existingRows)
          ? existingRows[0]
          : undefined;
        const outcome = mapReservationStatus(existing?.status);
        const existingReserved = Number(existing?.reserved_usd ?? reservedUsd);
        return {
          outcome,
          attemptKey,
          reservedUsd:
            Number.isFinite(existingReserved) && existingReserved >= 0
              ? existingReserved
              : reservedUsd,
          pricingKnown:
            typeof existing?.pricing_known === 'boolean'
              ? existing.pricing_known
              : pricingKnown,
        };
      }

      if (this.metrics) {
        await this.refreshOperationalBudgetMetrics(db).catch(() => undefined);
      }

      return { outcome: 'created', attemptKey, reservedUsd, pricingKnown };
    });
  }

  /**
   * Settles a durable `private.ai_budget_reservations` row under the shared global financial
   * serialization lock (`P4-003`) using a strict monotonic & idempotent state machine (`P4-004`).
   *
   * State transitions:
   * - `created` / `in_flight` -> `succeeded` | `failed` | `billing_unknown` (allowed)
   * - `billing_unknown` -> `billing_unknown` (idempotent no-op)
   * - `billing_unknown` -> `succeeded` | `failed` (ONLY with `allowReconciliation: true` + verified pricing)
   * - `succeeded` | `failed` -> identical settlement (idempotent no-op)
   * - `succeeded` | `failed` -> different/stale settlement -> REJECTED (`409 CONFLICT`),
   *   except `failed` -> `succeeded` when `allowReconciliation: true`.
   */
  async settleAttemptBudget(
    input: BudgetSettlementRequest,
    tx?: TelemetryQueryExecutor,
    options?: { lockHeld?: boolean },
  ): Promise<void> {
    const attemptKey = input.attemptKey.trim().slice(0, 255);
    if (!attemptKey) {
      fail(
        503,
        'AI_SERVICE_ERROR',
        'AI service encountered an error. Please try again later.',
        undefined,
        false,
      );
    }
    const pricingKnown = input.pricingKnown !== false;
    const effectiveStatus: 'succeeded' | 'failed' | 'billing_unknown' =
      !pricingKnown ? 'billing_unknown' : input.status;
    const effectiveReason =
      input.reconciliationReason ??
      (!pricingKnown
        ? 'unknown_model_pricing'
        : effectiveStatus === 'billing_unknown'
          ? 'billing_outcome_unknown'
          : null);

    const inputUnits =
      typeof input.inputUnits === 'number' &&
      Number.isFinite(input.inputUnits) &&
      input.inputUnits >= 0
        ? Math.trunc(input.inputUnits)
        : 0;
    const outputUnits =
      typeof input.outputUnits === 'number' &&
      Number.isFinite(input.outputUnits) &&
      input.outputUnits >= 0
        ? Math.trunc(input.outputUnits)
        : 0;

    let actualUsd = 0;
    if (effectiveStatus !== 'billing_unknown') {
      if (input.actualUsd !== undefined) {
        if (
          typeof input.actualUsd !== 'number' ||
          !Number.isFinite(input.actualUsd) ||
          input.actualUsd < 0
        ) {
          this.metrics?.recordAiBillingPersistenceFailure('invalid_settlement');
          fail(
            503,
            'AI_SERVICE_ERROR',
            'AI service encountered an error. Please try again later.',
            undefined,
            false,
          );
        }
        actualUsd = Number(input.actualUsd.toFixed(8));
      } else if (
        effectiveStatus === 'succeeded' &&
        pricingKnown &&
        (inputUnits > 0 || outputUnits > 0)
      ) {
        this.metrics?.recordAiBillingPersistenceFailure('missing_actual_usd');
        fail(
          503,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
          undefined,
          false,
        );
      }
    }

    const runUpdate = async (
      executor: TelemetryQueryExecutor,
    ): Promise<void> => {
      if (!options?.lockHeld) {
        await this.acquireGlobalFinancialLock(executor);
      }

      const existingRows = await executor.query<
        Array<{
          id?: string;
          status?: string;
          reserved_usd?: number | string | null;
          actual_usd?: number | string | null;
          overrun_usd?: number | string | null;
          input_units?: number | string | null;
          output_units?: number | string | null;
          pricing_known?: boolean;
        }>
      >(
        `SELECT id, status, reserved_usd, actual_usd, overrun_usd, input_units, output_units, pricing_known
           FROM private.ai_budget_reservations
          WHERE attempt_key = $1
            FOR UPDATE`,
        [attemptKey],
      );
      const existing =
        Array.isArray(existingRows) &&
        existingRows[0] &&
        typeof existingRows[0].status === 'string'
          ? existingRows[0]
          : undefined;

      let expectedPriorStatus: string | null = null;
      if (existing) {
        const curStatus = existing.status!;
        const curActual = Number(existing.actual_usd ?? 0);
        const curInput = Number(existing.input_units ?? 0);
        const curOutput = Number(existing.output_units ?? 0);
        const curPricing =
          typeof existing.pricing_known === 'boolean'
            ? existing.pricing_known
            : true;

        if (curStatus === 'succeeded' || curStatus === 'failed') {
          const isIdentical =
            curStatus === effectiveStatus &&
            Math.abs(curActual - actualUsd) < 1e-8 &&
            curInput === inputUnits &&
            curOutput === outputUnits &&
            curPricing === pricingKnown;
          if (isIdentical) {
            // Idempotent duplicate settlement: preserve original record without mutating or double-counting (`P4-004`).
            return;
          }
          if (!(
            curStatus === 'failed' &&
            effectiveStatus === 'succeeded' &&
            input.allowReconciliation === true &&
            pricingKnown
          )) {
            this.metrics?.recordAiBillingPersistenceFailure(
              'stale_settlement_rejected',
            );
            this.logger.warn(
              `Rejected conflicting/stale settlement transition for attemptKey=${attemptKey}: existingStatus=${curStatus} requestedStatus=${effectiveStatus}`,
            );
            fail(
              409,
              'CONFLICT',
              'Conflicting or stale financial settlement rejected.',
              undefined,
              false,
            );
          }
          expectedPriorStatus = curStatus;
        } else if (curStatus === 'billing_unknown') {
          if (effectiveStatus === 'billing_unknown') {
            // Idempotent repeated billing_unknown: retain original reserved exposure & reason (`P4-004`).
            return;
          }
          if (input.allowReconciliation !== true || !pricingKnown) {
            this.metrics?.recordAiBillingPersistenceFailure(
              'unverified_reconciliation_rejected',
            );
            this.logger.warn(
              `Rejected unverified settlement from billing_unknown for attemptKey=${attemptKey}: requestedStatus=${effectiveStatus}`,
            );
            fail(
              409,
              'CONFLICT',
              'Explicit verified reconciliation is required to settle a billing_unknown reservation.',
              undefined,
              false,
            );
          }
          expectedPriorStatus = 'billing_unknown';
        } else if (curStatus === 'created' || curStatus === 'in_flight') {
          expectedPriorStatus = curStatus;
        } else {
          fail(
            409,
            'CONFLICT',
            'Unsupported reservation state transition.',
            undefined,
            false,
          );
        }
      }

      const updated = await executor.query<
        Array<{
          id?: string;
          reserved_usd?: number | string | null;
          actual_usd?: number | string | null;
          overrun_usd?: number | string | null;
        }>
      >(
        `UPDATE private.ai_budget_reservations
            SET status = $2::text,
                actual_usd = CASE WHEN $2::text = 'billing_unknown' THEN 0::numeric ELSE $3::numeric END,
                overrun_usd = CASE
                  WHEN $2::text = 'billing_unknown' THEN 0::numeric
                  ELSE GREATEST(0::numeric, $3::numeric - reserved_usd)
                END,
                input_units = $4::integer,
                output_units = $5::integer,
                pricing_known = $6::boolean,
                settled_at = CASE WHEN $2::text = 'billing_unknown' THEN NULL ELSE clock_timestamp() END,
                reconciled_at = CASE
                  WHEN $2::text = 'billing_unknown' OR $3::numeric > reserved_usd OR $8::text = 'billing_unknown'
                    THEN COALESCE(reconciled_at, clock_timestamp())
                  ELSE reconciled_at
                END,
                reconciliation_reason = CASE
                  WHEN $2::text <> 'billing_unknown' AND $3::numeric > reserved_usd
                    THEN 'actual_cost_exceeded_reservation'
                  WHEN $7::text IS NOT NULL
                    THEN $7::text
                  ELSE reconciliation_reason
                END,
                updated_at = clock_timestamp()
          WHERE attempt_key = $1::text
            AND (
              ($8::text IS NOT NULL AND status = $8::text)
              OR ($8::text IS NULL AND status IN ('created', 'in_flight'))
            )
         RETURNING id, reserved_usd, actual_usd, overrun_usd`,
        [
          attemptKey,
          effectiveStatus,
          actualUsd,
          inputUnits,
          outputUnits,
          pricingKnown,
          effectiveReason,
          expectedPriorStatus,
        ],
      );
      if (extractUpdatedRowCount(updated) === 0) {
        this.metrics?.recordAiBillingPersistenceFailure('missing_reservation');
        fail(
          503,
          'AI_SERVICE_ERROR',
          'AI service encountered an error. Please try again later.',
          undefined,
          false,
        );
      }

      const returnedRow = Array.isArray(updated)
        ? Array.isArray(updated[0])
          ? (updated[0] as Array<Record<string, unknown>>)[0]
          : (updated[0] as Record<string, unknown> | undefined)
        : undefined;
      const overrunUsd = Number(returnedRow?.overrun_usd ?? 0);
      const reservedUsd = Number(returnedRow?.reserved_usd ?? 0);
      if (
        effectiveStatus !== 'billing_unknown' &&
        Number.isFinite(overrunUsd) &&
        overrunUsd > 0
      ) {
        this.metrics?.recordAiBudgetOverrun(
          input.task ?? 'unknown',
          input.providerKey ?? 'unknown',
          overrunUsd,
        );
        this.logger.error(
          `CRITICAL AI BUDGET RESERVATION OVERRUN: attemptKey=${attemptKey} reservedUsd=${reservedUsd.toFixed(6)} actualUsd=${actualUsd.toFixed(6)} overrunUsd=${overrunUsd.toFixed(6)} task=${input.task ?? 'unknown'} provider=${input.providerKey ?? 'unknown'}`,
        );
        // P5-002D & P6R-F1: Atomically trip or escalate durable hard overrun circuit-breaker under
        // the held global financial lock. A reservation overrun ALWAYS takes precedence over any
        // prior daily-ceiling-only breach and records the overrun attempt/amount cleanly.
        await executor.query(
          `UPDATE private.ai_budget_state
              SET breached_at = CASE
                    WHEN breached_at IS NOT NULL AND cleared_at IS NULL
                      THEN breached_at
                    ELSE clock_timestamp()
                  END,
                  breach_reason = 'actual_cost_exceeded_reservation',
                  breach_period_day = CASE
                    WHEN breached_at IS NOT NULL AND cleared_at IS NULL AND breach_period_day IS NOT NULL
                      THEN breach_period_day
                    ELSE (clock_timestamp() AT TIME ZONE 'UTC')::date
                  END,
                  breach_attempt_key = CASE
                    WHEN breached_at IS NOT NULL
                         AND cleared_at IS NULL
                         AND breach_reason = 'actual_cost_exceeded_reservation'
                         AND breach_attempt_key IS NOT NULL
                      THEN breach_attempt_key
                    ELSE $1::text
                  END,
                  breach_overrun_usd = CASE
                    WHEN breached_at IS NOT NULL
                         AND cleared_at IS NULL
                         AND breach_reason = 'actual_cost_exceeded_reservation'
                      THEN GREATEST(breach_overrun_usd, $2::numeric)
                    ELSE $2::numeric
                  END,
                  cleared_at = NULL,
                  cleared_by = NULL,
                  updated_at = clock_timestamp()
            WHERE id = 'global'`,
          [attemptKey, overrunUsd],
        );
      } else if (effectiveStatus === 'billing_unknown') {
        this.metrics?.recordAiBudgetReconciliation(
          effectiveReason ?? 'billing_outcome_unknown',
        );
      }

      // P6-F1 & P6R-F1: C08 §15 explicitly permits exempt interactive chat (`mentor_chat`) and
      // quiz grading (`practice_review`) at/above 100% daily spend ceiling. Only record a
      // `daily_ceiling_exceeded_after_settlement` breach (with `breach_overrun_usd = 0`) for
      // system-budget-gated tasks when NO unresolved breach is already active; never overwrite or
      // downgrade an unresolved `actual_cost_exceeded_reservation` or existing active breach.
      const isExemptInteractiveSettlement =
        input.task !== undefined && isInteractiveBudgetExemptTask(input.task);
      const hadReservationOverrun =
        effectiveStatus !== 'billing_unknown' &&
        Number.isFinite(overrunUsd) &&
        overrunUsd > 0;
      if (
        !hadReservationOverrun &&
        effectiveStatus !== 'billing_unknown' &&
        actualUsd > 0 &&
        !isExemptInteractiveSettlement
      ) {
        const dailyCeiling = await this.getDailyUsdCeiling(executor);
        if (dailyCeiling !== null) {
          const postSpendUsd = await this.getCurrentDailySpendUsd(executor);
          if (postSpendUsd > dailyCeiling) {
            this.logger.error(
              `CRITICAL AI DAILY BUDGET CEILING BREACHED AFTER SETTLEMENT: spendUsd=${postSpendUsd.toFixed(6)} ceilingUsd=${dailyCeiling.toFixed(6)} attemptKey=${attemptKey}`,
            );
            await executor.query(
              `UPDATE private.ai_budget_state
                  SET breached_at = clock_timestamp(),
                      breach_reason = 'daily_ceiling_exceeded_after_settlement',
                      breach_period_day = (clock_timestamp() AT TIME ZONE 'UTC')::date,
                      breach_attempt_key = $1::text,
                      breach_overrun_usd = 0::numeric,
                      cleared_at = NULL,
                      cleared_by = NULL,
                      updated_at = clock_timestamp()
                WHERE id = 'global'
                  AND (breached_at IS NULL OR cleared_at IS NOT NULL)`,
              [attemptKey],
            );
          }
        }
      }

      if (this.metrics && !tx) {
        await this.refreshOperationalBudgetMetrics(executor).catch(
          () => undefined,
        );
      }
    };

    if (tx) {
      await runUpdate(tx);
      return;
    }
    await this.runTx(runUpdate);
  }

  /**
   * Refreshes CURRENT operational budget & reconciliation gauges (`acm_ai_daily_cost_burn_usd`,
   * `acm_ai_daily_budget_ceiling_usd`, `acm_ai_pending_reserved_usd`,
   * `acm_ai_unknown_pricing_generations`) strictly from authoritative current UTC day state
   * (`R39-REV-004`, `R39-REV-006`). Historical admin date-range queries NEVER call this with
   * historical aggregates or overwrite these gauges.
   */
  async refreshOperationalBudgetMetrics(tx?: TelemetryQueryExecutor): Promise<{
    dailySpendUsd: number;
    dailyCeilingUsd: number | null;
    pendingReservedUsd: number;
    unknownPricingGenerations: number;
  }> {
    const runRead = async (executor: TelemetryQueryExecutor) => {
      const dailyCeilingUsd = await this.getDailyUsdCeiling(executor);
      const dailySpendUsd = await this.getCurrentDailySpendUsd(executor);
      const rows = await executor.query<
        Array<{
          pending_reserved_usd?: number | string | null;
          unknown_pricing_generations?: number | string | null;
        }>
      >(
        `SELECT
           COALESCE((
             SELECT SUM(reserved_usd)
               FROM private.ai_budget_reservations
              WHERE status IN ('created', 'in_flight', 'billing_unknown')
           ), 0)::double precision AS pending_reserved_usd,
           (
             COALESCE((
               SELECT COUNT(*)::int
                 FROM public.ai_generations
                WHERE created_at >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                  AND pricing_known = false
             ), 0)
             +
             COALESCE((
               SELECT COUNT(*)::int
                 FROM private.ai_budget_reservations br
                WHERE br.created_at >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
                  AND br.status IN ('created', 'in_flight', 'billing_unknown')
                  AND br.pricing_known = false
                  AND NOT EXISTS (
                    SELECT 1 FROM public.ai_generations g WHERE g.attempt_key = br.attempt_key
                  )
             ), 0)
           )::int AS unknown_pricing_generations`,
      );
      const row = Array.isArray(rows) ? rows[0] : undefined;
      const pendingReservedUsd = Number(row?.pending_reserved_usd ?? 0);
      const unknownPricingGenerations = Number(
        row?.unknown_pricing_generations ?? 0,
      );
      const safePending =
        Number.isFinite(pendingReservedUsd) && pendingReservedUsd >= 0
          ? pendingReservedUsd
          : 0;
      const safeUnknown =
        Number.isFinite(unknownPricingGenerations) &&
        unknownPricingGenerations >= 0
          ? Math.trunc(unknownPricingGenerations)
          : 0;
      this.metrics?.setPendingReservedUsd(safePending);
      this.metrics?.setUnknownPricingGenerations(safeUnknown);
      return {
        dailySpendUsd,
        dailyCeilingUsd,
        pendingReservedUsd: safePending,
        unknownPricingGenerations: safeUnknown,
      };
    };
    if (tx) {
      return runRead(tx);
    }
    return this.runTx(runRead);
  }
}
