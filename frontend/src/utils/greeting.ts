import { createTranslator, readClientLocale, type Locale } from '@/lib/i18n';

export function formatGreeting(
  name: string,
  locale: Locale = readClientLocale(),
): string {
  const t = createTranslator(locale);
  if (!name) return t('common.greeting.guest');
  return t('common.greeting.withName', { name });
}
