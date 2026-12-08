import { createHash, randomUUID } from 'node:crypto';
import { HttpException, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from 'typeorm';
import { DatabaseService } from './database.service.js';
import { fail } from '../../common/http.js';
import { profileComplete } from '../../common/profile-completeness.js';
import { encryptProviderPayload } from '../../common/provider-token-crypto.js';
import { formatSanitizedErrorForLog } from '../../common/redact.js';
import { features } from '../policy.js';
import { AuthAbuseControl } from '../abuse-control/abuse-control.service.js';
import { trustedClientIp } from '../client-ip.js';
import {
  normalizeAddContactRequest,
  normalizeForgotPasswordRequest,
  normalizeLinkIdentityRequest,
  normalizeLoginRequest,
  normalizeRefreshTokenRequest,
  normalizeResetPasswordRequest,
  normalizeVerifyEmailRequest,
  normalizeVerifyPhoneRequest,
} from '../registration.dto.js';
import type { Request } from 'express';
import { SessionApprovalService } from './session-approval.service.js';
import { OtpSecretStore } from './otp-secret-store.service.js';
import { EmailRegistrationProvider } from './email-registration.provider.js';
import { TextBeeSmsProvider, maskPhone } from './textbee-sms.provider.js';
export interface JwtIdentity {
  sub: string;
  sessionId: string;
  authProvider?: string;
  amr?: Array<{ method: string; timestamp?: number; provider?: string }>;
}
export interface AuthIdentity {
  provider: string;
  id: string;
  identity_data?: { sub?: string };
  last_sign_in_at?: string;
  updated_at?: string;
  created_at?: string;
}
interface AuthUser {
  id: string;
  email?: string;
  phone?: string;
  email_confirmed_at?: string;
  phone_confirmed_at?: string;
  identities?: AuthIdentity[];
}
interface ProviderSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}
type ProviderLoginResult = ProviderSession | { unverified: true };
/** Values accepted by the public.auth_provider enum (001_enums.sql). */
const SUPPORTED_AUTH_PROVIDERS: readonly string[] = [
  'email',
  'phone',
  'google',
  'facebook',
];
const EXACT_OAUTH_AMR_MATCH_WINDOW_SEC = 5;
const SYNTHETIC_PHONE_EMAIL_DOMAINS = [
  '@synthetic.mentor',
  '@phone.invalid',
] as const;

export function isSyntheticPhoneEmail(
  email: string | null | undefined,
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return SYNTHETIC_PHONE_EMAIL_DOMAINS.some((domain) =>
    normalized.endsWith(domain),
  );
}

function nonSyntheticEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  return isSyntheticPhoneEmail(email) ? null : email;
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code =
    'code' in error && typeof (error as { code: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;
  if (code === '23505') {
    return true;
  }
  if ('driverError' in error) {
    const driverError = (error as { driverError: unknown }).driverError;
    if (driverError && typeof driverError === 'object') {
      const driverCode =
        'code' in driverError &&
        typeof (driverError as { code: unknown }).code === 'string'
          ? (driverError as { code: string }).code
          : undefined;
      if (driverCode === '23505') {
        return true;
      }
    }
  }
  return false;
}

const OAUTH_SESSION_PROVIDER_MAX_ENTRIES = 10_000;
const OAUTH_SESSION_PROVIDER_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly oauthSessionProviders = new Map<
    string,
    { provider: string; expiresAt: number }
  >();
  private readonly oauthSessionProviderMaxEntries =
    OAUTH_SESSION_PROVIDER_MAX_ENTRIES;
  private readonly oauthSessionProviderTtlMs = OAUTH_SESSION_PROVIDER_TTL_MS;

  private pruneExpiredOAuthSessionProviders(now: number = Date.now()): void {
    for (const [sessionId, entry] of this.oauthSessionProviders.entries()) {
      if (entry.expiresAt <= now) {
        this.oauthSessionProviders.delete(sessionId);
      }
    }
  }

  private getOAuthSessionProvider(
    sessionId: string,
    now: number = Date.now(),
  ): string | undefined {
    const entry = this.oauthSessionProviders.get(sessionId);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= now) {
      this.oauthSessionProviders.delete(sessionId);
      return undefined;
    }
    // Refresh LRU order on read
    this.oauthSessionProviders.delete(sessionId);
    this.oauthSessionProviders.set(sessionId, entry);
    return entry.provider;
  }

  private setOAuthSessionProvider(
    sessionId: string,
    provider: string,
    now: number = Date.now(),
  ): void {
    this.pruneExpiredOAuthSessionProviders(now);
    if (this.oauthSessionProviders.has(sessionId)) {
      this.oauthSessionProviders.delete(sessionId);
    }
    while (
      this.oauthSessionProviders.size >= this.oauthSessionProviderMaxEntries
    ) {
      const oldestKey = this.oauthSessionProviders.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.oauthSessionProviders.delete(oldestKey);
    }
    this.oauthSessionProviders.set(sessionId, {
      provider,
      expiresAt: now + this.oauthSessionProviderTtlMs,
    });
  }

  private deleteOAuthSessionProvider(sessionId?: string): void {
    if (sessionId) {
      this.oauthSessionProviders.delete(sessionId);
    }
  }

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly abuse: AuthAbuseControl,
    private readonly approvals: SessionApprovalService,
    @Optional() private readonly otpStore?: OtpSecretStore,
    @Optional() private readonly emailProvider?: EmailRegistrationProvider,
    @Optional() private readonly smsProvider?: TextBeeSmsProvider,
  ) {}

  private async authUser(authorization: string): Promise<AuthUser> {
    const response = await fetch(
      `${this.config.getOrThrow<string>('SUPABASE_URL').replace(/\/$/, '')}/auth/v1/user`,
      {
        headers: {
          Authorization: authorization,
          apikey: this.config.getOrThrow<string>('SUPABASE_ANON_KEY'),
        },
        signal: AbortSignal.timeout(10000),
      },
    ).catch(() =>
      fail(503, 'SERVICE_UNAVAILABLE', 'Auth service is unavailable'),
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403)
        fail(401, 'INVALID_TOKEN', 'Auth session is unavailable');
      fail(503, 'SERVICE_UNAVAILABLE', 'Auth service is unavailable');
    }
    return (await response.json()) as AuthUser;
  }

  private sessionIdentity(accessToken: string): JwtIdentity {
    try {
      const parts = accessToken.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT');
      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as { sub?: unknown; session_id?: unknown; exp?: unknown };
      if (
        typeof payload.sub !== 'string' ||
        typeof payload.session_id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          payload.session_id,
        ) ||
        typeof payload.exp !== 'number' ||
        payload.exp <= Date.now() / 1000
      )
        throw new Error('Invalid JWT claims');
      return { sub: payload.sub, sessionId: payload.session_id };
    } catch {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    }
  }

  async login(body: unknown, request: Request) {
    const input = normalizeLoginRequest(body);
    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('login', ip);
    }
    const notFoundMessage =
      input.channel === 'phone'
        ? 'No account found with this phone number.'
        : 'No account found with this email address.';
    const exists = await this.accountExists(input.channel, input.identifier);
    if (!exists) {
      fail(404, 'AUTH_USER_NOT_FOUND', notFoundMessage);
    }
    let verifiedPhonePasswordHash: string | null = null;
    let providerResult: ProviderLoginResult;
    try {
      providerResult = await this.abuse.login<ProviderLoginResult>(
        { channel: input.channel, identifier: input.identifier },
        ip,
        async () => {
          const response = await fetch(
            `${this.config.getOrThrow<string>('SUPABASE_URL').replace(/\/$/, '')}/auth/v1/token?grant_type=password`,
            {
              method: 'POST',
              headers: {
                apikey: this.config.getOrThrow<string>('SUPABASE_ANON_KEY'),
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                [input.channel]: input.identifier,
                password: input.password,
              }),
              signal: AbortSignal.timeout(10000),
            },
          );
          if (
            response.status === 400 ||
            response.status === 401 ||
            (response.status === 422 && input.channel === 'phone')
          ) {
            const error = (await response.json().catch(() => null)) as {
              code?: unknown;
              error_code?: unknown;
            } | null;
            if (
              ['email_not_confirmed', 'phone_not_confirmed'].includes(
                String(error?.code),
              ) ||
              ['email_not_confirmed', 'phone_not_confirmed'].includes(
                String(error?.error_code),
              )
            )
              return {
                success: true as const,
                value: { unverified: true as const },
              };
            if (
              input.channel === 'phone' &&
              (error?.error_code === 'phone_provider_disabled' ||
                error?.code === 'phone_provider_disabled')
            ) {
              const fallbackResult = await this.loginPhoneWhenProviderDisabled(
                input.identifier,
                input.password,
              );
              if (!fallbackResult.success) {
                return { success: false as const };
              }
              if ('verifiedPasswordHash' in fallbackResult) {
                verifiedPhonePasswordHash = fallbackResult.verifiedPasswordHash;
              }
              return { success: true as const, value: fallbackResult.value };
            }
            if (response.status === 400 || response.status === 401) {
              return { success: false as const };
            }
          }
          if (!response.ok) throw new Error('Auth provider unavailable');
          return {
            success: true as const,
            value: (await response.json()) as ProviderSession,
          };
        },
      );
    } catch (error) {
      if (
        error instanceof HttpException &&
        error.getStatus() === 401 &&
        ((error.getResponse() as { code?: string } | null)?.code ===
          'INVALID_CREDENTIALS' ||
          (error.getResponse() as { code?: string } | null)?.code ===
            'AUTH_INVALID_CREDENTIALS')
      ) {
        const stillExists = await this.accountExists(
          input.channel,
          input.identifier,
        );
        if (!stillExists) {
          fail(404, 'AUTH_USER_NOT_FOUND', notFoundMessage);
        }
        fail(
          401,
          'AUTH_INVALID_CREDENTIALS',
          'Invalid credentials. Please try again.',
        );
      }
      throw error;
    }
    if ('unverified' in providerResult)
      fail(403, 'UNVERIFIED_ACCOUNT', 'Verify the account before login');
    const providerSession = providerResult;
    const identity = this.sessionIdentity(providerSession.access_token);
    const user = await this.authUser(`Bearer ${providerSession.access_token}`);
    if (user.id !== identity.sub)
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    // Real login-time consumer for `auth:v1:reset-cleanup:${userId}`:
    // Resume any unfinished channel-mapping sync, fallback account bootstrap, or prior-session
    // revocation before checking `public.users` / `public.user_auth_providers`, preserving the
    // newly minted `identity.sessionId`. If DB is still unavailable, keep the Redis record intact
    // and return a retryable 503 SERVICE_UNAVAILABLE.
    const cleanupResult = await this.reconcilePendingResetCleanup(
      identity.sub,
      { preserveSessionId: identity.sessionId },
    );
    if (
      cleanupResult.found &&
      (cleanupResult.remaining.account_bootstrap ||
        cleanupResult.remaining.channel_mapping_sync ||
        cleanupResult.remaining.local_session_revocation)
    ) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Account recovery cleanup is still pending. Please try signing in again shortly.',
        [],
        true,
        5,
      );
    }
    const approveLogin = async (db: EntityManager) => {
      if (verifiedPhonePasswordHash !== null) {
        const authRows = await db.query(
          `SELECT encrypted_password
             FROM auth.users
            WHERE id = $1
              AND deleted_at IS NULL
            FOR UPDATE`,
          [identity.sub],
        );
        const authRow = Array.isArray(authRows) ? authRows[0] : undefined;
        if (
          !authRow?.encrypted_password ||
          authRow.encrypted_password !== verifiedPhonePasswordHash
        ) {
          return { passwordChanged: true as const };
        }
      }
      const [account] = await db.query(
        `SELECT u.verified_contact,p.verified_at,p.contact_value
           FROM public.users u
           LEFT JOIN public.user_auth_providers p
             ON p.user_id=u.id AND p.provider=$2::public.auth_provider
          WHERE u.id=$1`,
        [identity.sub, input.channel],
      );
      const contactMatches =
        input.channel === 'phone'
          ? typeof account?.contact_value === 'string' &&
            account.contact_value.replace(/^\+/, '') ===
              input.identifier.replace(/^\+/, '')
          : typeof account?.contact_value === 'string' &&
            account.contact_value.toLowerCase() ===
              input.identifier.toLowerCase();
      if (!account?.verified_contact || !account.verified_at || !contactMatches)
        fail(403, 'UNVERIFIED_ACCOUNT', 'Verify the account before login');
      await this.approvals.approve(
        db,
        identity.sub,
        identity.sessionId,
        'password_login',
      );
      await db.query(
        'UPDATE public.users SET last_login_at=now() WHERE id=$1',
        [identity.sub],
      );
      return this.meInTransaction(db, identity.sub);
    };
    const result =
      verifiedPhonePasswordHash !== null
        ? await this.database.transaction(
            identity.sub,
            approveLogin,
            false,
            true,
            false,
          )
        : await this.database.transaction(
            identity.sub,
            approveLogin,
            false,
            true,
          );
    if ('passwordChanged' in result) {
      try {
        await this.database.transaction(
          null,
          async (qr) => {
            await qr.query('DELETE FROM auth.sessions WHERE id = $1::uuid', [
              identity.sessionId,
            ]);
          },
          false,
          false,
          false,
        );
      } catch (revokeError) {
        this.logger.error(
          `Failed to revoke newly minted GoTrue session ${identity.sessionId}`,
          formatSanitizedErrorForLog(revokeError),
        );
      }
      fail(
        401,
        'INVALID_CREDENTIALS',
        'Invalid credentials. Please try again.',
      );
    }
    return {
      access_token: providerSession.access_token,
      refresh_token: providerSession.refresh_token,
      expires_in: providerSession.expires_in,
      token_type: 'Bearer' as const,
      user: result.user,
      profile_complete: result.profile_complete,
      next_step: result.profile_complete
        ? ('app_home' as const)
        : ('profile_setup' as const),
    };
  }

  /**
   * Checks whether a non-deleted account exists for the normalized email or phone identifier,
   * including an `auth.users` account awaiting post-reset fallback bootstrap in Redis.
   */
  private async accountExists(
    channel: 'email' | 'phone',
    identifier: string,
  ): Promise<boolean> {
    if (typeof this.database?.query !== 'function') return true;
    const rows = await this.database.query(
      channel === 'phone'
        ? `SELECT u.id, (pu.id IS NOT NULL) AS has_app_row
             FROM auth.users u
             LEFT JOIN public.users pu ON pu.id = u.id
            WHERE u.deleted_at IS NULL
              AND (
                u.phone IN ($1, ltrim($1, '+'))
                OR pu.phone IN ($1, ltrim($1, '+'))
                OR EXISTS (
                  SELECT 1
                    FROM public.user_auth_providers p
                   WHERE p.user_id = u.id
                     AND p.provider = 'phone'
                     AND p.contact_value IN ($1, ltrim($1, '+'))
                )
              )
            ORDER BY (pu.id IS NOT NULL) DESC
            LIMIT 1`
        : `SELECT u.id, (pu.id IS NOT NULL) AS has_app_row
             FROM auth.users u
             LEFT JOIN public.users pu ON pu.id = u.id
            WHERE u.deleted_at IS NULL
              AND (
                (
                  lower(COALESCE(u.email, '')) = $1
                  AND lower(COALESCE(u.email, '')) NOT LIKE '%@synthetic.mentor'
                  AND lower(COALESCE(u.email, '')) NOT LIKE '%@phone.invalid'
                )
                OR lower(COALESCE(pu.email, '')) = $1
                OR EXISTS (
                  SELECT 1
                    FROM public.user_auth_providers p
                   WHERE p.user_id = u.id
                     AND p.provider = 'email'
                     AND lower(p.contact_value) = $1
                )
              )
            ORDER BY (pu.id IS NOT NULL) DESC
            LIMIT 1`,
      [identifier],
    );
    if (!Array.isArray(rows)) return true;
    const row = rows[0];
    if (!row) return false;
    if (row.has_app_row === false) {
      const pendingCleanup = await this.readPendingResetCleanup(String(row.id));
      return pendingCleanup?.fallbackBootstrapPending === true;
    }
    return true;
  }
  async bootstrap(
    identity: JwtIdentity,
    authorization: string,
    provider?: string,
    providerRevocationToken?: string,
  ) {
    if (
      identity.sessionId &&
      typeof this.approvals?.isSessionRevoked === 'function'
    ) {
      const revoked = await this.approvals.isSessionRevoked(
        identity.sub,
        identity.sessionId,
      );
      if (revoked) {
        fail(401, 'INVALID_TOKEN', 'Session has been revoked');
      }
    }
    // A live Auth lookup is required before provisioning. Never trust user metadata or JWT contacts.
    const user = await this.authUser(authorization);
    if (user.id !== identity.sub)
      fail(401, 'INVALID_TOKEN', 'Identity mismatch');
    const identities = (user.identities || []).filter((i) =>
      ['email', 'phone', 'google', 'facebook'].includes(i.provider),
    );
    const boundOAuthProvider = identity.sessionId
      ? this.getOAuthSessionProvider(identity.sessionId)
      : undefined;
    if (
      provider &&
      boundOAuthProvider &&
      boundOAuthProvider !== provider.toLowerCase()
    ) {
      fail(
        422,
        'PROVIDER_MISMATCH',
        'Requested OAuth provider does not match the bound session provider',
      );
    }
    let amr = identity.amr;
    let payload:
      | {
          amr?: unknown;
          email?: string;
          phone?: string;
          app_metadata?: { provider?: string; providers?: string[] };
        }
      | undefined;
    if (authorization?.startsWith('Bearer ')) {
      try {
        const parts = authorization.slice(7).split('.');
        if (parts.length === 3) {
          payload = JSON.parse(
            Buffer.from(parts[1], 'base64url').toString('utf8'),
          );
          if (!amr && Array.isArray(payload?.amr)) {
            amr = payload.amr as Array<{
              method: string;
              timestamp?: number;
              provider?: string;
            }>;
          }
        }
      } catch {
        // Ignore token parsing failure; amr remains undefined
      }
    }

    const effectiveUserEmail = nonSyntheticEmail(user.email);
    const effectiveEmail =
      effectiveUserEmail || nonSyntheticEmail(payload?.email);
    const effectivePhone = user.phone || payload?.phone || null;

    let activeProvider: string;
    let activeContact: string | null = null;
    let needsDbOAuthProviderCheck = false;

    if (provider) {
      if (!['google', 'facebook'].includes(provider))
        fail(422, 'PROVIDER_MISMATCH', 'Unsupported OAuth provider');
      if (!identities.some((i) => i.provider === provider))
        fail(
          422,
          'PROVIDER_MISMATCH',
          'Provider is not linked to this Auth identity',
        );

      const oauthAmrEntries = (amr || []).filter(
        (entry) => entry.method === 'oauth',
      );
      if (oauthAmrEntries.length === 0) {
        fail(
          422,
          'PROVIDER_MISMATCH',
          'Session was not authenticated via the requested OAuth provider',
        );
      }

      const explicitProviderEntries = oauthAmrEntries.filter(
        (entry) => typeof entry.provider === 'string' && entry.provider.trim(),
      );
      if (explicitProviderEntries.length > 0) {
        const matchesExplicit = explicitProviderEntries.some(
          (entry) => entry.provider?.toLowerCase() === provider.toLowerCase(),
        );
        if (!matchesExplicit) {
          fail(
            422,
            'PROVIDER_MISMATCH',
            'Session was not authenticated via the requested OAuth provider',
          );
        }
      } else {
        needsDbOAuthProviderCheck = true;
      }
      activeProvider = provider.toLowerCase();
      activeContact = effectiveUserEmail;
    } else {
      const oauthEntry = amr?.find((entry) => entry.method === 'oauth');
      if (oauthEntry) {
        const explicitOAuthProvider = oauthEntry.provider?.toLowerCase();
        if (boundOAuthProvider) {
          activeProvider = boundOAuthProvider;
          needsDbOAuthProviderCheck = true;
        } else if (explicitOAuthProvider) {
          if (!['google', 'facebook'].includes(explicitOAuthProvider)) {
            fail(
              422,
              'PROVIDER_MISMATCH',
              'OAuth session is ambiguous or missing an explicit provider in AMR',
            );
          }
          activeProvider = explicitOAuthProvider;
        } else {
          const metaProvider = payload?.app_metadata?.provider?.toLowerCase();
          if (metaProvider && ['google', 'facebook'].includes(metaProvider)) {
            activeProvider = metaProvider;
          } else {
            const oauthIdentities = identities.filter((i) =>
              ['google', 'facebook'].includes(i.provider),
            );
            activeProvider =
              oauthIdentities.length === 1 ? oauthIdentities[0].provider : '';
          }
          needsDbOAuthProviderCheck = true;
        }
        activeContact = effectiveEmail;
      } else if (amr?.some((entry) => entry.method === 'sms')) {
        activeProvider = 'phone';
        activeContact = effectivePhone;
      } else if (amr?.some((entry) => entry.method === 'password')) {
        const phoneOnly = Boolean(user.phone && !effectiveUserEmail);
        activeProvider = phoneOnly ? 'phone' : 'email';
        activeContact = phoneOnly ? user.phone || null : effectiveEmail;
      } else if (amr?.some((entry) => entry.method === 'otp')) {
        if (effectivePhone) {
          activeProvider = 'phone';
          activeContact = effectivePhone;
        } else {
          activeProvider = 'email';
          activeContact = effectiveEmail;
        }
      } else if (payload?.app_metadata?.provider) {
        const metaProvider = payload.app_metadata.provider.toLowerCase();
        if (['google', 'facebook'].includes(metaProvider)) {
          needsDbOAuthProviderCheck = true;
        }
        if (metaProvider === 'email' && effectivePhone && !effectiveEmail) {
          activeProvider = 'phone';
          activeContact = effectivePhone;
        } else {
          activeProvider = metaProvider;
          activeContact =
            activeProvider === 'phone' ? effectivePhone : effectiveEmail;
        }
      } else if (user.phone && !effectiveUserEmail) {
        activeProvider = 'phone';
        activeContact = user.phone;
      } else {
        activeProvider = 'email';
        activeContact = effectiveEmail;
      }
    }

    const email = user.email_confirmed_at ? effectiveUserEmail : null;
    const phone = user.phone_confirmed_at
      ? user.phone?.startsWith('+')
        ? user.phone
        : `+${user.phone}`
      : null;
    if (provider && phone && !/^\+8801[3-9][0-9]{8}$/.test(phone))
      fail(
        422,
        'VALIDATION_FAILED',
        'Only Bangladesh mobile contacts are supported',
      );

    const incomingEmail = provider ? (email || '').trim().toLowerCase() : '';
    const incomingDigits = provider ? phone?.replace(/\D/g, '') || null : null;
    const txResult = await this.database
      .transaction(
        user.id,
        async (db) => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
            user.id,
          ]);
          const [authUserState] = await db.query(
            'SELECT EXISTS (SELECT 1 FROM auth.users WHERE id = $1::uuid) AS auth_user_exists',
            [user.id],
          );
          if (authUserState?.auth_user_exists === false) {
            fail(401, 'INVALID_TOKEN', 'Invalid or expired token');
          }

          const oauthIdentities = needsDbOAuthProviderCheck
            ? await db.query(
                `SELECT provider,
                          last_sign_in_at,
                          updated_at,
                          created_at,
                          GREATEST(
                            COALESCE(last_sign_in_at, '-infinity'::timestamptz),
                            COALESCE(updated_at, '-infinity'::timestamptz),
                            COALESCE(created_at, '-infinity'::timestamptz)
                          ) AS max_activity_at
                     FROM auth.identities
                    WHERE user_id = $1::uuid`,
                [user.id],
              )
            : [];
          const emailCollisions = incomingEmail
            ? await db.query(
                `SELECT i.user_id
                     FROM auth.identities i
                     JOIN auth.users au ON au.id = i.user_id
                    WHERE LOWER(i.identity_data->>'email') = $1
                      AND au.deleted_at IS NULL
                      AND EXISTS (SELECT 1 FROM public.users pu WHERE pu.id = au.id)
                      AND au.email_confirmed_at IS NOT NULL
                      AND (
                        LOWER(au.email) = $1
                        OR LOWER(COALESCE(i.identity_data->>'email_verified', 'false')) = 'true'
                      )
                      AND i.user_id <> $2
                    LIMIT 1`,
                [incomingEmail, user.id],
              )
            : [];
          const phoneCollisions = incomingDigits
            ? await db.query(
                `SELECT i.user_id
                     FROM auth.identities i
                     JOIN auth.users au ON au.id = i.user_id
                    WHERE i.provider = 'phone'
                      AND au.deleted_at IS NULL
                      AND EXISTS (SELECT 1 FROM public.users pu WHERE pu.id = au.id)
                      AND (i.identity_data->>'phone' = $1 OR i.identity_data->>'phone' = $2)
                      AND au.phone_confirmed_at IS NOT NULL
                      AND i.user_id <> $3
                    LIMIT 1`,
                [`+${incomingDigits}`, incomingDigits, user.id],
              )
            : [];
          const privilegedReads = {
            oauthIdentities,
            emailCollisions,
            phoneCollisions,
          };

          let clearedPendingPreHijackEmail = false;
          if (
            provider &&
            incomingEmail &&
            (!Array.isArray(emailCollisions) || emailCollisions.length === 0)
          ) {
            const pendingRows = await db.query(
              `SELECT contact_value FROM public.user_auth_providers
                WHERE user_id=$1 AND provider='email' AND verified_at IS NULL`,
              [user.id],
            );
            const pendingEmailBeforeRoleDrop = Array.isArray(pendingRows)
              ? pendingRows[0]
              : undefined;
            const otherVerifiedRows = await db.query(
              `SELECT 1 FROM public.user_auth_providers
                WHERE provider = 'email'
                  AND LOWER(contact_value) = $1
                  AND verified_at IS NOT NULL
                  AND user_id <> $2
                LIMIT 1`,
              [incomingEmail, user.id],
            );
            const otherVerifiedEmail = Array.isArray(otherVerifiedRows)
              ? otherVerifiedRows[0]
              : undefined;
            if (
              !otherVerifiedEmail &&
              typeof pendingEmailBeforeRoleDrop?.contact_value === 'string' &&
              pendingEmailBeforeRoleDrop.contact_value.trim().toLowerCase() ===
                incomingEmail
            ) {
              // Pre-hijack safety: verified OAuth overrides an unverified password registration
              // for the same email, clearing any attacker-supplied password and stale pending identity.
              await db.query(
                `UPDATE auth.users
                    SET encrypted_password = NULL,
                        updated_at = clock_timestamp()
                  WHERE id = $1::uuid
                    AND deleted_at IS NULL`,
                [user.id],
              );
              await db.query(
                `DELETE FROM auth.identities
                  WHERE user_id = $1::uuid
                    AND provider = 'email'`,
                [user.id],
              );
              await db.query(
                `DELETE FROM public.user_auth_providers
                  WHERE user_id=$1 AND provider='email' AND verified_at IS NULL`,
                [user.id],
              );
              clearedPendingPreHijackEmail = true;
            }
          }

          await db.query('SET LOCAL ROLE service_role');

          if (needsDbOAuthProviderCheck) {
            const dbOAuthRows = (
              Array.isArray(privilegedReads.oauthIdentities)
                ? privilegedReads.oauthIdentities
                : []
            ).filter(
              (row: { provider?: string }) =>
                row?.provider && ['google', 'facebook'].includes(row.provider),
            );
            const candidateOAuth = (
              dbOAuthRows.length > 0 ? dbOAuthRows : identities
            ).filter((i: { provider: string }) =>
              ['google', 'facebook'].includes(i.provider),
            );

            const toEpochSec = (val?: string | Date | null): number => {
              if (!val) return -Infinity;
              const ms =
                val instanceof Date ? val.getTime() : Date.parse(String(val));
              return Number.isNaN(ms) ? -Infinity : Math.floor(ms / 1000);
            };

            const getIdentityActivitySec = (row: unknown): number => {
              if (!row || typeof row !== 'object') return -Infinity;
              const r = row as {
                max_activity_at?: unknown;
                last_sign_in_at?: unknown;
                updated_at?: unknown;
                created_at?: unknown;
              };
              if (
                typeof r.max_activity_at === 'string' ||
                r.max_activity_at instanceof Date
              ) {
                const sec = toEpochSec(r.max_activity_at);
                if (sec !== -Infinity) return sec;
              }
              const lastSignIn =
                typeof r.last_sign_in_at === 'string' ||
                r.last_sign_in_at instanceof Date
                  ? r.last_sign_in_at
                  : null;
              const updated =
                typeof r.updated_at === 'string' || r.updated_at instanceof Date
                  ? r.updated_at
                  : null;
              const created =
                typeof r.created_at === 'string' || r.created_at instanceof Date
                  ? r.created_at
                  : null;
              return Math.max(
                toEpochSec(lastSignIn),
                toEpochSec(updated),
                toEpochSec(created),
              );
            };

            const getIdentityEvidenceSecs = (row: unknown): number[] => {
              if (!row || typeof row !== 'object') return [];
              const value = row as {
                max_activity_at?: unknown;
                last_sign_in_at?: unknown;
                updated_at?: unknown;
                created_at?: unknown;
              };
              return [
                value.last_sign_in_at,
                value.updated_at,
                value.created_at,
                value.max_activity_at,
              ]
                .map((timestamp) =>
                  typeof timestamp === 'string' || timestamp instanceof Date
                    ? toEpochSec(timestamp)
                    : -Infinity,
                )
                .filter((timestamp) => timestamp !== -Infinity);
            };

            if (provider) {
              if (
                !candidateOAuth.some(
                  (i: { provider: string }) => i.provider === activeProvider,
                )
              ) {
                fail(
                  422,
                  'PROVIDER_MISMATCH',
                  'Session was not authenticated via the requested OAuth provider',
                );
              }

              if (candidateOAuth.length > 1) {
                const oauthAmrEntry = (amr || []).find(
                  (entry) => entry.method === 'oauth',
                );
                const amrOAuthTimestampSec =
                  typeof oauthAmrEntry?.timestamp === 'number'
                    ? oauthAmrEntry.timestamp > 1e11
                      ? Math.floor(oauthAmrEntry.timestamp / 1000)
                      : oauthAmrEntry.timestamp
                    : undefined;

                const hasInlineProvider = Boolean(oauthAmrEntry?.provider);
                const sessionBoundToRequested =
                  boundOAuthProvider === activeProvider;
                if (!hasInlineProvider && !sessionBoundToRequested) {
                  const requestedRow = candidateOAuth.find(
                    (i: { provider: string }) => i.provider === activeProvider,
                  );
                  const requestedHasExactEvidence =
                    typeof amrOAuthTimestampSec === 'number' && requestedRow
                      ? getIdentityEvidenceSecs(requestedRow).some(
                          (timestamp) =>
                            Math.abs(timestamp - amrOAuthTimestampSec) <=
                            EXACT_OAUTH_AMR_MATCH_WINDOW_SEC,
                        )
                      : false;
                  if (!requestedHasExactEvidence) {
                    fail(
                      422,
                      'PROVIDER_MISMATCH',
                      'Requested OAuth provider does not match session authentication evidence',
                    );
                  }
                }
              }
            } else {
              if (candidateOAuth.length === 0) {
                fail(
                  422,
                  'PROVIDER_MISMATCH',
                  'Session was not authenticated via the requested OAuth provider',
                );
              }

              if (boundOAuthProvider) {
                if (
                  !candidateOAuth.some(
                    (row: { provider: string }) =>
                      row.provider === boundOAuthProvider,
                  )
                ) {
                  fail(
                    422,
                    'PROVIDER_MISMATCH',
                    'Bound session provider is no longer linked',
                  );
                }
                activeProvider = boundOAuthProvider;
              } else if (candidateOAuth.length === 1) {
                activeProvider = candidateOAuth[0].provider;
              } else {
                const verifiedAuthRows = await db.query(
                  `SELECT provider, contact_value
                     FROM public.user_auth_providers
                    WHERE user_id = $1 AND verified_at IS NOT NULL`,
                  [user.id],
                );
                const verifiedProviderMap = new Map(
                  (Array.isArray(verifiedAuthRows) ? verifiedAuthRows : []).map(
                    (r: { provider: string; contact_value: string }) => [
                      r.provider,
                      r.contact_value,
                    ],
                  ),
                );
                const oauthAmrEntry = (amr || []).find(
                  (entry) => entry.method === 'oauth',
                );
                const amrOAuthTimestampSec =
                  typeof oauthAmrEntry?.timestamp === 'number'
                    ? oauthAmrEntry.timestamp > 1e11
                      ? Math.floor(oauthAmrEntry.timestamp / 1000)
                      : oauthAmrEntry.timestamp
                    : undefined;

                let selectedProvider: string | null = null;

                if (typeof amrOAuthTimestampSec === 'number') {
                  const matchingRows = candidateOAuth
                    .map((row) => ({
                      provider: row.provider,
                      verified: verifiedProviderMap.has(row.provider),
                      diff: Math.min(
                        ...getIdentityEvidenceSecs(row).map((timestamp) =>
                          Math.abs(timestamp - amrOAuthTimestampSec),
                        ),
                      ),
                    }))
                    .filter(
                      (item) => item.diff <= EXACT_OAUTH_AMR_MATCH_WINDOW_SEC,
                    )
                    .sort(
                      (a, b) =>
                        a.diff - b.diff ||
                        Number(b.verified) - Number(a.verified) ||
                        Number(b.provider === activeProvider) -
                          Number(a.provider === activeProvider),
                    );

                  if (matchingRows.length > 0) {
                    selectedProvider = matchingRows[0].provider;
                  }
                }

                if (!selectedProvider) {
                  const sortedCandidates = [...candidateOAuth].sort((a, b) => {
                    const aVerified = verifiedProviderMap.has(a.provider)
                      ? 1
                      : 0;
                    const bVerified = verifiedProviderMap.has(b.provider)
                      ? 1
                      : 0;
                    if (bVerified !== aVerified) return bVerified - aVerified;

                    const activityDifference =
                      getIdentityActivitySec(b) - getIdentityActivitySec(a);
                    if (activityDifference !== 0) return activityDifference;

                    if (activeContact) {
                      const aMatch =
                        verifiedProviderMap.get(a.provider)?.toLowerCase() ===
                        activeContact.toLowerCase()
                          ? 1
                          : 0;
                      const bMatch =
                        verifiedProviderMap.get(b.provider)?.toLowerCase() ===
                        activeContact.toLowerCase()
                          ? 1
                          : 0;
                      if (bMatch !== aMatch) return bMatch - aMatch;
                    }

                    return (
                      Number(b.provider === activeProvider) -
                      Number(a.provider === activeProvider)
                    );
                  });

                  selectedProvider = sortedCandidates[0].provider;
                }

                activeProvider = selectedProvider || '';
              }

              if (
                !activeProvider ||
                !['google', 'facebook'].includes(activeProvider) ||
                !candidateOAuth.some(
                  (i: { provider: string }) => i.provider === activeProvider,
                )
              ) {
                fail(
                  422,
                  'PROVIDER_MISMATCH',
                  'Session was not authenticated via the requested OAuth provider',
                );
              }
            }
          }
          if (!provider) {
            if (!SUPPORTED_AUTH_PROVIDERS.includes(activeProvider)) {
              fail(
                403,
                'UNVERIFIED_ACCOUNT',
                'Application account verification is incomplete',
              );
            }
            const lookupContact =
              activeProvider === 'phone' && activeContact
                ? activeContact.startsWith('+')
                  ? activeContact
                  : `+${activeContact}`
                : activeContact;
            if (
              (activeProvider === 'email' || activeProvider === 'phone') &&
              !lookupContact
            ) {
              fail(
                403,
                'UNVERIFIED_ACCOUNT',
                'Application account verification is incomplete',
              );
            }
            const isOAuthSync = ['google', 'facebook'].includes(activeProvider);
            const oauthSubject = isOAuthSync
              ? String(
                  identities.find(
                    (i: { provider: string }) => i.provider === activeProvider,
                  )?.identity_data?.sub || '',
                ).trim()
              : '';
            const [existing] = isOAuthSync
              ? await db.query(
                  `SELECT u.verified_contact, p.verified_at
                     FROM public.users u
                     JOIN public.user_auth_providers p
                       ON p.user_id = u.id AND p.provider = $2 AND p.verified_at IS NOT NULL
                    WHERE u.id = $1
                      AND ($3 = '' OR p.provider_subject = $3)`,
                  [user.id, activeProvider, oauthSubject],
                )
              : await db.query(
                  `SELECT u.verified_contact, p.verified_at
                     FROM public.users u
                     JOIN public.user_auth_providers p
                       ON p.user_id = u.id AND p.provider = $2 AND p.verified_at IS NOT NULL
                    WHERE u.id = $1
                      AND LOWER(p.contact_value) = LOWER($3)`,
                  [user.id, activeProvider, lookupContact],
                );
            if (!existing?.verified_contact || !existing?.verified_at) {
              fail(
                403,
                'UNVERIFIED_ACCOUNT',
                'Application account verification is incomplete',
              );
            }
            return this.meInTransaction(db, user.id);
          }
          if (!clearedPendingPreHijackEmail) {
            const [pendingEmail] = await db.query(
              `SELECT contact_value FROM public.user_auth_providers
                WHERE user_id=$1 AND provider='email' AND verified_at IS NULL`,
              [user.id],
            );
            if (pendingEmail) {
              if (
                provider &&
                incomingEmail &&
                typeof pendingEmail.contact_value === 'string' &&
                pendingEmail.contact_value.trim().toLowerCase() ===
                  incomingEmail
              ) {
                await db.query(
                  `DELETE FROM public.user_auth_providers
                    WHERE user_id=$1 AND provider='email' AND verified_at IS NULL`,
                  [user.id],
                );
                clearedPendingPreHijackEmail = true;
              } else {
                fail(
                  403,
                  'UNVERIFIED_ACCOUNT',
                  'Pending email registration must complete through verification',
                );
              }
            }
          }

          const verifiedContactMappings = await db.query(
            `SELECT provider, contact_value
               FROM public.user_auth_providers
              WHERE user_id = $1
                AND provider IN ('email', 'phone', 'google', 'facebook')
                AND verified_at IS NOT NULL
              FOR UPDATE`,
            [user.id],
          );
          for (const mapping of Array.isArray(verifiedContactMappings)
            ? verifiedContactMappings
            : []) {
            const contactValue = String(mapping.contact_value || '');
            if (
              mapping.provider === 'email' &&
              contactValue &&
              email &&
              contactValue.toLowerCase() !== email.toLowerCase()
            ) {
              fail(
                409,
                'IDENTITY_LINK_CONFLICT',
                'Account already has a different verified email mapped',
              );
            }
            if (
              mapping.provider === 'phone' &&
              contactValue &&
              phone &&
              contactValue.replace(/\D/g, '') !== phone.replace(/\D/g, '')
            ) {
              fail(
                409,
                'PHONE_CONFLICT',
                'Account already has a different verified phone mapped',
              );
            }
          }

          // Pre-flight check: ensure none of the incoming identities belong to another user account
          for (const i of identities) {
            const subject = (i.identity_data?.sub || i.id || '').trim();
            if (subject) {
              const [conflict] = await db.query(
                `SELECT user_id FROM public.user_auth_providers
                  WHERE provider = $1::public.auth_provider
                    AND provider_subject = $2
                    AND user_id <> $3
                  LIMIT 1`,
                [i.provider, subject, user.id],
              );
              if (conflict) {
                fail(
                  409,
                  'IDENTITY_LINK_CONFLICT',
                  'Identity belongs to another application account',
                );
              }
            }
          }

          // Reject cross-user email collision: a verified account or verified provider mapping with this email
          // already exists under a different user ID (in public.users, public.user_auth_providers, or auth.identities).
          const [existingPublicEmailCollision] = incomingEmail
            ? await db.query(
                `SELECT user_id FROM (
                   SELECT u.id AS user_id
                     FROM public.users u
                    WHERE LOWER(u.email) = $1
                      AND u.id <> $2
                      AND EXISTS (
                        SELECT 1 FROM public.user_auth_providers p
                         WHERE p.user_id = u.id
                           AND p.provider = 'email'
                           AND LOWER(p.contact_value) = $1
                           AND p.verified_at IS NOT NULL
                      )
                   UNION
                   SELECT user_id FROM public.user_auth_providers WHERE provider = 'email' AND LOWER(contact_value) = $1 AND verified_at IS NOT NULL AND user_id <> $2
                 ) AS email_collisions LIMIT 1`,
                [incomingEmail, user.id],
              )
            : [null];

          let existingEmailCollision = existingPublicEmailCollision;
          if (!existingEmailCollision && incomingEmail) {
            const [authEmailCollision] = Array.isArray(
              privilegedReads.emailCollisions,
            )
              ? privilegedReads.emailCollisions
              : [];
            if (authEmailCollision) {
              existingEmailCollision = authEmailCollision;
            }
          }

          const [existingUserRow] = await db.query(
            `SELECT id, phone FROM public.users WHERE id = $1`,
            [user.id],
          );

          if (existingEmailCollision) {
            return {
              __emailCollision: true as const,
              shouldCleanup: !existingUserRow,
              activeProvider,
            };
          }

          const normalizePhone = (
            p: string | null | undefined,
          ): string | null => {
            if (!p) return null;
            const digits = p.replace(/\D/g, '');
            return digits || null;
          };

          if (incomingDigits) {
            const phoneE164 = `+${incomingDigits}`;
            const [crossUserPhone] = await db.query(
              `SELECT user_id FROM (
                  SELECT u.id AS user_id FROM public.users u
                   WHERE (u.phone = $1 OR u.phone = $2)
                     AND u.id <> $3
                     AND EXISTS (
                       SELECT 1 FROM public.user_auth_providers p
                        WHERE p.user_id = u.id
                          AND p.provider = 'phone'
                          AND (p.contact_value = $1 OR p.contact_value = $2)
                          AND p.verified_at IS NOT NULL
                     )
                 UNION
                 SELECT user_id FROM public.user_auth_providers
                  WHERE provider = 'phone'
                    AND (contact_value = $1 OR contact_value = $2)
                    AND verified_at IS NOT NULL
                    AND user_id <> $3
               ) AS phone_collisions LIMIT 1`,
              [phoneE164, incomingDigits, user.id],
            );
            if (crossUserPhone) {
              fail(
                409,
                'PHONE_CONFLICT',
                'Phone number is already associated with another account',
              );
            }

            const [authPhoneCollision] = Array.isArray(
              privilegedReads.phoneCollisions,
            )
              ? privilegedReads.phoneCollisions
              : [];
            if (authPhoneCollision) {
              fail(
                409,
                'PHONE_CONFLICT',
                'Phone number is already associated with another account',
              );
            }
          }

          if (phone && existingUserRow?.phone) {
            if (
              normalizePhone(existingUserRow.phone) !== normalizePhone(phone)
            ) {
              fail(
                409,
                'PHONE_CONFLICT',
                'Account already has a different phone number associated',
              );
            }
          }

          if (email) {
            await db.query(
              `UPDATE public.users SET email = NULL WHERE LOWER(email) = $1 AND verified_contact = false AND id <> $2`,
              [email.trim().toLowerCase(), user.id],
            );
            await db.query(
              `DELETE FROM public.user_auth_providers WHERE (LOWER(contact_value) = $1 OR LOWER(provider_subject) = $1) AND verified_at IS NULL AND user_id <> $2`,
              [email.trim().toLowerCase(), user.id],
            );
          }
          if (incomingDigits) {
            await db.query(
              `UPDATE public.users SET phone = NULL WHERE (phone = $1 OR phone = $2) AND verified_contact = false AND id <> $3`,
              [`+${incomingDigits}`, incomingDigits, user.id],
            );
            await db.query(
              `DELETE FROM public.user_auth_providers WHERE (contact_value IN ($1, $2) OR provider_subject IN ($1, $2)) AND verified_at IS NULL AND user_id <> $3`,
              [`+${incomingDigits}`, incomingDigits, user.id],
            );
          }

          await db.query(
            `INSERT INTO public.users(id,email,phone,verified_contact,last_active_at,last_login_at) VALUES($1,$2,$3,$4,clock_timestamp(),clock_timestamp())
        ON CONFLICT(id) DO UPDATE SET
          email=CASE
            WHEN public.users.verified_contact AND public.users.email IS NOT NULL THEN public.users.email
            ELSE COALESCE(EXCLUDED.email, public.users.email)
          END,
          phone=CASE
            WHEN public.users.verified_contact AND public.users.phone IS NOT NULL THEN public.users.phone
            ELSE COALESCE(EXCLUDED.phone, public.users.phone)
          END,
          verified_contact=public.users.verified_contact OR EXCLUDED.verified_contact`,
            [user.id, email, phone, !!(email || phone)],
          );

          for (const i of identities) {
            if (clearedPendingPreHijackEmail && i.provider === 'email') {
              continue;
            }
            const isPhone = i.provider === 'phone';
            const isEmail = i.provider === 'email';
            const contactVal = isPhone ? phone : email;
            const verifiedAt =
              (isPhone ? user.phone_confirmed_at : user.email_confirmed_at) ||
              null;
            const subject = (i.identity_data?.sub || i.id || '').trim();

            const [existingMapping] = await db.query(
              `SELECT contact_value, provider_subject, verified_at FROM public.user_auth_providers WHERE user_id = $1 AND provider = $2`,
              [user.id, i.provider],
            );

            if (existingMapping && existingMapping.verified_at) {
              if (isPhone && existingMapping.contact_value && phone) {
                if (
                  normalizePhone(existingMapping.contact_value) !==
                  normalizePhone(phone)
                ) {
                  fail(
                    409,
                    'PHONE_CONFLICT',
                    'Account already has a different phone number mapped',
                  );
                }
              }
              if (isEmail && existingMapping.contact_value && email) {
                if (
                  existingMapping.contact_value.toLowerCase() !==
                  email.toLowerCase()
                ) {
                  fail(
                    409,
                    'IDENTITY_LINK_CONFLICT',
                    'Account already has a different email mapped',
                  );
                }
              }
              const phoneContactMatched =
                isPhone &&
                Boolean(
                  (existingMapping.contact_value &&
                    phone &&
                    normalizePhone(existingMapping.contact_value) ===
                      normalizePhone(phone)) ||
                  existingMapping.provider_subject === user.id ||
                  subject === user.id ||
                  (existingMapping.contact_value &&
                    subject &&
                    normalizePhone(existingMapping.contact_value) ===
                      normalizePhone(subject)) ||
                  (phone &&
                    existingMapping.provider_subject &&
                    normalizePhone(phone) ===
                      normalizePhone(existingMapping.provider_subject)),
                );

              const emailContactMatched =
                isEmail &&
                Boolean(
                  (existingMapping.contact_value &&
                    email &&
                    existingMapping.contact_value.toLowerCase() ===
                      email.toLowerCase()) ||
                  (existingMapping.contact_value &&
                    subject &&
                    existingMapping.contact_value.toLowerCase() ===
                      subject.toLowerCase()) ||
                  (email &&
                    existingMapping.provider_subject &&
                    email.toLowerCase() ===
                      existingMapping.provider_subject.toLowerCase()) ||
                  (existingMapping.provider_subject === user.id &&
                    (!existingMapping.contact_value ||
                      !email ||
                      existingMapping.contact_value.toLowerCase() ===
                        email.toLowerCase())) ||
                  (subject === user.id &&
                    (!existingMapping.contact_value ||
                      !email ||
                      existingMapping.contact_value.toLowerCase() ===
                        email.toLowerCase())),
                );

              const firstPartyMatched = isEmail
                ? emailContactMatched
                : isPhone
                  ? phoneContactMatched
                  : false;

              if (
                !firstPartyMatched &&
                existingMapping.provider_subject &&
                subject &&
                existingMapping.provider_subject !== subject
              ) {
                fail(
                  409,
                  'IDENTITY_LINK_CONFLICT',
                  'Account already has a different identity mapped for this provider',
                );
              }
            }

            await db.query(
              `INSERT INTO public.user_auth_providers(user_id,provider,provider_subject,contact_value,verified_at,is_primary)
          VALUES($1,$2,$3,$4,$5,NOT EXISTS(SELECT 1 FROM public.user_auth_providers WHERE user_id=$1))
          ON CONFLICT(user_id,provider) DO UPDATE SET
            provider_subject=EXCLUDED.provider_subject,
            contact_value=CASE
              WHEN public.user_auth_providers.verified_at IS NOT NULL
               AND public.user_auth_providers.contact_value IS NOT NULL
              THEN public.user_auth_providers.contact_value
              ELSE COALESCE(EXCLUDED.contact_value, public.user_auth_providers.contact_value)
            END,
            verified_at=COALESCE(public.user_auth_providers.verified_at, EXCLUDED.verified_at),
            updated_at=clock_timestamp()`,
              [user.id, i.provider, subject, contactVal, verifiedAt],
            );
          }
          const normalizedRevocationToken = providerRevocationToken?.trim();
          if (
            normalizedRevocationToken &&
            activeProvider &&
            ['google', 'facebook'].includes(activeProvider)
          ) {
            const tokenCiphertext = encryptProviderPayload(
              `${user.id}:oauth:${activeProvider}`,
              normalizedRevocationToken,
              this.config,
            );
            await db.query(
              `INSERT INTO private.oauth_revocation_tokens
                 (user_id, provider, token_ciphertext, updated_at)
               VALUES ($1::uuid, $2::public.auth_provider, $3, clock_timestamp())
               ON CONFLICT (user_id, provider) DO UPDATE SET
                 token_ciphertext = EXCLUDED.token_ciphertext,
                 updated_at = EXCLUDED.updated_at`,
              [user.id, activeProvider, tokenCiphertext],
            );
          }
          await db.query(
            'INSERT INTO public.user_profiles(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',
            [user.id],
          );
          await db.query(
            'INSERT INTO public.user_preferences(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',
            [user.id],
          );
          const result = await this.meInTransaction(db, user.id);
          if (result.user.verified_contact && identity.sessionId && provider) {
            await this.approvals.approve(
              db,
              user.id,
              identity.sessionId,
              'oauth',
            );
            await db.query(
              'UPDATE public.users SET last_login_at=clock_timestamp() WHERE id=$1',
              [user.id],
            );
          }
          return result;
        },
        false,
        false,
        false,
      )
      .catch((error: unknown) => {
        if (isPgUniqueViolation(error)) {
          fail(
            409,
            'IDENTITY_LINK_CONFLICT',
            'Identity belongs to another application account',
          );
        }
        throw error;
      });
    if (
      txResult &&
      typeof txResult === 'object' &&
      '__emailCollision' in txResult
    ) {
      const collision = txResult as {
        __emailCollision: true;
        shouldCleanup: boolean;
        activeProvider: string;
      };
      if (collision.shouldCleanup) {
        await this.database
          .transaction(
            null,
            async (privDb) => {
              await privDb.query(
                'SELECT pg_advisory_xact_lock(hashtext($1::text))',
                [user.id],
              );
              await privDb.query(
                'SELECT id FROM auth.users WHERE id = $1 FOR UPDATE',
                [user.id],
              );
              const appCheck = await privDb.query(
                'SELECT 1 FROM public.users WHERE id = $1 LIMIT 1',
                [user.id],
              );
              if (Array.isArray(appCheck) && appCheck.length > 0) return;
              await privDb.query(
                `DELETE FROM auth.identities
                  WHERE user_id = $1::uuid
                    AND provider = $2
                    AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = $1::uuid)`,
                [user.id, collision.activeProvider],
              );
              await privDb.query(
                `DELETE FROM auth.sessions
                  WHERE user_id = $1::uuid
                    AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = $1::uuid)`,
                [user.id],
              );
              await privDb.query(
                `DELETE FROM auth.users
                WHERE id = $1::uuid
                  AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = $1::uuid)
                  AND NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = $1::uuid)
                RETURNING id`,
                [user.id],
              );
            },
            false,
            false,
            false,
          )
          .catch((cleanupErr: unknown) => {
            this.logger.error(
              `Failed to clean up colliding OAuth Auth user ${user.id}`,
              formatSanitizedErrorForLog(cleanupErr),
            );
          });
      }
      fail(
        409,
        'ACCOUNT_EXISTS',
        'An account with this email already exists. Please sign in with your original account to link this provider.',
      );
    }
    if (identity.sessionId && ['google', 'facebook'].includes(activeProvider)) {
      this.setOAuthSessionProvider(identity.sessionId, activeProvider);
    }
    if ('user' in txResult && txResult.user?.verified_contact) {
      if (incomingEmail) {
        await this.abuse?.clearSendCooldown?.({
          channel: 'email',
          identifier: incomingEmail,
        });
      }
      if (phone) {
        await this.abuse?.clearSendCooldown?.({
          channel: 'phone',
          identifier: phone,
        });
      }
    }
    return txResult;
  }
  async me(id: string) {
    return this.database
      .transaction(id, (db) => this.meInTransaction(db, id), false)
      .catch((error: unknown) => {
        if (isPgUniqueViolation(error)) {
          fail(
            409,
            'IDENTITY_LINK_CONFLICT',
            'Identity belongs to another application account',
          );
        }
        throw error;
      });
  }
  async meInTransaction(db: EntityManager, id: string) {
    const [user] = await db.query(
      `SELECT u.id,u.email,u.phone,u.status,u.verified_contact,
      CASE WHEN EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=u.id AND a.role='platform_admin') THEN 'ADMIN' ELSE 'USER' END AS role,
      ARRAY(SELECT provider::text FROM public.user_auth_providers WHERE user_id=u.id ORDER BY provider) AS linked_providers FROM public.users u WHERE u.id=$1`,
      [id],
    );
    if (!user)
      fail(
        401,
        'AUTH_REQUIRED',
        'Application account not found; bootstrap a verified Auth session first',
      );
    const [p] = await db.query(
      `SELECT p.*,pr.learning_preference,EXISTS(SELECT 1 FROM public.career_goals g WHERE g.user_id=p.user_id AND g.status='confirmed') AS has_confirmed_goal FROM public.user_profiles p LEFT JOIN public.user_preferences pr USING(user_id) WHERE p.user_id=$1`,
      [id],
    );
    const accessRows = await db.query(
      `SELECT f::text AS feature_key,
              private.effective_feature_access($1, f) AS enabled
         FROM unnest($2::public.feature_key[]) AS f`,
      [id, features],
    );
    const effective_access: Record<string, boolean> = {};
    if (
      Array.isArray(accessRows) &&
      accessRows.length === 1 &&
      accessRows[0]?.feature_key === undefined
    ) {
      const fallbackEnabled = !!accessRows[0]?.enabled;
      for (const f of features) {
        effective_access[f] = fallbackEnabled;
      }
    } else {
      const byFeature = new Map<string, boolean>();
      for (const row of Array.isArray(accessRows) ? accessRows : []) {
        if (typeof row?.feature_key === 'string') {
          byFeature.set(row.feature_key, !!row.enabled);
        }
      }
      for (const f of features) {
        effective_access[f] = byFeature.get(f) ?? false;
      }
    }
    const [focus] = await db.query(
      'SELECT id FROM public.roadmaps WHERE user_id=$1 AND is_focus=true LIMIT 1',
      [id],
    );
    return {
      user,
      profile_complete: !!p && profileComplete(p, !!p.has_confirmed_goal),
      focus_roadmap_id: focus?.id || null,
      effective_access,
      can_delete_account: true,
    };
  }

  /**
   * EP-A02: Unified verification endpoint for either email or phone OTP challenge.
   */
  async verifyOtp(body: unknown, request?: Request) {
    if (!body || typeof body !== 'object') {
      fail(422, 'VALIDATION_FAILED', 'Invalid request', [
        {
          field: 'body',
          code: 'VALIDATION_FAILED',
          message: 'Expected an object',
        },
      ]);
    }
    const b = body as Record<string, unknown>;
    const channel =
      b.channel === 'phone' || (typeof b.phone === 'string' && !b.email)
        ? 'phone'
        : 'email';
    if (channel === 'phone') {
      const phone = (b.phone || b.identifier) as string;
      return this.verifyPhone({ phone, code: b.code }, request);
    }
    const email = (b.email || b.identifier) as string;
    return this.verifyEmail({ email, code: b.code }, request);
  }

  /**
   * EP-A02: Verifies an email OTP challenge (registration or EP-A12 secondary contact), updates the application account, and mints an approved session.
   */
  async verifyEmail(body: unknown, request?: Request) {
    const input = normalizeVerifyEmailRequest(body);
    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('verify-email', ip);
    }
    const email = input.email;
    const code = input.code;

    const [user] = await this.database.query(
      `SELECT u.id, u.email, u.verified_contact, p.provider_subject, p.verified_at
         FROM public.users u
         JOIN public.user_auth_providers p
           ON p.user_id = u.id AND p.provider = 'email'
        WHERE lower(p.contact_value) = $1 OR lower(COALESCE(u.email, '')) = $1
        LIMIT 1`,
      [email],
    );

    if (!user) {
      fail(410, 'VERIFICATION_CODE_EXPIRED', 'Verification challenge expired');
    }

    if (user.verified_contact === true || user.verified_at !== null) {
      fail(409, 'ALREADY_VERIFIED', 'Contact already verified');
    }

    const userId = user.id;

    if (!this.otpStore) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'OTP secret store is unavailable',
        [],
        true,
        5,
      );
    }

    let committed = false;
    let goTrueConfirmed = false;
    try {
      await this.otpStore.verifyAndConsumeOtp(userId, email, code, async () => {
        try {
          await this.database.transaction(
            userId,
            async (db) => {
              await db.query(
                'SELECT pg_advisory_xact_lock(hashtext($1::text))',
                [userId],
              );
              const [userRow] = await db.query(
                'SELECT id, status, email, verified_contact FROM public.users WHERE id = $1 FOR UPDATE',
                [userId],
              );
              if (!userRow || userRow.status !== 'active') {
                fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
              }
              if (userRow.verified_contact) {
                fail(409, 'ALREADY_VERIFIED', 'Contact already verified');
              }

              const [providerRow] = await db.query(
                `SELECT id, contact_value, provider_subject, verified_at
                   FROM public.user_auth_providers
                  WHERE user_id = $1
                    AND provider = 'email'
                    AND (lower(contact_value) = $2 OR lower(provider_subject) = $2)
                  FOR UPDATE`,
                [userId, email],
              );
              if (!providerRow || providerRow.verified_at !== null) {
                fail(409, 'ALREADY_VERIFIED', 'Contact already verified');
              }

              const usersRes = await db.query(
                `UPDATE public.users
                    SET email = $1, verified_contact = true, last_login_at = now(), last_active_at = now(), updated_at = now()
                  WHERE id = $2 AND verified_contact = false`,
                [email, userId],
              );
              const usersAffected =
                Array.isArray(usersRes) && typeof usersRes[1] === 'number'
                  ? usersRes[1]
                  : (usersRes?.rowCount ?? 0);

              const providersRes = await db.query(
                `UPDATE public.user_auth_providers
                    SET verified_at = now(), updated_at = now()
                  WHERE user_id = $1 AND provider = 'email' AND (lower(contact_value) = $2 OR lower(provider_subject) = $2) AND verified_at IS NULL`,
                [userId, email],
              );
              const providersAffected =
                Array.isArray(providersRes) &&
                typeof providersRes[1] === 'number'
                  ? providersRes[1]
                  : (providersRes?.rowCount ?? 0);

              if (usersAffected !== 1 || providersAffected !== 1) {
                fail(409, 'ALREADY_VERIFIED', 'Account is already verified');
              }

              await db.query(
                'INSERT INTO public.user_profiles(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
                [userId],
              );
              await db.query(
                'INSERT INTO public.user_preferences(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
                [userId],
              );

              await this.confirmGoTrueUser(userId, email);
              goTrueConfirmed = true;
            },
            true,
          );
        } catch (error) {
          if (isPgUniqueViolation(error)) {
            fail(
              409,
              'CONTACT_ALREADY_REGISTERED',
              'Contact already registered',
            );
          }
          throw error;
        }
        committed = true;
      });
    } catch (error) {
      if (!committed && goTrueConfirmed) {
        this.logger.error(
          `Post-confirmation DB commit failed for user ${userId}`,
          formatSanitizedErrorForLog(error),
        );
      }
      if (isPgUniqueViolation(error)) {
        fail(409, 'CONTACT_ALREADY_REGISTERED', 'Contact already registered');
      }
      if (!committed) {
        throw error;
      }
      this.logger.error(
        `OTP consumption failed after email verification commit for user ${userId}`,
        formatSanitizedErrorForLog(error),
      );
    }

    await this.abuse?.clearSendCooldown?.({
      channel: 'email',
      identifier: email,
    });

    try {
      return await this.mintAndApproveSession(userId, email);
    } catch (error) {
      if (error instanceof HttpException) {
        const resp = error.getResponse();
        const respObj =
          typeof resp === 'object' && resp !== null
            ? (resp as Record<string, unknown>)
            : null;
        const status = error.getStatus();
        const code =
          (typeof respObj?.code === 'string' ? respObj.code : undefined) ||
          'SESSION_MINT_FAILED';
        fail(
          status,
          code,
          'Account is verified; sign in with your email and password to start your session',
          Array.isArray(respObj?.details) ? respObj.details : [],
          false,
        );
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Account is verified; sign in with your email and password to start your session',
        [],
        false,
      );
    }
  }

  /**
   * Masks email address for C05 RegistrationPendingDTO display.
   */
  private maskEmailContact(email: string): string {
    const at = email.lastIndexOf('@');
    return `${email[0]}****${email.slice(at)}`;
  }

  /**
   * EP-A11: Links an authenticated Google or Facebook OAuth identity to an existing verified account.
   */
  async linkIdentity(
    identity: JwtIdentity,
    authorization: string | undefined,
    body: unknown,
  ) {
    if (!identity?.sub || !identity?.sessionId || !authorization) {
      fail(401, 'AUTH_REQUIRED', 'A valid Auth session is required');
    }
    const input = normalizeLinkIdentityRequest(body);
    const provider = input.provider;

    const user = await this.authUser(authorization);
    if (user.id !== identity.sub) {
      fail(401, 'INVALID_TOKEN', 'Identity mismatch');
    }

    const matchedIdentity = (user.identities || []).find(
      (i) => i.provider === provider,
    );
    if (!matchedIdentity) {
      fail(
        422,
        'PROVIDER_MISMATCH',
        'Provider is not linked to this Auth identity',
      );
    }

    const providerSubject = (
      matchedIdentity.identity_data?.sub ||
      matchedIdentity.id ||
      ''
    ).trim();
    if (!providerSubject) {
      fail(
        422,
        'PROVIDER_MISMATCH',
        'Provider identity subject is missing or invalid',
      );
    }

    const confirmedEmail = user.email_confirmed_at
      ? nonSyntheticEmail(user.email)?.trim().toLowerCase() || null
      : null;

    const fenceToken =
      (await this.abuse?.acquireUserMutationFence?.(identity.sub, 15_000)) ??
      null;
    try {
      return await this.database
        .transaction(
          identity.sub,
          async (db) => {
            const [account] = await db.query(
              'SELECT verified_contact FROM public.users WHERE id = $1 FOR UPDATE',
              [identity.sub],
            );
            if (!account) {
              fail(401, 'AUTH_REQUIRED', 'Application account not found');
            }
            if (!account.verified_contact) {
              fail(
                403,
                'VERIFIED_CONTACT_REQUIRED',
                'A verified contact is required before linking a social identity',
              );
            }

            const [conflict] = await db.query(
              `SELECT user_id
                 FROM public.user_auth_providers
                WHERE provider = $1::public.auth_provider
                  AND provider_subject = $2
                  AND user_id <> $3
                LIMIT 1`,
              [provider, providerSubject, identity.sub],
            );
            if (conflict) {
              fail(
                409,
                'IDENTITY_LINK_CONFLICT',
                'Identity belongs to another application account',
              );
            }

            await db.query(
              `INSERT INTO public.user_auth_providers
                 (user_id, provider, provider_subject, contact_value, verified_at, is_primary)
               VALUES ($1, $2::public.auth_provider, $3, $4, $5, false)
               ON CONFLICT (user_id, provider) DO UPDATE
                 SET provider_subject = EXCLUDED.provider_subject,
                     contact_value = COALESCE(EXCLUDED.contact_value, public.user_auth_providers.contact_value),
                     verified_at = COALESCE(EXCLUDED.verified_at, public.user_auth_providers.verified_at),
                     updated_at = now()`,
              [
                identity.sub,
                provider,
                providerSubject,
                confirmedEmail,
                user.email_confirmed_at || null,
              ],
            );

            if (input.provider_revocation_token) {
              const tokenCiphertext = encryptProviderPayload(
                `${identity.sub}:oauth:${provider}`,
                input.provider_revocation_token,
                this.config,
              );
              await db.query(
                `INSERT INTO private.oauth_revocation_tokens
                   (user_id, provider, token_ciphertext, updated_at)
                 VALUES ($1::uuid, $2::public.auth_provider, $3, now())
                 ON CONFLICT (user_id, provider) DO UPDATE SET
                   token_ciphertext = EXCLUDED.token_ciphertext,
                   updated_at = EXCLUDED.updated_at`,
                [identity.sub, provider, tokenCiphertext],
              );
            }

            const [row] = await db.query(
              `SELECT ARRAY(
                 SELECT provider::text
                   FROM public.user_auth_providers
                  WHERE user_id = $1
                  ORDER BY provider
               ) AS linked_providers`,
              [identity.sub],
            );
            return {
              linked_providers: (row?.linked_providers ?? [
                provider,
              ]) as string[],
            };
          },
          true,
          true,
        )
        .catch((error: unknown) => {
          if (isPgUniqueViolation(error)) {
            fail(
              409,
              'IDENTITY_LINK_CONFLICT',
              'Identity belongs to another application account',
            );
          }
          throw error;
        });
    } finally {
      await this.abuse?.releaseUserMutationFence?.(identity.sub, fenceToken);
    }
  }

  /**
   * EP-A12: Adds and initiates verification for a supported contact on an authenticated account.
   */
  async addContact(
    identity: JwtIdentity,
    authorization: string | undefined,
    body: unknown,
    request?: Request,
  ) {
    if (!identity?.sub || !identity?.sessionId || !authorization) {
      fail(401, 'AUTH_REQUIRED', 'A valid Auth session is required');
    }
    const input = normalizeAddContactRequest(body);
    const channel = input.channel;
    const identifier = input.identifier;

    if (channel === 'phone') {
      if (!this.smsProvider) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Phone contact verification is temporarily unavailable',
          [],
          true,
          5,
        );
      }
      this.smsProvider.ready();
    } else {
      if (!this.emailProvider) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Email verification is temporarily unavailable',
          [],
          true,
          5,
        );
      }
      this.emailProvider.ready();
    }

    const user = await this.authUser(authorization);
    if (user.id !== identity.sub) {
      fail(401, 'INVALID_TOKEN', 'Identity mismatch');
    }

    if (!this.abuse.isReady() || !this.otpStore) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Verification is temporarily unavailable',
        [],
        true,
        5,
      );
    }

    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    const { retryAfterSeconds } = await this.abuse.reserveSend(
      { channel, identifier },
      ip,
    );

    try {
      await this.database.transaction(
        identity.sub,
        async (db) => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
            identity.sub,
          ]);
          await db.query(
            'SELECT pg_advisory_xact_lock(hashtextextended($1, 1))',
            [`auth:pending-${channel}:${identifier}`],
          );

          const [self] = await db.query(
            'SELECT verified_contact FROM public.users WHERE id = $1 FOR UPDATE',
            [identity.sub],
          );
          if (self?.verified_contact) {
            fail(
              409,
              'ALREADY_VERIFIED',
              'Account already has a verified contact',
            );
          }

          const [otherUser] = await db.query(
            channel === 'phone'
              ? "SELECT id FROM public.users WHERE (phone = $1 OR phone = ltrim($1, '+')) AND id <> $2 LIMIT 1 FOR UPDATE"
              : 'SELECT id FROM public.users WHERE lower(email::text) = $1 AND id <> $2 LIMIT 1 FOR UPDATE',
            [identifier, identity.sub],
          );
          const [otherProvider] = await db.query(
            channel === 'phone'
              ? `SELECT user_id
                   FROM public.user_auth_providers
                  WHERE provider = 'phone'
                    AND (contact_value = $1 OR contact_value = ltrim($1, '+'))
                    AND user_id <> $2
                  LIMIT 1
                  FOR UPDATE`
              : `SELECT user_id
                   FROM public.user_auth_providers
                  WHERE provider = 'email'
                    AND lower(contact_value) = $1
                    AND user_id <> $2
                  LIMIT 1
                  FOR UPDATE`,
            [identifier, identity.sub],
          );
          if (otherUser || otherProvider) {
            fail(
              409,
              'CONTACT_ALREADY_REGISTERED',
              'Contact already registered',
            );
          }

          const [selfProvider] = await db.query(
            `SELECT contact_value, verified_at
               FROM public.user_auth_providers
              WHERE user_id = $1 AND provider = $2::public.auth_provider
              FOR UPDATE`,
            [identity.sub, channel],
          );
          if (selfProvider?.verified_at) {
            fail(
              409,
              'CONTACT_ALREADY_REGISTERED',
              'Contact already registered',
            );
          }

          await db.query(
            channel === 'phone'
              ? `INSERT INTO public.user_auth_providers
                   (user_id, provider, provider_subject, contact_value, verified_at, is_primary)
                 VALUES (
                   $1,
                   'phone',
                   $2,
                   $3,
                   NULL,
                   NOT EXISTS (SELECT 1 FROM public.user_auth_providers WHERE user_id = $1 AND is_primary = true)
                 )
                 ON CONFLICT (user_id, provider) DO UPDATE
                   SET provider_subject = EXCLUDED.provider_subject,
                       contact_value = EXCLUDED.contact_value,
                       verified_at = NULL,
                       updated_at = now()`
              : `INSERT INTO public.user_auth_providers
                   (user_id, provider, provider_subject, contact_value, verified_at, is_primary)
                 VALUES (
                   $1,
                   'email',
                   $2,
                   $3,
                   NULL,
                   NOT EXISTS (SELECT 1 FROM public.user_auth_providers WHERE user_id = $1 AND is_primary = true)
                 )
                 ON CONFLICT (user_id, provider) DO UPDATE
                   SET provider_subject = EXCLUDED.provider_subject,
                       contact_value = EXCLUDED.contact_value,
                       verified_at = NULL,
                       updated_at = now()`,
            [identity.sub, identity.sub, identifier],
          );
        },
        true,
        true,
      );
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        fail(409, 'CONTACT_ALREADY_REGISTERED', 'Contact already registered');
      }
      throw error;
    }

    let expiresInSeconds = 600;
    try {
      const delivery =
        channel === 'phone'
          ? await this.smsProvider!.sendChallenge({
              id: identity.sub,
              phone: identifier,
            })
          : await this.emailProvider!.sendChallenge({
              id: identity.sub,
              subject: identity.sub,
              email: identifier,
              verified: false,
            });
      if (
        typeof delivery?.expiresInSeconds !== 'number' ||
        delivery.expiresInSeconds <= 0
      ) {
        fail(
          502,
          channel === 'phone' ? 'SMS_PROVIDER_ERROR' : 'EMAIL_PROVIDER_ERROR',
          `${channel === 'phone' ? 'SMS' : 'Email'} delivery could not be confirmed`,
          [],
          true,
        );
      }

      const expiresAt =
        delivery.expiresAt instanceof Date
          ? delivery.expiresAt
          : typeof delivery.expiresAt === 'string'
            ? new Date(delivery.expiresAt)
            : undefined;

      const remainingSeconds =
        expiresAt && !isNaN(expiresAt.getTime())
          ? Math.ceil((expiresAt.getTime() - Date.now()) / 1000)
          : delivery.expiresInSeconds;

      if (remainingSeconds <= 0) {
        fail(400, 'CHALLENGE_EXPIRED', 'Verification challenge expired');
      }

      expiresInSeconds = remainingSeconds;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(
          504,
          'PROVIDER_TIMEOUT',
          `${channel === 'phone' ? 'SMS' : 'Email'} provider timed out`,
          [],
          true,
        );
      }
      fail(
        502,
        channel === 'phone' ? 'SMS_PROVIDER_ERROR' : 'EMAIL_PROVIDER_ERROR',
        `${channel === 'phone' ? 'SMS' : 'Email'} delivery could not be confirmed`,
        [],
        true,
      );
    }

    return {
      verification_channel: channel,
      contact_masked:
        channel === 'phone'
          ? maskPhone(identifier)
          : this.maskEmailContact(identifier),
      expires_in_seconds: expiresInSeconds,
      resend_available_at: new Date(
        Date.now() + retryAfterSeconds * 1000,
      ).toISOString(),
    };
  }

  /**
   * EP-A03: Verifies Bangladesh mobile OTP challenge, updates application account, and mints approved session.
   */
  async verifyPhone(
    body: unknown,
    request?: Request,
  ): Promise<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: 'Bearer';
    user?: any;
    profile_complete?: boolean;
    next_step?: 'app_home' | 'profile_setup';
    verified?: boolean;
  }> {
    const input = normalizeVerifyPhoneRequest(body);
    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('verify-phone', ip);
    }
    const phone = input.phone;
    const code = input.code;

    const [user] = await this.database.query(
      `SELECT u.id, u.phone, u.verified_contact, p.provider_subject, p.verified_at, p.is_primary
         FROM public.users u
         JOIN public.user_auth_providers p
           ON p.user_id = u.id AND p.provider = 'phone'
        WHERE (p.contact_value IN ($1, ltrim($1, '+')) OR COALESCE(u.phone, '') IN ($1, ltrim($1, '+')))
        LIMIT 1`,
      [phone],
    );

    if (!user) {
      fail(410, 'VERIFICATION_CODE_EXPIRED', 'Verification challenge expired');
    }

    if (user.verified_contact === true || user.verified_at !== null) {
      fail(409, 'ALREADY_VERIFIED', 'Contact already verified');
    }

    const userId = user.id;

    if (!this.otpStore) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'OTP secret store is unavailable',
        [],
        true,
        5,
      );
    }

    let committed = false;
    let providerConfirmAttempted = false;
    try {
      await this.otpStore.verifyAndConsumeOtp(
        userId,
        phone,
        code,
        async () => {
          // Recheck and lock the pending provider mapping before calling GoTrue,
          // keeping the recheck, GoTrue confirmation, and application updates under one serialization boundary.
          try {
            await this.database.transaction(
              userId,
              async (db) => {
                await db.query(
                  'SELECT pg_advisory_xact_lock(hashtext($1::text))',
                  [userId],
                );
                const [pendingRow] = await db.query(
                  `SELECT u.id, p.contact_value, p.provider_subject, p.verified_at
                     FROM public.users u
                     JOIN public.user_auth_providers p
                       ON p.user_id = u.id AND p.provider = 'phone'
                    WHERE u.id = $1
                      AND (p.contact_value IN ($2, ltrim($2, '+')) OR p.provider_subject IN ($2, ltrim($2, '+')))
                      AND p.verified_at IS NULL
                    LIMIT 1
                    FOR UPDATE`,
                  [userId, phone],
                );
                if (!pendingRow) {
                  fail(
                    409,
                    'ALREADY_VERIFIED',
                    'Contact already verified or replaced',
                  );
                }

                providerConfirmAttempted = true;
                const isSecondary = user.is_primary === false;
                await this.confirmGoTruePhoneUser(
                  userId,
                  isSecondary ? phone : undefined,
                );

                const usersRes = await db.query(
                  `UPDATE public.users
                      SET phone = $1, verified_contact = true, last_login_at = now(), last_active_at = now(), updated_at = now()
                    WHERE id = $2 AND verified_contact = false`,
                  [phone, userId],
                );
                const usersAffected =
                  Array.isArray(usersRes) && typeof usersRes[1] === 'number'
                    ? usersRes[1]
                    : (usersRes?.rowCount ?? 0);

                const providersRes = await db.query(
                  `UPDATE public.user_auth_providers
                      SET verified_at = clock_timestamp(), updated_at = now()
                    WHERE user_id = $1
                      AND provider = 'phone'
                      AND (contact_value IN ($2, ltrim($2, '+')) OR provider_subject IN ($2, ltrim($2, '+')))
                      AND verified_at IS NULL`,
                  [userId, phone],
                );
                const providersAffected =
                  Array.isArray(providersRes) &&
                  typeof providersRes[1] === 'number'
                    ? providersRes[1]
                    : (providersRes?.rowCount ?? 0);

                if (usersAffected !== 1 || providersAffected !== 1) {
                  fail(409, 'ALREADY_VERIFIED', 'Account is already verified');
                }

                await db.query(
                  'INSERT INTO public.user_profiles(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
                  [userId],
                );
                await db.query(
                  'INSERT INTO public.user_preferences(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
                  [userId],
                );
              },
              false,
            );
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              fail(
                409,
                'CONTACT_ALREADY_REGISTERED',
                'Contact already registered',
              );
            }
            throw error;
          }
          committed = true;
        },
        'verify_phone',
      );
    } catch (error) {
      if (!committed) {
        if (providerConfirmAttempted && user.is_primary !== false) {
          const synthEmail = `phone-${userId}@synthetic.mentor`;
          try {
            await this.cleanupSyntheticPhoneEmail(userId, synthEmail);
          } catch (cleanupErr) {
            this.logger.error(
              `Failed to clean up synthetic phone email for user ${userId}`,
              formatSanitizedErrorForLog(cleanupErr),
            );
          }
        }
        if (isPgUniqueViolation(error)) {
          fail(409, 'CONTACT_ALREADY_REGISTERED', 'Contact already registered');
        }
        throw error;
      }
      this.logger.error(
        `OTP consumption failed after phone verification commit for user ${userId}`,
        formatSanitizedErrorForLog(error),
      );
    }

    await this.abuse?.clearSendCooldown?.({
      channel: 'phone',
      identifier: phone,
    });

    // EP-A12 secondary phone verification confirms contact without minting new session
    if (user.is_primary === false) {
      return { verified: true };
    }

    try {
      return await this.mintAndApproveSession(userId, phone, 'phone');
    } catch (error) {
      if (error instanceof HttpException) {
        const resp = error.getResponse();
        const respObj =
          typeof resp === 'object' && resp !== null
            ? (resp as Record<string, unknown>)
            : null;
        const status = error.getStatus();
        const code =
          (typeof respObj?.code === 'string' ? respObj.code : undefined) ||
          'SESSION_MINT_FAILED';
        fail(
          status,
          code,
          'Account is verified; sign in with your phone and password to start your session',
          Array.isArray(respObj?.details) ? respObj.details : [],
          false,
        );
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Account is verified; sign in with your phone and password to start your session',
        [],
        false,
      );
    }
  }

  private async confirmGoTrueUser(
    userId: string,
    email?: string,
  ): Promise<void> {
    const supabaseUrl = this.config
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const serviceRoleKey =
      this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY') ||
      this.config.get<string>('SERVICE_ROLE_KEY');

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: {
          apikey: serviceRoleKey || '',
          Authorization: `Bearer ${serviceRoleKey || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          email ? { email, email_confirm: true } : { email_confirm: true },
        ),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(504, 'PROVIDER_TIMEOUT', 'Email provider timed out', [], true);
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Email delivery could not be confirmed',
        [],
        true,
      );
    }

    if (!response.ok) {
      const data: unknown = await response.json().catch(() => null);
      const dataObj =
        typeof data === 'object' && data !== null
          ? (data as Record<string, unknown>)
          : null;
      const msg = typeof dataObj?.msg === 'string' ? dataObj.msg : '';
      if (response.status === 422 && /already confirmed/i.test(msg)) {
        return;
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Email delivery could not be confirmed',
        [],
        true,
      );
    }
  }

  /**
   * Confirms phone number on GoTrue user record and assigns the verified phone number.
   */
  private async confirmGoTruePhoneUser(
    userId: string,
    phone?: string,
  ): Promise<void> {
    const supabaseUrl = this.config
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const serviceRoleKey =
      this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY') ||
      this.config.get<string>('SERVICE_ROLE_KEY');

    const synthEmail = `phone-${userId}@synthetic.mentor`;
    const payload = phone
      ? { phone, phone_confirm: true }
      : {
          phone_confirm: true,
          email: synthEmail,
          email_confirm: true,
        };

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: {
          apikey: serviceRoleKey || '',
          Authorization: `Bearer ${serviceRoleKey || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(504, 'PROVIDER_TIMEOUT', 'SMS provider timed out', [], true);
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Phone verification could not be confirmed',
        [],
        true,
      );
    }

    if (!response.ok) {
      const data: unknown = await response.json().catch(() => null);
      const dataObj =
        typeof data === 'object' && data !== null
          ? (data as Record<string, unknown>)
          : null;
      const msg = typeof dataObj?.msg === 'string' ? dataObj.msg : '';
      if (response.status === 422 && /already confirmed/i.test(msg)) {
        return;
      }
      fail(
        502,
        'PROVIDER_ERROR',
        'Phone verification could not be confirmed',
        [],
        true,
      );
    }
  }

  /**
   * Cleans up temporary synthetic email and email identity from GoTrue auth tables.
   */
  private async cleanupSyntheticPhoneEmail(
    userId: string,
    syntheticEmail: string,
    db?: EntityManager,
  ): Promise<void> {
    const executor = db ?? this.database;
    await executor.query(
      'UPDATE auth.users SET email = NULL, email_confirmed_at = NULL WHERE id = $1 AND email = $2',
      [userId, syntheticEmail],
    );
    await executor.query(
      "DELETE FROM auth.identities WHERE user_id = $1 AND provider = 'email' AND identity_data->>'email' = $2",
      [userId, syntheticEmail],
    );
  }

  /**
   * Authenticates a phone + password user under a transaction-scoped lock when GoTrue's
   * external phone grant is disabled and ensures an idempotent confirmed auth email for minting.
   */
  private async loginPhoneWhenProviderDisabled(
    phone: string,
    password: string,
  ): Promise<
    | {
        success: true;
        value: ProviderSession;
        verifiedPasswordHash: string;
      }
    | { success: true; value: { unverified: true } }
    | { success: false }
  > {
    const lookupRows = await this.database.query(
      `SELECT u.id
         FROM auth.users u
         JOIN public.users pu ON pu.id = u.id
        WHERE u.phone IN ($1, ltrim($1, '+'))
          AND u.deleted_at IS NULL
        ORDER BY (u.phone_confirmed_at IS NOT NULL) DESC, u.created_at DESC
        LIMIT 1`,
      [phone],
    );
    const lookup = Array.isArray(lookupRows) ? lookupRows[0] : undefined;
    if (!lookup?.id) {
      return { success: false as const };
    }

    const userId = String(lookup.id);
    const synthEmail = `phone-${userId}@synthetic.mentor`;

    const prep = await this.database.transaction<
      | { status: 'invalid' }
      | { status: 'unverified' }
      | {
          status: 'ready';
          targetEmail: string;
          verifiedPasswordHash: string;
        }
    >(
      userId,
      async (db) => {
        const rows = await db.query(
          `SELECT u.id,
                  u.phone_confirmed_at,
                  u.email,
                  u.email_confirmed_at,
                  u.encrypted_password,
                  CASE
                    WHEN u.encrypted_password IS NOT NULL
                     AND u.encrypted_password LIKE '$2%'
                    THEN (u.encrypted_password = extensions.crypt($2, u.encrypted_password))
                    ELSE false
                  END AS password_matches
             FROM auth.users u
             JOIN public.users pu ON pu.id = u.id
            WHERE u.id = $1
              AND u.deleted_at IS NULL
            FOR UPDATE OF u`,
          [userId, password],
        );
        const row = Array.isArray(rows) ? rows[0] : undefined;
        if (!row || row.password_matches !== true || !row.encrypted_password) {
          return { status: 'invalid' as const };
        }
        if (!row.phone_confirmed_at) {
          return { status: 'unverified' as const };
        }
        const verifiedPasswordHash = String(row.encrypted_password);

        const currentEmail =
          typeof row.email === 'string' ? row.email.trim() : '';
        const isSyntheticOrMissing =
          !currentEmail ||
          currentEmail.toLowerCase().endsWith('@synthetic.mentor');

        if (!isSyntheticOrMissing && row.email_confirmed_at) {
          return {
            status: 'ready' as const,
            targetEmail: String(row.email),
            verifiedPasswordHash,
          };
        }

        if (isSyntheticOrMissing) {
          const updateRes = await db.query(
            `UPDATE auth.users
                SET email = $2,
                    email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
                    updated_at = NOW()
              WHERE id = $1
                AND (
                  NULLIF(BTRIM(email), '') IS NULL
                  OR LOWER(BTRIM(email)) LIKE '%@synthetic.mentor'
                )
              RETURNING email`,
            [userId, synthEmail],
          );
          const updatedCount = Array.isArray(updateRes)
            ? typeof updateRes[1] === 'number'
              ? updateRes[1]
              : updateRes.length
            : ((updateRes as { rowCount?: number } | null)?.rowCount ?? 0);
          if (updatedCount !== 1) {
            fail(
              503,
              'SERVICE_UNAVAILABLE',
              'Authentication state changed unexpectedly; please retry',
              [],
              true,
            );
          }
          return {
            status: 'ready' as const,
            targetEmail: synthEmail,
            verifiedPasswordHash,
          };
        }

        // Preserve pending unconfirmed real email in email_change while using
        // the deterministic internal auth email for GoTrue session minting.
        const moveRes = await db.query(
          `UPDATE auth.users
              SET email_change = COALESCE(NULLIF(email_change, ''), email),
                  email = $2,
                  email_confirmed_at = NOW(),
                  updated_at = NOW()
            WHERE id = $1
              AND email IS NOT NULL
              AND email_confirmed_at IS NULL
            RETURNING email`,
          [userId, synthEmail],
        );
        const movedCount = Array.isArray(moveRes)
          ? typeof moveRes[1] === 'number'
            ? moveRes[1]
            : moveRes.length
          : ((moveRes as { rowCount?: number } | null)?.rowCount ?? 0);
        if (movedCount !== 1) {
          fail(
            503,
            'SERVICE_UNAVAILABLE',
            'Authentication state changed unexpectedly; please retry',
            [],
            true,
          );
        }
        return {
          status: 'ready' as const,
          targetEmail: synthEmail,
          verifiedPasswordHash,
        };
      },
      false,
      false,
      false,
    );

    if (prep.status === 'invalid') {
      return { success: false as const };
    }
    if (prep.status === 'unverified') {
      return { success: true as const, value: { unverified: true as const } };
    }

    const session = await this.mintGoTrueSessionForEmail(
      userId,
      prep.targetEmail,
    );
    return {
      success: true as const,
      value: session,
      verifiedPasswordHash: prep.verifiedPasswordHash,
    };
  }

  /**
   * Mints a GoTrue session for a confirmed auth email via admin magiclink + verify.
   */
  private async mintGoTrueSessionForEmail(
    userId: string,
    targetEmail: string,
  ): Promise<ProviderSession> {
    const supabaseUrl = this.config
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const serviceRoleKey =
      this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY') ||
      this.config.get<string>('SERVICE_ROLE_KEY');
    const anonKey = this.config.getOrThrow<string>('SUPABASE_ANON_KEY');

    let linkRes: Response;
    try {
      linkRes = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey || '',
          Authorization: `Bearer ${serviceRoleKey || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'magiclink',
          email: targetEmail,
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(504, 'PROVIDER_TIMEOUT', 'Auth provider timed out', [], true);
      }
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    if (!linkRes.ok) {
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    const linkData: unknown = await linkRes.json().catch(() => null);
    const linkObj =
      typeof linkData === 'object' && linkData !== null
        ? (linkData as Record<string, unknown>)
        : null;
    const linkUserObj =
      typeof linkObj?.user === 'object' && linkObj.user !== null
        ? (linkObj.user as Record<string, unknown>)
        : null;
    const linkUserId =
      (typeof linkObj?.id === 'string' ? linkObj.id : undefined) ||
      (typeof linkUserObj?.id === 'string' ? linkUserObj.id : undefined);
    if (linkUserId && linkUserId !== userId) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    }
    const propsObj =
      typeof linkObj?.properties === 'object' && linkObj.properties !== null
        ? (linkObj.properties as Record<string, unknown>)
        : null;
    const tokenHash =
      (typeof linkObj?.hashed_token === 'string'
        ? linkObj.hashed_token
        : undefined) ||
      (typeof propsObj?.hashed_token === 'string'
        ? propsObj.hashed_token
        : undefined);
    if (!tokenHash) {
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    const verificationType =
      (typeof linkObj?.verification_type === 'string'
        ? linkObj.verification_type
        : undefined) ||
      (typeof propsObj?.verification_type === 'string'
        ? propsObj.verification_type
        : undefined) ||
      'magiclink';

    let verifyRes: Response;
    try {
      verifyRes = await fetch(`${supabaseUrl}/auth/v1/verify`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          token_hash: tokenHash,
          type: verificationType,
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(504, 'PROVIDER_TIMEOUT', 'Auth provider timed out', [], true);
      }
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    if (!verifyRes.ok) {
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    const sessionData = (await verifyRes.json().catch(() => null)) as
      (ProviderSession & { user?: { id?: string } }) | null;

    if (!sessionData?.access_token) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    }

    const identity = this.sessionIdentity(sessionData.access_token);
    if (identity.sub !== userId) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    }

    return sessionData;
  }

  /**
   * Mints GoTrue session via magiclink flow and registers approved session in private store.
   */
  private async mintAndApproveSession(
    userId: string,
    contact: string,
    channel: 'email' | 'phone' = 'email',
  ) {
    const synthEmail = `phone-${userId}@synthetic.mentor`;
    let targetEmail = contact;

    if (channel === 'phone') {
      const [authUser] = await this.database.query(
        'SELECT email FROM auth.users WHERE id = $1 LIMIT 1',
        [userId],
      );
      if (authUser?.email && !isSyntheticPhoneEmail(authUser.email)) {
        targetEmail = authUser.email;
      } else {
        targetEmail = synthEmail;
      }
    }

    const sessionData = await this.mintGoTrueSessionForEmail(
      userId,
      targetEmail,
    );
    const identity = this.sessionIdentity(sessionData.access_token);

    const result = await this.database.transaction(
      userId,
      async (db) => {
        await this.approvals.approve(
          db,
          userId,
          identity.sessionId,
          'email_verification',
        );
        return this.meInTransaction(db, userId);
      },
      false,
      false,
    );

    return {
      access_token: sessionData.access_token,
      refresh_token: sessionData.refresh_token,
      expires_in: sessionData.expires_in,
      token_type: 'Bearer' as const,
      user: result.user,
      profile_complete: result.profile_complete,
      next_step: result.profile_complete
        ? ('app_home' as const)
        : ('profile_setup' as const),
    };
  }

  async logout(identity: JwtIdentity, authorization?: string) {
    this.deleteOAuthSessionProvider(identity.sessionId);
    await this.approvals.revokeSession(identity.sub, identity.sessionId);
    if (authorization) {
      try {
        const supabaseUrl = this.config
          .getOrThrow<string>('SUPABASE_URL')
          .replace(/\/$/, '');
        const anonKey = this.config.getOrThrow<string>('SUPABASE_ANON_KEY');
        await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: 'POST',
          headers: {
            Authorization: authorization,
            apikey: anonKey,
          },
          signal: AbortSignal.timeout(5000),
        }).catch(() => null);
      } catch {
        // Best-effort GoTrue session invalidation; do not fail logout if upstream token expired or network fails
      }
    }
    return { logged_out: true as const };
  }

  async refresh(body: unknown, request?: Request) {
    const input = normalizeRefreshTokenRequest(body);
    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('refresh', ip);
    }
    const supabaseUrl = this.config
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const anonKey = this.config.getOrThrow<string>('SUPABASE_ANON_KEY');

    let response: Response;
    try {
      response = await fetch(
        `${supabaseUrl}/auth/v1/token?grant_type=refresh_token`,
        {
          method: 'POST',
          headers: {
            apikey: anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: input.refresh_token }),
          signal: AbortSignal.timeout(10000),
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(504, 'PROVIDER_TIMEOUT', 'Auth provider timed out', [], true);
      }
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    if (
      response.status === 400 ||
      response.status === 401 ||
      response.status === 422
    ) {
      fail(401, 'REFRESH_TOKEN_INVALID', 'Refresh token is invalid or expired');
    }

    if (!response.ok) {
      fail(502, 'PROVIDER_ERROR', 'Auth provider error', [], true);
    }

    const providerSession = (await response
      .json()
      .catch(() => null)) as ProviderSession | null;

    if (!providerSession?.access_token || !providerSession?.refresh_token) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Auth service returned an invalid session',
      );
    }

    const identity = this.sessionIdentity(providerSession.access_token);

    const approved = await this.approvals.isSessionApproved(
      identity.sub,
      identity.sessionId,
    );
    if (!approved) {
      fail(
        401,
        'REFRESH_TOKEN_INVALID',
        'Session is not approved or has been revoked',
      );
    }

    const result = await this.database.transaction(
      identity.sub,
      async (db) => {
        return this.meInTransaction(db, identity.sub);
      },
      false,
      false,
    );

    return {
      access_token: providerSession.access_token,
      refresh_token: providerSession.refresh_token,
      expires_in: providerSession.expires_in,
      token_type: 'Bearer' as const,
      user: result.user,
      profile_complete: result.profile_complete,
      next_step: result.profile_complete
        ? ('app_home' as const)
        : ('profile_setup' as const),
    };
  }

  async forgotPassword(body: unknown, request?: Request) {
    const input = normalizeForgotPasswordRequest(body);
    const channel = input.channel;

    if (!this.abuse.isReady() || !this.otpStore) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Password recovery is temporarily unavailable',
        [],
        true,
        5,
      );
    }

    if (channel === 'phone') {
      if (!this.smsProvider) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Phone password recovery is temporarily unavailable',
          [],
          true,
          5,
        );
      }
      this.smsProvider.ready();
    } else {
      if (!this.emailProvider) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Password recovery is temporarily unavailable',
          [],
          true,
          5,
        );
      }
      this.emailProvider.ready();
    }

    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('forgot-password', ip);
    }

    const rows =
      typeof this.database?.query === 'function'
        ? await this.database.query(
            this.buildPrimaryRecoveryLookupSql(channel, false),
            [input.identifier],
          )
        : undefined;

    let user = rows?.[0];
    if (
      typeof this.database?.query === 'function' &&
      Array.isArray(rows) &&
      !user
    ) {
      const fallbackUser = await this.findFallbackRecoveryAccount(
        channel,
        input.identifier,
      );
      if (fallbackUser) {
        user = fallbackUser;
      }
    }

    const notFoundMessage =
      channel === 'phone'
        ? 'No account found with this phone number.'
        : 'No account found with this email address.';
    if (Array.isArray(rows) && (!user || user.status === 'deleted')) {
      await this.abuse.reserveSend(input, ip, {
        ipOnly: true,
        purpose: 'reset_password',
      });
      fail(404, 'AUTH_USER_NOT_FOUND', notFoundMessage);
    }

    await this.abuse.reserveSend(input, ip, { purpose: 'reset_password' });

    if (!user || user.status === 'deleted') {
      fail(404, 'AUTH_USER_NOT_FOUND', notFoundMessage);
    }
    if (user.status === 'active' && this.hasVerifiedRecoveryChannel(user)) {
      const challengePromise =
        channel === 'phone'
          ? this.smsProvider!.sendPasswordResetChallenge(
              input.identifier,
              user.id,
            )
          : this.emailProvider!.sendPasswordResetChallenge(
              input.identifier,
              user.id,
            );
      void challengePromise.catch((error: unknown) => {
        this.logger.error(
          `Failed to dispatch password reset challenge for user ${user.id}`,
          formatSanitizedErrorForLog(error),
        );
      });
    }

    return {
      message: 'If the account exists, a code was sent.',
    };
  }

  async resetPassword(body: unknown, request?: Request) {
    const configuredMinimum = Number(
      this.config.get<number>('AUTH_PASSWORD_MIN_LENGTH') ?? 8,
    );
    const input = normalizeResetPasswordRequest(body, configuredMinimum);
    const ip = request ? trustedClientIp(request) : '127.0.0.1';
    if (typeof this.abuse?.enforceIpQuota === 'function') {
      await this.abuse.enforceIpQuota('reset-password', ip);
    }
    const channel = input.channel;

    if (channel === 'phone') {
      if (!this.smsProvider) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Phone password recovery is temporarily unavailable',
          [],
          true,
          5,
        );
      }
      this.smsProvider.ready();
    }

    if (!this.otpStore) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'OTP secret store is unavailable',
        [],
        true,
        5,
      );
    }

    const rows = await this.database.query(
      this.buildPrimaryRecoveryLookupSql(channel, true),
      [input.identifier],
    );

    let user = rows?.[0];
    if (!user && Array.isArray(rows)) {
      const fallbackUser = await this.findFallbackRecoveryAccount(
        channel,
        input.identifier,
      );
      if (fallbackUser && fallbackUser.status !== 'deleted') {
        user = fallbackUser;
      }
    }
    if (!user || user.status === 'deleted') {
      fail(410, 'VERIFICATION_CODE_EXPIRED', 'Verification challenge expired');
    }

    const userId = user.id;

    let committed = false;
    let localSessionRevocationSucceeded = false;
    let accountSyncSucceeded = true;
    let postCommitNeedsChannelSync = false;
    let postCommitNeedsAuthConfirm = false;
    let postCommitNeedsAuthContactSync = false;
    let postCommitCurrentUser: typeof user | null = null;
    const operationId = randomUUID();
    const contactHash = this.computeRecoveryContactHash(
      userId,
      channel,
      input.identifier,
    );
    const fenceTtlMs = 15_000;
    const mutationFenceToken =
      (await this.abuse?.acquireUserMutationFence?.(userId, fenceTtlMs)) ??
      null;
    let fenceRenewalTimer: ReturnType<typeof setInterval> | undefined;
    if (mutationFenceToken && this.abuse?.renewUserMutationFence) {
      fenceRenewalTimer = setInterval(() => {
        void this.abuse
          ?.renewUserMutationFence?.(userId, mutationFenceToken, fenceTtlMs)
          .catch(() => undefined);
      }, 5_000);
      fenceRenewalTimer.unref?.();
    }
    try {
      try {
        await this.otpStore.verifyAndConsumeOtp(
          userId,
          input.identifier,
          input.code,
          async () => {
            // Step 1: Read-only preflight verification inside a short user-scoped DB transaction.
            // DatabaseService.transaction(userId, ...) acquires the per-user advisory lock BEFORE
            // locking public.users FOR UPDATE (matching OAuth bootstrap) and releases both on commit.
            const preflight = await this.database.transaction(
              userId,
              async (db) => {
                let currentUser: typeof user;
                if (user.from_auth_fallback === true) {
                  const liveFallback = await this.findFallbackRecoveryAccount(
                    channel,
                    input.identifier,
                    db,
                  );
                  if (
                    !liveFallback ||
                    liveFallback.status === 'deleted' ||
                    liveFallback.id !== userId ||
                    liveFallback.verified_contact !== true
                  ) {
                    fail(
                      410,
                      'VERIFICATION_CODE_EXPIRED',
                      'Verification challenge expired',
                    );
                  }
                  if (liveFallback.status !== 'active') {
                    fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
                  }
                  currentUser = liveFallback;
                } else {
                  const livePrimaryRows = await db.query(
                    this.buildPrimaryRecoveryLookupSql(channel, true),
                    [input.identifier],
                  );
                  const livePrimary = Array.isArray(livePrimaryRows)
                    ? livePrimaryRows[0]
                    : undefined;
                  if (
                    !livePrimary ||
                    livePrimary.status === 'deleted' ||
                    livePrimary.id !== userId ||
                    !this.hasVerifiedRecoveryChannel(livePrimary)
                  ) {
                    fail(
                      410,
                      'VERIFICATION_CODE_EXPIRED',
                      'Verification challenge expired',
                    );
                  }
                  if (livePrimary.status && livePrimary.status !== 'active') {
                    fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
                  }
                  currentUser = livePrimary;
                }

                // Re-verify active, non-suspended, non-deleted state before GoTrue call (read-only).
                if (currentUser.from_auth_fallback !== true) {
                  await this.ensureAccountActiveBeforePasswordUpdate(
                    db,
                    userId,
                  );
                }

                let needsAuthContactSync =
                  currentUser.needs_auth_contact_sync === true;
                let needsAuthConfirm = currentUser.needs_auth_confirm === true;
                if (
                  currentUser &&
                  ('auth_email_confirmed_at' in currentUser ||
                    'auth_phone_confirmed_at' in currentUser ||
                    'email_confirmed_at' in currentUser ||
                    'phone_confirmed_at' in currentUser)
                ) {
                  const liveFlags = this.computeLiveAuthSyncFlags(
                    channel,
                    input.identifier,
                    {
                      email:
                        'auth_email' in currentUser
                          ? currentUser.auth_email
                          : currentUser.email,
                      phone:
                        'auth_phone' in currentUser
                          ? currentUser.auth_phone
                          : currentUser.phone,
                      email_confirmed_at:
                        'auth_email_confirmed_at' in currentUser
                          ? currentUser.auth_email_confirmed_at
                          : currentUser.email_confirmed_at,
                      phone_confirmed_at:
                        'auth_phone_confirmed_at' in currentUser
                          ? currentUser.auth_phone_confirmed_at
                          : currentUser.phone_confirmed_at,
                    },
                  );
                  needsAuthContactSync = liveFlags.needsContactSync;
                  needsAuthConfirm = liveFlags.needsConfirm;
                }

                const needsChannelSync =
                  currentUser.from_auth_fallback === true ||
                  needsAuthContactSync ||
                  needsAuthConfirm ||
                  (this.hasVerifiedRecoveryChannel(currentUser) &&
                    (currentUser.has_verified_channel_provider === false ||
                      (channel === 'email' &&
                        currentUser.has_verified_email_provider === false)));

                // Verify no conflicting verified contact or provider mapping exists BEFORE calling GoTrue (read-only).
                // Advisory lock is already held by DatabaseService.transaction(userId, ...).
                if (currentUser.from_auth_fallback === true) {
                  await this.assertNoFallbackRecoveryConflict(
                    db,
                    currentUser,
                    channel,
                    input.identifier,
                    true,
                    true,
                  );
                } else if (needsChannelSync) {
                  await this.assertNoVerifiedChannelConflict(
                    db,
                    userId,
                    channel,
                    input.identifier,
                    true,
                  );
                }

                const confirmChannel: 'email' | 'phone' | undefined =
                  needsAuthConfirm || needsAuthContactSync
                    ? channel
                    : undefined;
                const syncContactIdentifier = confirmChannel
                  ? input.identifier
                  : undefined;

                return {
                  currentUser,
                  needsChannelSync,
                  needsAuthConfirm,
                  needsAuthContactSync,
                  confirmChannel,
                  syncContactIdentifier,
                };
              },
              user.from_auth_fallback !== true,
              false,
              false,
            );

            // Confirm mutation fence ownership immediately before the external GoTrue write.
            if (mutationFenceToken) {
              await this.abuse?.assertUserMutationFenceOwned?.(
                userId,
                mutationFenceToken,
                fenceTtlMs,
              );
            }

            // Persist a non-secret, non-PII pre-GoTrue recovery operation record so uncertain
            // provider outcomes can be reconciled cleanly without storing secrets or raw contact PII.
            const startedAt = new Date().toISOString();
            await this.abuse?.recordPasswordResetOperation?.(userId, {
              operationId,
              userId,
              channel,
              status: 'pending_provider_update',
              fromAuthFallback:
                preflight.currentUser.from_auth_fallback === true,
              needsChannelSync: preflight.needsChannelSync,
              contactHash,
              startedAt,
              updatedAt: startedAt,
            });

            // Step 2: Execute GoTrue password update STRICTLY OUTSIDE any open DB transaction.
            try {
              await this.updateGoTrueUserPassword(
                userId,
                input.new_password,
                preflight.confirmChannel,
                preflight.syncContactIdentifier,
              );
            } catch (providerErr) {
              const isConfirmedRejection =
                providerErr instanceof HttpException &&
                providerErr.getStatus() >= 400 &&
                providerErr.getStatus() < 500;
              if (isConfirmedRejection) {
                await this.abuse?.clearPasswordResetOperation?.(userId);
              } else {
                const uncertainAt = new Date().toISOString();
                await this.abuse?.recordPasswordResetOperation?.(userId, {
                  operationId,
                  userId,
                  channel,
                  status: 'provider_uncertain',
                  fromAuthFallback:
                    preflight.currentUser.from_auth_fallback === true,
                  needsChannelSync: preflight.needsChannelSync,
                  contactHash,
                  startedAt,
                  updatedAt: uncertainAt,
                });
                await this.abuse?.recordUnfinishedPasswordResetCleanup?.(
                  userId,
                  {
                    operationId,
                    localSyncPending: false,
                    localSessionRevocationPending: false,
                    accountSyncPending: false,
                    fallbackBootstrapPending: false,
                    channelMappingSyncPending: false,
                    goTrueRevocationPending: false,
                    providerUpdateUncertain: true,
                    channel,
                    contactHash,
                    needsAuthConfirm: preflight.needsAuthConfirm,
                    needsAuthContactSync: preflight.needsAuthContactSync,
                    recordedAt: uncertainAt,
                  },
                );
              }
              throw providerErr;
            }
            committed = true;
            await this.abuse?.recordPasswordResetOperation?.(userId, {
              operationId,
              userId,
              channel,
              status: 'provider_updated',
              fromAuthFallback:
                preflight.currentUser.from_auth_fallback === true,
              needsChannelSync: preflight.needsChannelSync,
              contactHash,
              startedAt,
              updatedAt: new Date().toISOString(),
            });
            postCommitCurrentUser = preflight.currentUser;
            postCommitNeedsChannelSync = preflight.needsChannelSync;
            postCommitNeedsAuthConfirm = preflight.needsAuthConfirm;
            postCommitNeedsAuthContactSync = preflight.needsAuthContactSync;
            const requiresAccountSync =
              preflight.currentUser.from_auth_fallback === true ||
              preflight.needsChannelSync;
            accountSyncSucceeded = !requiresAccountSync;

            // Step 3a: Commit local session revocation in its OWN transaction so a mapping/bootstrap
            // failure can never roll back session revocation.
            try {
              await this.commitLocalSessionRevocation(
                userId,
                preflight.currentUser.from_auth_fallback !== true,
              );
              localSessionRevocationSucceeded = true;
            } catch (revokeErr) {
              localSessionRevocationSucceeded = false;
              this.logger.error(
                `Post-password-reset local session revocation failed for user ${user.id}; will retry after GoTrue session cleanup`,
                formatSanitizedErrorForLog(revokeErr),
              );
            }

            // Step 3b: Commit fallback account bootstrap or channel mapping sync independently.
            if (requiresAccountSync) {
              try {
                await this.commitPostResetAccountSync(
                  userId,
                  preflight.currentUser,
                  channel,
                  input.identifier,
                  preflight.needsChannelSync,
                );
                accountSyncSucceeded = true;
              } catch (syncErr) {
                accountSyncSucceeded = false;
                this.logger.error(
                  `Post-password-reset account/channel sync failed for user ${user.id}; will retry after GoTrue session cleanup`,
                  formatSanitizedErrorForLog(syncErr),
                );
              }
            }
          },
          'reset_password',
        );
      } catch (error) {
        if (!committed) {
          throw error;
        }
        this.logger.error(
          `OTP consumption failed after password reset commit for user ${user.id}`,
          formatSanitizedErrorForLog(error),
        );
      }

      let goTrueCleanupSucceeded = false;
      let goTrueCleanupError: unknown = null;
      try {
        await this.revokeGoTrueUserSessions(userId);
        goTrueCleanupSucceeded = true;
      } catch (cleanupErr) {
        goTrueCleanupSucceeded = false;
        goTrueCleanupError = cleanupErr;
      }

      // Always retry unfinished local session revocation and/or account sync independently
      // even if GoTrue session cleanup threw.
      if (!localSessionRevocationSucceeded && postCommitCurrentUser) {
        try {
          await this.commitLocalSessionRevocation(
            userId,
            postCommitCurrentUser.from_auth_fallback !== true,
          );
          localSessionRevocationSucceeded = true;
        } catch (retryErr) {
          localSessionRevocationSucceeded = false;
          this.logger.error(
            `Post-password-reset local session revocation retry failed for user ${user.id}`,
            formatSanitizedErrorForLog(retryErr),
          );
        }
      }

      if (!accountSyncSucceeded && postCommitCurrentUser) {
        try {
          await this.commitPostResetAccountSync(
            userId,
            postCommitCurrentUser,
            channel,
            input.identifier,
            postCommitNeedsChannelSync,
          );
          accountSyncSucceeded = true;
        } catch (retryErr) {
          accountSyncSucceeded = false;
          this.logger.error(
            `Post-password-reset account/channel sync retry failed for user ${user.id}`,
            formatSanitizedErrorForLog(retryErr),
          );
        }
      }

      await this.abuse?.clearSendCooldown?.(
        { channel, identifier: input.identifier },
        'reset_password',
      );

      const fallbackBootstrapPending =
        postCommitCurrentUser?.from_auth_fallback === true &&
        !accountSyncSucceeded;
      const requiredChannelMappingPending =
        postCommitCurrentUser?.from_auth_fallback !== true &&
        postCommitNeedsChannelSync &&
        !accountSyncSucceeded;
      const localCleanupFullySucceeded =
        localSessionRevocationSucceeded && accountSyncSucceeded;

      if (localCleanupFullySucceeded && goTrueCleanupSucceeded) {
        await this.abuse?.clearPasswordResetOperation?.(userId);
        await this.clearPendingResetCleanupRecord(userId);
        return {
          password_reset: true as const,
        };
      }

      // Persist non-secret, non-PII cleanup/bootstrap metadata so unfinished steps (including
      // channel mapping sync via authoritative auth.users contact lookup verified by contactHash)
      // can be reconciled on subsequent login via reconcilePendingResetCleanup without another OTP.
      await this.abuse?.clearPasswordResetOperation?.(userId);
      await this.abuse?.recordUnfinishedPasswordResetCleanup?.(userId, {
        operationId,
        recoveryOpId: operationId,
        localSyncPending: !localCleanupFullySucceeded,
        localSessionRevocationPending: !localSessionRevocationSucceeded,
        accountSyncPending: !accountSyncSucceeded,
        fallbackBootstrapPending,
        channelMappingSyncPending: requiredChannelMappingPending,
        goTrueRevocationPending: !goTrueCleanupSucceeded,
        channel,
        contactHash,
        needsAuthConfirm: postCommitNeedsAuthConfirm,
        needsAuthContactSync: postCommitNeedsAuthContactSync,
        recordedAt: new Date().toISOString(),
      });

      // If fallback account bootstrap OR required channel sign-in mapping sync did not commit,
      // the application account is NOT sign-in-ready; NEVER direct the user to sign in yet.
      if (fallbackBootstrapPending || requiredChannelMappingPending) {
        return {
          password_reset: true as const,
          cleanup_status: fallbackBootstrapPending
            ? ('pending_account_bootstrap' as const)
            : ('pending_account_sync' as const),
          account_ready_for_signin: false as const,
          pending_cleanup: {
            local_session_revocation: !localSessionRevocationSucceeded,
            account_bootstrap: fallbackBootstrapPending,
            channel_mapping_sync: requiredChannelMappingPending,
            provider_session_revocation: !goTrueCleanupSucceeded,
          },
          message: fallbackBootstrapPending
            ? 'Password was updated, but application account setup did not finish yet. Do not resubmit the reset code; wait a moment or contact support to resume account setup.'
            : 'Password was updated, but required sign-in provider mapping sync did not finish yet. Do not resubmit the reset code; wait a moment or contact support to finish account sync.',
        };
      }

      if (localCleanupFullySucceeded && !goTrueCleanupSucceeded) {
        const isTimeout =
          goTrueCleanupError instanceof HttpException &&
          goTrueCleanupError.getStatus() === 504;
        const message =
          'Password was updated and local sessions were revoked, but auth session revocation did not complete. Do not resubmit the reset code; sign in with your new password.';
        const details = [
          {
            field: 'password_reset',
            code: 'PASSWORD_RESET_POST_COMMIT_CLEANUP_PENDING',
            message,
          },
        ];
        if (isTimeout) {
          fail(504, 'PROVIDER_TIMEOUT', message, details, false);
        }
        fail(502, 'PROVIDER_ERROR', message, details, false);
      }

      if (!localCleanupFullySucceeded && !goTrueCleanupSucceeded) {
        const isTimeout =
          goTrueCleanupError instanceof HttpException &&
          goTrueCleanupError.getStatus() === 504;
        const message = !localSessionRevocationSucceeded
          ? 'Password was updated, but local session sync and auth session revocation did not complete. Do not resubmit the reset code; sign in with your new password.'
          : 'Password was updated and local sessions were revoked, but account mapping sync and auth session revocation did not complete. Do not resubmit the reset code; sign in with your new password.';
        const details = [
          {
            field: 'password_reset',
            code: 'PASSWORD_RESET_POST_COMMIT_CLEANUP_PENDING',
            message,
          },
        ];
        if (isTimeout) {
          fail(504, 'PROVIDER_TIMEOUT', message, details, false);
        }
        fail(502, 'PROVIDER_ERROR', message, details, false);
      }

      // GoTrue password update & auth session revocation succeeded, OTP consumed, and application account is ready,
      // while local session revocation or channel mapping sync remained pending.
      return {
        password_reset: true as const,
        cleanup_status: 'partial' as const,
        account_ready_for_signin: true as const,
        pending_cleanup: {
          local_session_revocation: !localSessionRevocationSucceeded,
          local_session_sync: !localSessionRevocationSucceeded,
          channel_mapping_sync: !accountSyncSucceeded,
          provider_session_revocation: false as const,
        },
        message:
          'Password was updated, but local session cleanup is still pending. Sign in with your new password.',
      };
    } finally {
      if (fenceRenewalTimer !== undefined) {
        clearInterval(fenceRenewalTimer);
      }
      await this.abuse?.releaseUserMutationFence?.(userId, mutationFenceToken);
    }
  }

  private normalizeRecoveryPhone(rawPhone: unknown): string {
    if (typeof rawPhone !== 'string') return '';
    const trimmed = rawPhone.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('+')) return trimmed;
    if (/^01[3-9][0-9]{8}$/.test(trimmed)) return `+88${trimmed}`;
    return `+${trimmed}`;
  }

  private computeRecoveryContactHash(
    userId: string,
    channel: 'email' | 'phone',
    identifier: string,
  ): string {
    const normalizedIdentifier =
      channel === 'phone'
        ? this.normalizeRecoveryPhone(identifier)
        : identifier.trim().toLowerCase();
    return createHash('sha256')
      .update(`reset-cleanup:${userId}:${channel}:${normalizedIdentifier}`)
      .digest('hex');
  }

  private async readPendingResetCleanup(userId: string) {
    if (typeof this.abuse?.getPendingResetCleanup === 'function') {
      return this.abuse.getPendingResetCleanup(userId);
    }
    if (typeof this.abuse?.getUnfinishedPasswordResetCleanup === 'function') {
      return this.abuse.getUnfinishedPasswordResetCleanup(userId);
    }
    return null;
  }

  private async clearPendingResetCleanupRecord(userId: string): Promise<void> {
    if (typeof this.abuse?.clearPendingResetCleanup === 'function') {
      await this.abuse.clearPendingResetCleanup(userId);
      return;
    }
    if (typeof this.abuse?.clearUnfinishedPasswordResetCleanup === 'function') {
      await this.abuse.clearUnfinishedPasswordResetCleanup(userId);
    }
  }

  /**
   * Real recovery consumer for unfinished password-reset cleanup metadata stored under
   * `auth:v1:reset-cleanup:${userId}` (local session revocation, fallback account bootstrap,
   * verified channel mapping sync, and GoTrue session revocation).
   * Invoked during `login` before checking `public.users` / `public.user_auth_providers`
   * (passing `preserveSessionId` so the newly minted login session is preserved), and also
   * callable for background/operator reconciliation. Resolves the authoritative contact from
   * `auth.users` (verified against `contactHash`) so Redis never stores raw PII.
   */
  async reconcilePendingResetCleanup(
    userId: string,
    options?: { preserveSessionId?: string },
  ): Promise<{
    found: boolean;
    completed: boolean;
    remaining: {
      local_session_revocation: boolean;
      account_bootstrap: boolean;
      channel_mapping_sync: boolean;
      provider_session_revocation: boolean;
    };
  }> {
    const metadata = await this.readPendingResetCleanup(userId);
    if (!metadata) {
      return {
        found: false,
        completed: true,
        remaining: {
          local_session_revocation: false,
          account_bootstrap: false,
          channel_mapping_sync: false,
          provider_session_revocation: false,
        },
      };
    }

    let localSessionRevocationPending = Boolean(
      metadata.localSessionRevocationPending,
    );
    let fallbackBootstrapPending = Boolean(metadata.fallbackBootstrapPending);
    let channelMappingSyncPending = Boolean(
      metadata.channelMappingSyncPending ??
      (metadata.accountSyncPending && !fallbackBootstrapPending),
    );
    let goTrueRevocationPending = Boolean(metadata.goTrueRevocationPending);

    if (localSessionRevocationPending) {
      try {
        await this.commitLocalSessionRevocation(
          userId,
          !fallbackBootstrapPending,
        );
        localSessionRevocationPending = false;
      } catch (err) {
        this.logger.error(
          `Reconciliation local session revocation failed for user ${userId}`,
          formatSanitizedErrorForLog(err),
        );
      }
    }

    if (fallbackBootstrapPending || channelMappingSyncPending) {
      try {
        const authRows = await this.database.query(
          `SELECT id, email, phone, email_confirmed_at, phone_confirmed_at
             FROM auth.users
            WHERE id = $1
              AND deleted_at IS NULL
            LIMIT 1`,
          [userId],
        );
        const authRow = Array.isArray(authRows) ? authRows[0] : undefined;
        const authoritativeIdentifier =
          metadata.channel === 'phone'
            ? this.normalizeRecoveryPhone(authRow?.phone)
            : typeof authRow?.email === 'string'
              ? authRow.email.trim().toLowerCase()
              : '';
        const hashMatches =
          authoritativeIdentifier.length > 0 &&
          (!metadata.contactHash ||
            this.computeRecoveryContactHash(
              userId,
              metadata.channel,
              authoritativeIdentifier,
            ) === metadata.contactHash);

        if (hashMatches) {
          if (fallbackBootstrapPending) {
            const fallbackUser = await this.findFallbackRecoveryAccount(
              metadata.channel,
              authoritativeIdentifier,
            );
            if (fallbackUser && fallbackUser.id === userId) {
              await this.commitPostResetAccountSync(
                userId,
                fallbackUser,
                metadata.channel,
                authoritativeIdentifier,
                true,
              );
              fallbackBootstrapPending = false;
            }
          } else if (channelMappingSyncPending) {
            await this.commitPostResetAccountSync(
              userId,
              { id: userId, from_auth_fallback: false },
              metadata.channel,
              authoritativeIdentifier,
              true,
            );
            channelMappingSyncPending = false;
          }
        }
      } catch (err) {
        this.logger.error(
          `Reconciliation account/channel sync failed for user ${userId}`,
          formatSanitizedErrorForLog(err),
        );
      }
    }

    if (goTrueRevocationPending) {
      try {
        await this.revokeGoTrueUserSessions(userId, options?.preserveSessionId);
        goTrueRevocationPending = false;
      } catch (err) {
        this.logger.error(
          `Reconciliation GoTrue session revocation failed for user ${userId}`,
          formatSanitizedErrorForLog(err),
        );
      }
    }

    const completed =
      !localSessionRevocationPending &&
      !fallbackBootstrapPending &&
      !channelMappingSyncPending &&
      !goTrueRevocationPending &&
      !metadata.providerUpdateUncertain;

    if (completed) {
      await this.clearPendingResetCleanupRecord(userId);
      await this.abuse?.clearPasswordResetOperation?.(userId);
    } else {
      await this.abuse?.recordUnfinishedPasswordResetCleanup?.(userId, {
        ...metadata,
        localSyncPending:
          localSessionRevocationPending ||
          fallbackBootstrapPending ||
          channelMappingSyncPending,
        localSessionRevocationPending,
        accountSyncPending:
          fallbackBootstrapPending || channelMappingSyncPending,
        fallbackBootstrapPending,
        channelMappingSyncPending,
        goTrueRevocationPending,
        recordedAt: new Date().toISOString(),
      });
    }

    return {
      found: true,
      completed,
      remaining: {
        local_session_revocation: localSessionRevocationPending,
        account_bootstrap: fallbackBootstrapPending,
        channel_mapping_sync: channelMappingSyncPending,
        provider_session_revocation: goTrueRevocationPending,
      },
    };
  }

  /** Backwards-compatible alias for `reconcilePendingResetCleanup`. */
  async reconcilePendingPasswordResetCleanup(
    userId: string,
    options?: { preserveSessionId?: string },
  ) {
    return this.reconcilePendingResetCleanup(userId, options);
  }

  private async commitLocalSessionRevocation(
    userId: string,
    requireActiveRow: boolean,
  ): Promise<void> {
    await this.database.transaction(
      userId,
      async (db) => {
        await this.approvals.revokeAllUserSessions(userId, db);
      },
      requireActiveRow,
      false,
      false,
    );
  }

  private async commitPostResetAccountSync(
    userId: string,
    currentUser: { from_auth_fallback?: boolean; [key: string]: unknown },
    channel: 'email' | 'phone',
    identifier: string,
    needsChannelSync: boolean,
  ): Promise<void> {
    await this.database.transaction(
      userId,
      async (db) => {
        if (currentUser.from_auth_fallback === true) {
          await this.bootstrapRecoveredAuthAccount(
            db,
            currentUser as Parameters<
              AuthService['bootstrapRecoveredAuthAccount']
            >[1],
            channel,
            identifier,
            true,
            true,
          );
        } else if (needsChannelSync) {
          await this.ensureVerifiedChannelProvider(
            db,
            userId,
            channel,
            identifier,
            true,
          );
        }
      },
      currentUser.from_auth_fallback !== true,
      false,
      false,
    );
  }

  private buildPrimaryRecoveryLookupSql(
    channel: 'email' | 'phone',
    includeChannelFlag: boolean,
  ): string {
    if (channel === 'phone') {
      const flagSql = includeChannelFlag
        ? `,
                  EXISTS (
                    SELECT 1
                      FROM public.user_auth_providers ep
                     WHERE ep.user_id = u.id
                       AND ep.provider = 'phone'
                       AND ep.verified_at IS NOT NULL
                  ) AS has_verified_channel_provider,
                  EXISTS (
                    SELECT 1
                      FROM auth.users au
                     WHERE au.id = u.id
                       AND (
                         au.phone_confirmed_at IS NULL
                         OR COALESCE(au.phone, '') NOT IN ($1, ltrim($1, '+'))
                       )
                  ) AS needs_auth_confirm,
                  EXISTS (
                    SELECT 1
                      FROM auth.users au
                     WHERE au.id = u.id
                       AND COALESCE(au.phone, '') NOT IN ($1, ltrim($1, '+'))
                  ) AS needs_auth_contact_sync,
                  (SELECT au.phone FROM auth.users au WHERE au.id = u.id LIMIT 1) AS auth_phone,
                  (SELECT au.phone_confirmed_at FROM auth.users au WHERE au.id = u.id LIMIT 1) AS auth_phone_confirmed_at`
        : '';
      return `SELECT u.id,
                     u.phone,
                     u.status,
                     u.verified_contact,
                     p.provider_subject,
                     p.verified_at,
                     (p.provider IN ('google', 'facebook')) AS is_oauth_provider${flagSql}
                FROM public.users u
                LEFT JOIN public.user_auth_providers p
                  ON p.user_id = u.id
                 AND p.provider IN ('phone', 'google', 'facebook')
                 AND (
                   p.contact_value IN ($1, ltrim($1, '+'))
                   OR (
                     (p.contact_value IS NULL OR p.contact_value IN ($1, ltrim($1, '+')))
                     AND COALESCE(u.phone, '') IN ($1, ltrim($1, '+'))
                   )
                   OR (p.verified_at IS NOT NULL AND COALESCE(u.phone, '') IN ($1, ltrim($1, '+')))
                 )
               WHERE (p.contact_value IN ($1, ltrim($1, '+')) OR COALESCE(u.phone, '') IN ($1, ltrim($1, '+')))
               ORDER BY
                 (p.verified_at IS NOT NULL) DESC,
                 (p.provider = 'phone') DESC,
                 p.created_at ASC NULLS LAST
               LIMIT 1`;
    }

    const flagSql = includeChannelFlag
      ? `,
                  EXISTS (
                    SELECT 1
                      FROM public.user_auth_providers ep
                     WHERE ep.user_id = u.id
                       AND ep.provider = 'email'
                       AND ep.verified_at IS NOT NULL
                  ) AS has_verified_channel_provider,
                  EXISTS (
                    SELECT 1
                      FROM auth.users au
                     WHERE au.id = u.id
                       AND (
                         au.email_confirmed_at IS NULL
                         OR lower(COALESCE(au.email, '')) <> $1
                       )
                  ) AS needs_auth_confirm,
                  EXISTS (
                    SELECT 1
                      FROM auth.users au
                     WHERE au.id = u.id
                       AND lower(COALESCE(au.email, '')) <> $1
                  ) AS needs_auth_contact_sync,
                  (SELECT au.email FROM auth.users au WHERE au.id = u.id LIMIT 1) AS auth_email,
                  (SELECT au.email_confirmed_at FROM auth.users au WHERE au.id = u.id LIMIT 1) AS auth_email_confirmed_at`
      : '';
    return `SELECT u.id,
                   u.email,
                   u.status,
                   u.verified_contact,
                   p.provider_subject,
                   p.verified_at,
                   (p.provider IN ('google', 'facebook')) AS is_oauth_provider${flagSql}
              FROM public.users u
              LEFT JOIN public.user_auth_providers p
                ON p.user_id = u.id
               AND p.provider IN ('email', 'google', 'facebook')
               AND (
                 lower(COALESCE(p.contact_value, '')) = $1
                 OR (
                   (p.contact_value IS NULL OR lower(p.contact_value) = $1)
                   AND lower(COALESCE(u.email, '')) = $1
                 )
                 OR (p.verified_at IS NOT NULL AND lower(COALESCE(u.email, '')) = $1)
               )
             WHERE (lower(COALESCE(p.contact_value, '')) = $1 OR lower(COALESCE(u.email, '')) = $1)
             ORDER BY
               (p.verified_at IS NOT NULL) DESC,
               (p.provider = 'email') DESC,
               p.created_at ASC NULLS LAST
             LIMIT 1`;
  }

  private async findFallbackRecoveryAccount(
    channel: 'email' | 'phone',
    identifier: string,
    queryExecutor: {
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
    } = this.database,
  ): Promise<{
    id: string;
    email?: string | null;
    phone?: string | null;
    status: 'active' | 'suspended' | 'deleted';
    verified_contact: boolean;
    verified_at: string | null;
    email_confirmed_at?: string | null;
    phone_confirmed_at?: string | null;
    oauth_confirmed_at?: string | null;
    oauth_provider?: 'google' | 'facebook' | null;
    oauth_subject?: string | null;
    is_oauth_provider: boolean;
    has_verified_channel_provider: boolean;
    needs_auth_confirm: boolean;
    needs_auth_contact_sync: boolean;
    from_auth_fallback: true;
  } | null> {
    if (typeof queryExecutor?.query !== 'function') {
      return null;
    }
    const isPhone = channel === 'phone';
    const contactMatch = isPhone
      ? `u.phone IN ($1, ltrim($1, '+'))`
      : `lower(COALESCE(u.email, '')) = $1`;
    const confirmedExpr = isPhone
      ? 'u.phone_confirmed_at IS NOT NULL'
      : 'u.email_confirmed_at IS NOT NULL';

    const rows = await queryExecutor.query(
      `SELECT u.id,
              u.email,
              u.phone,
              u.email_confirmed_at,
              u.phone_confirmed_at,
              pu.status::text AS app_status,
              COALESCE(
                (
                  SELECT lower(i.provider)
                    FROM auth.identities i
                   WHERE i.user_id = u.id
                     AND lower(i.provider) IN ('google', 'facebook')
                   ORDER BY i.created_at ASC NULLS LAST
                   LIMIT 1
                ),
                CASE
                  WHEN lower(COALESCE(u.raw_app_meta_data->>'provider', '')) IN ('google', 'facebook')
                  THEN lower(u.raw_app_meta_data->>'provider')
                  ELSE NULL
                END,
                (
                  SELECT lower(p_el)
                    FROM jsonb_array_elements_text(
                      CASE
                        WHEN jsonb_typeof(u.raw_app_meta_data->'providers') = 'array'
                          THEN u.raw_app_meta_data->'providers'
                        ELSE '[]'::jsonb
                      END
                    ) p_el
                   WHERE lower(p_el) IN ('google', 'facebook')
                   LIMIT 1
                )
              ) AS oauth_provider,
              (
                SELECT COALESCE(NULLIF(trim(i.identity_data->>'sub'), ''), i.id::text)
                  FROM auth.identities i
                 WHERE i.user_id = u.id
                   AND lower(i.provider) IN ('google', 'facebook')
                 ORDER BY i.created_at ASC NULLS LAST
                 LIMIT 1
              ) AS oauth_subject
         FROM auth.users u
         LEFT JOIN public.users pu ON pu.id = u.id
        WHERE u.deleted_at IS NULL
          AND COALESCE(u.is_anonymous, false) = false
          AND ${contactMatch}
          AND (
            ${confirmedExpr}
            OR (
              (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)
              AND (
                lower(COALESCE(u.raw_app_meta_data->>'provider', '')) IN ('google', 'facebook')
                OR EXISTS (
                  SELECT 1
                    FROM jsonb_array_elements_text(
                      CASE
                        WHEN jsonb_typeof(u.raw_app_meta_data->'providers') = 'array'
                          THEN u.raw_app_meta_data->'providers'
                        ELSE '[]'::jsonb
                      END
                    ) p_el
                   WHERE lower(p_el) IN ('google', 'facebook')
                )
                OR EXISTS (
                  SELECT 1
                    FROM auth.identities i
                   WHERE i.user_id = u.id
                     AND lower(i.provider) IN ('google', 'facebook')
                )
              )
            )
          )
        ORDER BY
          COALESCE(pu.status::text = 'deleted', false) ASC,
          COALESCE(${confirmedExpr}, false) DESC,
          u.created_at DESC NULLS LAST
        LIMIT 1`,
      [identifier],
    );

    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row?.id) {
      return null;
    }
    if (row.app_status === 'deleted') {
      return {
        id: String(row.id),
        status: 'deleted',
        verified_contact: false,
        verified_at: null,
        email_confirmed_at: null,
        phone_confirmed_at: null,
        oauth_confirmed_at: null,
        is_oauth_provider: false,
        has_verified_channel_provider: false,
        needs_auth_confirm: false,
        needs_auth_contact_sync: false,
        from_auth_fallback: true,
      };
    }

    const oauthProvider =
      row.oauth_provider === 'google' || row.oauth_provider === 'facebook'
        ? row.oauth_provider
        : null;
    const toIsoTimestamp = (value: unknown): string | null => {
      if (value instanceof Date) {
        return value.toISOString();
      }
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
      return null;
    };
    const emailConfirmedAtIso = toIsoTimestamp(row.email_confirmed_at);
    const phoneConfirmedAtIso = toIsoTimestamp(row.phone_confirmed_at);
    const channelConfirmedAtIso = isPhone
      ? phoneConfirmedAtIso
      : emailConfirmedAtIso;
    const rawAuthEmail =
      typeof row.email === 'string' && row.email.trim()
        ? row.email.trim().toLowerCase()
        : '';
    const nonSyntheticAuthEmail =
      rawAuthEmail && !rawAuthEmail.endsWith('@synthetic.mentor')
        ? rawAuthEmail
        : null;
    const authEmailMatches = Boolean(
      nonSyntheticAuthEmail &&
      nonSyntheticAuthEmail === identifier.trim().toLowerCase(),
    );
    const rawAuthPhone = typeof row.phone === 'string' ? row.phone.trim() : '';
    const identifierDigits = identifier.replace(/^\+/, '');
    const authPhoneMatches = Boolean(
      rawAuthPhone &&
      (rawAuthPhone === identifier || rawAuthPhone === identifierDigits),
    );
    const confirmedSecondaryEmail =
      emailConfirmedAtIso && nonSyntheticAuthEmail
        ? nonSyntheticAuthEmail
        : null;
    const confirmedSecondaryPhone =
      phoneConfirmedAtIso && rawAuthPhone ? rawAuthPhone : null;
    return {
      id: String(row.id),
      email: !isPhone
        ? (nonSyntheticAuthEmail ?? identifier)
        : confirmedSecondaryEmail,
      phone: isPhone ? rawAuthPhone || identifier : confirmedSecondaryPhone,
      status: row.app_status === 'suspended' ? 'suspended' : 'active',
      verified_contact: Boolean(channelConfirmedAtIso),
      verified_at: channelConfirmedAtIso,
      email_confirmed_at: emailConfirmedAtIso,
      phone_confirmed_at: phoneConfirmedAtIso,
      oauth_confirmed_at: !isPhone
        ? emailConfirmedAtIso
        : confirmedSecondaryEmail
          ? emailConfirmedAtIso
          : null,
      oauth_provider: oauthProvider,
      oauth_subject:
        typeof row.oauth_subject === 'string' && row.oauth_subject.trim()
          ? row.oauth_subject.trim()
          : null,
      is_oauth_provider: Boolean(oauthProvider),
      has_verified_channel_provider: false,
      needs_auth_confirm: isPhone
        ? !(channelConfirmedAtIso && authPhoneMatches)
        : !(channelConfirmedAtIso && authEmailMatches),
      needs_auth_contact_sync: isPhone ? !authPhoneMatches : !authEmailMatches,
      from_auth_fallback: true,
    };
  }

  private computeLiveAuthSyncFlags(
    channel: 'email' | 'phone',
    identifier: string,
    authRow: {
      email?: string | null;
      phone?: string | null;
      email_confirmed_at?: unknown;
      phone_confirmed_at?: unknown;
    },
  ): { needsContactSync: boolean; needsConfirm: boolean } {
    if (channel === 'phone') {
      const currentPhone =
        typeof authRow.phone === 'string' ? authRow.phone.trim() : '';
      const digits = identifier.replace(/^\+/, '');
      const phoneMatches = Boolean(
        currentPhone &&
        (currentPhone === identifier || currentPhone === digits),
      );
      return {
        needsContactSync: !phoneMatches,
        needsConfirm: !phoneMatches || !authRow.phone_confirmed_at,
      };
    }
    const currentEmail =
      typeof authRow.email === 'string'
        ? authRow.email.trim().toLowerCase()
        : '';
    const emailMatches =
      Boolean(currentEmail) && currentEmail === identifier.trim().toLowerCase();
    return {
      needsContactSync: !emailMatches,
      needsConfirm: !emailMatches || !authRow.email_confirmed_at,
    };
  }

  private contactsMatch(
    channel: 'email' | 'phone',
    existingValue: string | null | undefined,
    incomingValue: string,
  ): boolean {
    if (typeof existingValue !== 'string' || !existingValue.trim()) {
      return true;
    }
    const existingTrimmed = existingValue.trim();
    const incomingTrimmed = incomingValue.trim();
    if (channel === 'phone') {
      return (
        existingTrimmed.replace(/^\+/, '') ===
        incomingTrimmed.replace(/^\+/, '')
      );
    }
    return existingTrimmed.toLowerCase() === incomingTrimmed.toLowerCase();
  }

  private failVerifiedContactConflict(channel: 'email' | 'phone'): never {
    if (channel === 'phone') {
      fail(
        409,
        'PHONE_CONFLICT',
        'A different verified phone number is already linked to this account.',
      );
    }
    fail(
      409,
      'IDENTITY_LINK_CONFLICT',
      'A different verified email address is already linked to this account.',
    );
  }

  private hasVerifiedRecoveryChannel(user: {
    verified_contact?: boolean | null;
    verified_at?: string | Date | null;
    is_oauth_provider?: boolean | null;
  }): boolean {
    return (
      user.verified_contact === true &&
      (user.verified_at !== null || user.is_oauth_provider === true)
    );
  }

  private async ensureAccountActiveBeforePasswordUpdate(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    userId: string,
  ): Promise<void> {
    const liveStatusRows = (await db.query(
      `SELECT status::text AS status,
              suspended_at,
              (SELECT au.deleted_at FROM auth.users au WHERE au.id = public.users.id LIMIT 1) AS auth_deleted_at
         FROM public.users
        WHERE id = $1::uuid
        FOR UPDATE`,
      [userId],
    )) as
      | Array<{
          status?: string | null;
          suspended_at?: string | Date | null;
          auth_deleted_at?: string | Date | null;
        }>
      | undefined;
    const liveStatusRow = Array.isArray(liveStatusRows)
      ? liveStatusRows[0]
      : undefined;
    if (!liveStatusRow) {
      fail(401, 'AUTH_REQUIRED', 'Application account not found');
    }
    if (
      liveStatusRow.status === 'deleted' ||
      (liveStatusRow.auth_deleted_at !== undefined &&
        liveStatusRow.auth_deleted_at !== null)
    ) {
      fail(410, 'VERIFICATION_CODE_EXPIRED', 'Verification challenge expired');
    }
    if (
      liveStatusRow.status !== 'active' ||
      (liveStatusRow.suspended_at !== undefined &&
        liveStatusRow.suspended_at !== null)
    ) {
      fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
    }
  }

  private async assertNoVerifiedChannelConflict(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    userId: string,
    channel: 'email' | 'phone',
    identifier: string,
    advisoryLockAlreadyHeld = false,
  ): Promise<void> {
    const column = channel === 'phone' ? 'phone' : 'email';
    const provider = channel === 'phone' ? 'phone' : 'email';
    if (!advisoryLockAlreadyHeld) {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
        userId,
      ]);
    }
    const existingUsers = (await db.query(
      `SELECT status, suspended_at, verified_contact, ${column} AS current_contact
         FROM public.users
        WHERE id = $1::uuid
        FOR UPDATE`,
      [userId],
    )) as
      | Array<{
          status?: string;
          suspended_at?: string | Date | null;
          verified_contact?: boolean;
          current_contact?: string | null;
        }>
      | undefined;
    const existingUser = Array.isArray(existingUsers)
      ? existingUsers[0]
      : undefined;
    if (
      (existingUser?.status && existingUser.status !== 'active') ||
      (existingUser?.suspended_at !== undefined &&
        existingUser.suspended_at !== null)
    ) {
      fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
    }
    if (
      existingUser?.verified_contact === true &&
      typeof existingUser.current_contact === 'string' &&
      existingUser.current_contact.trim() &&
      !this.contactsMatch(channel, existingUser.current_contact, identifier)
    ) {
      this.failVerifiedContactConflict(channel);
    }

    const existingProviders = (await db.query(
      `SELECT contact_value, verified_at
         FROM public.user_auth_providers
        WHERE user_id = $1::uuid
          AND provider = '${provider}'
        FOR UPDATE`,
      [userId],
    )) as
      | Array<{
          contact_value?: string | null;
          verified_at?: string | Date | null;
        }>
      | undefined;
    const existingProvider = Array.isArray(existingProviders)
      ? existingProviders[0]
      : undefined;
    if (
      existingProvider?.verified_at !== undefined &&
      existingProvider.verified_at !== null &&
      typeof existingProvider.contact_value === 'string' &&
      existingProvider.contact_value.trim() &&
      !this.contactsMatch(channel, existingProvider.contact_value, identifier)
    ) {
      this.failVerifiedContactConflict(channel);
    }
  }

  private async ensureVerifiedChannelProvider(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    userId: string,
    channel: 'email' | 'phone',
    identifier: string,
    advisoryLockAlreadyHeld = false,
  ): Promise<void> {
    const column = channel === 'phone' ? 'phone' : 'email';
    const provider = channel === 'phone' ? 'phone' : 'email';
    await this.assertNoVerifiedChannelConflict(
      db,
      userId,
      channel,
      identifier,
      advisoryLockAlreadyHeld,
    );

    await db.query(
      `INSERT INTO public.users
         (id, ${column}, verified_contact, last_active_at, last_login_at)
       VALUES ($2::uuid, $1, true, clock_timestamp(), clock_timestamp())
       ON CONFLICT (id) DO UPDATE
         SET ${column} = CASE
               WHEN public.users.verified_contact = true
                AND public.users.${column} IS NOT NULL
                 THEN public.users.${column}
               ELSE EXCLUDED.${column}
             END,
             verified_contact = true,
             updated_at = now()`,
      [identifier, userId],
    );
    await db.query(
      `INSERT INTO public.user_auth_providers
         (user_id, provider, provider_subject, contact_value, verified_at, is_primary)
       VALUES (
         $1::uuid,
         '${provider}',
         $1::text,
         $2,
         now(),
         NOT EXISTS (SELECT 1 FROM public.user_auth_providers WHERE user_id = $1::uuid AND is_primary = true)
       )
       ON CONFLICT (user_id, provider) DO UPDATE
         SET contact_value = CASE
               WHEN public.user_auth_providers.verified_at IS NOT NULL
                AND public.user_auth_providers.contact_value IS NOT NULL
                 THEN public.user_auth_providers.contact_value
               ELSE EXCLUDED.contact_value
             END,
             provider_subject = CASE
               WHEN public.user_auth_providers.verified_at IS NOT NULL
                 THEN public.user_auth_providers.provider_subject
               ELSE EXCLUDED.provider_subject
             END,
             verified_at = COALESCE(public.user_auth_providers.verified_at, EXCLUDED.verified_at),
             updated_at = now()`,
      [userId, identifier],
    );
  }

  private async assertNoFallbackRecoveryConflict(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    account: {
      id: string;
      email?: string | null;
      phone?: string | null;
      email_confirmed_at?: string | null;
      phone_confirmed_at?: string | null;
      oauth_confirmed_at?: string | null;
      oauth_provider?: 'google' | 'facebook' | null;
      oauth_subject?: string | null;
    },
    channel: 'email' | 'phone',
    identifier: string,
    includeChannelProvider: boolean,
    advisoryLockAlreadyHeld = false,
  ): Promise<void> {
    const normalizedAccountEmail =
      typeof account.email === 'string' &&
      account.email.trim() &&
      !account.email.trim().toLowerCase().endsWith('@synthetic.mentor')
        ? account.email.trim().toLowerCase()
        : null;

    if (!advisoryLockAlreadyHeld) {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
        account.id,
      ]);
    }
    const existingRows = (await db.query(
      'SELECT status, suspended_at, verified_contact, email, phone FROM public.users WHERE id = $1::uuid FOR UPDATE',
      [account.id],
    )) as
      | Array<{
          status?: string;
          suspended_at?: string | Date | null;
          verified_contact?: boolean;
          email?: string | null;
          phone?: string | null;
        }>
      | undefined;
    const existingRow = Array.isArray(existingRows)
      ? existingRows[0]
      : undefined;
    if (
      (existingRow?.status && existingRow.status !== 'active') ||
      (existingRow?.suspended_at !== undefined &&
        existingRow.suspended_at !== null)
    ) {
      fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
    }
    if (existingRow?.verified_contact === true) {
      const existingContact =
        channel === 'phone' ? existingRow.phone : existingRow.email;
      if (
        typeof existingContact === 'string' &&
        existingContact.trim() &&
        !this.contactsMatch(channel, existingContact, identifier)
      ) {
        this.failVerifiedContactConflict(channel);
      }
    }

    if (account.oauth_provider) {
      const oauthEmail =
        channel === 'email'
          ? identifier
          : account.email_confirmed_at
            ? normalizedAccountEmail
            : null;
      const oauthContactChannel: 'email' | 'phone' | null = oauthEmail
        ? 'email'
        : null;
      const oauthContactValue = oauthEmail;

      const existingOAuthRows = (await db.query(
        `SELECT contact_value, verified_at
           FROM public.user_auth_providers
          WHERE user_id = $1::uuid
            AND provider = $2::public.auth_provider
          FOR UPDATE`,
        [account.id, account.oauth_provider],
      )) as
        | Array<{
            contact_value?: string | null;
            verified_at?: string | Date | null;
          }>
        | undefined;
      const existingOAuthRow = Array.isArray(existingOAuthRows)
        ? existingOAuthRows[0]
        : undefined;
      const existingOAuthContact =
        typeof existingOAuthRow?.contact_value === 'string'
          ? existingOAuthRow.contact_value.trim()
          : '';
      const existingOAuthIsEmail = existingOAuthContact.includes('@');
      const incomingOAuthIsEmail = oauthContactChannel === 'email';
      const comparableOAuthTypes =
        oauthContactChannel !== null &&
        (!existingOAuthContact ||
          existingOAuthIsEmail === incomingOAuthIsEmail);

      if (
        comparableOAuthTypes &&
        oauthContactChannel !== null &&
        oauthContactValue &&
        existingOAuthRow?.verified_at !== undefined &&
        existingOAuthRow.verified_at !== null &&
        existingOAuthContact &&
        !this.contactsMatch(
          oauthContactChannel,
          existingOAuthContact,
          oauthContactValue,
        )
      ) {
        this.failVerifiedContactConflict(oauthContactChannel);
      }
    }

    if (includeChannelProvider) {
      await this.assertNoVerifiedChannelConflict(
        db,
        account.id,
        channel,
        identifier,
        true,
      );
    }
  }

  private async bootstrapRecoveredAuthAccount(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    account: {
      id: string;
      email?: string | null;
      phone?: string | null;
      email_confirmed_at?: string | null;
      phone_confirmed_at?: string | null;
      oauth_confirmed_at?: string | null;
      oauth_provider?: 'google' | 'facebook' | null;
      oauth_subject?: string | null;
    },
    channel: 'email' | 'phone',
    identifier: string,
    includeChannelProvider: boolean,
    advisoryLockAlreadyHeld = false,
  ): Promise<void> {
    const normalizedAccountEmail =
      typeof account.email === 'string' &&
      account.email.trim() &&
      !account.email.trim().toLowerCase().endsWith('@synthetic.mentor')
        ? account.email.trim().toLowerCase()
        : null;
    const normalizedAccountPhone =
      this.normalizeRecoveryPhone(account.phone) || null;
    const resolvedEmail =
      channel === 'email'
        ? identifier
        : account.email_confirmed_at
          ? normalizedAccountEmail
          : null;
    const resolvedPhone =
      channel === 'phone'
        ? identifier
        : account.phone_confirmed_at
          ? normalizedAccountPhone
          : null;

    if (!advisoryLockAlreadyHeld) {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
        account.id,
      ]);
    }
    const existingRows = (await db.query(
      'SELECT status, suspended_at, verified_contact, email, phone FROM public.users WHERE id = $1::uuid FOR UPDATE',
      [account.id],
    )) as
      | Array<{
          status?: string;
          suspended_at?: string | Date | null;
          verified_contact?: boolean;
          email?: string | null;
          phone?: string | null;
        }>
      | undefined;
    const existingRow = Array.isArray(existingRows)
      ? existingRows[0]
      : undefined;
    if (
      (existingRow?.status && existingRow.status !== 'active') ||
      (existingRow?.suspended_at !== undefined &&
        existingRow.suspended_at !== null)
    ) {
      fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
    }
    if (existingRow?.verified_contact === true) {
      const existingContact =
        channel === 'phone' ? existingRow.phone : existingRow.email;
      if (
        typeof existingContact === 'string' &&
        existingContact.trim() &&
        !this.contactsMatch(channel, existingContact, identifier)
      ) {
        this.failVerifiedContactConflict(channel);
      }
    }
    await db.query(
      `INSERT INTO public.users(id, email, phone, verified_contact, last_active_at, last_login_at)
       VALUES($1::uuid, $2, $3, true, clock_timestamp(), clock_timestamp())
       ON CONFLICT(id) DO UPDATE SET
         email = CASE
           WHEN public.users.verified_contact = true AND public.users.email IS NOT NULL
             THEN public.users.email
           ELSE COALESCE(EXCLUDED.email, public.users.email)
         END,
         phone = CASE
           WHEN public.users.verified_contact = true AND public.users.phone IS NOT NULL
             THEN public.users.phone
           ELSE COALESCE(EXCLUDED.phone, public.users.phone)
         END,
         verified_contact = true,
         updated_at = now()`,
      [account.id, resolvedEmail, resolvedPhone],
    );
    if (account.oauth_provider) {
      const oauthEmail =
        channel === 'email'
          ? identifier
          : account.email_confirmed_at
            ? normalizedAccountEmail
            : null;
      const oauthContactChannel: 'email' | 'phone' | null = oauthEmail
        ? 'email'
        : null;
      const oauthContactValue = oauthEmail;

      const existingOAuthRows = (await db.query(
        `SELECT contact_value, verified_at
           FROM public.user_auth_providers
          WHERE user_id = $1::uuid
            AND provider = $2::public.auth_provider
          FOR UPDATE`,
        [account.id, account.oauth_provider],
      )) as
        | Array<{
            contact_value?: string | null;
            verified_at?: string | Date | null;
          }>
        | undefined;
      const existingOAuthRow = Array.isArray(existingOAuthRows)
        ? existingOAuthRows[0]
        : undefined;
      const existingOAuthContact =
        typeof existingOAuthRow?.contact_value === 'string'
          ? existingOAuthRow.contact_value.trim()
          : '';
      const existingOAuthIsEmail = existingOAuthContact.includes('@');
      const incomingOAuthIsEmail = oauthContactChannel === 'email';
      const comparableOAuthTypes =
        oauthContactChannel !== null &&
        (!existingOAuthContact ||
          existingOAuthIsEmail === incomingOAuthIsEmail);
      const effectiveOAuthContactValue = comparableOAuthTypes
        ? oauthContactValue
        : null;

      if (
        comparableOAuthTypes &&
        oauthContactChannel !== null &&
        oauthContactValue &&
        existingOAuthRow?.verified_at !== undefined &&
        existingOAuthRow.verified_at !== null &&
        existingOAuthContact &&
        !this.contactsMatch(
          oauthContactChannel,
          existingOAuthContact,
          oauthContactValue,
        )
      ) {
        this.failVerifiedContactConflict(oauthContactChannel);
      }

      const oauthProviderVerifiedAt = !comparableOAuthTypes
        ? null
        : (account.email_confirmed_at ??
          (channel === 'email' ? (account.oauth_confirmed_at ?? null) : null));

      await db.query(
        `INSERT INTO public.user_auth_providers
           (user_id, provider, provider_subject, contact_value, verified_at, is_primary)
         VALUES (
           $1::uuid,
           $2::public.auth_provider,
           $3::text,
           $4,
           $5::timestamptz,
           NOT EXISTS (SELECT 1 FROM public.user_auth_providers WHERE user_id = $1::uuid AND is_primary = true)
         )
         ON CONFLICT (user_id, provider) DO UPDATE
           SET contact_value = CASE
                 WHEN public.user_auth_providers.verified_at IS NOT NULL
                  AND public.user_auth_providers.contact_value IS NOT NULL
                   THEN public.user_auth_providers.contact_value
                 ELSE COALESCE(EXCLUDED.contact_value, public.user_auth_providers.contact_value)
               END,
               provider_subject = CASE
                 WHEN public.user_auth_providers.verified_at IS NOT NULL
                   THEN public.user_auth_providers.provider_subject
                 ELSE EXCLUDED.provider_subject
               END,
               verified_at = COALESCE(public.user_auth_providers.verified_at, EXCLUDED.verified_at),
               updated_at = now()`,
        [
          account.id,
          account.oauth_provider,
          account.oauth_subject || account.id,
          effectiveOAuthContactValue,
          oauthProviderVerifiedAt,
        ],
      );
    }
    if (includeChannelProvider) {
      await this.ensureVerifiedChannelProvider(
        db,
        account.id,
        channel,
        identifier,
        true,
      );
    }
    await db.query(
      'INSERT INTO public.user_profiles(user_id) VALUES($1::uuid) ON CONFLICT(user_id) DO NOTHING',
      [account.id],
    );
    await db.query(
      'INSERT INTO public.user_preferences(user_id) VALUES($1::uuid) ON CONFLICT(user_id) DO NOTHING',
      [account.id],
    );
  }

  private async updateGoTrueUserPassword(
    userId: string,
    newPassword: string,
    confirmChannel?: 'email' | 'phone',
    contactIdentifier?: string,
  ): Promise<void> {
    const supabaseUrl = this.config
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const serviceRoleKey =
      this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY') ||
      this.config.get<string>('SERVICE_ROLE_KEY');

    const payload: Record<string, unknown> = { password: newPassword };
    if (confirmChannel === 'email') {
      if (contactIdentifier) {
        payload.email = contactIdentifier;
      }
      payload.email_confirm = true;
    } else if (confirmChannel === 'phone') {
      if (contactIdentifier) {
        payload.phone = contactIdentifier;
      }
      payload.phone_confirm = true;
    }

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: {
          apikey: serviceRoleKey || '',
          Authorization: `Bearer ${serviceRoleKey || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'TimeoutError' ||
          /timeout|timed out/i.test(error.message))
      ) {
        fail(
          504,
          'PROVIDER_TIMEOUT',
          'Authentication provider timed out',
          [],
          true,
        );
      }
      fail(502, 'PROVIDER_ERROR', 'Authentication provider error', [], true);
    }

    if (!response.ok) {
      if (response.status === 422) {
        const errBody =
          typeof response.json === 'function'
            ? ((await response.json().catch(() => null)) as {
                error_code?: string;
                code?: string | number;
                msg?: string;
                message?: string;
              } | null)
            : null;
        const errCode =
          typeof errBody?.error_code === 'string'
            ? errBody.error_code.toLowerCase()
            : typeof errBody?.code === 'string'
              ? errBody.code.toLowerCase()
              : '';
        const rawMsg =
          typeof errBody?.msg === 'string' && errBody.msg.trim()
            ? errBody.msg.trim()
            : typeof errBody?.message === 'string' && errBody.message.trim()
              ? errBody.message.trim()
              : '';

        if (
          errCode === 'same_password' ||
          (!errCode &&
            /same password|different from (the )?old password/i.test(rawMsg))
        ) {
          const message =
            'New password must be different from your current password.';
          fail(422, 'PASSWORD_POLICY_FAILED', message, [
            {
              field: 'new_password',
              code: 'PASSWORD_POLICY_FAILED',
              message,
            },
          ]);
        }

        if (
          errCode === 'weak_password' ||
          (!errCode &&
            /password (?:is )?(?:known to be )?weak|weak password|easy to guess|password should be at least|password must (?:contain|be at least)/i.test(
              rawMsg,
            ))
        ) {
          const message =
            'Password does not meet security requirements. Choose a stronger password with a mix of letters, numbers, and symbols.';
          fail(422, 'PASSWORD_POLICY_FAILED', message, [
            {
              field: 'new_password',
              code: 'PASSWORD_POLICY_FAILED',
              message,
            },
          ]);
        }
      }

      fail(
        502,
        'PROVIDER_ERROR',
        `Authentication provider error: ${response.status}`,
        [],
        true,
      );
    }
  }

  private async revokeGoTrueUserSessions(
    userId: string,
    preserveSessionId?: string,
  ): Promise<void> {
    const configuredTimeout = Number(this.config.get('GOTRUE_TIMEOUT_MS'));
    const timeoutMs =
      Number.isFinite(configuredTimeout) && configuredTimeout > 0
        ? configuredTimeout
        : 5000;
    const safeTimeoutMs = Math.max(1, Math.trunc(timeoutMs));
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.database.transaction(
          null,
          async (qr) => {
            await qr.query(`SET LOCAL statement_timeout = ${safeTimeoutMs}`);
            await qr.query(`SET LOCAL lock_timeout = ${safeTimeoutMs}`);
            if (preserveSessionId) {
              await qr.query(
                `UPDATE auth.refresh_tokens
                    SET revoked = true,
                        updated_at = clock_timestamp()
                  WHERE user_id = $1::text
                    AND COALESCE(revoked, false) = false
                    AND session_id IS DISTINCT FROM $2::uuid`,
                [userId, preserveSessionId],
              );
              await qr.query(
                `DELETE FROM auth.sessions
                  WHERE user_id = $1::uuid
                    AND id IS DISTINCT FROM $2::uuid`,
                [userId, preserveSessionId],
              );
            } else {
              await qr.query(
                `UPDATE auth.refresh_tokens
                    SET revoked = true,
                        updated_at = clock_timestamp()
                  WHERE user_id = $1::text
                    AND COALESCE(revoked, false) = false`,
                [userId],
              );
              await qr.query(
                'DELETE FROM auth.sessions WHERE user_id = $1::uuid',
                [userId],
              );
            }
          },
          false,
          false,
          false,
        );
        return;
      } catch (error) {
        lastError = error;
      }
    }

    this.logger.error(
      `Failed to revoke GoTrue sessions for user ${userId}`,
      formatSanitizedErrorForLog(lastError),
    );

    const errorCode = (lastError as { code?: unknown })?.code;
    const isTimeoutError =
      (typeof errorCode === 'string' &&
        (errorCode === '57014' || errorCode === '55P03')) ||
      (lastError instanceof Error &&
        (lastError.name === 'AbortError' ||
          /statement timeout|lock timeout|query_canceled|timeout|timed out/i.test(
            lastError.message,
          )));

    if (isTimeoutError) {
      fail(
        504,
        'PROVIDER_TIMEOUT',
        'Password was updated and local sessions were revoked, but auth session revocation timed out. Please sign in with your new password.',
        [],
        false,
      );
    }

    fail(
      502,
      'PROVIDER_ERROR',
      'Password was updated and local sessions were revoked, but auth session revocation failed. Please sign in with your new password.',
      [],
      false,
    );
  }
}
