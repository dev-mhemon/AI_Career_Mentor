import { cookies } from 'next/headers';
import {
  getFallbackLocale,
  isLocale,
  LOCALE_COOKIE_NAME,
  parseLocaleFromCookieHeader,
  registerServerLocaleReader,
  type Locale,
} from './config';
import {
  createTranslatorFromMessages,
  loadMessages,
  type Messages,
  type TranslateFn,
} from './messages';

function parseExactOrPrefixedLocale(value: string | undefined): Locale | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'bn' || normalized.startsWith('bn-')) return 'bn';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  return null;
}

/**
 * Reads the per-request locale from Next.js `cookies()` (`acm_locale`),
 * defaulting strictly to `'bn'` (`DEFAULT_LOCALE`) in production when the cookie is absent.
 *
 * Never stores per-request locale in module-level state.
 * Falls back to `getFallbackLocale()` when `acm_locale` is absent or when invoked outside a Next.js request context.
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof cookieStore.get === 'function') {
      const parsed = parseExactOrPrefixedLocale(
        cookieStore.get(LOCALE_COOKIE_NAME)?.value,
      );
      if (parsed) {
        return parsed;
      }
      if (typeof document !== 'undefined') {
        const fromDocCookie = parseLocaleFromCookieHeader(document.cookie);
        if (fromDocCookie) {
          return fromDocCookie;
        }
      }
      return getFallbackLocale();
    }
  } catch {
    // Called outside a Next.js request scope (e.g. Vitest unit test)
  }
  if (typeof document !== 'undefined') {
    const fromDocCookie = parseLocaleFromCookieHeader(document.cookie);
    if (fromDocCookie) {
      return fromDocCookie;
    }
  }
  return getFallbackLocale();
}

// Register the stateless per-request cookie reader so server-side calls in `lib/api/client.ts`
// resolve `Accept-Language` from the current request's Next.js `AsyncLocalStorage` cookie store.
registerServerLocaleReader(async () => {
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof cookieStore.get === 'function') {
      const parsed = parseExactOrPrefixedLocale(
        cookieStore.get(LOCALE_COOKIE_NAME)?.value,
      );
      if (parsed) {
        return parsed;
      }
      return getFallbackLocale();
    }
  } catch {
    // Outside Next.js request scope
  }
  return null;
});

export interface ServerTranslations {
  locale: Locale;
  messages: Messages;
  t: TranslateFn;
}

/**
 * Resolves `{ locale, messages, t }` for Server Components and Server Actions.
 */
export async function getServerTranslations(
  explicitLocale?: Locale,
): Promise<ServerTranslations> {
  const locale = isLocale(explicitLocale)
    ? explicitLocale
    : await getServerLocale();
  const messages = await loadMessages(locale);
  return {
    locale,
    messages,
    t: createTranslatorFromMessages(messages),
  };
}
