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
 * Brand header + responsive top-right ThemeToggle & LanguageSwitcher + elevated card on a subtle canvas.
 */
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = await getServerTranslations();

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center bg-surface-canvas px-4 py-8 sm:py-12">
      <div className="mb-4 flex w-full max-w-6xl items-center justify-end gap-2.5 sm:absolute sm:top-4 sm:right-6 sm:mb-0">
        <ThemeToggle />
        <LanguageSwitcher />
      </div>
      <div className="flex w-full flex-col gap-6" style={{ maxWidth: "var(--size-form-max)" }}>
        <header className="flex flex-col items-center gap-1.5 text-center">
          <Link
            href="/"
            className="group flex flex-col items-center gap-2 rounded-md px-3 py-1 transition-opacity hover:opacity-90"
          >
            <span
              aria-hidden="true"
              className="flex h-12 w-12 items-center justify-center rounded-lg bg-action-primary-background text-action-primary-foreground shadow-md"
            >
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3 2 8l10 5 10-5-10-5z" />
                <path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5" />
              </svg>
            </span>
            <span className="text-heading-md text-text-primary transition-colors group-hover:text-text-brand">
              {t("common.brandName")}
            </span>
          </Link>
          <p className="text-body-sm text-text-secondary">
            {t("auth.layout.tagline")}
          </p>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="rounded-xl border border-border-default bg-surface-raised p-6 shadow-md outline-none focus:outline-none focus-visible:outline-none sm:p-8"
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
  );
}
