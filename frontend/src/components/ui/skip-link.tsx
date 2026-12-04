'use client';

import { useI18n } from '@/lib/i18n';

/**
 * Accessible "Skip to main content" link (`C09 §2.1` Component 01, WCAG 2.1 AA 2.4.1).
 * Visually hidden until keyboard-focused as the first tab stop on every page, jumping
 * directly to `#main-content`.
 */
export function SkipLink() {
  const { messages } = useI18n();

  return (
    <a
      href="#main-content"
      tabIndex={0}
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-action-primary-background focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-action-primary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-focus-ring focus:ring-offset-2"
    >
      {messages.common.skipToMainContent}
    </a>
  );
}
