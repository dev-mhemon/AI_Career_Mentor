'use client';

import { useEffect, useRef, useState } from 'react';
import {
  acceptRoadmapMerge,
  rejectRoadmapMerge,
  type AcceptRoadmapMergeResultDTO,
  type CareerLevel,
  type ItemPriority,
  type MergeOp,
  type MergeOperationDTO,
  type MergeOrigin,
  type MergeProposalDTO,
  type MergeStatus,
  type RejectRoadmapMergeResultDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type MappedError,
} from '@/lib/api/error-mapper';
import {
  formatNumber,
  useI18n,
  type Locale,
  type MessageKey,
  type TranslateFn,
} from '@/lib/i18n';
import { AIFeedbackComponent } from '@/components/feedback/ai-feedback-component';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/components/ui/cn';
import {
  CheckCircleIcon,
  CloseIcon,
  MinusIcon,
  WarningIcon,
} from '@/components/ui/icons';

export type RoadmapDiffViewerProps = {
  accessToken: string;
  roadmapId: string;
  merge: MergeProposalDTO;
  currentVersionNo: number;
  roadmapGeneratorEnabled?: boolean;
  /** When false (e.g., archived roadmap), hides Accept/Reject controls while keeping diff inspectable. */
  canMutate?: boolean;
  /** When true, omits the outer card shell and redundant summary header for inline accordion embedding. */
  embedded?: boolean;
  /** Optional parent-owned Accept executor so tab switches never drop completion refreshes. */
  acceptMergeAction?: (input: {
    base_version_no: number;
    acknowledge_large_expansion: boolean;
    idempotencyKey: string;
  }) => Promise<AcceptRoadmapMergeResultDTO>;
  /** Optional parent-owned Reject executor so tab switches never drop completion refreshes. */
  rejectMergeAction?: () => Promise<RejectRoadmapMergeResultDTO>;
  /** Optional parent-tracked submitting state scoped to this merge.id. */
  externalSubmittingAction?: 'accept' | 'reject' | null;
  /** Optional parent-persisted Accept/Reject error scoped to this (roadmapId, mergeId). */
  externalError?: MappedError | null;
  /** Optional callback to clear parent-persisted error (e.g. when acknowledging expansion). */
  onClearExternalError?: () => void;
  onAccepted?: (result: AcceptRoadmapMergeResultDTO) => void;
  onRejected?: (result: RejectRoadmapMergeResultDTO) => void;
  onReloadRequested?: () => void;
  onClose?: () => void;
};

const LEVEL_LABEL_KEYS: Record<CareerLevel, `roadmap.levels.${CareerLevel}`> = {
  junior: 'roadmap.levels.junior',
  mid: 'roadmap.levels.mid',
  senior: 'roadmap.levels.senior',
};

const ORIGIN_META: Record<
  MergeOrigin,
  { labelKey: `roadmap.mergeOrigins.${MergeOrigin}`; badgeClass: string }
> = {
  user_request: {
    labelKey: 'roadmap.mergeOrigins.user_request',
    badgeClass:
      'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/80 dark:bg-teal-950/50 dark:text-teal-200',
  },
  level_change: {
    labelKey: 'roadmap.mergeOrigins.level_change',
    badgeClass:
      'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-200',
  },
  ai_proposal: {
    labelKey: 'roadmap.mergeOrigins.ai_proposal',
    badgeClass:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200',
  },
};

const STATUS_META: Record<
  MergeStatus,
  { labelKey: `roadmap.mergeStatuses.${MergeStatus}`; badgeClass: string }
> = {
  proposed: {
    labelKey: 'roadmap.mergeStatuses.proposed',
    badgeClass:
      'border-feedback-info-border bg-feedback-info-background text-feedback-info-text',
  },
  accepted: {
    labelKey: 'roadmap.mergeStatuses.accepted',
    badgeClass:
      'border-feedback-success-border bg-feedback-success-background text-feedback-success-text',
  },
  rejected: {
    labelKey: 'roadmap.mergeStatuses.rejected',
    badgeClass:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  undone: {
    labelKey: 'roadmap.mergeStatuses.undone',
    badgeClass:
      'border-feedback-warning-border bg-feedback-warning-background text-feedback-warning-text',
  },
  superseded: {
    labelKey: 'roadmap.mergeStatuses.superseded',
    badgeClass:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
  },
};

const PRIORITY_LABEL_KEYS: Record<
  ItemPriority,
  `roadmap.priorities.${ItemPriority}`
> = {
  core: 'roadmap.priorities.core',
  supporting: 'roadmap.priorities.supporting',
  optional: 'roadmap.priorities.optional',
};

const OP_META: Record<
  MergeOp,
  {
    labelKey: `roadmap.mergeOps.${MergeOp}`;
    rowClass: string;
    badgeClass: string;
  }
> = {
  add_topic: {
    labelKey: 'roadmap.mergeOps.add_topic',
    rowClass:
      'border-emerald-200/90 bg-emerald-50/40 dark:border-emerald-900/70 dark:bg-emerald-950/20',
    badgeClass:
      'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  update_topic: {
    labelKey: 'roadmap.mergeOps.update_topic',
    rowClass:
      'border-sky-200/90 bg-sky-50/40 dark:border-sky-900/70 dark:bg-sky-950/20',
    badgeClass:
      'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200',
  },
  reprioritize: {
    labelKey: 'roadmap.mergeOps.reprioritize',
    rowClass:
      'border-indigo-200/90 bg-indigo-50/40 dark:border-indigo-900/70 dark:bg-indigo-950/20',
    badgeClass:
      'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200',
  },
  reclassify: {
    labelKey: 'roadmap.mergeOps.reclassify',
    rowClass:
      'border-amber-200/90 bg-amber-50/40 dark:border-amber-900/70 dark:bg-amber-950/20',
    badgeClass:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  },
  retire_topic: {
    labelKey: 'roadmap.mergeOps.retire_topic',
    rowClass:
      'border-rose-200/90 bg-rose-50/40 dark:border-rose-900/70 dark:bg-rose-950/20',
    badgeClass:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  },
};

function generateIdempotencyKey(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000'.replace(/[08]/g, (c) =>
    (
      Number(c) ^
      (Math.floor(Math.random() * 16) & (15 >> (Number(c) / 4)))
    ).toString(16),
  );
}

function OpIcon({ op }: { op: MergeOp }) {
  if (op === 'add_topic') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="block h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      >
        <path d="M3.5 8h9" />
        <path d="M8 3.5v9" />
      </svg>
    );
  }
  if (op === 'retire_topic') {
    return (
      <MinusIcon className="block h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    );
  }
  if (op === 'reprioritize') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="block h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      >
        <path d="M8 12.5v-9" />
        <path d="M4 7.5 8 3.5l4 4" />
      </svg>
    );
  }
  if (op === 'reclassify') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="block h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      >
        <path d="m10.5 2.5 3 2.5-3 2.5" />
        <path d="M13.5 5H2.5" />
        <path d="m5.5 13.5-3-2.5 3-2.5" />
        <path d="M2.5 11h11" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="block h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      <path d="M8 13.5h5.5" />
      <path d="M11 2.75a1.5 1.5 0 0 1 2.12 2.12L5 13l-2.5.65.65-2.5L11 2.75Z" />
    </svg>
  );
}

const GAP_LABEL_KEYS: Record<string, MessageKey> = {
  existing: 'roadmap.gaps.existing',
  transferable: 'roadmap.gaps.transferable',
  refresh: 'roadmap.gaps.refresh',
  strengthen: 'roadmap.gaps.strengthen',
  missing: 'roadmap.gaps.missing',
};

function formatOperationMetadata(
  op: MergeOperationDTO,
  locale: Locale,
  t: TranslateFn,
): string[] {
  const notes: string[] = [];
  const payload = op.payload ?? {};
  if (typeof payload.phase_no === 'number' && Number.isFinite(payload.phase_no)) {
    notes.push(
      t('roadmap.common.phaseLabel', {
        phaseNo: formatNumber(payload.phase_no, locale, { useGrouping: false }),
      }),
    );
  }
  if (typeof payload.gap_type === 'string' && payload.gap_type.trim()) {
    const rawGap = payload.gap_type.trim();
    const gapKey = Object.prototype.hasOwnProperty.call(GAP_LABEL_KEYS, rawGap)
      ? GAP_LABEL_KEYS[rawGap]
      : undefined;
    notes.push(
      t('roadmap.diff.metaClassification', {
        classification: gapKey ? t(gapKey) : rawGap,
      }),
    );
  }
  if (
    typeof payload.required_depth === 'string' &&
    payload.required_depth.trim()
  ) {
    notes.push(
      t('roadmap.common.depthPrefix', {
        depth: payload.required_depth.trim(),
      }),
    );
  }
  if (
    typeof payload.estimated_effort_hours === 'number' &&
    Number.isFinite(payload.estimated_effort_hours)
  ) {
    notes.push(
      t('roadmap.diff.metaHoursGuidance', {
        hours: formatNumber(payload.estimated_effort_hours, locale),
      }),
    );
  }
  return notes;
}

/**
 * Component 17 `RoadmapDiffViewer` (`C09` §2.4 / Screen 15):
 * Visual diff inspector for `MergeProposalDTO` (`EP-R10`) with explicit operation
 * indicators (`+ Added`, `~ Updated`, `↑ Reprioritized`, `⇄ Reclassified`, `- Retired`),
 * soft-size expansion acknowledgement (`EP-R11`), Daily Plan impact preview,
 * and Accept / Reject actions.
 */
export function RoadmapDiffViewer({
  accessToken,
  roadmapId,
  merge,
  currentVersionNo,
  roadmapGeneratorEnabled = true,
  canMutate = true,
  embedded = false,
  acceptMergeAction,
  rejectMergeAction,
  externalSubmittingAction = null,
  externalError = null,
  onClearExternalError,
  onAccepted,
  onRejected,
  onReloadRequested,
  onClose,
}: RoadmapDiffViewerProps) {
  const { locale, messages, t } = useI18n();
  const scopeKey = `${roadmapId}:${merge.id}:${merge.status}`;
  const scopeRef = useRef(scopeKey);
  const mountedRef = useRef(true);

  const [ackState, setAckState] = useState<{
    scope: string;
    checked: boolean;
  }>({ scope: scopeKey, checked: false });
  const [submittingState, setSubmittingState] = useState<{
    mergeId: string;
    action: 'accept' | 'reject';
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    scope: string;
    error: ApiErrorSource;
  } | null>(null);

  useEffect(() => {
    scopeRef.current = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const ackLargeExpansion = ackState.scope === scopeKey && ackState.checked;
  const actionError =
    externalError ??
    (errorState && errorState.scope === scopeKey
      ? resolveApiError(errorState.error, { locale, messages })
      : null);
  const submitting: 'accept' | 'reject' | null =
    externalSubmittingAction ??
    (submittingState && submittingState.mergeId === merge.id
      ? submittingState.action
      : null);

  const isPending = merge.status === 'proposed' && canMutate;
  const requiresLargeAck = Boolean(merge.size_impact.materially_large);
  const isStaleBase =
    isPending && merge.base_version_no !== currentVersionNo;

  const acceptDisabled =
    !isPending ||
    isStaleBase ||
    !roadmapGeneratorEnabled ||
    submitting !== null ||
    (requiresLargeAck && !ackLargeExpansion);

  const rejectDisabled = !isPending || submitting !== null;

  const originMeta = ORIGIN_META[merge.origin] ?? ORIGIN_META.user_request;
  const statusMeta = STATUS_META[merge.status] ?? STATUS_META.proposed;

  const delta =
    typeof merge.size_impact.delta === 'number'
      ? merge.size_impact.delta
      : merge.size_impact.active_topics_after -
        merge.size_impact.active_topics_before;
  const deltaLabel =
    delta > 0 ? `+${formatNumber(delta, locale)}` : formatNumber(delta, locale);

  const handleAccept = async () => {
    if (acceptDisabled) {
      return;
    }
    const callScope = scopeKey;
    const targetMergeId = merge.id;
    const idempotencyKey = generateIdempotencyKey();
    const ack = requiresLargeAck ? ackLargeExpansion : false;
    setSubmittingState({ mergeId: targetMergeId, action: 'accept' });
    setErrorState(null);
    onClearExternalError?.();
    try {
      const result = acceptMergeAction
        ? await acceptMergeAction({
            base_version_no: merge.base_version_no,
            acknowledge_large_expansion: ack,
            idempotencyKey,
          })
        : await acceptRoadmapMerge(
            accessToken,
            roadmapId,
            targetMergeId,
            {
              base_version_no: merge.base_version_no,
              acknowledge_large_expansion: ack,
            },
            idempotencyKey,
            currentVersionNo,
          );
      if (mountedRef.current) {
        setSubmittingState((prev) =>
          prev?.mergeId === targetMergeId ? null : prev,
        );
      }
      if (!acceptMergeAction) {
        onAccepted?.(result);
      }
    } catch (error) {
      if (!mountedRef.current || scopeRef.current !== callScope) {
        if (mountedRef.current) {
          setSubmittingState((prev) =>
            prev?.mergeId === targetMergeId ? null : prev,
          );
        }
        return;
      }
      setSubmittingState((prev) =>
        prev?.mergeId === targetMergeId ? null : prev,
      );
      setErrorState({ scope: callScope, error: rawApiError(error) });
    }
  };

  const handleReject = async () => {
    if (rejectDisabled) {
      return;
    }
    const callScope = scopeKey;
    const targetMergeId = merge.id;
    setSubmittingState({ mergeId: targetMergeId, action: 'reject' });
    setErrorState(null);
    onClearExternalError?.();
    try {
      const result = rejectMergeAction
        ? await rejectMergeAction()
        : await rejectRoadmapMerge(accessToken, roadmapId, targetMergeId);
      if (mountedRef.current) {
        setSubmittingState((prev) =>
          prev?.mergeId === targetMergeId ? null : prev,
        );
      }
      if (!rejectMergeAction) {
        onRejected?.(result);
      }
    } catch (error) {
      if (!mountedRef.current || scopeRef.current !== callScope) {
        if (mountedRef.current) {
          setSubmittingState((prev) =>
            prev?.mergeId === targetMergeId ? null : prev,
          );
        }
        return;
      }
      setSubmittingState((prev) =>
        prev?.mergeId === targetMergeId ? null : prev,
      );
      setErrorState({ scope: callScope, error: rawApiError(error) });
    }
  };

  const showReloadAction =
    Boolean(onReloadRequested) &&
    (actionError?.code === 'STALE_VERSION' ||
      actionError?.code === 'MERGE_NOT_PENDING');

  return (
    <section
      aria-label={t('roadmap.diff.sectionAria')}
      className={cn(
        'flex flex-col',
        embedded
          ? 'gap-4'
          : 'gap-5 rounded-xl border border-border-default bg-surface-raised p-5 shadow-xs sm:p-6',
      )}
    >
      {embedded ? (
        merge.instruction ? (
          <p className="text-caption text-text-muted" dir="auto">
            {t('roadmap.diff.requestQuote', { instruction: merge.instruction })}
          </p>
        ) : null
      ) : (
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle pb-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-full border px-2.5 py-1 text-caption font-semibold leading-none',
                  originMeta.badgeClass,
                )}
              >
                {t(originMeta.labelKey)}
              </span>
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-full border px-2.5 py-1 text-caption font-medium leading-none',
                  statusMeta.badgeClass,
                )}
              >
                {t(statusMeta.labelKey)}
              </span>
              {merge.target_level && (
                <span className="inline-flex items-center justify-center rounded-full border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-caption font-medium leading-none text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                  {t('roadmap.diff.targetLevelBadge', {
                    level: LEVEL_LABEL_KEYS[merge.target_level]
                      ? t(LEVEL_LABEL_KEYS[merge.target_level])
                      : merge.target_level,
                  })}
                </span>
              )}
              <span className="inline-flex items-center justify-center rounded-full border border-border-default bg-surface-subtle px-2.5 py-1 text-caption font-mono leading-none text-text-secondary">
                {t('roadmap.common.baseVersionBadge', {
                  version: formatNumber(merge.base_version_no, locale, {
                    useGrouping: false,
                  }),
                })}
              </span>
            </div>

            {merge.reason && (
              <p className="text-body-sm text-text-primary" dir="auto">
                {merge.reason}
              </p>
            )}
            {merge.instruction && (
              <p className="text-caption text-text-muted" dir="auto">
                {t('roadmap.diff.requestQuote', {
                  instruction: merge.instruction,
                })}
              </p>
            )}
          </div>

          {onClose && (
            <button
              type="button"
              aria-label={t('roadmap.diff.closePreviewAria')}
              disabled={submitting !== null}
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <CloseIcon
                className="block h-4 w-4 shrink-0"
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      )}

      {isStaleBase && (
        <Alert
          variant="warning"
          role="status"
          title={t('roadmap.diff.staleBaseTitle')}
          action={
            onReloadRequested
              ? {
                  label: t('roadmap.diff.reloadRoadmap'),
                  onClick: onReloadRequested,
                }
              : undefined
          }
        >
          {t('roadmap.diff.staleBaseBody', {
            baseVersion: formatNumber(merge.base_version_no, locale, {
              useGrouping: false,
            }),
            currentVersion: formatNumber(currentVersionNo, locale, {
              useGrouping: false,
            }),
          })}
        </Alert>
      )}

      {actionError && (
        <Alert
          variant={
            actionError.tone === 'info'
              ? 'info'
              : actionError.tone === 'warning'
                ? 'warning'
                : 'error_retryable'
          }
          role="alert"
          retryAfterSeconds={actionError.retryAfterSeconds}
          action={
            showReloadAction && onReloadRequested
              ? {
                  label: t('roadmap.diff.reloadLatestVersion'),
                  onClick: onReloadRequested,
                }
              : undefined
          }
        >
          {actionError.message}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div
          className={cn(
            'rounded-lg border p-4',
            requiresLargeAck
              ? 'border-feedback-warning-border bg-feedback-warning-background/60'
              : 'border-border-subtle bg-surface-subtle',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-text-muted">
              {t('roadmap.diff.sizeImpactHeading')}
            </p>
            <span className="inline-flex items-center justify-center rounded-full border border-border-default bg-surface-raised px-2 py-0.5 text-2xs font-mono font-medium leading-none text-text-primary">
              {formatNumber(merge.size_impact.before, locale)} →{' '}
              {formatNumber(merge.size_impact.after, locale)} ({deltaLabel})
            </span>
          </div>
          <p className="mt-1.5 text-body-sm text-text-secondary">
            {t('roadmap.diff.softLimitDescription', {
              limit: formatNumber(merge.size_impact.soft_limit, locale),
            })}
          </p>
          {merge.size_impact.warning && (
            <p
              className="mt-2 inline-flex items-start gap-1.5 text-caption font-medium text-feedback-warning-text"
              dir="auto"
            >
              <WarningIcon
                className="mt-0.5 block h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{merge.size_impact.warning}</span>
            </p>
          )}
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <p className="text-caption font-semibold uppercase tracking-wide text-text-muted">
            {t('roadmap.diff.dailyPlanImpactHeading')}
          </p>
          {merge.daily_plan_impact.has_active_plan ? (
            <div className="mt-2 space-y-1 text-body-sm text-text-secondary">
              <p className="inline-flex items-center gap-1.5 leading-none text-feedback-success-text">
                <CheckCircleIcon
                  className="block h-4 w-4 shrink-0 text-feedback-success-icon"
                  aria-hidden="true"
                />
                <span>
                  {merge.daily_plan_impact.completed_days_unchanged === 1
                    ? t('roadmap.diff.completedDaysSingular', {
                        count: formatNumber(
                          merge.daily_plan_impact.completed_days_unchanged,
                          locale,
                        ),
                      })
                    : t('roadmap.diff.completedDaysPlural', {
                        count: formatNumber(
                          merge.daily_plan_impact.completed_days_unchanged,
                          locale,
                        ),
                      })}
                </span>
              </p>
              <p>
                {merge.daily_plan_impact.future_days_affected === 1
                  ? t('roadmap.diff.futureDaysSingular', {
                      count: formatNumber(
                        merge.daily_plan_impact.future_days_affected,
                        locale,
                      ),
                    })
                  : t('roadmap.diff.futureDaysPlural', {
                      count: formatNumber(
                        merge.daily_plan_impact.future_days_affected,
                        locale,
                      ),
                    })}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-body-sm text-text-secondary">
              {t('roadmap.diff.noActiveDailyPlan')}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-label-lg font-semibold text-text-primary">
            {t('roadmap.diff.proposedOperationsHeading')}
          </h3>
          <span className="text-caption text-text-muted">
            {merge.operations.length === 1
              ? t('roadmap.diff.changesCountSingular', {
                  count: formatNumber(merge.operations.length, locale),
                })
              : t('roadmap.diff.changesCountPlural', {
                  count: formatNumber(merge.operations.length, locale),
                })}
          </span>
        </div>

        {merge.operations.length === 0 ? (
          <p className="rounded-lg border border-border-subtle bg-surface-subtle p-4 text-body-sm text-text-secondary">
            {t('roadmap.diff.noOperations')}
          </p>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {merge.operations.map((op) => {
              const meta = OP_META[op.op] ?? OP_META.update_topic;
              const notes = formatOperationMetadata(op, locale, t);
              return (
                <li
                  key={op.id}
                  data-merge-op={op.op}
                  className={cn(
                    'rounded-lg border p-3.5',
                    meta.rowClass,
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none',
                          meta.badgeClass,
                        )}
                      >
                        <OpIcon op={op.op} />
                        <span className="leading-none">
                          {t(meta.labelKey)}
                        </span>
                      </span>
                      <span
                        className="text-label font-semibold text-text-primary"
                        dir="auto"
                      >
                        {op.title ?? t('roadmap.diff.defaultTopicTitle')}
                      </span>
                    </div>

                    {op.priority && (
                      <span className="inline-flex items-center justify-center rounded-full border border-border-default bg-surface-raised px-2 py-0.5 text-2xs font-medium leading-none text-text-secondary">
                        {t('roadmap.diff.priorityBadge', {
                          priority: PRIORITY_LABEL_KEYS[op.priority]
                            ? t(PRIORITY_LABEL_KEYS[op.priority])
                            : op.priority,
                        })}
                      </span>
                    )}
                  </div>

                  {op.reason && (
                    <p
                      className="mt-2 text-body-sm text-text-secondary"
                      dir="auto"
                    >
                      {op.reason}
                    </p>
                  )}

                  {notes.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {notes.map((note) => (
                        <span
                          key={note}
                          className="inline-flex items-center rounded-md border border-border-subtle bg-surface-raised/80 px-2 py-0.5 text-2xs leading-none text-text-muted"
                        >
                          {note}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {isPending && requiresLargeAck && (
        <Checkbox
          variant="warning_callout"
          checked={ackLargeExpansion}
          disabled={submitting !== null || !roadmapGeneratorEnabled}
          required
          onChange={(checked) => {
            setAckState({ scope: scopeKey, checked });
            if (
              checked &&
              actionError?.code === 'MERGE_EXPANSION_ACK_REQUIRED'
            ) {
              setErrorState(null);
              onClearExternalError?.();
            }
          }}
          label={t('roadmap.diff.ackLargeExpansion', {
            after: formatNumber(merge.size_impact.after, locale),
            softLimit: formatNumber(merge.size_impact.soft_limit, locale),
          })}
        />
      )}

      {isPending && !roadmapGeneratorEnabled && (
        <Alert variant="info" role="status">
          {t('roadmap.diff.generatorDisabledAlert')}
        </Alert>
      )}

      {/* R34 Screen 15 Merge Proposal view: rating_1_5 on roadmap_merge ONLY */}
      <div
        className={cn(
          'border-t border-border-subtle',
          isPending && 'border-b',
        )}
      >
        <AIFeedbackComponent
          accessToken={accessToken}
          ratingTarget={{ type: 'roadmap_merge', id: merge.id }}
          compact
        />
      </div>

      {isPending && (
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={submitting === 'reject'}
            loadingText={t('roadmap.diff.rejecting')}
            disabled={rejectDisabled}
            onClick={() => void handleReject()}
          >
            {t('roadmap.diff.rejectProposal')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={submitting === 'accept'}
            loadingText={t('roadmap.diff.applyingMerge')}
            disabled={acceptDisabled}
            onClick={() => void handleAccept()}
          >
            {t('roadmap.diff.acceptMerge')}
          </Button>
        </div>
      )}
    </section>
  );
}
