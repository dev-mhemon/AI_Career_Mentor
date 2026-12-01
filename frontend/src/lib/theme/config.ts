/**
 * Core two-state Light / Dark theme configuration for AI Career Mentor.
 *
 * - Supported themes: `'light'` (default) | `'dark'` — strictly NO `'system'` option.
 * - Cookie name: `'acm_theme'` (`path=/; max-age=31536000; SameSite=Lax`).
 * - SSR + client synchronized via `<html class="dark" data-theme="dark">` for zero FOUC
 *   and zero hydration mismatch.
 */

export type Theme = 'light' | 'dark';

export const SUPPORTED_THEMES: readonly Theme[] = ['light', 'dark'] as const;

export const DEFAULT_THEME: Theme = 'light';

export const THEME_COOKIE_NAME = 'acm_theme';

/** 1 year in seconds (365 days). */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Type guard checking if an unknown value is a supported `Theme` (`'light'` | `'dark'`).
 */
export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/**
 * Resolves a raw cookie or storage value into a canonical `Theme`.
 * Strictly defaults to `DEFAULT_THEME` (`'light'`) when absent or unrecognized.
 */
export function resolveTheme(raw?: string | null): Theme {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'dark') {
      return 'dark';
    }
    if (normalized === 'light') {
      return 'light';
    }
  }
  return DEFAULT_THEME;
}

/**
 * Parses `acm_theme` from a raw `Cookie` header or `document.cookie` string.
 * Returns `'light'` or `'dark'` when explicitly present and valid, or `null` when absent.
 */
export function parseThemeFromCookieHeader(
  cookieHeader?: string | null,
): Theme | null {
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return null;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== THEME_COOKIE_NAME) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      const decoded = decodeURIComponent(rawValue).trim().toLowerCase();
      if (isTheme(decoded)) {
        return decoded;
      }
    } catch {
      const lowered = rawValue.toLowerCase();
      if (isTheme(lowered)) {
        return lowered;
      }
    }
  }
  return null;
}

/**
 * Reads the current theme on the client (`document.cookie` -> `<html data-theme>` ->
 * `<html class="dark">` -> `DEFAULT_THEME`), or returns `DEFAULT_THEME` during SSR.
 */
export function readClientTheme(): Theme {
  if (typeof document !== 'undefined') {
    const fromCookie = parseThemeFromCookieHeader(document.cookie);
    if (fromCookie) {
      return fromCookie;
    }
    const attrTheme = document.documentElement
      ?.getAttribute('data-theme')
      ?.trim()
      .toLowerCase();
    if (isTheme(attrTheme)) {
      return attrTheme;
    }
    if (document.documentElement?.classList?.contains('dark')) {
      return 'dark';
    }
  }
  return DEFAULT_THEME;
}

/**
 * Builds the `document.cookie` assignment string for persisting `acm_theme`.
 */
export function buildThemeCookieString(theme: Theme): string {
  const safeTheme = resolveTheme(theme);
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:'
      ? '; Secure'
      : '';
  return `${THEME_COOKIE_NAME}=${safeTheme}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax${secureFlag}`;
}

/**
 * Synchronously writes the `acm_theme` cookie and updates `.dark` + `data-theme` on `<html>`.
 */
export function applyThemeToDocument(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const safeTheme = resolveTheme(theme);
  document.cookie = buildThemeCookieString(safeTheme);
  const root = document.documentElement;
  if (root) {
    root.classList.toggle('dark', safeTheme === 'dark');
    root.setAttribute('data-theme', safeTheme);
  }
}
