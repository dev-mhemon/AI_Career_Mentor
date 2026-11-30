'use client';

import { memo } from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from './cn';
import { GlobeIcon } from './icons';

export interface LanguageSwitcherProps {
  className?: string;
}

/**
 * Interactive bilingual language switcher (`বাংলা | EN`).
 *
 * - Accessible segmented toggle control (`role="group"`, `aria-label`, `aria-pressed`).
 * - Updates the `acm_locale` cookie, `<html lang>`, and client/server i18n state without changing URLs.
 * - Visible across mobile and desktop viewports.
 */
export const LanguageSwitcher = memo(function LanguageSwitcher({
  className,
}: LanguageSwitcherProps) {
  const { locale, setLocale, messages } = useI18n();
  const labels = messages.common.languageSwitcher;
  const isBn = locale === 'bn';
  const isEn = locale === 'en';

  return (
    <div
      role="group"
      aria-label={labels.groupLabel}
      data-testid="language-switcher"
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-full border border-slate-200 bg-slate-100/90 p-0.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-300',
        className,
      )}
    >
      <GlobeIcon
        aria-hidden="true"
        className="ml-1.5 mr-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400"
      />
      <span className="sr-only">BN / EN</span>
      <button
        type="button"
        aria-pressed={isBn}
        title={labels.switchToBangla}
        onClick={() => {
          if (!isBn) setLocale('bn');
        }}
        className={cn(
          'inline-flex min-h-7 cursor-pointer items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
          isBn
            ? 'bg-teal-600 text-white shadow-2xs dark:bg-teal-500 dark:text-slate-950'
            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
        )}
      >
        {labels.bnLabel}
      </button>
      <button
        type="button"
        aria-pressed={isEn}
        title={labels.switchToEnglish}
        onClick={() => {
          if (!isEn) setLocale('en');
        }}
        className={cn(
          'inline-flex min-h-7 cursor-pointer items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
          isEn
            ? 'bg-teal-600 text-white shadow-2xs dark:bg-teal-500 dark:text-slate-950'
            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
        )}
      >
        {labels.enLabel}
      </button>
    </div>
  );
});
