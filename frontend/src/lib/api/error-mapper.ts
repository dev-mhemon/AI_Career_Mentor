/** Central mapper: ApiError / UnauthorizedError / NetworkError -> UI-ready error model. Pure; no I/O. */
import {
  createTranslator,
  createTranslatorFromMessages,
  getLoadedMessages,
  interpolateMessage,
  readClientLocale,
  type InterpolationParams,
  type Locale,
  type MessageKey,
  type Messages,
} from '@/lib/i18n';
import { ApiError, NetworkError } from './client';
import type {
  M05OperationInput,
  M05OperationName,
  M05OperationOutput,
} from './client';

export type ErrorTone = 'error' | 'warning' | 'info';
export type MappedErrorMessageSource = 'catalog' | 'backend';

export interface MappedError {
  /** Clear user-facing copy. */
  message: string;
  /** Provenance of `message`: `'catalog'` when sourced from i18n messages, `'backend'` when echoed from server payload. */
  messageSource?: MappedErrorMessageSource;
  /** Exact i18n catalog key when `messageSource === 'catalog'`, enabling accurate re-localization across Server Action boundaries. */
  catalogKey?: MessageKey;
  tone: ErrorTone;
  status: number | null;
  code?: string;
  /** field -> message, from details[] (400/422). */
  fieldErrors: Record<string, string>;
  /** Seconds for live countdown (423/429). */
  retryAfterSeconds: number | null;
  retryable: boolean;
  /** Present on 5xx for support. */
  requestId?: string;
  /** Caller should send user to sign-in. */
  requiresSignIn: boolean;
}

function fieldErrorsOf(err: ApiError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of err.details ?? [])
    if (d.field && !(d.field in out)) out[d.field] = d.message;
  return out;
}

export const INVALID_CREDENTIALS_MESSAGE =
  'Please verify your credentials. The password entered is incorrect.';

type SafeCodeKey = keyof Messages['errors']['safeCodes'];
type M05CodeKey = keyof Messages['errors']['m05Codes'];

/**
 * Metadata for M04 AI/Job and M06–M12 domain error codes (`C05` §16.4 / §16.5 / §16.6).
 * Message text is resolved from the active locale catalog (`messages.errors.safeCodes`).
 */
const SAFE_CODE_META: Readonly<
  Record<SafeCodeKey, { tone: ErrorTone; retryable: boolean }>
> = {
  AI_TIMEOUT: { tone: 'warning', retryable: true },
  AI_SERVICE_ERROR: { tone: 'error', retryable: true },
  AI_GENERATION_FAILED: { tone: 'error', retryable: true },
  AI_VALIDATION_FAILED: { tone: 'error', retryable: true },
  AI_BUDGET_EXHAUSTED: { tone: 'warning', retryable: true },
  JOB_NOT_FOUND: { tone: 'warning', retryable: false },
  IDEMPOTENCY_KEY_REUSED: { tone: 'warning', retryable: false },
  STALE_JOB_INPUT: { tone: 'warning', retryable: false },
  DRAFT_STALE: { tone: 'warning', retryable: false },
  STALE_VERSION: { tone: 'warning', retryable: false },
  LARGE_ROADMAP_CONFIRMATION_REQUIRED: { tone: 'warning', retryable: false },
  RESOURCE_CONFLICT: { tone: 'warning', retryable: false },
  ROADMAP_LIMIT_REACHED: { tone: 'warning', retryable: false },
  INVALID_STATE_TRANSITION: { tone: 'warning', retryable: false },
  RESOURCE_NOT_FOUND: { tone: 'warning', retryable: false },
  VERSION_NOT_FOUND: { tone: 'warning', retryable: false },
  NO_OPEN_DRAFT: { tone: 'warning', retryable: false },
  PROFILE_INCOMPLETE: { tone: 'warning', retryable: false },
  GOAL_NOT_CONFIRMED: { tone: 'warning', retryable: false },
  LEVEL_NOT_CONFIRMED: { tone: 'warning', retryable: false },
  ROADMAP_EXISTS_FOR_GOAL: { tone: 'warning', retryable: false },
  FEATURE_DISABLED: { tone: 'info', retryable: false },
  RATE_LIMIT_EXCEEDED: { tone: 'warning', retryable: true },
  DAILY_PLAN_NOT_FOUND: { tone: 'info', retryable: false },
  NO_FOCUS_ROADMAP: { tone: 'info', retryable: false },
  DAILY_PLAN_EXISTS: { tone: 'warning', retryable: false },
  LEARNING_HOURS_REQUIRED: { tone: 'warning', retryable: false },
  ROADMAP_NOT_LOCKED: { tone: 'warning', retryable: false },
  ROADMAP_ARCHIVED: { tone: 'warning', retryable: false },
  MERGE_ALREADY_PROPOSED: { tone: 'warning', retryable: false },
  MERGE_NOT_PENDING: { tone: 'warning', retryable: false },
  MERGE_EXPANSION_ACK_REQUIRED: { tone: 'warning', retryable: false },
  LEVEL_UNCHANGED: { tone: 'warning', retryable: false },
  UNDO_NOT_AVAILABLE: { tone: 'info', retryable: false },
  PLAN_ITEM_NOT_AVAILABLE: { tone: 'warning', retryable: false },
  QUIZ_NOT_STARTED: { tone: 'warning', retryable: false },
  QUIZ_NOT_SUBMITTED: { tone: 'info', retryable: false },
  QUIZ_ALREADY_SUBMITTED: { tone: 'info', retryable: false },
  NO_ANSWERS_SUBMITTED: { tone: 'warning', retryable: false },
  UNANSWERED_CONFIRMATION_REQUIRED: { tone: 'warning', retryable: false },
  QUESTION_NOT_IN_QUIZ: { tone: 'warning', retryable: false },
  RETRY_LIMIT_REACHED: { tone: 'info', retryable: false },
  REVIEW_NOT_RETRYABLE: { tone: 'info', retryable: false },
  RAW_RESPONSE_EXPIRED: { tone: 'info', retryable: false },
  CONVERSATION_NOT_FOUND: { tone: 'warning', retryable: false },
  UNSUPPORTED_LANGUAGE: { tone: 'warning', retryable: false },
  TARGET_NOT_RATABLE: { tone: 'warning', retryable: false },
  TARGET_NOT_FOUND: { tone: 'warning', retryable: false },
  REPORT_ALREADY_SUBMITTED: { tone: 'info', retryable: false },
  ADMIN_REQUIRED: { tone: 'error', retryable: false },
  CANNOT_MODIFY_ADMIN: { tone: 'warning', retryable: false },
  STATUS_UNCHANGED: { tone: 'info', retryable: false },
  UNKNOWN_FEATURE: { tone: 'warning', retryable: false },
};

/**
 * Metadata for M05 profile & career-goal error codes (`C05` §14.3/§14.4/§16).
 * Message text is resolved from the active locale catalog (`messages.errors.m05Codes`).
 */
const M05_SAFE_META: Readonly<
  Record<M05CodeKey, { tone: ErrorTone; retryable: boolean }>
> = {
  OUT_OF_SCOPE_GOAL: { tone: 'warning', retryable: false },
  NON_TECH_GOAL: { tone: 'warning', retryable: false },
  CLARIFICATION_LIMIT_REACHED: { tone: 'info', retryable: false },
  GOAL_ALREADY_CONFIRMED: { tone: 'warning', retryable: false },
  ROLE_MISMATCH: { tone: 'error', retryable: false },
  ROADMAP_LIMIT_REACHED: { tone: 'warning', retryable: false },
  SKILL_NOT_FOUND: { tone: 'warning', retryable: false },
  FEATURE_DISABLED: { tone: 'warning', retryable: false },
  INVALID_STATE_TRANSITION: { tone: 'warning', retryable: false },
  STALE_VERSION: { tone: 'warning', retryable: false },
  RESOURCE_NOT_FOUND: { tone: 'warning', retryable: false },
};

export interface MapApiErrorOptions {
  channel?: 'email' | 'phone';
  feature?:
    | 'mentor'
    | 'roadmap'
    | 'learning'
    | 'quiz'
    | 'technology_update';
  locale?: Locale;
  messages?: Messages;
}

export type MapApiErrorBaseOptions = Omit<
  MapApiErrorOptions,
  'locale' | 'messages'
>;

export function mapApiError(
  error: unknown,
  options?: MapApiErrorOptions,
): MappedError {
  const locale = options?.locale ?? readClientLocale();
  const t = options?.messages
    ? createTranslatorFromMessages(options.messages)
    : createTranslator(locale);
  const catalogMsg = (
    key: MessageKey,
    params?: InterpolationParams,
  ): Pick<MappedError, 'message' | 'messageSource' | 'catalogKey'> => ({
    message: t(key, params),
    messageSource: 'catalog',
    catalogKey: key,
  });
  const backendMsg = (
    message: string,
  ): Pick<MappedError, 'message' | 'messageSource' | 'catalogKey'> => ({
    message,
    messageSource: 'backend',
    catalogKey: undefined,
  });

  const base: MappedError = {
    ...catalogMsg('errors.generic'),
    tone: 'error',
    status: null,
    fieldErrors: {},
    retryAfterSeconds: null,
    retryable: true,
    requiresSignIn: false,
  };

  if (error instanceof NetworkError) {
    return {
      ...base,
      ...catalogMsg('errors.network'),
      tone: 'warning',
    };
  }
  if (!(error instanceof ApiError)) return base;

  const s = error.statusCode;
  const rawMessage = error.message ?? '';
  const hasBackendMessage = rawMessage.trim().length > 0;
  const m: MappedError = {
    ...base,
    status: s,
    code: error.code,
    fieldErrors: fieldErrorsOf(error),
    retryAfterSeconds: error.retryAfterSeconds,
    retryable: error.retryable,
    requestId: error.requestId,
  };

  if (error.code === 'FEATURE_DISABLED' && options?.feature === 'mentor') {
    return {
      ...m,
      ...catalogMsg('errors.featureOverrides.mentorDisabled'),
      tone: 'info',
      retryable: false,
    };
  }

  if (
    error.code === 'FEATURE_DISABLED' &&
    options?.feature === 'technology_update'
  ) {
    return {
      ...m,
      ...catalogMsg('errors.featureOverrides.techUpdateDisabled'),
      tone: 'info',
      retryable: false,
    };
  }

  if (
    error.code === 'RESOURCE_NOT_FOUND' &&
    options?.feature === 'technology_update'
  ) {
    return {
      ...m,
      ...catalogMsg('errors.featureOverrides.techUpdateNotFound'),
      tone: 'warning',
      retryable: false,
    };
  }

  if (error.code && Object.hasOwn(M05_SAFE_META, error.code)) {
    const codeKey = error.code as M05CodeKey;
    const safe = M05_SAFE_META[codeKey];
    return {
      ...m,
      ...catalogMsg(`errors.m05Codes.${codeKey}` as MessageKey),
      tone: safe.tone,
      retryable: safe.retryable,
    };
  }

  if (error.code && Object.hasOwn(SAFE_CODE_META, error.code)) {
    const codeKey = error.code as SafeCodeKey;
    const safe = SAFE_CODE_META[codeKey];
    return {
      ...m,
      ...catalogMsg(`errors.safeCodes.${codeKey}` as MessageKey),
      tone: safe.tone,
      retryable: safe.retryable,
    };
  }

  if (s === 400 || s === 422) {
    return {
      ...m,
      ...(Object.keys(m.fieldErrors).length
        ? catalogMsg('errors.fixHighlightedFields')
        : hasBackendMessage
          ? backendMsg(rawMessage)
          : catalogMsg('errors.checkInput')),
      retryable: false,
    };
  }
  if (s === 401) {
    if (
      error.code === 'AUTH_USER_NOT_FOUND' ||
      error.code === 'ACCOUNT_NOT_FOUND' ||
      error.code === 'USER_NOT_FOUND' ||
      error.code === 'ACCOUNT_DELETED' ||
      (error.code === 'AUTH_REQUIRED' &&
        /no account found|account.*not found|user.*not found|deleted/i.test(
          rawMessage,
        ))
    ) {
      return {
        ...m,
        ...(hasBackendMessage
          ? backendMsg(rawMessage)
          : catalogMsg('errors.noAccountEmail')),
        requiresSignIn: false,
        retryable: false,
      };
    }
    if (
      error.code === 'AUTH_INVALID_CREDENTIALS' ||
      error.code === 'INVALID_CREDENTIALS'
    ) {
      const useCatalog =
        !hasBackendMessage || /^invalid credentials/i.test(rawMessage.trim());
      return {
        ...m,
        ...(useCatalog
          ? catalogMsg('errors.invalidCredentials')
          : backendMsg(rawMessage)),
        requiresSignIn: false,
        retryable: false,
      };
    }
    return {
      ...m,
      ...catalogMsg('errors.sessionExpired'),
      requiresSignIn: true,
      retryable: false,
    };
  }
  if (s === 403) {
    return {
      ...m,
      ...catalogMsg('errors.forbidden'),
      retryable: false,
    };
  }
  if (s === 404) {
    const isAccountNotFound =
      error.code === 'AUTH_USER_NOT_FOUND' ||
      error.code === 'ACCOUNT_NOT_FOUND' ||
      error.code === 'USER_NOT_FOUND' ||
      error.code === 'ACCOUNT_DELETED';
    return {
      ...m,
      ...(hasBackendMessage
        ? backendMsg(rawMessage)
        : catalogMsg(
            isAccountNotFound ? 'errors.noAccountEmail' : 'errors.notFound',
          )),
      retryable: false,
    };
  }
  if (s === 409) {
    let resolvedCopy = hasBackendMessage
      ? backendMsg(rawMessage)
      : catalogMsg('errors.conflict');
    if (error.code === 'CONTACT_ALREADY_REGISTERED') {
      const inferredChannel =
        options?.channel ??
        (error.details?.some((d) => d.field === 'phone')
          ? 'phone'
          : error.details?.some((d) => d.field === 'email')
            ? 'email'
            : undefined);
      if (inferredChannel === 'phone') {
        resolvedCopy = catalogMsg('errors.phoneAlreadyRegistered');
      } else if (inferredChannel === 'email') {
        resolvedCopy = catalogMsg('errors.emailAlreadyRegistered');
      } else if (
        !hasBackendMessage ||
        /^contact already registered\.?$/i.test(rawMessage.trim())
      ) {
        resolvedCopy = catalogMsg('errors.contactAlreadyRegistered');
      }
    }
    return {
      ...m,
      ...resolvedCopy,
      tone: 'warning',
      retryable: false,
    };
  }
  if (s === 423 || s === 429) {
    const wait = m.retryAfterSeconds;
    return {
      ...m,
      ...catalogMsg(
        s === 423 ? 'errors.tooManyAttemptsLocked' : 'errors.tooManyRequests',
      ),
      tone: 'warning',
      retryable: wait !== null || error.retryable,
    };
  }
  if (s >= 500) {
    return {
      ...m,
      ...(m.requestId
        ? catalogMsg('errors.serverErrorWithRef', { requestId: m.requestId })
        : catalogMsg('errors.serverError')),
      retryable: true,
    };
  }
  return {
    ...m,
    ...(hasBackendMessage
      ? backendMsg(rawMessage)
      : catalogMsg('errors.generic')),
  };
}

/**
 * Locale-independent error source stored in React state instead of a frozen
 * pre-translated `MappedError` string, then resolved during render via `resolveApiError()`.
 */
export type ApiErrorSource =
  | { kind: 'raw'; error: unknown; options?: MapApiErrorBaseOptions }
  | { kind: 'mapped'; error: MappedError; options?: MapApiErrorBaseOptions };

export function rawApiError(
  error: unknown,
  options?: MapApiErrorBaseOptions,
): ApiErrorSource {
  return options ? { kind: 'raw', error, options } : { kind: 'raw', error };
}

export function mappedApiErrorSource(
  error: MappedError,
  options?: MapApiErrorBaseOptions,
): ApiErrorSource {
  return options ? { kind: 'mapped', error, options } : { kind: 'mapped', error };
}

/**
 * Re-localizes a `MappedError` (e.g. returned across a Server Action boundary)
 * into the active `locale` / `messages` while preserving non-catalog backend messages
 * and structured metadata (`fieldErrors`, `retryAfterSeconds`, `requestId`).
 */
export function localizeMappedError(
  mapped: MappedError,
  options?: MapApiErrorOptions,
): MappedError {
  const locale = options?.locale ?? readClientLocale();
  const t = options?.messages
    ? createTranslatorFromMessages(options.messages)
    : createTranslator(locale);

  if (
    mapped.status === 409 &&
    mapped.code === 'CONTACT_ALREADY_REGISTERED' &&
    options?.channel
  ) {
    const channelKey: MessageKey =
      options.channel === 'phone'
        ? 'errors.phoneAlreadyRegistered'
        : 'errors.emailAlreadyRegistered';
    return {
      ...mapped,
      message: t(channelKey),
      messageSource: 'catalog',
      catalogKey: channelKey,
      tone: 'warning',
    };
  }

  if (mapped.messageSource === 'backend') {
    return { ...mapped };
  }

  if (mapped.messageSource === 'catalog' && mapped.catalogKey) {
    let effectiveKey: MessageKey = mapped.catalogKey;
    let tone = mapped.tone;
    if (mapped.code === 'FEATURE_DISABLED' && options?.feature === 'mentor') {
      effectiveKey = 'errors.featureOverrides.mentorDisabled';
      tone = 'info';
    } else if (
      mapped.code === 'FEATURE_DISABLED' &&
      options?.feature === 'technology_update'
    ) {
      effectiveKey = 'errors.featureOverrides.techUpdateDisabled';
      tone = 'info';
    } else if (
      mapped.code === 'RESOURCE_NOT_FOUND' &&
      options?.feature === 'technology_update'
    ) {
      effectiveKey = 'errors.featureOverrides.techUpdateNotFound';
      tone = 'warning';
    }

    const localizedMessage =
      effectiveKey === 'errors.serverErrorWithRef' && mapped.requestId
        ? t(effectiveKey, { requestId: mapped.requestId })
        : t(effectiveKey);

    return {
      ...mapped,
      message: localizedMessage,
      messageSource: 'catalog',
      catalogKey: effectiveKey,
      tone,
    };
  }

  if (mapped.status === null && !mapped.code) {
    const fallbackKey: MessageKey =
      mapped.tone === 'warning' ? 'errors.network' : 'errors.generic';
    return {
      ...mapped,
      message: t(fallbackKey),
      messageSource: 'catalog',
      catalogKey: fallbackKey,
    };
  }

  const fieldDetails = Object.entries(mapped.fieldErrors).map(
    ([field, message]) => ({
      field,
      code: 'VALIDATION_FAILED',
      message,
    }),
  );
  const synthetic = new ApiError(
    mapped.status ?? 400,
    mapped.messageSource === 'catalog' ? '' : mapped.message,
    mapped.code,
    mapped.requestId,
    fieldDetails,
    mapped.retryable,
    mapped.retryAfterSeconds,
  );
  const remapped = mapApiError(synthetic, options);
  return {
    ...remapped,
    fieldErrors: mapped.fieldErrors,
    retryAfterSeconds: mapped.retryAfterSeconds,
    requestId: mapped.requestId,
  };
}

/**
 * Resolves a stored `ApiErrorSource` into a fresh `MappedError` for the current `locale` / `messages`.
 */
export function resolveApiError(
  source: ApiErrorSource | null | undefined,
  options?: MapApiErrorOptions,
): MappedError | null {
  if (!source) return null;
  if (source.kind === 'raw') {
    return mapApiError(source.error, { ...source.options, ...options });
  }
  return localizeMappedError(source.error, { ...source.options, ...options });
}

/** Serializable result envelope returned by server-action glue to client components. */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: MappedError };

/** Converts any thrown value into a serializable, UI-safe failure result. */
export function toActionFailure(
  error: unknown,
  locale?: Locale,
  messages?: Messages,
): { ok: false; error: MappedError } {
  return { ok: false, error: mapApiError(error, { locale, messages }) };
}

/**
 * Server-action-shaped invoker injected into M05 client forms by their Server Component page.
 * Keeps access tokens server-side; failures arrive already mapped to safe copy.
 */
export type M05Invoke = <K extends M05OperationName>(
  op: K,
  input: M05OperationInput<K>,
) => Promise<ActionResult<M05OperationOutput<K>>>;

/**
 * Input is never cleared on error: callers keep their own form values and only
 * merge `fieldErrors` for display. This helper makes that contract explicit.
 */
export function preserveInput<T extends Record<string, unknown>>(
  values: T,
  _error: MappedError,
): T {
  void _error;
  return values;
}

/** Serializable field-level translation identity (plain key or key + interpolation params). */
export type FieldErrorKeySpec =
  | MessageKey
  | { key: MessageKey; params?: InterpolationParams };

/** Shape of failing server-action results (AuthActionResult subset). */
export interface ActionErrorLike {
  error?: string;
  /** Stable typed i18n catalog key for live locale re-resolution across Server Action boundaries. */
  errorKey?: MessageKey;
  /** Optional interpolation parameters paired with `errorKey` (e.g. `{ min: 8 }`). */
  errorParams?: InterpolationParams;
  status?: number;
  code?: string;
  retryAfterSeconds?: number;
  fieldErrors?: Record<string, string>;
  /** Stable typed field-level i18n catalog keys paired with `fieldErrors`. */
  fieldErrorKeys?: Record<string, FieldErrorKeySpec>;
  otpConsumed?: boolean;
  accountReadyForSignin?: boolean;
}

const BANGLA_SCRIPT_RE = /[\u0980-\u09ff]/;
const CONSUMED_RESET_CODE_INSTRUCTION_RE =
  /do not resubmit the reset code|password was updated, but/i;
const CANONICAL_ACTION_CATALOG_CODES = new Set([
  'AUTH_INVALID_CREDENTIALS',
  'INVALID_CREDENTIALS',
  'CONTACT_ALREADY_REGISTERED',
]);

function isKnownCatalogErrorCode(code: string | undefined): boolean {
  if (!code) return false;
  return (
    Object.hasOwn(M05_SAFE_META, code) || Object.hasOwn(SAFE_CODE_META, code)
  );
}

/**
 * Safely resolves a dot-separated catalog key against a loaded `Messages` dictionary
 * using own-property traversal only (rejects unknown keys and prototype properties).
 */
function resolveCatalogMessage(
  messages: Messages | undefined,
  key: unknown,
): string | null {
  if (!messages || typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  const segments = trimmed.split('.');
  let current: unknown = messages;
  for (const segment of segments) {
    if (
      !segment ||
      current === null ||
      typeof current !== 'object' ||
      !Object.hasOwn(current, segment)
    ) {
      return null;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === 'string' && current.length > 0 ? current : null;
}

/**
 * Resolves a single server-action field error against the active locale/messages catalog
 * when a trusted typed `FieldErrorKeySpec` is present, falling back safely to `rawError`.
 */
export function resolveFieldError(
  rawError: string | undefined,
  keySpec: FieldErrorKeySpec | undefined,
  locale?: Locale,
  messages?: Messages,
): string | undefined {
  if (keySpec !== undefined) {
    const effectiveLocale = locale ?? readClientLocale();
    const activeMessages = messages ?? getLoadedMessages(effectiveLocale);
    const key = typeof keySpec === 'string' ? keySpec : keySpec.key;
    const params = typeof keySpec === 'string' ? undefined : keySpec.params;
    const template = resolveCatalogMessage(activeMessages, key);
    if (template !== null) {
      return interpolateMessage(template, params);
    }
  }
  return rawError;
}

/**
 * Map a server-action failure to the UI error model.
 * Honors the selected/active `locale` (`'bn'` | `'en'`) and `messages` catalog using deterministic precedence:
 * 1. Valid typed `errorKey` resolved from the active catalog.
 * 2. Safe API error-code-to-catalog mapping (`M05_SAFE_META` / `SAFE_CODE_META` / canonical catalog codes).
 * 3. Explicitly supported localized status mapping.
 * 4. Original backend/custom error fallback when no trusted catalog mapping exists.
 */
export function mapActionResult(
  r: ActionErrorLike | null | undefined,
  locale?: Locale,
  messages?: Messages,
): MappedError | null {
  if (!r?.error && !r?.errorKey) return null;
  const effectiveLocale = locale ?? readClientLocale();
  const activeMessages = messages ?? getLoadedMessages(effectiveLocale);
  const rawError = r.error ?? '';
  const status = r.status ?? null;
  const hasMappedCode = isKnownCatalogErrorCode(r.code);
  const viaApi =
    status !== null || hasMappedCode
      ? mapApiError(
          new ApiError(
            status ?? 400,
            rawError,
            r.code,
            undefined,
            [],
            false,
            r.retryAfterSeconds ?? null,
          ),
          { locale: effectiveLocale, messages: activeMessages },
        )
      : null;

  const isConsumedResetInstruction =
    r.otpConsumed === true ||
    r.accountReadyForSignin === false ||
    CONSUMED_RESET_CODE_INSTRUCTION_RE.test(rawError);

  if (!isConsumedResetInstruction && r.errorKey !== undefined) {
    const resolvedByKey = resolveCatalogMessage(activeMessages, r.errorKey);
    if (resolvedByKey !== null) {
      return {
        message: interpolateMessage(resolvedByKey, r.errorParams),
        messageSource: 'catalog',
        catalogKey: r.errorKey,
        tone: viaApi?.tone ?? 'error',
        status,
        code: r.code,
        fieldErrors: r.fieldErrors ?? {},
        retryAfterSeconds: r.retryAfterSeconds ?? null,
        retryable: viaApi?.retryable ?? true,
        requestId: undefined,
        requiresSignIn: viaApi?.requiresSignIn ?? false,
      };
    }
  }

  const hasCanonicalCatalogCode =
    r.code !== undefined && CANONICAL_ACTION_CATALOG_CODES.has(r.code);

  const shouldUseLocalizedViaApiMessage =
    viaApi !== null &&
    !isConsumedResetInstruction &&
    (hasMappedCode ||
      (hasCanonicalCatalogCode &&
        viaApi.messageSource === 'catalog' &&
        viaApi.catalogKey !== undefined) ||
      (effectiveLocale === 'bn' &&
        rawError.length > 0 &&
        !BANGLA_SCRIPT_RE.test(rawError)));

  const isCatalogBacked =
    viaApi !== null &&
    !isConsumedResetInstruction &&
    viaApi.messageSource === 'catalog' &&
    viaApi.catalogKey !== undefined &&
    (shouldUseLocalizedViaApiMessage ||
      hasCanonicalCatalogCode ||
      rawError.trim() === viaApi.message.trim());

  const fallbackMessage =
    rawError ||
    resolveCatalogMessage(activeMessages, 'errors.generic') ||
    createTranslator(effectiveLocale)('errors.generic');

  return {
    message: shouldUseLocalizedViaApiMessage ? viaApi.message : fallbackMessage,
    messageSource: isCatalogBacked ? 'catalog' : 'backend',
    catalogKey: isCatalogBacked ? viaApi.catalogKey : undefined,
    tone: viaApi?.tone ?? 'error',
    status,
    code: r.code,
    fieldErrors: r.fieldErrors ?? {},
    retryAfterSeconds: r.retryAfterSeconds ?? null,
    retryable: isConsumedResetInstruction ? false : (viaApi?.retryable ?? true),
    requestId: undefined,
    requiresSignIn: viaApi?.requiresSignIn ?? false,
  };
}
