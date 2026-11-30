import '@testing-library/jest-dom';
import { afterEach, beforeEach } from 'vitest';
import { LOCALE_COOKIE_NAME } from '@/lib/i18n/config';

globalThis.__ACM_DEFAULT_LOCALE__ = 'en';

function resetTestLocaleState(): void {
  globalThis.__ACM_DEFAULT_LOCALE__ = 'en';
  if (typeof document !== 'undefined') {
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.documentElement.lang = '';
  }
}

beforeEach(() => {
  resetTestLocaleState();
});

afterEach(() => {
  resetTestLocaleState();
});
