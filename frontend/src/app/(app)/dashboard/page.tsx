import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  getProgress,
  getToday,
  listCareerGoals,
  listRoadmaps,
  type CareerGoalResponse,
  type ProgressResponseDTO,
  type RoadmapSummaryDTO,
  type TodayResponseDTO,
} from '@/lib/api/client';
import { logoutAction } from '@/lib/auth/actions';
import { getAppSessionStateResult } from '@/lib/auth/user';
import { getUserDisplayName } from '@/lib/auth/user-display';
import { resolveWorkspaceProfile } from '@/lib/auth/workspace-profile';
import { formatNumber } from '@/lib/i18n';
import { getServerTranslations } from '@/lib/i18n/server';
import { computeProfileCompletion } from '@/lib/onboarding/completion';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { DashboardLearningSection } from '@/components/learning/dashboard-learning-section';
import { DashboardTechUpdatesPreview } from '@/components/tech-updates/dashboard-tech-updates-preview';
import { Alert } from '@/components/ui/alert';
import { AppShellSync } from '@/components/ui/app-shell-context';
import { Button } from '@/components/ui/button';
import {
  BookOpenIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  CompassIcon,
  GlobeIcon,
  SparklesIcon,
  UserCheckIcon,
} from '@/components/ui/icons';

export const dynamic = 'force-dynamic';

const MAX_GOAL_PAGES = 20;

interface DashboardAsyncData {
  accessToken: string | null;
  goals: CareerGoalResponse[] | null;
  today: TodayResponseDTO | null;
  todayLoadError: boolean;
  roadmaps: RoadmapSummaryDTO[];
  progress: ProgressResponseDTO | null;
}

async function loadDashboardAsyncData(): Promise<DashboardAsyncData> {
  try {
    const supabase = await createSupabaseServerClient({ readOnly: true });
    if (typeof supabase.auth.getSession !== 'function') {
      return {
        accessToken: null,
        goals: null,
        today: null,
        todayLoadError: false,
        roadmaps: [],
        progress: null,
      };
    }
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const accessToken = session?.access_token ?? null;
    if (!accessToken) {
      return {
        accessToken: null,
        goals: null,
        today: null,
        todayLoadError: false,
        roadmaps: [],
        progress: null,
      };
    }

    const loadGoals = async (): Promise<CareerGoalResponse[] | null> => {
      try {
        const allItems: CareerGoalResponse[] = [];
        let cursor: string | undefined;
        const seenCursors = new Set<string>();
        for (let page = 0; page < MAX_GOAL_PAGES; page += 1) {
          const res = await listCareerGoals(
            accessToken,
            cursor ? { limit: 100, cursor } : { limit: 100 },
          );
          allItems.push(...res.items);
          const nextCursor = res.meta?.next_cursor;
          if (!nextCursor || seenCursors.has(nextCursor)) {
            break;
          }
          seenCursors.add(nextCursor);
          cursor = nextCursor;
        }
        return allItems.filter((g) => g.status !== 'discontinued');
      } catch {
        return null;
      }
    };

    const loadToday = async (): Promise<{
      today: TodayResponseDTO | null;
      failed: boolean;
    }> => {
      try {
        const data = await getToday(accessToken);
        return { today: data, failed: false };
      } catch {
        return { today: null, failed: true };
      }
    };

    // Fetch active statuses explicitly so 10+ archived roadmaps can never push active roadmaps off dashboard
    const loadActiveRoadmaps = async (): Promise<RoadmapSummaryDTO[]> => {
      const [lockedRes, draftRes] = await Promise.all([
        listRoadmaps(accessToken, { status: 'locked', limit: 10 })
          .then((res) => res.items)
          .catch(() => [] as RoadmapSummaryDTO[]),
        listRoadmaps(accessToken, { status: 'draft', limit: 10 })
          .then((res) => res.items)
          .catch(() => [] as RoadmapSummaryDTO[]),
      ]);
      const byId = new Map<string, RoadmapSummaryDTO>();
      for (const rm of [...lockedRes, ...draftRes]) {
        if (rm.status !== 'archived' && !byId.has(rm.id)) {
          byId.set(rm.id, rm);
        }
      }
      return Array.from(byId.values());
    };

    const loadProgress = async (): Promise<ProgressResponseDTO | null> => {
      try {
        const res = await getProgress(accessToken, { limit: 50 });
        return res.progress;
      } catch {
        return null;
      }
    };

    const [goals, todayOutcome, roadmapsRes, progressRes] = await Promise.all([
      loadGoals(),
      loadToday(),
      loadActiveRoadmaps(),
      loadProgress(),
    ]);

    return {
      accessToken,
      goals,
      today: todayOutcome.today,
      todayLoadError: todayOutcome.failed,
      roadmaps: roadmapsRes,
      progress: progressRes,
    };
  } catch {
    return {
      accessToken: null,
      goals: null,
      today: null,
      todayLoadError: false,
      roadmaps: [],
      progress: null,
    };
  }
}

const primaryLinkClass =
  'inline-flex h-10 min-h-11 items-center justify-center gap-2 rounded-lg bg-action-primary-background px-5 text-label-lg font-medium text-action-primary-foreground shadow-xs transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active';

function StatusBadge({
  ready,
  readyLabel,
  pendingLabel,
}: {
  ready: boolean;
  readyLabel: string;
  pendingLabel: string;
}) {
  return (
    <span
      className={
        ready
          ? 'inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300'
          : 'inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
      }
    >
      {ready && <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />}
      <span>{ready ? readyLabel : pendingLabel}</span>
    </span>
  );
}

/**
 * Dashboard page — Bilingual SaaS workspace overview synced with live
 * EP-A13 session state, EP-P01 profile data, and Supabase user metadata.
 */
export default async function DashboardPage() {
  const [{ locale, messages, t }, result] = await Promise.all([
    getServerTranslations(),
    getAppSessionStateResult(),
  ]);

  if (result.status === 'unauthenticated') {
    redirect('/login');
  }

  if (result.status === 'transient_error') {
    return (
      <>
        <AppShellSync disabled />
        <div className="flex flex-1 flex-col bg-surface-canvas px-4 py-12 text-text-primary">
          <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center">
            <div className="flex flex-col gap-5 rounded-xl border border-border-default bg-surface-raised p-6 shadow-md sm:p-8">
              <h1 className="text-heading-lg text-text-primary">
                {t('dashboard.transientError.title')}
              </h1>
              <Alert variant="error_retryable" role="alert">
                {t('dashboard.transientError.body')}
              </Alert>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/dashboard" className={primaryLinkClass}>
                  {t('dashboard.transientError.tryAgain')}
                </Link>
                <form action={logoutAction}>
                  <Button type="submit" variant="secondary" size="md">
                    {t('nav.signOut')}
                  </Button>
                </form>
              </div>
            </div>
          </main>
        </div>
      </>
    );
  }

  const state = result.data;
  const [workspace, asyncData] = await Promise.all([
    resolveWorkspaceProfile(state),
    state.user.status === 'suspended'
      ? Promise.resolve<DashboardAsyncData>({
          accessToken: null,
          goals: null,
          today: null,
          todayLoadError: false,
          roadmaps: [],
          progress: null,
        })
      : loadDashboardAsyncData(),
  ]);
  const loadedGoals = asyncData.goals;

  if (workspace.unauthorized) {
    redirect('/login');
  }

  const { user, effective_access } = state;

  if (workspace.isSuspended) {
    return (
      <>
        <AppShellSync disabled />
        <div className="flex flex-1 flex-col bg-surface-canvas px-4 py-12 text-text-primary">
          <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center">
            <div className="flex flex-col gap-5 rounded-xl border border-feedback-warning-border bg-surface-raised p-6 shadow-md sm:p-8">
              <h1 className="text-heading-lg text-text-primary">
                {t('dashboard.suspended.title')}
              </h1>
              <p className="text-body-sm text-text-secondary">
                {t('dashboard.suspended.body')}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/settings" className={primaryLinkClass}>
                  {t('nav.accountSettings')}
                </Link>
                <form action={logoutAction}>
                  <Button type="submit" variant="secondary" size="md">
                    {t('nav.signOut')}
                  </Button>
                </form>
              </div>
            </div>
          </main>
        </div>
      </>
    );
  }

  const welcomeName = getUserDisplayName(
    {
      fullName: workspace.fullName,
      email: workspace.displayedEmail,
      phone: workspace.displayedPhone,
    },
    locale,
    messages,
  );

  const fallbackGoals =
    loadedGoals !== null
      ? loadedGoals
      : workspace.isProfileComplete &&
          (workspace.mergedProfileForForm?.active_career_goal_ids?.length ?? 0) > 0
        ? [{ status: 'confirmed' as const }]
        : [];

  const completion = computeProfileCompletion(
    workspace.mergedProfileForForm,
    fallbackGoals,
    workspace.fullName,
  );
  const isComplete = completion.isComplete;

  const dailyHours = workspace.preferredDailyHours;
  const weeklyHours =
    dailyHours !== null ? Number((dailyHours * 7).toFixed(1)) : null;
  const experienceLabel =
    workspace.experienceLevel === 'beginner'
      ? t('dashboard.experienceLevels.beginner')
      : workspace.experienceLevel === 'junior'
        ? t('dashboard.experienceLevels.junior')
        : workspace.experienceLevel === 'mid'
          ? t('dashboard.experienceLevels.mid')
          : workspace.experienceLevel === 'senior'
            ? t('dashboard.experienceLevels.senior')
            : t('dashboard.experienceLevels.notSet');

  const moduleCards = [
    {
      id: 'roadmap',
      title: t('dashboard.modules.roadmap.title'),
      description: t('dashboard.modules.roadmap.description'),
      icon: CompassIcon,
      ready:
        isComplete &&
        (effective_access.roadmap_generator ??
          effective_access.roadmap_generation ??
          true),
      primaryHref: '/profile',
      primaryLabel: t('dashboard.modules.roadmap.primaryLabel'),
      secondaryHref: '/career-profile',
      secondaryLabel: t('dashboard.modules.roadmap.secondaryLabel'),
    },
    {
      id: 'dailyPractice',
      title: t('dashboard.modules.dailyPractice.title'),
      description: t('dashboard.modules.dailyPractice.description'),
      icon: BookOpenIcon,
      ready:
        isComplete &&
        (effective_access.daily_plan ?? effective_access.quiz_practice ?? true),
      primaryHref: '/career-profile',
      primaryLabel: t('dashboard.modules.dailyPractice.primaryLabel'),
      secondaryHref: '/career-profile',
      secondaryLabel: t('dashboard.modules.dailyPractice.secondaryLabel'),
    },
    {
      id: 'aiMentor',
      title: t('dashboard.modules.aiMentor.title'),
      description: t('dashboard.modules.aiMentor.description'),
      icon: SparklesIcon,
      ready: isComplete && (effective_access.ai_mentor ?? true),
      primaryHref: '/mentor',
      primaryLabel: t('dashboard.modules.aiMentor.primaryLabel'),
      secondaryHref: '/settings',
      secondaryLabel: t('nav.accountSettings'),
    },
  ];

  return (
    <>
      <AppShellSync
        variant={user.role === 'ADMIN' ? 'admin' : 'authenticated'}
        user={{
          fullName: workspace.fullName,
          currentRole: workspace.currentRole,
          email: workspace.displayedEmail,
          phone: workspace.displayedPhone,
        }}
      />

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Top Page Header & Breadcrumb Row */}
        <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <nav
              aria-label={t('dashboard.breadcrumbAria')}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              <Link
                href="/dashboard"
                className="transition-colors hover:text-slate-800 dark:hover:text-slate-200"
              >
                {t('common.brandName')}
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="text-slate-700 dark:text-slate-200">
                {t('nav.dashboard')}
              </span>
            </nav>
            <h1 className="mt-1.5 text-heading-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {t('nav.dashboard')}
            </h1>
          </div>
        </div>

        {/* Incomplete Profile Setup Banner (only shown when < 100%) */}
        {completion.percentage < 100 && (
          <section
            aria-label={t('dashboard.profileBanner.sectionAria')}
            className="flex flex-col gap-4 rounded-xl border border-teal-200/90 bg-teal-50/70 p-5 shadow-xs dark:border-teal-500/30 dark:bg-teal-950/30 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('dashboard.profileBanner.title', {
                    percentage: formatNumber(completion.percentage, locale),
                  })}
                </p>
                <span className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-300">
                  {t('dashboard.profileBanner.stepsCount', {
                    completed: formatNumber(completion.completedCount, locale),
                    total: formatNumber(5, locale),
                  })}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t('dashboard.profileBanner.progressAria')}
                aria-valuenow={completion.percentage}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-teal-200/70 dark:bg-teal-900/60"
              >
                <div
                  className="h-full rounded-full bg-teal-600 transition-all duration-300 dark:bg-teal-400"
                  style={{ width: `${completion.percentage}%` }}
                />
              </div>
            </div>
            <Link href="/onboarding" className={primaryLinkClass}>
              {t('dashboard.profileBanner.continueSetup')}
            </Link>
          </section>
        )}

        {/* Row 1: Welcome & KPI Summary Cards */}
        <section
          aria-label={t('dashboard.kpi.sectionAria')}
          className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4"
        >
          {/* Welcome Card */}
          <article className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                {t('dashboard.kpi.welcome.overline')}
              </p>
              <h2 className="mt-1 truncate text-lg font-semibold text-slate-900 dark:text-slate-100">
                {welcomeName}!
              </h2>
              <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">
                {workspace.currentRole ?? t('dashboard.kpi.welcome.roleNotSet')}
              </p>
            </div>
            <div className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <GlobeIcon className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                <span>
                  {workspace.timezone ??
                    t('dashboard.kpi.welcome.timezoneNotSet')}
                </span>
              </span>
            </div>
          </article>

          {/* Profile Status Card */}
          <article className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t('dashboard.kpi.profileStatus.label')}
                </p>
                <p className="mt-1.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {t('dashboard.kpi.profileStatus.value', {
                    percentage: formatNumber(completion.percentage, locale),
                  })}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300">
                <UserCheckIcon className="h-4 w-4" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <StatusBadge
                ready={isComplete}
                readyLabel={t('dashboard.kpi.profileStatus.readyBadge')}
                pendingLabel={t('dashboard.kpi.profileStatus.pendingBadge')}
              />
              <Link
                href={isComplete ? '/profile' : '/onboarding'}
                className="text-xs font-semibold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300"
              >
                {isComplete
                  ? t('dashboard.kpi.profileStatus.viewProfile')
                  : t('dashboard.kpi.profileStatus.continueSetup')}
              </Link>
            </div>
          </article>

          {/* Daily Study Target Card */}
          <article className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t('dashboard.kpi.studyTarget.label')}
                </p>
                <p className="mt-1.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {dailyHours !== null
                    ? t(
                        dailyHours === 1
                          ? 'dashboard.kpi.studyTarget.hoursPerDaySingular'
                          : 'dashboard.kpi.studyTarget.hoursPerDayPlural',
                        { hours: formatNumber(dailyHours, locale) },
                      )
                    : t('dashboard.kpi.studyTarget.notSet')}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <ClockIcon className="h-4 w-4" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                {weeklyHours !== null
                  ? t('dashboard.kpi.studyTarget.hoursPerWeek', {
                      hours: formatNumber(weeklyHours, locale),
                    })
                  : t('dashboard.kpi.studyTarget.setSchedule')}
              </span>
              <Link
                href="/career-profile#preferences"
                className="font-semibold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300"
              >
                {t('dashboard.kpi.studyTarget.manage')}
              </Link>
            </div>
          </article>

          {/* Experience & Track Card */}
          <article className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t('dashboard.kpi.experience.label')}
                </p>
                <p className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {experienceLabel}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <CompassIcon className="h-4 w-4" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <span className="truncate text-slate-500 dark:text-slate-400">
                {workspace.currentRole ??
                  t('dashboard.kpi.experience.professionNotSet')}
              </span>
              <Link
                href="/profile"
                className="shrink-0 font-semibold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300"
              >
                {t('dashboard.kpi.experience.change')}
              </Link>
            </div>
          </article>
        </section>

        {/* Screen 13 Learning Strip: Today Hero + Active Roadmaps + Skill Mastery */}
        {asyncData.accessToken && (
          <DashboardLearningSection
            accessToken={asyncData.accessToken}
            initialToday={asyncData.today}
            initialTodayError={asyncData.todayLoadError}
            initialRoadmaps={asyncData.roadmaps}
            initialProgress={asyncData.progress}
            dailyPlanEnabled={effective_access.daily_plan ?? true}
            preferredDailyHours={dailyHours}
          />
        )}

        {/* Screen 13 N01 Optional Daily Technology Update Preview (ONLY when effective_access.technology_update === true) */}
        {Boolean(effective_access.technology_update) &&
          asyncData.accessToken && (
            <DashboardTechUpdatesPreview
              accessToken={asyncData.accessToken}
              enabled={Boolean(effective_access.technology_update)}
            />
          )}

        {/* Row 2: Career Intelligence & Learning Modules */}
        <section aria-label={t('dashboard.modules.sectionAria')}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('dashboard.modules.heading')}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {moduleCards.map((mod) => {
              const Icon = mod.icon;
              return (
                <article
                  key={mod.id}
                  className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200/80 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal-500/20 bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300">
                        <Icon className="h-5 w-5" />
                      </span>
                      <StatusBadge
                        ready={mod.ready}
                        readyLabel={t('dashboard.modules.readyBadge')}
                        pendingLabel={t('dashboard.modules.pendingBadge')}
                      />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                      {mod.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      {mod.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-xs font-semibold dark:border-slate-800">
                    <Link
                      href={mod.primaryHref}
                      className="inline-flex items-center gap-1 text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300"
                    >
                      <span>{mod.primaryLabel}</span>
                      <ChevronRightIcon className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={mod.secondaryHref}
                      className="text-slate-500 transition-colors hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      {mod.secondaryLabel}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>
    </>
  );
}
