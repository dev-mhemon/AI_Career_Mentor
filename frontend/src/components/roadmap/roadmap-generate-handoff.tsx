'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  ApiError,
  createIdempotencyKey,
  generateRoadmap,
  getJobStatus,
  type CareerLevel,
  type GenerateRoadmapRequestDTO,
  type JobAcceptedDTO,
  type JobStatusDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type MappedError,
} from '@/lib/api/error-mapper';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { AILoadingState } from '@/components/ui/ai-loading-state';
import { Alert } from '@/components/ui/alert';
import { Button, type ButtonSize } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { SparklesIcon } from '@/components/ui/icons';

const SAFE_RESOURCE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const MISSING_PROFILE_FIELD_KEYS: Readonly<Record<string, MessageKey>> = {
  current_role: 'roadmap.generate.missingFieldLabels.current_role',
  current_role_title: 'roadmap.generate.missingFieldLabels.current_role',
  experience_level: 'roadmap.generate.missingFieldLabels.experience_level',
  existing_skills: 'roadmap.generate.missingFieldLabels.existing_skills',
  skills: 'roadmap.generate.missingFieldLabels.existing_skills',
  learning_preference: 'roadmap.generate.missingFieldLabels.learning_preference',
  preferred_daily_hours:
    'roadmap.generate.missingFieldLabels.preferred_daily_hours',
  timezone: 'roadmap.generate.missingFieldLabels.timezone',
  active_career_goal: 'roadmap.generate.missingFieldLabels.active_career_goal',
};

/**
 * Builds the R17 clarification URL carrying strictly resource IDs (`goalId` and optional `jobId`),
 * never free-text goals, tokens, or PII.
 */
export function buildOnboardingClarifyUrl(
  goalId: string,
  jobId?: string | null,
): string {
  const params = new URLSearchParams();
  params.set('goalId', goalId.trim());
  if (typeof jobId === 'string' && jobId.trim().length > 0) {
    params.set('jobId', jobId.trim());
  }
  return `/onboarding/clarify?${params.toString()}`;
}

/**
 * Validates an async roadmap generation job result before navigation (`C09` R17).
 * Rejects mismatched `kind`, non-roadmap `result_ref.type`, or empty/malformed `result_ref.id`.
 */
export function validateRoadmapJobResult(
  status: Pick<JobStatusDTO, 'kind' | 'result_ref'>,
):
  | { ok: true; roadmapId: string }
  | { ok: false; reason: 'invalid_kind' | 'invalid_type' | 'missing_id' } {
  if (status.kind !== 'roadmap_generate') {
    return { ok: false, reason: 'invalid_kind' };
  }
  if (!status.result_ref || status.result_ref.type !== 'roadmap') {
    return { ok: false, reason: 'invalid_type' };
  }
  const roadmapId =
    typeof status.result_ref.id === 'string' ? status.result_ref.id.trim() : '';
  if (!roadmapId || !SAFE_RESOURCE_ID_RE.test(roadmapId)) {
    return { ok: false, reason: 'missing_id' };
  }
  return { ok: true, roadmapId };
}

export function isValidInitialRoadmapJob(
  job: JobAcceptedDTO | JobStatusDTO | null | undefined,
): job is JobAcceptedDTO | JobStatusDTO {
  if (!job || typeof job.job_id !== 'string' || !job.job_id.trim()) {
    return false;
  }
  const isStatusSnapshot = 'result_ref' in job || job.status === 'succeeded';
  if (isStatusSnapshot) {
    return job.kind === 'roadmap_generate';
  }
  if (job.kind !== undefined && job.kind !== 'roadmap_generate') {
    return false;
  }
  return true;
}

/**
 * Classifies whether a job status read failure definitively establishes that the job
 * cannot be polled (`EP-J01`: `404 JOB_NOT_FOUND`, `400 INVALID_FORMAT`, or `403`).
 * Any other failure (e.g. `401`, `409`, `422`, `429`, `5xx`, network error) is treated as
 * unresolved so the accepted job identity is preserved and duplicate `EP-R01` POSTs stay blocked.
 */
export function isDefinitiveJobUnavailableApiError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.code === 'JOB_NOT_FOUND' ||
      err.statusCode === 404 ||
      err.statusCode === 400 ||
      err.statusCode === 403)
  );
}

/**
 * Classifies an `ApiErrorSource` (raw or server-mapped) using the same definitive-unavailable
 * contract as live `EP-J01` reads (`JOB_NOT_FOUND`, `404`, `400`, `403`).
 */
export function isDefinitiveJobUnavailableSource(
  source: ApiErrorSource | null | undefined,
): boolean {
  if (!source) return false;
  if (source.kind === 'raw') {
    return isDefinitiveJobUnavailableApiError(source.error);
  }
  const { code, status } = source.error;
  return (
    code === 'JOB_NOT_FOUND' ||
    status === 404 ||
    status === 400 ||
    status === 403
  );
}

function isNonRetryableFailedJob(
  job: JobAcceptedDTO | JobStatusDTO | null,
): boolean {
  if (!job || job.status !== 'failed') {
    return false;
  }
  const jobRetryable = 'retryable' in job && Boolean(job.retryable);
  const errorRetryable = 'error' in job && Boolean(job.error?.retryable);
  return !jobRetryable && !errorRetryable;
}

function syncBrowserClarifyUrl(goalId: string, jobId?: string | null): void {
  if (typeof window === 'undefined' || !goalId.trim()) return;
  try {
    const nextUrl = buildOnboardingClarifyUrl(goalId, jobId);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // Restricted browser history contexts should never break generation flow.
  }
}

export interface RoadmapGenerateHandoffProps {
  /** Authenticated Bearer token passed from a Server Component or verified client session. */
  accessToken?: string;
  /** Confirmed career goal UUID (`EP-R01` `career_goal_id`). */
  careerGoalId: string;
  /** Target career level (`junior` | `mid` | `senior`), required by `EP-R01`. */
  targetLevel: CareerLevel;
  /** Explicit level confirmation flag (`true` required by `EP-R01`). */
  levelConfirmed?: boolean;
  /** Feature gate status from `effective_access.roadmap_generator`. */
  featureEnabled?: boolean;
  /** Disables the trigger control externally (e.g. incomplete prerequisite form or unselected goal). */
  disabled?: boolean;
  /** Custom CTA label. */
  buttonLabel?: string;
  /** CTA button size (`md` default for standalone onboarding; `sm` for compact card footers). */
  buttonSize?: ButtonSize;
  /** Resumed job hydrated from `/onboarding/clarify?goalId=...&jobId=...` on reload (never re-submits EP-R01). */
  initialJob?: JobAcceptedDTO | JobStatusDTO | null;
  /** Accepted job ID from the URL when the initial status read failed transiently, enabling `EP-J01` retry without re-submitting `EP-R01`. */
  initialJobId?: string | null;
  /** Unavailable/failed status when attempting to resume a `jobId` from the URL on reload. */
  initialJobError?: ApiErrorSource | null;
  /** When true (Screen 11 onboarding flow), syncs the browser URL to `/onboarding/clarify?goalId=<id>&jobId=<jobId>` after 202. */
  syncClarifyUrl?: boolean;
  /** Optional already-known roadmap ID linked to this goal (prevents duplicate generation). */
  existingRoadmapId?: string | null;
  /** Link destination when `PROFILE_INCOMPLETE` is returned (defaults to `'/onboarding'`). */
  profileRecoveryHref?: string;
  /** Link destination when `ROADMAP_LIMIT_REACHED` is returned (defaults to `'/roadmaps'`). */
  manageRoadmapsHref?: string;
  /** Link destination when `GOAL_NOT_CONFIRMED` / `LEVEL_NOT_CONFIRMED` is returned and no inline refresh replaces the view. */
  goalRecoveryHref?: string;
  /** Optional secondary action rendered alongside the primary CTA in default layout (e.g. "Skip to Dashboard"). */
  secondaryAction?: ReactNode;
  /** Optional callback to refresh goal state on `GOAL_NOT_CONFIRMED` / `INVALID_STATE_TRANSITION` / `LEVEL_NOT_CONFIRMED`. */
  onRefreshGoal?: (error?: unknown) => Promise<void> | void;
  /** Optional callback to reconcile existing roadmap state on `ROADMAP_EXISTS_FOR_GOAL` / `RESOURCE_CONFLICT`. */
  onReconcileExistingRoadmap?: () => Promise<string | null | void> | void;
  /** Optional callback fired when `EP-R01` returns `202 JobAcceptedDTO`. */
  onJobAccepted?: (job: JobAcceptedDTO) => void;
  /** Optional callback fired when the owned generation job changes status or is cleared (unavailable/invalid). */
  onJobStatusChange?: (job: JobAcceptedDTO | JobStatusDTO | null) => void;
  /** Optional sign-in destination when `EP-J01` polling returns `401 AUTH_REQUIRED`. */
  signInHref?: string;
  /** Optional custom auth-recovery handler invoked when the learner activates sign-in recovery after `401 AUTH_REQUIRED`. */
  onSignInRecovery?: () => void;
  /** Optional custom `EP-R01` invoker (e.g. via Server Action glue when `accessToken` is kept server-side). */
  onGenerateRoadmap?: (
    body: GenerateRoadmapRequestDTO,
    idempotencyKey: string,
  ) => Promise<JobAcceptedDTO>;
  /** Optional navigation override (defaults to `router.replace('/roadmaps/${id}/draft')`). */
  onNavigateToDraft?: (roadmapId: string) => void;
  /** Optional custom job poller for tests or Server Action glue. */
  pollJobStatus?: (jobId: string, signal: AbortSignal) => Promise<JobStatusDTO>;
  /** Optional layout compositor for embedding the trigger and conditional status slot in a card footer. */
  renderLayout?: (parts: {
    trigger: ReactNode;
    status: ReactNode | null;
    isGenerating: boolean;
  }) => ReactNode;
  className?: string;
}

type HandoffErrorSource =
  | ApiErrorSource
  | { kind: 'missing_id' }
  | { kind: 'invalid_result' }
  | { kind: 'job_unavailable'; detail?: ApiErrorSource }
  | { kind: 'job_read_error'; detail: ApiErrorSource };

const DETERMINISTIC_HTTP_STATUSES = new Set([400, 403, 404, 409, 422]);

/**
 * Reusable `EP-R01` (`POST /api/v1/roadmaps/generate`) + `EP-J01` (`AILoadingState`) handoff
 * for Screen 11 (`/onboarding/clarify`), Career Profile, and Roadmaps Hub empty state.
 * Navigates via `router.replace('/roadmaps/[id]/draft')` only after validating `kind` and `result_ref`.
 */
export function RoadmapGenerateHandoff({
  accessToken = '',
  careerGoalId,
  targetLevel,
  levelConfirmed = true,
  featureEnabled = true,
  disabled = false,
  buttonLabel,
  buttonSize = 'md',
  initialJob = null,
  initialJobId = null,
  initialJobError = null,
  syncClarifyUrl = false,
  existingRoadmapId = null,
  profileRecoveryHref = '/onboarding',
  manageRoadmapsHref = '/roadmaps',
  goalRecoveryHref = '/career-profile',
  secondaryAction,
  onRefreshGoal,
  onReconcileExistingRoadmap,
  onJobAccepted,
  onJobStatusChange,
  signInHref,
  onSignInRecovery,
  onGenerateRoadmap,
  onNavigateToDraft,
  pollJobStatus,
  renderLayout,
  className,
}: RoadmapGenerateHandoffProps) {
  const { locale, messages, t } = useI18n();
  const router = useRouter();
  const resolvedButtonLabel = buttonLabel ?? t('roadmap.generate.buttonLabel');

  const initialJobHasWrongKind =
    initialJob !== null && !isValidInitialRoadmapJob(initialJob);
  const validInitialJob = isValidInitialRoadmapJob(initialJob)
    ? initialJob
    : null;
  const trimmedInitialJobId =
    typeof initialJobId === 'string' && initialJobId.trim().length > 0
      ? initialJobId.trim()
      : null;
  const hasUnresolvedInitialJobReadError = Boolean(
    !validInitialJob &&
      !initialJobHasWrongKind &&
      trimmedInitialJobId &&
      initialJobError &&
      !isDefinitiveJobUnavailableSource(initialJobError),
  );

  const [submitting, setSubmitting] = useState(false);
  const [navigatingToDraft, setNavigatingToDraft] = useState(false);
  const [pendingResumeJobId, setPendingResumeJobId] = useState<string | null>(
    () => (hasUnresolvedInitialJobReadError ? trimmedInitialJobId : null),
  );
  const [retryingJobRead, setRetryingJobRead] = useState(false);
  const [localJobState, setLocalJobState] = useState<{
    job: JobAcceptedDTO | JobStatusDTO | null;
    dismissedJobId: string | null;
  }>(() => ({
    job: validInitialJob,
    dismissedJobId: null,
  }));
  const acceptedJob =
    localJobState.job !== null
      ? localJobState.job
      : validInitialJob &&
          validInitialJob.job_id !== localJobState.dismissedJobId
        ? validInitialJob
        : null;
  const [jobTerminated, setJobTerminated] = useState<boolean>(() =>
    validInitialJob
      ? validInitialJob.status === 'failed' ||
        validInitialJob.status === 'succeeded'
      : false,
  );
  const [reconciledRoadmapId, setReconciledRoadmapId] = useState<string | null>(
    () => existingRoadmapId,
  );
  const [errorSource, setErrorSource] = useState<HandoffErrorSource | null>(
    () => {
      if (initialJobHasWrongKind) {
        return { kind: 'job_unavailable' };
      }
      if (hasUnresolvedInitialJobReadError && initialJobError) {
        return { kind: 'job_read_error', detail: initialJobError };
      }
      if (initialJobError) {
        return { kind: 'job_unavailable', detail: initialJobError };
      }
      return null;
    },
  );
  const [errorResetKey, setErrorResetKey] = useState(0);

  // Reuses the same client UUID only when retrying an ambiguous/transient HTTP submission
  // of the identical payload; cleared on `202` acceptance, deterministic rejection, or confirmed `429 RATE_LIMITED`.
  const pendingKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const activeJobIdRef = useRef<string | null>(
    validInitialJob?.job_id ?? null,
  );
  const submittingRef = useRef(false);
  const retryingJobReadRef = useRef(false);
  const resumeAbortRef = useRef<AbortController | null>(null);
  const navigatedJobIdRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const onNavigateToDraftRef = useRef(onNavigateToDraft);
  const onJobStatusChangeRef = useRef(onJobStatusChange);
  const routerRef = useRef(router);

  useEffect(() => {
    onNavigateToDraftRef.current = onNavigateToDraft;
    onJobStatusChangeRef.current = onJobStatusChange;
    routerRef.current = router;
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      resumeAbortRef.current?.abort();
      resumeAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (acceptedJob?.job_id) {
      activeJobIdRef.current = acceptedJob.job_id;
    }
  }, [acceptedJob?.job_id]);

  const navigateToDraft = (roadmapId: string, jobId?: string) => {
    const dedupeKey = jobId ?? roadmapId;
    if (navigatedJobIdRef.current === dedupeKey) {
      return;
    }
    navigatedJobIdRef.current = dedupeKey;
    if (isMountedRef.current) {
      setNavigatingToDraft(true);
    }
    if (onNavigateToDraftRef.current) {
      onNavigateToDraftRef.current(roadmapId);
      return;
    }
    const targetPath = `/roadmaps/${encodeURIComponent(roadmapId)}/draft`;
    if (typeof routerRef.current.replace === 'function') {
      routerRef.current.replace(targetPath);
      return;
    }
    routerRef.current.push(targetPath);
  };

  // Handle a resumed job that already reached `succeeded` before page hydration.
  useEffect(() => {
    if (
      !validInitialJob ||
      validInitialJob.status !== 'succeeded' ||
      !('result_ref' in validInitialJob)
    ) {
      return;
    }
    const check = validateRoadmapJobResult(validInitialJob);
    if (check.ok) {
      navigateToDraft(check.roadmapId, validInitialJob.job_id);
      return;
    }
    // Schedule state update asynchronously to satisfy React 19 effect lint rules.
    queueMicrotask(() => {
      if (!isMountedRef.current) return;
      setLocalJobState({ job: null, dismissedJobId: validInitialJob.job_id });
      setJobTerminated(true);
      setErrorSource({
        kind: check.reason === 'missing_id' ? 'missing_id' : 'invalid_result',
      });
      onJobStatusChangeRef.current?.(null);
    });
  }, [validInitialJob]);

  const effectiveRoadmapId = existingRoadmapId ?? reconciledRoadmapId;
  const hasNonRetryableFailure = isNonRetryableFailedJob(acceptedJob);

  const mappedError: MappedError | null =
    errorSource === null
      ? null
      : errorSource.kind === 'missing_id'
        ? {
            message: t('roadmap.generate.missingIdError'),
            tone: 'warning',
            status: null,
            fieldErrors: {},
            retryAfterSeconds: null,
            retryable: false,
            requiresSignIn: false,
          }
        : errorSource.kind === 'invalid_result'
          ? {
              message: t('roadmap.generate.invalidResultError'),
              tone: 'warning',
              status: null,
              fieldErrors: {},
              retryAfterSeconds: null,
              retryable: false,
              requiresSignIn: false,
            }
          : errorSource.kind === 'job_read_error'
            ? resolveApiError(errorSource.detail, { locale, messages })
            : errorSource.kind === 'job_unavailable'
              ? {
                  message: t('roadmap.generate.jobUnavailableError'),
                  tone: 'warning',
                  status: 404,
                  code: 'JOB_NOT_FOUND',
                  fieldErrors: {},
                  retryAfterSeconds: null,
                  retryable: false,
                  requiresSignIn: false,
                }
              : resolveApiError(errorSource, { locale, messages });

  const retryInitialJobRead = async () => {
    const jobIdToRead = pendingResumeJobId;
    if (!jobIdToRead || retryingJobReadRef.current) {
      return;
    }
    resumeAbortRef.current?.abort();
    const controller = new AbortController();
    resumeAbortRef.current = controller;
    retryingJobReadRef.current = true;
    setRetryingJobRead(true);

    try {
      const status = pollJobStatus
        ? await pollJobStatus(jobIdToRead, controller.signal)
        : await getJobStatus(accessToken, jobIdToRead, {
            signal: controller.signal,
          });
      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }
      if (status.kind !== 'roadmap_generate') {
        setPendingResumeJobId(null);
        setErrorSource({ kind: 'job_unavailable' });
        return;
      }
      if (status.status === 'succeeded') {
        setPendingResumeJobId(null);
        const validation = validateRoadmapJobResult(status);
        if (!validation.ok) {
          setJobTerminated(true);
          setLocalJobState({ job: null, dismissedJobId: status.job_id });
          setErrorSource({
            kind:
              validation.reason === 'missing_id'
                ? 'missing_id'
                : 'invalid_result',
          });
          onJobStatusChange?.(null);
          return;
        }
        activeJobIdRef.current = status.job_id;
        setJobTerminated(true);
        setErrorSource(null);
        onJobStatusChange?.(status);
        navigateToDraft(validation.roadmapId, status.job_id);
        return;
      }
      setPendingResumeJobId(null);
      setErrorSource(null);
      activeJobIdRef.current = status.job_id;
      navigatedJobIdRef.current = null;
      setJobTerminated(status.status === 'failed');
      setLocalJobState({ job: status, dismissedJobId: null });
      onJobStatusChange?.(status);
    } catch (err) {
      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }
      if (isDefinitiveJobUnavailableApiError(err)) {
        setPendingResumeJobId(null);
        setErrorSource({ kind: 'job_unavailable', detail: rawApiError(err) });
      } else {
        setErrorSource({
          kind: 'job_read_error',
          detail: rawApiError(err),
        });
        setErrorResetKey((prev) => prev + 1);
      }
    } finally {
      if (resumeAbortRef.current === controller) {
        resumeAbortRef.current = null;
      }
      retryingJobReadRef.current = false;
      if (isMountedRef.current) {
        setRetryingJobRead(false);
      }
    }
  };

  const startGeneration = async (forceFreshKey: boolean) => {
    const trimmedGoalId = careerGoalId.trim();
    if (
      !trimmedGoalId ||
      !targetLevel ||
      levelConfirmed !== true ||
      !featureEnabled ||
      disabled ||
      submitting ||
      navigatingToDraft ||
      submittingRef.current ||
      Boolean(pendingResumeJobId) ||
      Boolean(effectiveRoadmapId) ||
      hasNonRetryableFailure
    ) {
      return;
    }

    const payload: GenerateRoadmapRequestDTO = {
      career_goal_id: trimmedGoalId,
      target_level: targetLevel,
      level_confirmed: true,
    };
    const signature = JSON.stringify(payload);
    const idempotencyKey =
      !forceFreshKey && pendingKeyRef.current?.signature === signature
        ? pendingKeyRef.current.key
        : createIdempotencyKey();

    pendingKeyRef.current = { signature, key: idempotencyKey };
    submittingRef.current = true;
    setSubmitting(true);
    setErrorSource(null);

    try {
      const job = onGenerateRoadmap
        ? await onGenerateRoadmap(payload, idempotencyKey)
        : await generateRoadmap(accessToken, payload, idempotencyKey);
      pendingKeyRef.current = null;
      if (!isMountedRef.current) {
        return;
      }
      activeJobIdRef.current = job.job_id;
      navigatedJobIdRef.current = null;
      setJobTerminated(false);
      setLocalJobState({ job, dismissedJobId: null });
      if (syncClarifyUrl) {
        syncBrowserClarifyUrl(trimmedGoalId, job.job_id);
      }
      onJobAccepted?.(job);
      onJobStatusChange?.(job);
    } catch (err) {
      const errCode = err instanceof ApiError ? err.code : undefined;
      if (
        err instanceof ApiError &&
        (DETERMINISTIC_HTTP_STATUSES.has(err.statusCode) ||
          errCode === 'IDEMPOTENCY_KEY_REUSED' ||
          (err.statusCode === 429 && errCode === 'RATE_LIMITED'))
      ) {
        pendingKeyRef.current = null;
      }
      if (!isMountedRef.current) {
        return;
      }
      setErrorSource(rawApiError(err));
      setErrorResetKey((prev) => prev + 1);

      if (
        errCode === 'GOAL_NOT_CONFIRMED' ||
        errCode === 'INVALID_STATE_TRANSITION' ||
        errCode === 'LEVEL_NOT_CONFIRMED'
      ) {
        try {
          await onRefreshGoal?.(err);
        } catch {
          // Keep the mapped conflict alert visible if refresh fails.
        }
      } else if (
        errCode === 'ROADMAP_EXISTS_FOR_GOAL' ||
        errCode === 'RESOURCE_CONFLICT'
      ) {
        try {
          const foundId = await onReconcileExistingRoadmap?.();
          if (
            isMountedRef.current &&
            typeof foundId === 'string' &&
            SAFE_RESOURCE_ID_RE.test(foundId.trim())
          ) {
            setReconciledRoadmapId(foundId.trim());
          }
        } catch {
          // Keep the mapped conflict alert visible if reconciliation fails.
        }
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleJobTerminal = (status: JobStatusDTO) => {
    if (!isMountedRef.current || activeJobIdRef.current !== status.job_id) {
      return;
    }
    setJobTerminated(true);
    if (status.status !== 'succeeded') {
      setLocalJobState({ job: status, dismissedJobId: null });
      onJobStatusChange?.(status);
      return;
    }
    const validation = validateRoadmapJobResult(status);
    if (!validation.ok) {
      setLocalJobState({ job: null, dismissedJobId: status.job_id });
      setErrorSource({
        kind:
          validation.reason === 'missing_id' ? 'missing_id' : 'invalid_result',
      });
      onJobStatusChange?.(null);
      return;
    }
    onJobStatusChange?.(status);
    navigateToDraft(validation.roadmapId, status.job_id);
  };

  const handleJobPollError = (err: unknown) => {
    if (!isMountedRef.current) return;
    if (isDefinitiveJobUnavailableApiError(err)) {
      setJobTerminated(true);
      setLocalJobState({
        job: null,
        dismissedJobId: activeJobIdRef.current,
      });
      setErrorSource({ kind: 'job_unavailable', detail: rawApiError(err) });
      onJobStatusChange?.(null);
    }
  };

  const wrappedPollJobStatus = async (
    jobId: string,
    signal: AbortSignal,
  ): Promise<JobStatusDTO> => {
    const status = pollJobStatus
      ? await pollJobStatus(jobId, signal)
      : await getJobStatus(accessToken, jobId, { signal });
    if (
      isMountedRef.current &&
      !signal.aborted &&
      activeJobIdRef.current === jobId
    ) {
      if (status.status === 'failed' || status.status === 'succeeded') {
        setJobTerminated(true);
      }
      if (status.status === 'failed') {
        setLocalJobState({ job: status, dismissedJobId: null });
      }
      if (status.status === 'queued' || status.status === 'preparing') {
        onJobStatusChange?.(status);
      }
    }
    return status;
  };

  const isJobActive =
    acceptedJob !== null &&
    !jobTerminated &&
    (acceptedJob.status === 'queued' || acceptedJob.status === 'preparing');

  // Build context-aware recovery metadata for documented error codes (Section 9).
  let alertTitle: string | undefined;
  let alertAction:
    | { label: string; onClick?: () => void; href?: string }
    | undefined;
  let extraErrorNote: string | null = null;

  if (mappedError) {
    const code = mappedError.code;
    if (errorSource && 'kind' in errorSource && errorSource.kind === 'job_unavailable') {
      alertTitle = t('onboarding.clarify.jobUnavailableTitle');
      alertAction = effectiveRoadmapId
        ? {
            label: t('roadmap.generate.openExistingRoadmapLink'),
            href: `/roadmaps/${encodeURIComponent(effectiveRoadmapId)}`,
          }
        : {
            label: t('onboarding.clarify.openRoadmaps'),
            href: '/roadmaps',
          };
    } else if (
      errorSource &&
      'kind' in errorSource &&
      errorSource.kind === 'job_read_error'
    ) {
      if (mappedError.requiresSignIn) {
        const returnUrl = careerGoalId.trim()
          ? buildOnboardingClarifyUrl(
              careerGoalId,
              acceptedJob?.job_id ?? pendingResumeJobId,
            )
          : null;
        alertAction = {
          label: t('ai.loading.signIn'),
          href:
            signInHref ??
            (returnUrl
              ? `/login?next=${encodeURIComponent(returnUrl)}`
              : '/login'),
        };
      } else if (effectiveRoadmapId) {
        alertAction = {
          label: t('roadmap.generate.openExistingRoadmapLink'),
          href: `/roadmaps/${encodeURIComponent(effectiveRoadmapId)}`,
        };
      }
    } else if (code === 'PROFILE_INCOMPLETE') {
      const rawFields = Object.keys(mappedError.fieldErrors);
      if (rawFields.length > 0) {
        const readable = rawFields
          .map((f) => {
            const key = MISSING_PROFILE_FIELD_KEYS[f];
            return key ? t(key) : null;
          })
          .filter((v): v is string => v !== null);
        if (readable.length > 0) {
          extraErrorNote = t('roadmap.generate.missingProfileFieldsPrefix', {
            fields: readable.join(', '),
          });
        }
      }
      alertAction = {
        label: t('roadmap.generate.completeProfileLink'),
        href: profileRecoveryHref,
      };
    } else if (
      code === 'GOAL_NOT_CONFIRMED' ||
      code === 'LEVEL_NOT_CONFIRMED' ||
      code === 'INVALID_STATE_TRANSITION'
    ) {
      alertAction = {
        label: t('roadmap.generate.reviewGoalLink'),
        href: goalRecoveryHref,
      };
    } else if (code === 'ROADMAP_LIMIT_REACHED') {
      alertAction = {
        label:
          manageRoadmapsHref === '/career-profile'
            ? t('roadmap.generate.manageGoalsLink')
            : t('roadmap.generate.manageRoadmapsLink'),
        href: manageRoadmapsHref,
      };
    } else if (
      code === 'ROADMAP_EXISTS_FOR_GOAL' ||
      code === 'RESOURCE_CONFLICT'
    ) {
      alertAction = effectiveRoadmapId
        ? {
            label: t('roadmap.generate.openExistingRoadmapLink'),
            href: `/roadmaps/${encodeURIComponent(effectiveRoadmapId)}`,
          }
        : {
            label: t('onboarding.clarify.openRoadmaps'),
            href: '/roadmaps',
          };
    } else if (code === 'IDEMPOTENCY_KEY_REUSED') {
      alertAction = {
        label: t('roadmap.generate.startFreshAttempt'),
        onClick: () => void startGeneration(true),
      };
    } else if (mappedError.requiresSignIn) {
      const returnUrl = careerGoalId.trim()
        ? buildOnboardingClarifyUrl(
            careerGoalId,
            acceptedJob?.job_id ?? pendingResumeJobId,
          )
        : null;
      alertAction = {
        label: t('ai.loading.signIn'),
        href:
          signInHref ??
          (returnUrl
            ? `/login?next=${encodeURIComponent(returnUrl)}`
            : '/login'),
      };
    } else if (
      errorSource &&
      'kind' in errorSource &&
      (errorSource.kind === 'missing_id' ||
        errorSource.kind === 'invalid_result')
    ) {
      alertAction = {
        label: t('onboarding.clarify.openRoadmaps'),
        href: '/roadmaps',
      };
    }
  }

  const jobSignInRecoveryHref =
    signInHref ??
    (careerGoalId.trim() && acceptedJob?.job_id
      ? `/login?next=${encodeURIComponent(
          buildOnboardingClarifyUrl(careerGoalId, acceptedJob.job_id),
        )}`
      : '/login');

  const hasStatusContent =
    !featureEnabled || mappedError !== null || acceptedJob !== null;
  const statusSlot = hasStatusContent ? (
    <>
      {!featureEnabled && (
        <Alert
          variant="info"
          role="status"
          title={t('roadmap.generate.pausedTitle')}
        >
          {t('roadmap.generate.pausedMessage')}
        </Alert>
      )}

      {mappedError && (
        <Alert
          variant={
            mappedError.tone === 'info'
              ? 'info'
              : mappedError.tone === 'warning'
                ? 'warning'
                : 'error_retryable'
          }
          role="alert"
          title={alertTitle}
          retryAfterSeconds={mappedError.retryAfterSeconds}
          resetKey={errorResetKey}
          onRetry={
            pendingResumeJobId && !mappedError.requiresSignIn
              ? !retryingJobRead
                ? () => void retryInitialJobRead()
                : undefined
              : mappedError.retryable &&
                  featureEnabled &&
                  !disabled &&
                  !effectiveRoadmapId
                ? () => void startGeneration(false)
                : undefined
          }
          retryLabel={t('roadmap.common.tryAgain')}
          action={alertAction}
        >
          <p>{mappedError.message}</p>
          {extraErrorNote ? <p className="mt-1 font-medium">{extraErrorNote}</p> : null}
        </Alert>
      )}

      {acceptedJob ? (
        <AILoadingState
          job={acceptedJob}
          title={t('roadmap.generate.loadingTitle')}
          variant="full_section_skeleton"
          accessToken={accessToken}
          pollJobStatus={wrappedPollJobStatus}
          onJobTerminal={handleJobTerminal}
          onJobPollError={handleJobPollError}
          onRetryJob={
            effectiveRoadmapId ? undefined : () => void startGeneration(false)
          }
          signInHref={jobSignInRecoveryHref}
          onSignInRecovery={onSignInRecovery}
        />
      ) : null}
    </>
  ) : null;

  const triggerButton = (
    <Button
      type="button"
      variant="primary"
      size={buttonSize}
      loading={submitting || navigatingToDraft}
      loadingText={t('roadmap.generate.startingLoading')}
      disabled={
        !featureEnabled ||
        disabled ||
        !careerGoalId.trim() ||
        !targetLevel ||
        levelConfirmed !== true ||
        Boolean(pendingResumeJobId) ||
        Boolean(effectiveRoadmapId) ||
        hasNonRetryableFailure ||
        submitting ||
        navigatingToDraft ||
        isJobActive
      }
      onClick={() => void startGeneration(false)}
      className={cn(
        buttonSize === 'sm'
          ? 'h-9 rounded-xl px-3.5 py-2 text-sm leading-none whitespace-nowrap'
          : 'min-h-11 w-full whitespace-normal text-center leading-snug sm:w-auto sm:whitespace-nowrap sm:leading-none',
      )}
    >
      <SparklesIcon
        className="block h-4 w-4 shrink-0"
        aria-hidden="true"
        data-icon="sparkles"
      />
      <span>{resolvedButtonLabel}</span>
    </Button>
  );

  if (renderLayout) {
    return (
      <>
        {renderLayout({
          trigger: triggerButton,
          status: statusSlot,
          isGenerating: submitting || isJobActive,
        })}
      </>
    );
  }

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      {statusSlot}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {triggerButton}
        {secondaryAction}
      </div>
    </div>
  );
}
