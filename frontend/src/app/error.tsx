'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();

  useEffect(() => {
    // Digest only; never log message/content that may carry user data.
    if (error.digest) console.error('route error digest', error.digest);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-heading-lg">{t('ui.errorPages.title')}</h1>
      <p className="text-body text-text-secondary">{t('ui.errorPages.description')}</p>
      {error.digest && (
        <p className="font-mono text-caption text-text-muted">
          {t('ui.errorPages.reference', { digest: error.digest })}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button onClick={reset}>{t('ui.errorPages.tryAgain')}</Button>
      </div>
    </main>
  );
}
