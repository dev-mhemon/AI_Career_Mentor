import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../auth/services/database.service.js';
import { fail } from '../../common/http.js';
import {
  assertNonProductionEnvironmentForSyntheticLive,
  isReservedSyntheticEmailDomain,
  readAiGatewayConfiguration,
  type AiGatewayConfiguration,
} from '../../config.js';
import type { AIRequestDTO } from '../ai.types.js';

interface SyntheticBoundaryUserRow {
  id: string;
  email: string | null;
  phone: string | null;
  status: string;
  has_disallowed_provider?: boolean | null;
}

const PROHIBITED_PERSONAL_CONTEXT_KEYS: ReadonlySet<string> = new Set([
  'email',
  'phone',
  'phonenumber',
  'mobile',
  'nid',
  'nationalid',
  'password',
  'passcode',
  'otp',
  'secret',
  'clientsecret',
  'apikey',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'sessiontoken',
  'bearertoken',
  'privatekey',
  'authorization',
  'authheader',
  'fullname',
  'realname',
  'homeaddress',
  'streetaddress',
  'dateofbirth',
  'dob',
]);

const EMAIL_SCAN_PATTERN = /[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const BD_PHONE_SCAN_PATTERN = /(?:\+?880|0)1[3-9]\d{8}\b/;
const INTL_PHONE_SCAN_PATTERN =
  /(?<!\d)\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5}(?!\d)/;
const NID_SCAN_PATTERN = /\b(?:\d{10}|\d{13}|\d{17})\b/;
const SECRET_TOKEN_SCAN_PATTERN =
  /\bBearer\s+[A-Za-z0-9._~+/=-]+|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|sb_secret_[A-Za-z0-9_-]{8,})\b/i;
const URL_CREDENTIAL_SCAN_PATTERN =
  /https?:\/\/[^/\s@]+@|[?&](?:token|access_token|refresh_token|api_key|apikey|secret|client_secret|password|key|auth|signature|sig)=[^&\s#]+/i;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isRuntimeEnvironmentAllowedForSyntheticLive(): boolean {
  try {
    assertNonProductionEnvironmentForSyntheticLive(process.env);
    return true;
  } catch {
    return false;
  }
}

function containsProhibitedPersonalString(value: string): boolean {
  if (
    BD_PHONE_SCAN_PATTERN.test(value) ||
    INTL_PHONE_SCAN_PATTERN.test(value) ||
    NID_SCAN_PATTERN.test(value) ||
    SECRET_TOKEN_SCAN_PATTERN.test(value) ||
    URL_CREDENTIAL_SCAN_PATTERN.test(value)
  ) {
    return true;
  }

  for (const match of value.matchAll(EMAIL_SCAN_PATTERN)) {
    const domain = match[1]?.toLowerCase() ?? '';
    if (!isReservedSyntheticEmailDomain(domain)) {
      return true;
    }
  }
  return false;
}

function containsProhibitedPersonalData(value: unknown, depth = 0): boolean {
  // Fail closed when payloads exceed the supported inspection depth (SEC-04).
  if (depth > 8) {
    return true;
  }
  if (typeof value === 'string') {
    return containsProhibitedPersonalString(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) =>
      containsProhibitedPersonalData(item, depth + 1),
    );
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PROHIBITED_PERSONAL_CONTEXT_KEYS.has(normalizeKey(k))) {
        return true;
      }
      if (containsProhibitedPersonalData(v, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

function extractEmailDomain(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(atIndex + 1);
}

/**
 * Enforces the server-controlled synthetic-account and data boundary when
 * `AI_EXECUTION_MODE=synthetic_live` (`C08` §18.1).
 *
 * Security invariants:
 * - Never trusts client-supplied synthetic flags or user identifiers as proof of synthetic status.
 * - Verifies `user_id` strictly against `public.users` in PostgreSQL: account must exist,
 *   must have `phone IS NULL`, must have an email on a server-approved reserved non-routable
 *   synthetic domain (`.local`, `.invalid`, `.test`, `.example`), and must satisfy any
 *   server-configured `AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS` allowlist.
 * - Rejects personal/real-user context fields, non-reserved email addresses, phone numbers,
 *   NIDs, and credentials before any request can reach an external AI provider.
 */
@Injectable()
export class SyntheticLiveBoundaryService {
  private readonly gatewayConfig: AiGatewayConfiguration;
  private readonly allowedEmailDomains: ReadonlySet<string>;
  private readonly allowedUserIds: ReadonlySet<string>;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
  ) {
    this.gatewayConfig = readAiGatewayConfiguration(
      configService ?? process.env,
    );
    this.allowedEmailDomains = new Set(
      this.gatewayConfig.syntheticLiveAllowedEmailDomains,
    );
    this.allowedUserIds = new Set(
      this.gatewayConfig.syntheticLiveAllowedUserIds,
    );
  }

  private async runRead<T>(
    operation: (db: { query: DatabaseService['query'] }) => Promise<T>,
  ): Promise<T> {
    if (typeof this.database.transaction === 'function') {
      return this.database.transaction(
        null,
        (db) => operation(db),
        false,
        false,
        true,
      );
    }
    return operation(this.database);
  }

  /**
   * Verifies that the server is legitimately running in approved non-production `synthetic_live`
   * mode, that `userId` belongs to a server-verified synthetic account in `public.users`, and
   * that neither `request.context` nor `request.untrusted_inputs` contains real-user personal data.
   */
  async assertSyntheticLiveEligible(
    userId: string,
    request: AIRequestDTO,
  ): Promise<void> {
    if (
      this.gatewayConfig.executionMode !== 'synthetic_live' ||
      !this.gatewayConfig.syntheticLiveApproved ||
      !isRuntimeEnvironmentAllowedForSyntheticLive()
    ) {
      fail(
        503,
        'AI_SERVICE_ERROR',
        'AI service encountered an error. Please try again later.',
      );
    }

    const normalizedUserId = userId.trim().toLowerCase();
    if (
      this.allowedUserIds.size > 0 &&
      !this.allowedUserIds.has(normalizedUserId)
    ) {
      fail(
        403,
        'FORBIDDEN',
        'AI synthetic_live execution is restricted to server-verified synthetic accounts',
      );
    }

    const rows = await this.runRead((db) =>
      db.query<SyntheticBoundaryUserRow[]>(
        `SELECT u.id,
                u.email::text AS email,
                u.phone,
                u.status::text AS status,
                EXISTS (
                  SELECT 1
                    FROM public.user_auth_providers p
                   WHERE p.user_id = u.id
                     AND p.provider IN ('phone', 'google', 'facebook')
                ) AS has_disallowed_provider
           FROM public.users u
          WHERE u.id = $1
          LIMIT 1`,
        [normalizedUserId],
      ),
    );

    const account = Array.isArray(rows) ? rows[0] : undefined;
    if (!account) {
      fail(
        403,
        'FORBIDDEN',
        'AI synthetic_live execution is restricted to server-verified synthetic accounts',
      );
    }

    // Only active synthetic accounts are eligible (SEC-03).
    if (account.status !== 'active') {
      fail(
        403,
        'FORBIDDEN',
        'AI synthetic_live execution is restricted to server-verified synthetic accounts',
      );
    }

    // Any account carrying a personal phone number or linked phone/OAuth provider fails closed (SEC-03).
    if (
      (typeof account.phone === 'string' && account.phone.trim().length > 0) ||
      account.has_disallowed_provider === true
    ) {
      fail(
        403,
        'FORBIDDEN',
        'AI synthetic_live execution is restricted to server-verified synthetic accounts',
      );
    }

    const emailDomain =
      typeof account.email === 'string'
        ? extractEmailDomain(account.email)
        : null;
    if (
      !emailDomain ||
      !isReservedSyntheticEmailDomain(emailDomain) ||
      !this.allowedEmailDomains.has(emailDomain)
    ) {
      fail(
        403,
        'FORBIDDEN',
        'AI synthetic_live execution is restricted to server-verified synthetic accounts',
      );
    }

    if (
      containsProhibitedPersonalData(request.context) ||
      (Array.isArray(request.untrusted_inputs) &&
        request.untrusted_inputs.some(
          (entry) =>
            typeof entry === 'string' &&
            containsProhibitedPersonalString(entry),
        ))
    ) {
      fail(
        403,
        'FORBIDDEN',
        'Real-user or personal data is prohibited in synthetic_live mode',
      );
    }
  }
}
