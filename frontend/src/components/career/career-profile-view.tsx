'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type SVGProps,
} from 'react';
import type {
  CareerGoalResponse,
  CareerLevel,
  GenerateRoadmapRequestDTO,
  GoalStatus,
  JobAcceptedDTO,
  JobStatusDTO,
  ProfileResponse,
} from '@/lib/api/client';
import { ApiError, NetworkError } from '@/lib/api/client';
import {
  mappedApiErrorSource,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type M05Invoke,
} from '@/lib/api/error-mapper';
import { formatNumber, useI18n } from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { ChevronDownIcon, CompassIcon, InfoIcon } from '@/components/ui/icons';
import { Modal } from '@/components/ui/modal';
import { toneToAlertVariant } from '@/components/ui/multi-step-form-wrapper';
import { Stepper } from '@/components/ui/stepper';
import { Toast } from '@/components/ui/toast';
import {
  GOAL_TEXT_MAX,
  GOAL_TEXT_MIN,
  GoalSetupForm,
  clearGoalDraft,
  clearPendingGoalRole,
  clearPendingGoalTargetLevel,
  readPendingGoalTargetLevels,
  validateBoundedText,
  writePendingGoalTargetLevel,
} from '@/components/onboarding/goal-setup-form';
import { GoalClarifyForm } from '@/components/onboarding/goal-clarify-form';
import { CareerGoalItem } from './career-goal-item';
import { CareerPreferencesCard } from './career-preferences-card';
import { CareerSkillsSection } from './career-skills-section';

export const MAX_ACTIVE_GOALS = 3;

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const STATUS_ORDER: readonly GoalStatus[] = [
  'confirmed',
  'awaiting_confirmation',
  'clarifying',
  'discontinued',
];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isEditableGoalStatus(status: GoalStatus): boolean {
  return status === 'clarifying' || status === 'awaiting_confirmation';
}

/**
 * Canonicalizes valid RFC 9562 UUIDs to lowercase to match PostgreSQL `uuid` strings,
 * while preserving exact trimmed comparison semantics for non-UUID identifiers.
 */
function normalizeGoalId(value: string): string {
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

function goalIdsMatch(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  return normalizeGoalId(a) === normalizeGoalId(b);
}

/**
 * Under EP-C02 (`listCareerGoals({ limit: 100 })` with no status filter or cursor),
 * the backend fetches `limit + 1` rows and returns `meta.next_cursor = null` iff no
 * further rows exist. Absence from `items` therefore proves unavailability only when
 * the list is complete (`next_cursor === null` and the list read succeeded).
 */
function shouldClosePanelFromList(
  match: CareerGoalResponse | undefined,
  isCompleteList: boolean,
): boolean {
  if (match) {
    return !isEditableGoalStatus(match.status);
  }
  return isCompleteList;
}

/**
 * Classifies whether an `EP-C03` read failure definitively indicates the goal is
 * unavailable (invalid, missing, or foreign), versus a transient failure (network
 * error, HTTP 5xx, rate limit) where `?goalId=` should be retained for retry.
 */
function isDefinitiveGoalUnavailableError(error: {
  status: number | null;
  code?: string;
}): boolean {
  return (
    error.code === 'RESOURCE_NOT_FOUND' ||
    error.status === 404 ||
    error.status === 403 ||
    error.status === 400 ||
    error.status === 422
  );
}

function readRawUrlGoalId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('goalId')) return null;
    return params.get('goalId')?.trim() ?? '';
  } catch {
    return null;
  }
}

function readCurrentUrlGoalId(): string | null {
  const raw = readRawUrlGoalId();
  return raw && raw.length > 0 ? raw : null;
}

/**
 * Removes `?goalId=` from the browser URL strictly when the current query parameter
 * still matches `expectedRawGoalId`, preventing stale async handlers or delayed effects
 * from clearing a newer navigation's `goalId`.
 */
function clearCareerProfileGoalIdIfMatches(expectedRawGoalId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const currentRaw = readRawUrlGoalId();
    if (currentRaw === null || !goalIdsMatch(currentRaw, expectedRawGoalId)) {
      return;
    }
    syncCareerProfileGoalIdUrl(null, 'replace');
  } catch {
    // Restricted browser history contexts should never break confirmation flow.
  }
}

type GoalWorkspaceState =
  | { kind: 'idle' }
  | {
      kind: 'loading';
      goalId: string;
      source: 'popstate' | 'retry';
      requestId: number;
      /** Retained only during `source === 'retry'` so the alert stays mounted without flicker while retrying. */
      previousFailure?: {
        errorSource: ApiErrorSource;
        attemptSeq: number;
      };
    }
  | {
      kind: 'panel';
      instanceId: number;
      resetSeq: number;
      goalRevision: number;
      goal: CareerGoalResponse;
      targetLevel: CareerLevel | null;
      hasExplicitTargetLevel: boolean;
    }
  | {
      kind: 'recovery_error';
      goalId: string;
      errorSource: ApiErrorSource;
      attemptSeq: number;
    };

type ServerWorkspaceSnapshot =
  | { kind: 'panel'; goal: CareerGoalResponse }
  | { kind: 'recovery_error'; goalId: string; errorSource: ApiErrorSource }
  | { kind: 'clean_url'; rawGoalId: string | null }
  | { kind: 'none' };

function getWorkspaceGoalId(state: GoalWorkspaceState): string | null {
  switch (state.kind) {
    case 'idle':
      return null;
    case 'panel':
      return state.goal.id;
    case 'loading':
    case 'recovery_error':
      return state.goalId;
  }
}

function buildServerWorkspaceSnapshot(
  recoverableGoal: CareerGoalResponse | null,
  recoveryGoalId: string | null,
  recoveryError: ApiErrorSource | null,
  shouldCleanGoalIdParam: boolean,
  cleanGoalIdParamValue: string | null,
): ServerWorkspaceSnapshot {
  if (recoverableGoal) {
    return { kind: 'panel', goal: recoverableGoal };
  }
  if (recoveryGoalId && recoveryError) {
    return {
      kind: 'recovery_error',
      goalId: recoveryGoalId,
      errorSource: recoveryError,
    };
  }
  if (shouldCleanGoalIdParam) {
    return { kind: 'clean_url', rawGoalId: cleanGoalIdParamValue };
  }
  return { kind: 'none' };
}

function hasServerWorkspaceChanged(
  prev: ServerWorkspaceSnapshot,
  next: ServerWorkspaceSnapshot,
): boolean {
  if (prev.kind !== next.kind) return true;
  switch (prev.kind) {
    case 'panel':
      return hasGoalSnapshotChanged(
        prev.goal,
        (next as Extract<ServerWorkspaceSnapshot, { kind: 'panel' }>).goal,
      );
    case 'recovery_error': {
      const nextErr = next as Extract<
        ServerWorkspaceSnapshot,
        { kind: 'recovery_error' }
      >;
      return (
        prev.goalId !== nextErr.goalId ||
        prev.errorSource !== nextErr.errorSource
      );
    }
    case 'clean_url':
      return (
        prev.rawGoalId !==
        (next as Extract<ServerWorkspaceSnapshot, { kind: 'clean_url' }>)
          .rawGoalId
      );
    case 'none':
      return false;
  }
}

/**
 * Synchronizes strictly the `goalId` query parameter into the browser URL without adding
 * goal text, personal data, or tokens, while preserving Next.js App Router history state.
 */
export function syncCareerProfileGoalIdUrl(
  goalId: string | null,
  mode: 'push' | 'replace' = 'replace',
): void {
  if (typeof window === 'undefined') return;
  try {
    const pathname = window.location.pathname || '/career-profile';
    const params = new URLSearchParams(window.location.search);
    if (goalId && goalId.trim().length > 0) {
      params.set('goalId', goalId.trim());
    } else {
      if (!params.has('goalId')) return;
      params.delete('goalId');
    }
    const qs = params.toString();
    const nextUrl = qs ? `${pathname}?${qs}` : pathname;
    const currentUrl = `${pathname}${window.location.search}`;
    if (currentUrl === nextUrl) return;
    if (mode === 'push') {
      window.history.pushState(window.history.state, '', nextUrl);
    } else {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  } catch {
    // Restricted browser history contexts should never break confirmation flow.
  }
}

function hasGoalSnapshotChanged(
  current: CareerGoalResponse,
  refreshed: CareerGoalResponse,
): boolean {
  if (
    current.id !== refreshed.id ||
    current.status !== refreshed.status ||
    current.goal_text !== refreshed.goal_text ||
    current.clarification_round !== refreshed.clarification_round ||
    current.clarification_question !== refreshed.clarification_question ||
    current.proposed_role?.canonical_role_id !==
      refreshed.proposed_role?.canonical_role_id ||
    current.proposed_role?.name !== refreshed.proposed_role?.name ||
    current.suggested_level !== refreshed.suggested_level ||
    current.target_level !== refreshed.target_level ||
    current.roadmap_id !== refreshed.roadmap_id ||
    current.created_at !== refreshed.created_at ||
    current.alternative_roles.length !== refreshed.alternative_roles.length
  ) {
    return true;
  }
  for (let i = 0; i < current.alternative_roles.length; i += 1) {
    const prevRole = current.alternative_roles[i];
    const nextRole = refreshed.alternative_roles[i];
    if (
      prevRole.canonical_role_id !== nextRole?.canonical_role_id ||
      prevRole.name !== nextRole?.name ||
      prevRole.rationale !== nextRole?.rationale
    ) {
      return true;
    }
  }
  return false;
}

function haveGoalListsChanged(
  prev: readonly CareerGoalResponse[],
  next: readonly CareerGoalResponse[],
): boolean {
  if (prev.length !== next.length) {
    return true;
  }
  for (let i = 0; i < prev.length; i += 1) {
    if (hasGoalSnapshotChanged(prev[i], next[i])) {
      return true;
    }
  }
  return false;
}

function haveStringListsChanged(
  prev: readonly string[],
  next: readonly string[],
): boolean {
  if (prev.length !== next.length) {
    return true;
  }
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) {
      return true;
    }
  }
  return false;
}

function hasProfileSnapshotChanged(
  prev: ProfileResponse | null,
  next: ProfileResponse | null,
): boolean {
  if (prev === next) {
    return false;
  }
  if (!prev || !next) {
    return true;
  }
  if (
    prev.updated_at !== next.updated_at ||
    prev.current_role !== next.current_role ||
    prev.education !== next.education ||
    prev.education_level !== next.education_level ||
    prev.experience_level !== next.experience_level ||
    prev.existing_skills_none !== next.existing_skills_none ||
    prev.learning_preference !== next.learning_preference ||
    prev.preferred_daily_hours !== next.preferred_daily_hours ||
    prev.timezone !== next.timezone ||
    prev.timezone_detected !== next.timezone_detected ||
    prev.profile_complete !== next.profile_complete ||
    prev.progress_initialization !== next.progress_initialization ||
    prev.existing_skills.length !== next.existing_skills.length ||
    haveStringListsChanged(
      prev.active_career_goal_ids,
      next.active_career_goal_ids,
    ) ||
    haveStringListsChanged(prev.missing_fields, next.missing_fields)
  ) {
    return true;
  }
  for (let i = 0; i < prev.existing_skills.length; i += 1) {
    const prevSkill = prev.existing_skills[i];
    const nextSkill = next.existing_skills[i];
    if (
      prevSkill.skill_id !== nextSkill?.skill_id ||
      prevSkill.name !== nextSkill?.name
    ) {
      return true;
    }
  }
  const prevUnresolved = prev.unresolved_skills ?? [];
  const nextUnresolved = next.unresolved_skills ?? [];
  if (prevUnresolved.length !== nextUnresolved.length) {
    return true;
  }
  for (let i = 0; i < prevUnresolved.length; i += 1) {
    const prevItem = prevUnresolved[i];
    const nextItem = nextUnresolved[i];
    if (
      prevItem.input !== nextItem?.input ||
      prevItem.candidates.length !== nextItem.candidates.length
    ) {
      return true;
    }
    for (let j = 0; j < prevItem.candidates.length; j += 1) {
      if (
        prevItem.candidates[j].skill_id !== nextItem.candidates[j]?.skill_id ||
        prevItem.candidates[j].name !== nextItem.candidates[j]?.name
      ) {
        return true;
      }
    }
  }
  return false;
}

function PlusIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('block shrink-0', className)}
      {...props}
    >
      <path d="M5 12h14M12 5v14" />
    </svg>
  );
}

function ArchiveIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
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
      className={cn('block shrink-0', className)}
      {...props}
    >
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

function InlineGoalStepHeader({ currentStep }: { currentStep: 1 | 2 }) {
  const { locale, t } = useI18n();
  const inlineGoalSteps = [
    {
      number: 1,
      label: t('careerGoals.inlineSteps.step1Label'),
      title: t('careerGoals.inlineSteps.step1Title'),
    },
    {
      number: 2,
      label: t('careerGoals.inlineSteps.step2Label'),
      title: t('careerGoals.inlineSteps.step2Title'),
    },
  ] as const;
  const total = inlineGoalSteps.length;
  const active = inlineGoalSteps[currentStep - 1];
  const currentFormatted = formatNumber(currentStep, locale);
  const totalFormatted = formatNumber(total, locale);

  return (
    <Stepper
      className="mb-6"
      title={active.title}
      stepCounterText={t('careerGoals.inlineSteps.stepCounter', {
        current: currentFormatted,
        total: totalFormatted,
      })}
      percentComplete={Math.round((currentStep / total) * 100)}
      ariaLabel={t('careerGoals.inlineSteps.stepsAria')}
      progressAriaLabel={t('careerGoals.inlineSteps.progressAria', {
        current: currentFormatted,
        total: totalFormatted,
      })}
      progressValueNow={currentStep}
      progressValueMin={1}
      progressValueMax={total}
      progressValueText={t('careerGoals.inlineSteps.progressValueText', {
        current: currentFormatted,
        total: totalFormatted,
        title: active.title,
      })}
      steps={inlineGoalSteps.map((step) => ({
        id: String(step.number),
        label: step.label,
        status:
          step.number === currentStep
            ? 'current'
            : step.number < currentStep
              ? 'completed'
              : 'upcoming',
      }))}
    />
  );
}

export interface CareerProfileViewProps {
  initialGoals: CareerGoalResponse[];
  initialNextCursor?: string | null;
  /** Eligible `clarifying` or `awaiting_confirmation` goal recovered server-side from `?goalId=<uuid>` (EP-C03). */
  initialClarifyingGoal?: CareerGoalResponse | null;
  /** Valid `?goalId=<uuid>` whose server-side EP-C03 lookup failed transiently and can be retried. */
  initialRecoveryGoalId?: string | null;
  /** Serializable transient EP-C03 failure source associated with `initialRecoveryGoalId`. */
  initialRecoveryError?: ApiErrorSource | null;
  /** True when the incoming URL carried an invalid, foreign, missing, or non-editable `goalId` that should be cleaned. */
  shouldCleanGoalIdParam?: boolean;
  /** Exact raw `?goalId=` query value that `shouldCleanGoalIdParam` refers to, for goal-scoped cleanup. */
  cleanGoalIdParamValue?: string | null;
  profile: ProfileResponse | null;
  goalsError?: string | null;
  profileError?: string | null;
  userId?: string;
  invoke: M05Invoke;
}

/**
 * Screen 14 (`/career-profile`): goals grouped by status (EP-C02), reword unconfirmed goals (EP-C06),
 * discontinue with confirmation (EP-C07) and a read/modal-edit view of skills/preferences (EP-P01..P05).
 */
export function CareerProfileView({
  initialGoals,
  initialNextCursor = null,
  initialClarifyingGoal = null,
  initialRecoveryGoalId = null,
  initialRecoveryError = null,
  shouldCleanGoalIdParam = false,
  cleanGoalIdParamValue = null,
  profile: initialProfile,
  goalsError,
  profileError,
  userId,
  invoke,
}: CareerProfileViewProps) {
  const { locale, messages, t } = useI18n();
  const initialRecoverableGoal =
    initialClarifyingGoal && isEditableGoalStatus(initialClarifyingGoal.status)
      ? initialClarifyingGoal
      : null;
  const normalizedInitialRecoveryGoalId = initialRecoveryGoalId
    ? normalizeGoalId(initialRecoveryGoalId)
    : null;
  const normalizedGoalsError = goalsError ?? null;
  const incomingServerWorkspace = buildServerWorkspaceSnapshot(
    initialRecoverableGoal,
    normalizedInitialRecoveryGoalId,
    initialRecoveryError,
    shouldCleanGoalIdParam,
    cleanGoalIdParamValue,
  );
  const [syncedInitialProps, setSyncedInitialProps] = useState<{
    goals: CareerGoalResponse[];
    profile: ProfileResponse | null;
    nextCursor: string | null;
    goalsError: string | null;
    serverWorkspace: ServerWorkspaceSnapshot;
  }>(() => ({
    goals: initialGoals,
    profile: initialProfile,
    nextCursor: initialNextCursor,
    goalsError: normalizedGoalsError,
    serverWorkspace: incomingServerWorkspace,
  }));
  const [goals, setGoals] = useState<CareerGoalResponse[]>(initialGoals);
  const [profile, setProfile] = useState<ProfileResponse | null>(initialProfile);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [snapshotGeneration, setSnapshotGeneration] = useState(0);
  const [rscGoalRevisions, setRscGoalRevisions] = useState<
    Record<string, number>
  >({});
  const [localGoalRevisions, setLocalGoalRevisions] = useState<
    Record<string, number>
  >({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editTouched, setEditTouched] = useState(false);
  const [discontinueTarget, setDiscontinueTarget] = useState<CareerGoalResponse | null>(null);
  const [discontinuedExpanded, setDiscontinuedExpanded] = useState(false);
  const [inlineAddSessionId, setInlineAddSessionId] = useState<number | null>(null);
  const isAddingGoal = inlineAddSessionId !== null;
  const inlineAddSessionRef = useRef(0);
  const activeAddSessionIdRef = useRef<number | null>(null);
  const learningSettingsAppliedSessionRef = useRef(0);
  const clarifyingInstanceRef = useRef(initialRecoverableGoal ? 1 : 0);
  const localGoalRevisionsRef = useRef<Record<string, number>>({});
  const snapshotGenerationRef = useRef(0);
  const rscGoalRevisionsRef = useRef<Record<string, number>>({});
  const goalsRef = useRef<CareerGoalResponse[]>(goals);
  const invokeRef = useRef(invoke);
  const userIdRef = useRef(userId);
  const selectedTargetLevelsRef = useRef<Record<string, CareerLevel>>({});
  const workspaceRequestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const hasClientNavigatedRef = useRef(false);
  const [serverWorkspaceRev, setServerWorkspaceRev] = useState(0);
  const serverWorkspaceRevRef = useRef(0);
  const [recoveryAttemptSeq, setRecoveryAttemptSeq] = useState(() =>
    incomingServerWorkspace.kind === 'recovery_error' ? 1 : 0,
  );
  const recoveryAttemptSeqRef = useRef(recoveryAttemptSeq);
  const [selectedTargetLevels, setSelectedTargetLevels] = useState<
    Record<string, CareerLevel>
  >({});
  const [workspace, setWorkspace] = useState<GoalWorkspaceState>(() => {
    if (incomingServerWorkspace.kind === 'panel') {
      return {
        kind: 'panel',
        instanceId: 1,
        resetSeq: 0,
        goalRevision: 0,
        goal: incomingServerWorkspace.goal,
        targetLevel: incomingServerWorkspace.goal.target_level ?? null,
        hasExplicitTargetLevel: false,
      };
    }
    if (incomingServerWorkspace.kind === 'recovery_error') {
      return {
        kind: 'recovery_error',
        goalId: incomingServerWorkspace.goalId,
        errorSource: incomingServerWorkspace.errorSource,
        attemptSeq: 1,
      };
    }
    return { kind: 'idle' };
  });
  const workspaceRef = useRef<GoalWorkspaceState>(workspace);
  const [pendingUrlCleanup, setPendingUrlCleanup] = useState<{
    expectedRawGoalId: string | null;
    fromInitialMount: boolean;
  } | null>(() =>
    incomingServerWorkspace.kind === 'clean_url'
      ? {
          expectedRawGoalId: incomingServerWorkspace.rawGoalId,
          fromInitialMount: true,
        }
      : null,
  );
  const goalsHeadingRef = useRef<HTMLHeadingElement | null>(null);

  if (
    syncedInitialProps.goals !== initialGoals ||
    syncedInitialProps.profile !== initialProfile ||
    syncedInitialProps.nextCursor !== initialNextCursor ||
    syncedInitialProps.goalsError !== normalizedGoalsError ||
    hasServerWorkspaceChanged(
      syncedInitialProps.serverWorkspace,
      incomingServerWorkspace,
    )
  ) {
    const goalsPropChanged =
      (syncedInitialProps.goals !== initialGoals &&
        haveGoalListsChanged(syncedInitialProps.goals, initialGoals)) ||
      syncedInitialProps.goalsError !== normalizedGoalsError;
    const cursorPropChanged =
      syncedInitialProps.nextCursor !== initialNextCursor;
    const profilePropChanged =
      syncedInitialProps.profile !== initialProfile &&
      hasProfileSnapshotChanged(syncedInitialProps.profile, initialProfile);
    const prevServerWorkspace = syncedInitialProps.serverWorkspace;
    const serverWorkspaceChanged = hasServerWorkspaceChanged(
      prevServerWorkspace,
      incomingServerWorkspace,
    );

    setSyncedInitialProps({
      goals: initialGoals,
      profile: initialProfile,
      nextCursor: initialNextCursor,
      goalsError: normalizedGoalsError,
      serverWorkspace: incomingServerWorkspace,
    });

    let workspaceTransitionedByServer = false;
    let nextWorkspaceState: GoalWorkspaceState = workspace;
    let nextServerRev = serverWorkspaceRev;
    let nextAttemptSeq = recoveryAttemptSeq;
    let serverChangedPanelGoalId: string | null = null;
    let nextCleanup: {
      expectedRawGoalId: string | null;
      fromInitialMount: boolean;
    } | null | undefined = undefined;
    const changedGoalIds = new Set<string>();

    if (serverWorkspaceChanged) {
      const currentUrlRawGoalId = readRawUrlGoalId();
      const currentUrlGoalId =
        currentUrlRawGoalId && currentUrlRawGoalId.length > 0
          ? currentUrlRawGoalId
          : null;

      if (incomingServerWorkspace.kind === 'panel') {
        const incomingGoal = incomingServerWorkspace.goal;
        // Stale RSC protection (M11): ignore server panel snapshots targeting an older URL.
        if (goalIdsMatch(currentUrlGoalId, incomingGoal.id)) {
          const isSamePanel =
            workspace.kind === 'panel' && workspace.goal.id === incomingGoal.id;
          if (
            !isSamePanel ||
            hasGoalSnapshotChanged(workspace.goal, incomingGoal)
          ) {
            serverChangedPanelGoalId = normalizeGoalId(incomingGoal.id);
            nextWorkspaceState = {
              kind: 'panel',
              instanceId: isSamePanel
                ? workspace.instanceId
                : (workspace.kind === 'panel' ? workspace.instanceId : 0) + 1,
              resetSeq: isSamePanel ? workspace.resetSeq + 1 : 0,
              // Finalized below once `nextRscRevisions` commits all per-goal bumps for this render.
              goalRevision: workspace.kind === 'panel' ? workspace.goalRevision : 0,
              goal: incomingGoal,
              targetLevel: incomingGoal.target_level ?? null,
              hasExplicitTargetLevel: false,
            };
            workspaceTransitionedByServer = true;
            nextServerRev += 1;
            nextCleanup = null;
          }
        }
      } else if (incomingServerWorkspace.kind === 'recovery_error') {
        // Stale RSC protection (M11) + Finding 1: atomically replace even an open panel
        // with the transient recovery alert without removing ?goalId=.
        if (goalIdsMatch(currentUrlGoalId, incomingServerWorkspace.goalId)) {
          nextAttemptSeq += 1;
          nextWorkspaceState = {
            kind: 'recovery_error',
            goalId: incomingServerWorkspace.goalId,
            errorSource: incomingServerWorkspace.errorSource,
            attemptSeq: nextAttemptSeq,
          };
          workspaceTransitionedByServer = true;
          nextServerRev += 1;
          nextCleanup = null;
        }
      } else if (incomingServerWorkspace.kind === 'clean_url') {
        const effectiveCleanTarget =
          incomingServerWorkspace.rawGoalId ??
          (prevServerWorkspace.kind === 'recovery_error'
            ? prevServerWorkspace.goalId
            : prevServerWorkspace.kind === 'panel'
              ? prevServerWorkspace.goal.id
              : null);
        // Stale RSC protection (M11) + Finding 2: apply cleanup & cancel pending retries
        // strictly when the current URL still targets the same unrecoverable param.
        if (
          effectiveCleanTarget !== null &&
          goalIdsMatch(currentUrlRawGoalId, effectiveCleanTarget)
        ) {
          nextWorkspaceState = { kind: 'idle' };
          workspaceTransitionedByServer = true;
          nextServerRev += 1;
          nextCleanup = {
            expectedRawGoalId: effectiveCleanTarget,
            fromInitialMount: false,
          };
        }
      } else if (
        prevServerWorkspace.kind === 'panel' ||
        prevServerWorkspace.kind === 'recovery_error'
      ) {
        // Soft navigation back to /career-profile (no ?goalId=): only close when URL is truly empty.
        if (currentUrlRawGoalId === null) {
          nextWorkspaceState = { kind: 'idle' };
          workspaceTransitionedByServer = true;
          nextServerRev += 1;
          nextCleanup = null;
        }
      }
    }

    if (goalsPropChanged) {
      const currentById = new Map(goals.map((g) => [normalizeGoalId(g.id), g]));
      const incomingById = new Map(
        initialGoals.map((g) => [normalizeGoalId(g.id), g]),
      );
      const isCompleteIncomingList =
        normalizedGoalsError === null && initialNextCursor === null;
      for (const currentGoal of goals) {
        const canonicalId = normalizeGoalId(currentGoal.id);
        const incomingMatch = incomingById.get(canonicalId);
        if (
          (!incomingMatch && isCompleteIncomingList) ||
          (incomingMatch && hasGoalSnapshotChanged(currentGoal, incomingMatch))
        ) {
          changedGoalIds.add(canonicalId);
        }
      }
      for (const incomingGoal of initialGoals) {
        const canonicalId = normalizeGoalId(incomingGoal.id);
        if (!currentById.has(canonicalId)) {
          changedGoalIds.add(canonicalId);
        }
      }

      if (!workspaceTransitionedByServer) {
        if (nextWorkspaceState.kind === 'panel') {
          const panelGoalId = normalizeGoalId(nextWorkspaceState.goal.id);
          const refreshedClarifying = incomingById.get(panelGoalId);
          if (
            shouldClosePanelFromList(
              refreshedClarifying,
              isCompleteIncomingList,
            )
          ) {
            const closingGoalId = nextWorkspaceState.goal.id;
            changedGoalIds.add(panelGoalId);
            nextWorkspaceState = { kind: 'idle' };
            workspaceTransitionedByServer = true;
            nextServerRev += 1;
            nextCleanup = {
              expectedRawGoalId: closingGoalId,
              fromInitialMount: false,
            };
          } else if (
            refreshedClarifying &&
            hasGoalSnapshotChanged(nextWorkspaceState.goal, refreshedClarifying)
          ) {
            changedGoalIds.add(panelGoalId);
            nextWorkspaceState = {
              ...nextWorkspaceState,
              resetSeq: nextWorkspaceState.resetSeq + 1,
              goal: refreshedClarifying,
              targetLevel: nextWorkspaceState.hasExplicitTargetLevel
                ? nextWorkspaceState.targetLevel
                : (refreshedClarifying.target_level ?? null),
            };
            workspaceTransitionedByServer = true;
          }
        } else if (
          nextWorkspaceState.kind === 'recovery_error' ||
          (nextWorkspaceState.kind === 'loading' &&
            nextWorkspaceState.source === 'retry')
        ) {
          const activeGoalId = normalizeGoalId(nextWorkspaceState.goalId);
          const refreshedRecovery = incomingById.get(activeGoalId);
          if (
            refreshedRecovery &&
            !isEditableGoalStatus(refreshedRecovery.status)
          ) {
            nextWorkspaceState = { kind: 'idle' };
            workspaceTransitionedByServer = true;
            nextServerRev += 1;
            nextCleanup = {
              expectedRawGoalId: activeGoalId,
              fromInitialMount: false,
            };
          }
        }
      }

      setGoals(initialGoals);
      if (
        editingId !== null &&
        !initialGoals.some(
          (g) => g.id === editingId && isEditableGoalStatus(g.status),
        )
      ) {
        setEditingId(null);
      }

      const activePanelId =
        nextWorkspaceState.kind === 'panel'
          ? normalizeGoalId(nextWorkspaceState.goal.id)
          : null;
      const staleTargetLevelIds = Object.keys(selectedTargetLevels).filter(
        (id) => {
          const canonicalId = normalizeGoalId(id);
          const match = incomingById.get(canonicalId);
          if (
            !match &&
            !isCompleteIncomingList &&
            activePanelId !== null &&
            canonicalId === activePanelId
          ) {
            return false;
          }
          return !match || !isEditableGoalStatus(match.status);
        },
      );
      if (staleTargetLevelIds.length > 0) {
        const nextSelected = { ...selectedTargetLevels };
        for (const id of staleTargetLevelIds) {
          delete nextSelected[id];
        }
        setSelectedTargetLevels(nextSelected);
      }
    }

    if (serverChangedPanelGoalId !== null) {
      changedGoalIds.add(serverChangedPanelGoalId);
    }

    let nextRscRevisions = rscGoalRevisions;
    if (changedGoalIds.size > 0) {
      nextRscRevisions = { ...rscGoalRevisions };
      for (const id of changedGoalIds) {
        nextRscRevisions[id] = (nextRscRevisions[id] ?? 0) + 1;
      }
      setRscGoalRevisions(nextRscRevisions);
    }

    // Group A invariant: always compute an active panel's `goalRevision` from the final
    // committed `localGoalRevisions` + `nextRscRevisions` for this render.
    if (nextWorkspaceState.kind === 'panel') {
      const panelGoalId = normalizeGoalId(nextWorkspaceState.goal.id);
      const finalPanelRevision =
        (localGoalRevisions[panelGoalId] ?? 0) +
        (nextRscRevisions[panelGoalId] ?? 0);
      if (nextWorkspaceState.goalRevision !== finalPanelRevision) {
        nextWorkspaceState = {
          ...nextWorkspaceState,
          goalRevision: finalPanelRevision,
        };
        workspaceTransitionedByServer = true;
      }
    }

    if (workspaceTransitionedByServer) {
      setWorkspace(nextWorkspaceState);
    }
    if (nextServerRev !== serverWorkspaceRev) {
      setServerWorkspaceRev(nextServerRev);
    }
    if (nextAttemptSeq !== recoveryAttemptSeq) {
      setRecoveryAttemptSeq(nextAttemptSeq);
    }
    if (nextCleanup !== undefined) {
      setPendingUrlCleanup(nextCleanup);
    }

    if (goalsPropChanged || cursorPropChanged) {
      setNextCursor(initialNextCursor);
      setSnapshotGeneration(snapshotGeneration + 1);
    }
    if (profilePropChanged) {
      setProfile(initialProfile);
    }
  }

  useIsomorphicLayoutEffect(() => {
    snapshotGenerationRef.current = snapshotGeneration;
  }, [snapshotGeneration]);

  useIsomorphicLayoutEffect(() => {
    rscGoalRevisionsRef.current = rscGoalRevisions;
  }, [rscGoalRevisions]);

  useIsomorphicLayoutEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useIsomorphicLayoutEffect(() => {
    serverWorkspaceRevRef.current = serverWorkspaceRev;
  }, [serverWorkspaceRev]);

  useIsomorphicLayoutEffect(() => {
    goalsRef.current = goals;
  }, [goals]);

  useIsomorphicLayoutEffect(() => {
    recoveryAttemptSeqRef.current = recoveryAttemptSeq;
  }, [recoveryAttemptSeq]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    invokeRef.current = invoke;
    userIdRef.current = userId;
    selectedTargetLevelsRef.current = selectedTargetLevels;
  });

  // Goal-scoped URL cleanup for server-driven invalid, foreign, missing, or non-editable `?goalId=` states.
  useEffect(() => {
    if (!pendingUrlCleanup) return;
    if (workspaceRef.current.kind !== 'idle') return;
    const { expectedRawGoalId, fromInitialMount } = pendingUrlCleanup;
    if (expectedRawGoalId !== null) {
      clearCareerProfileGoalIdIfMatches(expectedRawGoalId);
    } else if (fromInitialMount && !hasClientNavigatedRef.current) {
      const currentRaw = readRawUrlGoalId();
      if (currentRaw !== null) {
        clearCareerProfileGoalIdIfMatches(currentRaw);
      }
    }
  }, [pendingUrlCleanup]);

  function transitionWorkspace(
    nextState: GoalWorkspaceState,
    options?: {
      advanceRequestSeq?: boolean;
      markClientNavigated?: boolean;
      clearPendingUrlCleanup?: boolean;
    },
  ) {
    if (options?.advanceRequestSeq) {
      workspaceRequestSeqRef.current += 1;
    }
    if (options?.markClientNavigated) {
      hasClientNavigatedRef.current = true;
    }
    if (options?.clearPendingUrlCleanup) {
      setPendingUrlCleanup(null);
    }
    workspaceRef.current = nextState;
    setWorkspace(nextState);
  }

  function commitGoals(
    updater: (prev: CareerGoalResponse[]) => CareerGoalResponse[],
  ) {
    const next = updater(goalsRef.current);
    goalsRef.current = next;
    setGoals(next);
  }

  function nextRecoveryAttemptSeq(): number {
    const next = recoveryAttemptSeqRef.current + 1;
    recoveryAttemptSeqRef.current = next;
    setRecoveryAttemptSeq(next);
    return next;
  }

  async function runWorkspaceGoalLookup(
    canonicalGoalId: string,
    reqSeq: number,
    capturedServerRev: number,
    source: 'popstate' | 'retry',
    isEffectActive: () => boolean,
    attempt = 0,
  ): Promise<void> {
    const isStillOwned = () =>
      isEffectActive() &&
      mountedRef.current &&
      workspaceRequestSeqRef.current === reqSeq &&
      serverWorkspaceRevRef.current === capturedServerRev;

    const capturedGoalRevision = getGoalRevision(canonicalGoalId);

    const openPanelFromGoal = (targetGoal: CareerGoalResponse) => {
      activeAddSessionIdRef.current = null;
      setInlineAddSessionId(null);
      const explicitLocalLevel =
        selectedTargetLevelsRef.current[targetGoal.id] ??
        readPendingGoalTargetLevels(userIdRef.current)[targetGoal.id] ??
        null;
      clarifyingInstanceRef.current += 1;
      transitionWorkspaceRef.current({
        kind: 'panel',
        instanceId: clarifyingInstanceRef.current,
        resetSeq: 0,
        goalRevision: getGoalRevision(targetGoal.id),
        goal: targetGoal,
        targetLevel: explicitLocalLevel ?? targetGoal.target_level ?? null,
        hasExplicitTargetLevel: explicitLocalLevel !== null,
      });
      if (source === 'retry') {
        syncCareerProfileGoalIdUrl(targetGoal.id, 'replace');
      }
    };

    const reconcileAfterRevisionDrift = async (
      editableFallbackGoal: CareerGoalResponse | null,
      fallbackError: ApiErrorSource | null,
      isDefinitiveUnavailable: boolean,
    ): Promise<void> => {
      const newerLocalGoal = goalsRef.current.find(
        (g) => normalizeGoalId(g.id) === canonicalGoalId,
      );
      if (newerLocalGoal) {
        if (isEditableGoalStatus(newerLocalGoal.status)) {
          openPanelFromGoal(newerLocalGoal);
        } else {
          transitionWorkspaceRef.current({ kind: 'idle' });
          clearCareerProfileGoalIdIfMatches(canonicalGoalId);
        }
        return;
      }

      if (attempt === 0) {
        await runWorkspaceGoalLookup(
          canonicalGoalId,
          reqSeq,
          capturedServerRev,
          source,
          isEffectActive,
          attempt + 1,
        );
        return;
      }

      if (isDefinitiveUnavailable) {
        transitionWorkspaceRef.current({ kind: 'idle' });
        clearCareerProfileGoalIdIfMatches(canonicalGoalId);
      } else if (fallbackError !== null) {
        transitionWorkspaceRef.current({
          kind: 'recovery_error',
          goalId: canonicalGoalId,
          errorSource: fallbackError,
          attemptSeq: nextRecoveryAttemptSeqRef.current(),
        });
      } else if (editableFallbackGoal !== null) {
        openPanelFromGoal(editableFallbackGoal);
      } else {
        transitionWorkspaceRef.current({ kind: 'idle' });
        clearCareerProfileGoalIdIfMatches(canonicalGoalId);
      }
    };

    try {
      const res = await invokeRef.current('getCareerGoal', {
        id: canonicalGoalId,
      });
      if (!isStillOwned()) {
        return;
      }
      if (getGoalRevision(canonicalGoalId) !== capturedGoalRevision) {
        const editableFallback =
          res.ok && isEditableGoalStatus(res.data.status) ? res.data : null;
        const definitive =
          (res.ok && !isEditableGoalStatus(res.data.status)) ||
          (!res.ok && isDefinitiveGoalUnavailableError(res.error));
        const fallbackError =
          !res.ok && !isDefinitiveGoalUnavailableError(res.error)
            ? mappedApiErrorSource(res.error)
            : null;
        await reconcileAfterRevisionDrift(
          editableFallback,
          fallbackError,
          definitive,
        );
        return;
      }

      if (res.ok && isEditableGoalStatus(res.data.status)) {
        const recoveredGoal = res.data;
        if (source === 'retry') {
          commitGoals((prev) =>
            prev.some((item) => item.id === recoveredGoal.id)
              ? prev.map((item) =>
                  item.id === recoveredGoal.id ? recoveredGoal : item,
                )
              : prev,
          );
        }
        openPanelFromGoal(recoveredGoal);
      } else if (res.ok) {
        if (source === 'retry') {
          const settledGoal = res.data;
          commitGoals((prev) =>
            prev.some((item) => item.id === settledGoal.id)
              ? prev.map((item) =>
                  item.id === settledGoal.id ? settledGoal : item,
                )
              : prev,
          );
        }
        transitionWorkspaceRef.current({ kind: 'idle' });
        clearCareerProfileGoalIdIfMatches(canonicalGoalId);
      } else if (isDefinitiveGoalUnavailableError(res.error)) {
        transitionWorkspaceRef.current({ kind: 'idle' });
        clearCareerProfileGoalIdIfMatches(canonicalGoalId);
      } else {
        transitionWorkspaceRef.current({
          kind: 'recovery_error',
          goalId: canonicalGoalId,
          errorSource: mappedApiErrorSource(res.error),
          attemptSeq: nextRecoveryAttemptSeqRef.current(),
        });
      }
    } catch (err) {
      if (!isStillOwned()) {
        return;
      }
      if (getGoalRevision(canonicalGoalId) !== capturedGoalRevision) {
        await reconcileAfterRevisionDrift(null, rawApiError(err), false);
        return;
      }
      transitionWorkspaceRef.current({
        kind: 'recovery_error',
        goalId: canonicalGoalId,
        errorSource: rawApiError(err),
        attemptSeq: nextRecoveryAttemptSeqRef.current(),
      });
    }
  }

  const transitionWorkspaceRef = useRef(transitionWorkspace);
  const nextRecoveryAttemptSeqRef = useRef(nextRecoveryAttemptSeq);
  const runWorkspaceGoalLookupRef = useRef(runWorkspaceGoalLookup);
  useIsomorphicLayoutEffect(() => {
    transitionWorkspaceRef.current = transitionWorkspace;
    nextRecoveryAttemptSeqRef.current = nextRecoveryAttemptSeq;
    runWorkspaceGoalLookupRef.current = runWorkspaceGoalLookup;
  });

  // Keep workspace state consistent across browser back/forward navigation.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const handlePopState = () => {
      const nextRawGoalId = readRawUrlGoalId();
      const nextGoalId =
        nextRawGoalId && nextRawGoalId.length > 0
          ? normalizeGoalId(nextRawGoalId)
          : '';
      hasClientNavigatedRef.current = true;
      setPendingUrlCleanup(null);
      workspaceRequestSeqRef.current += 1;
      const reqSeq = workspaceRequestSeqRef.current;
      const capturedServerRev = serverWorkspaceRevRef.current;

      if (!nextGoalId) {
        if (nextRawGoalId !== null) {
          clearCareerProfileGoalIdIfMatches(nextRawGoalId);
        }
        if (workspaceRef.current.kind !== 'idle') {
          transitionWorkspaceRef.current({ kind: 'idle' });
        }
        return;
      }

      if (
        workspaceRef.current.kind === 'panel' &&
        goalIdsMatch(workspaceRef.current.goal.id, nextGoalId)
      ) {
        return;
      }

      const localMatch = goalsRef.current.find((g) =>
        goalIdsMatch(g.id, nextGoalId),
      );
      if (localMatch) {
        if (isEditableGoalStatus(localMatch.status)) {
          activeAddSessionIdRef.current = null;
          setInlineAddSessionId(null);
          const explicitLocalLevel =
            selectedTargetLevelsRef.current[localMatch.id] ??
            readPendingGoalTargetLevels(userIdRef.current)[localMatch.id] ??
            null;
          clarifyingInstanceRef.current += 1;
          transitionWorkspaceRef.current({
            kind: 'panel',
            instanceId: clarifyingInstanceRef.current,
            resetSeq: 0,
            goalRevision:
              (localGoalRevisionsRef.current[normalizeGoalId(localMatch.id)] ??
                0) +
              (rscGoalRevisionsRef.current[normalizeGoalId(localMatch.id)] ??
                0),
            goal: localMatch,
            targetLevel: explicitLocalLevel ?? localMatch.target_level ?? null,
            hasExplicitTargetLevel: explicitLocalLevel !== null,
          });
        } else {
          transitionWorkspaceRef.current({ kind: 'idle' });
          clearCareerProfileGoalIdIfMatches(nextGoalId);
        }
        return;
      }

      if (!UUID_RE.test(nextGoalId)) {
        transitionWorkspaceRef.current({ kind: 'idle' });
        clearCareerProfileGoalIdIfMatches(nextGoalId);
        return;
      }

      // Immediately replace any prior panel or recovery alert so stale controls
      // for the previous history entry cannot act against the new URL target.
      transitionWorkspaceRef.current({
        kind: 'loading',
        goalId: nextGoalId,
        source: 'popstate',
        requestId: reqSeq,
      });

      void runWorkspaceGoalLookupRef.current(
        nextGoalId,
        reqSeq,
        capturedServerRev,
        'popstate',
        () => active,
      );
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      active = false;
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const prevGoalsForPendingClearRef = useRef<CareerGoalResponse[]>(goals);
  useEffect(() => {
    const prevGoals = prevGoalsForPendingClearRef.current;
    prevGoalsForPendingClearRef.current = goals;
    const currentById = new Map(goals.map((g) => [g.id, g]));
    for (const g of goals) {
      if (!isEditableGoalStatus(g.status)) {
        clearPendingGoalTargetLevel(g.id, userId);
        clearPendingGoalRole(g.id, userId);
      }
    }
    if (nextCursor === null && normalizedGoalsError === null) {
      for (const prevGoal of prevGoals) {
        if (!currentById.has(prevGoal.id)) {
          clearPendingGoalTargetLevel(prevGoal.id, userId);
          clearPendingGoalRole(prevGoal.id, userId);
        }
      }
    }
  }, [goals, nextCursor, normalizedGoalsError, userId]);
  const [isEditingSkills, setIsEditingSkills] = useState(false);
  const [isEditingPreferences, setIsEditingPreferences] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorSource, setErrorSource] = useState<ApiErrorSource | null>(null);
  const error = resolveApiError(errorSource, { locale, messages });
  const activeRecoveryAlert =
    workspace.kind === 'recovery_error'
      ? {
          goalId: workspace.goalId,
          errorSource: workspace.errorSource,
          attemptSeq: workspace.attemptSeq,
          retrying: false,
        }
      : workspace.kind === 'loading' &&
          workspace.source === 'retry' &&
          workspace.previousFailure
        ? {
            goalId: workspace.goalId,
            errorSource: workspace.previousFailure.errorSource,
            attemptSeq: workspace.previousFailure.attemptSeq,
            retrying: true,
          }
        : null;
  const recoveryError = resolveApiError(activeRecoveryAlert?.errorSource, {
    locale,
    messages,
  });
  const activePanel = workspace.kind === 'panel' ? workspace : null;
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);

  function dismissRecoveryFailure(targetGoalId: string) {
    const canonicalTargetId = normalizeGoalId(targetGoalId);
    const current = workspaceRef.current;
    const ownsTarget =
      (current.kind === 'recovery_error' ||
        (current.kind === 'loading' && current.source === 'retry')) &&
      goalIdsMatch(current.goalId, canonicalTargetId);
    if (!ownsTarget || !goalIdsMatch(readCurrentUrlGoalId(), canonicalTargetId)) {
      return;
    }
    transitionWorkspace(
      { kind: 'idle' },
      {
        advanceRequestSeq: true,
        markClientNavigated: true,
        clearPendingUrlCleanup: true,
      },
    );
    clearCareerProfileGoalIdIfMatches(canonicalTargetId);
  }

  async function retryRecoverGoal(targetGoalId: string) {
    const canonicalTargetId = normalizeGoalId(targetGoalId);
    const current = workspaceRef.current;
    if (
      current.kind !== 'recovery_error' ||
      !goalIdsMatch(current.goalId, canonicalTargetId) ||
      !goalIdsMatch(readCurrentUrlGoalId(), canonicalTargetId)
    ) {
      return;
    }
    workspaceRequestSeqRef.current += 1;
    const reqSeq = workspaceRequestSeqRef.current;
    const capturedServerRev = serverWorkspaceRevRef.current;
    transitionWorkspace(
      {
        kind: 'loading',
        goalId: canonicalTargetId,
        source: 'retry',
        requestId: reqSeq,
        previousFailure: {
          errorSource: current.errorSource,
          attemptSeq: current.attemptSeq,
        },
      },
      { markClientNavigated: true, clearPendingUrlCleanup: true },
    );

    await runWorkspaceGoalLookup(
      canonicalTargetId,
      reqSeq,
      capturedServerRev,
      'retry',
      () => true,
    );
  }

  function showSuccessToast(message: string) {
    setToast((prev) => ({ id: (prev?.id ?? 0) + 1, message }));
  }

  function closeAddGoalModal() {
    activeAddSessionIdRef.current = null;
    setInlineAddSessionId(null);
  }

  function mergeLearningSettingsProfile(
    updatedProfile: ProfileResponse,
    sessionId?: number | null,
  ) {
    if (
      sessionId !== null &&
      sessionId !== undefined &&
      sessionId < learningSettingsAppliedSessionRef.current
    ) {
      return;
    }
    if (sessionId !== null && sessionId !== undefined) {
      learningSettingsAppliedSessionRef.current = sessionId;
    }
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            preferred_daily_hours: updatedProfile.preferred_daily_hours,
            timezone: updatedProfile.timezone,
            timezone_detected: updatedProfile.timezone_detected,
            updated_at: updatedProfile.updated_at,
          }
        : updatedProfile,
    );
  }

  function mergeSkillsProfile(updatedProfile: ProfileResponse) {
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            existing_skills: updatedProfile.existing_skills,
            existing_skills_none: updatedProfile.existing_skills_none,
            unresolved_skills: updatedProfile.unresolved_skills,
            progress_initialization: updatedProfile.progress_initialization,
            profile_complete: updatedProfile.profile_complete,
            missing_fields: updatedProfile.missing_fields,
            updated_at: updatedProfile.updated_at,
          }
        : updatedProfile,
    );
  }

  function getGoalRevision(goalId: string): number {
    const canonicalId = normalizeGoalId(goalId);
    return (
      (localGoalRevisionsRef.current[canonicalId] ?? 0) +
      (rscGoalRevisionsRef.current[canonicalId] ?? 0)
    );
  }

  function bumpGoalRevision(goalId: string): number {
    const canonicalId = normalizeGoalId(goalId);
    const nextLocal = (localGoalRevisionsRef.current[canonicalId] ?? 0) + 1;
    const nextMap = {
      ...localGoalRevisionsRef.current,
      [canonicalId]: nextLocal,
    };
    localGoalRevisionsRef.current = nextMap;
    setLocalGoalRevisions(nextMap);
    return nextLocal + (rscGoalRevisionsRef.current[canonicalId] ?? 0);
  }

  function openClarifyingGoal(
    goal: CareerGoalResponse,
    targetLevel: CareerLevel | null,
    hasExplicitTargetLevel: boolean,
    urlSync: 'push' | 'replace' | 'none' = 'push',
  ) {
    activeAddSessionIdRef.current = null;
    clarifyingInstanceRef.current += 1;
    transitionWorkspace(
      {
        kind: 'panel',
        instanceId: clarifyingInstanceRef.current,
        resetSeq: 0,
        goalRevision: getGoalRevision(goal.id),
        goal,
        targetLevel,
        hasExplicitTargetLevel,
      },
      {
        advanceRequestSeq: true,
        markClientNavigated: true,
        clearPendingUrlCleanup: true,
      },
    );
    if (urlSync !== 'none') {
      syncCareerProfileGoalIdUrl(goal.id, urlSync);
    }
  }

  function handleClarifyGoalUpdated(
    capturedGoalRevision: number,
    updatedGoal: CareerGoalResponse,
  ) {
    if (getGoalRevision(updatedGoal.id) !== capturedGoalRevision) {
      return;
    }
    const nextRevision = bumpGoalRevision(updatedGoal.id);
    commitGoals((prev) =>
      prev.map((g) => (g.id === updatedGoal.id ? updatedGoal : g)),
    );
    const current = workspaceRef.current;
    if (
      current.kind === 'panel' &&
      current.goal.id === updatedGoal.id &&
      current.goalRevision === capturedGoalRevision
    ) {
      transitionWorkspace({
        ...current,
        goal: updatedGoal,
        goalRevision: nextRevision,
        targetLevel: current.hasExplicitTargetLevel
          ? current.targetLevel
          : (updatedGoal.target_level ?? null),
      });
    }
  }

  function handleClarifyGoalConfirmed(
    capturedGoalRevision: number,
    confirmedGoal: CareerGoalResponse,
  ) {
    if (getGoalRevision(confirmedGoal.id) !== capturedGoalRevision) {
      return;
    }
    bumpGoalRevision(confirmedGoal.id);
    clearPendingGoalTargetLevel(confirmedGoal.id, userId);
    clearPendingGoalRole(confirmedGoal.id, userId);
    commitGoals((prev) =>
      prev.map((g) => (g.id === confirmedGoal.id ? confirmedGoal : g)),
    );
    setEditingId((prev) => (prev === confirmedGoal.id ? null : prev));
    setSelectedTargetLevels((prev) => {
      if (!(confirmedGoal.id in prev)) return prev;
      const next = { ...prev };
      delete next[confirmedGoal.id];
      return next;
    });
    // Scope workspace teardown & URL cleanup strictly to confirmedGoal so newer
    // navigation to another goal is never cancelled or stripped.
    if (getWorkspaceGoalId(workspaceRef.current) === confirmedGoal.id) {
      transitionWorkspace(
        { kind: 'idle' },
        { advanceRequestSeq: true, clearPendingUrlCleanup: true },
      );
    }
    clearCareerProfileGoalIdIfMatches(confirmedGoal.id);
    showSuccessToast(t('careerGoals.toasts.goalConfirmed'));
  }

  const activeCount = goals.filter((g) => g.status !== 'discontinued').length;
  const canAddGoal = activeCount < MAX_ACTIVE_GOALS;
  const editError = validateBoundedText(
    editText,
    GOAL_TEXT_MIN,
    GOAL_TEXT_MAX,
    'Goal',
    locale,
  );

  function startEdit(goal: CareerGoalResponse) {
    if (!isEditableGoalStatus(goal.status)) return;
    setEditingId(goal.id);
    setEditText(goal.goal_text);
    setEditTouched(false);
    setErrorSource(null);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>, goal: CareerGoalResponse) {
    event.preventDefault();
    setEditTouched(true);
    if (!isEditableGoalStatus(goal.status) || editError !== null || pending) return;
    const capturedRevision = getGoalRevision(goal.id);
    setPending(true);
    setErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'updateCareerGoal'>>>;
    try {
      result = await invoke('updateCareerGoal', {
        id: goal.id,
        body: { goal_text: editText.trim() },
      });
    } catch (err) {
      setPending(false);
      if (getGoalRevision(goal.id) !== capturedRevision) {
        return;
      }
      setErrorSource(rawApiError(err));
      return;
    }
    setPending(false);
    if (getGoalRevision(goal.id) !== capturedRevision) {
      return;
    }
    if (!result.ok) {
      setErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    bumpGoalRevision(goal.id);
    clearPendingGoalRole(goal.id, userId);
    // Keep saved edit teardown strictly scoped to the edited goal: never invalidate
    // navigation or clear a URL that now belongs to a different goal (Finding 4).
    if (getWorkspaceGoalId(workspaceRef.current) === goal.id) {
      transitionWorkspace(
        { kind: 'idle' },
        { advanceRequestSeq: true, clearPendingUrlCleanup: true },
      );
    }
    clearCareerProfileGoalIdIfMatches(goal.id);
    commitGoals((prev) => prev.map((g) => (g.id === goal.id ? result.data : g)));
    setEditingId(null);
    showSuccessToast(t('careerGoals.toasts.goalUpdated'));
  }

  async function confirmDiscontinue() {
    const target = discontinueTarget;
    if (!target || pending) return;
    const capturedTargetRevision = getGoalRevision(target.id);
    setPending(true);
    setErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'deleteCareerGoal'>>>;
    try {
      result = await invoke('deleteCareerGoal', { id: target.id });
    } catch (err) {
      setPending(false);
      setDiscontinueTarget(null);
      if (getGoalRevision(target.id) !== capturedTargetRevision) {
        return;
      }
      setErrorSource(rawApiError(err));
      return;
    }
    if (!result.ok) {
      setPending(false);
      setDiscontinueTarget(null);
      if (getGoalRevision(target.id) !== capturedTargetRevision) {
        return;
      }
      setErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    bumpGoalRevision(target.id);
    clearPendingGoalTargetLevel(target.id, userId);
    clearPendingGoalRole(target.id, userId);
    // Group E: immediately mark a deleted editable goal non-editable in local state & goalsRef
    // before listCareerGoals so browser Back during refresh rejects it immediately (Finding 2),
    // while preserving the existing confirmed-goal refresh transition semantics.
    if (isEditableGoalStatus(target.status)) {
      commitGoals((prev) =>
        prev.map((g) => (g.id === target.id ? { ...g, status: 'discontinued' } : g)),
      );
      setEditingId((prev) => (prev === target.id ? null : prev));
      setSelectedTargetLevels((prev) => {
        if (!(target.id in prev)) return prev;
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
    // Close the deleted goal's panel/recovery immediately at delete success (before list refresh)
    // and strictly scoped to target.id so newer navigation to another goal is preserved (Finding 5).
    if (getWorkspaceGoalId(workspaceRef.current) === target.id) {
      transitionWorkspace(
        { kind: 'idle' },
        { advanceRequestSeq: true, clearPendingUrlCleanup: true },
      );
    }
    clearCareerProfileGoalIdIfMatches(target.id);
    const snapshotLocalRevisions = { ...localGoalRevisionsRef.current };
    const snapshotRscRevisions = { ...rscGoalRevisionsRef.current };
    let refreshed: Awaited<ReturnType<typeof invoke<'listCareerGoals'>>> | null = null;
    try {
      refreshed = await invoke('listCareerGoals', { limit: 100 });
    } catch {
      refreshed = null;
    }
    setPending(false);
    setDiscontinueTarget(null);
    // Pre-compute every goal whose local or RSC revision advanced while refresh was in flight
    // BEFORE applying any refresh-driven revision bumps, and reuse this single snapshot everywhere.
    const advancedGoalIds = new Set<string>();
    for (const [goalId, rev] of Object.entries(localGoalRevisionsRef.current)) {
      if (rev > (snapshotLocalRevisions[goalId] ?? 0)) {
        advancedGoalIds.add(goalId);
      }
    }
    for (const [goalId, rev] of Object.entries(rscGoalRevisionsRef.current)) {
      if (rev > (snapshotRscRevisions[goalId] ?? 0)) {
        advancedGoalIds.add(goalId);
      }
    }
    const hasAdvanced = (goalId: string) =>
      advancedGoalIds.has(normalizeGoalId(goalId));

    if (refreshed?.ok) {
      const refreshedItems = refreshed.data.items;
      const isCompleteRefreshedList = refreshed.data.meta.next_cursor === null;

      // R4-2: Advance per-goal revisions synchronously before publishing changed/added rows
      // accepted by the refresh, skipping unchanged rows and rows protected by `hasAdvanced`.
      const prevGoalsById = new Map(
        goalsRef.current.map((g) => [normalizeGoalId(g.id), g]),
      );
      const bumpedByRefreshIds = new Set<string>();
      for (const item of refreshedItems) {
        if (hasAdvanced(item.id)) continue;
        const canonicalId = normalizeGoalId(item.id);
        const prevItem = prevGoalsById.get(canonicalId);
        if (!prevItem || hasGoalSnapshotChanged(prevItem, item)) {
          bumpGoalRevision(item.id);
          bumpedByRefreshIds.add(canonicalId);
        }
      }

      commitGoals((prev) => {
        const prevById = new Map(prev.map((g) => [g.id, g]));
        const refreshedById = new Map(refreshedItems.map((g) => [g.id, g]));
        const reconciled: CareerGoalResponse[] = [];
        for (const item of refreshedItems) {
          if (hasAdvanced(item.id)) {
            const currentItem = prevById.get(item.id);
            if (currentItem) {
              reconciled.push(currentItem);
            }
          } else {
            reconciled.push(item);
          }
        }
        const preservedLocal = prev.filter(
          (localGoal) =>
            !refreshedById.has(localGoal.id) && hasAdvanced(localGoal.id),
        );
        return preservedLocal.length > 0
          ? [...preservedLocal, ...reconciled]
          : reconciled;
      });
      setNextCursor(refreshed.data.meta.next_cursor);
      if (editingId && !hasAdvanced(editingId)) {
        const stillEditable = refreshedItems.some(
          (g) => g.id === editingId && isEditableGoalStatus(g.status),
        );
        if (!stillEditable) setEditingId(null);
      }
      // During post-delete list reconciliation, only reconcile an open panel; never
      // cancel an in-flight history lookup (`loading`), remove another goal's URL,
      // or close a recovered page-2+ panel omitted from a partial first page.
      const currentWorkspace = workspaceRef.current;
      if (
        currentWorkspace.kind === 'panel' &&
        !hasAdvanced(currentWorkspace.goal.id)
      ) {
        const panelCanonicalId = normalizeGoalId(currentWorkspace.goal.id);
        const refreshedMatch = refreshedItems.find(
          (g) => g.id === currentWorkspace.goal.id,
        );
        if (shouldClosePanelFromList(refreshedMatch, isCompleteRefreshedList)) {
          if (!bumpedByRefreshIds.has(panelCanonicalId)) {
            bumpGoalRevision(currentWorkspace.goal.id);
          }
          transitionWorkspace({ kind: 'idle' }, { advanceRequestSeq: true });
          clearCareerProfileGoalIdIfMatches(currentWorkspace.goal.id);
        } else if (
          refreshedMatch &&
          hasGoalSnapshotChanged(currentWorkspace.goal, refreshedMatch)
        ) {
          const nextRevision = bumpedByRefreshIds.has(panelCanonicalId)
            ? getGoalRevision(refreshedMatch.id)
            : bumpGoalRevision(refreshedMatch.id);
          clarifyingInstanceRef.current += 1;
          transitionWorkspace({
            ...currentWorkspace,
            instanceId: clarifyingInstanceRef.current,
            goalRevision: nextRevision,
            goal: refreshedMatch,
            targetLevel: currentWorkspace.hasExplicitTargetLevel
              ? currentWorkspace.targetLevel
              : (refreshedMatch.target_level ?? null),
          });
        } else if (
          refreshedMatch &&
          bumpedByRefreshIds.has(panelCanonicalId)
        ) {
          transitionWorkspace({
            ...currentWorkspace,
            goalRevision: getGoalRevision(refreshedMatch.id),
          });
        }
      }
      // Clear non-editable persisted target levels & roles outside the React state updater.
      for (const item of refreshedItems) {
        if (!hasAdvanced(item.id) && !isEditableGoalStatus(item.status)) {
          clearPendingGoalTargetLevel(item.id, userId);
          clearPendingGoalRole(item.id, userId);
        }
      }
      const preservedPanelId =
        workspaceRef.current.kind === 'panel'
          ? workspaceRef.current.goal.id
          : null;
      setSelectedTargetLevels((prev) => {
        const next: Record<string, CareerLevel> = {};
        for (const [id, level] of Object.entries(prev)) {
          if (
            hasAdvanced(id) ||
            (!isCompleteRefreshedList &&
              preservedPanelId !== null &&
              id === preservedPanelId)
          ) {
            next[id] = level;
          }
        }
        for (const item of refreshedItems) {
          if (!hasAdvanced(item.id) && isEditableGoalStatus(item.status) && prev[item.id]) {
            next[item.id] = prev[item.id];
          }
        }
        return next;
      });
    } else {
      if (!hasAdvanced(target.id)) {
        commitGoals((prev) =>
          prev.map((g) => (g.id === target.id ? { ...g, status: 'discontinued' } : g)),
        );
        if (editingId === target.id) setEditingId(null);
        setSelectedTargetLevels((prev) => {
          if (!(target.id in prev)) return prev;
          const next = { ...prev };
          delete next[target.id];
          return next;
        });
      }
    }
    showSuccessToast(
      result.data.archived_roadmap_id
        ? t('careerGoals.toasts.goalDiscontinuedWithRoadmap')
        : t('careerGoals.toasts.goalDiscontinued'),
    );
  }

  async function loadMore() {
    if (!nextCursor || pending) return;
    const capturedGeneration = snapshotGenerationRef.current;
    setPending(true);
    setErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'listCareerGoals'>>>;
    try {
      result = await invoke('listCareerGoals', { limit: 100, cursor: nextCursor });
    } catch (err) {
      setPending(false);
      if (snapshotGenerationRef.current !== capturedGeneration) {
        return;
      }
      setErrorSource(rawApiError(err));
      return;
    }
    setPending(false);
    if (snapshotGenerationRef.current !== capturedGeneration) {
      return;
    }
    if (!result.ok) {
      setErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    commitGoals((prev) => [...prev, ...result.data.items]);
    setNextCursor(result.data.meta.next_cursor);
  }

  function toClientError(mapped: {
    status: number | null;
    message: string;
    messageSource?: 'catalog' | 'backend';
    catalogKey?: string;
    code?: string;
    requestId?: string;
    retryable: boolean;
    retryAfterSeconds: number | null;
  }): Error {
    if (mapped.status === null && mapped.catalogKey === 'errors.network') {
      return new NetworkError();
    }
    return new ApiError(
      mapped.status ?? 500,
      mapped.messageSource === 'catalog' ? '' : mapped.message,
      mapped.code,
      mapped.requestId,
      [],
      mapped.retryable,
      mapped.retryAfterSeconds,
    );
  }

  async function invokeGenerateRoadmap(
    body: GenerateRoadmapRequestDTO,
    idempotencyKey: string,
  ): Promise<JobAcceptedDTO> {
    const res = await invoke('generateRoadmap', { body, idempotencyKey });
    if (!res.ok) {
      throw toClientError(res.error);
    }
    return res.data;
  }

  async function invokePollJobStatus(jobId: string): Promise<JobStatusDTO> {
    const res = await invoke('getJobStatus', { jobId });
    if (!res.ok) {
      throw toClientError(res.error);
    }
    return res.data;
  }

  const grouped = STATUS_ORDER.map((status) => ({
    status,
    items: goals.filter((g) => g.status === status),
  })).filter((group) => group.items.length > 0);

  const activeCountFormatted = formatNumber(activeCount, locale);
  const maxActiveFormatted = formatNumber(MAX_ACTIVE_GOALS, locale);

  return (
    <div className="flex flex-col gap-8 sm:gap-10">
      {/* Page Header Band */}
      <header className="flex flex-col justify-between gap-4 border-b border-border-default pb-6 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.025em] text-text-primary sm:text-[30px]">
            {t('careerGoals.heading')}
          </h1>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-text-secondary">
            {t('careerGoals.description')}
          </p>
        </div>

        <div className="shrink-0">
          {canAddGoal ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                clearGoalDraft(userId, 'inline');
                const previousGoalId = getWorkspaceGoalId(workspaceRef.current);
                transitionWorkspace(
                  { kind: 'idle' },
                  {
                    advanceRequestSeq: true,
                    markClientNavigated: true,
                    clearPendingUrlCleanup: true,
                  },
                );
                if (previousGoalId) {
                  clearCareerProfileGoalIdIfMatches(previousGoalId);
                }
                if (isAddingGoal) {
                  closeAddGoalModal();
                } else {
                  inlineAddSessionRef.current += 1;
                  const nextSession = inlineAddSessionRef.current;
                  activeAddSessionIdRef.current = nextSession;
                  setInlineAddSessionId(nextSession);
                }
              }}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-action-primary-background px-4 text-[14px] leading-none font-semibold text-action-primary-foreground shadow-xs transition-all duration-150 hover:bg-action-primary-background-hover active:bg-action-primary-background-active disabled:cursor-not-allowed disabled:bg-action-primary-background-disabled disabled:text-action-primary-foreground-disabled sm:w-auto"
            >
              <PlusIcon className="h-4 w-4" />
              <span>{t('careerGoals.addGoalButton')}</span>
            </button>
          ) : (
            <div className="group relative inline-flex w-full sm:w-auto">
              <button
                type="button"
                aria-disabled="true"
                aria-describedby="goal-limit-tooltip"
                onClick={(event) => {
                  event.preventDefault();
                }}
                className="inline-flex h-10 w-full cursor-not-allowed select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200/90 bg-slate-100 px-4 text-[14px] leading-none font-semibold text-slate-400 shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:w-auto dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-500"
              >
                <InfoIcon className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                <span>{t('careerGoals.addGoalButton')}</span>
              </button>
              <div
                id="goal-limit-tooltip"
                role="tooltip"
                className="pointer-events-none invisible absolute top-full right-0 z-30 mt-2 w-64 rounded-lg border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-left text-caption leading-snug font-normal text-white opacity-0 shadow-lg transition-all duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 dark:border-slate-700 dark:bg-slate-800"
              >
                {t('careerGoals.goalLimitTooltip', {
                  active: activeCountFormatted,
                  max: maxActiveFormatted,
                })}
              </div>
            </div>
          )}
        </div>
      </header>

      {toast && (
        <Toast
          key={toast.id}
          variant="success"
          position="top-center"
          role="status"
          ariaLive="polite"
          autoDismissMs={4000}
          onDismiss={() => setToast(null)}
        >
          {toast.message}
        </Toast>
      )}
      {error && (
        <Alert variant={toneToAlertVariant(error.tone)} role="alert">
          {error.message}
        </Alert>
      )}

      {/* Asymmetric 2-Column Layout: Left Primary Career Goals, Right Sticky Skills + Learning Preferences */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]">
        {/* Left Column: Primary Focus — Career Goals */}
        <section
          aria-labelledby="goals-heading"
          aria-busy={pending || activeRecoveryAlert?.retrying ? 'true' : undefined}
          className="flex min-w-0 flex-col gap-5"
        >
          <div className="flex min-h-[32px] flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="goals-heading"
                ref={goalsHeadingRef}
                tabIndex={-1}
                className="text-[17px] font-semibold tracking-[-0.015em] text-text-primary focus:outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                {t('careerGoals.goalsHeading')}
              </h2>
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[12px] leading-none font-semibold tabular-nums text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {t('careerGoals.activeCountBadge', {
                  active: activeCountFormatted,
                  max: maxActiveFormatted,
                })}
              </span>
            </div>
          </div>

          {/* Inline 2-Step Add Career Goal Flow (Step 1: Career Goal -> Step 2: Confirm Role) */}
          {isAddingGoal && (
            <section
              aria-label={t('careerGoals.addGoalRegionAria')}
              className="rounded-xl border border-border-default bg-surface-default p-6 shadow-xs"
            >
              <InlineGoalStepHeader currentStep={1} />
              <GoalSetupForm
                embedded
                draftScope="inline"
                invoke={invoke}
                userId={userId}
                initialDailyHours={profile?.preferred_daily_hours ?? null}
                backLabel={t('careerGoals.cancel')}
                onBack={closeAddGoalModal}
                shouldPersistDraft={() =>
                  inlineAddSessionId !== null &&
                  activeAddSessionIdRef.current === inlineAddSessionId
                }
                onLearningSettingsSaved={(updatedProfile) =>
                  mergeLearningSettingsProfile(updatedProfile, inlineAddSessionId)
                }
                onSuccess={({ goal: createdGoal, targetLevel, targetLevelExplicit }) => {
                  const stillOwnsInteraction =
                    inlineAddSessionId !== null &&
                    activeAddSessionIdRef.current === inlineAddSessionId;
                  bumpGoalRevision(createdGoal.id);
                  if (targetLevelExplicit) {
                    writePendingGoalTargetLevel(createdGoal.id, targetLevel, userId);
                  }
                  commitGoals((prev) => [
                    createdGoal,
                    ...prev.filter((g) => g.id !== createdGoal.id),
                  ]);
                  if (targetLevelExplicit) {
                    setSelectedTargetLevels((prev) => ({
                      ...prev,
                      [createdGoal.id]: targetLevel,
                    }));
                  }
                  if (stillOwnsInteraction) {
                    closeAddGoalModal();
                    openClarifyingGoal(
                      createdGoal,
                      targetLevelExplicit
                        ? targetLevel
                        : (createdGoal.target_level ?? null),
                      targetLevelExplicit,
                    );
                  }
                }}
              />
            </section>
          )}

          {activeRecoveryAlert && recoveryError && (
            <Alert
              variant={toneToAlertVariant(recoveryError.tone)}
              role="alert"
              retryAfterSeconds={recoveryError.retryAfterSeconds}
              resetKey={activeRecoveryAlert.attemptSeq}
              onRetry={() => {
                void retryRecoverGoal(activeRecoveryAlert.goalId);
              }}
              action={{
                label: t('careerGoals.cancel'),
                onClick: () => dismissRecoveryFailure(activeRecoveryAlert.goalId),
              }}
            >
              {recoveryError.message}
            </Alert>
          )}

          {activePanel && (
            <section
              aria-label={t('careerGoals.reviewConfirmRegionAria')}
              className="rounded-xl border border-border-default bg-surface-default p-6 shadow-xs"
            >
              <InlineGoalStepHeader currentStep={2} />
              <GoalClarifyForm
                key={`${activePanel.goal.id}:${activePanel.instanceId}:${activePanel.resetSeq}`}
                embedded
                draftScope="inline"
                goal={activePanel.goal}
                initialTargetLevel={
                  activePanel.hasExplicitTargetLevel
                    ? activePanel.targetLevel
                    : null
                }
                initialTargetLevelExplicit={activePanel.hasExplicitTargetLevel}
                userId={userId}
                invoke={invoke}
                onBack={() => {
                  const closingGoalId = activePanel.goal.id;
                  transitionWorkspace(
                    { kind: 'idle' },
                    {
                      advanceRequestSeq: true,
                      markClientNavigated: true,
                      clearPendingUrlCleanup: true,
                    },
                  );
                  clearCareerProfileGoalIdIfMatches(closingGoalId);
                }}
                onTargetLevelChange={(nextLevel) => {
                  const targetGoalId = activePanel.goal.id;
                  setSelectedTargetLevels((prev) => ({
                    ...prev,
                    [targetGoalId]: nextLevel,
                  }));
                  const current = workspaceRef.current;
                  if (
                    current.kind === 'panel' &&
                    current.goal.id === targetGoalId
                  ) {
                    transitionWorkspace({
                      ...current,
                      targetLevel: nextLevel,
                      hasExplicitTargetLevel: true,
                    });
                  }
                }}
                onGoalUpdated={(updatedGoal) =>
                  handleClarifyGoalUpdated(
                    activePanel.goalRevision,
                    updatedGoal,
                  )
                }
                onSuccess={(confirmedGoal) =>
                  handleClarifyGoalConfirmed(
                    activePanel.goalRevision,
                    confirmedGoal,
                  )
                }
              />
            </section>
          )}

          {goalsError && (
            <Alert variant="warning" role="alert">
              {goalsError}
            </Alert>
          )}

          {!goalsError && goals.length === 0 && (
            <div className="rounded-xl border border-border-default bg-surface-default px-6 py-10 text-center shadow-xs">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-primary-100 bg-primary-50 text-primary-600">
                <CompassIcon className="h-5 w-5" />
              </div>
              <p className="mt-3.5 text-[16px] font-semibold text-text-primary">
                {t('careerGoals.emptyTitle')}
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-text-secondary">
                {t('careerGoals.emptyDescription')}
              </p>
            </div>
          )}

          {grouped.map((group) => {
            const isDiscontinuedGroup = group.status === 'discontinued';
            const isActionGroup =
              group.status === 'awaiting_confirmation' ||
              group.status === 'clarifying';
            const groupHeading = t(
              `careerGoals.statusHeadings.${group.status}`,
            );
            const groupCount = formatNumber(group.items.length, locale);

            if (isDiscontinuedGroup) {
              return (
                <div
                  key={group.status}
                  className="mt-2 flex flex-col gap-3 border-t border-border-subtle pt-5"
                >
                  <h3 className="w-full">
                    <button
                      type="button"
                      aria-expanded={discontinuedExpanded}
                      aria-controls="discontinued-goals-panel"
                      onClick={() => setDiscontinuedExpanded((prev) => !prev)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-left transition-colors hover:border-slate-300/80 hover:bg-slate-100/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring dark:border-slate-800 dark:bg-slate-900/50 dark:hover:bg-slate-900"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ArchiveIcon className="h-4 w-4 text-slate-400" />
                        <span className="text-[13.5px] leading-none font-semibold text-text-secondary">
                          {groupHeading}
                        </span>{' '}
                        <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11.5px] leading-none font-semibold tabular-nums text-text-muted dark:border-slate-700 dark:bg-slate-800">
                          ({groupCount})
                        </span>
                      </span>
                      <ChevronDownIcon
                        className={
                          discontinuedExpanded
                            ? 'h-4 w-4 shrink-0 rotate-180 text-text-muted transition-transform duration-150'
                            : 'h-4 w-4 shrink-0 text-text-muted transition-transform duration-150'
                        }
                      />
                    </button>
                  </h3>
                  {discontinuedExpanded && (
                    <ul
                      id="discontinued-goals-panel"
                      className="flex flex-col gap-2.5"
                    >
                      {group.items.map((goal) => (
                        <CareerGoalItem
                          key={goal.id}
                          goal={goal}
                          editing={false}
                          editable={false}
                          editText=""
                          editTouched={false}
                          editError={null}
                          pending={pending}
                          onEditTextChange={() => {}}
                          onEditBlur={() => {}}
                          onStartEdit={() => {}}
                          onCancelEdit={() => {}}
                          onSaveEdit={(e) => e.preventDefault()}
                          onReviewOrClarify={() => {}}
                          onDiscontinue={() => {}}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              );
            }

            return (
              <div key={group.status} className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={
                      group.status === 'confirmed'
                        ? 'h-2 w-2 rounded-full bg-teal-600'
                        : isActionGroup
                          ? 'h-2 w-2 rounded-full bg-amber-500'
                          : 'h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600'
                    }
                  />
                  <h3 className="text-[13.5px] font-semibold tabular-nums text-text-secondary">
                    {groupHeading} ({groupCount})
                  </h3>
                </div>
                <ul className="flex flex-col gap-3.5">
                  {group.items.map((goal) => {
                    const editing = editingId === goal.id;
                    const editable =
                      goal.status === 'clarifying' ||
                      goal.status === 'awaiting_confirmation';

                    return (
                      <CareerGoalItem
                        key={goal.id}
                        goal={goal}
                        editing={editing}
                        editable={editable}
                        editText={editText}
                        editTouched={editTouched}
                        editError={editError}
                        pending={pending}
                        onEditTextChange={(value) => setEditText(value)}
                        onEditBlur={() => setEditTouched(true)}
                        onStartEdit={() => startEdit(goal)}
                        onCancelEdit={() => setEditingId(null)}
                        onSaveEdit={(e) => saveEdit(e, goal)}
                        onReviewOrClarify={() => {
                          closeAddGoalModal();
                          const explicitLocalLevel =
                            selectedTargetLevels[goal.id] ??
                            readPendingGoalTargetLevels(userId)[goal.id] ??
                            null;
                          openClarifyingGoal(
                            goal,
                            explicitLocalLevel ?? goal.target_level ?? null,
                            explicitLocalLevel !== null,
                          );
                        }}
                        onDiscontinue={() => setDiscontinueTarget(goal)}
                        generateHandoffProps={
                          goal.status === 'confirmed' && !goal.roadmap_id
                            ? {
                                careerGoalId: goal.id,
                                targetLevel:
                                  goal.target_level ??
                                  goal.suggested_level ??
                                  'junior',
                                levelConfirmed: true,
                                onGenerateRoadmap: invokeGenerateRoadmap,
                                pollJobStatus: invokePollJobStatus,
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                </ul>
              </div>
            );
          })}

          {nextCursor && (
            <div>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={loadMore}
              >
                {t('careerGoals.showMoreGoals')}
              </Button>
            </div>
          )}
        </section>

        {/* Right Column: Sticky Context Sidebar (Skills on top + Learning Preferences below) */}
        <aside
          aria-label={t('careerGoals.sidebarAria')}
          className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-6"
        >
          <CareerSkillsSection
            profile={profile}
            profileError={profileError}
            isEditingSkills={isEditingSkills}
            pending={pending}
            invoke={invoke}
            onStartEditSkills={() => setIsEditingSkills(true)}
            onCancelEditSkills={() => setIsEditingSkills(false)}
            onProfileCommitted={mergeSkillsProfile}
            onSkillsSaved={(updatedProfile) => {
              mergeSkillsProfile(updatedProfile);
              setIsEditingSkills(false);
              showSuccessToast(t('careerGoals.toasts.skillsUpdated'));
            }}
          />

          <CareerPreferencesCard
            profile={profile}
            isEditingPreferences={isEditingPreferences}
            pending={pending}
            invoke={invoke}
            onStartEditPreferences={() => setIsEditingPreferences(true)}
            onCancelEditPreferences={() => setIsEditingPreferences(false)}
            onPreferencesSaved={(updatedProfile) => {
              setProfile((prev) =>
                prev
                  ? {
                      ...prev,
                      learning_preference: updatedProfile.learning_preference,
                      profile_complete: updatedProfile.profile_complete,
                      missing_fields: updatedProfile.missing_fields,
                      updated_at:
                        updatedProfile.updated_at > prev.updated_at
                          ? updatedProfile.updated_at
                          : prev.updated_at,
                    }
                  : updatedProfile,
              );
              setIsEditingPreferences(false);
              showSuccessToast(t('careerGoals.toasts.preferencesUpdated'));
            }}
          />
        </aside>
      </div>

      {/* Compound Modal: Discontinue Goal */}
      <Modal
        open={discontinueTarget !== null}
        onClose={() => {
          if (!pending) setDiscontinueTarget(null);
        }}
        disableClose={pending}
        fallbackReturnFocusTo={goalsHeadingRef}
        size="sm"
      >
        <Modal.Header>
          <div className="min-w-0">
            <Modal.Title>{t('careerGoals.discontinueModal.title')}</Modal.Title>
            <Modal.Description>
              {t('careerGoals.discontinueModal.description')}
              {discontinueTarget?.roadmap_id
                ? ` ${t('careerGoals.discontinueModal.descriptionRoadmapHint')}`
                : ''}
            </Modal.Description>
          </div>
          <Modal.Close />
        </Modal.Header>
        {discontinueTarget && (
          <Modal.Body>
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t('careerGoals.discontinueModal.careerGoalLabel')}
                </p>
                <p
                  dir="auto"
                  className="mt-0.5 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100"
                >
                  {discontinueTarget.goal_text}
                </p>
              </div>
              {discontinueTarget.proposed_role && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-teal-200/80 bg-teal-50/70 px-2.5 py-1 text-[12px] leading-none font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200">
                    <CompassIcon
                      className="h-3.5 w-3.5 text-teal-600 dark:text-teal-300"
                      aria-hidden="true"
                    />
                    <span className="font-normal opacity-80">
                      {t('careerGoals.discontinueModal.roadmapLabel')}
                    </span>
                    <span>{discontinueTarget.proposed_role.name}</span>
                  </span>
                </div>
              )}
            </div>
          </Modal.Body>
        )}
        <Modal.Footer>
          <Button
            variant="secondary"
            onClick={() => setDiscontinueTarget(null)}
            disabled={pending}
          >
            {t('careerGoals.discontinueModal.cancel')}
          </Button>
          <Button
            variant="destructive"
            loading={pending}
            onClick={confirmDiscontinue}
          >
            {t('careerGoals.discontinueModal.confirm')}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
