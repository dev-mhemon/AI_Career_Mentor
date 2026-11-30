import {
  DEFAULT_LOCALE,
  isLocale,
  readClientLocale,
  type Locale,
} from '../config';
import { bn } from './bn';
import { en, type Messages } from './en';

export { bn, en, type Messages };

export const MESSAGE_CATALOGS: Readonly<Record<Locale, Messages>> = {
  bn,
  en,
};

export type NestedKeyOf<ObjectType extends object> = {
  [Key in keyof ObjectType & string]: ObjectType[Key] extends string
    ? `${Key}`
    : ObjectType[Key] extends object
      ? `${Key}.${NestedKeyOf<ObjectType[Key]>}`
      : never;
}[keyof ObjectType & string];

export type MessageKey = NestedKeyOf<Messages>;

export type InterpolationParams = Readonly<Record<string, string | number>>;

export type TranslateFn = (
  key: MessageKey,
  params?: InterpolationParams,
) => string;

/**
 * Replaces `{param}` tokens inside a localized template string.
 */
export function interpolateMessage(
  template: string,
  params?: InterpolationParams,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
    if (Object.hasOwn(params, token)) {
      const value = params[token];
      return value === undefined || value === null ? '' : String(value);
    }
    return match;
  });
}

/**
 * Resolves a dot-separated key from a `Messages` catalog object.
 */
export function lookupMessage(messages: Messages, key: MessageKey): string {
  const segments = key.split('.');
  let current: unknown = messages;
  for (const segment of segments) {
    if (
      current !== null &&
      typeof current === 'object' &&
      segment in (current as Record<string, unknown>)
    ) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return key;
    }
  }
  return typeof current === 'string' ? current : key;
}

/**
 * Returns the complete `Messages` dictionary for the specified `locale`
 * (or the current client/fallback locale when omitted).
 */
export function getMessages(locale: Locale = readClientLocale()): Messages {
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  return MESSAGE_CATALOGS[resolved];
}

/**
 * Creates a bound `t(key, params)` function for the given `locale`.
 */
export function createTranslator(
  locale: Locale = readClientLocale(),
): TranslateFn {
  const messages = getMessages(locale);
  return (key: MessageKey, params?: InterpolationParams) =>
    interpolateMessage(lookupMessage(messages, key), params);
}
