'use client';

import * as nextNavigation from 'next/navigation';
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  createTranslatorFromMessages,
  getLoadedMessages,
  getMessages,
  loadMessages,
  registerLocaleMessages,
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

let pendingFallbackLocale: Locale | null = null;
let fallbackRequestSeq = 0;

export interface I18nProviderProps {
  /** Initial SSR-resolved locale (`'bn'` default, `'en'` secondary). */
  initialLocale?: Locale;
  /** Active-locale dictionary passed from `RootLayout` so only one locale ships per page load. */
  initialMessages?: Messages;
  children: ReactNode;
}

/**
 * Client-side i18n provider hydrated from the server-read `acm_locale` cookie
 * and server-loaded `initialMessages` for only the active locale.
 *
 * When `setLocale(next)` is called:
 * 1. Persists `acm_locale` cookie (`Path=/; Max-Age=31536000; SameSite=Lax`).
 * 2. Updates `document.documentElement.lang` immediately.
 * 3. Uses the cached catalog synchronously if already loaded, or dynamically imports
 *    only the target locale's chunk via `loadMessages(next)`.
 * 4. Updates React state and calls `router.refresh()` inside `startTransition` to re-render Server Components.
 */
export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  initialMessages,
  children,
}: I18nProviderProps) {
  const safeInitial = resolveLocale(initialLocale);
  if (initialMessages) {
    registerLocaleMessages(safeInitial, initialMessages);
  }

  const [activeCatalog, setActiveCatalog] = useState<{
    locale: Locale;
    messages: Messages;
  }>(() => ({
    locale: safeInitial,
    messages: initialMessages ?? getMessages(safeInitial),
  }));
  const [prevInitialLocale, setPrevInitialLocale] =
    useState<Locale>(safeInitial);
  const refreshRouter = useSafeRouterRefresh();
  const switchSeqRef = useRef(0);
  const pendingLocaleRef = useRef<Locale | null>(null);
  const mountedRef = useRef(true);

  if (safeInitial !== prevInitialLocale) {
    setPrevInitialLocale(safeInitial);
    setActiveCatalog({
      locale: safeInitial,
      messages: initialMessages ?? getMessages(safeInitial),
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (getLoadedMessages(activeCatalog.locale)) {
      return;
    }
    const seq = ++switchSeqRef.current;
    void loadMessages(activeCatalog.locale)
      .then((loaded) => {
        if (!mountedRef.current || seq !== switchSeqRef.current) {
          return;
        }
        setActiveCatalog({ locale: activeCatalog.locale, messages: loaded });
      })
      .catch(() => {
        // Leave fallback messages in place if chunk fetch fails offline.
      });
  }, [activeCatalog.locale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = activeCatalog.locale;
    }
  }, [activeCatalog.locale]);

  const setLocale = useCallback(
    (nextRaw: Locale) => {
      const next = resolveLocale(nextRaw);
      const seq = ++switchSeqRef.current;

      const commitLocaleSwitch = (loaded: Messages) => {
        if (typeof document !== 'undefined') {
          document.cookie = buildLocaleCookieString(next);
          document.documentElement.lang = next;
        }
        setActiveCatalog({ locale: next, messages: loaded });
        if (refreshRouter) {
          startTransition(() => {
            refreshRouter();
          });
        }
      };

      const cached = getLoadedMessages(next);
      if (cached) {
        pendingLocaleRef.current = null;
        commitLocaleSwitch(cached);
        return;
      }

      pendingLocaleRef.current = next;
      void loadMessages(next)
        .then((loaded) => {
          if (!mountedRef.current || seq !== switchSeqRef.current) {
            return;
          }
          pendingLocaleRef.current = null;
          commitLocaleSwitch(loaded);
        })
        .catch(() => {
          // Keep current locale, messages, cookie, and <html lang> intact if chunk fetch fails.
        })
        .finally(() => {
          if (seq === switchSeqRef.current) {
            pendingLocaleRef.current = null;
          }
        });
    },
    [refreshRouter],
  );

  const toggleLocale = useCallback(() => {
    const current = pendingLocaleRef.current ?? activeCatalog.locale;
    const next: Locale = current === 'bn' ? 'en' : 'bn';
    setLocale(next);
  }, [activeCatalog.locale, setLocale]);

  const value = useMemo<I18nContextValue>(() => {
    const { locale, messages } = activeCatalog;
    const t = createTranslatorFromMessages(
      getLoadedMessages(locale) ?? messages,
    );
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
  }, [activeCatalog, setLocale, toggleLocale]);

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
  const fallbackMountedRef = useRef(true);

  useEffect(() => {
    fallbackMountedRef.current = true;
    return () => {
      fallbackMountedRef.current = false;
    };
  }, []);

  const setFallbackLocale = useCallback(
    (nextRaw: Locale) => {
      const next = isLocale(nextRaw) ? nextRaw : resolveLocale(nextRaw);
      const seq = ++fallbackRequestSeq;

      const commitFallbackSwitch = () => {
        if (typeof document !== 'undefined') {
          document.cookie = buildLocaleCookieString(next);
          document.documentElement.lang = next;
        }
        if (fallbackMountedRef.current) {
          setFallbackTick((tick) => tick + 1);
        }
        if (refreshRouter) {
          startTransition(() => {
            refreshRouter();
          });
        }
      };

      if (getLoadedMessages(next)) {
        pendingFallbackLocale = null;
        commitFallbackSwitch();
        return;
      }

      pendingFallbackLocale = next;
      void loadMessages(next)
        .then(() => {
          if (!fallbackMountedRef.current || seq !== fallbackRequestSeq) {
            return;
          }
          pendingFallbackLocale = null;
          commitFallbackSwitch();
        })
        .catch(() => {
          // Do not commit a mismatched locale if dynamic import fails.
        })
        .finally(() => {
          if (seq === fallbackRequestSeq) {
            pendingFallbackLocale = null;
          }
        });
    },
    [refreshRouter],
  );

  const toggleFallbackLocale = useCallback(() => {
    const current = pendingFallbackLocale ?? readClientLocale();
    setFallbackLocale(current === 'bn' ? 'en' : 'bn');
  }, [setFallbackLocale]);

  const fallbackValue = useMemo<I18nContextValue>(() => {
    const messages = getMessages(fallbackLocale);
    const t = createTranslatorFromMessages(
      getLoadedMessages(fallbackLocale) ?? messages,
    );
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
