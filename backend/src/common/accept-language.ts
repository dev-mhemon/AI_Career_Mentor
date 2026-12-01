export type BinaryUiLanguage = 'bn' | 'en';
export type ContentLanguage = 'bn' | 'en' | 'mixed';

const VALID_QVALUE_PATTERN = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;
const VALID_LANG_RANGE_PATTERN = /^(?:\*|[a-z]{1,8}(?:-[a-z0-9]{1,8})*)$/;
const BANGLA_LANG_TAG_PATTERN = /^bn(?:-|$)/;
const ENGLISH_LANG_TAG_PATTERN = /^en(?:-|$)/;

function normalizeHeaderInput(
  acceptLanguage?: string | readonly string[],
): string | undefined {
  if (typeof acceptLanguage === 'string') {
    return acceptLanguage;
  }
  if (Array.isArray(acceptLanguage)) {
    const joined = acceptLanguage
      .filter((entry): entry is string => typeof entry === 'string')
      .join(', ');
    return joined || undefined;
  }
  return undefined;
}

function matchSupportedLanguage(
  tag: string,
  allowMixed: boolean,
): ContentLanguage | null {
  if (BANGLA_LANG_TAG_PATTERN.test(tag)) {
    return 'bn';
  }
  if (ENGLISH_LANG_TAG_PATTERN.test(tag)) {
    return 'en';
  }
  if (allowMixed && tag === 'mixed') {
    return 'mixed';
  }
  return null;
}

function parsePreferredAcceptLanguage(
  acceptLanguage: string | readonly string[] | undefined,
  allowMixed: boolean,
): ContentLanguage {
  const rawHeader = normalizeHeaderInput(acceptLanguage);
  if (!rawHeader || !rawHeader.trim()) {
    return 'en';
  }

  let bestLanguage: ContentLanguage | null = null;
  let bestQuality = 0;

  for (const rawPart of rawHeader.split(',')) {
    const trimmedPart = rawPart.trim();
    if (!trimmedPart) {
      continue;
    }

    const [rawTag, ...params] = trimmedPart.split(';');
    const tag = rawTag.trim().toLowerCase();
    if (!tag || !VALID_LANG_RANGE_PATTERN.test(tag)) {
      continue;
    }

    let quality = 1;
    let valid = true;
    let seenQ = false;

    for (const rawParam of params) {
      const param = rawParam.trim();
      if (!param) {
        continue;
      }
      const qMatch = /^q\s*=\s*(.*)$/i.exec(param);
      if (qMatch) {
        if (seenQ) {
          valid = false;
          break;
        }
        seenQ = true;
        const rawQ = qMatch[1].trim();
        if (!VALID_QVALUE_PATTERN.test(rawQ)) {
          valid = false;
          break;
        }
        quality = Number(rawQ);
      }
    }

    if (!valid || quality <= 0) {
      continue;
    }

    const matched = matchSupportedLanguage(tag, allowMixed);
    if (matched === null) {
      continue;
    }

    if (quality > bestQuality) {
      bestQuality = quality;
      bestLanguage = matched;
    }
  }

  return bestLanguage ?? 'en';
}

/**
 * Resolves a binary UI language (`'bn' | 'en'`) from an RFC 9110 `Accept-Language` header.
 * Ignores unsupported tags and `q <= 0`, selects the highest `q` value with left-to-right
 * tie-breaking, and defaults to `'en'` when no supported tag has `q > 0`.
 */
export function resolveBinaryUiLanguage(
  acceptLanguage?: string | readonly string[],
): BinaryUiLanguage {
  return parsePreferredAcceptLanguage(acceptLanguage, false) === 'bn'
    ? 'bn'
    : 'en';
}

/**
 * Convenience predicate returning `true` when the resolved binary UI language is `'bn'`.
 */
export function isBanglaAcceptLanguage(
  acceptLanguage?: string | readonly string[],
): boolean {
  return resolveBinaryUiLanguage(acceptLanguage) === 'bn';
}

/**
 * Resolves a content/job language (`'bn' | 'en' | 'mixed'`) from an RFC 9110 `Accept-Language`
 * header. Supports `'bn'` (`bn` / `bn-*`), `'en'` (`en` / `en-*`), and an explicit `'mixed'`
 * token when intentionally sent; ignores unsupported tags and `q <= 0`, picks the highest `q`
 * value with left-to-right tie-breaking, and defaults to `'en'`.
 */
export function resolveContentLanguage(
  acceptLanguage?: string | readonly string[],
): ContentLanguage {
  return parsePreferredAcceptLanguage(acceptLanguage, true);
}
