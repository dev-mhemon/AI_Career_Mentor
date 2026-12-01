'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type SVGProps,
} from 'react';
import type {
  CareerGoalResponse,
  CareerLevel,
  GenerateRoadmapRequestDTO,
  JobAcceptedDTO,
  JobStatusDTO,
} from '@/lib/api/client';
import { ApiError } from '@/lib/api/client';
import {
  mappedApiErrorSource,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type M05Invoke,
} from '@/lib/api/error-mapper';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CareerCard, CareerCardGroup } from '@/components/ui/career-card';
import { Input } from '@/components/ui/input';
import { toneToAlertVariant } from '@/components/ui/multi-step-form-wrapper';
import { RoadmapGenerateHandoff } from '@/components/roadmap/roadmap-generate-handoff';
import { useI18n } from '@/lib/i18n';
import {
  clearGoalDraft,
  clearPendingGoalTargetLevel,
  parseGoalDraft,
  readGoalDraft,
  readGoalDraftRaw,
  readPendingGoalTargetLevels,
  subscribeGoalDraft,
  validateBoundedText,
  type GoalDraftScope,
} from './goal-setup-form';
import { StepFrame } from './step-shell';

export const CLARIFICATION_ROUNDS_MAX = 2;
export const CLARIFICATION_ANSWER_MAX = 300;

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
  /** Optional callback fired whenever clarification or resync updates the goal object. */
  onGoalUpdated?: (goal: CareerGoalResponse) => void;
  /** Optional callback fired when EP-C05 confirms the goal instead of navigating to `/career-profile`. */
  onSuccess?: (goal: CareerGoalResponse) => void;
  /** When true, transitions into the inline `RoadmapGenerateHandoff` (`EP-R01` + `AILoadingState`) upon confirmation instead of auto-redirecting to `/career-profile`. */
  showGenerateHandoff?: boolean;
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
 * Screen 11 (`/onboarding`, Step 5 of 5).
 * `clarifying` → answer round (EP-C04); `awaiting_confirmation` → confirm role (EP-C05) using
 * the target career level carried over from Step 4 (or AI `suggested_level` fallback).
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
  onSuccess,
  showGenerateHandoff = false,
  accessToken,
  roadmapFeatureEnabled = true,
  pollJobStatus,
  onBack,
  embedded = false,
}: GoalClarifyFormProps) {
  const { locale, messages, t } = useI18n();
  const router = useRouter();
  const [syncedPropGoal, setSyncedPropGoal] =
    useState<CareerGoalResponse | null>(initialGoal);
  const [goal, setGoal] = useState<CareerGoalResponse | null>(initialGoal);
  const [answer, setAnswer] = useState('');
  const [answerTouched, setAnswerTouched] = useState(false);
  const [roleId, setRoleId] = useState<string | null>(
    () =>
      initialGoal?.proposed_role?.canonical_role_id ??
      initialGoal?.alternative_roles[0]?.canonical_role_id ??
      null,
  );
  const [pending, setPending] = useState(false);
  const [apiErrorSource, setApiErrorSource] = useState<ApiErrorSource | null>(
    null,
  );
  const apiError = resolveApiError(apiErrorSource, { locale, messages });

  useEffect(() => {
    onPendingChange?.(pending);
    return () => {
      onPendingChange?.(false);
    };
  }, [pending, onPendingChange]);

  if (initialGoal !== syncedPropGoal) {
    setSyncedPropGoal(initialGoal);
    setGoal(initialGoal);
    setRoleId(
      initialGoal?.proposed_role?.canonical_role_id ??
        initialGoal?.alternative_roles[0]?.canonical_role_id ??
        null,
    );
    if (
      initialGoal?.id !== syncedPropGoal?.id ||
      initialGoal?.status !== syncedPropGoal?.status
    ) {
      setAnswer('');
      setAnswerTouched(false);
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
  const persistedGoalLevel: CareerLevel | null = isEditableGoal
    ? (readPendingGoalTargetLevels(userId)[goal.id] ?? null)
    : null;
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

  const resolvedLevel: CareerLevel =
    draftTargetLevel ??
    explicitInitialTargetLevel ??
    persistedGoalLevel ??
    goal?.target_level ??
    fallbackInitialTargetLevel ??
    goal?.suggested_level ??
    'junior';
  const answerError = validateBoundedText(
    answer,
    1,
    CLARIFICATION_ANSWER_MAX,
    'Answer',
    locale,
  );

  /** Re-syncs with the server after a state conflict (`409`) so the screen shows the real step. */
  async function resync(goalId: string) {
    try {
      const fresh = await invoke('getCareerGoal', { id: goalId });
      if (fresh.ok) {
        setGoal(fresh.data);
        setRoleId(
          fresh.data.proposed_role?.canonical_role_id ??
            fresh.data.alternative_roles[0]?.canonical_role_id ??
            null,
        );
        onGoalUpdated?.(fresh.data);
      }
    } catch {
      // Preserve the existing conflict error when the resync transport fails.
    }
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
    setRoleId(
      result.data.proposed_role?.canonical_role_id ??
        result.data.alternative_roles[0]?.canonical_role_id ??
        null,
    );
    setAnswer('');
    setAnswerTouched(false);
    onGoalUpdated?.(result.data);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    setGoal(result.data);
    setPending(false);
    if (onSuccess) {
      onSuccess(result.data);
      return;
    }
    onGoalUpdated?.(result.data);
    if (showGenerateHandoff) {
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
      className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)"
    >
      {t('onboarding.clarify.backToGoal')}
    </button>
  ) : (
    <Link
      href="/onboarding"
      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle"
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
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action-primary-background px-5 text-label-lg text-action-primary-foreground hover:bg-action-primary-background-hover"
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
    const round = Math.min(Math.max(goal.clarification_round, 1), CLARIFICATION_ROUNDS_MAX);
    return (
      <form onSubmit={submitAnswer} noValidate>
        <StepFrame
          currentStep={5}
          embedded={embedded}
          heading={t('onboarding.clarify.clarifyingHeading')}
          description={
            <span className="mt-1.5 inline-flex items-center gap-2 rounded-full border border-teal-200/80 bg-teal-50/80 px-3.5 py-1 text-sm dark:border-teal-500/30 dark:bg-teal-500/15">
              <TargetIcon className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300" />
              <span className="font-normal text-slate-600 dark:text-slate-300">
                {t('onboarding.clarify.goalBadgePrefix')}
              </span>
              <span dir="auto" className="font-semibold text-teal-900 dark:text-teal-200">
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
                className="min-w-[220px]"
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
              {goal.clarification_question ?? t('onboarding.clarify.defaultQuestion')}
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
          <p aria-live="polite" className="text-caption tabular-nums text-text-secondary">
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
                className="min-w-[176px]"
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
                  onSelect={() => setRoleId(proposed.canonical_role_id)}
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
                  onSelect={() => setRoleId(role.canonical_role_id)}
                  className="min-h-[128px]"
                />
              ))}
            </CareerCardGroup>
          ) : (
            <Alert variant="warning" role="alert">
              {t('onboarding.clarify.noMatchingRoleAlert')}
            </Alert>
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
      throw new ApiError(
        res.error.status ?? 500,
        res.error.message,
        res.error.code,
        res.error.requestId,
        [],
        res.error.retryable,
        res.error.retryAfterSeconds,
      );
    }
    return res.data;
  }

  async function invokePollJobStatus(jobId: string): Promise<JobStatusDTO> {
    const res = await invoke('getJobStatus', { jobId });
    if (!res.ok) {
      throw new ApiError(
        res.error.status ?? 500,
        res.error.message,
        res.error.code,
        res.error.requestId,
        [],
        res.error.retryable,
        res.error.retryAfterSeconds,
      );
    }
    return res.data;
  }

  if (goal.status === 'confirmed') {
    const confirmedLevel: CareerLevel =
      goal.target_level ?? resolvedLevel ?? 'junior';
    return (
      <StepFrame
        currentStep={5}
        embedded={embedded}
        heading={t('onboarding.clarify.confirmedHeading')}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/career-profile"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle"
            >
              {t('onboarding.clarify.goToCareerProfile')}
            </Link>
            {embedded && (
              <Link
                href="/dashboard"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle"
              >
                {t('onboarding.common.goToDashboard')}
              </Link>
            )}
          </div>
        }
      >
        <p dir="auto" className="text-body text-text-secondary">
          {goal.proposed_role
            ? t('onboarding.clarify.confirmedBodyWithRole', {
                goal: goal.goal_text,
                role: goal.proposed_role.name,
              })
            : t('onboarding.clarify.confirmedBodyWithoutRole', {
                goal: goal.goal_text,
              })}
        </p>
        <RoadmapGenerateHandoff
          accessToken={accessToken}
          careerGoalId={goal.id}
          targetLevel={confirmedLevel}
          levelConfirmed={true}
          featureEnabled={roadmapFeatureEnabled}
          onGenerateRoadmap={accessToken ? undefined : invokeGenerateRoadmap}
          pollJobStatus={
            pollJobStatus ?? (accessToken ? undefined : invokePollJobStatus)
          }
        />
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
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action-primary-background px-5 text-label-lg text-action-primary-foreground hover:bg-action-primary-background-hover"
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
