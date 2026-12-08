import { verify as cryptoVerify } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwksClient } from 'jwks-rsa';
import { DatabaseService } from '../../auth/services/database.service.js';
import type { AmrEntry } from '../../auth/interfaces/supabase-jwt-payload.interface.js';
import { fail } from '../../common/http.js';
import { sanitizeErrorNameForLog } from '../../common/redact.js';

export interface ReauthCredentials {
  password?: string;
  reauth_token?: string;
  ambient_access_token?: string;
}

const SYNTHETIC_EMAIL_DOMAINS = ['@synthetic.mentor', '@phone.invalid'];
const REAUTH_MAX_RECENCY_SECONDS = 300;
const REAUTH_CLOCK_SKEW_SECONDS = 60;
const UUID_V1_V5_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface VerifiedReauthJwtPayload {
  sub?: unknown;
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  iat?: unknown;
  session_id?: unknown;
  amr?: unknown;
}

function isNonSyntheticEmail(
  value: string | null | undefined,
): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return (
    normalized.length > 0 &&
    !SYNTHETIC_EMAIL_DOMAINS.some((domain) => normalized.endsWith(domain))
  );
}

/**
 * Service enforcing live re-authentication on account deletion (`EP-X01`).
 *
 * Verifies live user credentials (password against GoTrue `/auth/v1/token?grant_type=password`
 * or OAuth `reauth_token` against GoTrue `/auth/v1/user`) without mutating caller session cookies.
 * Rejects unauthenticated or mismatched credentials with canonical `401 REAUTH_REQUIRED`.
 */
@Injectable()
export class ReauthVerificationService {
  private readonly logger = new Logger(ReauthVerificationService.name);
  private jwksClient?: JwksClient;
  private jwksClientUri?: string;

  constructor(
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}

  private sanitizeErrorForLog(error: unknown): string {
    const errorName = sanitizeErrorNameForLog(error, 'UnknownError');
    const rawCode =
      typeof error === 'object' && error !== null
        ? ((error as { code?: unknown; driverError?: { code?: unknown } })
            .driverError?.code ?? (error as { code?: unknown }).code)
        : undefined;
    const safeCode =
      typeof rawCode === 'string' && /^[A-Z0-9_]{1,32}$/i.test(rawCode)
        ? rawCode
        : 'UNKNOWN';
    return `errorName=${errorName}, code=${safeCode}`;
  }

  private getJwksClient(supabaseUrl: string): JwksClient {
    const jwksUri =
      this.config.get<string>('SUPABASE_JWKS_URL') ||
      `${supabaseUrl}/auth/v1/.well-known/jwks.json`;
    if (!this.jwksClient || this.jwksClientUri !== jwksUri) {
      this.jwksClient = new JwksClient({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri,
      });
      this.jwksClientUri = jwksUri;
    }
    return this.jwksClient;
  }

  /**
   * Resolves the ES256 public key for the given JWT `kid` from Supabase JWKS.
   * Separated as a protected helper to allow deterministic cryptographic unit tests.
   */
  protected async getSigningPublicKey(
    supabaseUrl: string,
    kid: string,
  ): Promise<string> {
    const signingKey = await this.getJwksClient(supabaseUrl).getSigningKey(kid);
    return signingKey.getPublicKey();
  }

  private async verifyReauthJwtCryptographically(
    token: string,
    userId: string,
    supabaseUrl: string,
  ): Promise<void> {
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    let header: { alg?: unknown; kid?: unknown };
    let payload: VerifiedReauthJwtPayload;
    try {
      header = JSON.parse(
        Buffer.from(parts[0], 'base64url').toString('utf8'),
      ) as { alg?: unknown; kid?: unknown };
      payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as VerifiedReauthJwtPayload;
    } catch {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    if (
      header?.alg !== 'ES256' ||
      typeof header?.kid !== 'string' ||
      header.kid.trim().length === 0
    ) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    let publicKey: string;
    try {
      publicKey = await this.getSigningPublicKey(supabaseUrl, header.kid);
    } catch (error) {
      this.logger.error(
        `JWKS signing key lookup failed during re-authentication (${this.sanitizeErrorForLog(error)})`,
      );
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    const signatureValid = cryptoVerify(
      'sha256',
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(parts[2], 'base64url'),
    );
    if (!signatureValid) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const expectedIssuer = `${supabaseUrl}/auth/v1`;
    const audValid =
      payload.aud === 'authenticated' ||
      (Array.isArray(payload.aud) && payload.aud.includes('authenticated'));

    if (
      payload.iss !== expectedIssuer ||
      !audValid ||
      payload.sub !== userId ||
      typeof payload.session_id !== 'string' ||
      !UUID_V1_V5_PATTERN.test(payload.session_id) ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowSeconds
    ) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Invalid or expired re-authentication token',
      );
    }

    // Enforce fresh authentication window (<= 5 minutes) via verified iat + amr claims
    if (
      typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      nowSeconds - payload.iat > REAUTH_MAX_RECENCY_SECONDS ||
      payload.iat > nowSeconds + REAUTH_CLOCK_SKEW_SECONDS
    ) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Re-authentication token is stale; please re-authenticate',
      );
    }

    const amrEntries = Array.isArray(payload.amr)
      ? (payload.amr as AmrEntry[])
      : [];
    const hasFreshOAuthAmr = amrEntries.some(
      (entry) =>
        entry &&
        entry.method === 'oauth' &&
        typeof entry.timestamp === 'number' &&
        Number.isFinite(entry.timestamp) &&
        nowSeconds - entry.timestamp <= REAUTH_MAX_RECENCY_SECONDS &&
        entry.timestamp <= nowSeconds + REAUTH_CLOCK_SKEW_SECONDS,
    );
    if (!hasFreshOAuthAmr) {
      fail(401, 'REAUTH_REQUIRED', 'Fresh OAuth re-authentication is required');
    }
  }

  private async assertOAuthOnlyAccountForReauthToken(
    runner: { query: DatabaseService['query'] },
    userId: string,
  ): Promise<void> {
    let authRows: Array<{ has_password?: boolean }>;
    let providerRows: Array<{ provider?: string }>;
    try {
      authRows = await runner.query<Array<{ has_password?: boolean }>>(
        `SELECT (u.encrypted_password IS NOT NULL AND length(trim(u.encrypted_password)) > 0) AS has_password
           FROM auth.users u
          WHERE u.id = $1::uuid
            AND u.deleted_at IS NULL
          LIMIT 1`,
        [userId],
      );
      providerRows = await runner.query<Array<{ provider?: string }>>(
        `SELECT provider
           FROM public.user_auth_providers
          WHERE user_id = $1::uuid`,
        [userId],
      );
    } catch (error) {
      this.logger.error(
        `Account provider lookup for re-authentication failed (${this.sanitizeErrorForLog(error)})`,
      );
      fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
    }

    const authRow = Array.isArray(authRows) ? authRows[0] : undefined;
    const providers = Array.isArray(providerRows)
      ? providerRows.map((row) => row.provider).filter(Boolean)
      : [];

    const hasPassword =
      authRow?.has_password === true ||
      providers.includes('email') ||
      providers.includes('phone');
    if (hasPassword) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'Password verification is required for password-equipped accounts',
      );
    }

    const hasOAuthProvider = providers.some(
      (provider) => provider === 'google' || provider === 'facebook',
    );
    if (!hasOAuthProvider) {
      fail(
        401,
        'REAUTH_REQUIRED',
        'OAuth re-authentication is only permitted for OAuth-only accounts',
      );
    }
  }

  /**
   * Verifies live user credentials (password or OAuth `reauth_token`) against GoTrue / identity provider.
   * Throws `401 REAUTH_REQUIRED` on missing credentials, mismatch, or invalid provider credentials.
   *
   * @param userId - Application user UUID (`public.users.id`).
   * @param credentials - Supplied `password` or `reauth_token`.
   * @param db - Optional active database transaction runner.
   */
  async verifyReauthentication(
    userId: string,
    credentials: ReauthCredentials,
    db?: { query: DatabaseService['query'] },
  ): Promise<void> {
    const { password, reauth_token } = credentials;

    if (!password && !reauth_token) {
      fail(401, 'REAUTH_REQUIRED', 'Re-authentication is required');
    }

    const runner = db ?? this.database;
    const rawSupabaseUrl =
      this.config.get<string>('SUPABASE_URL') ?? 'http://127.0.0.1:56321';
    const supabaseUrl = rawSupabaseUrl.replace(/\/$/, '');
    const anonKey =
      this.config.get<string>('SUPABASE_ANON_KEY') ?? 'test-anon-key';

    if (password) {
      // 1. Password re-authentication: retrieve primary email or phone for user
      const userRows = await runner.query<
        Array<{ email: string | null; phone: string | null }>
      >(
        `SELECT email, phone
           FROM public.users
          WHERE id = $1::uuid
          LIMIT 1`,
        [userId],
      );

      const user = Array.isArray(userRows) ? userRows[0] : undefined;
      let channel: 'email' | 'phone' | undefined;
      let identifier: string | undefined;

      if (isNonSyntheticEmail(user?.email)) {
        channel = 'email';
        identifier = user.email.trim();
      } else if (
        typeof user?.phone === 'string' &&
        user.phone.trim().length > 0
      ) {
        channel = 'phone';
        identifier = user.phone.trim();
      } else {
        // Fallback: check user_auth_providers for non-synthetic email or phone
        const providerRows = await runner.query<
          Array<{ provider: string; contact_value: string | null }>
        >(
          `SELECT provider, contact_value
             FROM public.user_auth_providers
            WHERE user_id = $1::uuid
              AND provider IN ('email', 'phone')
            ORDER BY is_primary DESC, linked_at ASC
            LIMIT 5`,
          [userId],
        );
        const providerRow = Array.isArray(providerRows)
          ? providerRows.find(
              (row) =>
                (row.provider === 'email' &&
                  isNonSyntheticEmail(row.contact_value)) ||
                (row.provider === 'phone' &&
                  typeof row.contact_value === 'string' &&
                  row.contact_value.trim().length > 0),
            )
          : undefined;
        if (
          providerRow?.contact_value &&
          (providerRow.provider === 'email' || providerRow.provider === 'phone')
        ) {
          channel = providerRow.provider;
          identifier = providerRow.contact_value.trim();
        }
      }

      if (!channel || !identifier) {
        fail(
          401,
          'REAUTH_REQUIRED',
          'Account does not have a password configured; re-authenticate with reauth_token',
        );
      }

      let response: Response;
      try {
        response = await fetch(
          `${supabaseUrl}/auth/v1/token?grant_type=password`,
          {
            method: 'POST',
            headers: {
              apikey: anonKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              [channel]: identifier,
              password,
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
      } catch (error) {
        this.logger.error(
          `GoTrue password verification unreachable (${this.sanitizeErrorForLog(error)})`,
        );
        fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
      }

      if (!response.ok) {
        const errorBody = (
          typeof response.json === 'function'
            ? await response.json().catch(() => null)
            : null
        ) as { code?: string | number; error_code?: string } | null;

        // When GoTrue SMS/Twilio is disabled (local/TextBee OTP setups), fall back
        // to bcrypt comparison against auth.users just like AuthService.loginPhoneWhenProviderDisabled.
        const isPhoneProviderDisabled =
          channel === 'phone' &&
          (response.status === 400 || response.status === 422) &&
          (errorBody?.error_code === 'phone_provider_disabled' ||
            errorBody?.code === 'phone_provider_disabled');

        if (isPhoneProviderDisabled) {
          await this.verifyPhonePasswordFromDatabase(runner, userId, password);
          return;
        }

        if (
          response.status === 400 ||
          response.status === 401 ||
          (response.status === 422 && channel === 'phone')
        ) {
          fail(
            401,
            'REAUTH_REQUIRED',
            'Invalid credentials for re-authentication',
          );
        }

        fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
      }

      const body = (await response.json().catch(() => null)) as {
        user?: { id?: string };
      } | null;

      if (body?.user?.id !== userId) {
        fail(
          401,
          'REAUTH_REQUIRED',
          'Invalid credentials for re-authentication',
        );
      }

      return;
    }

    if (reauth_token) {
      const normalizedReauthToken = reauth_token.trim();
      const normalizedAmbientToken = credentials.ambient_access_token?.trim();
      if (
        normalizedAmbientToken &&
        normalizedReauthToken === normalizedAmbientToken
      ) {
        fail(
          401,
          'REAUTH_REQUIRED',
          'Ambient session token cannot be reused as re-authentication token',
        );
      }

      // 2a. Enforce OAuth-only account policy (C05: password accounts must verify password)
      await this.assertOAuthOnlyAccountForReauthToken(runner, userId);

      // 2b. Cryptographic ES256/JWKS + claims + 5-minute freshness (iat & oauth amr) verification
      await this.verifyReauthJwtCryptographically(
        normalizedReauthToken,
        userId,
        supabaseUrl,
      );

      // 2c. Live GoTrue verification (ensures token/session is not revoked upstream)
      let response: Response;
      try {
        response = await fetch(`${supabaseUrl}/auth/v1/user`, {
          method: 'GET',
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${normalizedReauthToken}`,
          },
          signal: AbortSignal.timeout(10000),
        });
      } catch (error) {
        this.logger.error(
          `GoTrue token verification unreachable (${this.sanitizeErrorForLog(error)})`,
        );
        fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
      }

      if (response.status === 401 || response.status === 403) {
        fail(
          401,
          'REAUTH_REQUIRED',
          'Invalid or expired re-authentication token',
        );
      }

      if (!response.ok) {
        fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
      }

      const body = (await response.json().catch(() => null)) as {
        id?: string;
      } | null;

      if (body?.id !== userId) {
        fail(
          401,
          'REAUTH_REQUIRED',
          'Invalid or expired re-authentication token',
        );
      }

      return;
    }
  }

  /**
   * Verifies a phone-registered user's password directly against `auth.users` when
   * GoTrue SMS password logins are disabled (`phone_provider_disabled`).
   */
  private async verifyPhonePasswordFromDatabase(
    runner: { query: DatabaseService['query'] },
    userId: string,
    password: string,
  ): Promise<void> {
    let rows: Array<{
      id: string;
      phone_confirmed_at: string | Date | null;
      password_matches: boolean;
    }>;

    try {
      rows = await runner.query<
        Array<{
          id: string;
          phone_confirmed_at: string | Date | null;
          password_matches: boolean;
        }>
      >(
        `SELECT u.id,
                u.phone_confirmed_at,
                CASE
                  WHEN u.encrypted_password IS NOT NULL
                   AND u.encrypted_password LIKE '$2%'
                  THEN (u.encrypted_password = extensions.crypt($2, u.encrypted_password))
                  ELSE false
                END AS password_matches
           FROM auth.users u
          WHERE u.id = $1::uuid
            AND u.deleted_at IS NULL
          LIMIT 1`,
        [userId, password],
      );
    } catch (error) {
      this.logger.error(
        `Database fallback for phone password re-authentication failed (${this.sanitizeErrorForLog(error)})`,
      );
      fail(503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
    }

    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row || !row.phone_confirmed_at || row.password_matches !== true) {
      fail(401, 'REAUTH_REQUIRED', 'Invalid credentials for re-authentication');
    }
  }
}
