import Link from 'next/link';
import { getServerTranslations } from '@/lib/i18n/server';

export default async function NotFound() {
  const { t } = await getServerTranslations();

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-heading-lg">{t('ui.errorPages.notFoundTitle')}</h1>
      <p className="text-body text-text-secondary">{t('ui.errorPages.notFoundDescription')}</p>
      <Link
        href="/"
        className="inline-flex h-10 items-center rounded-md bg-action-primary-background px-4 text-label-lg text-action-primary-foreground hover:bg-action-primary-background-hover"
      >
        {t('ui.errorPages.goHome')}
      </Link>
    </main>
  );
}
