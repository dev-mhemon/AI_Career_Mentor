'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ApiError,
  getJobStatus,
  type JobAcceptedDTO,
  type JobResultRefDTO,
  type JobStatusDTO,
} from '@/lib/api/client';
import {
  mapApiError,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { useI18n, type Locale, type Messages } from '@/lib/i18n';
import { Button } from './button';
import { cn } from './cn';
import { AlertCircleIcon, CheckCircleIcon, SpinnerIcon } from './icons';

export type AILoadingStateVariant = 'inline_banner' | 'full_section_skeleton';
export type AILoadingUIState =
  | 'queued'
  | 'preparing'
  | 'succeeded'
  | 'failed_retryable';

export interface AILoadingStateProps {
  /** Initial `JobAcceptedDTO` or current `JobStatusDTO` to display and poll. */
  job: JobAcceptedDTO | JobStatusDTO;
  /** Descriptive title for the pending AI work (e.g. "Preparing your career roadmap"). */
  title: string;
  /** Component 28 variant (`C09` §2.7). */
  variant?: AILoadingStateVariant;
  /** Bearer access token used by default `getJobStatus` polling when `pollJobStatus` is omitted. */
  accessToken?: string;
  /** Optional custom status fetcher (receives `jobId` and `AbortSignal`). */
  pollJobStatus?: (jobId: string, signal: AbortSignal) => Promise<JobStatusDTO>;
  /** Invoked once when polling transitions to `succeeded` with a non-null `result_ref`. */
  onJobSucceeded?: (resultRef: JobResultRefDTO, status: JobStatusDTO) => void;
  /** Invoked when polling reaches any terminal server status (`succeeded` or `failed`), including missing `result_ref`. */
  onJobTerminal?: (status: JobStatusDTO) => void;
  /** Invoked when a poll request fails (e.g., `404 JOB_NOT_FOUND` or transient network failure). */
  onJobPollError?: (error: unknown) => void;
  /** Invoked when the learner activates Retry on `failed_retryable`. */
  onRetryJob?: () => void;
  /** Destination for sign-in recovery when polling fails with `401 AUTH_REQUIRED`. Defaults to `'/login'`. */
  signInHref?: string;
  /** Optional custom handler invoked when the learner activates sign-in recovery after a `401 AUTH_REQUIRED` poll error. */
  onSignInRecovery?: () => void;
  /** Number of skeleton lines in `full_section_skeleton` variant to prevent layout shift. */
  skeletonCount?: number;
  className?: string;
}

interface PolledSnapshot {
  jobId: string;
  sourceJob: JobAcceptedDTO | JobStatusDTO;
  sourceStatus: JobStatusDTO['status'];
  status: JobStatusDTO;
}

interface PollFailureSnapshot {
  jobId: string;
  accessToken: string | undefined;
  error: ApiErrorSource;
}

function getRetryAfterSeconds(job: JobAcceptedDTO | JobStatusDTO): number {
  if (
    'retry_after_seconds' in job &&
    typeof job.retry_after_seconds === 'number' &&
    Number.isFinite(job.retry_after_seconds)
  ) {
    return Math.max(1, Math.round(job.retry_after_seconds));
  }
  return 3;
}

function resolveJobFailureCopy(
  jobError: JobStatusDTO['error'],
  fallbackMessage: string,
  locale: Locale,
  messages: Messages,
): string {
  if (!jobError?.code) {
    return fallbackMessage;
  }
  return mapApiError(
    new ApiError(502, '', jobError.code, undefined, [], jobError.retryable),
    { locale, messages },
  ).message;
}

/**
 * Component 28 `AILoadingState` (`C09` §2.7 / `PRD` §48):
 * Non-blocking `Preparing` card & skeleton that polls `GET /api/v1/jobs/{id}` (`EP-J01`)
 * at `retry_after_seconds`, sets `aria-busy="true"` while active, respects `prefers-reduced-motion`,
 * preserves server job execution when unmounted, and shows preserved-data reassurance on failure.
 */
export function AILoadingState({
  job,
  title,
  variant = 'inline_banner',
  accessToken,
  pollJobStatus,
  onJobSucceeded,
  onJobTerminal,
  onJobPollError,
  onRetryJob,
  signInHref = '/login',
  onSignInRecovery,
  skeletonCount = 3,
  className,
}: AILoadingStateProps) {
  const { locale, messages, t } = useI18n();
  const [polled, setPolled] = useState<PolledSnapshot | null>(null);
  const [pollFailure, setPollFailure] = useState<PollFailureSnapshot | null>(
    null,
  );

  const onJobSucceededRef = useRef(onJobSucceeded);
  const onJobTerminalRef = useRef(onJobTerminal);
  const onJobPollErrorRef = useRef(onJobPollError);
  const pollJobStatusRef = useRef(pollJobStatus);
  const jobRef = useRef(job);

  useEffect(() => {
    onJobSucceededRef.current = onJobSucceeded;
    onJobTerminalRef.current = onJobTerminal;
    onJobPollErrorRef.current = onJobPollError;
    pollJobStatusRef.current = pollJobStatus;
    jobRef.current = job;
  });

  const activePolled =
    polled && polled.jobId === job.job_id ? polled : null;
  const usePropOverPolled =
    !activePolled ||
    job.status !== activePolled.sourceStatus ||
    (activePolled.status.status === 'failed' &&
      job !== activePolled.sourceJob &&
      (job.status === 'queued' ||
        job.status === 'preparing' ||
        job.status === 'succeeded'));
  const effectiveJob = usePropOverPolled ? job : activePolled.status;

  const effectiveRawStatus = effectiveJob.status;
  const effectiveError = 'error' in effectiveJob ? effectiveJob.error : null;
  const effectiveRetryable =
    'retryable' in effectiveJob ? effectiveJob.retryable : false;

  const isServerTerminal =
    effectiveRawStatus === 'succeeded' || effectiveRawStatus === 'failed';
  const resolvedPollFailure =
    !isServerTerminal &&
    pollFailure &&
    pollFailure.jobId === job.job_id &&
    pollFailure.accessToken === accessToken
      ? resolveApiError(pollFailure.error, { locale, messages })
      : null;
  const activePollFailure = resolvedPollFailure?.message ?? null;

  const uiState: AILoadingUIState = activePollFailure
    ? 'failed_retryable'
    : effectiveRawStatus === 'failed'
      ? 'failed_retryable'
      : effectiveRawStatus === 'succeeded'
        ? 'succeeded'
        : effectiveRawStatus === 'preparing'
          ? 'preparing'
          : 'queued';

  const isActive = uiState === 'queued' || uiState === 'preparing';
  const intervalSeconds = getRetryAfterSeconds(job);
  const hasPoller = Boolean(pollJobStatus || accessToken);

  useEffect(() => {
    if (!isActive || !hasPoller) {
      return;
    }

    let mounted = true;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    const delayMs = intervalSeconds * 1_000;

    const executePoll = async () => {
      if (!mounted || controller.signal.aborted) {
        return;
      }
      const fetcher =
        pollJobStatusRef.current ??
        (accessToken
          ? (id: string, signal: AbortSignal) =>
              getJobStatus(accessToken, id, { signal })
          : null);
      if (!fetcher) {
        return;
      }

      const requestedJobId = job.job_id;
      try {
        const nextStatus = await fetcher(requestedJobId, controller.signal);
        if (
          !mounted ||
          controller.signal.aborted ||
          jobRef.current.job_id !== requestedJobId
        ) {
          return;
        }
        setPollFailure(null);
        setPolled({
          jobId: requestedJobId,
          sourceJob: jobRef.current,
          sourceStatus: jobRef.current.status,
          status: nextStatus,
        });

        if (nextStatus.status === 'succeeded') {
          onJobTerminalRef.current?.(nextStatus);
          if (nextStatus.result_ref) {
            onJobSucceededRef.current?.(nextStatus.result_ref, nextStatus);
          }
          return;
        }
        if (nextStatus.status === 'failed') {
          onJobTerminalRef.current?.(nextStatus);
          return;
        }
        timerId = setTimeout(() => {
          void executePoll();
        }, delayMs);
      } catch (error) {
        if (
          !mounted ||
          controller.signal.aborted ||
          jobRef.current.job_id !== requestedJobId
        ) {
          return;
        }
        setPollFailure({
          jobId: requestedJobId,
          accessToken,
          error: rawApiError(error),
        });
        onJobPollErrorRef.current?.(error);
      }
    };

    timerId = setTimeout(() => {
      void executePoll();
    }, delayMs);

    return () => {
      mounted = false;
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      controller.abort();
    };
  }, [accessToken, hasPoller, intervalSeconds, isActive, job.job_id]);

  const statusText =
    uiState === 'queued'
      ? t('ai.loading.statusQueued')
      : uiState === 'preparing'
        ? t('ai.loading.statusPreparing')
        : uiState === 'succeeded'
          ? t('ai.loading.statusSucceeded')
          : activePollFailure ??
            resolveJobFailureCopy(
              effectiveError,
              t('ai.loading.fallbackError'),
              locale,
              messages,
            );

  const chipLabel =
    uiState === 'queued'
      ? t('ai.loading.chipQueued')
      : uiState === 'preparing'
        ? t('ai.loading.chipPreparing')
        : uiState === 'succeeded'
          ? t('ai.loading.chipSucceeded')
          : t('ai.loading.chipFailed');

  const savedReassuranceText = t('ai.loading.dataSavedReassurance');
  const hasSavedReassurance =
    /your information has been saved/i.test(statusText) ||
    statusText.includes(savedReassuranceText);

  const requiresSignInRecovery = Boolean(
    resolvedPollFailure && resolvedPollFailure.requiresSignIn,
  );
  const isPollRecovery = Boolean(
    resolvedPollFailure && resolvedPollFailure.retryable,
  );
  const canRetry =
    uiState === 'failed_retryable' &&
    (isPollRecovery ||
      (!activePollFailure &&
        Boolean(onRetryJob) &&
        (effectiveRetryable || Boolean(effectiveError?.retryable))));

  const handleRetry = () => {
    if (isPollRecovery) {
      setPollFailure(null);
      return;
    }
    onRetryJob?.();
  };

  const clampedSkeletonCount = Math.max(1, Math.min(8, skeletonCount));

  return (
    <section
      aria-busy={isActive ? 'true' : 'false'}
      aria-live="polite"
      role="status"
      data-variant={variant}
      data-state={uiState}
      className={cn(
        'rounded-lg border p-4 transition-colors duration-(--duration-normal) motion-reduce:transition-none',
        uiState === 'failed_retryable'
          ? 'border-feedback-danger-border bg-feedback-danger-background text-feedback-danger-text'
          : uiState === 'succeeded'
            ? 'border-feedback-success-border bg-feedback-success-background text-feedback-success-text'
            : 'border-ai-border bg-ai-surface text-ai-text',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 shrink-0">
            {isActive ? (
              <SpinnerIcon className="text-ai-icon" />
            ) : uiState === 'succeeded' ? (
              <CheckCircleIcon className="text-feedback-success-icon" />
            ) : (
              <AlertCircleIcon className="text-feedback-danger-icon" />
            )}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-label-lg font-medium" dir="auto">
                {title}
              </p>
              <span
                className={cn(
                  'inline-flex items-center rounded-full border px-2 py-0.5 text-2xs font-medium',
                  uiState === 'failed_retryable'
                    ? 'border-feedback-danger-border bg-feedback-danger-background text-feedback-danger-text'
                    : uiState === 'succeeded'
                      ? 'border-feedback-success-border bg-feedback-success-background text-feedback-success-text'
                      : 'border-feedback-info-border bg-feedback-info-background text-feedback-info-text',
                )}
              >
                {chipLabel}
              </span>
            </div>
            <p className="text-body-sm text-text-secondary" dir="auto">
              {statusText}
            </p>
            {uiState === 'failed_retryable' && !hasSavedReassurance && (
              <p className="text-body-sm font-medium" dir="auto">
                {savedReassuranceText}
              </p>
            )}
          </div>
        </div>

        {uiState === 'failed_retryable' && requiresSignInRecovery ? (
          onSignInRecovery ? (
            <Button size="sm" variant="secondary" onClick={onSignInRecovery}>
              {t('ai.loading.signIn')}
            </Button>
          ) : (
            <Link
              href={signInHref}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-border-default bg-action-secondary-background px-3 text-label-sm font-medium leading-none text-action-secondary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-secondary-background-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {t('ai.loading.signIn')}
            </Link>
          )
        ) : uiState === 'failed_retryable' && canRetry ? (
          <Button size="sm" variant="secondary" onClick={handleRetry}>
            {t('ai.loading.retry')}
          </Button>
        ) : null}
      </div>

      {variant === 'full_section_skeleton' && isActive && (
        <div className="mt-4 space-y-3" aria-hidden="true">
          {Array.from({ length: clampedSkeletonCount }, (_, idx) => (
            <div
              key={idx}
              className={cn(
                'h-4 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none',
                idx === clampedSkeletonCount - 1 ? 'w-2/3' : 'w-full',
              )}
            />
          ))}
        </div>
      )}
    </section>
  );
}
