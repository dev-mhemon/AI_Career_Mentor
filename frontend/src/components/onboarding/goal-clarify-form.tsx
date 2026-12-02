'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type SVGProps,
} from 'react';
import type {
  CareerGoalResponse,
  CareerLevel,
  FieldError,
  GenerateRoadmapRequestDTO,
  JobAcceptedDTO,
  JobStatusDTO,
} from '@/lib/api/client';
import { ApiError, NetworkError } from '@/lib/api/client';
import {
  mappedApiErrorSource,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type M05Invoke,
  type MappedError,
} from '@/lib/api/error-mapper';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CareerCard, CareerCardGroup } from '@/components/ui/career-card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { toneToAlertVariant } from '@/components/ui/multi-step-form-wrapper';
import {
  RoadmapGenerateHandoff,
  buildOnboardingClarifyUrl,
  isDefinitiveJobUnavailableSource,
  isValidInitialRoadmapJob,
  validateRoadmapJobResult,
} from '@/components/roadmap/roadmap-generate-handoff';
import { useI18n } from '@/lib/i18n';
import {
  clearGoalDraft,
  clearPendingGoalRole,
  clearPendingGoalTargetLevel,
  parseGoalDraft,
  readGoalDraft,
  readGoalDraftRaw,
  readPendingGoalRoles,
  readPendingGoalTargetLevels,
  subscribeGoalDraft,
  validateBoundedText,
  writePendingGoalRole,
  writePendingGoalTargetLevel,
  type GoalDraftScope,
} from './goal-setup-form';
import { StepFrame } from './step-shell';

export const CLARIFICATION_ROUNDS_MAX = 2;
export const CLARIFICATION_ANSWER_MAX = 300;

const VALID_LEVELS: ReadonlySet<string> = new Set(['junior', 'mid', 'senior']);

function TargetIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

/**
 * Exact normalized preset-to-canonical-role mappings for `EXAMPLE_GOAL_ROLES`.
 * Used strictly for explicit preset/catalog selections — never substring/keyword overlap.
 */
const PRESET_ROLE_MATCHES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['backend developer', new Set(['backend development', 'backend developer', 'backend'])],
  ['frontend developer', new Set(['frontend development', 'frontend developer', 'frontend'])],
  ['data analyst', new Set(['data analyst', 'data analytics', 'data analysis', 'data engineering'])],
  ['ai engineer', new Set(['ai engineer', 'ai engineering', 'ai machine learning', 'machine learning', 'ai ml'])],
  ['devops engineer', new Set(['devops engineer', 'devops engineering', 'devops', 'cloud devops'])],
  ['mobile app developer', new Set(['mobile app developer', 'mobile development', 'mobile engineering', 'mobile'])],
]);

function normalizeRoleText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Returns `true` ONLY when the user's goal text is an explicit exact catalog/preset role selection
 * matching the proposed canonical role name or slug (never substring/keyword overlap such as
 * `"Backend developer, not frontend"` matching `"Frontend Development"`).
 */
export function doesGoalMatchRole(
  goalText: string,
  roleName: string,
  roleSlug?: string | null,
): boolean {
  const normGoal = normalizeRoleText(goalText);
  const normRoleName = normalizeRoleText(roleName);
  const normRoleSlug = roleSlug ? normalizeRoleText(roleSlug) : '';
  if (!normGoal || !normRoleName) return false;

  if (normGoal === normRoleName) return true;
  if (normRoleSlug && normGoal === normRoleSlug) return true;

  const presetTargets = PRESET_ROLE_MATCHES.get(normGoal);
  if (presetTargets) {
    return (
      presetTargets.has(normRoleName) ||
      (normRoleSlug.length > 0 && presetTargets.has(normRoleSlug))
    );
  }
  return false;
}

function mappedErrorToThrown(error: MappedError): Error {
  if (error.status === null && !error.code && error.retryable) {
    return new NetworkError(error.message);
  }
  const details: FieldError[] = Object.entries(error.fieldErrors ?? {}).map(
    ([field, message]) => ({
      field,
      code: error.code ?? 'VALIDATION_FAILED',
      message,
    }),
  );
  return new ApiError(
    error.status ?? 500,
    error.message,
    error.code,
    error.requestId,
    details,
    error.retryable,
    error.retryAfterSeconds,
  );
}

function syncClarifyGoalUrl(goalId: string): void {
  if (typeof window === 'undefined' || !goalId.trim()) return;
  try {
    const nextUrl = buildOnboardingClarifyUrl(goalId);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // Restricted browser history contexts should never interrupt confirmation.
  }
}

export interface GoalClarifyFormProps {
  /** Goal loaded server-side from EP-C03 or passed from wizard state; `null` when unavailable. */
  goal: CareerGoalResponse | null;
  /** Target career level carried into Step 5; explicit local selections override `goal.target_level`, while inherited values yield to the latest server `goal.target_level`. */
  initialTargetLevel?: CareerLevel | null;
  /** Whether `initialTargetLevel` reflects an explicit local selection rather than an inherited server snapshot. Defaults to `true` when `initialTargetLevel` is provided. */
  initialTargetLevelExplicit?: boolean;
  /** Authenticated user ID for clearing account-scoped Step 4 drafts on confirmation. */
  userId?: string;
  /** Draft storage scope isolating onboarding Step 4 drafts from inline Career Profile add drafts. */
  draftScope?: GoalDraftScope;
  loadError?: string | null;
  invoke: M05Invoke;
  /** Notifies an outer wizard container whenever clarification/confirmation enters or exits pending state. */
  onPendingChange?: (pending: boolean) => void;
  /** Optional callback fired whenever clarification, confirmation, or resync updates the goal object. */
  onGoalUpdated?: (goal: CareerGoalResponse) => void;
  /** Optional callback fired whenever the learner changes the target career level selector. */
  onTargetLevelChange?: (level: CareerLevel) => void;
  /** Optional callback fired when EP-C05 confirms the goal instead of showing inline handoff or navigating to `/career-profile`. */
  onSuccess?: (goal: CareerGoalResponse) => void;
  /** When true, transitions into the inline `RoadmapGenerateHandoff` (`EP-R01` + `AILoadingState`) upon confirmation instead of auto-redirecting to `/career-profile`. */
  showGenerateHandoff?: boolean;
  /** When true, syncs the browser URL to `/onboarding/clarify?goalId=<id>` and `&jobId=<jobId>` per accepted R17 contract. */
  syncUrlWithJob?: boolean;
  /** Resumed async job hydrated on `/onboarding/clarify?goalId=...&jobId=...` reload (never triggers EP-R01 automatically). */
  initialJob?: JobAcceptedDTO | JobStatusDTO | null;
  /** Accepted job ID from the URL when the initial server status read failed transiently, enabling `EP-J01` retry without re-submitting `EP-R01`. */
  initialJobId?: string | null;
  /** Documented error when a resumed `jobId` in the URL is missing, foreign, or cannot be verified. */
  initialJobError?: ApiErrorSource | null;
  /** Optional bearer access token for direct `RoadmapGenerateHandoff` API calls when not using `invoke`. */
  accessToken?: string;
  /** Feature gate status from `effective_access.roadmap_generator` for `RoadmapGenerateHandoff`. */
  roadmapFeatureEnabled?: boolean;
  /** Optional custom job poller forwarded to `RoadmapGenerateHandoff`. */
  pollJobStatus?: (jobId: string, signal: AbortSignal) => Promise<JobStatusDTO>;
  /** Optional Back handler when embedded inside a wizard or inline view. */
  onBack?: () => void;
  /** When true, omits the standalone stepper header so an outer shell owns stepper chrome. */
  embedded?: boolean;
}

/**
 * Screen 11 (`/onboarding` Step 5 of 5 & `/onboarding/clarify`).
 * - `clarifying` → answer round 1 or 2 (`EP-C04`).
 * - `awaiting_confirmation` → review proposed/alternative roles & AI-suggested level,
 *   explicitly select/confirm `Junior | Mid | Senior`, and confirm via `EP-C05`.
 * - `confirmed` → render `RoadmapGenerateHandoff` (`EP-R01` + `EP-J01` + R17 URL recovery).
 */
export function GoalClarifyForm({
  goal: initialGoal,
  initialTargetLevel = null,
  initialTargetLevelExplicit = true,
  userId,
  draftScope = 'onboarding',
  loadError,
  invoke,
  onPendingChange,
  onGoalUpdated,
  onTargetLevelChange,
  onSuccess,
  showGenerateHandoff = false,
  syncUrlWithJob = false,
  initialJob = null,
  initialJobId = null,
  initialJobError = null,
  accessToken,
  roadmapFeatureEnabled = true,
  pollJobStatus,
  onBack,
  embedded = false,
}: GoalClarifyFormProps) {
  const { locale, messages, t } = useI18n();
  const router = useRouter();
  const targetLevelFieldId = useId();
  const [syncedPropGoal, setSyncedPropGoal] =
    useState<CareerGoalResponse | null>(initialGoal);
  const [goal, setGoal] = useState<CareerGoalResponse | null>(initialGoal);
  const [answer, setAnswer] = useState('');
  const [answerTouched, setAnswerTouched] = useState(false);
  const [selectedRoleState, setSelectedRoleState] = useState<{
    goalId: string;
    roleId: string;
  } | null>(null);
  const [selectedLevelState, setSelectedLevelState] = useState<{
    goalId: string;
    level: CareerLevel;
  } | null>(null);
  const [levelTouched, setLevelTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [apiErrorSource, setApiErrorSource] = useState<ApiErrorSource | null>(
    null,
  );
  const apiError = resolveApiError(apiErrorSource, { locale, messages });

  const targetLevelOptions = useMemo(
    () => [
      { value: 'junior' as const, label: t('onboarding.goal.levelJunior') },
      { value: 'mid' as const, label: t('onboarding.goal.levelMid') },
      { value: 'senior' as const, label: t('onboarding.goal.levelSenior') },
    ],
    [t],
  );

  function formatLevelLabel(level: CareerLevel): string {
    if (level === 'junior') return t('onboarding.goal.levelJunior');
    if (level === 'mid') return t('onboarding.goal.levelMid');
    return t('onboarding.goal.levelSenior');
  }

  useEffect(() => {
    onPendingChange?.(pending);
    return () => {
      onPendingChange?.(false);
    };
  }, [pending, onPendingChange]);

  if (initialGoal !== syncedPropGoal) {
    setSyncedPropGoal(initialGoal);
    setGoal(initialGoal);
    if (
      initialGoal?.id !== syncedPropGoal?.id ||
      initialGoal?.status !== syncedPropGoal?.status
    ) {
      setAnswer('');
      setAnswerTouched(false);
      setLevelTouched(false);
    }
    if (initialGoal?.id !== syncedPropGoal?.id) {
      setSelectedLevelState(null);
      setSelectedRoleState(null);
    }
  }

  const rawDraft = useSyncExternalStore(
    subscribeGoalDraft,
    () => readGoalDraftRaw(userId, draftScope),
    () => null,
  );
  const draft = parseGoalDraft(rawDraft);
  const isEditableGoal =
    goal !== null &&
    (goal.status === 'clarifying' || goal.status === 'awaiting_confirmation');
  const persistedGoalLevel = useSyncExternalStore<CareerLevel | null>(
    subscribeGoalDraft,
    () =>
      isEditableGoal && goal
        ? (readPendingGoalTargetLevels(userId)[goal.id] ?? null)
        : null,
    () => null,
  );
  const persistedGoalRole = useSyncExternalStore<string | null>(
    subscribeGoalDraft,
    () =>
      isEditableGoal && goal
        ? (readPendingGoalRoles(userId)[goal.id] ?? null)
        : null,
    () => null,
  );

  const validRoleIds = useMemo(() => {
    const ids = new Set<string>();
    if (goal?.proposed_role?.canonical_role_id) {
      ids.add(goal.proposed_role.canonical_role_id);
    }
    for (const alt of goal?.alternative_roles ?? []) {
      if (alt.canonical_role_id) {
        ids.add(alt.canonical_role_id);
      }
    }
    return ids;
  }, [goal]);

  useEffect(() => {
    if (
      goal &&
      goal.status === 'awaiting_confirmation' &&
      persistedGoalRole !== null &&
      !validRoleIds.has(persistedGoalRole)
    ) {
      clearPendingGoalRole(goal.id, userId);
    }
  }, [goal, persistedGoalRole, validRoleIds, userId]);

  const defaultRoleId =
    goal?.proposed_role?.canonical_role_id ??
    goal?.alternative_roles[0]?.canonical_role_id ??
    null;
  const userSelectedRoleId =
    goal &&
    selectedRoleState?.goalId === goal.id &&
    validRoleIds.has(selectedRoleState.roleId)
      ? selectedRoleState.roleId
      : null;
  const validPersistedRoleId =
    persistedGoalRole !== null && validRoleIds.has(persistedGoalRole)
      ? persistedGoalRole
      : null;
  const roleId = userSelectedRoleId ?? validPersistedRoleId ?? defaultRoleId;

  function selectRoleOption(nextRoleId: string) {
    if (!goal) return;
    setSelectedRoleState({ goalId: goal.id, roleId: nextRoleId });
    writePendingGoalRole(goal.id, nextRoleId, userId);
    if (apiErrorSource) {
      setApiErrorSource(null);
    }
  }

  const draftTargetLevel: CareerLevel | null =
    goal &&
    !goal.target_level &&
    draft?.goalId === goal.id &&
    draft.targetLevel !== '' &&
    draft.targetLevelExplicit !== false
      ? draft.targetLevel
      : null;

  const explicitInitialTargetLevel: CareerLevel | null =
    initialTargetLevelExplicit && initialTargetLevel ? initialTargetLevel : null;
  const fallbackInitialTargetLevel: CareerLevel | null =
    !initialTargetLevelExplicit && initialTargetLevel ? initialTargetLevel : null;

  const userSelectedLevel: CareerLevel | null =
    goal && selectedLevelState?.goalId === goal.id
      ? selectedLevelState.level
      : null;

  // Never invent a default career level when neither the API nor the learner has supplied one.
  const resolvedLevel: CareerLevel | '' =
    userSelectedLevel ??
    persistedGoalLevel ??
    explicitInitialTargetLevel ??
    draftTargetLevel ??
    goal?.target_level ??
    fallbackInitialTargetLevel ??
    goal?.suggested_level ??
    '';

  const answerError = validateBoundedText(
    answer,
    1,
    CLARIFICATION_ANSWER_MAX,
    'Answer',
    locale,
  );

  /** Re-syncs with the server after a state conflict (`409`) so the screen shows the real step. */
  async function resync(goalId: string): Promise<CareerGoalResponse | null> {
    try {
      const fresh = await invoke('getCareerGoal', { id: goalId });
      if (fresh.ok) {
        setGoal(fresh.data);
        setSelectedRoleState(null);
        if (
          fresh.data.status !== 'clarifying' &&
          fresh.data.status !== 'awaiting_confirmation'
        ) {
          clearPendingGoalTargetLevel(fresh.data.id, userId);
          clearPendingGoalRole(fresh.data.id, userId);
        }
        onGoalUpdated?.(fresh.data);
        return fresh.data;
      }
    } catch {
      // Preserve the existing conflict error when the resync transport fails.
    }
    return null;
  }

  async function reconcileExistingRoadmap(
    goalId: string,
  ): Promise<string | null> {
    const fresh = await resync(goalId);
    return fresh?.roadmap_id ?? null;
  }

  /**
   * Decision D2 verifier: fetches fresh `EP-C03` state without mutating local goal state
   * prematurely so `RoadmapGenerateHandoff` can verify an externally resumed job against
   * the goal's real `roadmap_id` and surface D1/unavailable recovery when mismatched.
   */
  async function verifyResumedJobGoalRoadmapId(
    goalId: string,
  ): Promise<string | null> {
    const fresh = await invoke('getCareerGoal', { id: goalId });
    if (!fresh.ok) {
      throw mappedErrorToThrown(fresh.error);
    }
    return fresh.data.roadmap_id ?? null;
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAnswerTouched(true);
    if (!goal || answerError !== null || pending) return;
    setPending(true);
    setApiErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'submitGoalClarification'>>>;
    try {
      result = await invoke('submitGoalClarification', {
        id: goal.id,
        body: { answer: answer.trim() },
      });
    } catch (err) {
      setPending(false);
      setApiErrorSource(rawApiError(err));
      return;
    }
    if (!result.ok) {
      setApiErrorSource(mappedApiErrorSource(result.error));
      if (
        result.error.code === 'CLARIFICATION_LIMIT_REACHED' ||
        result.error.code === 'INVALID_STATE_TRANSITION'
      ) {
        await resync(goal.id);
      }
      setPending(false);
      return;
    }
    setPending(false);
    setGoal(result.data);
    setSelectedRoleState(null);
    clearPendingGoalRole(result.data.id, userId);
    setAnswer('');
    setAnswerTouched(false);
    onGoalUpdated?.(result.data);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLevelTouched(true);
    if (!goal || !roleId || !resolvedLevel || pending) return;
    setPending(true);
    setApiErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'confirmCareerGoal'>>>;
    try {
      result = await invoke('confirmCareerGoal', {
        id: goal.id,
        body: { canonical_role_id: roleId, target_level: resolvedLevel },
      });
    } catch (err) {
      // Selected roleId and target_level remain preserved for retry.
      setPending(false);
      setApiErrorSource(rawApiError(err));
      return;
    }
    if (!result.ok) {
      setApiErrorSource(mappedApiErrorSource(result.error));
      if (
        result.error.code === 'ROLE_MISMATCH' ||
        result.error.code === 'INVALID_STATE_TRANSITION' ||
        result.error.code === 'CLARIFICATION_LIMIT_REACHED'
      ) {
        await resync(goal.id);
      }
      setPending(false);
      return;
    }
    const currentDraft = readGoalDraft(userId, draftScope);
    if (
      currentDraft &&
      (currentDraft.goalId === goal.id ||
        (!currentDraft.goalId && draftScope === 'onboarding'))
    ) {
      clearGoalDraft(userId, draftScope);
    }
    clearPendingGoalTargetLevel(goal.id, userId);
    clearPendingGoalRole(goal.id, userId);
    setGoal(result.data);
    setPending(false);
    if (onSuccess) {
      onSuccess(result.data);
      return;
    }
    onGoalUpdated?.(result.data);
    if (showGenerateHandoff) {
      if (syncUrlWithJob) {
        syncClarifyGoalUrl(result.data.id);
      }
      return;
    }
    router.push('/career-profile');
  }

  const errorAlert = apiError && (
    <Alert variant={toneToAlertVariant(apiError.tone)} role="alert">
      {apiError.message}
    </Alert>
  );

  const backLink = onBack ? (
    <button
      type="button"
      onClick={onBack}
      disabled={pending}
      className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) sm:w-auto"
    >
      {t('onboarding.clarify.backToGoal')}
    </button>
  ) : (
    <Link
      href="/onboarding"
      className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
    >
      {t('onboarding.clarify.backToGoal')}
    </Link>
  );

  if (!goal) {
    return (
      <StepFrame
        currentStep={5}
        embedded={embedded}
        heading={t('onboarding.clarify.missingHeading')}
        errorMessage={loadError ?? t('onboarding.clarify.missingError')}
        actions={
          <>
            {backLink}
            <Link
              href="/career-profile"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action-primary-background px-5 text-label-lg text-action-primary-foreground hover:bg-action-primary-background-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
            >
              {t('onboarding.clarify.openCareerProfile')}
            </Link>
          </>
        }
      >
        <p className="text-body-sm text-text-secondary">
          {t('onboarding.clarify.missingBody')}
        </p>
      </StepFrame>
    );
  }

  if (goal.status === 'clarifying') {
    const round = Math.min(
      Math.max(goal.clarification_round, 1),
      CLARIFICATION_ROUNDS_MAX,
    );
    return (
      <form onSubmit={submitAnswer} noValidate>
        <StepFrame
          currentStep={5}
          embedded={embedded}
          heading={t('onboarding.clarify.clarifyingHeading')}
          description={
            <span className="mt-1.5 inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-teal-200/80 bg-teal-50/80 px-3.5 py-1 text-sm dark:border-teal-500/30 dark:bg-teal-500/15">
              <TargetIcon className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300" />
              <span className="font-normal text-slate-600 dark:text-slate-300">
                {t('onboarding.clarify.goalBadgePrefix')}
              </span>
              <span
                dir="auto"
                className="font-semibold text-teal-900 [overflow-wrap:anywhere] dark:text-teal-200"
              >
                {goal.goal_text}
              </span>
            </span>
          }
          status="editing"
          actions={
            <>
              {backLink}
              <Button
                type="submit"
                size="lg"
                isLoading={pending}
                disabled={answer.trim().length === 0 || pending}
                loadingText={t('onboarding.clarify.submittingAnswer')}
                className="min-h-11 w-full sm:w-auto sm:min-w-[220px]"
              >
                {t('onboarding.clarify.submitAnswer')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3 rounded-lg border border-border-default bg-surface-default p-4">
            <span className="inline-flex w-fit items-center rounded-full border border-feedback-info-border bg-feedback-info-background px-2.5 py-0.5 text-caption font-medium text-feedback-info-text">
              {t('onboarding.clarify.roundBadge', {
                round,
                max: CLARIFICATION_ROUNDS_MAX,
              })}
            </span>
            <p dir="auto" className="text-body text-text-primary">
              {goal.clarification_question ??
                t('onboarding.clarify.defaultQuestion')}
            </p>
          </div>
          <Input
            variant="textarea"
            label={t('onboarding.clarify.yourAnswerLabel')}
            rows={3}
            value={answer}
            required
            readOnly={pending}
            error={answerTouched && answerError ? answerError : undefined}
            onChange={(e) => setAnswer(e.target.value)}
            onBlur={() => setAnswerTouched(true)}
          />
          <p
            aria-live="polite"
            className="text-caption tabular-nums text-text-secondary"
          >
            {t('onboarding.clarify.characterCount', {
              count: Array.from(answer.trim()).length,
              max: CLARIFICATION_ANSWER_MAX,
            })}
          </p>
          {errorAlert}
        </StepFrame>
      </form>
    );
  }

  if (goal.status === 'awaiting_confirmation') {
    const proposed = goal.proposed_role;
    const hasOptions = proposed !== null || goal.alternative_roles.length > 0;
    const capped = goal.clarification_round >= CLARIFICATION_ROUNDS_MAX;
    const isPrimaryMatched =
      proposed !== null
        ? doesGoalMatchRole(
            goal.goal_text,
            proposed.name,
            proposed.canonical_role_id,
          )
        : false;
    const primaryBadgeLabel = isPrimaryMatched
      ? t('onboarding.clarify.yourChoiceBadge')
      : t('onboarding.clarify.suggestedBadge');
    const fallbackNote =
      proposed !== null && !isPrimaryMatched
        ? t('onboarding.clarify.confirmFallbackNote', { goal: goal.goal_text })
        : undefined;
    const showLevelValidation = levelTouched && resolvedLevel === '';

    return (
      <form onSubmit={confirm} noValidate>
        <StepFrame
          currentStep={5}
          embedded={embedded}
          heading={t('onboarding.clarify.confirmHeading')}
          description={
            capped
              ? t('onboarding.clarify.confirmCappedDescription')
              : fallbackNote
          }
          status="editing"
          actions={
            <>
              {backLink}
              <Button
                type="submit"
                size="lg"
                isLoading={pending}
                disabled={!roleId || !resolvedLevel || pending}
                loadingText={t('onboarding.clarify.confirmingButton')}
                className="min-h-11 w-full sm:w-auto sm:min-w-[176px]"
              >
                {t('onboarding.clarify.confirmRoleButton')}
              </Button>
            </>
          }
        >
          {hasOptions ? (
            <CareerCardGroup
              label={t('onboarding.clarify.roleOptionsAria')}
              className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-3"
            >
              {proposed && (
                <CareerCard
                  title={proposed.name}
                  recommended
                  badgeLabel={primaryBadgeLabel}
                  selected={roleId === proposed.canonical_role_id}
                  disabled={pending}
                  onSelect={() => selectRoleOption(proposed.canonical_role_id)}
                  className="min-h-[128px]"
                />
              )}
              {goal.alternative_roles.map((role) => (
                <CareerCard
                  key={role.canonical_role_id}
                  title={role.name}
                  recommended={false}
                  selected={roleId === role.canonical_role_id}
                  disabled={pending}
                  onSelect={() => selectRoleOption(role.canonical_role_id)}
                  className="min-h-[128px]"
                />
              ))}
            </CareerCardGroup>
          ) : (
            <Alert variant="warning" role="alert">
              {t('onboarding.clarify.noMatchingRoleAlert')}
            </Alert>
          )}

          {hasOptions && (
            <div className="rounded-xl border border-border-default bg-surface-subtle/60 p-4 sm:p-5">
              <Select
                id={targetLevelFieldId}
                name="target_level"
                label={t('onboarding.clarify.targetLevelLabel')}
                required
                disabled={pending}
                placeholder={t('onboarding.clarify.targetLevelPlaceholder')}
                options={targetLevelOptions}
                value={resolvedLevel}
                labelBadge={
                  goal.suggested_level ? (
                    <span
                      data-testid="ai-suggested-level-badge"
                      className="inline-flex items-center rounded-full border border-teal-200/90 bg-teal-50 px-2.5 py-0.5 text-caption font-medium text-teal-800 dark:border-teal-700/70 dark:bg-teal-950/60 dark:text-teal-200"
                    >
                      {t('onboarding.clarify.suggestedLevelBadge', {
                        level: formatLevelLabel(goal.suggested_level),
                      })}
                    </span>
                  ) : undefined
                }
                hint={t('onboarding.clarify.targetLevelHint')}
                error={
                  showLevelValidation
                    ? t('onboarding.clarify.targetLevelError')
                    : undefined
                }
                onChange={(e) => {
                  const next = e.target.value;
                  if (VALID_LEVELS.has(next)) {
                    const nextLevel = next as CareerLevel;
                    setSelectedLevelState({
                      goalId: goal.id,
                      level: nextLevel,
                    });
                    writePendingGoalTargetLevel(goal.id, nextLevel, userId);
                    onTargetLevelChange?.(nextLevel);
                    setLevelTouched(false);
                    if (apiErrorSource) {
                      setApiErrorSource(null);
                    }
                  }
                }}
                onBlur={() => setLevelTouched(true)}
              />
            </div>
          )}

          {errorAlert}
        </StepFrame>
      </form>
    );
  }

  async function invokeGenerateRoadmap(
    body: GenerateRoadmapRequestDTO,
    idempotencyKey: string,
  ): Promise<JobAcceptedDTO> {
    const res = await invoke('generateRoadmap', { body, idempotencyKey });
    if (!res.ok) {
      throw mappedErrorToThrown(res.error);
    }
    return res.data;
  }

  async function invokePollJobStatus(jobId: string): Promise<JobStatusDTO> {
    const res = await invoke('getJobStatus', { jobId });
    if (!res.ok) {
      throw mappedErrorToThrown(res.error);
    }
    return res.data;
  }

  if (goal.status === 'confirmed') {
    const confirmedLevel: CareerLevel | null =
      goal.target_level ?? (resolvedLevel || null);
    const localizedConfirmedLevel = confirmedLevel
      ? formatLevelLabel(confirmedLevel)
      : null;

    const confirmedSummary =
      goal.proposed_role && localizedConfirmedLevel
        ? t('onboarding.clarify.confirmedBodyWithRoleAndLevel', {
            goal: goal.goal_text,
            role: goal.proposed_role.name,
            level: localizedConfirmedLevel,
          })
        : localizedConfirmedLevel
          ? t('onboarding.clarify.confirmedBodyWithLevelOnly', {
              goal: goal.goal_text,
              level: localizedConfirmedLevel,
            })
          : goal.proposed_role
            ? t('onboarding.clarify.confirmedBodyWithRole', {
                goal: goal.goal_text,
                role: goal.proposed_role.name,
              })
            : t('onboarding.clarify.confirmedBodyWithoutRole', {
                goal: goal.goal_text,
              });

    const resumedSucceededDraft =
      initialJob &&
      initialJob.status === 'succeeded' &&
      'result_ref' in initialJob
        ? validateRoadmapJobResult(initialJob)
        : null;
    const hasActiveResumedJob = Boolean(
      isValidInitialRoadmapJob(initialJob) &&
        (initialJob.status === 'queued' || initialJob.status === 'preparing'),
    );
    const hasRecoverableInitialJobReadError = Boolean(
      !initialJob &&
        typeof initialJobId === 'string' &&
        initialJobId.trim().length > 0 &&
        initialJobError &&
        !isDefinitiveJobUnavailableSource(initialJobError),
    );
    const shouldResumeDraftHandoff = Boolean(
      resumedSucceededDraft?.ok ||
        hasActiveResumedJob ||
        hasRecoverableInitialJobReadError,
    );

    const skipToDashboardLink = (
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border-default bg-surface-default px-4 py-2.5 text-label-lg font-medium text-text-primary transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
      >
        {t('onboarding.clarify.skipToDashboard')}
      </Link>
    );

    return (
      <StepFrame
        currentStep={5}
        embedded={embedded}
        heading={t('onboarding.clarify.confirmedHeading')}
        actions={
          !embedded ? (
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                href="/career-profile"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
              >
                {t('onboarding.clarify.goToCareerProfile')}
              </Link>
            </div>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3 rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 sm:p-5 dark:border-teal-800/70 dark:bg-teal-950/25">
          <div className="flex flex-wrap items-center gap-2">
            {goal.proposed_role && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white px-3 py-1 text-caption font-semibold text-teal-900 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-200">
                <span className="font-normal text-text-secondary">
                  {t('onboarding.clarify.confirmedRoleLabel')}:
                </span>
                <span dir="auto">{goal.proposed_role.name}</span>
              </span>
            )}
            {localizedConfirmedLevel && (
              <span
                data-testid="confirmed-target-level-badge"
                className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-white px-3 py-1 text-caption font-semibold text-text-primary dark:bg-slate-900"
              >
                <span className="font-normal text-text-secondary">
                  {t('onboarding.clarify.confirmedLevelLabel')}:
                </span>
                <span>{localizedConfirmedLevel}</span>
              </span>
            )}
          </div>
          <p dir="auto" className="text-body text-text-secondary">
            {confirmedSummary}
          </p>
        </div>

        {goal.roadmap_id && !shouldResumeDraftHandoff ? (
          <div className="flex flex-col gap-4 rounded-xl border border-border-default bg-surface-subtle/60 p-4 sm:p-5">
            <Alert
              variant="info"
              role="status"
              title={t('onboarding.clarify.existingRoadmapTitle')}
            >
              {t('onboarding.clarify.existingRoadmapBody')}
            </Alert>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                href={`/roadmaps/${encodeURIComponent(goal.roadmap_id)}`}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action-primary-background px-5 py-2.5 text-label-lg font-medium text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
              >
                {t('onboarding.clarify.openExistingRoadmap')}
              </Link>
              {skipToDashboardLink}
            </div>
          </div>
        ) : confirmedLevel ? (
          <RoadmapGenerateHandoff
            accessToken={accessToken}
            careerGoalId={goal.id}
            targetLevel={confirmedLevel}
            levelConfirmed={true}
            featureEnabled={roadmapFeatureEnabled}
            buttonSize="lg"
            buttonLabel={t('roadmap.generate.primaryOnboardingCta')}
            initialJob={initialJob}
            initialJobId={initialJobId}
            initialJobError={initialJobError}
            syncClarifyUrl={syncUrlWithJob}
            existingRoadmapId={goal.roadmap_id}
            profileRecoveryHref="/onboarding"
            manageRoadmapsHref="/roadmaps"
            secondaryAction={skipToDashboardLink}
            onRefreshGoal={async () => {
              await resync(goal.id);
            }}
            onReconcileExistingRoadmap={() =>
              reconcileExistingRoadmap(goal.id)
            }
            onVerifyResumedJobGoal={() =>
              verifyResumedJobGoalRoadmapId(goal.id)
            }
            onGenerateRoadmap={accessToken ? undefined : invokeGenerateRoadmap}
            pollJobStatus={
              pollJobStatus ?? (accessToken ? undefined : invokePollJobStatus)
            }
          />
        ) : (
          <Alert variant="warning" role="alert">
            {t('errors.safeCodes.LEVEL_NOT_CONFIRMED')}
          </Alert>
        )}
      </StepFrame>
    );
  }

  return (
    <StepFrame
      currentStep={5}
      embedded={embedded}
      heading={t('onboarding.clarify.discontinuedHeading')}
      actions={
        <Link
          href={embedded ? '/dashboard' : '/career-profile'}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action-primary-background px-5 text-label-lg text-action-primary-foreground hover:bg-action-primary-background-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-auto"
        >
          {embedded
            ? t('onboarding.common.goToDashboard')
            : t('onboarding.clarify.goToCareerProfile')}
        </Link>
      }
    >
      <p dir="auto" className="text-body text-text-secondary">
        {t('onboarding.clarify.discontinuedBody', { goal: goal.goal_text })}
      </p>
    </StepFrame>
  );
}
