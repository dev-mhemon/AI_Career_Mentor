'use server';

import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  LEGACY_REMEMBER_COOKIE,
  REMEMBER_ME_COOKIE,
  REMEMBER_ME_MAX_AGE,
} from '@/lib/supabase/remember';
import {
  hardenCookieOptions,
  shouldEnforceSecureCookies,
} from '@/lib/supabase/cookie-options';
import {
  normalizeBdPhone,
  validateBdPhone,
  validateEmail,
  validateIdentifier,
  validateLoginPassword,
  validatePassword,
} from '@/lib/validation/auth-schemas';
import {
  loginUser,
  registerUser,
  resendVerification,
  verifyEmail,
  verifyPhone,
  logoutUser,
  refreshSession,
  forgotPassword,
  resetPassword,
  linkSocialIdentity,
  addContact,
  requestAccountDeletion,
  getAccountDeletionStatus,
  NetworkError,
  ApiError,
  UnauthorizedError,
} from '@/lib/api/client';
import type { VerificationDraftContext } from '@/lib/auth/verification-draft';
import {
  LOGIN_HINT_COOKIE,
  OAUTH_HINT_COOKIE,
  POST_RESET_LOGIN_HINT_COOKIE,
  POST_RESET_LOGIN_HINT_MAX_AGE,
  serializePostResetLoginHint,
  serializeRememberedLoginHint,
  type LoginChannel,
} from '@/lib/auth/remember-login';
import type { TranslateFn } from '@/lib/i18n';
import { getServerTranslations } from '@/lib/i18n/server';
import {
  sanitizeLoginNextPath,
  sanitizeLoginRedirectUrl,
} from '@/lib/auth/next-path';

/**
 * Server Actions for authentication flows.
 */

/**
 * Standard result shape returned by authentication server actions.
 */
export interface AuthActionResult {
  error?: string;
  success?: boolean;
  redirectTo?: string;
  /** HTTP status of the failing API call (401/409/423/429/5xx), when known. */
  status?: number;
  code?: string;
  /** Seconds to wait before retrying (423/429); drives live countdown. */
  retryAfterSeconds?: number;
  /** Per-field messages from details[] or server-side validation. */
  fieldErrors?: Record<string, string>;
  /** Explicit post-reset sign-in readiness flag when password updated but account sync/bootstrap is pending. */
  accountReadyForSignin?: boolean;
  /** Post-reset cleanup status reported by EP-A09. */
  cleanupStatus?: 'partial' | 'pending_account_bootstrap' | 'pending_account_sync';
  /** True when the reset OTP was already consumed on the backend and must not be resubmitted. */
  otpConsumed?: boolean;
}

/** Structured metadata for UI error mapping; only non-default signals are emitted. */
function apiMeta(
  err: ApiError,
): Pick<AuthActionResult, 'status' | 'code' | 'retryAfterSeconds' | 'fieldErrors'> {
  const fieldErrors: Record<string, string> = {};
  for (const d of err.details ?? []) {
    if (d.field && !(d.field in fieldErrors)) {
      fieldErrors[d.field] = d.message;
    }
  }
  return {
    ...([401, 404, 409, 423, 429].includes(err.statusCode) || err.statusCode >= 500
      ? { status: err.statusCode }
      : {}),
    ...(err.code && err.statusCode !== 403 ? { code: err.code } : {}),
    ...(err.retryAfterSeconds && err.retryAfterSeconds > 0
      ? { retryAfterSeconds: err.retryAfterSeconds }
      : {}),
    ...(Object.keys(fieldErrors).length ? { fieldErrors } : {}),
  };
}

const ACCOUNT_MISSING_CODES = new Set([
  'AUTH_USER_NOT_FOUND',
  'ACCOUNT_NOT_FOUND',
  'USER_NOT_FOUND',
  'ACCOUNT_DELETED',
  'AUTH_REQUIRED',
]);

const ACCOUNT_MISSING_MESSAGE_PATTERN =
  /account not found|user not found|no account found|account.*deleted|does not exist/i;

function isAccountMissingOrDeletedError(err: {
  statusCode?: number;
  code?: string;
  message?: string;
}): boolean {
  if (err.statusCode === 404) return true;
  if (err.code && ACCOUNT_MISSING_CODES.has(err.code)) {
    return err.code !== 'AUTH_REQUIRED' || ACCOUNT_MISSING_MESSAGE_PATTERN.test(err.message ?? '');
  }
  return Boolean(err.message && ACCOUNT_MISSING_MESSAGE_PATTERN.test(err.message));
}

/**
 * Resolves a channel-specific 404 / deleted / missing-account error message for email vs phone.
 */
function resolveUserNotFoundMessage(
  errMessage: string | undefined,
  channelOrIdentifier: 'email' | 'phone' | string | undefined,
  t: TranslateFn,
): string {
  if (channelOrIdentifier === 'phone') {
    return t('auth.actions.noAccountPhone');
  }
  if (channelOrIdentifier === 'email') {
    return t('auth.actions.noAccountEmail');
  }
  if (typeof channelOrIdentifier === 'string' && channelOrIdentifier.length > 0) {
    return channelOrIdentifier.includes('@')
      ? t('auth.actions.noAccountEmail')
      : t('auth.actions.noAccountPhone');
  }
  if (
    errMessage === 'No account found with this email address.' ||
    errMessage === t('auth.actions.noAccountEmail')
  ) {
    return t('auth.actions.noAccountEmail');
  }
  if (
    errMessage === 'No account found with this phone number.' ||
    errMessage === t('auth.actions.noAccountPhone')
  ) {
    return t('auth.actions.noAccountPhone');
  }
  if (
    errMessage &&
    errMessage !== 'No account found with this email or phone number.' &&
    errMessage !== 'Service temporarily unavailable. Please try again.' &&
    !ACCOUNT_MISSING_MESSAGE_PATTERN.test(errMessage) &&
    !errMessage.toLowerCase().includes('deleted') &&
    !errMessage.toLowerCase().includes('not found')
  ) {
    return errMessage;
  }
  return t('auth.actions.noAccountEmail');
}

// Product decision: explicit 404 account-not-found feedback is intentional and bounded by backend IP rate limits.
function mapAuthApiError(
  err: ApiError,
  channelOrIdentifier: 'email' | 'phone' | string | undefined,
  t: TranslateFn,
): AuthActionResult {
  if (isAccountMissingOrDeletedError(err)) {
    return {
      error: resolveUserNotFoundMessage(err.message, channelOrIdentifier, t),
      ...apiMeta(err),
    };
  }
  if (
    err.statusCode === 401 &&
    (err.code === 'AUTH_INVALID_CREDENTIALS' ||
      err.code === 'INVALID_CREDENTIALS')
  ) {
    const message =
      !err.message || /^invalid credentials/i.test(err.message.trim())
        ? t('errors.invalidCredentials')
        : err.message;
    return {
      error: message,
      ...apiMeta(err),
    };
  }
  return { error: err.message, ...apiMeta(err) };
}

function clearRememberMeCookies(cookieStore: {
  set?: (name: string, value: string, options: Record<string, unknown>) => unknown;
  delete: (name: string) => unknown;
}): void {
  try {
    cookieStore.delete(REMEMBER_ME_COOKIE);
    cookieStore.delete(LEGACY_REMEMBER_COOKIE);
  } catch {
    // Ignore cookie cleanup errors outside request context
  }
}

function clearCookieByName(
  cookieStore: {
    set?: (name: string, value: string, options: Record<string, unknown>) => unknown;
    delete: (name: string) => unknown;
  },
  name: string,
): void {
  try {
    cookieStore.set?.(name, '', {
      ...hardenCookieOptions(
        {
          httpOnly: false,
          sameSite: 'lax',
          path: '/',
          maxAge: 0,
        },
        { enforceSecure: shouldEnforceSecureCookies(process.env) },
      ),
    });
    cookieStore.delete(name);
  } catch {
    // Ignore cookie cleanup errors outside request context
  }
}

function clearLoginHintCookie(cookieStore: {
  set?: (name: string, value: string, options: Record<string, unknown>) => unknown;
  delete: (name: string) => unknown;
}): void {
  clearCookieByName(cookieStore, LOGIN_HINT_COOKIE);
}

function clearOAuthLoginHintCookie(cookieStore: {
  set?: (name: string, value: string, options: Record<string, unknown>) => unknown;
  delete: (name: string) => unknown;
}): void {
  clearCookieByName(cookieStore, OAUTH_HINT_COOKIE);
}

function clearPostResetLoginHintCookie(cookieStore: {
  set?: (name: string, value: string, options: Record<string, unknown>) => unknown;
  delete: (name: string) => unknown;
}): void {
  try {
    cookieStore.set?.(POST_RESET_LOGIN_HINT_COOKIE, '', {
      ...hardenCookieOptions(
        {
          httpOnly: true,
          sameSite: 'lax',
          path: '/login',
          maxAge: 0,
        },
        { enforceSecure: shouldEnforceSecureCookies(process.env) },
      ),
    });
    cookieStore.delete(POST_RESET_LOGIN_HINT_COOKIE);
  } catch {
    // Ignore cookie cleanup errors outside request context
  }
}

function persistRememberPreferenceCookies(
  cookieStore: {
    set: (name: string, value: string, options: Record<string, unknown>) => unknown;
    delete: (name: string) => unknown;
  },
  rememberMe: boolean,
  loginHint?: { channel: LoginChannel; identifier: string },
): void {
  const enforceSecure = shouldEnforceSecureCookies(process.env);
  cookieStore.delete(LEGACY_REMEMBER_COOKIE);
  if (rememberMe) {
    cookieStore.set(REMEMBER_ME_COOKIE, '1', {
      ...hardenCookieOptions(
        {
          httpOnly: false,
          sameSite: 'lax',
          path: '/',
          maxAge: REMEMBER_ME_MAX_AGE,
        },
        { enforceSecure },
      ),
    });
    if (loginHint) {
      cookieStore.set(
        LOGIN_HINT_COOKIE,
        serializeRememberedLoginHint(loginHint.channel, loginHint.identifier),
        {
          ...hardenCookieOptions(
            {
              httpOnly: false,
              sameSite: 'lax',
              path: '/',
              maxAge: REMEMBER_ME_MAX_AGE,
            },
            { enforceSecure },
          ),
        },
      );
    }
  } else {
    cookieStore.set(REMEMBER_ME_COOKIE, '0', {
      ...hardenCookieOptions(
        {
          httpOnly: false,
          sameSite: 'lax',
          path: '/',
        },
        { enforceSecure },
      ),
    });
    cookieStore.delete(LOGIN_HINT_COOKIE);
  }
}

/**
 * Minimal Supabase client interface required by `withSingleSessionRefresh`.
 */
export interface RefreshableSupabaseClient {
  auth: {
    setSession?: (tokens: {
      access_token: string;
      refresh_token: string;
    }) => Promise<{ error?: unknown } | void>;
    signOut?: (options?: { scope?: 'local' | 'global' | 'others' }) => Promise<unknown>;
  };
}

/**
 * Minimal session token pair required by `withSingleSessionRefresh`.
 */
export interface RefreshableSession {
  access_token: string;
  refresh_token?: string | null;
}

const VERIFICATION_CONTEXT_COOKIE = 'mentor_verification_context';
const RECOVERY_CONTEXT_COOKIE = 'mentor_recovery_context';

const ALLOWED_VERIFICATION_CONTEXTS: readonly VerificationDraftContext[] = [
  'registration',
  'unverified_login',
  'secondary_contact',
  'password_recovery',
];

/**
 * Validates whether a raw string is a permitted verification context value.
 */
function isValidVerificationContext(value: string): value is VerificationDraftContext {
  return (ALLOWED_VERIFICATION_CONTEXTS as readonly string[]).includes(value);
}

/**
 * Normalizes an identifier string for case-insensitive verification context matching.
 *
 * @param value - The identifier string to normalize.
 * @returns The trimmed and lowercased identifier.
 */
function normalizeIdentifierForMatch(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Checks whether a caught error is a Next.js navigation redirect signal.
 */
function isNextRedirectError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.message === 'NEXT_REDIRECT') return true;
  if (
    'digest' in err &&
    typeof (err as { digest?: unknown }).digest === 'string' &&
    (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether an error represents an HTTP 401 unauthorized response from the backend API.
 */
function isUnauthorizedApiError(err: unknown): boolean {
  if (err instanceof ApiError && err.code === 'REAUTH_REQUIRED') {
    return false;
  }
  return err instanceof UnauthorizedError || (err instanceof ApiError && err.statusCode === 401);
}

/**
 * Safely signs out the local Supabase session without throwing on storage or network failures.
 */
async function safeSignOut(supabase: RefreshableSupabaseClient): Promise<void> {
  try {
    await supabase.auth.signOut?.({ scope: 'local' });
  } catch {
    // Ignore sign-out errors during cleanup
  }
  try {
    const cookieStore = await cookies();
    clearRememberMeCookies(cookieStore);
  } catch {
    // Ignore cookie cleanup errors outside request context
  }
}

/** In-flight token refresh promise map keyed by refresh token to prevent concurrent refresh stampedes. */
const inFlightTokenRefreshes = new Map<
  string,
  Promise<{ access_token: string; refresh_token: string }>
>();

/**
 * Coalesces concurrent refreshSession calls for the same refresh token.
 */
function coalesceRefreshSession(
  refreshToken: string,
): Promise<{ access_token: string; refresh_token: string }> {
  let inFlight = inFlightTokenRefreshes.get(refreshToken);
  if (!inFlight) {
    const created: Promise<{ access_token: string; refresh_token: string }> = refreshSession(
      refreshToken,
    ).finally(() => {
      if (inFlightTokenRefreshes.get(refreshToken) === created) {
        inFlightTokenRefreshes.delete(refreshToken);
      }
    });
    inFlight = created;
    inFlightTokenRefreshes.set(refreshToken, inFlight);
  }
  return inFlight;
}

/**
 * Optional configuration for `withSingleSessionRefresh`.
 */
export interface SingleSessionRefreshOptions {
  /**
   * Optional `/login` redirect destination (such as `/login?next=...`) used when session refresh
   * cannot recover authentication. Sanitized via `sanitizeLoginRedirectUrl`; defaults to `'/login'`.
   */
  loginRedirectPath?: string;
}

/**
 * Wraps an authenticated backend API call with at-most-one token refresh via EP-A07 (`POST /auth/refresh`)
 * when the initial call fails with HTTP 401 (`UnauthorizedError`).
 *
 * - Executes `operation(session.access_token)`.
 * - On HTTP 401: attempts a single token refresh using `refreshSession(session.refresh_token)`,
 *   coalesces in-flight refresh requests keyed by refresh token to prevent race conditions,
 *   persists rotated tokens via `supabase.auth.setSession`, mutates `session.access_token` and
 *   `session.refresh_token` in place so sequential calls sharing the same session reference reuse rotated tokens,
 *   and retries `operation` once with the new access token.
 * - If `refresh_token` is missing, `refreshSession` fails, `setSession` fails, or the retried call
 *   still throws HTTP 401, calls `safeSignOut(supabase)` and redirects to the validated login URL
 *   (`options.loginRedirectPath` or `'/login'`) with zero infinite retry loops.
 */
export async function withSingleSessionRefresh<T>(
  supabase: RefreshableSupabaseClient,
  session: RefreshableSession,
  operation: (accessToken: string) => Promise<T>,
  options?: SingleSessionRefreshOptions,
): Promise<T> {
  const loginRedirectUrl = sanitizeLoginRedirectUrl(options?.loginRedirectPath);

  try {
    return await operation(session.access_token);
  } catch (firstErr) {
    if (!isUnauthorizedApiError(firstErr)) {
      throw firstErr;
    }

    const refreshToken =
      typeof session.refresh_token === 'string' ? session.refresh_token.trim() : '';
    if (!refreshToken) {
      await safeSignOut(supabase);
      return redirect(loginRedirectUrl) as never;
    }

    const signOutIfNotRotated = async () => {
      if (session.refresh_token === refreshToken) {
        await safeSignOut(supabase);
      }
    };

    let refreshed: { access_token: string; refresh_token: string };
    try {
      refreshed = await coalesceRefreshSession(refreshToken);
    } catch {
      await signOutIfNotRotated();
      return redirect(loginRedirectUrl) as never;
    }

    if (!refreshed?.access_token || !refreshed?.refresh_token) {
      await signOutIfNotRotated();
      return redirect(loginRedirectUrl) as never;
    }

    if (supabase.auth.setSession) {
      let setSessionFailed = false;
      try {
        const setResult = await supabase.auth.setSession({
          access_token: refreshed.access_token,
          refresh_token: refreshed.refresh_token,
        });
        setSessionFailed = !!(
          setResult &&
          typeof setResult === 'object' &&
          'error' in setResult &&
          setResult.error
        );
      } catch {
        setSessionFailed = true;
      }
      if (setSessionFailed) {
        await signOutIfNotRotated();
        return redirect(loginRedirectUrl) as never;
      }
    }

    session.access_token = refreshed.access_token;
    session.refresh_token = refreshed.refresh_token;

    try {
      return await operation(refreshed.access_token);
    } catch (retryErr) {
      if (isUnauthorizedApiError(retryErr)) {
        await safeSignOut(supabase);
        return redirect(loginRedirectUrl) as never;
      }
      throw retryErr;
    }
  }
}

/**
 * Shape of the encrypted/base64url verification context cookie.
 */
interface VerificationContext {
  type: 'email' | 'phone';
  identifier: string;
  context?: VerificationDraftContext;
}

/**
 * Persists the short-lived httpOnly verification context cookie scoped to `/verify`.
 */
async function setVerificationContext(context: VerificationContext) {
  const store = await cookies();
  store.set(
    VERIFICATION_CONTEXT_COOKIE,
    Buffer.from(JSON.stringify(context)).toString('base64url'),
    hardenCookieOptions(
      {
        httpOnly: true,
        sameSite: 'strict',
        path: '/verify',
        maxAge: 600,
      },
      { enforceSecure: shouldEnforceSecureCookies(process.env) },
    ),
  );
}

/**
 * Clears the `/verify` httpOnly verification context cookie after successful verification.
 */
async function clearVerificationContext() {
  const store = await cookies();
  store.set(
    VERIFICATION_CONTEXT_COOKIE,
    '',
    hardenCookieOptions(
      {
        path: '/verify',
        maxAge: 0,
        httpOnly: true,
        sameSite: 'strict',
      },
      { enforceSecure: shouldEnforceSecureCookies(process.env) },
    ),
  );
}

/**
 * Reads and validates the `/verify` httpOnly verification context cookie for the given channel.
 */
async function getVerificationContext(
  type: 'email' | 'phone',
): Promise<VerificationContext | null> {
  const encoded = (await cookies()).get(VERIFICATION_CONTEXT_COOKIE)?.value;
  if (!encoded) return null;
  try {
    const value = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<VerificationContext>;
    if (value.type !== type || typeof value.identifier !== 'string') {
      return null;
    }
    const validContext =
      typeof value.context === 'string' && isValidVerificationContext(value.context)
        ? value.context
        : undefined;
    return {
      type,
      identifier: value.identifier,
      ...(validContext ? { context: validContext } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Normalizes an unknown error payload into a key-value record if valid, or extracts a string message.
 *
 * @param rawErr - The raw error property or caught value to inspect.
 * @returns A record containing error fields, or undefined if not representable.
 */
function toErrorRecord(rawErr: unknown): Record<string, unknown> | undefined {
  if (typeof rawErr === 'string') {
    return { message: rawErr };
  }
  if (rawErr !== null && typeof rawErr === 'object') {
    return rawErr as Record<string, unknown>;
  }
  return rawErr ? {} : undefined;
}

/**
 * Classifies an error code, retry-after duration, and HTTP status code to determine
 * whether an active cooldown or rate limit is in effect for rate-limit reporting.
 *
 * @param code - Error code identifier from response or exception.
 * @param retryAfter - Retry-after duration in seconds, if present.
 * @param statusCode - HTTP status code, if present.
 * @returns Object with isCooldown flag and optional cooldownSeconds.
 */
function classifyCooldown(
  code: unknown,
  retryAfter: unknown,
  statusCode?: number,
): { isCooldown: boolean; cooldownSeconds?: number } {
  const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : undefined;
  const isCooldown =
    code === 'RATE_LIMITED' ||
    code === 'RESEND_COOLDOWN_ACTIVE' ||
    code === 'COOLDOWN_ACTIVE' ||
    (seconds !== undefined &&
      statusCode === 429 &&
      code !== 'OTP_LIMIT_EXCEEDED' &&
      code !== 'IP_SEND_LIMIT_EXCEEDED');
  return { isCooldown, cooldownSeconds: seconds };
}

/**
 * Evaluates the outcome of resendVerification (resolved result or caught error)
 * to determine if verification flow can proceed and whether a cooldown was established.
 * A cooldown reservation alone (e.g. 429 RESEND_COOLDOWN_ACTIVE) is not treated as a usable
 * challenge delivery; redirection to code entry requires a confirmed challenge dispatch.
 *
 * @param result - The resolved value from resendVerification if it did not throw.
 * @param error - The caught error if resendVerification threw.
 * @returns Dispatch decision with canProceed flag, optional cooldown in seconds, and optional error message.
 */
function evaluateResendDispatch(
  result: unknown,
  error: unknown,
  t: TranslateFn,
): {
  canProceed: boolean;
  cooldownSeconds?: number;
  resendAvailableAt?: string;
  errorMessage?: string;
} {
  if (error) {
    if (error instanceof NetworkError) {
      return {
        canProceed: false,
        errorMessage: t('auth.actions.unableToReachServerLater'),
      };
    }
    if (error instanceof ApiError) {
      const { isCooldown } = classifyCooldown(
        error.code,
        error.retryAfterSeconds,
        error.statusCode,
      );

      const limitMsg =
        isCooldown || error.statusCode === 429
          ? t('auth.actions.emailRateLimited')
          : error.message || t('auth.actions.unableToSendCode');

      return {
        canProceed: false,
        errorMessage: limitMsg,
      };
    }
    return {
      canProceed: false,
      errorMessage: t('auth.actions.unableToSendCode'),
    };
  }

  if (result && typeof result === 'object') {
    const raw = result as Record<string, unknown>;
    const errObj = toErrorRecord(raw.error);
    if (errObj) {
      const { isCooldown } = classifyCooldown(
        errObj.code,
        errObj.retryAfterSeconds,
        typeof errObj.statusCode === 'number'
          ? errObj.statusCode
          : typeof raw.statusCode === 'number'
            ? (raw.statusCode as number)
            : undefined,
      );

      const limitMsg =
        isCooldown || errObj.statusCode === 429 || raw.statusCode === 429
          ? t('auth.actions.emailRateLimited')
          : (typeof errObj.message === 'string' && errObj.message) ||
            t('auth.actions.unableToSendCode');

      return {
        canProceed: false,
        errorMessage: limitMsg,
      };
    }

    if (raw.success === false) {
      return {
        canProceed: false,
        errorMessage: t('auth.actions.unableToSendCode'),
      };
    }

    let derivedFromAvailableAt: number | undefined;
    if (typeof raw.resend_available_at === 'string') {
      const parsedMs = Date.parse(raw.resend_available_at);
      if (Number.isFinite(parsedMs) && parsedMs > Date.now()) {
        derivedFromAvailableAt = Math.ceil((parsedMs - Date.now()) / 1000);
      }
    }

    const cooldownVal =
      typeof raw.cooldown === 'number' && raw.cooldown > 0
        ? raw.cooldown
        : typeof raw.retryAfterSeconds === 'number' && raw.retryAfterSeconds > 0
          ? raw.retryAfterSeconds
          : derivedFromAvailableAt;

    const resendAvailableAt =
      typeof raw.resend_available_at === 'string'
        ? raw.resend_available_at
        : typeof cooldownVal === 'number' && cooldownVal > 0
          ? new Date(Date.now() + cooldownVal * 1000).toISOString()
          : undefined;

    return {
      canProceed: true,
      cooldownSeconds: cooldownVal && cooldownVal > 0 ? cooldownVal : undefined,
      resendAvailableAt,
    };
  }

  return { canProceed: true };
}

/**
 * Server action authenticating user credentials via backend EP-A05 and establishing session.
 * Supports email and Bangladesh mobile phone identifiers with unverified contact redirection.
 */
export async function loginAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const { locale, t } = await getServerTranslations();
  let rawIdentifier = (
    (formData.get('email') as string) ||
    (formData.get('phone') as string) ||
    (formData.get('identifier') as string)
  )?.trim();
  const password = formData.get('password') as string;

  if (!rawIdentifier || !password) {
    return { error: t('auth.actions.emailAndPasswordRequired') };
  }

  const idCheck = validateIdentifier(rawIdentifier, locale);
  if (!idCheck.ok) {
    return { error: idCheck.error, fieldErrors: { email: idCheck.error } };
  }
  rawIdentifier = idCheck.value.value;

  const pwCheck = validateLoginPassword(password, locale);
  if (!pwCheck.ok) {
    return { error: pwCheck.error, fieldErrors: { password: pwCheck.error } };
  }

  const rawRememberMe = formData.get('rememberMe');
  const rememberMe = rawRememberMe === 'on' || rawRememberMe === 'true';
  const safeNextPath = sanitizeLoginNextPath(formData.get('next'));

  let destination = '/dashboard';
  try {
    const session = await loginUser(rawIdentifier, password);
    const supabase = await createSupabaseServerClient({ rememberMe });
    const { error } = await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (error) return { error: t('auth.actions.failedToEstablishSession') };
    try {
      const cookieStore = await cookies();
      cookieStore.delete('account_deleted');
      clearPostResetLoginHintCookie(cookieStore);
      persistRememberPreferenceCookies(cookieStore, rememberMe, {
        channel: idCheck.value.kind,
        identifier: rawIdentifier,
      });
    } catch {
      // Best effort cookie cleanup on successful authentication
    }
    if (session.user.role === 'ADMIN' && session.user.status === 'active') {
      destination = '/admin';
    } else if (session.user.status === 'suspended') {
      destination = '/settings';
    } else if (session.next_step === 'profile_setup') {
      destination = '/onboarding';
    } else if (session.next_step === 'add_verified_contact') {
      destination = '/settings?prompt=verify_contact';
    } else if (safeNextPath) {
      destination = safeNextPath;
    }
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      if (isAccountMissingOrDeletedError(err)) {
        try {
          const supabase = await createSupabaseServerClient();
          await safeSignOut(supabase);
        } catch {
          // Best-effort cleanup of any partial session cookie
        }
        return mapAuthApiError(err, idCheck.value.kind, t);
      }
      if (
        err.statusCode === 403 &&
        (err.code === 'UNVERIFIED_ACCOUNT' ||
          err.code === 'ACCOUNT_NOT_VERIFIED' ||
          err.message?.toLowerCase().includes('verify'))
      ) {
        const channel = rawIdentifier.includes('@') ? 'email' : 'phone';
        let resendResult: unknown;
        let resendError: unknown;
        try {
          resendResult = await resendVerification({
            channel,
            contact: rawIdentifier,
          });
        } catch (resendErr) {
          resendError = resendErr;
        }

        if (
          resendError instanceof ApiError &&
          isAccountMissingOrDeletedError(resendError)
        ) {
          try {
            const supabase = await createSupabaseServerClient();
            await safeSignOut(supabase);
          } catch {
            // Best-effort cleanup of any partial session cookie
          }
          return mapAuthApiError(resendError, idCheck.value.kind, t);
        }

        const dispatch = evaluateResendDispatch(resendResult, resendError, t);
        if (!dispatch.canProceed) {
          return {
            error: dispatch.errorMessage || t('auth.actions.unableToSendCode'),
          };
        }

        const verifyUrl =
          typeof dispatch.cooldownSeconds === 'number' && dispatch.cooldownSeconds > 0
            ? `/verify?channel=${channel}&cooldown=${dispatch.cooldownSeconds}`
            : `/verify?channel=${channel}`;

        try {
          const cookieStore = await cookies();
          persistRememberPreferenceCookies(cookieStore, rememberMe, {
            channel,
            identifier: rawIdentifier,
          });
        } catch {
          // Best effort cookie persistence before verification redirect
        }

        await setVerificationContext({ type: channel, identifier: rawIdentifier });
        return {
          error: t('auth.actions.verifyBeforeLogin'),
          redirectTo: verifyUrl,
        };
      }
      return mapAuthApiError(err, idCheck.value.kind, t);
    }
    return { error: t('auth.actions.unexpectedLoginError') };
  }
  redirect(destination);
}

/**
 * Server action registering a new account via backend EP-A01.
 */
export async function registerAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const { locale, t } = await getServerTranslations();
  const type = formData.get('type') as 'email' | 'phone';
  let identifier = formData.get('identifier') as string;
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;
  const consentRaw = formData.get('privacy_consent');
  const privacy_consent = consentRaw === 'true' || consentRaw === 'on';

  if (!type || !identifier || !password) {
    return { error: t('auth.actions.allFieldsRequired') };
  }

  if (!privacy_consent) {
    return { error: t('auth.actions.privacyConsentRequired') };
  }

  if (password !== confirmPassword) {
    return { error: t('validation.passwordMismatch') };
  }

  const pwCheck = validatePassword(password, locale);
  if (!pwCheck.ok) {
    return { error: pwCheck.error };
  }

  const idCheck =
    type === 'email'
      ? validateEmail(identifier, locale)
      : validateBdPhone(identifier, locale);
  if (!idCheck.ok) {
    return { error: idCheck.error, fieldErrors: { identifier: idCheck.error } };
  }
  identifier = idCheck.value;

  try {
    const regResult = (await registerUser({
      email: type === 'email' ? identifier : null,
      phone: type === 'phone' ? identifier : null,
      password,
      confirm_password: confirmPassword,
      privacy_consent,
    })) as unknown;
    if (regResult && typeof regResult === 'object') {
      const raw = regResult as Record<string, unknown>;
      const errObj = toErrorRecord(raw.error);
      if (errObj) {
        if (errObj.code === 'CONTACT_ALREADY_REGISTERED') {
          const duplicateMessage =
            type === 'phone'
              ? t('errors.phoneAlreadyRegistered')
              : t('errors.emailAlreadyRegistered');
          return {
            status: 409,
            code: 'CONTACT_ALREADY_REGISTERED',
            fieldErrors: { [type]: duplicateMessage },
          };
        }
        return {
          error:
            (typeof errObj.message === 'string' && errObj.message) ||
            t('auth.actions.unexpectedRegistrationError'),
        };
      }
      if (raw.success === false) {
        return {
          error: t('auth.actions.unexpectedRegistrationError'),
        };
      }
    }
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      if (err.statusCode === 409 && err.code === 'CONTACT_ALREADY_REGISTERED') {
        const duplicateMessage =
          type === 'phone'
            ? t('errors.phoneAlreadyRegistered')
            : t('errors.emailAlreadyRegistered');
        const meta = apiMeta(err);
        return {
          ...meta,
          status: 409,
          code: 'CONTACT_ALREADY_REGISTERED',
          fieldErrors: {
            ...(meta.fieldErrors ?? {}),
            [type]: duplicateMessage,
          },
        };
      }
      if (err.statusCode === 429) {
        return {
          error:
            type === 'phone'
              ? t('auth.actions.smsRateLimited')
              : t('auth.actions.emailRateLimited'),
          ...apiMeta(err),
        };
      }
      return { error: err.message, ...apiMeta(err) };
    }
    return { error: t('auth.actions.unexpectedRegistrationError') };
  }

  try {
    const cookieStore = await cookies();
    cookieStore.delete('account_deleted');
  } catch {
    // Non-fatal in unit/non-mutable cookie contexts
  }

  await setVerificationContext({ type, identifier });
  redirect(`/verify?channel=${type}`);
}

/**
 * Server action verifying email or phone OTP via backend EP-A02 / EP-A03 and establishing session.
 */
export async function verifyOtpAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const type = ((formData.get('channel') || formData.get('type')) as string)?.trim() as
    'email' | 'phone';
  const token = (formData.get('token') as string)?.trim();

  if (!type || !token) {
    const { t } = await getServerTranslations();
    return { error: t('auth.actions.invalidVerificationRequest') };
  }
  if (type !== 'email' && type !== 'phone') {
    const { t } = await getServerTranslations();
    return { error: t('auth.actions.invalidVerificationRequest') };
  }

  let identifier = (formData.get('identifier') as string)?.trim();
  const rawContext = formData.get('context');
  let verifiedContext: VerificationDraftContext | undefined;
  if (rawContext !== null && rawContext !== undefined) {
    if (typeof rawContext !== 'string') {
      const { t } = await getServerTranslations();
      return { error: t('auth.actions.invalidVerificationRequest') };
    }
    const trimmedContext = rawContext.trim();
    if (trimmedContext !== '') {
      if (!isValidVerificationContext(trimmedContext)) {
        const { t } = await getServerTranslations();
        return { error: t('auth.actions.invalidVerificationRequest') };
      }
      verifiedContext = trimmedContext;
    }
  }

  if (!identifier || !verifiedContext) {
    const cookieContext = await getVerificationContext(type);
    if (cookieContext) {
      if (!identifier) identifier = cookieContext.identifier;
      if (!verifiedContext && cookieContext.context) {
        verifiedContext = cookieContext.context;
      }
    }
  }
  if (!identifier) {
    const { t } = await getServerTranslations();
    return { error: t('auth.actions.invalidVerificationRequest') };
  }
  if (type === 'phone') {
    identifier = normalizeBdPhone(identifier) ?? identifier;
  }

  let destination = '/dashboard';
  try {
    const session =
      type === 'email'
        ? await verifyEmail({
            email: identifier,
            code: token,
          })
        : await verifyPhone({
            phone: identifier,
            code: token,
          });
    let rememberMe = false;
    try {
      const cookieStore = await cookies();
      rememberMe = cookieStore.get(REMEMBER_ME_COOKIE)?.value === '1';
    } catch {
      // Default to session-only when cookies are unavailable
    }
    const supabase = await createSupabaseServerClient({ rememberMe });
    const { error } = await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (error) {
      const { t } = await getServerTranslations();
      return { error: t('auth.actions.failedToEstablishSession') };
    }
    await clearVerificationContext();
    if (session.user.role === 'ADMIN' && session.user.status === 'active') {
      destination = '/admin';
    } else if (session.user.status === 'suspended') {
      destination = '/settings';
    } else if (verifiedContext === 'secondary_contact') {
      destination = '/settings?verified=contact';
    } else if (session.next_step === 'profile_setup') {
      destination = '/onboarding';
    } else if (session.next_step === 'add_verified_contact') {
      destination = '/settings?prompt=verify_contact';
    } else {
      destination = '/dashboard';
    }
  } catch (err) {
    const { t } = await getServerTranslations();
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      return mapAuthApiError(err, type, t);
    }
    return { error: t('auth.actions.unexpectedVerificationError') };
  }
  return { success: true, redirectTo: destination };
}

/**
 * Server action resending verification code via backend EP-A04.
 */
export async function resendOtpAction(
  type: 'email' | 'phone',
  reenteredIdentifier?: string,
): Promise<{
  error?: string;
  success?: boolean;
  expiresInSeconds?: number;
  contactMasked?: string;
  resendAvailableAt?: string;
  status?: number;
  code?: string;
  retryAfterSeconds?: number;
}> {
  if (type !== 'email' && type !== 'phone') {
    const { t } = await getServerTranslations();
    return { error: t('auth.actions.invalidVerificationChannel') };
  }
  const rawIdentifier = typeof reenteredIdentifier === 'string' ? reenteredIdentifier.trim() : '';
  let identifier = rawIdentifier;
  const existingContext = await getVerificationContext(type);
  if (!identifier && existingContext) {
    identifier = existingContext.identifier;
  }
  const { t } = await getServerTranslations();
  if (!identifier) return { error: t('auth.actions.invalidVerificationRequest') };
  if (type === 'phone') {
    identifier = normalizeBdPhone(identifier) ?? identifier;
  }

  try {
    const result = (await resendVerification({
      channel: type,
      contact: identifier,
    })) as unknown;
    if (result && typeof result === 'object') {
      const raw = result as Record<string, unknown>;
      const errObj = toErrorRecord(raw.error);
      if (errObj) {
        return {
          error:
            (typeof errObj.message === 'string' && errObj.message) ||
            t('auth.actions.failedToSendCodeLater'),
        };
      }
      if (raw.success === false) {
        return {
          error: t('auth.actions.failedToSendCodeLater'),
        };
      }
    }
    const resolved = result as {
      expires_in_seconds?: number;
      contact_masked?: string;
      resend_available_at?: string;
      resendAvailableAt?: string;
      data?: {
        resend_available_at?: string;
        resendAvailableAt?: string;
      };
    };
    const normalizedIdentifier = identifier.trim();
    const matchesExisting =
      !!existingContext &&
      normalizeIdentifierForMatch(existingContext.identifier) ===
        normalizeIdentifierForMatch(normalizedIdentifier);
    const preservedContext = matchesExisting ? existingContext.context : undefined;
    await setVerificationContext({
      type,
      identifier: normalizedIdentifier,
      ...(preservedContext ? { context: preservedContext } : {}),
    });
    const resendAvailableAt =
      resolved?.resendAvailableAt ||
      resolved?.resend_available_at ||
      resolved?.data?.resendAvailableAt ||
      resolved?.data?.resend_available_at;

    return {
      success: true,
      expiresInSeconds: resolved?.expires_in_seconds,
      contactMasked: resolved?.contact_masked,
      ...(resendAvailableAt ? { resendAvailableAt } : {}),
    };
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      if (err.statusCode === 429) {
        return {
          error: t('auth.actions.emailRateLimited'),
          ...apiMeta(err),
        };
      }
      return mapAuthApiError(err, type, t);
    }
    return { error: t('auth.actions.unexpectedResendError') };
  }
}

const ALLOWED_LOCAL_OAUTH_ORIGINS: ReadonlySet<string> = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:3201',
  'http://127.0.0.1:3201',
]);

/**
 * Normalizes a candidate URL or origin string into an exact `protocol//host` origin if valid.
 */
function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the active trusted site origin for OAuth callbacks.
 * Prefers the active browser/request origin (`origin`, `referer`, or `host` header) when it matches
 * the trusted local/configured origin allowlist, preventing drift onto a stale port (e.g. `3000`)
 * when browsing on `3001` or `3201`.
 */
export async function resolveTrustedOAuthOrigin(): Promise<string> {
  const isProd = process.env.NODE_ENV === 'production';
  const configuredOrigin = normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL);
  const fallbackOrigin = configuredOrigin || 'http://localhost:3001';
  const allowedOrigins = new Set<string>(
    isProd ? [] : ALLOWED_LOCAL_OAUTH_ORIGINS,
  );
  if (configuredOrigin) {
    allowedOrigins.add(configuredOrigin);
  }

  try {
    const headerStore = await headers();
    if (headerStore && typeof headerStore.get === 'function') {
      const rawOrigin = normalizeOrigin(headerStore.get('origin'));
      if (rawOrigin && allowedOrigins.has(rawOrigin)) {
        return rawOrigin;
      }

      const rawReferer = normalizeOrigin(headerStore.get('referer'));
      if (rawReferer && allowedOrigins.has(rawReferer)) {
        return rawReferer;
      }

      const rawHost = (headerStore.get('x-forwarded-host') || headerStore.get('host'))?.trim();
      if (rawHost) {
        const rawProto = headerStore.get('x-forwarded-proto')?.split(',')[0]?.trim();
        const proto = rawProto === 'https' || rawProto === 'http' ? rawProto : 'http';
        const hostOrigin = normalizeOrigin(`${proto}://${rawHost}`);
        if (hostOrigin && allowedOrigins.has(hostOrigin)) {
          return hostOrigin;
        }
      }
    }
  } catch {
    // Outside request context or headers() unavailable in unit tests; fall back to configured origin
  }

  return fallbackOrigin;
}

/**
 * Server action initiating Supabase OAuth sign-in.
 */
export async function signInWithOAuth(
  provider: 'google' | 'facebook',
  nextPath?: string,
): Promise<{ error?: string }> {
  const { t } = await getServerTranslations();
  try {
    const supabase = await createSupabaseServerClient();
    const siteUrl = await resolveTrustedOAuthOrigin();
    const safeNextPath = sanitizeLoginNextPath(nextPath);
    const callbackParams = new URLSearchParams({ provider });
    if (safeNextPath) {
      callbackParams.set('next', safeNextPath);
    }
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${siteUrl}/auth/callback?${callbackParams.toString()}`,
      },
    });

    if (error) {
      return { error: error.message };
    }

    if (data?.url) {
      redirect(data.url);
    }

    return { error: t('auth.actions.oauthMissingRedirect') };
  } catch (err) {
    if (err instanceof Error && err.message === 'NEXT_REDIRECT') {
      throw err;
    }
    return {
      error:
        err instanceof Error ? err.message : t('auth.actions.unexpectedOAuthError'),
    };
  }
}

/**
 * Server action signing out the user locally and from the backend.
 */
export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.access_token) {
    try {
      await logoutUser(session.access_token);
    } catch {
      // Best-effort backend revocation before clearing local session
    }
  }
  await supabase.auth.signOut({ scope: 'local' });
  try {
    const cookieStore = await cookies();
    clearRememberMeCookies(cookieStore);
  } catch {
    // Best-effort companion cookie cleanup
  }
  redirect('/login');
}

/**
 * Server action initiating password recovery via EP-A08.
 */
export async function forgotPasswordAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const { locale, t } = await getServerTranslations();
  const rawIdentifier = formData.get('identifier') as string;
  const inPlaceResend = formData.get('mode') === 'resend';
  if (!rawIdentifier || !rawIdentifier.trim()) {
    return { error: t('auth.actions.emailOrPhoneRequired') };
  }
  const idCheck = validateIdentifier(rawIdentifier, locale);
  if (!idCheck.ok) {
    return { error: idCheck.error, fieldErrors: { identifier: idCheck.error } };
  }
  const identifier = idCheck.value.value;

  try {
    await forgotPassword(identifier);
    const store = await cookies();
    store.set(
      RECOVERY_CONTEXT_COOKIE,
      Buffer.from(JSON.stringify({ identifier })).toString('base64url'),
      {
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        path: '/reset-password',
        maxAge: 600,
      },
    );
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      return mapAuthApiError(err, idCheck.value.kind, t);
    }
    return { error: t('auth.actions.unexpectedRecoveryError') };
  }

  if (inPlaceResend) {
    return { success: true };
  }

  redirect('/reset-password');
}

/**
 * Server action confirming password reset via EP-A09.
 */
export async function resetPasswordAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const { locale, t } = await getServerTranslations();
  let identifier = (formData.get('identifier') as string)?.trim();
  if (!identifier) {
    const encoded = (await cookies()).get(RECOVERY_CONTEXT_COOKIE)?.value;
    if (encoded) {
      try {
        const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        if (typeof parsed?.identifier === 'string') {
          identifier = parsed.identifier;
        }
      } catch {
        // Ignore cookie decode failure
      }
    }
  }
  const code = (formData.get('code') as string)?.trim();
  const rawNewPassword = formData.get('new_password');
  const newPassword = typeof rawNewPassword === 'string' ? rawNewPassword : '';
  const rawConfirmNewPassword = formData.get('confirm_new_password');
  const confirmNewPassword =
    typeof rawConfirmNewPassword === 'string' ? rawConfirmNewPassword : '';

  if (!identifier) {
    return { error: t('auth.actions.identifierRequiredRestart') };
  }
  const idCheck = validateIdentifier(identifier, locale);
  if (!idCheck.ok) {
    return { error: idCheck.error, fieldErrors: { identifier: idCheck.error } };
  }
  identifier = idCheck.value.value;

  if (!code || !/^\d{6}$/.test(code)) {
    return { error: t('auth.actions.enterSixDigitCode') };
  }
  const pwCheck = validatePassword(newPassword, locale);
  if (!pwCheck.ok) {
    return { error: pwCheck.error, fieldErrors: { new_password: pwCheck.error } };
  }
  if (newPassword !== confirmNewPassword) {
    return { error: t('validation.passwordMismatch') };
  }

  try {
    const resetResult = await resetPassword(
      identifier,
      code,
      newPassword,
      confirmNewPassword,
    );
    const store = await cookies();
    store.set(RECOVERY_CONTEXT_COOKIE, '', {
      path: '/reset-password',
      maxAge: 0,
      httpOnly: true,
      sameSite: 'strict',
    });
    if (resetResult?.account_ready_for_signin === false) {
      return {
        success: true,
        accountReadyForSignin: false,
        cleanupStatus: resetResult.cleanup_status,
        otpConsumed: true,
        error:
          resetResult.message ||
          t('auth.actions.passwordUpdatedSetupFinishing'),
      };
    }
    const serializedPostResetHint = serializePostResetLoginHint(
      idCheck.value.kind,
      identifier,
    );
    if (serializedPostResetHint) {
      store.set(POST_RESET_LOGIN_HINT_COOKIE, serializedPostResetHint, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/login',
        maxAge: POST_RESET_LOGIN_HINT_MAX_AGE,
      });
    }
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      const isPostCommitCleanupPending = err.details.some(
        (d) => d.code === 'PASSWORD_RESET_POST_COMMIT_CLEANUP_PENDING',
      );
      if (isPostCommitCleanupPending) {
        try {
          const store = await cookies();
          store.set(RECOVERY_CONTEXT_COOKIE, '', {
            path: '/reset-password',
            maxAge: 0,
            httpOnly: true,
            sameSite: 'strict',
          });
        } catch {
          // Best-effort cookie cleanup after consumed OTP
        }
        return {
          error: err.message,
          ...apiMeta(err),
          otpConsumed: true,
        };
      }
      return mapAuthApiError(err, idCheck.value.kind, t);
    }
    return { error: t('auth.actions.unexpectedResetError') };
  }

  redirect(`/login?reset=success&channel=${idCheck.value.kind}`);
}

/**
 * Server action for EP-A11 (`POST /api/v1/auth/identities/link`) to link Google or Facebook to the current verified account.
 * Uses `withSingleSessionRefresh` to attempt at most one token refresh on HTTP 401.
 */
export async function linkIdentityAction(
  provider: 'google' | 'facebook',
): Promise<AuthActionResult & { linked_providers?: string[] }> {
  const { t } = await getServerTranslations();
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { error: t('auth.actions.sessionRequiredLinkIdentity') };
    }

    const alreadyLinked = session.user?.identities?.some((i) => i.provider === provider);
    if (alreadyLinked) {
      const sessionTokens = session as {
        provider_token?: string | null;
        provider_refresh_token?: string | null;
      };
      const providerRevocationToken =
        (typeof sessionTokens.provider_refresh_token === 'string' &&
          sessionTokens.provider_refresh_token.trim()) ||
        (typeof sessionTokens.provider_token === 'string' &&
          sessionTokens.provider_token.trim()) ||
        undefined;
      const result = await withSingleSessionRefresh(supabase, session, (accessToken) =>
        providerRevocationToken
          ? linkSocialIdentity(accessToken, provider, providerRevocationToken)
          : linkSocialIdentity(accessToken, provider),
      );
      if (!result) {
        return {
          error: t('auth.actions.sessionExpiredSignInAgain'),
          redirectTo: '/login',
        };
      }
      return { success: true, linked_providers: result.linked_providers };
    }

    const siteUrl = await resolveTrustedOAuthOrigin();
    const { data, error } = await supabase.auth.linkIdentity({
      provider,
      options: {
        redirectTo: `${siteUrl}/auth/callback?flow=link&provider=${provider}`,
      },
    });

    if (error) {
      return { error: error.message };
    }

    if (data?.url) {
      redirect(data.url);
    }

    return { error: t('auth.actions.linkIdentityMissingRedirect') };
  } catch (err) {
    if (isNextRedirectError(err)) {
      throw err;
    }
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      return { error: err.message };
    }
    return {
      error:
        err instanceof Error ? err.message : t('auth.actions.unexpectedLinkIdentityError'),
    };
  }
}

/**
 * Server action for EP-A12 (`POST /api/v1/auth/contact`) to add and verify an email or phone contact.
 * Uses `withSingleSessionRefresh` to attempt at most one token refresh on HTTP 401 and gracefully handles `ALREADY_VERIFIED`.
 */
export async function addContactAction(
  _prevState: AuthActionResult,
  formData: FormData,
): Promise<AuthActionResult> {
  const { locale, t } = await getServerTranslations();
  const channelRaw = (formData.get('channel') as string)?.trim().toLowerCase();
  const channel: 'email' | 'phone' = channelRaw === 'phone' ? 'phone' : 'email';
  let contact = (formData.get('contact') as string)?.trim();

  if (!contact) {
    return {
      error:
        channel === 'phone'
          ? t('auth.actions.phoneRequired')
          : t('auth.actions.emailRequired'),
    };
  }

  const contactCheck =
    channel === 'phone'
      ? validateBdPhone(contact, locale)
      : validateEmail(contact, locale);
  if (!contactCheck.ok) {
    return { error: contactCheck.error, fieldErrors: { contact: contactCheck.error } };
  }
  contact = contactCheck.value;

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { error: t('auth.actions.sessionRequiredAddContact') };
    }

    const pendingResult = await withSingleSessionRefresh(supabase, session, (accessToken) =>
      addContact(accessToken, { channel, contact }),
    );
    if (!pendingResult) {
      return {
        error: t('auth.actions.sessionExpiredSignInAgain'),
        redirectTo: '/login',
      };
    }

    await setVerificationContext({
      type: channel,
      identifier: contact,
      context: 'secondary_contact',
    });
  } catch (err) {
    if (isNextRedirectError(err)) {
      throw err;
    }
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.unableToReachServerLater') };
    }
    if (err instanceof ApiError) {
      if (err.code === 'ALREADY_VERIFIED') {
        return {
          error:
            err.message ||
            t('auth.actions.alreadyVerifiedContact'),
          redirectTo: '/settings?verified=contact',
        };
      }
      return { error: err.message };
    }
    return { error: t('auth.actions.unexpectedAddContactError') };
  }

  redirect(`/verify?channel=${channel}`);
}

// ─── Account Deletion Server Actions (Screen 22 / EP-X01 / EP-X02) ───────────

export interface AccountDeletionActionResult {
  error?: string;
  success?: boolean;
  status?: 'scheduled' | 'in_progress' | 'completed';
  deletionReceipt?: string;
  receiptExpiresAt?: string;
  requestId?: string;
}

export interface AccountDeletionStatusResult {
  error?: string;
  status?: 'scheduled' | 'in_progress' | 'completed';
  completedAt?: string | null;
  providerDeletionRequested?: boolean;
}

/**
 * Server Action requesting account deletion via `POST /api/v1/account/deletion-requests` (EP-X01).
 * Requires confirmation === "DELETE" and live re-authentication credentials.
 * If status === 'completed', clears local Supabase session.
 */
export async function requestAccountDeletionAction(
  _prevState: AccountDeletionActionResult,
  formData: FormData,
): Promise<AccountDeletionActionResult> {
  const { t } = await getServerTranslations();
  const password = formData.get('password');
  const reauthToken = formData.get('reauth_token');

  const supabase = await createSupabaseServerClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    return {
      error: t('auth.actions.sessionExpiredShort'),
    };
  }

  const effectivePassword =
    typeof password === 'string' && password.trim() ? password.trim() : undefined;

  const effectiveReauthToken = effectivePassword
    ? undefined
    : typeof reauthToken === 'string' && reauthToken.trim()
      ? reauthToken.trim()
      : session.access_token;

  try {
    const response = await withSingleSessionRefresh(supabase, session, (accessToken) =>
      requestAccountDeletion(accessToken, {
        confirmation: 'DELETE',
        password: effectivePassword,
        reauth_token: effectiveReauthToken,
      }),
    );

    if (!response) {
      return {
        error: t('auth.actions.sessionExpiredShort'),
      };
    }

    if (response.status === 'completed') {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Best effort local sign out
      }
      try {
        const cookieStore = await cookies();
        clearRememberMeCookies(cookieStore);
        clearLoginHintCookie(cookieStore);
        clearOAuthLoginHintCookie(cookieStore);
        clearPostResetLoginHintCookie(cookieStore);
        cookieStore.set('account_deleted', 'true', {
          path: '/',
          maxAge: 15,
          sameSite: 'lax',
          httpOnly: false,
        });
      } catch {
        // Best effort cookie set
      }
    } else {
      try {
        const cookieStore = await cookies();
        clearLoginHintCookie(cookieStore);
        clearOAuthLoginHintCookie(cookieStore);
        clearPostResetLoginHintCookie(cookieStore);
      } catch {
        // Best effort login hint cleanup
      }
    }

    return {
      success: true,
      status: response.status,
      deletionReceipt: response.deletion_receipt,
      receiptExpiresAt: response.receipt_expires_at,
      requestId: response.id,
    };
  } catch (err) {
    if (isNextRedirectError(err)) {
      throw err;
    }
    if (err instanceof NetworkError) {
      return {
        error: t('auth.actions.unableToReachServer'),
      };
    }
    if (err instanceof ApiError) {
      if (err.code === 'CONFIRMATION_MISMATCH') {
        return {
          error: t('auth.actions.confirmationMustEqualDelete'),
        };
      }
      if (
        err.code === 'REAUTH_REQUIRED' ||
        err.code === 'AUTH_INVALID_CREDENTIALS' ||
        err.code === 'INVALID_CREDENTIALS' ||
        err.code === 'INVALID_PASSWORD' ||
        err.statusCode === 401
      ) {
        return {
          error: t('auth.actions.incorrectPassword'),
        };
      }
      if (err.code === 'VERIFIED_CONTACT_REQUIRED') {
        return {
          error: t('auth.actions.verifyContactBeforeDelete'),
        };
      }
      if (err.code === 'DELETION_ALREADY_REQUESTED') {
        return {
          error: t('auth.actions.deletionAlreadyInProgress'),
        };
      }
      return {
        error: err.message || t('auth.actions.unableToDeleteAccount'),
      };
    }
    return {
      error: t('errors.generic'),
    };
  }
}

/**
 * Server Action polling account deletion status using a DeletionReceipt via EP-X02.
 */
export async function pollAccountDeletionStatusAction(
  receipt: string,
): Promise<AccountDeletionStatusResult> {
  const { t } = await getServerTranslations();
  if (!receipt || typeof receipt !== 'string' || !receipt.trim()) {
    return { error: t('auth.actions.validDeletionReceiptRequired') };
  }

  try {
    const statusRes = await getAccountDeletionStatus(receipt.trim(), true);
    if (statusRes.status === 'completed') {
      const supabase = await createSupabaseServerClient();
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Best effort local sign out
      }
      try {
        const cookieStore = await cookies();
        clearRememberMeCookies(cookieStore);
        clearLoginHintCookie(cookieStore);
        clearOAuthLoginHintCookie(cookieStore);
        clearPostResetLoginHintCookie(cookieStore);
        cookieStore.set('account_deleted', 'true', {
          path: '/',
          maxAge: 15,
          sameSite: 'lax',
          httpOnly: false,
        });
      } catch {
        // Best effort cookie cleanup
      }
    }

    return {
      status: statusRes.status,
      completedAt: statusRes.completed_at,
      providerDeletionRequested: statusRes.provider_deletion_requested,
    };
  } catch (err) {
    if (err instanceof NetworkError) {
      return { error: t('auth.actions.networkErrorDeletionStatus') };
    }
    if (err instanceof ApiError) {
      return { error: err.message };
    }
    return { error: t('auth.actions.unableToVerifyDeletionStatus') };
  }
}
