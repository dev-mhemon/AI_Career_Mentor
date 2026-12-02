import Link from 'next/link';
import { redirect } from 'next/navigation';
import { withSingleSessionRefresh } from '@/lib/auth/actions';
import {
  sanitizeLoginNextPath,
  sanitizeLoginRedirectUrl,
} from '@/lib/auth/next-path';
import { getAppSessionStateResult } from '@/lib/auth/user';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  ApiError,
  dispatchM05Operation,
  type JobStatusDTO,
  type M05OperationInput,
  type M05OperationName,
  type M05OperationOutput,
} from '@/lib/api/client';
import {
  mapApiError,
  mappedApiErrorSource,
  toActionFailure,
  type ActionResult,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { getServerTranslations } from '@/lib/i18n/server';
import { GoalClarifyForm } from '@/components/onboarding/goal-clarify-form';
import { Alert } from '@/components/ui/alert';

export const dynamic = 'force-dynamic';

/** Operations permitted on Screen 11 (`/onboarding/clarify`): EP-C03..C05, EP-R01, EP-J01. */
const ALLOWED_OPERATIONS: ReadonlySet<M05OperationName> = new Set([
  'getCareerGoal',
  'submitGoalClarification',
  'confirmCareerGoal',
  'generateRoadmap',
  'getJobStatus',
]);

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

function isNextRedirect(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  if (
    'digest' in err &&
    typeof (err as { digest: unknown }).digest === 'string' &&
    (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  ) {
    return true;
  }
  return err instanceof Error && err.message === 'NEXT_REDIRECT';
}

function readSingleParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds and validates a safe `/login?next=/onboarding/clarify?...` redirect destination
 * preserving `goalId` and optional `jobId` for R17 job recovery across session expiration.
 */
function buildSafeClarifyLoginRedirect(
  goalId: string,
  jobId?: string | null,
): string {
  const trimmedGoalId = goalId.trim();
  if (!trimmedGoalId || CONTROL_CHAR_RE.test(trimmedGoalId)) {
    return '/login';
  }
  const trimmedJobId = typeof jobId === 'string' ? jobId.trim() : '';
  const hasSafeJobId =
    trimmedJobId.length > 0 && !CONTROL_CHAR_RE.test(trimmedJobId);

  if (hasSafeJobId) {
    const withJobParams = new URLSearchParams();
    withJobParams.set('goalId', trimmedGoalId);
    withJobParams.set('jobId', trimmedJobId);
    const safeWithJob = sanitizeLoginNextPath(
      `/onboarding/clarify?${withJobParams.toString()}`,
    );
    if (safeWithJob) {
      return `/login?next=${encodeURIComponent(safeWithJob)}`;
    }
  }

  const goalOnlyParams = new URLSearchParams();
  goalOnlyParams.set('goalId', trimmedGoalId);
  const safeGoalOnly = sanitizeLoginNextPath(
    `/onboarding/clarify?${goalOnlyParams.toString()}`,
  );
  return safeGoalOnly
    ? `/login?next=${encodeURIComponent(safeGoalOnly)}`
    : '/login';
}

async function runOperation<K extends M05OperationName>(
  op: K,
  input: M05OperationInput<K>,
  readOnly: boolean,
  loginRedirectPath = '/login',
): Promise<ActionResult<M05OperationOutput<K>>> {
  const { locale, messages } = await getServerTranslations();
  if (!ALLOWED_OPERATIONS.has(op)) {
    return toActionFailure(
      new ApiError(403, 'Operation not allowed', 'INVALID_OPERATION'),
      locale,
      messages,
    );
  }
  const safeLoginRedirectPath = sanitizeLoginRedirectUrl(loginRedirectPath);
  try {
    const supabase = await createSupabaseServerClient(
      readOnly ? { readOnly: true } : undefined,
    );
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) redirect(safeLoginRedirectPath);
    const data = readOnly
      ? await dispatchM05Operation(session.access_token, op, input)
      : await withSingleSessionRefresh(
          supabase,
          session,
          (token) => dispatchM05Operation(token, op, input),
          { loginRedirectPath: safeLoginRedirectPath },
        );
    return { ok: true, data };
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    return toActionFailure(err, locale, messages);
  }
}

export interface OnboardingClarifyPageProps {
  searchParams?: Promise<{
    goalId?: string | string[];
    jobId?: string | string[];
  }>;
}

/**
 * Screen 11 (`/onboarding/clarify`) implementing C09 Screen 11 and Accepted R17:
 * - Bare `/onboarding/clarify` (no `goalId`) redirects to `/onboarding`.
 * - `/onboarding/clarify?goalId=<id>` loads the career goal via `EP-C03` and renders
 *   clarification, role & level confirmation (`EP-C05`), or roadmap generation handoff (`EP-R01`).
 * - `/onboarding/clarify?goalId=<id>&jobId=<jobId>` resumes an existing `EP-J01` job on page reload
 *   without re-submitting `EP-R01`, surfacing the documented unavailable state on foreign/missing jobs.
 */
export default async function OnboardingClarifyPage({
  searchParams,
}: OnboardingClarifyPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const goalId = readSingleParam(resolvedParams.goalId);
  const jobId = readSingleParam(resolvedParams.jobId);

  if (!goalId) {
    redirect('/onboarding');
  }
  const resolvedGoalId: string = goalId;

  const loginRedirectUrl = buildSafeClarifyLoginRedirect(resolvedGoalId, jobId);

  const sessionResult = await getAppSessionStateResult();
  if (sessionResult.status === 'unauthenticated') {
    redirect(loginRedirectUrl);
  }

  if (sessionResult.status === 'transient_error') {
    const { t } = await getServerTranslations();
    const retryParams = new URLSearchParams();
    retryParams.set('goalId', goalId);
    if (jobId) retryParams.set('jobId', jobId);
    return (
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12">
        <div className="flex flex-col gap-5 rounded-xl border border-border-default bg-surface-raised p-6 shadow-md sm:p-8">
          <h1 className="text-heading-lg text-text-primary">
            {t('roadmap.serverError.title')}
          </h1>
          <Alert variant="error_retryable" role="alert">
            {t('onboarding.clarify.missingError')}
          </Alert>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Link
              href={`/onboarding/clarify?${retryParams.toString()}`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action-primary-background px-5 text-label-lg font-medium text-action-primary-foreground hover:bg-action-primary-background-hover"
            >
              {t('roadmap.common.tryAgain')}
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-default px-4 text-label-lg font-medium text-text-primary hover:bg-surface-subtle"
            >
              {t('onboarding.common.goToDashboard')}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const state = sessionResult.data;
  if (state.user.status === 'suspended') {
    redirect('/settings');
  }
  if (state.user.role === 'ADMIN') {
    redirect('/admin');
  }

  const [goalResult, jobResult] = await Promise.all([
    runOperation('getCareerGoal', { id: goalId }, true, loginRedirectUrl),
    jobId
      ? runOperation('getJobStatus', { jobId }, true, loginRedirectUrl)
      : Promise.resolve(null),
  ]);

  if (
    (!goalResult.ok && goalResult.error.requiresSignIn) ||
    (jobResult !== null && !jobResult.ok && jobResult.error.requiresSignIn)
  ) {
    redirect(loginRedirectUrl);
  }

  const { locale, messages } = await getServerTranslations();
  let initialJob: JobStatusDTO | null = null;
  let initialJobError: ApiErrorSource | null = null;

  if (jobResult !== null) {
    if (jobResult.ok) {
      if (jobResult.data.kind === 'roadmap_generate') {
        initialJob = jobResult.data;
      } else {
        initialJobError = mappedApiErrorSource(
          mapApiError(new ApiError(404, '', 'JOB_NOT_FOUND'), {
            locale,
            messages,
          }),
        );
      }
    } else {
      initialJobError = mappedApiErrorSource(jobResult.error);
    }
  }

  const roadmapFeatureEnabled =
    state.effective_access.roadmap_generator ??
    state.effective_access.roadmap_generation ??
    true;

  /** Server Action bridge keeping the Bearer access token on the server while preserving `goalId`/`jobId` on sign-in redirects. */
  async function invoke<K extends M05OperationName>(
    op: K,
    input: M05OperationInput<K>,
  ): Promise<ActionResult<M05OperationOutput<K>>> {
    'use server';
    const actionJobId =
      op === 'getJobStatus'
        ? (readSingleParam((input as M05OperationInput<'getJobStatus'>).jobId) ??
          jobId)
        : jobId;
    return runOperation(
      op,
      input,
      false,
      buildSafeClarifyLoginRedirect(resolvedGoalId, actionJobId),
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-10">
      <GoalClarifyForm
        goal={goalResult.ok ? goalResult.data : null}
        loadError={goalResult.ok ? null : goalResult.error.message}
        showGenerateHandoff
        syncUrlWithJob
        initialJob={initialJob}
        initialJobId={jobId}
        initialJobError={initialJobError}
        roadmapFeatureEnabled={roadmapFeatureEnabled}
        userId={state.user.id}
        draftScope="onboarding"
        invoke={invoke}
      />
    </main>
  );
}
