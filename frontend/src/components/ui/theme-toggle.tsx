'use client';

import { memo, type MouseEvent } from 'react';
import { useI18n } from '@/lib/i18n';
import { runThemeCircularTransition, useTheme, type Theme } from '@/lib/theme';
import { cn } from './cn';
import { MoonIcon, SunIcon } from './icons';

export interface ThemeToggleProps {
  className?: string;
}

/**
 * Compact two-state Light / Dark theme toggle button with Circular Reveal View Transition.
 *
 * - Light mode -> shows Moon icon (click expands dark circle outward from button center).
 * - Dark mode -> shows Sun icon (click shrinks dark circle back into button center).
 * - Graceful instant switch when `document.startViewTransition` is unsupported or
 *   `prefers-reduced-motion: reduce` is enabled.
 */
export const ThemeToggle = memo(function ThemeToggle({
  className,
}: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const { messages } = useI18n();
  const labels = messages.common.themeToggle;
  const isDark = theme === 'dark';
  const label = isDark ? labels.switchToLight : labels.switchToDark;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const nextTheme: Theme = isDark ? 'light' : 'dark';
    runThemeCircularTransition(nextTheme, setTheme, event.currentTarget);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      className={cn(
        'inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200/90 bg-slate-100/90 text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-200/70 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-amber-300 dark:hover:border-slate-600 dark:hover:bg-slate-700/90 dark:hover:text-amber-200',
        className,
      )}
    >
      {isDark ? (
        <SunIcon className="h-4 w-4" />
      ) : (
        <MoonIcon className="h-4 w-4" />
      )}
    </button>
  );
});
