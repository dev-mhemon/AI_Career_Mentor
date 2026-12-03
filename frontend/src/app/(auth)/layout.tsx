import type { Metadata } from "next";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getServerTranslations } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "AI Career Mentor",
  description:
    "Your personal AI-powered career mentor for personalized guidance and structured learning.",
};

/**
 * Layout for auth routes (/login, /register, /verify, /forgot-password, /reset-password).
 * Horizontal top header (brand on left, ThemeToggle & LanguageSwitcher on right) + unchanged centered auth card.
 */
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = await getServerTranslations();

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-surface-canvas text-text-primary">
      <header className="sticky top-0 z-20 border-b border-border-subtle bg-surface-default/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="group flex min-w-0 items-center gap-2 rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:gap-3"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-action-primary-background text-action-primary-foreground shadow-xs transition-opacity duration-(--duration-fast) ease-standard group-hover:opacity-90"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3 2 8l10 5 10-5-10-5z" />
                <path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5" />
              </svg>
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold tracking-tight text-text-primary transition-colors group-hover:text-text-brand sm:text-heading-sm">
                {t("common.brandName")}
              </span>
              <span className="hidden truncate text-caption text-text-secondary sm:block">
                {t("auth.layout.tagline")}
              </span>
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <ThemeToggle />
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center px-2 py-8 sm:px-4 sm:py-12">
        <div className="flex w-full flex-col gap-6" style={{ maxWidth: "var(--size-form-max)" }}>
          <main
            id="main-content"
            tabIndex={-1}
            className="rounded-xl border border-border-default bg-surface-raised px-3 py-6 shadow-md outline-none focus:outline-none focus-visible:outline-none sm:p-8"
          >
            {children}
          </main>
          <footer className="text-center text-caption text-text-secondary">
            <Link
              href="/privacy-policy"
              className="inline-flex min-h-11 items-center px-2 text-text-link underline underline-offset-4 hover:text-text-link-hover"
            >
              {t("footer.privacyPolicy")}
            </Link>
          </footer>
        </div>
      </div>
    </div>
  );
}
