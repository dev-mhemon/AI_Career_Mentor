import { redirect } from 'next/navigation';
import { getAppUserResult } from '@/lib/auth/user';
import { withSingleSessionRefresh } from '@/lib/auth/actions';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  ApiError,
  dispatchM05Operation,
  type CareerGoalResponse,
  type M05OperationInput,
  type M05OperationName,
  type M05OperationOutput,
} from '@/lib/api/client';
import {
  mappedApiErrorSource,
  toActionFailure,
  type ActionResult,
  type ApiErrorSource,
  type MappedError,
} from '@/lib/api/error-mapper';
import { getServerTranslations } from '@/lib/i18n/server';
import { CareerProfileView } from '@/components/career/career-profile-view';
import { AppShellSync } from '@/components/ui/app-shell-context';

export const dynamic = 'force-dynamic';

/** Operations this screen may run through its server action (EP-P01..P05, EP-C01..C07, EP-R01, EP-J01). */
const ALLOWED_OPERATIONS: ReadonlySet<M05OperationName> = new Set([
  'listCareerGoals',
  'getProfile',
  'updateSkills',
  'interpretSkillAlias',
  'updatePreferences',
  'updateLearningSettings',
  'createCareerGoal',
  'getCareerGoal',
  'submitGoalClarification',
  'confirmCareerGoal',
  'updateCareerGoal',
  'deleteCareerGoal',
  'generateRoadmap',
  'getJobStatus',
]);

function isNextRedirect(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'digest' in err &&
    typeof (err as { digest: unknown }).digest === 'string' &&
    (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

async function runOperation<K extends M05OperationName>(
  op: K,
  input: M05OperationInput<K>,
  readOnly: boolean,
): Promise<ActionResult<M05OperationOutput<K>>> {
  const { locale, messages } = await getServerTranslations();
  if (!ALLOWED_OPERATIONS.has(op)) {
    return toActionFailure(
      new ApiError(403, 'Operation not allowed', 'INVALID_OPERATION'),
      locale,
      messages,
    );
  }
  try {
    const supabase = await createSupabaseServerClient(readOnly ? { readOnly: true } : undefined);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) redirect('/login');
    const data = readOnly
      ? await dispatchM05Operation(session.access_token, op, input)
      : await withSingleSessionRefresh(supabase, session, (token) =>
          dispatchM05Operation(token, op, input),
        );
    return { ok: true, data };
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    return toActionFailure(err, locale, messages);
  }
}

/** Server Action handed to the client view; keeps the access token on the server. */
async function invoke<K extends M05OperationName>(
  op: K,
  input: M05OperationInput<K>,
): Promise<ActionResult<M05OperationOutput<K>>> {
  'use server';
  return runOperation(op, input, false);
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecoverableGoalStatus(status: CareerGoalResponse['status']): boolean {
  return status === 'clarifying' || status === 'awaiting_confirmation';
}

/**
 * Classifies whether a server-side `EP-C03` read failure definitively establishes that
 * the requested `goalId` is unavailable (invalid, missing, or foreign), versus a
 * transient failure (network error, HTTP 5xx, rate limit) where `?goalId=` must be
 * preserved for retry/recovery.
 */
function isDefinitiveGoalUnavailableError(
  error: Pick<MappedError, 'status' | 'code'>,
): boolean {
  return (
    error.code === 'RESOURCE_NOT_FOUND' ||
    error.status === 404 ||
    error.status === 403 ||
    error.status === 400 ||
    error.status === 422
  );
}

function readSingleParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0].trim();
  }
  return '';
}

export interface CareerProfilePageProps {
  searchParams?: Promise<{
    goalId?: string | string[];
  }>;
}

/**
 * Screen 14 (`/career-profile`) — goals (EP-C02, EP-C06, EP-C07) plus skills and preferences (EP-P01).
 * Goals and profile load independently so one failing read never hides the other.
 * When `?goalId=<uuid>` is present, performs an authenticated read-only EP-C03 lookup to restore
 * an eligible `clarifying` or `awaiting_confirmation` confirmation panel across page refreshes.
 */
export default async function CareerProfilePage({
  searchParams,
}: CareerProfilePageProps = {}) {
  const userResult = await getAppUserResult();
  if (userResult.status === 'unauthenticated') redirect('/login');
  const user = userResult.data;
  if (user && user.status === 'suspended') redirect('/settings');

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const hasGoalIdParam = resolvedSearchParams?.goalId !== undefined;
  const rawGoalId = readSingleParam(resolvedSearchParams?.goalId);
  const requestedGoalId = UUID_RE.test(rawGoalId)
    ? rawGoalId.toLowerCase()
    : null;

  const [goalsResult, profileResult, recoveredGoalResult] = await Promise.all([
    runOperation('listCareerGoals', { limit: 100 }, true),
    runOperation('getProfile', undefined, true),
    requestedGoalId
      ? runOperation('getCareerGoal', { id: requestedGoalId }, true)
      : Promise.resolve(null),
  ]);
  if (
    (!goalsResult.ok && goalsResult.error.requiresSignIn) ||
    (!profileResult.ok && profileResult.error.requiresSignIn) ||
    (recoveredGoalResult !== null &&
      !recoveredGoalResult.ok &&
      recoveredGoalResult.error.requiresSignIn)
  ) {
    redirect('/login');
  }

  const isTransientRecoveryFailure =
    requestedGoalId !== null &&
    recoveredGoalResult !== null &&
    !recoveredGoalResult.ok &&
    !isDefinitiveGoalUnavailableError(recoveredGoalResult.error);

  const initialClarifyingGoal: CareerGoalResponse | null =
    recoveredGoalResult?.ok && isRecoverableGoalStatus(recoveredGoalResult.data.status)
      ? recoveredGoalResult.data
      : null;
  const initialRecoveryGoalId: string | null = isTransientRecoveryFailure
    ? requestedGoalId
    : null;
  const initialRecoveryError: ApiErrorSource | null =
    isTransientRecoveryFailure && recoveredGoalResult !== null && !recoveredGoalResult.ok
      ? mappedApiErrorSource(recoveredGoalResult.error)
      : null;
  const shouldCleanGoalIdParam =
    hasGoalIdParam &&
    initialClarifyingGoal === null &&
    !isTransientRecoveryFailure;
  const cleanGoalIdParamValue: string | null = shouldCleanGoalIdParam
    ? rawGoalId
    : null;

  const baseGoals = goalsResult.ok ? goalsResult.data.items : [];
  const initialGoals =
    initialClarifyingGoal &&
    baseGoals.some((item) => item.id === initialClarifyingGoal.id)
      ? baseGoals.map((item) =>
          item.id === initialClarifyingGoal.id ? initialClarifyingGoal : item,
        )
      : baseGoals;

  const resolvedProfile = profileResult.ok ? profileResult.data : null;
  const resolvedRole = resolvedProfile?.current_role?.trim() || undefined;

  return (
    <>
      <AppShellSync
        variant={user?.role === 'ADMIN' ? 'admin' : 'authenticated'}
        user={resolvedRole ? { currentRole: resolvedRole } : undefined}
      />
      <main className="mx-auto w-full max-w-[1040px] px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
        <CareerProfileView
          initialGoals={initialGoals}
          initialNextCursor={goalsResult.ok ? goalsResult.data.meta.next_cursor : null}
          initialClarifyingGoal={initialClarifyingGoal}
          initialRecoveryGoalId={initialRecoveryGoalId}
          initialRecoveryError={initialRecoveryError}
          shouldCleanGoalIdParam={shouldCleanGoalIdParam}
          cleanGoalIdParamValue={cleanGoalIdParamValue}
          goalsError={goalsResult.ok ? null : goalsResult.error.message}
          profile={resolvedProfile}
          profileError={profileResult.ok ? null : profileResult.error.message}
          userId={user?.id}
          invoke={invoke}
        />
      </main>
    </>
  );
}
