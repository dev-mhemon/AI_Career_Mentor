const BANGLA_DIGIT_OFFSET = 0x09e6;

/** Converts Bengali script digits (`০`–`৯`) to ASCII (`0`–`9`) without modifying other characters. */
export function normalizeBanglaDigits(input: string): string {
  return input.replace(/[\u09e6-\u09ef]/g, (ch) =>
    String(ch.charCodeAt(0) - BANGLA_DIGIT_OFFSET),
  );
}

const DIGIT = '[0-9\\u09e6-\\u09ef]';
const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BD_PHONE_PATTERN = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef])(?:(?:\\+?880|\\+?\\u09ee\\u09ee\\u09e6|0|\\u09e6)[\\s.-]?(?:1|\\u09e7)[3-9\\u09e9-\\u09ef]${DIGIT}{2}[\\s.-]?${DIGIT}{6})(?![0-9\\u09e6-\\u09ef])`,
  'g',
);
const INTL_PHONE_PATTERN = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef])\\+${DIGIT}{1,3}[\\s.-]?\\(?${DIGIT}{2,4}\\)?[\\s.-]?${DIGIT}{3,4}[\\s.-]?${DIGIT}{3,5}(?![0-9\\u09e6-\\u09ef])`,
  'g',
);
const PEM_PRIVATE_KEY_PATTERN =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const TRUNCATED_PEM_PRIVATE_KEY_PATTERN =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g;
const BEARER_OR_JWT_PATTERN =
  /\bBearer\s+[A-Za-z0-9._~+/=-]+|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gi;
const API_KEY_PATTERN =
  /\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ya29\.[A-Za-z0-9._-]{12,}|1\/\/[A-Za-z0-9._-]{12,}|gh[pousr]_[A-Za-z0-9]{12,}|sb_secret_[A-Za-z0-9_-]{8,}|sbp_[A-Za-z0-9]{16,}|re_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const URL_USERINFO_PATTERN =
  /((?:https?|postgres(?:ql)?|rediss?|mysql|mongodb(?:\+srv)?):\/\/)[^/\s@'"`<>]+@/gi;
const URL_SECRET_QUERY_PATTERN =
  /([?&]([A-Za-z0-9_.-]{1,64})=)(?!\[REDACTED)[^&\s#'"]+/g;

const SAFE_NON_SECRET_NORMALIZED_KEYS: ReadonlySet<string> = new Set([
  'maxtokens',
  'maxoutputtokens',
  'maxinputtokens',
  'inputtokens',
  'outputtokens',
  'totaltokens',
  'prompttokens',
  'completiontokens',
  'reasoningtokens',
  'cachedtokens',
  'cachedinputtokens',
  'cachereadtokens',
  'texttokens',
  'tokencount',
  'tokenusage',
  'tokenlimit',
  'tokenbudget',
  'canarytoken',
  'csrfheadername',
  'keycount',
  'featurekey',
  'providerkey',
  'idempotencykey',
  'attemptkey',
  'configkey',
  'sortkey',
  'daykey',
  'bucketkey',
  'secretrotationrunbook',
]);

const SENSITIVE_NORMALIZED_KEY_PATTERN =
  /(?:password|passwd|passcode|pwd|secret|token|apikey|apisecretkey|secretkey|secretaccesskey|signingkey|jwtsigningkey|clientsigningkey|servicerolekey|supabaseservicerolekey|accesskeyid|accesskey|privatekey|encryptionkey|decryptionkey|masterkey|hmackey|webhooksigningsecret|authorization|authheader|cookie|credential|ciphertext|dsn|connectionstring|connectionuri|otp|email|phone|mobile|nid|passport|(?:database|db|redis|postgres|postgresql|mysql|mongo|mongodb)(?:url|uri))$/;

const SAFE_ERROR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const SENSITIVE_ERROR_NAME_PATTERN =
  /(?:secret|token|password|passwd|apikey|bearer|jwt|privatekey|credential|signingkey|servicerole|ya29|aiza)/i;

/**
 * Sanitizes an error's `name` property before logging (`P4-006`).
 * Preserves safe ASCII exception class identifiers (`TypeError`, `DatabaseError`, etc.)
 * and replaces attacker-controlled, credential-shaped, Unicode, or overly long names
 * with `'SanitizedError'` — never logging a raw unsafe name as fallback.
 */
export function sanitizeErrorNameForLog(
  errorOrName: unknown,
  fallback = 'UnknownError',
): string {
  const safeFallback = SAFE_ERROR_NAME_PATTERN.test(fallback)
    ? fallback
    : 'UnknownError';
  const rawName =
    errorOrName instanceof Error
      ? errorOrName.name
      : typeof errorOrName === 'string'
        ? errorOrName
        : undefined;
  if (typeof rawName !== 'string' || rawName.trim().length === 0) {
    return safeFallback;
  }
  const trimmed = rawName.trim();
  if (
    !SAFE_ERROR_NAME_PATTERN.test(trimmed) ||
    SENSITIVE_ERROR_NAME_PATTERN.test(trimmed)
  ) {
    return 'SanitizedError';
  }
  return trimmed;
}

const SENSITIVE_EXACT_NORMALIZED_KEYS: ReadonlySet<string> = new Set([
  'key',
  'auth',
  'sig',
  'signature',
  'jwt',
  'bearer',
]);

/**
 * Normalizes any key name (camelCase, snake_case, kebab-case, mixed case) and classifies
 * whether it holds credentials, OAuth tokens, connection strings, or PII (`R39-REV-002`).
 * Explicitly excludes benign telemetry/routing keys (e.g. `maxTokens`, `inputTokens`, `featureKey`).
 */
export function isSensitiveKeyName(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normalized || SAFE_NON_SECRET_NORMALIZED_KEYS.has(normalized)) {
    return false;
  }
  if (SENSITIVE_EXACT_NORMALIZED_KEYS.has(normalized)) {
    return true;
  }
  return SENSITIVE_NORMALIZED_KEY_PATTERN.test(normalized);
}

// Generic bounded quoted-JSON, escaped-JSON, and key=value candidate patterns filtered through
// `isSensitiveKeyName` so camelCase (`providerAccessToken`, `clientSecret`, `googleRefreshToken`)
// and snake_case (`provider_access_token`, `client_secret`) are handled uniformly without backtracking.
const QUOTED_JSON_PAIR_PATTERN =
  /"([A-Za-z0-9_.-]{1,64})"(\s*:\s*")((?:\\.|[^"\\\r\n])*)(")/g;
const ESCAPED_JSON_PAIR_PATTERN =
  /(\\{1,4}")([A-Za-z0-9_.-]{1,64})(\\{1,4}"\s*:\s*\\{1,4}")([^\\"\r\n]*)(\\{1,4}")/g;
const GENERIC_KV_PAIR_PATTERN =
  /\b([A-Za-z][A-Za-z0-9_.-]{1,63})(\s*[:=]\s*)(?!\[REDACTED)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}\]'"`]+)/g;

const PAYMENT_CARD_CANDIDATE_PATTERN = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef])(?:${DIGIT}[\\s-]?){13,19}(?![0-9\\u09e6-\\u09ef])`,
  'g',
);
const NID_CANDIDATE_PATTERN = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef])(?:${DIGIT}{17}|${DIGIT}{13}|${DIGIT}{10})(?![0-9\\u09e6-\\u09ef])`,
  'g',
);
const TIMESTAMP_CONTEXT_BEFORE =
  /(?:timestamp|epoch|unix|date\.now|created_at|updated_at|expires_at|ttl|exp|iat|millis|milliseconds|seconds|time|utc)\s*[=:(,`'"]*\s*$/i;
const TIMESTAMP_CONTEXT_AFTER =
  /^\s*(?:ms\b|milliseconds?\b|seconds?\b|sec\b|unix\b|epoch\b)/i;
const NID_LABEL_CONTEXT_BEFORE =
  /(?:nid|national\s*id|smart\s*card|id\s*(?:no|number)|passport|birth\s*(?:reg|registration)|এনআইডি|জাতীয়\s*পরিচয়(?:\s*পত্র)?|পরিচয়পত্র|ন্যাশনাল\s*আইডি|স্মার্ট\s*কার্ড|আইডি\s*(?:নং|নম্বর)|পাসপোর্ট|জন্ম\s*নিবন্ধন)\s*[:=#-]?\s*$/i;

const MAX_RAW_STACK_INPUT_CHARS = 32_768;
const MAX_EMBEDDED_JSON_BLOCKS = 16;
const MAX_EMBEDDED_JSON_CHARS = 16_384;

function passesLuhnCheck(asciiDigits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = asciiDigits.length - 1; i >= 0; i -= 1) {
    let digit = asciiDigits.charCodeAt(i) - 48;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum > 0 && sum % 10 === 0;
}

function isPlausibleUnixTimestamp(
  rawMatch: string,
  asciiDigits: string,
  fullText: string,
  offset: number,
): boolean {
  // Bangla-script digits are never JS/Unix timestamps.
  if (/[\u09e6-\u09ef]/.test(rawMatch)) {
    return false;
  }
  if (asciiDigits.length !== 10 && asciiDigits.length !== 13) {
    return false;
  }
  const numeric = Number(asciiDigits);
  const inUnixSecRange =
    asciiDigits.length === 10 &&
    numeric >= 1_000_000_000 &&
    numeric <= 2_147_483_647;
  const inUnixMsRange =
    asciiDigits.length === 13 &&
    numeric >= 1_000_000_000_000 &&
    numeric <= 2_147_483_647_999;
  if (!inUnixSecRange && !inUnixMsRange) {
    return false;
  }

  const beforeWindow = fullText.slice(Math.max(0, offset - 48), offset);
  const afterWindow = fullText.slice(
    offset + rawMatch.length,
    offset + rawMatch.length + 24,
  );
  // Strip wrapping delimiters (` ' " ( [ whitespace) so labels like `NID: \`1700000000\``
  // always take precedence over timestamp preservation (`R39-REV-005`).
  const normalizedBefore = beforeWindow.replace(/[`'"([\s]+$/g, '');
  if (NID_LABEL_CONTEXT_BEFORE.test(normalizedBefore)) {
    return false;
  }
  const insideBackticks =
    beforeWindow.endsWith('`') && afterWindow.startsWith('`');
  return (
    insideBackticks ||
    TIMESTAMP_CONTEXT_BEFORE.test(beforeWindow) ||
    TIMESTAMP_CONTEXT_AFTER.test(afterWindow)
  );
}

/**
 * Bounded, linear-time scanner that locates complete JSON objects/arrays embedded inside
 * arbitrary prose, error messages, or stack traces (e.g. `Provider error: {"providerAccessToken":"..."}`),
 * parses them safely, and applies recursive key-normalized redaction without regex backtracking (`R39-REV-002`).
 */
function redactEmbeddedJsonSegments(input: string): string {
  if (!input.includes('{') && !input.includes('[')) {
    return input;
  }

  let out = '';
  let cursor = 0;
  let blocksProcessed = 0;
  const len = input.length;

  while (cursor < len && blocksProcessed < MAX_EMBEDDED_JSON_BLOCKS) {
    const nextBrace = input.indexOf('{', cursor);
    const nextBracket = input.indexOf('[', cursor);
    const start =
      nextBrace !== -1 && nextBracket !== -1
        ? Math.min(nextBrace, nextBracket)
        : nextBrace !== -1
          ? nextBrace
          : nextBracket;
    if (start === -1) {
      break;
    }

    const openCh = input[start]!;
    const closeCh = openCh === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    const maxEnd = Math.min(len, start + MAX_EMBEDDED_JSON_CHARS);

    for (let i = start; i < maxEnd; i += 1) {
      const ch = input[i]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === openCh) {
        depth += 1;
      } else if (ch === closeCh) {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end !== -1 && end > start + 1) {
      const candidate = input.slice(start, end + 1);
      // Only attempt JSON.parse when candidate resembles structured JSON (contains `:` or `"`)
      if (candidate.includes('"')) {
        try {
          const parsed: unknown = JSON.parse(candidate);
          if (parsed !== null && typeof parsed === 'object') {
            const redactedObj = redactLogPayload(parsed);
            out += input.slice(cursor, start) + JSON.stringify(redactedObj);
            cursor = end + 1;
            blocksProcessed += 1;
            continue;
          }
        } catch {
          // Not valid JSON (e.g. prose braces or truncated fragment); advance past opening char
        }
      }
    }

    out += input.slice(cursor, start + 1);
    cursor = start + 1;
  }

  if (cursor < len) {
    out += input.slice(cursor);
  }
  return out;
}

function redactRegexCredentialsAndPii(raw: string): string {
  const step1 = raw
    .replace(PEM_PRIVATE_KEY_PATTERN, '[REDACTED_SECRET]')
    .replace(TRUNCATED_PEM_PRIVATE_KEY_PATTERN, '[REDACTED_SECRET]')
    .replace(URL_USERINFO_PATTERN, '$1[REDACTED_CREDENTIALS]@')
    .replace(URL_SECRET_QUERY_PATTERN, (full, prefix: string, param: string) =>
      isSensitiveKeyName(param) ? `${prefix}[REDACTED_SECRET]` : full,
    )
    .replace(
      QUOTED_JSON_PAIR_PATTERN,
      (full, key: string, sep: string, val: string, quote: string) => {
        if (!isSensitiveKeyName(key) || val.startsWith('[REDACTED')) {
          return full;
        }
        return `"${key}"${sep}[REDACTED_SECRET]${quote}`;
      },
    )
    .replace(
      ESCAPED_JSON_PAIR_PATTERN,
      (
        full,
        openQuote: string,
        key: string,
        sep: string,
        val: string,
        closeQuote: string,
      ) => {
        if (!isSensitiveKeyName(key) || val.startsWith('[REDACTED')) {
          return full;
        }
        return `${openQuote}${key}${sep}[REDACTED_SECRET]${closeQuote}`;
      },
    )
    .replace(BEARER_OR_JWT_PATTERN, '[REDACTED_SECRET]')
    .replace(API_KEY_PATTERN, '[REDACTED_SECRET]')
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BD_PHONE_PATTERN, '[REDACTED_PHONE]')
    .replace(INTL_PHONE_PATTERN, '[REDACTED_PHONE]')
    .replace(PAYMENT_CARD_CANDIDATE_PATTERN, (match) => {
      const hasSeparator = /[\s-]/.test(match);
      const asciiDigits = normalizeBanglaDigits(match).replace(/[\s-]/g, '');
      if (
        asciiDigits.length >= 13 &&
        asciiDigits.length <= 19 &&
        (hasSeparator ||
          asciiDigits.length === 16 ||
          asciiDigits.length === 15) &&
        passesLuhnCheck(asciiDigits)
      ) {
        return '[REDACTED_PAYMENT_CARD]';
      }
      return match;
    });

  return step1.replace(NID_CANDIDATE_PATTERN, (match, offset: number) => {
    const asciiDigits = normalizeBanglaDigits(match);
    if (isPlausibleUnixTimestamp(match, asciiDigits, step1, offset)) {
      return match;
    }
    return '[REDACTED_NID]';
  });
}

/**
 * Redacts PII (emails, English & Bangla-digit phones, NIDs, payment cards) and
 * credentials/URL/DB URI/OAuth/embedded camelCase & snake_case JSON secrets from free text
 * before AI egress or logging while preserving technical 10/13-digit Unix timestamps in
 * non-ID contexts (`R38-AI-005`, `R39-REV-002`, `R39-REV-005`).
 */
export function redactPiiAndSecrets(raw: string): string {
  const withEmbeddedJsonRedacted = redactEmbeddedJsonSegments(raw);
  return redactRegexCredentialsAndPii(withEmbeddedJsonRedacted);
}

/**
 * Redacts PII, tokens, OAuth secrets, pure & embedded JSON credentials (camelCase and snake_case),
 * escaped JSON credentials, DB/Redis URIs, and key-value secret assignments from arbitrary strings
 * before logging (`R38-PRIV-003`, `R38-OBS-001`, `R39-REV-002`, `R39-REV-008`).
 */
export function redactSensitiveString(input: string): string {
  return redactPiiAndSecrets(input).replace(
    GENERIC_KV_PAIR_PATTERN,
    (full, key: string, sep: string) =>
      isSensitiveKeyName(key) ? `${key}${sep}[REDACTED_SECRET]` : full,
  );
}

function collectSanitizedErrorMetadata(error: Error): string | undefined {
  const rec = error as unknown as Record<string, unknown>;
  const meta: Record<string, unknown> = {};
  for (const field of [
    'code',
    'status',
    'statusCode',
    'detail',
    'hint',
    'where',
    'responseBody',
    'body',
    'data',
  ]) {
    const val = rec[field];
    if (val !== undefined && val !== null && val !== '') {
      meta[field] = redactLogPayload(val);
    }
  }
  if (rec.driverError && typeof rec.driverError === 'object') {
    meta.driverError = redactLogPayload(rec.driverError);
  }
  if (Object.keys(meta).length === 0) {
    return undefined;
  }
  try {
    return JSON.stringify(meta).slice(0, 400);
  } catch {
    return undefined;
  }
}

function sanitizeErrorTreeLines(
  error: unknown,
  maxLines: number,
  seen: Set<unknown>,
  depth: number,
): string[] {
  if (error === undefined || error === null || depth > 3) {
    return [];
  }
  if (typeof error === 'object') {
    if (seen.has(error)) {
      return [
        depth === 0
          ? '[CYCLIC_ERROR_CAUSE]'
          : 'Caused by: [CYCLIC_ERROR_CAUSE]',
      ];
    }
    seen.add(error);
  }

  const chunks: string[] = [];

  if (error instanceof Error) {
    const safeName = sanitizeErrorNameForLog(error, 'Error');
    // 1. Obtain COMPLETE stack/message (bounded only at high safety cap before redaction).
    const rawStack =
      typeof error.stack === 'string' && error.stack.length > 0
        ? error.stack
        : `${safeName}: ${error.message || 'Unknown error'}`;
    // Replace untrusted raw error.name prefix on the first stack line when unsafe (`P4-006`).
    const normalizedRawFull = (
      typeof error.name === 'string' &&
      error.name.length > 0 &&
      error.name !== safeName &&
      rawStack.startsWith(error.name)
        ? `${safeName}${rawStack.slice(error.name.length)}`
        : rawStack
    ).slice(0, MAX_RAW_STACK_INPUT_CHARS);
    // 2. Redact the COMPLETE content BEFORE line/character truncation.
    const sanitizedFull = redactSensitiveString(normalizedRawFull);
    const lineLimit =
      depth === 0 ? maxLines : Math.max(2, Math.floor(maxLines / 2));
    const boundedLines = sanitizedFull
      .split('\n')
      .slice(0, lineLimit)
      .join('\n');
    const metaJson = collectSanitizedErrorMetadata(error);
    const entry = metaJson
      ? `${boundedLines}\nMetadata: ${metaJson}`
      : boundedLines;
    chunks.push(depth === 0 ? entry : `Caused by: ${entry}`);

    // 3. Handle AggregateError / multi-error containers (`R39-REV-008`).
    const childErrors = (error as Error & { errors?: unknown }).errors;
    if (Array.isArray(childErrors)) {
      for (const child of childErrors.slice(0, 5)) {
        chunks.push(
          ...sanitizeErrorTreeLines(child, maxLines, seen, depth + 1),
        );
      }
    }

    // 4. Recurse into nested `cause` chain with cycle guard.
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause !== undefined && cause !== null) {
      chunks.push(...sanitizeErrorTreeLines(cause, maxLines, seen, depth + 1));
    }
    return chunks;
  }

  const rawText =
    typeof error === 'object'
      ? (() => {
          try {
            return JSON.stringify(redactLogPayload(error));
          } catch {
            return String(error);
          }
        })()
      : String(error);
  const sanitizedNonError = redactSensitiveString(
    rawText.slice(0, MAX_RAW_STACK_INPUT_CHARS),
  );
  chunks.push(
    depth === 0 ? sanitizedNonError : `Caused by: ${sanitizedNonError}`,
  );
  return chunks;
}

/**
 * Sanitizes an unknown error's COMPLETE stack, metadata, `AggregateError.errors`, and nested
 * `cause` chain BEFORE applying line and character truncation limits so multiline secrets
 * (e.g., PEM private keys, camelCase/embedded JSON credentials, or secrets on later stack lines)
 * cannot evade redaction (`R39-REV-008`).
 */
export function sanitizeStackForLog(
  error: unknown,
  maxLines = 8,
  maxChars = 1200,
): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const chunks = sanitizeErrorTreeLines(error, maxLines, new Set<unknown>(), 0);
  const combined = chunks.join('\n').trim();
  return combined.length > 0 ? combined.slice(0, maxChars) : undefined;
}

/**
 * Sanitizes any thrown value (`Error`, `AggregateError`, or non-`Error` object/primitive)
 * into a bounded single string safe for `Logger.error` / `Logger.warn` calls (`R39-REV-008`).
 */
export function formatSanitizedErrorForLog(
  error: unknown,
  maxLines = 8,
  maxChars = 1200,
): string {
  const stack = sanitizeStackForLog(error, maxLines, maxChars);
  if (stack) {
    return stack;
  }
  const summary = sanitizeErrorForLog(error);
  return `${summary.name}: ${summary.message}`.slice(0, maxChars);
}

/**
 * Sanitizes an unknown error into a safe loggable summary without SQL bind parameters,
 * raw credentials, JWTs, OAuth tokens, embedded JSON secrets, DB/Redis URIs, or user PII.
 */
export function sanitizeErrorForLog(error: unknown): {
  name: string;
  message: string;
  code?: string;
  cause?: string;
} {
  if (error instanceof Error) {
    const safeName = sanitizeErrorNameForLog(error, 'Error');
    const rec = error as Error & { code?: unknown; cause?: unknown };
    let causeSummary: string | undefined;
    if (rec.cause !== undefined && rec.cause !== null) {
      const causeText =
        rec.cause === error
          ? '[CYCLIC_ERROR_CAUSE]'
          : rec.cause instanceof Error
            ? `${sanitizeErrorNameForLog(rec.cause, 'Error')}: ${rec.cause.message || 'Unknown error'}`
            : typeof rec.cause === 'object'
              ? (() => {
                  try {
                    return JSON.stringify(redactLogPayload(rec.cause));
                  } catch {
                    return String(rec.cause);
                  }
                })()
              : String(rec.cause);
      causeSummary = redactSensitiveString(
        causeText.slice(0, MAX_RAW_STACK_INPUT_CHARS),
      ).slice(0, 240);
    }
    return {
      name: safeName,
      message: redactSensitiveString(
        (error.message || 'Unknown error').slice(0, MAX_RAW_STACK_INPUT_CHARS),
      ).slice(0, 500),
      ...(typeof rec.code === 'string' && rec.code.length > 0
        ? { code: redactSensitiveString(rec.code).slice(0, 64) }
        : {}),
      ...(causeSummary ? { cause: causeSummary } : {}),
    };
  }
  const rawText =
    typeof error === 'object' && error !== null
      ? (() => {
          try {
            return JSON.stringify(redactLogPayload(error));
          } catch {
            return String(error);
          }
        })()
      : String(error ?? 'Unknown error');
  return {
    name: 'NonErrorThrow',
    message: redactSensitiveString(
      rawText.slice(0, MAX_RAW_STACK_INPUT_CHARS),
    ).slice(0, 500),
  };
}

/**
 * Recursively strips sensitive keys (normalized across camelCase, snake_case, and kebab-case)
 * and redacts PII/secrets inside structured log metadata with cycle protection (`R39-REV-002`, `R39-REV-008`).
 */
export function redactLogPayload(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet<object>(),
): unknown {
  if (depth > 6) {
    return '[TRUNCATED]';
  }
  if (typeof value === 'string') {
    return redactSensitiveString(value);
  }
  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (value instanceof Error) {
    return sanitizeErrorForLog(value);
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);
    if (Array.isArray(value)) {
      return value.map((item) => redactLogPayload(item, depth + 1, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKeyName(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactLogPayload(val, depth + 1, seen);
      }
    }
    return out;
  }
  return redactSensitiveString(String(value));
}
