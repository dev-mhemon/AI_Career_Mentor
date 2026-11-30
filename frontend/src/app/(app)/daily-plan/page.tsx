import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/api/client';
import { logoutAction } from '@/lib/auth/actions';
import { getAuthenticatedShellUser } from '@/lib/auth/shell-user';
import { getAppSessionStateResult } from '@/lib/auth/user';
import { getServerTranslations } from '@/lib/i18n/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { DailyPlanView } from '@/components/learning/daily-plan-view';
import { Alert } from '@/components/ui/alert';
import { AppShellSync } from '@/components/ui/app-shell-context';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

const primaryLinkClass =
  'inline-flex h-10 min-h-11 items-center justify-center rounded-md bg-action-primary-background px-5 text-label-lg font-medium leading-none text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active';

interface DailyPlanPageProps {
  searchParams?: Promise<{ roadmap_id?: string | string[] }>;
}

/**
 * Daily Plan Timeline (`/daily-plan`, Screen 16): sequential Day 1..N schedule,
 * locked roadmap switching, cursor pagination, and future-day hours rebuild.
 */
export default async function DailyPlanPage({
  searchParams,
}: DailyPlanPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const rawRoadmapId = resolvedSearchParams?.roadmap_id;
  const candidateRoadmapId = Array.isArray(rawRoadmapId)
    ? rawRoadmapId[0]
    : rawRoadmapId;
  const initialRoadmapId =
    candidateRoadmapId && candidateRoadmapId.trim().length > 0
      ? candidateRoadmapId.trim()
      : undefined;
  const retryHref = initialRoadmapId
    ? `/daily-plan?roadmap_id=${encodeURIComponent(initialRoadmapId)}`
    : '/daily-plan';

  const [{ t }, result] = await Promise.all([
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
                {t('dailyPlan.transientError.title')}
              </h1>
              <Alert variant="error_retryable" role="alert">
                {t('dailyPlan.transientError.body')}
              </Alert>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href={retryHref} className={primaryLinkClass}>
                  {t('dailyPlan.transientError.tryAgain')}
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
  if (state.user.status === 'suspended') {
    redirect('/settings');
  }

  const supabase = await createSupabaseServerClient({ readOnly: true });
  const sessionRes = await supabase.auth.getSession();
  const accessToken = sessionRes?.data?.session?.access_token;
  if (!accessToken) {
    redirect('/login');
  }

  const [shellUser, preferredDailyHours] = await Promise.all([
    getAuthenticatedShellUser(state.user),
    getProfile(accessToken)
      .then((profile) => profile.preferred_daily_hours)
      .catch(() => null),
  ]);

  const dailyPlanEnabled = state.effective_access.daily_plan ?? true;

  return (
    <>
      <AppShellSync
        variant={state.user.role === 'ADMIN' ? 'admin' : 'authenticated'}
        user={shellUser}
      />
      <DailyPlanView
        key={initialRoadmapId ?? 'focus'}
        accessToken={accessToken}
        initialRoadmapId={initialRoadmapId}
        dailyPlanEnabled={dailyPlanEnabled}
        preferredDailyHours={preferredDailyHours}
      />
    </>
  );
}
