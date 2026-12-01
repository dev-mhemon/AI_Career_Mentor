import { cookies } from 'next/headers';
import {
  DEFAULT_THEME,
  isTheme,
  THEME_COOKIE_NAME,
  type Theme,
} from './config';

/**
 * Reads the per-request theme from Next.js `cookies()` (`acm_theme`),
 * defaulting strictly to `'light'` (`DEFAULT_THEME`) when the cookie is absent or invalid.
 *
 * Zero mutable module-level state.
 */
export async function getServerTheme(): Promise<Theme> {
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof cookieStore.get === 'function') {
      const raw = cookieStore.get(THEME_COOKIE_NAME)?.value?.trim().toLowerCase();
      return isTheme(raw) ? raw : DEFAULT_THEME;
    }
  } catch {
    // Called outside a Next.js request scope (e.g. Vitest unit test)
  }
  return DEFAULT_THEME;
}
