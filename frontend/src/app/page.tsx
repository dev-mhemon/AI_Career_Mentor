import { LandingPageContent } from "@/components/landing/landing-page-content";
import { hasAuthenticatedAppSession } from "@/lib/auth/user";

/**
 * Landing page — public flagship SaaS showcase for AI Career Mentor.
 * Grounded in PRD v1.4.1 & UI/UX Specification v2.0.2 (Screen 01).
 *
 * Keeps session resolution server-side and delegates presentation to
 * `LandingPageContent` (`useI18n()`) so SSR HTML is localized via `RootLayout`
 * and client locale switches apply immediately without waiting for `router.refresh()`.
 */
export default async function LandingPage() {
  const isAuthenticated = await hasAuthenticatedAppSession();

  return <LandingPageContent isAuthenticated={isAuthenticated} />;
}
