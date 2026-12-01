import type { Metadata } from "next";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getServerTranslations } from "@/lib/i18n/server";

const PRIVACY_CONTACT_EMAIL =
  process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL?.trim() ||
  "privacy@aicareermentor.app";

export const metadata: Metadata = {
  title: "Privacy Policy | AI Career Mentor",
  description:
    "How AI Career Mentor collects, uses, protects, retains, and deletes personal data, including Facebook Login, Google Sign-In, and user data deletion instructions.",
};

function BrandMark() {
  return (
    <svg
      width={19}
      height={19}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9L12 2.5Z" />
      <path d="M12 7v10" />
      <path d="m7.5 10.5 4.5-3.5 4.5 3.5" />
      <circle cx="12" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default async function PrivacyPolicyPage() {
  const { t } = await getServerTranslations();

  const quickLinks = [
    { href: "#information-we-collect", label: t("privacy.link1") },
    { href: "#how-we-use-information", label: t("privacy.link2") },
    { href: "#third-party-services", label: t("privacy.link3") },
    { href: "#cookies-and-sessions", label: t("privacy.link4") },
    { href: "#data-deletion", label: t("privacy.link5") },
    { href: "#rights-and-contact", label: t("privacy.link6") },
  ] as const;

  return (
    <div className="flex flex-1 flex-col bg-surface-canvas text-text-primary">
      <header className="sticky top-0 z-(--z-header) border-b border-border-subtle bg-surface-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 w-full max-w-4xl items-center justify-between gap-4 px-4 py-2 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2.5 rounded-md px-1 text-heading-sm font-semibold tracking-tight text-text-primary transition-colors duration-(--duration-fast) ease-standard hover:text-text-brand"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary-600 to-accent-600 text-static-white shadow-sm"
            >
              <BrandMark />
            </span>
            <span>{t("common.brandName")}</span>
          </Link>

          <nav
            aria-label={t("privacy.navAria")}
            className="flex shrink-0 items-center gap-2 sm:gap-2.5"
          >
            <ThemeToggle />
            <LanguageSwitcher />
            <Link
              href="/"
              className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 text-label font-medium text-text-secondary transition-colors duration-(--duration-fast) ease-standard hover:bg-action-ghost-background-hover hover:text-text-primary"
            >
              {t("nav.home")}
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-action-primary-background px-4 text-label font-semibold text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active"
            >
              {t("landing.nav.signIn")}
            </Link>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 outline-none focus:outline-none focus-visible:outline-none sm:px-6 sm:py-14 lg:px-8"
      >
        <article className="flex flex-col gap-8">
          <div className="rounded-2xl border border-border-default bg-surface-raised p-6 shadow-sm sm:p-8">
            <span className="text-overline uppercase text-text-brand">
              {t("privacy.overline")}
            </span>
            <h1 className="mt-2 text-heading-xl text-text-primary sm:text-display">
              {t("privacy.title")}
            </h1>
            <p className="mt-2 text-body-sm text-text-secondary">
              {t("privacy.lastUpdatedPrefix")}{" "}
              <time dateTime="2026-11-26">{t("privacy.lastUpdatedDate")}</time>
            </p>
            <p className="mt-4 text-body leading-relaxed text-text-secondary">
              {t("privacy.introPrefix")}{" "}
              <strong className="font-semibold text-text-primary">
                {t("common.brandName")}
              </strong>{" "}
              {t("privacy.introSuffix")}
            </p>

            <nav
              aria-label={t("privacy.sectionsAria")}
              className="mt-6 flex flex-wrap gap-2 border-t border-border-subtle pt-5"
            >
              {quickLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-10 items-center rounded-full border border-border-default bg-surface-subtle px-3.5 text-caption font-medium text-text-secondary transition-colors duration-(--duration-fast) ease-standard hover:border-border-strong hover:text-text-primary"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex flex-col gap-6 rounded-2xl border border-border-default bg-surface-raised p-6 shadow-sm sm:p-8">
            <section
              id="information-we-collect"
              aria-labelledby="heading-information-we-collect"
              className="scroll-mt-24 flex flex-col gap-3"
            >
              <h2
                id="heading-information-we-collect"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s1Title")}
              </h2>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s1Intro")}
              </p>
              <ul className="flex list-disc flex-col gap-2.5 pl-5 text-body leading-relaxed text-text-secondary">
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s1Item1Title")}
                  </strong>{" "}
                  {t("privacy.s1Item1BeforeFb")}{" "}
                  <strong className="font-semibold text-text-primary">
                    Facebook Login
                  </strong>{" "}
                  {t("privacy.s1Item1Between")}{" "}
                  <strong className="font-semibold text-text-primary">
                    Google Sign-In
                  </strong>{" "}
                  {t("privacy.s1Item1AfterGoogle")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s1Item2Title")}
                  </strong>{" "}
                  {t("privacy.s1Item2Body")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s1Item3Title")}
                  </strong>{" "}
                  {t("privacy.s1Item3Body")}
                </li>
              </ul>
            </section>

            <hr className="border-border-subtle" />

            <section
              id="how-we-use-information"
              aria-labelledby="heading-how-we-use-information"
              className="scroll-mt-24 flex flex-col gap-3"
            >
              <h2
                id="heading-how-we-use-information"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s2Title")}
              </h2>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s2Intro")}
              </p>
              <ul className="flex list-disc flex-col gap-2 pl-5 text-body leading-relaxed text-text-secondary">
                <li>{t("privacy.s2Item1")}</li>
                <li>{t("privacy.s2Item2")}</li>
                <li>{t("privacy.s2Item3")}</li>
                <li>{t("privacy.s2Item4")}</li>
              </ul>
            </section>

            <hr className="border-border-subtle" />

            <section
              id="third-party-services"
              aria-labelledby="heading-third-party-services"
              className="scroll-mt-24 flex flex-col gap-3"
            >
              <h2
                id="heading-third-party-services"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s3Title")}
              </h2>
              <div className="rounded-xl border border-feedback-info-border bg-feedback-info-background px-4 py-3 text-body-sm text-feedback-info-text">
                <strong className="font-semibold">
                  {t("privacy.s3BannerBold")}
                </strong>{" "}
                {t("privacy.s3BannerBody")}
              </div>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s3Intro")}
              </p>
              <ul className="flex list-disc flex-col gap-2 pl-5 text-body leading-relaxed text-text-secondary">
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s3Item1Title")}
                  </strong>{" "}
                  {t("privacy.s3Item1Body")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s3Item2Title")}
                  </strong>{" "}
                  {t("privacy.s3Item2Body")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s3Item3Title")}
                  </strong>{" "}
                  {t("privacy.s3Item3Body")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s3Item4Title")}
                  </strong>{" "}
                  {t("privacy.s3Item4Body")}
                </li>
                <li>
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s3Item5Title")}
                  </strong>{" "}
                  {t("privacy.s3Item5Body")}
                </li>
              </ul>
            </section>

            <hr className="border-border-subtle" />

            <section
              id="cookies-and-sessions"
              aria-labelledby="heading-cookies-and-sessions"
              className="scroll-mt-24 flex flex-col gap-3"
            >
              <h2
                id="heading-cookies-and-sessions"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s4Title")}
              </h2>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s4BodyPrefix")}{" "}
                <code className="font-mono text-code text-text-primary">
                  SameSite
                </code>{" "}
                {t("privacy.s4BodyRestrictions")}
                <code className="font-mono text-code text-text-primary">
                  Lax
                </code>{" "}
                {t("privacy.s4BodyOr")}{" "}
                <code className="font-mono text-code text-text-primary">
                  Strict
                </code>
                ),{" "}
                <code className="font-mono text-code text-text-primary">
                  Secure
                </code>{" "}
                {t("privacy.s4BodyAttributes")}{" "}
                <code className="font-mono text-code text-text-primary">
                  HttpOnly
                </code>{" "}
                {t("privacy.s4BodySuffix")}
              </p>
            </section>

            <hr className="border-border-subtle" />

            <section
              id="data-deletion"
              aria-labelledby="heading-data-deletion"
              className="scroll-mt-24 flex flex-col gap-4"
            >
              <h2
                id="heading-data-deletion"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s5Title")}
              </h2>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s5Intro")}
              </p>

              <div className="rounded-xl border border-border-default bg-surface-subtle p-5">
                <h3 className="text-heading-sm text-text-primary">
                  {t("privacy.s5OptionATitle")}
                </h3>
                <p className="mt-1.5 text-body-sm leading-relaxed text-text-secondary">
                  {t("privacy.s5OptionAIntro")}
                </p>
                <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-body-sm leading-relaxed text-text-secondary">
                  <li>
                    {t("privacy.s5OptionAStep1Before")}{" "}
                    <Link
                      href="/login"
                      className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
                    >
                      {t("common.brandName")}
                    </Link>{" "}
                    {t("privacy.s5OptionAStep1Middle")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("privacy.s5OptionAStep1Path")}
                    </strong>
                    {t("privacy.s5OptionAStep1After") === "." ? "." : ` ${t("privacy.s5OptionAStep1After")}`}
                  </li>
                  <li>
                    {t("privacy.s5OptionAStep2Before")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("privacy.s5OptionAStep2Button")}
                    </strong>{" "}
                    {t("privacy.s5OptionAStep2After")}
                  </li>
                  <li>{t("privacy.s5OptionAStep3")}</li>
                </ol>
                <p className="mt-3 text-body-sm leading-relaxed text-text-secondary">
                  {t("privacy.s5OptionAFallbackBefore")}{" "}
                  <strong className="font-semibold text-text-primary">
                    {t("privacy.s5OptionAFallbackSettings")}
                  </strong>
                  {t("privacy.s5OptionAFallbackMiddle")}{" "}
                  <a
                    href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=Account%20Deletion%20Request%20-%20AI%20Career%20Mentor`}
                    className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
                  >
                    {PRIVACY_CONTACT_EMAIL}
                  </a>{" "}
                  {t("privacy.s5OptionAFallbackAfter")}
                </p>
              </div>

              <div className="rounded-xl border border-border-default bg-surface-subtle p-5">
                <h3 className="text-heading-sm text-text-primary">
                  {t("privacy.s5OptionBTitle")}
                </h3>
                <p className="mt-1.5 text-body-sm leading-relaxed text-text-secondary">
                  {t("privacy.s5OptionBIntro")}
                </p>
                <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-body-sm leading-relaxed text-text-secondary">
                  <li>
                    {t("privacy.s5OptionBStep1Before")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("privacy.s5OptionBStep1Path")}
                    </strong>
                    {t("privacy.s5OptionBStep1After")}
                  </li>
                  <li>
                    {t("privacy.s5OptionBStep2Before")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("common.brandName")}
                    </strong>{" "}
                    {t("privacy.s5OptionBStep2Middle")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("privacy.s5OptionBStep2Remove")}
                    </strong>{" "}
                    {t("privacy.s5OptionBStep2After")}
                  </li>
                  <li>
                    {t("privacy.s5OptionBStep3Before")}{" "}
                    <strong className="font-semibold text-text-primary">
                      {t("privacy.s5OptionBStep3Path")}
                    </strong>{" "}
                    {t("privacy.s5OptionBStep3Middle")}{" "}
                    <a
                      href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=Data%20Deletion%20Request%20-%20AI%20Career%20Mentor`}
                      className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
                    >
                      {PRIVACY_CONTACT_EMAIL}
                    </a>{" "}
                    {t("privacy.s5OptionBStep3After")}
                  </li>
                </ol>
              </div>
            </section>

            <hr className="border-border-subtle" />

            <section
              id="rights-and-contact"
              aria-labelledby="heading-rights-and-contact"
              className="scroll-mt-24 flex flex-col gap-3"
            >
              <h2
                id="heading-rights-and-contact"
                className="text-heading-md text-text-primary"
              >
                {t("privacy.s6Title")}
              </h2>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s6Para1")}
              </p>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s6Para2")}
              </p>
              <p className="text-body leading-relaxed text-text-secondary">
                {t("privacy.s6Para3Before")}{" "}
                <a
                  href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
                  className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
                >
                  {PRIVACY_CONTACT_EMAIL}
                </a>
                {t("privacy.s6Para3After")}
              </p>
            </section>
          </div>
        </article>
      </main>

      <footer className="border-t border-border-default bg-surface-default">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-start justify-between gap-3 px-4 py-6 text-caption text-text-secondary sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>{t("landing.footer.copyrightAllRights")}</p>
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center hover:text-text-primary"
            >
              {t("privacy.backToHome")}
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center hover:text-text-primary"
            >
              {t("landing.nav.signIn")}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
