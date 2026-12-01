'use client';

import { Button } from '@/components/ui/button';
import {
  getLoadedMessages,
  interpolateMessage,
  readClientLocale,
  type Locale,
} from '@/lib/i18n';
import './globals.css';

const GLOBAL_ERROR_FALLBACK: Readonly<
  Record<
    Locale,
    {
      title: string;
      criticalDescription: string;
      reference: string;
      tryAgain: string;
    }
  >
> = {
  bn: {
    title: 'কিছু একটা সমস্যা হয়েছে',
    criticalDescription:
      'একটি গুরুতর ত্রুটি ঘটেছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
    reference: 'রেফারেন্স: {digest}',
    tryAgain: 'আবার চেষ্টা করুন',
  },
  en: {
    title: 'Something went wrong',
    criticalDescription: 'A critical error occurred. Try again.',
    reference: 'Reference: {digest}',
    tryAgain: 'Try again',
  },
};

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = readClientLocale();
  const copy =
    getLoadedMessages(locale)?.ui.errorPages ?? GLOBAL_ERROR_FALLBACK[locale];

  return (
    <html lang={locale}>
      <body className="flex min-h-screen items-center justify-center">
        <main className="mx-auto flex max-w-md flex-col items-center gap-4 p-6 text-center">
          <h1 className="text-heading-lg">{copy.title}</h1>
          <p className="text-body text-text-secondary">
            {copy.criticalDescription}
          </p>
          {error.digest && (
            <p className="font-mono text-caption text-text-muted">
              {interpolateMessage(copy.reference, { digest: error.digest })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={reset}>{copy.tryAgain}</Button>
          </div>
        </main>
      </body>
    </html>
  );
}
