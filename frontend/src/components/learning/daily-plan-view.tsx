'use client';

import Link from 'next/link';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ApiError,
  focusRoadmap,
  getDailyPlan,
  listRoadmaps,
  type DailyPlanResponseDTO,
  type PlanDayDTO,
  type RoadmapSummaryDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { formatNumber, useI18n } from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import {
  BookOpenIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  CompassIcon,
  RefreshCwIcon,
  TargetIcon,
} from '@/components/ui/icons';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { DailyTaskCard } from './daily-task-card';
import { HoursPromptModal } from './hours-prompt-modal';

export interface DailyPlanViewProps {
  accessToken: string;
  initialRoadmapId?: string;
  dailyPlanEnabled?: boolean;
  preferredDailyHours?: number | null;
  initialPlan?: DailyPlanResponseDTO;
  initialNextCursor?: string | null;
  initialLockedRoadmaps?: RoadmapSummaryDTO[];
}

type PlanFetchState =
  | {
      key: string;
      status: 'loaded';
      plan: DailyPlanResponseDTO;
      days: PlanDayDTO[];
      nextCursor: string | null;
    }
  | {
      key: string;
      status: 'missing';
      code: 'DAILY_PLAN_NOT_FOUND' | 'NO_FOCUS_ROADMAP';
    }
  | {
      key: string;
      status: 'error';
      error: ApiErrorSource;
    };

const BANNER_AUTO_DISMISS_MS = 5_000;

const BANNER_PROGRESS_KEYFRAMES_CSS =
  '@keyframes agy-plan-banner-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}' +
  '.agy-plan-banner-bar{animation:agy-plan-banner-shrink var(--banner-duration,5000ms) linear forwards}' +
  '@media(prefers-reduced-motion:reduce){.agy-plan-banner-bar{animation:none}}';

const primaryLinkClass =
  'inline-flex h-10 min-h-11 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-action-primary-background px-5 text-label-lg font-medium leading-none text-action-primary-foreground shadow-xs transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active sm:w-auto';

const secondaryLinkClass =
  'inline-flex h-10 min-h-11 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-label-md font-medium leading-none text-slate-700 shadow-2xs transition-colors duration-(--duration-fast) ease-standard hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto';

/**
 * Screen 16 (`/daily-plan`): Sequential Daily Plan Timeline (`C05` §14.6 `EP-L01`–`EP-L03`, `PRD` §27).
 *
 * Renders sequential `Day 1..N` rows (never calendar dates), race-safe cursor pagination
 * (`requestGenRef`), locked roadmap switching, and `HoursPromptModal` for creating or rebuilding
 * future incomplete days without mutating completed days or the locked roadmap.
 */
export function DailyPlanView({
  accessToken,
  initialRoadmapId,
  dailyPlanEnabled = true,
  preferredDailyHours = null,
  initialPlan,
  initialNextCursor = null,
  initialLockedRoadmaps,
}: DailyPlanViewProps) {
  const { locale, messages, t } = useI18n();
  const tabListId = useId();
  const [selectedRoadmapId, setSelectedRoadmapId] = useState<string | undefined>(
    initialRoadmapId,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [fetchState, setFetchState] = useState<PlanFetchState | null>(null);
  const [confirmedPlanState, setConfirmedPlanState] = useState<{
    scopeKey: string;
    plan: DailyPlanResponseDTO;
  } | null>(null);
  const [lockedRoadmapsState, setLockedRoadmapsState] = useState<{
    token: string;
    items: RoadmapSummaryDTO[];
  } | null>(null);
  const [metadataReloadTick, setMetadataReloadTick] = useState(0);
  const [metadataErrorState, setMetadataErrorState] = useState<{
    key: string;
    error: ApiErrorSource;
  } | null>(null);
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const [loadMoreErrorSource, setLoadMoreErrorSource] =
    useState<ApiErrorSource | null>(null);
  const [modalMode, setModalMode] = useState<'create' | 'rebuild' | null>(null);
  const [focusOverride, setFocusOverride] = useState<{
    token: string;
    focusRoadmapId: string;
    seq: number;
  } | null>(null);
  const [switchingFocus, setSwitchingFocus] = useState(false);
  const [focusErrorSource, setFocusErrorSource] =
    useState<ApiErrorSource | null>(null);
  const loadMoreError = resolveApiError(loadMoreErrorSource, {
    locale,
    messages,
  });
  const focusError = resolveApiError(focusErrorSource, { locale, messages });
  const [banner, setBanner] = useState<{ id: number; message: string } | null>(
    null,
  );

  const requestGenRef = useRef(0);
  const focusMutationSeqRef = useRef(0);
  const bannerSeqRef = useRef(0);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!banner) {
      return;
    }
    const timer = setTimeout(() => {
      setBanner(null);
    }, BANNER_AUTO_DISMISS_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [banner]);

  const scopeKey = `${accessToken}:${selectedRoadmapId ?? 'focus'}`;
  const requestKey = `${scopeKey}:${reloadTick}`;
  const loadingMore = loadingMoreKey === requestKey;
  const activeFocusOverrideId =
    focusOverride && focusOverride.token === accessToken
      ? focusOverride.focusRoadmapId
      : null;
  const lockedRoadmaps = useMemo(() => {
    const raw = initialLockedRoadmaps
      ? initialLockedRoadmaps
      : lockedRoadmapsState && lockedRoadmapsState.token === accessToken
        ? lockedRoadmapsState.items
        : [];
    const normalized = activeFocusOverrideId
      ? raw.map((rm) => ({
          ...rm,
          is_focus: rm.id === activeFocusOverrideId,
        }))
      : raw;
    return [...normalized].sort((a, b) => {
      if (a.is_focus === b.is_focus) return 0;
      return a.is_focus ? -1 : 1;
    });
  }, [
    accessToken,
    activeFocusOverrideId,
    initialLockedRoadmaps,
    lockedRoadmapsState,
  ]);
  const metadataKey = `${accessToken}:${metadataReloadTick}`;
  const activeMetadataError =
    !initialLockedRoadmaps &&
    metadataErrorState &&
    metadataErrorState.key === metadataKey
      ? resolveApiError(metadataErrorState.error, { locale, messages })
      : null;
  const seededState: PlanFetchState | null = useMemo(
    () =>
      initialPlan &&
      reloadTick === 0 &&
      selectedRoadmapId === initialRoadmapId
        ? {
            key: requestKey,
            status: 'loaded',
            plan: initialPlan,
            days: initialPlan.days,
            nextCursor: initialNextCursor,
          }
        : null,
    [
      initialNextCursor,
      initialPlan,
      initialRoadmapId,
      reloadTick,
      requestKey,
      selectedRoadmapId,
    ],
  );

  useEffect(() => {
    if (initialLockedRoadmaps) {
      return;
    }
    let active = true;
    const startFocusSeq = focusMutationSeqRef.current;
    const controller = new AbortController();

    listRoadmaps(
      accessToken,
      { status: 'locked', limit: 50 },
      { signal: controller.signal },
    )
      .then((res) => {
        if (!active || controller.signal.aborted) {
          return;
        }
        setLockedRoadmapsState({ token: accessToken, items: res.items });
        if (startFocusSeq === focusMutationSeqRef.current) {
          setFocusOverride((prev) =>
            prev && prev.token === accessToken && prev.seq <= startFocusSeq
              ? null
              : prev,
          );
        }
        setMetadataErrorState(null);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) {
          return;
        }
        setMetadataErrorState({ key: metadataKey, error: rawApiError(err) });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, initialLockedRoadmaps, metadataKey]);

  useEffect(() => {
    if (seededState) {
      return;
    }

    loadMoreAbortRef.current?.abort();
    const gen = ++requestGenRef.current;
    const startFocusSeq = focusMutationSeqRef.current;
    const controller = new AbortController();

    getDailyPlan(
      accessToken,
      {
        ...(selectedRoadmapId ? { roadmap_id: selectedRoadmapId } : {}),
        limit: 20,
      },
      { signal: controller.signal },
    )
      .then((res) => {
        if (gen !== requestGenRef.current || controller.signal.aborted) {
          return;
        }
        const isFreshAfterFocusMutation =
          startFocusSeq === focusMutationSeqRef.current;
        if (isFreshAfterFocusMutation) {
          setFocusOverride((prev) => {
            if (!prev || prev.token !== accessToken || prev.seq > startFocusSeq) {
              return prev;
            }
            if (
              res.plan.is_focus &&
              prev.focusRoadmapId !== res.plan.roadmap_id
            ) {
              return {
                token: accessToken,
                focusRoadmapId: res.plan.roadmap_id,
                seq: startFocusSeq,
              };
            }
            if (
              !res.plan.is_focus &&
              prev.focusRoadmapId === res.plan.roadmap_id
            ) {
              return null;
            }
            return prev;
          });
          setLockedRoadmapsState((prev) => {
            if (!prev || prev.token !== accessToken) {
              return prev;
            }
            return {
              token: prev.token,
              items: prev.items.map((rm) => {
                if (res.plan.is_focus) {
                  return { ...rm, is_focus: rm.id === res.plan.roadmap_id };
                }
                if (rm.id === res.plan.roadmap_id && rm.is_focus) {
                  return { ...rm, is_focus: false };
                }
                return rm;
              }),
            };
          });
        }
        setFetchState({
          key: requestKey,
          status: 'loaded',
          plan: res.plan,
          days: res.plan.days,
          nextCursor: res.meta.next_cursor,
        });
      })
      .catch((err) => {
        if (gen !== requestGenRef.current || controller.signal.aborted) {
          return;
        }
        if (
          err instanceof ApiError &&
          (err.code === 'DAILY_PLAN_NOT_FOUND' ||
            err.code === 'NO_FOCUS_ROADMAP')
        ) {
          setFetchState({
            key: requestKey,
            status: 'missing',
            code: err.code,
          });
          return;
        }
        setFetchState({
          key: requestKey,
          status: 'error',
          error: rawApiError(err),
        });
      });

    return () => {
      controller.abort();
    };
  }, [accessToken, requestKey, seededState, selectedRoadmapId]);

  const activeState =
    fetchState && fetchState.key === requestKey ? fetchState : seededState;
  const confirmedPlan =
    confirmedPlanState && confirmedPlanState.scopeKey === scopeKey
      ? confirmedPlanState.plan
      : null;
  const isLoading = activeState === null && confirmedPlan === null;
  const loadedPlan =
    activeState?.status === 'loaded' ? activeState.plan : confirmedPlan;
  const days =
    activeState?.status === 'loaded'
      ? activeState.days
      : (confirmedPlan?.days ?? []);
  const nextCursor =
    activeState?.status === 'loaded' ? activeState.nextCursor : null;
  const loadError =
    activeState?.status === 'error'
      ? resolveApiError(activeState.error, { locale, messages })
      : null;
  const refreshError = confirmedPlan !== null ? loadError : null;

  const activeRoadmapMeta = lockedRoadmaps.find(
    (rm) =>
      rm.id === (selectedRoadmapId ?? loadedPlan?.roadmap_id) ||
      (!selectedRoadmapId && !loadedPlan && rm.is_focus),
  );
  const effectiveRoadmapId =
    selectedRoadmapId ?? loadedPlan?.roadmap_id ?? activeRoadmapMeta?.id ?? null;

  const handleSelectRoadmap = (roadmapId: string) => {
    if (loadingMore || modalMode !== null || switchingFocus) {
      return;
    }
    loadMoreAbortRef.current?.abort();
    setLoadMoreErrorSource(null);
    setFocusErrorSource(null);
    setBanner(null);
    setSelectedRoadmapId(roadmapId);
  };

  const handleSetFocusToStudy = async (roadmapId: string) => {
    if (switchingFocus || loadingMore || modalMode !== null) {
      return;
    }
    setSwitchingFocus(true);
    setFocusErrorSource(null);
    setBanner(null);
    try {
      const res = await focusRoadmap(accessToken, roadmapId);
      if (!mountedRef.current) {
        return;
      }
      const nextFocusId = res.focus_roadmap_id || roadmapId;
      const nextFocusSeq = ++focusMutationSeqRef.current;
      setFocusOverride({
        token: accessToken,
        focusRoadmapId: nextFocusId,
        seq: nextFocusSeq,
      });
      setLockedRoadmapsState((prev) =>
        prev && prev.token === accessToken
          ? {
              token: prev.token,
              items: prev.items.map((rm) => ({
                ...rm,
                is_focus: rm.id === nextFocusId,
              })),
            }
          : prev,
      );
      setFetchState((prev) =>
        prev && prev.key === requestKey && prev.status === 'loaded'
          ? {
              ...prev,
              plan: {
                ...prev.plan,
                is_focus: prev.plan.roadmap_id === nextFocusId,
              },
            }
          : prev,
      );
      setConfirmedPlanState((prev) =>
        prev && prev.scopeKey === scopeKey
          ? {
              ...prev,
              plan: {
                ...prev.plan,
                is_focus: prev.plan.roadmap_id === nextFocusId,
              },
            }
          : prev,
      );
      bannerSeqRef.current += 1;
      setBanner({
        id: bannerSeqRef.current,
        message: t('dailyPlan.banners.focusUpdated'),
      });
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setFocusErrorSource(rawApiError(err));
    } finally {
      if (mountedRef.current) {
        setSwitchingFocus(false);
      }
    }
  };

  const handleLoadMore = async () => {
    if (
      !nextCursor ||
      loadingMore ||
      switchingFocus ||
      modalMode !== null ||
      !loadedPlan
    ) {
      return;
    }
    const gen = requestGenRef.current;
    const startFocusSeq = focusMutationSeqRef.current;
    const captureKey = requestKey;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setLoadingMoreKey(captureKey);
    setLoadMoreErrorSource(null);

    try {
      const page = await getDailyPlan(
        accessToken,
        {
          roadmap_id: loadedPlan.roadmap_id,
          cursor: nextCursor,
          limit: 20,
        },
        { signal: controller.signal },
      );
      if (gen !== requestGenRef.current || controller.signal.aborted) {
        return;
      }
      if (startFocusSeq === focusMutationSeqRef.current) {
        setFocusOverride((prev) => {
          if (!prev || prev.token !== accessToken || prev.seq > startFocusSeq) {
            return prev;
          }
          if (
            page.plan.is_focus &&
            prev.focusRoadmapId !== page.plan.roadmap_id
          ) {
            return {
              token: accessToken,
              focusRoadmapId: page.plan.roadmap_id,
              seq: startFocusSeq,
            };
          }
          if (
            !page.plan.is_focus &&
            prev.focusRoadmapId === page.plan.roadmap_id
          ) {
            return null;
          }
          return prev;
        });
        setLockedRoadmapsState((prev) => {
          if (!prev || prev.token !== accessToken) {
            return prev;
          }
          return {
            token: prev.token,
            items: prev.items.map((rm) => {
              if (page.plan.is_focus) {
                return { ...rm, is_focus: rm.id === page.plan.roadmap_id };
              }
              return rm.id === page.plan.roadmap_id
                ? { ...rm, is_focus: false }
                : rm;
            }),
          };
        });
      }
      setFetchState((prev) => {
        const currentDays =
          prev && prev.key === captureKey && prev.status === 'loaded'
            ? prev.days
            : days;
        const seenDayNos = new Set(currentDays.map((d) => d.day_no));
        const merged = [
          ...currentDays,
          ...page.plan.days.filter((d) => !seenDayNos.has(d.day_no)),
        ];
        return {
          key: captureKey,
          status: 'loaded',
          plan: page.plan,
          days: merged,
          nextCursor: page.meta.next_cursor,
        };
      });
    } catch (err) {
      if (gen !== requestGenRef.current || controller.signal.aborted) {
        return;
      }
      setLoadMoreErrorSource(rawApiError(err));
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
      setLoadingMoreKey((prev) => (prev === captureKey ? null : prev));
    }
  };

  const handleModalSuccess = (updatedPlan: DailyPlanResponseDTO) => {
    const wasCreate = modalMode === 'create';
    loadMoreAbortRef.current?.abort();
    setLoadingMoreKey(null);
    setModalMode(null);
    setLoadMoreErrorSource(null);
    bannerSeqRef.current += 1;
    setBanner({
      id: bannerSeqRef.current,
      message: wasCreate
        ? t('dailyPlan.banners.planCreated', {
            hours: formatNumber(updatedPlan.hours_per_day, locale),
            days: formatNumber(updatedPlan.total_days, locale),
          })
        : t('dailyPlan.banners.planRebuilt', {
            hours: formatNumber(updatedPlan.hours_per_day, locale),
          }),
    });
    // Keep confirmed plan visible while refreshing server pagination metadata cleanly from page 1
    setConfirmedPlanState({ scopeKey, plan: updatedPlan });
    requestGenRef.current += 1;
    setReloadTick((prev) => prev + 1);
  };

  const hasRoadmapTabs = lockedRoadmaps.length > 1;
  const activeTabIndex = lockedRoadmaps.findIndex(
    (rm) => rm.id === effectiveRoadmapId,
  );
  const selectedTabIndex = activeTabIndex >= 0 ? activeTabIndex : 0;
  const activeTabRoadmapId = lockedRoadmaps[selectedTabIndex]?.id ?? '';
  const selectedTabId =
    hasRoadmapTabs && activeTabRoadmapId
      ? `${tabListId}-tab-${activeTabRoadmapId}`
      : undefined;

  const progressPct =
    loadedPlan && loadedPlan.total_days > 0
      ? Math.round((loadedPlan.completed_days / loadedPlan.total_days) * 100)
      : 0;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-col gap-3 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <nav
            aria-label={t('dailyPlan.breadcrumbAria')}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            <Link
              href="/dashboard"
              className="inline-flex items-center leading-none transition-colors hover:text-slate-800 dark:hover:text-slate-200"
            >
              {t('nav.dashboard')}
            </Link>
            <ChevronRightIcon className="block h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="inline-flex items-center leading-none text-slate-700 dark:text-slate-200">
              {t('nav.dailyPlan')}
            </span>
          </nav>
          <h1 className="mt-1.5 text-heading-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {t('nav.dailyPlan')}
          </h1>
          <p className="mt-1 w-full max-w-xl text-pretty text-body-sm text-slate-600 dark:text-slate-400">
            {t('dailyPlan.subtitle')}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:items-center">
          {loadedPlan && (
            <Button
              type="button"
              variant="secondary"
              disabled={!dailyPlanEnabled || loadingMore}
              onClick={() => setModalMode('rebuild')}
              className="w-full shrink-0 justify-center whitespace-nowrap border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"
            >
              <RefreshCwIcon className="block h-4 w-4 shrink-0" />
              <span>{t('dailyPlan.rebuildPlan')}</span>
            </Button>
          )}
          <Link href="/today" className={primaryLinkClass}>
            <BookOpenIcon className="block h-4 w-4 shrink-0" />
            <span>{t('dailyPlan.todaysLearning')}</span>
          </Link>
        </div>
      </header>

      {hasRoadmapTabs && (
        <SegmentedTabs
          label={t('nav.roadmaps')}
          ariaLabel={t('dailyPlan.roadmapTabsAria')}
          idPrefix={tabListId}
          panelId={`${tabListId}-panel`}
          activeId={activeTabRoadmapId}
          disabled={loadingMore || switchingFocus || modalMode !== null}
          onChange={handleSelectRoadmap}
          items={lockedRoadmaps.map((rm) => ({
            id: rm.id,
            label: rm.role_name,
            badge: rm.is_focus ? (
              <span className="inline-flex shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold leading-none text-teal-700 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                {t('dailyPlan.focusBadge')}
              </span>
            ) : undefined,
          }))}
        />
      )}

      {!dailyPlanEnabled && (
        <Alert
          variant="info"
          role="status"
          title={t('dailyPlan.disabledAlert.title')}
        >
          {t('dailyPlan.disabledAlert.body')}
        </Alert>
      )}

      {banner && (
        <div
          data-testid="daily-plan-success-banner"
          className="relative overflow-hidden rounded-lg"
        >
          <style>{BANNER_PROGRESS_KEYFRAMES_CSS}</style>
          <Alert
            variant="success"
            role="status"
            className="pr-12 pb-[18px]"
          >
            {banner.message}
          </Alert>
          <IconButton
            aria-label={t('dailyPlan.dismissBannerAria')}
            onClick={() => setBanner(null)}
            className="absolute right-1.5 top-1/2 -translate-y-1/2"
          >
            <CloseIcon className="block h-4 w-4 shrink-0" />
          </IconButton>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] w-full bg-emerald-500/15 dark:bg-teal-400/15"
          >
            <div
              key={banner.id}
              data-testid="daily-plan-banner-progress"
              className="agy-plan-banner-bar h-full w-full origin-left bg-emerald-500 dark:bg-teal-400 motion-reduce:[animation:none]"
              style={
                {
                  '--banner-duration': `${BANNER_AUTO_DISMISS_MS}ms`,
                } as CSSProperties
              }
            />
          </div>
        </div>
      )}

      <div
        id={hasRoadmapTabs ? `${tabListId}-panel` : undefined}
        role={hasRoadmapTabs ? 'tabpanel' : undefined}
        aria-labelledby={selectedTabId}
      >
        {isLoading && (
          <section
            aria-busy="true"
            aria-label={t('dailyPlan.loadingAria')}
            className="flex flex-col gap-3"
          >
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="h-4 w-1/4 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none" />
                <div className="mt-3 h-4 w-2/3 rounded bg-skeleton-base motion-safe:animate-pulse motion-reduce:animate-none" />
              </div>
            ))}
          </section>
        )}

        {!isLoading && !loadedPlan && loadError && (
          <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <Alert
              variant={
                loadError.tone === 'warning'
                  ? 'warning'
                  : 'error_retryable'
              }
              role="alert"
            >
              {loadError.message}
            </Alert>
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReloadTick((prev) => prev + 1)}
                className="w-full justify-center sm:w-auto"
              >
                <RefreshCwIcon className="block h-4 w-4 shrink-0" />
                <span>{t('dailyPlan.tryAgain')}</span>
              </Button>
            </div>
          </section>
        )}

        {!isLoading && activeState?.status === 'missing' && (
          <section className="flex flex-col items-start gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300">
              <CalendarDaysIcon className="block h-6 w-6 shrink-0" />
            </span>

            {activeState.code === 'NO_FOCUS_ROADMAP' ? (
              <>
                <div className="space-y-1.5">
                  <h2 className="text-heading-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t('dailyPlan.noFocusRoadmap.title')}
                  </h2>
                  <p className="max-w-2xl text-body-sm text-slate-600 dark:text-slate-400">
                    {t('dailyPlan.noFocusRoadmap.body')}
                  </p>
                </div>
                <Link href="/roadmaps" className={primaryLinkClass}>
                  <CompassIcon className="block h-4 w-4 shrink-0" />
                  <span>{t('dailyPlan.noFocusRoadmap.openRoadmaps')}</span>
                </Link>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <h2 className="text-heading-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t('dailyPlan.noDailyPlan.title')}
                  </h2>
                  <p className="max-w-2xl text-body-sm text-slate-600 dark:text-slate-400">
                    {t('dailyPlan.noDailyPlan.body')}
                  </p>
                </div>
                {activeMetadataError && !effectiveRoadmapId && (
                  <div className="flex w-full flex-col gap-2.5">
                    <Alert
                      variant={
                        activeMetadataError.tone === 'warning'
                          ? 'warning'
                          : 'error_retryable'
                      }
                      role="alert"
                      title={t('dailyPlan.metadataError.title')}
                    >
                      {t('dailyPlan.metadataError.bodyWithMessage', {
                        message: activeMetadataError.message,
                      })}
                    </Alert>
                    <div>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          setMetadataReloadTick((prev) => prev + 1)
                        }
                        className="w-full shrink-0 justify-center whitespace-nowrap border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"
                      >
                        <RefreshCwIcon className="block h-4 w-4 shrink-0" />
                        <span>{t('dailyPlan.metadataError.retryCta')}</span>
                      </Button>
                    </div>
                  </div>
                )}
                <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!dailyPlanEnabled || !effectiveRoadmapId}
                    onClick={() => setModalMode('create')}
                    className="w-full justify-center sm:w-auto"
                  >
                    <ClockIcon className="block h-4 w-4 shrink-0" />
                    <span>{t('dailyPlan.noDailyPlan.createCta')}</span>
                  </Button>
                  <Link href="/roadmaps" className={secondaryLinkClass}>
                    <span>{t('dailyPlan.noDailyPlan.backToRoadmaps')}</span>
                  </Link>
                </div>
              </>
            )}
          </section>
        )}

        {!isLoading && loadedPlan && (
          <div className="flex flex-col gap-5">
            {refreshError && (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <Alert
                  variant="warning"
                  role="alert"
                  className="flex-1"
                  title={t('dailyPlan.refreshError.title')}
                >
                  {t('dailyPlan.refreshError.bodyWithMessage', {
                    message: refreshError.message,
                  })}
                </Alert>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setReloadTick((prev) => prev + 1)}
                  className="w-full shrink-0 justify-center whitespace-nowrap border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"
                >
                  <RefreshCwIcon className="block h-4 w-4 shrink-0" />
                  <span>{t('dailyPlan.refreshError.retryCta')}</span>
                </Button>
              </div>
            )}
            {/* Summary Strip */}
            <section
              aria-label={t('dailyPlan.summary.sectionAria')}
              className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs sm:grid-cols-3 sm:gap-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium leading-none text-slate-500 dark:text-slate-400">
                  {t('dailyPlan.summary.dailyPace')}
                </span>
                <div className="inline-flex min-h-6 items-center gap-1.5 font-mono text-lg font-semibold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                  <ClockIcon className="block h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span>
                    {t('dailyPlan.summary.hoursPerDay', {
                      hours: formatNumber(loadedPlan.hours_per_day, locale),
                    })}
                  </span>
                </div>
                <span className="text-caption leading-snug text-slate-500 dark:text-slate-400">
                  {(activeFocusOverrideId !== null
                    ? loadedPlan.roadmap_id === activeFocusOverrideId
                    : loadedPlan.is_focus)
                    ? t('dailyPlan.summary.roadmapVersionFocused', {
                        version: formatNumber(
                          loadedPlan.roadmap_version_no,
                          locale,
                        ),
                      })
                    : t('dailyPlan.summary.roadmapVersion', {
                        version: formatNumber(
                          loadedPlan.roadmap_version_no,
                          locale,
                        ),
                      })}
                </span>
              </div>

              <div className="flex flex-col gap-1.5 sm:items-center sm:text-center">
                <span className="text-xs font-medium leading-none text-slate-500 dark:text-slate-400">
                  {t('dailyPlan.summary.sequentialProgress')}
                </span>
                <p className="inline-flex min-h-6 items-center font-mono text-lg font-semibold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                  {t('dailyPlan.summary.daysProgress', {
                    completed: formatNumber(loadedPlan.completed_days, locale),
                    total: formatNumber(loadedPlan.total_days, locale),
                  })}
                </p>
                <div className="flex min-h-[1.125rem] w-full items-center sm:mx-auto sm:max-w-[14rem]">
                  <div
                    role="progressbar"
                    aria-label={t('dailyPlan.summary.progressAria')}
                    aria-valuenow={progressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                  >
                    <div
                      className="h-full rounded-full bg-teal-600 transition-all duration-300 dark:bg-teal-400"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 sm:items-end sm:text-right">
                <span className="text-xs font-medium leading-none text-slate-500 dark:text-slate-400">
                  {t('dailyPlan.summary.currentDay')}
                </span>
                <p className="inline-flex min-h-6 items-center font-mono text-lg font-semibold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                  {loadedPlan.next_incomplete_day_no !== null
                    ? t('dailyPlan.summary.dayNumber', {
                        dayNo: formatNumber(
                          loadedPlan.next_incomplete_day_no,
                          locale,
                        ),
                      })
                    : t('dailyPlan.summary.allDaysComplete')}
                </p>
                <span className="text-caption leading-snug text-slate-500 dark:text-slate-400">
                  {(activeFocusOverrideId !== null
                    ? loadedPlan.roadmap_id === activeFocusOverrideId
                    : loadedPlan.is_focus)
                    ? t('dailyPlan.summary.drivesToday')
                    : t('dailyPlan.summary.nonFocusPlan')}
                </span>
              </div>
            </section>

            {focusError && (
              <Alert variant="error_retryable" role="alert">
                {focusError.message}
              </Alert>
            )}

            {/* Sequential Timeline */}
            <section
              aria-label={t('dailyPlan.timelineAria')}
              className="flex flex-col gap-3"
            >
              {days.map((day) => {
                const isNextDay =
                  loadedPlan.next_incomplete_day_no === day.day_no;
                const isPlanFocus =
                  activeFocusOverrideId !== null
                    ? loadedPlan.roadmap_id === activeFocusOverrideId
                    : loadedPlan.is_focus;
                return (
                  <DailyTaskCard
                    key={day.day_no}
                    dayNo={day.day_no}
                    status={day.status}
                    topics={day.topics}
                    isActiveDay={isNextDay}
                    isFocusRoadmap={isPlanFocus}
                    action={
                      isNextDay && isPlanFocus ? (
                        <Link href="/today" className={primaryLinkClass}>
                          <BookOpenIcon className="block h-4 w-4 shrink-0" />
                          <span>
                            {t('dailyPlan.actions.studyDay', {
                              dayNo: formatNumber(day.day_no, locale),
                            })}
                          </span>
                        </Link>
                      ) : isNextDay && !isPlanFocus ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          loading={switchingFocus}
                          loadingText={t('dailyPlan.actions.switchingFocus')}
                          disabled={
                            switchingFocus || loadingMore || modalMode !== null
                          }
                          onClick={() =>
                            void handleSetFocusToStudy(loadedPlan.roadmap_id)
                          }
                          className="inline-flex h-10 min-h-11 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent bg-teal-600 px-4 text-sm font-medium leading-none text-white shadow-sm transition-colors hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 sm:w-auto"
                        >
                          <CompassIcon className="block h-4 w-4 shrink-0" />
                          <span>{t('dailyPlan.actions.setAsFocusToStudy')}</span>
                        </Button>
                      ) : day.status === 'completed' ? (
                        <Link href="/progress" className={secondaryLinkClass}>
                          <TargetIcon className="block h-4 w-4 shrink-0" />
                          <span>{t('dailyPlan.actions.viewMastery')}</span>
                        </Link>
                      ) : undefined
                    }
                  />
                );
              })}
            </section>

            {loadMoreError && (
              <Alert variant="error_retryable" role="alert">
                {loadMoreError.message}
              </Alert>
            )}

            {nextCursor && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  loading={loadingMore}
                  loadingText={t('dailyPlan.actions.loadingMoreDays')}
                  disabled={loadingMore || switchingFocus || modalMode !== null}
                  onClick={() => void handleLoadMore()}
                  className="w-full justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"
                >
                  <span>{t('dailyPlan.actions.loadMoreDays')}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {modalMode !== null && effectiveRoadmapId && (
        <HoursPromptModal
          open={modalMode !== null}
          mode={modalMode}
          accessToken={accessToken}
          roadmapId={effectiveRoadmapId}
          roadmapTitle={activeRoadmapMeta?.role_name}
          planId={loadedPlan?.plan_id}
          initialHours={
            modalMode === 'rebuild'
              ? loadedPlan?.hours_per_day ?? preferredDailyHours
              : preferredDailyHours
          }
          onClose={() => setModalMode(null)}
          onSuccess={handleModalSuccess}
        />
      )}
    </main>
  );
}
