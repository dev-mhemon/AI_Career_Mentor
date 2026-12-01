import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import {
  buildLocaleCookieString,
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  type Locale,
} from './config';
import { I18nProvider } from './context';
import { getLoadedMessages } from './messages';

export interface RenderWithLocaleOptions extends Omit<RenderOptions, 'wrapper'> {
  locale?: Locale;
}

function readRawCookieEntry(
  cookieHeader: string,
  targetName: string,
): { exists: boolean; value: string } {
  if (!cookieHeader) {
    return { exists: false, value: '' };
  }
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name === targetName) {
      return { exists: true, value: part.slice(eqIndex + 1).trim() };
    }
  }
  return { exists: false, value: '' };
}

/**
 * Renders a React element wrapped in `<I18nProvider initialLocale={locale}>`
 * (defaulting to `'bn'`) and synchronizes `document.cookie` and `document.documentElement.lang`
 * so both React hooks (`useI18n`) and synchronous helpers (`mapApiError`, validators)
 * operate in the requested locale.
 */
export function renderWithLocale(
  ui: ReactElement,
  options: RenderWithLocaleOptions = {},
): RenderResult {
  const { locale = DEFAULT_LOCALE, ...renderOptions } = options;

  if (typeof document !== 'undefined') {
    document.cookie = buildLocaleCookieString(locale);
    document.documentElement.lang = locale;
  }

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nProvider
        initialLocale={locale}
        initialMessages={getLoadedMessages(locale)}
      >
        {children}
      </I18nProvider>
    );
  }

  return render(ui, { wrapper: Wrapper, ...renderOptions });
}

/**
 * Executes a synchronous or asynchronous callback under a specific active locale
 * (`'bn'` or `'en'`), automatically restoring the previous test locale state
 * (including any pre-existing `acm_locale` cookie value) on completion.
 */
export function withLocale<T>(locale: Locale, fn: () => T): T {
  const prevGlobal = globalThis.__ACM_DEFAULT_LOCALE__;
  const prevLang =
    typeof document !== 'undefined' ? document.documentElement.lang : '';
  const prevLocaleCookie =
    typeof document !== 'undefined'
      ? readRawCookieEntry(document.cookie, LOCALE_COOKIE_NAME)
      : { exists: false, value: '' };

  globalThis.__ACM_DEFAULT_LOCALE__ = locale;
  if (typeof document !== 'undefined') {
    document.cookie = buildLocaleCookieString(locale);
    document.documentElement.lang = locale;
  }

  const restore = () => {
    globalThis.__ACM_DEFAULT_LOCALE__ = prevGlobal;
    if (typeof document !== 'undefined') {
      if (prevLocaleCookie.exists) {
        document.cookie = `${LOCALE_COOKIE_NAME}=${prevLocaleCookie.value}; path=/`;
      } else {
        document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
      }
      document.documentElement.lang = prevLang;
    }
  };

  try {
    const result = fn();
    if (result instanceof Promise) {
      return result.finally(restore) as unknown as T;
    }
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}
