'use client';

import { Button } from '@/components/ui/button';
import { createTranslator, readClientLocale } from '@/lib/i18n';
import './globals.css';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = readClientLocale();
  const t = createTranslator(locale);

  return (
    <html lang={locale}>
      <body className="flex min-h-screen items-center justify-center">
        <main className="mx-auto flex max-w-md flex-col items-center gap-4 p-6 text-center">
          <h1 className="text-heading-lg">{t('ui.errorPages.title')}</h1>
          <p className="text-body text-text-secondary">{t('ui.errorPages.criticalDescription')}</p>
          {error.digest && (
            <p className="font-mono text-caption text-text-muted">
              {t('ui.errorPages.reference', { digest: error.digest })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={reset}>{t('ui.errorPages.tryAgain')}</Button>
          </div>
        </main>
      </body>
    </html>
  );
}
