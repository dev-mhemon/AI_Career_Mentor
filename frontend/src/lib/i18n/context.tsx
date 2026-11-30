'use client';

import * as nextNavigation from 'next/navigation';
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  buildLocaleCookieString,
  DEFAULT_LOCALE,
  formatDate,
  formatNumber,
  isLocale,
  readClientLocale,
  resolveLocale,
  type Locale,
} from './config';
import {
  createTranslator,
  getMessages,
  type InterpolationParams,
  type MessageKey,
  type Messages,
  type TranslateFn,
} from './messages';

function resolveSafeRouterRefreshHook(): () => (() => void) | undefined {
  try {
    if (typeof nextNavigation.useRouter === 'function') {
      const useRouterHook = nextNavigation.useRouter;
      return () => {
        try {
          const router = useRouterHook();
          return typeof router?.refresh === 'function'
            ? () => router.refresh()
            : undefined;
        } catch {
          return undefined;
        }
      };
    }
  } catch {
    // Partial Vitest mocks of next/navigation may omit useRouter.
  }
  return () => undefined;
}

const useSafeRouterRefresh = resolveSafeRouterRefreshHook();

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: TranslateFn;
  messages: Messages;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (
    date: Date | string | number,
    options?: Intl.DateTimeFormatOptions,
  ) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  /** Initial SSR-resolved locale (`'bn'` default, `'en'` secondary). */
  initialLocale?: Locale;
  children: ReactNode;
}

/**
 * Client-side i18n provider hydrated from the server-read `acm_locale` cookie.
 *
 * When `setLocale(next)` is called:
 * 1. Persists `acm_locale` cookie (`Path=/; Max-Age=31536000; SameSite=Lax`).
 * 2. Updates `document.documentElement.lang` immediately.
 * 3. Updates React state immediately for zero-latency client re-render.
 * 4. Calls `router.refresh()` inside `startTransition` to re-render Server Components in place.
 */
export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: I18nProviderProps) {
  const safeInitial = resolveLocale(initialLocale);
  const [locale, setLocaleState] = useState<Locale>(safeInitial);
  const [prevInitialLocale, setPrevInitialLocale] =
    useState<Locale>(safeInitial);
  const refreshRouter = useSafeRouterRefresh();

  if (safeInitial !== prevInitialLocale) {
    setPrevInitialLocale(safeInitial);
    setLocaleState(safeInitial);
  }

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = useCallback(
    (nextRaw: Locale) => {
      const next = resolveLocale(nextRaw);
      if (typeof document !== 'undefined') {
        document.cookie = buildLocaleCookieString(next);
        document.documentElement.lang = next;
      }
      setLocaleState(next);
      if (refreshRouter) {
        startTransition(() => {
          refreshRouter();
        });
      }
    },
    [refreshRouter],
  );

  const toggleLocale = useCallback(() => {
    const next: Locale = locale === 'bn' ? 'en' : 'bn';
    setLocale(next);
  }, [locale, setLocale]);

  const value = useMemo<I18nContextValue>(() => {
    const messages = getMessages(locale);
    const t = createTranslator(locale);
    return {
      locale,
      setLocale,
      toggleLocale,
      t,
      messages,
      formatNumber: (num: number, options?: Intl.NumberFormatOptions) =>
        formatNumber(num, locale, options),
      formatDate: (
        date: Date | string | number,
        options?: Intl.DateTimeFormatOptions,
      ) => formatDate(date, locale, options),
    };
  }, [locale, setLocale, toggleLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Hook returning `{ locale, setLocale, toggleLocale, t, messages, formatNumber, formatDate }`.
 * Works both inside `<I18nProvider>` and in standalone unit tests (falling back to `readClientLocale()`).
 */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  const refreshRouter = useSafeRouterRefresh();
  const fallbackLocale = readClientLocale();
  const [, setFallbackTick] = useState(0);

  const setFallbackLocale = useCallback(
    (nextRaw: Locale) => {
      const next = isLocale(nextRaw) ? nextRaw : resolveLocale(nextRaw);
      if (typeof document !== 'undefined') {
        document.cookie = buildLocaleCookieString(next);
        document.documentElement.lang = next;
      }
      setFallbackTick((tick) => tick + 1);
      if (refreshRouter) {
        startTransition(() => {
          refreshRouter();
        });
      }
    },
    [refreshRouter],
  );

  const toggleFallbackLocale = useCallback(() => {
    const current = readClientLocale();
    setFallbackLocale(current === 'bn' ? 'en' : 'bn');
  }, [setFallbackLocale]);

  const fallbackValue = useMemo<I18nContextValue>(() => {
    const messages = getMessages(fallbackLocale);
    const t = createTranslator(fallbackLocale);
    return {
      locale: fallbackLocale,
      setLocale: setFallbackLocale,
      toggleLocale: toggleFallbackLocale,
      t,
      messages,
      formatNumber: (num: number, options?: Intl.NumberFormatOptions) =>
        formatNumber(num, fallbackLocale, options),
      formatDate: (
        date: Date | string | number,
        options?: Intl.DateTimeFormatOptions,
      ) => formatDate(date, fallbackLocale, options),
    };
  }, [fallbackLocale, setFallbackLocale, toggleFallbackLocale]);

  return ctx ?? fallbackValue;
}

export type { InterpolationParams, Locale, MessageKey, Messages, TranslateFn };
