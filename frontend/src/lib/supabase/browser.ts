import { createBrowserClient } from "@supabase/ssr";
import {
  hardenCookieOptions,
  shouldEnforceSecureCookies,
} from "./cookie-options";
import {
  applyRememberPreference,
  buildRememberMeCookie,
  REMEMBER_ME_COOKIE,
  resolveRememberCookieValue,
} from "./remember";

function parseDocumentCookies(
  cookieHeader: string,
): Array<{ name: string; value: string }> {
  if (!cookieHeader) return [];
  const result: Array<{ name: string; value: string }> = [];
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx < 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const rawVal = trimmed.slice(eqIdx + 1).trim();
    if (!name) continue;
    let value = rawVal;
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep raw value if not URI-encoded
    }
    result.push({ name, value });
  }
  return result;
}

export function serializeBrowserCookie(
  name: string,
  value: string,
  options?: {
    domain?: string;
    expires?: Date | string;
    httpOnly?: boolean;
    maxAge?: number;
    path?: string;
    sameSite?: boolean | "lax" | "strict" | "none";
    secure?: boolean;
  },
  policy?: { enforceSecure?: boolean },
): string {
  const browserProtocol =
    typeof window !== "undefined" ? window.location?.protocol : undefined;
  const enforceSecure =
    policy?.enforceSecure ??
    shouldEnforceSecureCookies(
      {
        NODE_ENV: process.env.NODE_ENV,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
        NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      },
      {
        requestProtocol: browserProtocol,
      },
    );
  const effective = hardenCookieOptions(options, { enforceSecure });

  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (effective.maxAge !== undefined && Number.isFinite(effective.maxAge)) {
    parts.push(`Max-Age=${Math.floor(effective.maxAge)}`);
  }
  if (effective.domain) {
    parts.push(`Domain=${effective.domain}`);
  }
  parts.push(`Path=${effective.path || "/"}`);
  if (effective.expires) {
    const exp =
      effective.expires instanceof Date
        ? effective.expires.toUTCString()
        : new Date(effective.expires).toUTCString();
    parts.push(`Expires=${exp}`);
  }
  if (effective.sameSite) {
    const ss =
      effective.sameSite === true
        ? "Strict"
        : `${effective.sameSite[0].toUpperCase()}${effective.sameSite.slice(1).toLowerCase()}`;
    parts.push(`SameSite=${ss}`);
  }
  if (effective.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/**
 * Creates a Supabase client configured for browser-side use.
 *
 * In Phase 1 this is used exclusively for triggering OAuth redirects
 * (signInWithOAuth) which require a browser context to navigate
 * to the external provider consent screen.
 *
 * Email/password authentication is handled via Server Actions using
 * the server client — the browser client does NOT handle those flows.
 */
export function createSupabaseBrowserClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          if (typeof document === "undefined") return [];
          return parseDocumentCookies(document.cookie);
        },
        setAll(cookiesToSet) {
          if (typeof document === "undefined") return;
          const existing = parseDocumentCookies(document.cookie);
          const rememberPref = resolveRememberCookieValue(
            existing.find((c) => c.name === REMEMBER_ME_COOKIE)?.value,
          );
          cookiesToSet.forEach(({ name, value, options }) => {
            const nextOptions = applyRememberPreference(
              value,
              options,
              rememberPref,
            );
            document.cookie = serializeBrowserCookie(name, value, nextOptions);
          });
          const rememberCookie = buildRememberMeCookie(
            rememberPref,
            cookiesToSet,
          );
          if (rememberCookie) {
            document.cookie = serializeBrowserCookie(
              rememberCookie.name,
              rememberCookie.value,
              rememberCookie.options,
            );
          }
        },
      },
    },
  );
}
