import '@testing-library/jest-dom';
import { afterEach, beforeEach } from 'vitest';
import { LOCALE_COOKIE_NAME } from '@/lib/i18n/config';
import { registerLocaleMessages } from '@/lib/i18n/messages';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { THEME_COOKIE_NAME } from '@/lib/theme/config';

globalThis.__ACM_DEFAULT_LOCALE__ = 'en';
registerLocaleMessages('bn', bn);
registerLocaleMessages('en', en);

function resetTestEnvironmentState(): void {
  globalThis.__ACM_DEFAULT_LOCALE__ = 'en';
  registerLocaleMessages('bn', bn);
  registerLocaleMessages('en', en);
  if (typeof document !== 'undefined') {
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.cookie = `${THEME_COOKIE_NAME}=; path=/; max-age=0`;
    document.documentElement.lang = '';
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    delete document.documentElement.dataset.themeTransition;
  }
}

beforeEach(() => {
  resetTestEnvironmentState();
});

afterEach(() => {
  resetTestEnvironmentState();
});
