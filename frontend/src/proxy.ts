import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { refreshSession } from "@/lib/api/client";
import {
  buildContentSecurityPolicy,
  generateCspNonce,
} from "@/lib/security-headers";
import {
  hardenCookieOptions,
  shouldEnforceSecureCookies,
} from "@/lib/supabase/cookie-options";
import {
  applyRememberPreference,
  buildRememberMeCookie,
  REMEMBER_ME_COOKIE,
  resolveRememberCookieValue,
} from "@/lib/supabase/remember";

/**
 * Next.js 16 Proxy — lightweight edge interceptor (`R37-027` / `ES-03`).
 *
 * Responsibilities (Plan v1.3 §4, C05 EP-A07):
 *  - Verify Supabase JWT claims locally via `getClaims()` without calling `getUser()`
 *  - On expired JWT with a refresh token, perform at most ONE canonical `EP-A07`
 *    (`POST /api/v1/auth/refresh`) refresh and propagate rotated cookies
 *  - Redirect unauthenticated users away from protected routes
 *
 * This proxy DOES NOT:
 *  - Call `supabase.auth.getUser()` on matched SSR requests
 *  - Allow the Supabase SDK to silently refresh via GoTrue `/auth/v1/token`
 *  - Call NestJS /api/auth/me or replace NestJS guards
 */

const PUBLIC_ROUTES = ["/privacy-policy"];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

const PROTECTED_ROUTES = [
  "/dashboard",
  "/today",
  "/daily-plan",
  "/progress",
  "/roadmaps",
  "/quiz",
  "/profile",
  "/career-profile",
  "/career-goals",
  "/mentor",
  "/tech-updates",
  "/onboarding",
  "/settings",
  "/admin",
];

interface CookiePair {
  name: string;
  value: string;
}

interface ExtractedCookieSession {
  accessToken: string;
  refreshToken: string | null;
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad === 0 ? normalized : normalized + "=".repeat(4 - pad);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(padded, "base64").toString("utf8");
  }
  return atob(padded);
}

/**
 * Extracts `{ accessToken, refreshToken }` from `@supabase/ssr` session cookies
 * (`sb-*-auth-token` or chunked `sb-*-auth-token.0`, `.1`, ...) without triggering
 * any SDK network call or GoTrue `/auth/v1/token` refresh.
 */
export function extractSupabaseSessionFromCookies(
  allCookies: readonly CookiePair[],
): ExtractedCookieSession | null {
  const authBaseNames = new Set<string>();
  for (const cookie of allCookies) {
    const chunkMatch = /^(sb-[^.]+-auth-token)\.(\d+)$/.exec(cookie.name);
    if (chunkMatch) {
      authBaseNames.add(chunkMatch[1]!);
    } else if (/^sb-[^.]+-auth-token$/.test(cookie.name)) {
      authBaseNames.add(cookie.name);
    }
  }

  for (const baseName of authBaseNames) {
    const direct = allCookies.find((c) => c.name === baseName);
    let rawValue = direct?.value ?? "";
    if (!rawValue) {
      const chunks = allCookies
        .map((c) => {
          const match = new RegExp(`^${baseName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.(\\d+)$`).exec(c.name);
          return match ? { index: Number(match[1]), value: c.value } : null;
        })
        .filter((entry): entry is { index: number; value: string } => entry !== null)
        .sort((a, b) => a.index - b.index);
      rawValue = chunks.map((chunk) => chunk.value).join("");
    }
    if (!rawValue) {
      continue;
    }

    const candidates = [rawValue];
    try {
      const decodedUri = decodeURIComponent(rawValue);
      if (decodedUri !== rawValue) {
        candidates.push(decodedUri);
      }
    } catch {
      // Ignore malformed URI encoding
    }

    for (const candidate of candidates) {
      const jsonText = candidate.startsWith("base64-")
        ? (() => {
            try {
              return decodeBase64Url(candidate.slice("base64-".length));
            } catch {
              return "";
            }
          })()
        : candidate;
      if (!jsonText) {
        continue;
      }
      try {
        const parsed = JSON.parse(jsonText) as {
          access_token?: unknown;
          refresh_token?: unknown;
        };
        if (
          typeof parsed?.access_token === "string" &&
          parsed.access_token.trim().length > 0
        ) {
          return {
            accessToken: parsed.access_token.trim(),
            refreshToken:
              typeof parsed.refresh_token === "string" &&
              parsed.refresh_token.trim().length > 0
                ? parsed.refresh_token.trim()
                : null,
          };
        }
      } catch {
        // Ignore unparseable cookie payloads
      }
    }
  }

  return null;
}

/**
 * Custom fetch wrapper for proxy Supabase client: blocks direct GoTrue `/auth/v1/token`
 * refresh requests so canonical `EP-A07` (`/api/v1/auth/refresh`) remains the sole
 * refresh owner (`R37-027` / `ES-03`).
 */
export function createProxySupabaseFetch(
  baseFetch: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url;
    if (urlStr.includes("/auth/v1/token")) {
      return new Response(
        JSON.stringify({
          error: "canonical_refresh_required",
          error_description:
            "Direct GoTrue token refresh is disabled in proxy; use canonical EP-A07 /api/v1/auth/refresh",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
    return baseFetch(input, init);
  };
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const nonce = generateCspNonce();
  const cspHeaderValue = buildContentSecurityPolicy(process.env, { nonce });
  // SEC-W4-003: Environment-based production policy (never trusts untrusted X-Forwarded-Proto).
  const enforceSecureCookies = shouldEnforceSecureCookies(process.env, {
    requestProtocol: request.nextUrl.protocol,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeaderValue);

  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });
  supabaseResponse.headers.set("Content-Security-Policy", cspHeaderValue);

  // Public static routes (e.g., Privacy Policy for OAuth review & crawlers)
  // bypass Supabase session checks and never redirect unauthenticated visitors.
  if (isPublicRoute(pathname)) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: createProxySupabaseFetch(),
      },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Forward set-cookie instructions into the request and response.
          const rememberPref = resolveRememberCookieValue(
            request.cookies.get(REMEMBER_ME_COOKIE)?.value,
          );
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          const refreshedHeaders = new Headers(request.headers);
          refreshedHeaders.set("x-pathname", pathname);
          refreshedHeaders.set("x-nonce", nonce);
          refreshedHeaders.set("Content-Security-Policy", cspHeaderValue);
          supabaseResponse = NextResponse.next({
            request: { headers: refreshedHeaders },
          });
          supabaseResponse.headers.set(
            "Content-Security-Policy",
            cspHeaderValue,
          );
          cookiesToSet.forEach(({ name, value, options }) => {
            const withRemember = applyRememberPreference(
              value,
              options,
              rememberPref,
            );
            supabaseResponse.cookies.set(
              name,
              value,
              hardenCookieOptions(withRemember, {
                enforceSecure: enforceSecureCookies,
              }),
            );
          });
          const rememberCookie = buildRememberMeCookie(
            rememberPref,
            cookiesToSet,
          );
          if (rememberCookie) {
            supabaseResponse.cookies.set(
              rememberCookie.name,
              rememberCookie.value,
              hardenCookieOptions(rememberCookie.options, {
                enforceSecure: enforceSecureCookies,
              }),
            );
          }
        },
      },
    },
  );

  // R37-027 / ES-03: Verify JWT claims locally via getClaims() without calling getUser().
  const cookieSession = extractSupabaseSessionFromCookies(
    request.cookies.getAll(),
  );

  let isAuthenticated = false;
  let refreshAttempted = false;

  const claimsResult = cookieSession?.accessToken
    ? await supabase.auth.getClaims(cookieSession.accessToken)
    : await supabase.auth.getClaims();

  if (!claimsResult?.error && claimsResult?.data?.claims) {
    isAuthenticated = true;
  } else if (cookieSession?.refreshToken && !refreshAttempted) {
    // Expired or invalid access token with a refresh token -> single canonical EP-A07 refresh.
    refreshAttempted = true;
    try {
      const refreshed = await refreshSession(cookieSession.refreshToken);
      const nextAccessToken = refreshed?.access_token;
      const nextRefreshToken = refreshed?.refresh_token;
      if (nextAccessToken && nextRefreshToken) {
        const verifiedRefresh = await supabase.auth.getClaims(nextAccessToken);
        if (!verifiedRefresh?.error && verifiedRefresh?.data?.claims) {
          if (typeof supabase.auth.setSession === "function") {
            await supabase.auth.setSession({
              access_token: nextAccessToken,
              refresh_token: nextRefreshToken,
            });
          }
          isAuthenticated = true;
        }
      }
    } catch {
      isAuthenticated = false;
    }
  }

  // Unauthenticated users trying to access protected routes → /login
  if (!isAuthenticated && PROTECTED_ROUTES.some((r) => pathname.startsWith(r))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const redirectResponse = NextResponse.redirect(url);
    redirectResponse.headers.set("Content-Security-Policy", cspHeaderValue);
    return redirectResponse;
  }

  // Note: We intentionally do NOT redirect authenticated users away
  // from /login or /register here. That redirect is handled
  // by the Server Components on those pages.

  return supabaseResponse;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, robots.txt, sitemap.xml (metadata files)
     * - public assets (SVGs, images)
     */
    "/((?!_next/static|_next/image|favicon.ico|robots\\.txt|sitemap\\.xml|.*\\.svg$|.*\\.png$).*)",
  ],
};
