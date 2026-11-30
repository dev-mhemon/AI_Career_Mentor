import { cookies } from 'next/headers';
import {
  DEFAULT_LOCALE,
  getFallbackLocale,
  isLocale,
  LOCALE_COOKIE_NAME,
  registerServerLocaleReader,
  resolveLocale,
  type Locale,
} from './config';
import {
  createTranslator,
  getMessages,
  type Messages,
  type TranslateFn,
} from './messages';

/**
 * Reads the per-request locale from Next.js `cookies()` (`acm_locale`),
 * defaulting strictly to `'bn'` (`DEFAULT_LOCALE`) on the server when the cookie is absent.
 *
 * Never stores per-request locale in module-level state.
 * Falls back to `getFallbackLocale()` only when invoked outside a Next.js request context (e.g. unit tests).
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof cookieStore.get === 'function') {
      const rawValue = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
      if (rawValue !== undefined) {
        return resolveLocale(rawValue);
      }
      return DEFAULT_LOCALE;
    }
  } catch {
    // Called outside a Next.js request scope (e.g. Vitest unit test)
  }
  return getFallbackLocale();
}

// Register the stateless per-request cookie reader so server-side calls in `lib/api/client.ts`
// resolve `Accept-Language` from the current request's Next.js `AsyncLocalStorage` cookie store.
registerServerLocaleReader(async () => {
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof cookieStore.get === 'function') {
      const rawValue = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
      return resolveLocale(rawValue);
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
  return {
    locale,
    messages: getMessages(locale),
    t: createTranslator(locale),
  };
}
