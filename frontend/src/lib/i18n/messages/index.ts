import {
  DEFAULT_LOCALE,
  getFallbackLocale,
  isLocale,
  readClientLocale,
  type Locale,
} from '../config';
import type { Messages } from './en';

export type { Messages };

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

const loadedCatalogs: Partial<Record<Locale, Messages>> = {};
const pendingLoads: Partial<Record<Locale, Promise<Messages>>> = {};

/**
 * Registers a loaded `Messages` catalog for `locale` in the active-messages store
 * (populated synchronously by `<I18nProvider>`, `loadMessages()`, and test setup).
 */
export function registerLocaleMessages(locale: Locale, messages: Messages): void {
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  loadedCatalogs[resolved] = messages;
}

/**
 * Returns the loaded `Messages` catalog for `locale` if already present in memory, or `undefined`.
 */
export function getLoadedMessages(locale: Locale): Messages | undefined {
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  return loadedCatalogs[resolved];
}

/**
 * Clears loaded catalogs from the in-memory store (intended for unit tests).
 */
export function resetLoadedMessagesForTest(): void {
  delete loadedCatalogs.bn;
  delete loadedCatalogs.en;
  delete pendingLoads.bn;
  delete pendingLoads.en;
}

/**
 * Dynamically imports only the requested locale dictionary (`./bn` or `./en`),
 * ensuring both locales compile into separate lazy chunks and are never statically
 * bundled together into shared client JS.
 */
export async function loadMessages(locale: Locale): Promise<Messages> {
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  const cached = loadedCatalogs[resolved];
  if (cached) {
    return cached;
  }
  const inflight = pendingLoads[resolved];
  if (inflight) {
    return inflight;
  }

  const loadPromise = (
    resolved === 'bn'
      ? import('./bn').then((mod) => mod.bn)
      : import('./en').then((mod) => mod.en)
  )
    .then((catalog) => {
      registerLocaleMessages(resolved, catalog);
      delete pendingLoads[resolved];
      return catalog;
    })
    .catch((err) => {
      delete pendingLoads[resolved];
      throw err;
    });

  pendingLoads[resolved] = loadPromise;
  return loadPromise;
}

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
export function lookupMessage(
  messages: Messages | undefined,
  key: MessageKey,
): string {
  if (!messages) {
    return key;
  }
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
 * Creates a bound `t(key, params)` translator directly from a loaded `Messages` object.
 */
export function createTranslatorFromMessages(
  messages: Messages | undefined,
): TranslateFn {
  return (key: MessageKey, params?: InterpolationParams) =>
    interpolateMessage(lookupMessage(messages, key), params);
}

/**
 * Lightweight Proxy fallback intentionally kept instead of a static typed dictionary:
 * statically importing `en` or `bn` here would re-bundle 120–275 KiB into the shared
 * client chunk, whereas this Proxy preserves zero-bundle cold-start safety if a helper
 * accesses nested message paths before any locale dictionary has been registered.
 */
function createFallbackMessagesProxy(path = ''): unknown {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === 'symbol') {
          if (prop === Symbol.toPrimitive) {
            return () => path;
          }
          return undefined;
        }
        if (prop === 'toString' || prop === 'valueOf') {
          return () => path;
        }
        const nextPath = path ? `${path}.${prop}` : prop;
        return createFallbackMessagesProxy(nextPath);
      },
    },
  );
}

const EMPTY_MESSAGES_FALLBACK =
  createFallbackMessagesProxy() as unknown as Messages;

function resolveLoadedCatalog(locale: Locale): Messages | undefined {
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  const defaultLocale = getFallbackLocale();
  const alternateLocale: Locale = defaultLocale === 'bn' ? 'en' : 'bn';
  return (
    loadedCatalogs[resolved] ??
    loadedCatalogs[defaultLocale] ??
    loadedCatalogs[alternateLocale]
  );
}

/**
 * Returns the loaded `Messages` catalog for `locale` from the active-messages store
 * (`locale` -> default locale -> other loaded locale -> lightweight Proxy fallback)
 * without statically importing `en` or `bn` into client bundles.
 */
export function getMessages(locale: Locale = readClientLocale()): Messages {
  return resolveLoadedCatalog(locale) ?? EMPTY_MESSAGES_FALLBACK;
}

/**
 * Creates a bound `t(key, params)` function from the active-messages store for `locale`
 * (`locale` -> default locale -> other loaded locale -> key-echo fallback).
 */
export function createTranslator(
  locale: Locale = readClientLocale(),
): TranslateFn {
  return createTranslatorFromMessages(resolveLoadedCatalog(locale));
}
