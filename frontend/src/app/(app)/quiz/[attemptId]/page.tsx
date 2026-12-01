import Link from 'next/link';
import { redirect } from 'next/navigation';
import { logoutAction } from '@/lib/auth/actions';
import { getAuthenticatedShellUser } from '@/lib/auth/shell-user';
import { getAppSessionStateResult } from '@/lib/auth/user';
import { getServerTranslations } from '@/lib/i18n/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { QuizSessionView } from '@/components/quiz/quiz-session-view';
import { Alert } from '@/components/ui/alert';
import { AppShellSync } from '@/components/ui/app-shell-context';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

const primaryLinkClass =
  'inline-flex h-10 min-h-11 items-center justify-center rounded-md bg-action-primary-background px-5 text-label-lg font-medium leading-none text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active';

export interface QuizAttemptPageProps {
  params: Promise<{ attemptId: string }>;
}

/**
 * Practice Quiz Session & Feedback page (`/quiz/[attemptId]`, Screen 18).
 */
export default async function QuizAttemptPage({
  params,
}: QuizAttemptPageProps) {
  const { attemptId } = await params;
  const result = await getAppSessionStateResult();

  if (result.status === 'unauthenticated') {
    redirect('/login');
  }

  if (result.status === 'transient_error') {
    const { t } = await getServerTranslations();
    return (
      <>
        <AppShellSync disabled />
        <div className="flex flex-1 flex-col bg-surface-canvas px-4 py-12 text-text-primary">
          <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center">
            <div className="flex flex-col gap-5 rounded-xl border border-border-default bg-surface-raised p-6 shadow-md sm:p-8">
              <h1 className="text-heading-lg text-text-primary">
                {t('quiz.page.serviceUnavailableTitle')}
              </h1>
              <Alert variant="error_retryable" role="alert">
                {t('quiz.page.serviceUnavailableMessage')}
              </Alert>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={`/quiz/${encodeURIComponent(attemptId)}`}
                  className={primaryLinkClass}
                >
                  {t('quiz.page.tryAgain')}
                </Link>
                <form action={logoutAction}>
                  <Button type="submit" variant="secondary" size="md">
                    {t('quiz.page.signOut')}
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

  const shellUser = await getAuthenticatedShellUser(state.user);
  const quizPracticeEnabled = state.effective_access.quiz_practice ?? true;
  const aiPracticeReviewEnabled =
    state.effective_access.ai_practice_review ?? true;

  return (
    <>
      <AppShellSync
        variant={state.user.role === 'ADMIN' ? 'admin' : 'authenticated'}
        user={shellUser}
      />
      <QuizSessionView
        key={attemptId}
        accessToken={accessToken}
        attemptId={attemptId}
        quizPracticeEnabled={quizPracticeEnabled}
        aiPracticeReviewEnabled={aiPracticeReviewEnabled}
      />
    </>
  );
}
