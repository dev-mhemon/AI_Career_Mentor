import {
  createTranslatorFromMessages,
  getLoadedMessages,
  interpolateMessage,
  readClientLocale,
  type Locale,
  type TranslateFn,
} from '@/lib/i18n';

const GREETING_FALLBACK: Readonly<
  Record<Locale, { guest: string; withName: string }>
> = {
  bn: { guest: 'স্বাগতম, অতিথি!', withName: 'স্বাগতম, {name}!' },
  en: { guest: 'Hello, Guest!', withName: 'Hello, {name}!' },
};

export function formatGreeting(
  name: string,
  locale: Locale = readClientLocale(),
  t?: TranslateFn,
): string {
  if (t) {
    return name
      ? t('common.greeting.withName', { name })
      : t('common.greeting.guest');
  }
  const loaded = getLoadedMessages(locale);
  if (loaded) {
    const translate = createTranslatorFromMessages(loaded);
    return name
      ? translate('common.greeting.withName', { name })
      : translate('common.greeting.guest');
  }
  const fallback = GREETING_FALLBACK[locale];
  return name
    ? interpolateMessage(fallback.withName, { name })
    : fallback.guest;
}
