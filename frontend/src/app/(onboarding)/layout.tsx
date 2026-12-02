import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { requireFastSessionShell } from '@/lib/auth/shell-user';
import { getServerTranslations } from '@/lib/i18n/server';

function BrandBadgeIcon() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable={false}
    >
      <path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9L12 2.5Z" />
      <path d="M12 7v10" />
      <path d="m7.5 10.5 4.5-3.5 4.5 3.5" />
      <circle cx="12" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Distraction-free layout for the sibling `(onboarding)` route group.
 * Guards access with the shared fast cookie session check, rendering only a
 * minimal brand bar, the interactive LanguageSwitcher, and a clean "Go to Dashboard" escape link (no AppShell or Sidebar).
 */
export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [fastSession, { t }] = await Promise.all([
    requireFastSessionShell(),
    getServerTranslations(),
  ]);
  if (fastSession.isAdmin) {
    redirect('/admin');
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-canvas text-text-primary">
      <header className="sticky top-0 z-20 border-b border-border-subtle bg-surface-default/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 w-full max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 sm:flex-nowrap sm:px-6">
          <Link
            href="/dashboard"
            className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:gap-2.5"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-teal-500 text-white shadow-xs">
              <BrandBadgeIcon />
            </span>
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-text-primary">
              {t('common.brandName')}
            </span>
          </Link>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:shrink-0 sm:flex-nowrap sm:gap-2.5">
            <ThemeToggle />
            <LanguageSwitcher />
            <Link
              href="/dashboard"
              className="inline-flex min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-border-default bg-surface-default px-3 py-2 text-label-md font-medium text-text-primary transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:px-3.5"
            >
              {t('onboarding.layout.goToDashboard')}
            </Link>
          </div>
        </div>
      </header>

      <div
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col outline-none focus:outline-none focus-visible:outline-none"
      >
        {children}
      </div>
    </div>
  );
}
