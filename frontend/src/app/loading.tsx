'use client';

import { useI18n } from '@/lib/i18n';

export default function Loading() {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-border-default border-t-action-primary-background motion-reduce:animate-none" />
      <span className="sr-only">{t('dashboard.loading.page')}</span>
    </div>
  );
}
