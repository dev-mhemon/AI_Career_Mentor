/**
 * Core bilingual i18n configuration for AI Career Mentor.
 *
 * - Default production locale: `'bn'` (Bangla primary)
 * - Secondary locale: `'en'` (English)
 * - Cookie name: `'acm_locale'` (SSR + client synchronized, zero URL prefix mutation)
 * - Zero server-side mutable per-request state.
 */

export type Locale = 'bn' | 'en';

export const SUPPORTED_LOCALES: readonly Locale[] = ['bn', 'en'] as const;

export const DEFAULT_LOCALE: Locale = 'bn';

export const LOCALE_COOKIE_NAME = 'acm_locale';

/** 1 year in seconds (365 days). */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

declare global {
  var __ACM_DEFAULT_LOCALE__: Locale | undefined;
}

/**
 * Type guard checking if an unknown value is a supported `Locale` (`'bn'` | `'en'`).
 */
export function isLocale(value: unknown): value is Locale {
  return value === 'bn' || value === 'en';
}

/**
 * Resolves a raw cookie, header, or query value into a canonical `Locale`.
 * Strictly defaults to `DEFAULT_LOCALE` (`'bn'`) when absent or unrecognized.
 */
export function resolveLocale(raw?: string | null): Locale {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (
      normalized === 'en' ||
      normalized.startsWith('en-') ||
      normalized.startsWith('en_')
    ) {
      return 'en';
    }
    if (
      normalized === 'bn' ||
      normalized.startsWith('bn-') ||
      normalized.startsWith('bn_')
    ) {
      return 'bn';
    }
  }
  return DEFAULT_LOCALE;
}

/**
 * Returns the active fallback locale when no explicit locale or cookie is present.
 * In production, always returns `DEFAULT_LOCALE` (`'bn'`).
 * Under Vitest (`globalThis.__ACM_DEFAULT_LOCALE__`), allows legacy unwrapped English unit tests
 * to default to `'en'` while explicit `'bn'` tests and production default to `'bn'`.
 */
export function getFallbackLocale(): Locale {
  if (
    typeof globalThis !== 'undefined' &&
    isLocale(globalThis.__ACM_DEFAULT_LOCALE__)
  ) {
    return globalThis.__ACM_DEFAULT_LOCALE__;
  }
  return DEFAULT_LOCALE;
}

/**
 * Parses `acm_locale` from a raw `Cookie` header or `document.cookie` string.
 * Returns `'bn'` or `'en'` when explicitly present and valid, or `null` when absent.
 */
export function parseLocaleFromCookieHeader(
  cookieHeader?: string | null,
): Locale | null {
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return null;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== LOCALE_COOKIE_NAME) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      const decoded = decodeURIComponent(rawValue).trim().toLowerCase();
      if (isLocale(decoded)) {
        return decoded;
      }
    } catch {
      if (isLocale(rawValue.toLowerCase())) {
        return rawValue.toLowerCase() as Locale;
      }
    }
  }
  return null;
}

/**
 * Reads the current locale on the client (`document.cookie` -> `<html lang>` -> fallback),
 * or returns `getFallbackLocale()` when `document` is unavailable.
 */
export function readClientLocale(): Locale {
  if (typeof document !== 'undefined') {
    const fromCookie = parseLocaleFromCookieHeader(document.cookie);
    if (fromCookie) {
      return fromCookie;
    }
    const htmlLang = document.documentElement?.lang?.trim().toLowerCase();
    if (isLocale(htmlLang)) {
      return htmlLang;
    }
  }
  return getFallbackLocale();
}

/**
 * Builds the `document.cookie` assignment string for persisting `acm_locale`.
 */
export function buildLocaleCookieString(locale: Locale): string {
  const safeLocale = resolveLocale(locale);
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:'
      ? '; Secure'
      : '';
  return `${LOCALE_COOKIE_NAME}=${safeLocale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secureFlag}`;
}

export type ServerLocaleReader = () => Promise<Locale | null>;

let registeredServerLocaleReader: ServerLocaleReader | null = null;

/**
 * Registers the stateless server-side cookie reader (`next/headers` `cookies()`),
 * allowing `client.ts` to resolve the per-request SSR locale without statically importing
 * `next/headers` in client-bundled modules or storing mutable per-request state.
 */
export function registerServerLocaleReader(reader: ServerLocaleReader): void {
  registeredServerLocaleReader = reader;
}

/**
 * Resolves the active locale for an outgoing request on either client or server.
 * - Uses `explicitLocale` if provided.
 * - In the browser: reads `document.cookie` / `<html lang>` via `readClientLocale()`.
 * - On the server: invokes the registered stateless `next/headers` per-request cookie reader.
 */
export async function resolveRuntimeLocale(
  explicitLocale?: Locale,
): Promise<Locale> {
  if (isLocale(explicitLocale)) {
    return explicitLocale;
  }
  if (typeof document !== 'undefined') {
    return readClientLocale();
  }
  if (registeredServerLocaleReader) {
    try {
      const serverLocale = await registeredServerLocaleReader();
      if (isLocale(serverLocale)) {
        return serverLocale;
      }
    } catch {
      // Outside Next.js request context (e.g. unit test); fall back cleanly.
    }
  }
  return getFallbackLocale();
}

/**
 * Formats a number according to the given locale (`bn-BD` vs `en-US`).
 */
export function formatNumber(
  value: number,
  locale: Locale = readClientLocale(),
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  const tag = locale === 'bn' ? 'bn-BD' : 'en-US';
  return new Intl.NumberFormat(tag, options).format(value);
}

/**
 * Formats a Date, timestamp, or ISO string according to the given locale (`bn-BD` vs `en-US`).
 */
export function formatDate(
  date: Date | string | number,
  locale: Locale = readClientLocale(),
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  },
): string {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    return String(date);
  }
  const tag = locale === 'bn' ? 'bn-BD' : 'en-US';
  return new Intl.DateTimeFormat(tag, options).format(parsed);
}
