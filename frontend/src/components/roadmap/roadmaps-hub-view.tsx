'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ApiError,
  archiveRoadmap,
  focusRoadmap,
  generateRoadmap,
  listCareerGoals,
  listRoadmaps,
  type ArchiveRoadmapResponseDTO,
  type CareerGoalResponse,
  type CareerLevel,
  type FocusSwitchResponseDTO,
  type GenerateRoadmapRequestDTO,
  type JobAcceptedDTO,
  type JobStatusDTO,
  type RoadmapListResponseDTO,
  type RoadmapStatus,
  type RoadmapSummaryDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { formatNumber, useI18n, type TranslateFn } from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CareerCard, CareerCardGroup } from '@/components/ui/career-card';
import { cn } from '@/components/ui/cn';
import {
  CheckCircleIcon,
  CompassIcon,
  LockIcon,
  WarningIcon,
} from '@/components/ui/icons';
import { Modal } from '@/components/ui/modal';
import { Toast } from '@/components/ui/toast';
import { HoursPromptModal } from '@/components/learning/hours-prompt-modal';
import {
  RoadmapGenerateHandoff,
  shouldClearPendingIdempotencyKey,
  type PendingIdempotencyKeyEntry,
  type PendingIdempotencyKeyStore,
} from './roadmap-generate-handoff';

function roadmapSortBucket(roadmap: RoadmapSummaryDTO): number {
  if (roadmap.status !== 'archived' && roadmap.is_focus) return 0;
  if (roadmap.status === 'draft') return 1;
  if (roadmap.status === 'locked') return 2;
  return 3;
}

function parseTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? 0 : ms;
}

export function sortRoadmapsForHub(
  roadmaps: readonly RoadmapSummaryDTO[],
): RoadmapSummaryDTO[] {
  return [...roadmaps].sort((a, b) => {
    const bucketDiff = roadmapSortBucket(a) - roadmapSortBucket(b);
    if (bucketDiff !== 0) return bucketDiff;
    const timeA = parseTimestampMs(a.updated_at || a.created_at);
    const timeB = parseTimestampMs(b.updated_at || b.created_at);
    if (timeB !== timeA) return timeB - timeA;
    return a.id.localeCompare(b.id);
  });
}

function SlidersHorizontalIcon({ className }: { className?: string }) {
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
      data-icon="sliders-horizontal"
      className={cn('block shrink-0', className)}
    >
      <line x1="21" x2="14" y1="4" y2="4" />
      <line x1="10" x2="3" y1="4" y2="4" />
      <line x1="21" x2="12" y1="12" y2="12" />
      <line x1="8" x2="3" y1="12" y2="12" />
      <line x1="21" x2="16" y1="20" y2="20" />
      <line x1="12" x2="3" y1="20" y2="20" />
      <line x1="14" x2="14" y1="2" y2="6" />
      <line x1="8" x2="8" y1="10" y2="14" />
      <line x1="16" x2="16" y1="18" y2="22" />
    </svg>
  );
}

function ArchiveIcon({ className }: { className?: string }) {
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
      data-icon="archive"
      className={cn('block shrink-0', className)}
    >
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

function ArrowRightIcon({ className }: { className?: string }) {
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
      data-icon="arrow-right"
      className={cn('block shrink-0', className)}
    >
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

function FileEditIcon({ className }: { className?: string }) {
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
      data-icon="file-edit"
      className={cn('block shrink-0', className)}
    >
      <path d="M12 22h6a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v10" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10.4 12.6a2 2 0 1 1 3 3L8 21l-4 1 1-4Z" />
    </svg>
  );
}

function EyeIcon({ className }: { className?: string }) {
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
      data-icon="eye"
      className={cn('block shrink-0', className)}
    >
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export interface RoadmapsHubViewProps {
  accessToken: string;
  featureEnabled?: boolean;
  preferredDailyHours?: number | null;
  initialPage?: RoadmapListResponseDTO;
}

type HubFilter = 'all' | RoadmapStatus;

type ConfirmedGoalsFetchState =
  | {
      key: string;
      status: 'loaded';
      goals: CareerGoalResponse[];
    }
  | {
      key: string;
      status: 'error';
      error: ApiErrorSource;
    };

type HubFetchState =
  | {
      key: string;
      status: 'loaded';
      items: RoadmapSummaryDTO[];
      nextCursor: string | null;
    }
  | {
      key: string;
      status: 'error';
      error: ApiErrorSource;
    };

type HubFeedback =
  | {
      variant: 'success' | 'info' | 'warning' | 'error_retryable';
      title: string;
      message: string;
      href?: string;
      hrefLabel?: string;
      actionLabel?: string;
      onAction?: () => void;
    }
  | null;

type ArchiveToast = {
  title: string;
  message: string;
} | null;

const LEVEL_LABEL_KEYS: Record<CareerLevel, `roadmap.levels.${CareerLevel}`> = {
  junior: 'roadmap.levels.junior',
  mid: 'roadmap.levels.mid',
  senior: 'roadmap.levels.senior',
};

const STATUS_LABEL_KEYS: Record<
  RoadmapStatus,
  `roadmap.statuses.${RoadmapStatus}`
> = {
  draft: 'roadmap.statuses.draft',
  locked: 'roadmap.statuses.locked',
  archived: 'roadmap.statuses.archived',
};

const STATUS_BADGE_CLASSES: Record<RoadmapStatus, string> = {
  draft:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200',
  locked:
    'border-feedback-success-border bg-feedback-success-background text-feedback-success-text',
  archived:
    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

type FilterCounts = Record<HubFilter, number>;

type SavedCountsState = {
  key: string;
  counts: FilterCounts;
} | null;

const FILTER_TABS: {
  id: HubFilter;
  labelKey:
    | 'roadmap.hub.filterAll'
    | 'roadmap.statuses.locked'
    | 'roadmap.statuses.draft'
    | 'roadmap.statuses.archived';
}[] = [
  { id: 'all', labelKey: 'roadmap.hub.filterAll' },
  { id: 'locked', labelKey: 'roadmap.statuses.locked' },
  { id: 'draft', labelKey: 'roadmap.statuses.draft' },
  { id: 'archived', labelKey: 'roadmap.statuses.archived' },
];

function computeCountsFromAll(items: RoadmapSummaryDTO[]): FilterCounts {
  let locked = 0;
  let draft = 0;
  let archived = 0;
  for (const item of items) {
    if (item.status === 'locked') locked += 1;
    else if (item.status === 'draft') draft += 1;
    else if (item.status === 'archived') archived += 1;
  }
  return {
    all: items.length,
    locked,
    draft,
    archived,
  };
}

const primaryLinkClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-action-primary-background px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active motion-reduce:transition-none';

const secondaryLinkClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-slate-700 shadow-2xs transition-colors duration-(--duration-fast) ease-standard hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 motion-reduce:transition-none';

const archiveLinkClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-slate-700 shadow-2xs transition-colors duration-(--duration-fast) ease-standard hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 motion-reduce:transition-none';

const manageGoalsLinkClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium leading-none whitespace-nowrap text-slate-700 shadow-xs transition-colors duration-(--duration-fast) ease-standard hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 motion-reduce:transition-none';

function formatFocusFeedback(
  res: FocusSwitchResponseDTO,
  onOpenHoursModal: () => void,
  t: TranslateFn,
): NonNullable<HubFeedback> {
  if (
    res.daily_plan.state === 'missing' &&
    res.daily_plan.requires_learning_hours
  ) {
    return {
      variant: 'warning',
      title: t('roadmap.hub.focusHoursNeededTitle'),
      message: t('roadmap.hub.focusHoursNeededMessage'),
      actionLabel: t('roadmap.common.createDailyPlan'),
      onAction: onOpenHoursModal,
    };
  }
  if (res.daily_plan.state === 'missing') {
    return {
      variant: 'info',
      title: t('roadmap.common.focusUpdatedTitle'),
      message: t('roadmap.hub.focusMissingPlanMessage'),
      actionLabel: t('roadmap.common.createDailyPlan'),
      onAction: onOpenHoursModal,
    };
  }
  return {
    variant: 'success',
    title: t('roadmap.common.focusUpdatedTitle'),
    message: t('roadmap.hub.focusExistingPlanMessage'),
    href: '/today',
    hrefLabel: t('roadmap.common.openToday'),
  };
}

function formatArchiveFeedback(
  res: ArchiveRoadmapResponseDTO,
  wasFocused: boolean,
  t: TranslateFn,
): NonNullable<ArchiveToast> {
  if (wasFocused && res.new_focus_roadmap_id) {
    return {
      title: t('roadmap.common.archivedToastTitle'),
      message: t('roadmap.common.archivedToastReassignedMessage'),
    };
  }
  return {
    title: t('roadmap.common.archivedToastTitle'),
    message: t('roadmap.common.archivedToastMessage'),
  };
}

/**
 * Roadmaps Hub (`/roadmaps`): lists owned roadmaps (`EP-R02`), supports status tabs and
 * cursor pagination, highlights focus/stale/open-merge flags, and runs inline Focus Switch
 * (`EP-R14`) and Archive (`EP-R15`) actions.
 */
export function RoadmapsHubView({
  accessToken,
  featureEnabled = true,
  preferredDailyHours = null,
  initialPage,
}: RoadmapsHubViewProps) {
  const { locale, messages, t } = useI18n();
  const router = useRouter();
  const tabsUid = useId();
  const tabRefs = useRef<Record<HubFilter, HTMLButtonElement | null>>({
    all: null,
    locked: null,
    draft: null,
    archived: null,
  });
  const requestGenRef = useRef(0);
  const goalsRequestGenRef = useRef(0);
  const handoffInstanceGenRef = useRef(0);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const hubMountedRef = useRef(true);
  const pendingKeysByGoalRef = useRef<Map<string, PendingIdempotencyKeyEntry>>(
    new Map(),
  );
  const pendingKeyStore = useMemo<PendingIdempotencyKeyStore>(
    () => ({
      get: (goalId) => pendingKeysByGoalRef.current.get(goalId) ?? null,
      set: (goalId, entry) => {
        pendingKeysByGoalRef.current.set(goalId, entry);
      },
      clear: (goalId) => {
        pendingKeysByGoalRef.current.delete(goalId);
      },
    }),
    [],
  );

  useEffect(() => {
    hubMountedRef.current = true;
    return () => {
      hubMountedRef.current = false;
    };
  }, []);

  const [filter, setFilter] = useState<HubFilter>('all');
  const [reloadTick, setReloadTick] = useState(0);
  const [goalsReloadTick, setGoalsReloadTick] = useState(0);
  const [goalsRefreshTick, setGoalsRefreshTick] = useState(0);
  const [fetchState, setFetchState] = useState<HubFetchState | null>(null);
  const [goalsFetchState, setGoalsFetchState] =
    useState<ConfirmedGoalsFetchState | null>(null);
  const [selectedEmptyGoalId, setSelectedEmptyGoalId] = useState<string | null>(
    null,
  );
  const [emptyJobsByGoal, setEmptyJobsByGoal] = useState<
    Record<string, JobAcceptedDTO | JobStatusDTO>
  >({});
  const [inFlightEmptyGoals, setInFlightEmptyGoals] = useState<
    Record<string, boolean>
  >({});
  const [ineligibleEmptyGoals, setIneligibleEmptyGoals] = useState<
    Record<string, boolean>
  >({});
  const [emptyConflictNoticesByGoal, setEmptyConflictNoticesByGoal] = useState<
    Record<string, { error: ApiErrorSource; ownedByHandoff: boolean }>
  >({});
  const [lastConflictGoalId, setLastConflictGoalId] = useState<string | null>(
    null,
  );
  const [prevActiveEmptyGoalId, setPrevActiveEmptyGoalId] = useState<
    string | null
  >(null);
  const [savedCounts, setSavedCounts] = useState<SavedCountsState>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionErrorSource, setActionErrorSource] =
    useState<ApiErrorSource | null>(null);
  const actionError = resolveApiError(actionErrorSource, { locale, messages });
  const [feedback, setFeedback] = useState<HubFeedback>(null);
  const [archiveToast, setArchiveToast] = useState<ArchiveToast>(null);
  const [focusingId, setFocusingId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<RoadmapSummaryDTO | null>(
    null,
  );
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [hoursModalTarget, setHoursModalTarget] = useState<{
    roadmapId: string;
    roadmapTitle?: string;
    initialHours: number | null;
  } | null>(null);

  const requestKey = `${accessToken}:${filter}:${reloadTick}`;
  const countsKey = `${accessToken}:${reloadTick}`;
  const seededInitial =
    initialPage && filter === 'all' && reloadTick === 0 ? initialPage : null;

  useEffect(() => {
    if (seededInitial) {
      return;
    }

    let active = true;
    const requestGen = ++requestGenRef.current;
    const controller = new AbortController();

    listRoadmaps(
      accessToken,
      {
        ...(filter !== 'all' ? { status: filter } : {}),
        limit: 20,
      },
      { signal: controller.signal },
    )
      .then((res) => {
        if (
          !active ||
          controller.signal.aborted ||
          requestGen !== requestGenRef.current
        ) {
          return;
        }
        setFetchState({
          key: requestKey,
          status: 'loaded',
          items: res.items,
          nextCursor: res.meta.next_cursor,
        });
        if (filter === 'all') {
          const computed = computeCountsFromAll(res.items);
          setSavedCounts((prev) => {
            if (res.meta.next_cursor && prev && prev.key === countsKey) {
              const mergedCounts: FilterCounts = {
                all: Math.max(prev.counts.all, computed.all),
                locked: Math.max(prev.counts.locked, computed.locked),
                draft: Math.max(prev.counts.draft, computed.draft),
                archived: Math.max(prev.counts.archived, computed.archived),
              };
              mergedCounts.all = Math.max(
                mergedCounts.all,
                mergedCounts.locked + mergedCounts.draft + mergedCounts.archived,
              );
              return { key: countsKey, counts: mergedCounts };
            }
            return { key: countsKey, counts: computed };
          });
        } else {
          setSavedCounts((prev) => {
            const base: FilterCounts =
              prev && prev.key === countsKey
                ? prev.counts
                : initialPage && reloadTick === 0
                  ? computeCountsFromAll(initialPage.items)
                  : { all: 0, locked: 0, draft: 0, archived: 0 };
            const nextFilterCount = res.meta.next_cursor
              ? Math.max(base[filter], res.items.length)
              : res.items.length;
            const updated: FilterCounts = {
              ...base,
              [filter]: nextFilterCount,
            };
            updated.all = Math.max(
              base.all,
              updated.locked + updated.draft + updated.archived,
            );
            return { key: countsKey, counts: updated };
          });
        }
      })
      .catch((err) => {
        if (
          !active ||
          controller.signal.aborted ||
          requestGen !== requestGenRef.current
        ) {
          return;
        }
        setFetchState({
          key: requestKey,
          status: 'error',
          error: rawApiError(err),
        });
      });

    return () => {
      active = false;
      requestGenRef.current += 1;
      controller.abort();
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
    };
  }, [
    accessToken,
    countsKey,
    filter,
    initialPage,
    reloadTick,
    requestKey,
    seededInitial,
  ]);

  const tabCounts: FilterCounts | null =
    savedCounts && savedCounts.key === countsKey
      ? savedCounts.counts
      : initialPage && reloadTick === 0
        ? computeCountsFromAll(initialPage.items)
        : null;

  const selectFilter = (nextId: HubFilter) => {
    if (nextId === filter) {
      return;
    }
    requestGenRef.current += 1;
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    if (nextId === 'all' || filter === 'all') {
      goalsRequestGenRef.current += 1;
      handoffInstanceGenRef.current += 1;
      setGoalsFetchState(null);
      if (filter === 'all') {
        setEmptyConflictNoticesByGoal({});
        setLastConflictGoalId(null);
        setIneligibleEmptyGoals({});
      }
      if (nextId === 'all') {
        setGoalsReloadTick((prev) => prev + 1);
      }
    }
    setFilter(nextId);
    setLoadingMore(false);
    setActionErrorSource(null);
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = FILTER_TABS.findIndex((t) => t.id === filter);
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % FILTER_TABS.length;
    else if (e.key === 'ArrowLeft')
      next = (idx - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = FILTER_TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const nextId = FILTER_TABS[next].id;
    selectFilter(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const activeState =
    fetchState && fetchState.key === requestKey
      ? fetchState
      : seededInitial
        ? {
            key: requestKey,
            status: 'loaded' as const,
            items: seededInitial.items,
            nextCursor: seededInitial.meta.next_cursor,
          }
        : null;

  const isLoading = activeState === null;
  const items = activeState?.status === 'loaded' ? activeState.items : [];
  const displayedItems = sortRoadmapsForHub(items);
  const nextCursor =
    activeState?.status === 'loaded' ? activeState.nextCursor : null;
  const loadError =
    activeState?.status === 'error'
      ? resolveApiError(activeState.error, { locale, messages })
      : null;

  const shouldLoadConfirmedGoals =
    filter === 'all' && activeState?.status === 'loaded' && items.length === 0;
  const goalsKey = `${accessToken}:${reloadTick}:${goalsReloadTick}`;

  useEffect(() => {
    if (!shouldLoadConfirmedGoals) {
      return;
    }

    let active = true;
    const goalsGen = ++goalsRequestGenRef.current;
    const controller = new AbortController();

    async function loadAllConfirmedGoals() {
      const collected: CareerGoalResponse[] = [];
      let cursor: string | undefined;
      const seenCursors = new Set<string>();
      for (let page = 0; page < 5; page += 1) {
        const res = await listCareerGoals(
          accessToken,
          {
            status: 'confirmed',
            limit: 100,
            ...(cursor ? { cursor } : {}),
          },
          { signal: controller.signal },
        );
        if (
          !active ||
          controller.signal.aborted ||
          goalsGen !== goalsRequestGenRef.current
        ) {
          return;
        }
        collected.push(...res.items);
        const next = res.meta?.next_cursor;
        if (!next || seenCursors.has(next)) {
          break;
        }
        seenCursors.add(next);
        cursor = next;
      }
      if (
        !active ||
        controller.signal.aborted ||
        goalsGen !== goalsRequestGenRef.current
      ) {
        return;
      }
      setGoalsFetchState({
        key: goalsKey,
        status: 'loaded',
        goals: collected,
      });
    }

    void loadAllConfirmedGoals().catch((err) => {
      if (
        !active ||
        controller.signal.aborted ||
        goalsGen !== goalsRequestGenRef.current
      ) {
        return;
      }
      setGoalsFetchState((prev) =>
        prev && prev.key === goalsKey && prev.status === 'loaded'
          ? prev
          : {
              key: goalsKey,
              status: 'error',
              error: rawApiError(err),
            },
      );
    });

    return () => {
      active = false;
      goalsRequestGenRef.current += 1;
      controller.abort();
    };
  }, [accessToken, goalsKey, goalsRefreshTick, shouldLoadConfirmedGoals]);

  const activeGoalsState =
    goalsFetchState && goalsFetchState.key === goalsKey
      ? goalsFetchState
      : null;

  const goalsLoading = shouldLoadConfirmedGoals && activeGoalsState === null;
  const goalsLoadError =
    activeGoalsState?.status === 'error'
      ? resolveApiError(activeGoalsState.error, { locale, messages })
      : null;
  const confirmedGoals =
    activeGoalsState?.status === 'loaded' ? activeGoalsState.goals : [];
  const unlinkedConfirmedGoals = confirmedGoals.filter(
    (goal): goal is CareerGoalResponse & { target_level: CareerLevel } =>
      goal.status === 'confirmed' &&
      goal.roadmap_id === null &&
      goal.target_level !== null,
  );
  const selectedEmptyGoal =
    unlinkedConfirmedGoals.length === 1
      ? unlinkedConfirmedGoals[0]
      : (unlinkedConfirmedGoals.find((g) => g.id === selectedEmptyGoalId) ??
        null);
  const activeEmptyGoalId = selectedEmptyGoal?.id ?? null;
  const isEmptyHandoffMounted =
    !isLoading &&
    !loadError &&
    items.length === 0 &&
    filter === 'all' &&
    !goalsLoading &&
    !goalsLoadError &&
    unlinkedConfirmedGoals.length > 0;
  const activeHandoffMountKey = isEmptyHandoffMounted
    ? (activeEmptyGoalId ?? 'unselected-goal')
    : null;

  const activeFilterRef = useRef<HubFilter>(filter);
  const activeEmptyGoalIdRef = useRef<string | null>(activeEmptyGoalId);
  const unlinkedConfirmedGoalsRef = useRef<
    Array<CareerGoalResponse & { target_level: CareerLevel }>
  >(unlinkedConfirmedGoals);

  useEffect(() => {
    activeFilterRef.current = filter;
    activeEmptyGoalIdRef.current = activeEmptyGoalId;
    unlinkedConfirmedGoalsRef.current = unlinkedConfirmedGoals;
  });

  useEffect(() => {
    handoffInstanceGenRef.current += 1;
    return () => {
      handoffInstanceGenRef.current += 1;
    };
  }, [activeHandoffMountKey]);

  if (prevActiveEmptyGoalId !== activeEmptyGoalId) {
    const leavingGoalId = prevActiveEmptyGoalId;
    setPrevActiveEmptyGoalId(activeEmptyGoalId);
    if (
      leavingGoalId &&
      emptyConflictNoticesByGoal[leavingGoalId]?.ownedByHandoff
    ) {
      setEmptyConflictNoticesByGoal((prev) => {
        const entry = prev[leavingGoalId];
        if (!entry || !entry.ownedByHandoff) {
          return prev;
        }
        return {
          ...prev,
          [leavingGoalId]: { ...entry, ownedByHandoff: false },
        };
      });
    }
  }

  const updateEmptyGoalJob = (
    goalId: string,
    nextJob: JobAcceptedDTO | JobStatusDTO | null,
  ) => {
    if (!hubMountedRef.current || !goalId) {
      return;
    }
    setEmptyJobsByGoal((prev) => {
      if (nextJob === null) {
        if (!(goalId in prev)) {
          return prev;
        }
        const rest = { ...prev };
        delete rest[goalId];
        return rest;
      }
      return {
        ...prev,
        [goalId]: nextJob,
      };
    });
  };

  const handleEmptyGenerateRoadmap = async (
    body: GenerateRoadmapRequestDTO,
    idempotencyKey: string,
  ): Promise<JobAcceptedDTO> => {
    const goalId = body.career_goal_id;
    const originHandoffGen = handoffInstanceGenRef.current;
    setEmptyConflictNoticesByGoal((prev) => {
      if (!(goalId in prev)) {
        return prev;
      }
      const rest = { ...prev };
      delete rest[goalId];
      return rest;
    });
    setLastConflictGoalId((prev) =>
      prev &&
      (prev === goalId ||
        !unlinkedConfirmedGoalsRef.current.some((goal) => goal.id === prev))
        ? null
        : prev,
    );
    setInFlightEmptyGoals((prev) => ({ ...prev, [goalId]: true }));
    try {
      const job = await generateRoadmap(accessToken, body, idempotencyKey);
      pendingKeysByGoalRef.current.delete(goalId);
      updateEmptyGoalJob(goalId, job);
      return job;
    } catch (err) {
      if (shouldClearPendingIdempotencyKey(err)) {
        pendingKeysByGoalRef.current.delete(goalId);
      }
      if (hubMountedRef.current) {
        const errCode = err instanceof ApiError ? err.code : undefined;
        const childStillOwnsGoal =
          handoffInstanceGenRef.current === originHandoffGen &&
          activeFilterRef.current === 'all' &&
          activeEmptyGoalIdRef.current === goalId;

        if (
          errCode === 'GOAL_NOT_CONFIRMED' ||
          errCode === 'INVALID_STATE_TRANSITION' ||
          errCode === 'LEVEL_NOT_CONFIRMED'
        ) {
          setIneligibleEmptyGoals((prev) => ({
            ...prev,
            [goalId]: true,
          }));
          setEmptyConflictNoticesByGoal((prev) => ({
            ...prev,
            [goalId]: {
              error: rawApiError(err),
              ownedByHandoff: childStillOwnsGoal,
            },
          }));
          setLastConflictGoalId(goalId);
          setGoalsRefreshTick((prev) => prev + 1);
        } else if (
          errCode === 'ROADMAP_EXISTS_FOR_GOAL' ||
          errCode === 'RESOURCE_CONFLICT'
        ) {
          // Scope reconciliation strictly to `goalId`, preserving sibling goals' conflict notices and eligibility.
          setEmptyConflictNoticesByGoal((prev) => {
            if (!(goalId in prev)) {
              return prev;
            }
            const rest = { ...prev };
            delete rest[goalId];
            return rest;
          });
          setLastConflictGoalId((prev) => (prev === goalId ? null : prev));
          setIneligibleEmptyGoals((prev) => {
            if (!(goalId in prev)) {
              return prev;
            }
            const rest = { ...prev };
            delete rest[goalId];
            return rest;
          });
          setReloadTick((prev) => prev + 1);
        }
      }
      throw err;
    } finally {
      if (hubMountedRef.current) {
        setInFlightEmptyGoals((prev) => {
          if (!(goalId in prev)) {
            return prev;
          }
          const rest = { ...prev };
          delete rest[goalId];
          return rest;
        });
      }
    }
  };

  const handleLoadMore = async () => {
    if (
      !nextCursor ||
      loadingMore ||
      Boolean(focusingId) ||
      Boolean(archivingId)
    ) {
      return;
    }
    const loadGen = requestGenRef.current;
    const loadFilter = filter;
    const loadRequestKey = requestKey;
    const loadCountsKey = countsKey;
    const baseItems = items;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    setLoadingMore(true);
    setActionErrorSource(null);
    try {
      const page = await listRoadmaps(
        accessToken,
        {
          ...(loadFilter !== 'all' ? { status: loadFilter } : {}),
          cursor: nextCursor,
          limit: 20,
        },
        { signal: controller.signal },
      );
      if (loadGen !== requestGenRef.current || controller.signal.aborted) {
        return;
      }
      const seenIds = new Set(baseItems.map((entry) => entry.id));
      const merged = [
        ...baseItems,
        ...page.items.filter((entry) => !seenIds.has(entry.id)),
      ];
      setFetchState({
        key: loadRequestKey,
        status: 'loaded',
        items: merged,
        nextCursor: page.meta.next_cursor,
      });
      if (loadFilter === 'all') {
        const computed = computeCountsFromAll(merged);
        setSavedCounts((prev) => {
          if (page.meta.next_cursor && prev && prev.key === loadCountsKey) {
            const mergedCounts: FilterCounts = {
              all: Math.max(prev.counts.all, computed.all),
              locked: Math.max(prev.counts.locked, computed.locked),
              draft: Math.max(prev.counts.draft, computed.draft),
              archived: Math.max(prev.counts.archived, computed.archived),
            };
            mergedCounts.all = Math.max(
              mergedCounts.all,
              mergedCounts.locked + mergedCounts.draft + mergedCounts.archived,
            );
            return { key: loadCountsKey, counts: mergedCounts };
          }
          return { key: loadCountsKey, counts: computed };
        });
      } else {
        setSavedCounts((prev) => {
          const base: FilterCounts =
            prev && prev.key === loadCountsKey
              ? prev.counts
              : { all: 0, locked: 0, draft: 0, archived: 0 };
          const nextFilterCount = page.meta.next_cursor
            ? Math.max(base[loadFilter], merged.length)
            : merged.length;
          const updated: FilterCounts = {
            ...base,
            [loadFilter]: nextFilterCount,
          };
          updated.all = Math.max(
            base.all,
            updated.locked + updated.draft + updated.archived,
          );
          return { key: loadCountsKey, counts: updated };
        });
      }
    } catch (err) {
      if (loadGen !== requestGenRef.current || controller.signal.aborted) {
        return;
      }
      setActionErrorSource(rawApiError(err));
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
      if (loadGen === requestGenRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleSetFocus = async (roadmap: RoadmapSummaryDTO) => {
    if (focusingId || archivingId || loadingMore) {
      return;
    }
    const mutationGen = requestGenRef.current;
    const mutationRequestKey = requestKey;
    const mutationNextCursor = nextCursor;
    setFocusingId(roadmap.id);
    setActionErrorSource(null);
    setFeedback(null);
    try {
      const result = await focusRoadmap(accessToken, roadmap.id);
      if (mutationGen === requestGenRef.current) {
        setFetchState({
          key: mutationRequestKey,
          status: 'loaded',
          items: items.map((entry) => ({
            ...entry,
            is_focus: entry.id === result.focus_roadmap_id,
            has_daily_plan:
              entry.id === result.focus_roadmap_id
                ? result.daily_plan.state === 'existing'
                : entry.has_daily_plan,
          })),
          nextCursor: mutationNextCursor,
        });
      } else {
        setReloadTick((prev) => prev + 1);
      }
      const openHoursModal = () =>
        setHoursModalTarget({
          roadmapId: roadmap.id,
          roadmapTitle: roadmap.role_name,
          initialHours: result.daily_plan.requires_learning_hours
            ? null
            : preferredDailyHours,
        });
      setFeedback(formatFocusFeedback(result, openHoursModal, t));
      if (result.daily_plan.state === 'missing') {
        openHoursModal();
      }
    } catch (err) {
      setActionErrorSource(rawApiError(err));
    } finally {
      setFocusingId(null);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || archivingId || focusingId || loadingMore) {
      return;
    }
    const target = archiveTarget;
    const mutationGen = requestGenRef.current;
    const mutationRequestKey = requestKey;
    const mutationCountsKey = countsKey;
    const mutationFilter = filter;
    const mutationNextCursor = nextCursor;
    setArchivingId(target.id);
    setActionErrorSource(null);
    setFeedback(null);
    setArchiveToast(null);
    try {
      const result = await archiveRoadmap(accessToken, target.id);
      if (mutationGen === requestGenRef.current) {
        const updatedList = items
          .map((entry) => {
            if (entry.id === result.archived_roadmap_id) {
              return {
                ...entry,
                status: 'archived' as const,
                is_focus: false,
              };
            }
            if (result.new_focus_roadmap_id) {
              return {
                ...entry,
                is_focus: entry.id === result.new_focus_roadmap_id,
              };
            }
            return entry;
          })
          .filter((entry) =>
            mutationFilter === 'locked' || mutationFilter === 'draft'
              ? entry.status === mutationFilter
              : true,
          );

        setFetchState({
          key: mutationRequestKey,
          status: 'loaded',
          items: updatedList,
          nextCursor: mutationNextCursor,
        });
        setSavedCounts((prev) => {
          const base: FilterCounts | null =
            prev && prev.key === mutationCountsKey
              ? prev.counts
              : initialPage && reloadTick === 0
                ? computeCountsFromAll(initialPage.items)
                : null;
          if (!base) {
            return prev;
          }
          const prevStatus = target.status;
          if (prevStatus === 'archived') {
            return { key: mutationCountsKey, counts: base };
          }
          return {
            key: mutationCountsKey,
            counts: {
              ...base,
              [prevStatus]: Math.max(0, base[prevStatus] - 1),
              archived: base.archived + 1,
            },
          };
        });
      } else {
        setReloadTick((prev) => prev + 1);
      }
      setArchiveToast(
        formatArchiveFeedback(result, Boolean(target.is_focus), t),
      );
      setArchiveTarget(null);
    } catch (err) {
      setActionErrorSource(rawApiError(err));
      setArchiveTarget(null);
    } finally {
      setArchivingId(null);
    }
  };

  const activeGoalConflictNotice = activeEmptyGoalId
    ? (emptyConflictNoticesByGoal[activeEmptyGoalId] ?? null)
    : null;
  const removedConflictNotice =
    lastConflictGoalId &&
    !unlinkedConfirmedGoals.some((goal) => goal.id === lastConflictGoalId) &&
    (selectedEmptyGoalId === null ||
      selectedEmptyGoalId === lastConflictGoalId)
      ? (emptyConflictNoticesByGoal[lastConflictGoalId] ?? null)
      : null;
  const visibleEmptyConflictSource: ApiErrorSource | null =
    activeGoalConflictNotice
      ? activeGoalConflictNotice.ownedByHandoff
        ? null
        : activeGoalConflictNotice.error
      : (removedConflictNotice?.error ?? null);
  const resolvedEmptyConflict = visibleEmptyConflictSource
    ? resolveApiError(visibleEmptyConflictSource, { locale, messages })
    : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-col gap-3 border-b border-border-default pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-caption font-medium uppercase tracking-wider text-text-brand">
            {t('roadmap.hub.eyebrow')}
          </p>
          <h1 className="mt-1 text-heading-xl font-semibold text-text-primary">
            {t('roadmap.hub.title')}
          </h1>
          <p className="mt-1 text-body-sm text-text-secondary">
            {t('roadmap.hub.subtitle')}
          </p>
        </div>

        <Link href="/career-profile" className={manageGoalsLinkClass}>
          <SlidersHorizontalIcon className="block h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
          <span>{t('roadmap.hub.manageGoalsCta')}</span>
        </Link>
      </header>

      {!featureEnabled && (
        <Alert
          variant="info"
          role="status"
          title={t('roadmap.hub.generationDisabledTitle')}
        >
          {t('roadmap.hub.generationDisabledMessage')}
        </Alert>
      )}

      {feedback && (
        <Alert
          variant={feedback.variant}
          role={feedback.variant === 'error_retryable' ? 'alert' : 'status'}
          title={feedback.title}
          action={
            feedback.onAction && feedback.actionLabel
              ? { label: feedback.actionLabel, onClick: feedback.onAction }
              : feedback.href && feedback.hrefLabel
                ? { label: feedback.hrefLabel, href: feedback.href }
                : undefined
          }
        >
          {feedback.message}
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
        >
          {actionError.message}
        </Alert>
      )}

      <section
        aria-label={t('roadmap.hub.listSectionAria')}
        className="flex flex-col gap-5"
      >
        <div className="border-b border-border-default">
          <div
            role="tablist"
            aria-label={t('roadmap.hub.filterTabsAria')}
            onKeyDown={handleTabKeyDown}
            className="-mb-px flex flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden sm:gap-2"
          >
            {FILTER_TABS.map((tab) => {
              const isSelected = filter === tab.id;
              const count = tabCounts ? tabCounts[tab.id] : null;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  role="tab"
                  type="button"
                  id={`${tabsUid}-tab-${tab.id}`}
                  aria-controls={`${tabsUid}-panel`}
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => selectFilter(tab.id)}
                  className={cn(
                    'inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-label-lg leading-none transition-colors duration-(--duration-fast) ease-standard sm:px-4',
                    isSelected
                      ? 'border-action-primary-background text-text-brand'
                      : 'border-transparent text-text-secondary hover:text-text-primary',
                  )}
                >
                  <span>{t(tab.labelKey)}</span>
                  {count !== null && (
                    <span
                      data-testid={`filter-tab-count-${tab.id}`}
                      className={cn(
                        'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums',
                        isSelected
                          ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                      )}
                    >
                      {formatNumber(count, locale)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={`${tabsUid}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsUid}-tab-${filter}`}
          className="flex flex-col gap-5"
        >
        {isLoading ? (
          <div
            aria-busy="true"
            aria-live="polite"
            role="status"
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            <span className="sr-only">{t('roadmap.hub.loadingSr')}</span>
            {[0, 1].map((idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-3 rounded-xl border border-border-default bg-surface-raised p-5"
              >
                <div className="h-5 w-1/2 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none" />
                <div className="h-4 w-1/3 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none" />
                <div className="h-10 w-full rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <Alert
            variant="error_retryable"
            role="alert"
            title={t('roadmap.hub.loadErrorTitle')}
            retryAfterSeconds={loadError.retryAfterSeconds}
            onRetry={() => setReloadTick((prev) => prev + 1)}
          >
            {loadError.message}
          </Alert>
        ) : items.length === 0 ? (
          filter !== 'all' ? (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-border-default bg-surface-raised p-6 shadow-xs">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-default bg-surface-subtle text-text-brand">
                <CompassIcon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="text-heading-sm font-semibold text-text-primary">
                {filter === 'locked'
                  ? t('roadmap.hub.emptyLockedTitle')
                  : filter === 'draft'
                    ? t('roadmap.hub.emptyDraftTitle')
                    : t('roadmap.hub.emptyArchivedTitle')}
              </h2>
              <p className="text-body-sm text-text-secondary">
                {t('roadmap.hub.emptyFilteredDescription')}
              </p>
            </div>
          ) : goalsLoading ? (
            <div
              aria-busy="true"
              aria-live="polite"
              role="status"
              className="flex flex-col gap-3 rounded-xl border border-border-default bg-surface-raised p-6 shadow-xs"
            >
              <span className="sr-only">{t('roadmap.hub.loadingGoalsSr')}</span>
              <div
                aria-hidden="true"
                className="h-5 w-1/3 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none"
              />
              <div
                aria-hidden="true"
                className="h-4 w-2/3 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none"
              />
              <div
                aria-hidden="true"
                className="h-11 w-48 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none"
              />
            </div>
          ) : goalsLoadError ? (
            <div className="flex flex-col items-start gap-4 rounded-xl border border-border-default bg-surface-raised p-6 shadow-xs">
              <Alert
                variant="error_retryable"
                role="alert"
                title={t('roadmap.hub.goalsLoadErrorTitle')}
                retryAfterSeconds={goalsLoadError.retryAfterSeconds}
                onRetry={() => {
                  setGoalsFetchState(null);
                  setGoalsReloadTick((prev) => prev + 1);
                }}
                className="w-full"
              >
                {goalsLoadError.message}
              </Alert>
              <Link
                href="/career-profile"
                className={cn(secondaryLinkClass, 'min-h-11')}
              >
                {t('roadmap.hub.manageGoalsCta')}
              </Link>
            </div>
          ) : unlinkedConfirmedGoals.length > 0 ? (
            <div
              data-testid="hub-confirmed-goals-empty-state"
              className="flex flex-col gap-5 rounded-xl border border-teal-200/80 bg-surface-raised p-6 shadow-xs dark:border-teal-800/70"
            >
              {resolvedEmptyConflict && (
                <Alert
                  variant={
                    resolvedEmptyConflict.tone === 'info'
                      ? 'info'
                      : resolvedEmptyConflict.tone === 'warning'
                        ? 'warning'
                        : 'error_retryable'
                  }
                  role="alert"
                  action={{
                    label: t('roadmap.generate.reviewGoalLink'),
                    href: '/career-profile',
                  }}
                >
                  {resolvedEmptyConflict.message}
                </Alert>
              )}
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-teal-200/80 bg-teal-50/70 text-text-brand dark:border-teal-800 dark:bg-teal-950/50">
                  <CompassIcon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-heading-sm font-semibold text-text-primary">
                    {t('roadmap.hub.emptyConfirmedTitle')}
                  </h2>
                  <p className="mt-1 text-body-sm text-text-secondary">
                    {unlinkedConfirmedGoals.length === 1
                      ? t('roadmap.hub.emptyConfirmedSingleDescription')
                      : t('roadmap.hub.emptyConfirmedMultiDescription')}
                  </p>
                </div>
              </div>

              {unlinkedConfirmedGoals.length === 1 ? (
                <div className="flex flex-col gap-2 rounded-xl border border-border-default bg-surface-subtle/60 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      dir="auto"
                      className="text-heading-sm font-semibold text-text-primary"
                    >
                      {unlinkedConfirmedGoals[0].proposed_role?.name ??
                        unlinkedConfirmedGoals[0].goal_text}
                    </span>
                    <span className="inline-flex items-center rounded-full border border-border-default bg-surface-default px-2.5 py-0.5 text-caption font-medium text-text-secondary">
                      {t('roadmap.hub.goalLevelBadge', {
                        level: t(
                          LEVEL_LABEL_KEYS[
                            unlinkedConfirmedGoals[0].target_level
                          ],
                        ),
                      })}
                    </span>
                  </div>
                  {unlinkedConfirmedGoals[0].proposed_role?.name &&
                    unlinkedConfirmedGoals[0].proposed_role.name.toLowerCase() !==
                      unlinkedConfirmedGoals[0].goal_text.toLowerCase() && (
                      <p
                        dir="auto"
                        className="text-body-sm text-text-secondary"
                      >
                        {unlinkedConfirmedGoals[0].goal_text}
                      </p>
                    )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <CareerCardGroup
                    label={t('roadmap.hub.selectGoalGroupAria')}
                    className="grid grid-cols-1 gap-3 md:grid-cols-2"
                  >
                    {unlinkedConfirmedGoals.map((goal) => {
                      const roleTitle =
                        goal.proposed_role?.name ?? goal.goal_text;
                      const showOriginalText =
                        Boolean(goal.proposed_role?.name) &&
                        goal.proposed_role?.name.toLowerCase() !==
                          goal.goal_text.toLowerCase();
                      return (
                        <CareerCard
                          key={goal.id}
                          title={roleTitle}
                          level={goal.target_level}
                          status="confirmed"
                          selected={selectedEmptyGoalId === goal.id}
                          onSelect={() => {
                            if (selectedEmptyGoalId !== goal.id) {
                              handoffInstanceGenRef.current += 1;
                            }
                            setSelectedEmptyGoalId(goal.id);
                          }}
                          className="min-h-[112px]"
                        >
                          {showOriginalText ? (
                            <span
                              dir="auto"
                              className="mt-1 block text-caption text-text-muted"
                            >
                              {goal.goal_text}
                            </span>
                          ) : null}
                        </CareerCard>
                      );
                    })}
                  </CareerCardGroup>
                  {!selectedEmptyGoal && (
                    <p
                      role="status"
                      className="text-body-sm font-medium text-text-secondary"
                    >
                      {t('roadmap.hub.selectGoalPrompt')}
                    </p>
                  )}
                </div>
              )}

              <RoadmapGenerateHandoff
                key={activeEmptyGoalId ?? 'unselected-goal'}
                accessToken={accessToken}
                careerGoalId={selectedEmptyGoal?.id ?? ''}
                targetLevel={selectedEmptyGoal?.target_level ?? 'junior'}
                levelConfirmed={Boolean(selectedEmptyGoal)}
                featureEnabled={featureEnabled}
                disabled={
                  !selectedEmptyGoal ||
                  Boolean(inFlightEmptyGoals[selectedEmptyGoal.id]) ||
                  Boolean(ineligibleEmptyGoals[selectedEmptyGoal.id])
                }
                initialJob={
                  activeEmptyGoalId
                    ? (emptyJobsByGoal[activeEmptyGoalId] ?? null)
                    : null
                }
                buttonSize="lg"
                buttonLabel={t('roadmap.generate.primaryOnboardingCta')}
                profileRecoveryHref="/onboarding"
                manageRoadmapsHref="/career-profile"
                goalRecoveryHref="/career-profile"
                secondaryAction={
                  <Link
                    href="/career-profile"
                    className={cn(
                      secondaryLinkClass,
                      'min-h-11 w-full sm:w-auto',
                    )}
                  >
                    {t('roadmap.hub.manageGoalsCta')}
                  </Link>
                }
                pendingIdempotencyKeyStore={pendingKeyStore}
                onGenerateRoadmap={handleEmptyGenerateRoadmap}
                onJobStatusChange={
                  selectedEmptyGoal
                    ? ((boundGoalId) => (nextJob) => {
                        updateEmptyGoalJob(boundGoalId, nextJob);
                      })(selectedEmptyGoal.id)
                    : undefined
                }
              />
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-border-default bg-surface-raised p-6 shadow-xs">
              {resolvedEmptyConflict && (
                <Alert
                  variant={
                    resolvedEmptyConflict.tone === 'info'
                      ? 'info'
                      : resolvedEmptyConflict.tone === 'warning'
                        ? 'warning'
                        : 'error_retryable'
                  }
                  role="alert"
                  action={{
                    label: t('roadmap.generate.reviewGoalLink'),
                    href: '/career-profile',
                  }}
                  className="w-full"
                >
                  {resolvedEmptyConflict.message}
                </Alert>
              )}
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-default bg-surface-subtle text-text-brand">
                <CompassIcon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="text-heading-sm font-semibold text-text-primary">
                {t('roadmap.hub.emptyAllTitle')}
              </h2>
              <p className="text-body-sm text-text-secondary">
                {t('roadmap.hub.emptyAllDescription')}
              </p>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  href="/career-profile"
                  className={cn(primaryLinkClass, 'min-h-11 w-full sm:w-auto')}
                >
                  {t('roadmap.hub.manageGoalsCta')}
                </Link>
                <Link
                  href="/onboarding"
                  className={cn(
                    secondaryLinkClass,
                    'min-h-11 w-full sm:w-auto',
                  )}
                >
                  {t('roadmap.hub.startOnboardingCta')}
                </Link>
              </div>
            </div>
          )
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {displayedItems.map((roadmap) => {
                const isDraft = roadmap.status === 'draft';
                const isLocked = roadmap.status === 'locked';
                const isArchived = roadmap.status === 'archived';
                const primaryHref = isDraft
                  ? `/roadmaps/${encodeURIComponent(roadmap.id)}/draft`
                  : `/roadmaps/${encodeURIComponent(roadmap.id)}`;
                const primaryLabel = isArchived
                  ? t('roadmap.hub.viewArchive')
                  : isDraft
                    ? t('roadmap.hub.reviewDraft')
                    : t('roadmap.common.viewRoadmap');
                const hasStaleWarning =
                  !isArchived && (roadmap.stale || roadmap.stale_draft);
                const versionPointer = t('roadmap.common.versionShort', {
                  version: formatNumber(
                    roadmap.current_version_no ?? roadmap.draft_version_no ?? 1,
                    locale,
                    { useGrouping: false },
                  ),
                });
                const statusDescription = isArchived
                  ? t('roadmap.hub.statusArchived')
                  : isDraft
                    ? t('roadmap.hub.statusDraft')
                    : roadmap.has_open_draft && roadmap.draft_version_no !== null
                      ? t('roadmap.hub.statusOpenDraft', {
                          currentVersion: formatNumber(
                            roadmap.current_version_no ?? 1,
                            locale,
                            { useGrouping: false },
                          ),
                          draftVersion: formatNumber(
                            roadmap.draft_version_no,
                            locale,
                            { useGrouping: false },
                          ),
                        })
                      : roadmap.has_daily_plan
                        ? t('roadmap.hub.statusDailyPlanActive')
                        : t('roadmap.hub.statusNoDailyPlan');

                return (
                  <li
                    key={roadmap.id}
                    className={cn(
                      'flex flex-col justify-between overflow-hidden rounded-2xl border border-l-4 transition-all',
                      isArchived
                        ? 'border-slate-200 border-l-slate-300 bg-slate-50/75 dark:border-slate-800 dark:border-l-slate-600 dark:bg-slate-900/50'
                        : isDraft
                          ? 'border-slate-200 border-l-amber-400 bg-white hover:shadow-sm dark:border-slate-800 dark:border-l-amber-400 dark:bg-slate-900'
                          : roadmap.is_focus
                            ? 'border-teal-500/80 border-l-teal-600 bg-white ring-1 ring-teal-500/15 hover:shadow-sm dark:bg-slate-900'
                            : 'border-slate-200 border-l-teal-600 bg-white hover:shadow-sm dark:border-slate-800 dark:bg-slate-900',
                    )}
                  >
                    <div className="flex flex-1 flex-col gap-3 p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center justify-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-medium leading-none',
                            STATUS_BADGE_CLASSES[roadmap.status],
                          )}
                        >
                          {isLocked && (
                            <LockIcon className="block h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          {isDraft && <FileEditIcon className="block h-3.5 w-3.5 shrink-0" />}
                          {isArchived && <ArchiveIcon className="block h-3.5 w-3.5 shrink-0" />}
                          <span>{t(STATUS_LABEL_KEYS[roadmap.status])}</span>
                        </span>

                        <span className="inline-flex items-center justify-center rounded-full border border-border-default bg-surface-subtle px-2.5 py-1 text-caption font-medium leading-none text-text-secondary">
                          {LEVEL_LABEL_KEYS[roadmap.target_level]
                            ? t(LEVEL_LABEL_KEYS[roadmap.target_level])
                            : roadmap.target_level}
                        </span>

                        <span className="inline-flex items-center justify-center rounded-full border border-border-default bg-surface-subtle px-2.5 py-1 text-caption font-mono leading-none text-text-secondary">
                          {versionPointer}
                        </span>

                        {!isArchived && roadmap.is_focus && (
                          <span className="inline-flex items-center justify-center gap-1.5 rounded-full border border-feedback-success-border bg-feedback-success-background px-2.5 py-1 text-caption font-semibold leading-none text-feedback-success-text">
                            <CheckCircleIcon
                              className="block h-3.5 w-3.5 shrink-0 text-feedback-success-icon"
                              aria-hidden="true"
                            />
                            <span>{t('roadmap.common.focusedRoadmap')}</span>
                          </span>
                        )}

                        {hasStaleWarning && (
                          <span className="inline-flex items-center justify-center gap-1.5 rounded-full border border-feedback-warning-border bg-feedback-warning-background px-2.5 py-1 text-caption font-medium leading-none text-feedback-warning-text">
                            <WarningIcon
                              className="block h-3.5 w-3.5 shrink-0 text-feedback-warning-icon"
                              aria-hidden="true"
                            />
                            <span>{t('roadmap.hub.staleDraftBadge')}</span>
                          </span>
                        )}

                        {!isArchived && roadmap.has_open_merge && (
                          <Link
                            href={`/roadmaps/${encodeURIComponent(roadmap.id)}?tab=merges`}
                            className="inline-flex items-center justify-center rounded-full border border-feedback-info-border bg-feedback-info-background px-2.5 py-1 text-caption font-semibold leading-none text-feedback-info-text transition-colors hover:bg-feedback-info-background/80 hover:underline"
                          >
                            {t('roadmap.hub.openMergeProposal')}
                          </Link>
                        )}
                      </div>

                      <div>
                        <h2
                          className={cn(
                            'text-heading-sm font-semibold',
                            isArchived
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-text-primary',
                          )}
                          dir="auto"
                        >
                          {roadmap.role_name}
                        </h2>
                        <p className="mt-1 text-caption text-text-muted">
                          {statusDescription}
                        </p>
                      </div>
                    </div>

                    <div
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5',
                        isArchived
                          ? 'border-slate-200/80 bg-slate-100/50 dark:border-slate-800 dark:bg-slate-900/70'
                          : 'border-slate-100 bg-slate-50/60 dark:border-slate-800/80 dark:bg-slate-900/60',
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {isArchived ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium leading-none text-slate-500 dark:text-slate-400">
                            <EyeIcon className="block h-3.5 w-3.5 shrink-0" />
                            <span>{t('roadmap.hub.readOnlyArchive')}</span>
                          </span>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={
                                loadingMore ||
                                Boolean(focusingId) ||
                                Boolean(archivingId)
                              }
                              onClick={() => setArchiveTarget(roadmap)}
                              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium leading-none text-slate-600 shadow-2xs transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <ArchiveIcon className="block h-4 w-4 shrink-0" />
                              <span>{t('roadmap.hub.archiveButton')}</span>
                            </Button>

                            {isLocked && !roadmap.is_focus && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                loading={focusingId === roadmap.id}
                                loadingText={t('roadmap.hub.updatingFocus')}
                                disabled={
                                  loadingMore ||
                                  Boolean(focusingId) ||
                                  Boolean(archivingId)
                                }
                                onClick={() => void handleSetFocus(roadmap)}
                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <CompassIcon
                                  className="block h-4 w-4 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('roadmap.hub.setAsFocus')}</span>
                              </Button>
                            )}

                            {isLocked &&
                              roadmap.has_open_draft &&
                              roadmap.draft_version_no !== null && (
                                <Link
                                  href={`/roadmaps/${encodeURIComponent(roadmap.id)}/draft`}
                                  className={secondaryLinkClass}
                                >
                                  <span>{t('roadmap.hub.reviewDraft')}</span>
                                </Link>
                              )}
                          </>
                        )}
                      </div>

                      <Link
                        href={primaryHref}
                        className={cn(
                          isArchived ? archiveLinkClass : primaryLinkClass,
                          'ml-auto',
                        )}
                      >
                        <span>{primaryLabel}</span>
                        <ArrowRightIcon className="block h-4 w-4 shrink-0" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>

            {nextCursor && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  loading={loadingMore}
                  loadingText={t('roadmap.common.loadingMore')}
                  disabled={
                    loadingMore || Boolean(focusingId) || Boolean(archivingId)
                  }
                  onClick={() => void handleLoadMore()}
                >
                  {t('roadmap.hub.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
        </div>
      </section>

      {archiveToast && (
        <Toast
          variant="success"
          role="status"
          title={archiveToast.title}
          autoDismissMs={6000}
          onDismiss={() => setArchiveToast(null)}
        >
          {archiveToast.message}
        </Toast>
      )}

      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        variant="confirm"
        title={
          archiveTarget
            ? t('roadmap.common.archiveModalTitle', {
                roleName: archiveTarget.role_name,
              })
            : t('roadmap.common.archiveModalTitleFallback')
        }
        description={
          archiveTarget?.status === 'locked'
            ? t('roadmap.hub.archiveLockedDescription')
            : t('roadmap.common.archiveDraftDescription')
        }
        confirmLabel={t('roadmap.common.archiveRoadmap')}
        loading={Boolean(archiveTarget && archivingId === archiveTarget.id)}
        onConfirm={() => void handleConfirmArchive()}
      />

      {hoursModalTarget && (
        <HoursPromptModal
          open={Boolean(hoursModalTarget)}
          mode="create"
          accessToken={accessToken}
          roadmapId={hoursModalTarget.roadmapId}
          roadmapTitle={hoursModalTarget.roadmapTitle}
          initialHours={hoursModalTarget.initialHours}
          onClose={() => setHoursModalTarget(null)}
          onSuccess={() => {
            const createdRoadmapId = hoursModalTarget.roadmapId;
            setFetchState((prev) =>
              prev && prev.status === 'loaded'
                ? {
                    ...prev,
                    items: prev.items.map((entry) =>
                      entry.id === createdRoadmapId
                        ? { ...entry, has_daily_plan: true }
                        : entry,
                    ),
                  }
                : prev,
            );
            setHoursModalTarget(null);
            router.push('/today');
          }}
        />
      )}
    </main>
  );
}
