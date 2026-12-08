/**
 * Shared cookie-security hardening policy (`R37-030`, `SEC-W4-003`, `ES-03`).
 *
 * Security invariants:
 * - Never trusts arbitrary client-supplied `X-Forwarded-Proto` headers.
 * - Uses an environment-based production policy: in `NODE_ENV === "production"`,
 *   `Secure` is enforced UNCONDITIONALLY (overriding even explicit `secure: false`)
 *   unless explicitly running a local loopback HTTP stack where BOTH configured
 *   public origins (`NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_SUPABASE_URL`) are
 *   loopback `http://127.0.0.1|localhost|[::1]`.
 * - Enforces `Path=/` and `SameSite=Lax` defaults consistently across proxy,
 *   server (`next/headers`), and browser (`document.cookie`) writers, including
 *   `mentor_remember_me` renewal cookies.
 * - Preserves `@supabase/ssr` non-`HttpOnly` browser-SDK compatibility (`ES-03`):
 *   do NOT force `httpOnly: true` on Supabase auth cookies here.
 */

const LOOPBACK_HTTP_ORIGIN_PATTERN =
  /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i;

export interface HardenableCookieOptions {
  domain?: string;
  expires?: Date | string;
  httpOnly?: boolean;
  maxAge?: number;
  path?: string;
  sameSite?: boolean | "lax" | "strict" | "none";
  secure?: boolean;
}

export function shouldEnforceSecureCookies(
  env: Record<string, string | undefined> = process.env,
  context?: { requestProtocol?: string },
): boolean {
  const isProd = env.NODE_ENV === "production";
  if (!isProd) {
    return context?.requestProtocol === "https:";
  }

  const siteUrl = (env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  const supabaseUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const siteIsLoopbackHttp =
    siteUrl.length > 0 && LOOPBACK_HTTP_ORIGIN_PATTERN.test(siteUrl);
  const supabaseIsLoopbackHttp =
    supabaseUrl.length > 0 && LOOPBACK_HTTP_ORIGIN_PATTERN.test(supabaseUrl);

  // Only allow non-Secure cookies in production builds when running a dedicated
  // local loopback HTTP test stack (e.g., local `next start` live-stack E2E on 127.0.0.1).
  // Any real production deployment (HTTPS origins, non-loopback origins, or unset URLs)
  // ALWAYS enforces `Secure`, even behind TLS-terminating reverse proxies where
  // `request.nextUrl.protocol` is `http:` and regardless of untrusted `X-Forwarded-Proto`.
  if (siteIsLoopbackHttp && supabaseIsLoopbackHttp) {
    return false;
  }

  return true;
}

export function hardenCookieOptions<T extends HardenableCookieOptions>(
  options: T | undefined,
  policy: { enforceSecure: boolean },
): T {
  const base = (options ? { ...options } : {}) as T;
  const normalizedSameSite =
    base.sameSite === undefined || base.sameSite === false
      ? "lax"
      : base.sameSite;
  const normalizedPath = base.path || "/";

  const hardened: HardenableCookieOptions = {
    ...base,
    path: normalizedPath,
    sameSite: normalizedSameSite,
  };

  // Unconditionally enforce `secure: true` whenever policy requires it
  // (or when `SameSite=None` is explicitly requested), overriding any unsafe `secure: false`.
  if (policy.enforceSecure || normalizedSameSite === "none") {
    hardened.secure = true;
  }

  return hardened as T;
}
