'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ApiError,
  submitRating,
  submitReport,
  type RatingTarget,
  type ReportReason,
  type ReportTarget,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { formatNumber, useI18n } from '@/lib/i18n';
import {
  beginRatingWrite,
  buildFeedbackStorageKey,
  canonicalizeFeedbackTargetId,
  deriveFeedbackUserScope,
  enqueueSerializedRatingWrite,
  saveStoredRating,
  saveStoredReport,
  useStoredFeedback,
} from '@/lib/feedback-storage';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { Modal } from '@/components/ui/modal';
import { StarRating } from '@/components/ui/star-rating';
import { Toast } from '@/components/ui/toast';

export type AIFeedbackComponentProps = {
  accessToken: string;
  ratingTarget?: { type: RatingTarget; id: string };
  reportTarget?: { type: ReportTarget; id: string };
  currentScore?: number;
  alreadyReported?: boolean;
  defaultReportReason?: ReportReason;
  compact?: boolean;
  onRated?: (score: number) => void;
  onReported?: (reportId: string) => void;
  className?: string;
};

type LocalRatingState = {
  draftScore: number | null;
  fallbackSavedScore: number | null;
  fallbackSavedComment: string | null;
  comment: string;
  commentPanelOpen: boolean | null;
  submitting: boolean;
  pendingRequestId: number | null;
  error: ApiErrorSource | null;
};

type LocalReportState = {
  modalOpen: boolean;
  reason: ReportReason;
  comment: string;
  submitting: boolean;
  pendingRequestId: number | null;
  submitted: boolean;
  submittedReason: ReportReason | null;
  submittedComment: string | null;
  reconciledDuplicate: boolean;
  error: ApiErrorSource | null;
};

type FeedbackToastState = {
  id: number;
  variant: 'success' | 'info';
  title: string;
  message: string;
};

const MAX_RATING_COMMENT_CODEPOINTS = 500;
const MAX_REPORT_COMMENT_CODEPOINTS = 1_000;
const FEEDBACK_REQUEST_TIMEOUT_MS = 15_000;

const REPORT_REASON_VALUES: ReadonlyArray<ReportReason> = [
  'incorrect',
  'unclear',
  'unfair_scoring',
  'outdated',
  'inappropriate',
  'other',
];

function FlagIcon({ className }: { className?: string }) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('block h-4 w-4 shrink-0', className)}
    >
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" x2="4" y1="22" y2="15" />
    </svg>
  );
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('block h-3.5 w-3.5 shrink-0', className)}
    >
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}

function normalizeValidScore(score: number | undefined): number | null {
  if (
    typeof score === 'number' &&
    Number.isInteger(score) &&
    score >= 1 &&
    score <= 5
  ) {
    return score;
  }
  return null;
}

/**
 * Component 29 `AIFeedbackComponent` (`C09` §2.7, `C05` §14.12 `EP-F01`–`EP-F02`, `R11`, `R16`, `R34`).
 *
 * Keys its internal stateful view on `(accessToken, ratingTarget, reportTarget)` so leaving or
 * returning to a scope cleanly retires transient modals/pending flags without synchronous
 * `setState` in `useEffect` or render, while persisting accepted feedback via `useSyncExternalStore`.
 */
export function AIFeedbackComponent(props: AIFeedbackComponentProps) {
  const hasRating = Boolean(props.ratingTarget?.id?.trim());
  const hasReport = Boolean(props.reportTarget?.id?.trim());

  if (!hasRating && !hasReport) {
    return null;
  }

  const accountScope =
    deriveFeedbackUserScope(props.accessToken) ?? props.accessToken;
  const instanceKey = [
    accountScope,
    hasRating && props.ratingTarget
      ? `${props.ratingTarget.type}:${canonicalizeFeedbackTargetId(props.ratingTarget.id)}`
      : '',
    hasReport && props.reportTarget
      ? `${props.reportTarget.type}:${canonicalizeFeedbackTargetId(props.reportTarget.id)}`
      : '',
  ].join('|');

  return <AIFeedbackInner key={instanceKey} {...props} />;
}

function AIFeedbackInner({
  accessToken,
  ratingTarget,
  reportTarget,
  currentScore,
  alreadyReported = false,
  defaultReportReason = 'incorrect',
  compact = false,
  onRated,
  onReported,
  className,
}: AIFeedbackComponentProps) {
  const { locale, messages, t } = useI18n();
  const uid = useId();
  const ratingCommentId = `${uid}-rating-comment`;
  const reportCommentId = `${uid}-report-comment`;

  const getReportReasonCopy = (
    reason: ReportReason,
  ): { label: string; hint: string } => {
    switch (reason) {
      case 'incorrect':
        return {
          label: t('ai.feedback.reasons.incorrect.label'),
          hint: t('ai.feedback.reasons.incorrect.hint'),
        };
      case 'unclear':
        return {
          label: t('ai.feedback.reasons.unclear.label'),
          hint: t('ai.feedback.reasons.unclear.hint'),
        };
      case 'unfair_scoring':
        return {
          label: t('ai.feedback.reasons.unfair_scoring.label'),
          hint: t('ai.feedback.reasons.unfair_scoring.hint'),
        };
      case 'outdated':
        return {
          label: t('ai.feedback.reasons.outdated.label'),
          hint: t('ai.feedback.reasons.outdated.hint'),
        };
      case 'inappropriate':
        return {
          label: t('ai.feedback.reasons.inappropriate.label'),
          hint: t('ai.feedback.reasons.inappropriate.hint'),
        };
      case 'other':
        return {
          label: t('ai.feedback.reasons.other.label'),
          hint: t('ai.feedback.reasons.other.hint'),
        };
    }
  };

  const hasRating = Boolean(ratingTarget?.id?.trim());
  const hasReport = Boolean(reportTarget?.id?.trim());

  const seededScore = normalizeValidScore(currentScore);
  const hasRatingStorageKey = Boolean(
    ratingTarget &&
      buildFeedbackStorageKey(
        accessToken,
        ratingTarget.type,
        ratingTarget.id,
        'rating',
      ),
  );
  const storedRatingEntry = useStoredFeedback(
    accessToken,
    ratingTarget,
    'rating',
  );
  const storedReportEntry = useStoredFeedback(
    accessToken,
    reportTarget,
    'report',
  );
  const persistedRating = storedRatingEntry?.rating ?? null;
  const persistedReport = storedReportEntry?.report ?? null;

  const [ratingState, setRatingState] = useState<LocalRatingState>(() => ({
    draftScore: null,
    fallbackSavedScore: null,
    fallbackSavedComment: null,
    comment: '',
    commentPanelOpen: null,
    submitting: false,
    pendingRequestId: null,
    error: null,
  }));

  const [reportState, setReportState] = useState<LocalReportState>(() => ({
    modalOpen: false,
    reason: defaultReportReason,
    comment: '',
    submitting: false,
    pendingRequestId: null,
    submitted: false,
    submittedReason: null,
    submittedComment: null,
    reconciledDuplicate: false,
    error: null,
  }));

  const [feedbackToast, setFeedbackToast] = useState<FeedbackToastState | null>(
    null,
  );

  const mountedRef = useRef(true);
  const ratingRequestIdRef = useRef(0);
  const reportRequestIdRef = useRef(0);
  const toastCounterRef = useRef(0);
  const reportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const fallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const starContainerRef = useRef<HTMLDivElement | null>(null);
  const ratingFormRef = useRef<HTMLFormElement | null>(null);
  const ratingCommentRef = useRef<HTMLTextAreaElement | null>(null);
  const focusRatingCommentOnMountRef = useRef(false);
  const focusStarOnCloseRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleCloseReportModal = useCallback(() => {
    setReportState((prev) => {
      if (prev.submitting) {
        return prev;
      }
      return { ...prev, modalOpen: false };
    });
  }, []);

  // Coherent accepted rating source: when a target has a storage key, the shared store is the sole
  // client-side source (including in-memory overlay on setItem failure), so cross-tab storage clears
  // never resurrect stale instance-local scores. Keep local fallback only when no storage key exists.
  const resolvedSavedScore = hasRatingStorageKey
    ? (persistedRating?.score ?? seededScore ?? null)
    : (ratingState.fallbackSavedScore ?? seededScore ?? null);
  const resolvedSavedComment = hasRatingStorageKey
    ? (persistedRating?.comment ?? null)
    : ratingState.fallbackSavedScore !== null
      ? ratingState.fallbackSavedComment
      : null;

  const ratingCodePoints = Array.from(ratingState.comment.trim()).length;
  const ratingOverLimit = ratingCodePoints > MAX_RATING_COMMENT_CODEPOINTS;
  const defaultRatingPanelOpen = !compact && resolvedSavedScore === null;
  const showRatingForm =
    ratingState.error !== null ||
    (ratingState.commentPanelOpen ?? defaultRatingPanelOpen);
  // Preserve active unsaved draft selection while editing; reflect shared accepted score when idle.
  const resolvedSelectedScore =
    showRatingForm && ratingState.draftScore !== null
      ? ratingState.draftScore
      : resolvedSavedScore;
  const canSubmitRating =
    resolvedSelectedScore !== null &&
    !ratingOverLimit &&
    !ratingState.submitting;

  const isAlreadyReported =
    Boolean(alreadyReported) ||
    Boolean(persistedReport?.reported) ||
    reportState.submitted ||
    reportState.reconciledDuplicate;
  const resolvedSubmittedReason =
    reportState.submittedReason ?? persistedReport?.reason ?? null;
  const reportComment =
    (
      reportState.submittedComment ??
      persistedReport?.comment ??
      ''
    ).trim() || null;

  if (isAlreadyReported && reportState.modalOpen) {
    setReportState((prev) =>
      prev.modalOpen ? { ...prev, modalOpen: false } : prev,
    );
  }

  const isReportModalOpen =
    hasReport && !isAlreadyReported && reportState.modalOpen;
  const reportCodePoints = Array.from(reportState.comment.trim()).length;
  const reportOverLimit = reportCodePoints > MAX_REPORT_COMMENT_CODEPOINTS;
  const canSubmitReport = !reportOverLimit && !reportState.submitting;

  const emitToast = (
    variant: 'success' | 'info',
    title: string,
    message: string,
  ) => {
    toastCounterRef.current += 1;
    setFeedbackToast({
      id: toastCounterRef.current,
      variant,
      title,
      message,
    });
  };

  const handleSelectStar = (star: number) => {
    if (ratingState.submitting) {
      return;
    }
    setRatingState((prev) => ({
      ...prev,
      draftScore: star,
      comment:
        prev.commentPanelOpen === true
          ? prev.comment
          : prev.comment || resolvedSavedComment || '',
      commentPanelOpen: true,
      error: null,
    }));
  };

  const handleEditReview = () => {
    if (ratingState.submitting) {
      return;
    }
    focusRatingCommentOnMountRef.current = true;
    setRatingState((prev) => ({
      ...prev,
      draftScore:
        prev.commentPanelOpen === true
          ? (prev.draftScore ?? resolvedSavedScore ?? resolvedSelectedScore)
          : (resolvedSavedScore ?? resolvedSelectedScore),
      comment:
        prev.commentPanelOpen === true
          ? prev.comment
          : (resolvedSavedComment ?? ''),
      commentPanelOpen: true,
      error: null,
    }));
  };

  useEffect(() => {
    if (showRatingForm && focusRatingCommentOnMountRef.current) {
      focusRatingCommentOnMountRef.current = false;
      ratingCommentRef.current?.focus();
    } else if (!showRatingForm && focusStarOnCloseRef.current) {
      focusStarOnCloseRef.current = false;
      const starTarget =
        starContainerRef.current?.querySelector<HTMLButtonElement>(
          '[role="radio"][aria-checked="true"]',
        ) ??
        starContainerRef.current?.querySelector<HTMLButtonElement>(
          '[role="radio"]',
        );
      starTarget?.focus();
    }
  }, [showRatingForm]);

  const handleRatingSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !ratingTarget ||
      resolvedSelectedScore === null ||
      ratingOverLimit ||
      ratingState.submitting
    ) {
      return;
    }

    const requestToken = accessToken;
    const targetType = ratingTarget.type;
    const targetId = ratingTarget.id.trim();
    const trimmedComment = ratingState.comment.trim();
    const scoreToSubmit = resolvedSelectedScore;
    const activeAtSubmit =
      typeof document !== 'undefined' ? document.activeElement : null;
    const focusWasInForm = Boolean(
      activeAtSubmit && ratingFormRef.current?.contains(activeAtSubmit),
    );
    ratingRequestIdRef.current += 1;
    const requestId = ratingRequestIdRef.current;
    const writeSeq = beginRatingWrite();

    setRatingState((prev) => ({
      ...prev,
      draftScore: scoreToSubmit,
      submitting: true,
      pendingRequestId: requestId,
      error: null,
    }));

    try {
      const res = await enqueueSerializedRatingWrite(
        requestToken,
        targetType,
        targetId,
        () =>
          submitRating(
            requestToken,
            {
              target_type: targetType,
              target_id: targetId,
              score: scoreToSubmit,
              ...(trimmedComment.length > 0
                ? { comment: trimmedComment }
                : {}),
            },
            { timeoutMs: FEEDBACK_REQUEST_TIMEOUT_MS },
          ),
      );

      // Persist accepted rating with monotonic sequence guard (watermark advances only on 200 OK).
      const saveResult = saveStoredRating(
        requestToken,
        targetType,
        targetId,
        {
          score: res.score,
          ...(trimmedComment.length > 0 ? { comment: trimmedComment } : {}),
        },
        writeSeq,
      );

      if (!mountedRef.current || ratingRequestIdRef.current !== requestId) {
        return;
      }

      if (saveResult.status === 'superseded') {
        setRatingState((prev) => {
          if (prev.pendingRequestId !== requestId) {
            return prev;
          }
          return {
            ...prev,
            draftScore: null,
            comment: '',
            submitting: false,
            pendingRequestId: null,
            commentPanelOpen: false,
            error: null,
          };
        });
        return;
      }

      const currentActive =
        typeof document !== 'undefined' ? document.activeElement : null;
      const userMovedFocusElsewhere =
        currentActive !== null &&
        currentActive !== document.body &&
        currentActive !== document.documentElement &&
        !ratingFormRef.current?.contains(currentActive);
      if (focusWasInForm && !userMovedFocusElsewhere) {
        focusStarOnCloseRef.current = true;
      }

      setRatingState((prev) => {
        if (prev.pendingRequestId !== requestId) {
          return prev;
        }
        return {
          ...prev,
          draftScore: null,
          fallbackSavedScore: res.score,
          fallbackSavedComment:
            trimmedComment.length > 0 ? trimmedComment : null,
          comment: '',
          submitting: false,
          pendingRequestId: null,
          commentPanelOpen: false,
          error: null,
        };
      });
      emitToast(
        'success',
        t('ai.feedback.toastRatingSavedTitle'),
        t('ai.feedback.toastRatingSavedMessage', {
          score: formatNumber(res.score, locale, { useGrouping: false }),
        }),
      );
      onRated?.(res.score);
    } catch (err) {
      if (!mountedRef.current || ratingRequestIdRef.current !== requestId) {
        return;
      }
      setRatingState((prev) => {
        if (prev.pendingRequestId !== requestId) {
          return prev;
        }
        return {
          ...prev,
          submitting: false,
          pendingRequestId: null,
          commentPanelOpen: true,
          error: rawApiError(err),
        };
      });
    }
  };

  const handleOpenReportModal = () => {
    if (isAlreadyReported) {
      return;
    }
    setReportState((prev) => ({
      ...prev,
      modalOpen: true,
      reason: prev.reason ?? defaultReportReason,
      error: null,
    }));
  };

  const handleReportSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reportTarget || reportOverLimit || reportState.submitting) {
      return;
    }

    const requestToken = accessToken;
    const targetType = reportTarget.type;
    const targetId = reportTarget.id.trim();
    const reasonToSubmit = reportState.reason;
    const trimmedComment = reportState.comment.trim();
    reportRequestIdRef.current += 1;
    const requestId = reportRequestIdRef.current;

    setReportState((prev) => ({
      ...prev,
      submitting: true,
      pendingRequestId: requestId,
      error: null,
    }));

    try {
      const res = await submitReport(
        requestToken,
        {
          target_type: targetType,
          target_id: targetId,
          reason: reasonToSubmit,
          ...(trimmedComment.length > 0 ? { comment: trimmedComment } : {}),
        },
        { timeoutMs: FEEDBACK_REQUEST_TIMEOUT_MS },
      );

      const submittedComment =
        trimmedComment.length > 0 ? trimmedComment : null;
      // Persist accepted report for the originating account & target even across token refresh or unmount.
      saveStoredReport(requestToken, targetType, targetId, {
        reason: reasonToSubmit,
        ...(submittedComment ? { comment: submittedComment } : {}),
      });

      if (!mountedRef.current || reportRequestIdRef.current !== requestId) {
        return;
      }

      setReportState((prev) => {
        if (prev.pendingRequestId !== requestId) {
          return prev;
        }
        return {
          ...prev,
          modalOpen: false,
          comment: '',
          submitting: false,
          pendingRequestId: null,
          submitted: true,
          submittedReason: reasonToSubmit,
          submittedComment,
          error: null,
        };
      });
      emitToast(
        'success',
        t('ai.feedback.toastReportSubmittedTitle'),
        t('ai.feedback.toastReportSubmittedMessage'),
      );
      onReported?.(res.report_id);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === 'REPORT_ALREADY_SUBMITTED'
      ) {
        // Persist duplicate reconciliation ONLY for exact REPORT_ALREADY_SUBMITTED.
        saveStoredReport(requestToken, targetType, targetId, {});

        if (!mountedRef.current || reportRequestIdRef.current !== requestId) {
          return;
        }

        setReportState((prev) => {
          if (prev.pendingRequestId !== requestId) {
            return prev;
          }
          return {
            ...prev,
            modalOpen: false,
            submitting: false,
            pendingRequestId: null,
            reconciledDuplicate: true,
            error: null,
          };
        });
        emitToast(
          'info',
          t('ai.feedback.toastAlreadyReportedTitle'),
          t('ai.feedback.toastAlreadyReportedMessage'),
        );
        return;
      }

      if (!mountedRef.current || reportRequestIdRef.current !== requestId) {
        return;
      }

      setReportState((prev) => {
        if (prev.pendingRequestId !== requestId) {
          return prev;
        }
        return {
          ...prev,
          submitting: false,
          pendingRequestId: null,
          error: rawApiError(err),
        };
      });
    }
  };

  const ratingError = resolveApiError(ratingState.error, { locale, messages });
  const reportError = resolveApiError(reportState.error, { locale, messages });

  const reviewComment = (resolvedSavedComment ?? '').trim();
  const showReviewPreview =
    hasRating &&
    resolvedSavedScore !== null &&
    reviewComment.length > 0 &&
    !showRatingForm;
  const showReportPreview =
    hasReport &&
    isAlreadyReported &&
    (resolvedSubmittedReason !== null || reportComment !== null);

  return (
    <div
      ref={fallbackFocusRef}
      tabIndex={-1}
      data-testid="ai-feedback"
      className={cn(
        'flex flex-col outline-none',
        compact ? 'text-xs' : 'text-sm',
        className,
      )}
    >
      <div
        data-testid="ai-feedback-action-row"
        className="my-0 flex flex-wrap items-center justify-between gap-3 py-3"
      >
        {/* Independent Rating Capability (EP-F01) */}
        {hasRating && ratingTarget && (
          <div
            ref={starContainerRef}
            data-rating-target-type={ratingTarget.type}
            data-rating-target-id={ratingTarget.id}
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="text-sm font-medium leading-none text-slate-700 dark:text-slate-200">
              {t('ai.feedback.rateQualityLabel')}
            </span>
            <StarRating
              value={resolvedSelectedScore}
              onChange={handleSelectStar}
              disabled={ratingState.submitting}
              ariaLabel={t('ai.feedback.rateAriaLabel')}
              size={compact ? 'sm' : 'md'}
            />
            {resolvedSavedScore !== null && (
              <span
                data-testid="ai-feedback-score"
                className="font-mono text-xs font-medium leading-none tabular-nums text-slate-500 dark:text-slate-400"
              >
                (
                {formatNumber(resolvedSavedScore, locale, {
                  useGrouping: false,
                })}
                )
              </span>
            )}
          </div>
        )}

        {/* Independent Report Capability (EP-F02) */}
        {hasReport && reportTarget && (
          <div
            data-report-target-type={reportTarget.type}
            data-report-target-id={reportTarget.id}
            className="flex flex-wrap items-center gap-2"
          >
            {isAlreadyReported ? (
              <span
                aria-disabled="true"
                data-feedback-state="already_reported"
                className="inline-flex h-9 min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium leading-none text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
              >
                <FlagIcon className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                <span>{t('ai.feedback.reportedBadge')}</span>
              </span>
            ) : (
              <Button
                ref={reportTriggerRef}
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleOpenReportModal}
                className="inline-flex !h-9 min-h-9 items-center gap-1.5 text-slate-600 hover:border-rose-200 hover:text-rose-700 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:text-rose-300"
              >
                <FlagIcon />
                <span>{t('ai.feedback.reportIssueButton')}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Separated Submitted Review & Report Summary Blocks */}
      {(showReviewPreview || showReportPreview) && (
        <div data-testid="ai-feedback-summary" className="flex flex-col">
          {showReviewPreview && (
            <div
              data-testid="ai-feedback-review-preview"
              className={cn(
                'flex flex-col gap-1 border-t border-slate-100 bg-transparent pt-3 dark:border-slate-800/80',
                (showReportPreview || showRatingForm) && 'pb-3',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {t('ai.feedback.yourReviewHeading')}
                </span>
                <button
                  type="button"
                  onClick={handleEditReview}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm font-medium text-teal-700 transition-colors hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 dark:text-teal-300 dark:hover:text-teal-200"
                >
                  <PencilIcon />
                  <span>{t('ai.feedback.editButton')}</span>
                </button>
              </div>
              <p
                dir="auto"
                className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300"
              >
                {reviewComment}
              </p>
            </div>
          )}

          {showReportPreview && (
            <div
              data-testid="ai-feedback-report-section"
              className={cn(
                'border-t border-slate-100 pt-3 dark:border-slate-800/80',
                showRatingForm && 'pb-3',
              )}
            >
              <div
                data-testid="ai-feedback-report-preview"
                className="flex flex-col rounded-xl border border-red-200/80 bg-red-50/45 px-3.5 py-2.5 shadow-2xs dark:border-red-900/60 dark:bg-red-950/30"
              >
                <p className="text-sm font-medium text-red-700 dark:text-red-300">
                  {t('ai.feedback.yourReportHeading')}
                </p>
                {resolvedSubmittedReason && (
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {getReportReasonCopy(resolvedSubmittedReason).label}
                  </p>
                )}
                {reportComment && (
                  <p
                    dir="auto"
                    className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300"
                  >
                    {reportComment}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expandable / Standard Rating Comment + Submit Form */}
      {hasRating && ratingTarget && showRatingForm && (
        <form
          ref={ratingFormRef}
          onSubmit={handleRatingSubmit}
          className="flex flex-col gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800/80"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={ratingCommentId}
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                {t('ai.feedback.ratingCommentLabel')}
              </label>
              <span
                className={cn(
                  'font-mono text-xs tabular-nums',
                  ratingOverLimit
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400',
                )}
              >
                {formatNumber(ratingCodePoints, locale, {
                  useGrouping: false,
                })}{' '}
                /{' '}
                {formatNumber(MAX_RATING_COMMENT_CODEPOINTS, locale, {
                  useGrouping: false,
                })}
              </span>
            </div>
            <textarea
              ref={ratingCommentRef}
              id={ratingCommentId}
              rows={2}
              dir="auto"
              value={ratingState.comment}
              disabled={ratingState.submitting}
              onChange={(e) => {
                const val = e.target.value;
                setRatingState((prev) => ({
                  ...prev,
                  comment: val,
                  commentPanelOpen: true,
                  error: null,
                }));
              }}
              placeholder={t('ai.feedback.ratingCommentPlaceholder')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
            />
            {ratingOverLimit && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-600 dark:text-rose-400"
              >
                {t('ai.feedback.commentOverLimit', {
                  max: formatNumber(MAX_RATING_COMMENT_CODEPOINTS, locale, {
                    useGrouping: false,
                  }),
                })}
              </p>
            )}
          </div>

          {ratingError && (
            <Alert variant="warning" role="alert">
              {ratingError.message}
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={ratingState.submitting}
              loadingText={t('ai.feedback.saving')}
              disabled={!canSubmitRating}
              className="inline-flex min-h-11 items-center gap-1.5"
            >
              <span>
                {resolvedSavedScore !== null
                  ? t('ai.feedback.updateRating')
                  : t('ai.feedback.submitRating')}
              </span>
            </Button>
            {(compact || resolvedSavedScore !== null) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={ratingState.submitting}
                onClick={() => {
                  focusStarOnCloseRef.current = true;
                  setRatingState((prev) => ({
                    ...prev,
                    draftScore: null,
                    comment: '',
                    commentPanelOpen: false,
                    error: null,
                  }));
                }}
                className="min-h-11"
              >
                <span>{t('ai.feedback.cancel')}</span>
              </Button>
            )}
          </div>
        </form>
      )}

      {/* Compound Report Modal (EP-F02 — never uses legacy variant="report_dialog") */}
      {hasReport && reportTarget && (
        <Modal
          open={isReportModalOpen}
          onClose={handleCloseReportModal}
          disableClose={reportState.submitting}
          returnFocusTo={reportTriggerRef}
          fallbackReturnFocusTo={fallbackFocusRef}
          size="md"
        >
          <form
            onSubmit={handleReportSubmit}
            className="flex min-h-0 flex-1 flex-col"
          >
            <Modal.Header>
              <div className="min-w-0">
                <Modal.Title>{t('ai.feedback.reportModalTitle')}</Modal.Title>
                <Modal.Description>
                  {t('ai.feedback.reportModalDescription')}
                </Modal.Description>
              </div>
              <Modal.Close disabled={reportState.submitting} />
            </Modal.Header>

            <Modal.Body className="flex flex-col gap-4">
              <fieldset
                disabled={reportState.submitting}
                className="flex flex-col gap-2"
              >
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  {t('ai.feedback.reasonLegend')}
                </legend>
                <div
                  role="radiogroup"
                  aria-label={t('ai.feedback.reasonGroupAria')}
                  className="flex flex-col gap-2"
                >
                  {REPORT_REASON_VALUES.map((reasonValue) => {
                    const checked = reportState.reason === reasonValue;
                    const copy = getReportReasonCopy(reasonValue);
                    return (
                      <label
                        key={reasonValue}
                        className={cn(
                          'flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                          checked
                            ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60',
                        )}
                      >
                        <input
                          type="radio"
                          name={`${uid}-report-reason`}
                          value={reasonValue}
                          checked={checked}
                          onChange={() =>
                            setReportState((prev) => ({
                              ...prev,
                              reason: reasonValue,
                              error: null,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {copy.label}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {copy.hint}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={reportCommentId}
                    className="text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {t('ai.feedback.additionalDetailsLabel')}
                  </label>
                  <span
                    className={cn(
                      'font-mono text-xs tabular-nums',
                      reportOverLimit
                        ? 'font-semibold text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400',
                    )}
                  >
                    {formatNumber(reportCodePoints, locale, {
                      useGrouping: false,
                    })}{' '}
                    /{' '}
                    {formatNumber(MAX_REPORT_COMMENT_CODEPOINTS, locale, {
                      useGrouping: false,
                    })}
                  </span>
                </div>
                <textarea
                  id={reportCommentId}
                  rows={3}
                  dir="auto"
                  value={reportState.comment}
                  disabled={reportState.submitting}
                  onChange={(e) => {
                    const val = e.target.value;
                    setReportState((prev) => ({
                      ...prev,
                      comment: val,
                      error: null,
                    }));
                  }}
                  placeholder={t('ai.feedback.additionalDetailsPlaceholder')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
                />
                {reportOverLimit && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-rose-600 dark:text-rose-400"
                  >
                    {t('ai.feedback.commentOverLimit', {
                      max: formatNumber(MAX_REPORT_COMMENT_CODEPOINTS, locale, {
                        useGrouping: false,
                      }),
                    })}
                  </p>
                )}
              </div>

              {reportError && (
                <Alert variant="warning" role="alert">
                  {reportError.message}
                </Alert>
              )}
            </Modal.Body>

            <Modal.Footer>
              <Button
                type="button"
                variant="secondary"
                disabled={reportState.submitting}
                onClick={handleCloseReportModal}
                className="min-h-11"
              >
                <span>{t('ai.feedback.cancel')}</span>
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={reportState.submitting}
                loadingText={t('ai.feedback.submitting')}
                disabled={!canSubmitReport}
                className="inline-flex min-h-11 items-center gap-1.5"
              >
                <FlagIcon />
                <span>{t('ai.feedback.submitReport')}</span>
              </Button>
            </Modal.Footer>
          </form>
        </Modal>
      )}

      {feedbackToast && (
        <Toast
          key={feedbackToast.id}
          variant={feedbackToast.variant}
          role="status"
          title={feedbackToast.title}
          autoDismissMs={5000}
          onDismiss={() => setFeedbackToast(null)}
        >
          {feedbackToast.message}
        </Toast>
      )}
    </div>
  );
}
