import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { createClient } from 'redis';
import { fail } from '../../common/http.js';
import type { AbuseConfiguration } from './config.js';
import {
  sendScript,
  issueScript,
  challengeScript,
  loginScript,
  ipQuotaScript,
  policyGuard,
  captureContactKeysScript,
  clearCapturedKeysScript,
} from './scripts.js';

export const AUTH_ABUSE_CONFIGURATION = Symbol('AUTH_ABUSE_CONFIGURATION');
type ScriptResult = [number, number, string?];
type AuthRedisClient = ReturnType<
  typeof createClient<
    Record<string, never>,
    Record<string, never>,
    Record<string, never>,
    2
  >
>;
const SAFE_REDIS_ERROR_PREFIXES = new Set([
  'ERR',
  'CROSSSLOT',
  'NOAUTH',
  'WRONGPASS',
  'NOPERM',
  'WRONGTYPE',
  'NOSCRIPT',
  'READONLY',
  'CLUSTERDOWN',
  'LOADING',
  'BUSY',
  'OOM',
  'MOVED',
  'ASK',
  'TRYAGAIN',
  'EXECABORT',
  'UNBLOCKED',
  'MISCONF',
  'MASTERDOWN',
  'MAXCLIENTS',
]);
export interface Contact {
  channel: 'email' | 'phone';
  /** Validated, lower-cased email or normalized +880 phone, supplied by the caller. */
  identifier: string;
}

export interface ContactAbuseSnapshotEntry {
  key: string;
  kind: 'string' | 'hash';
  value: string;
  pexpiretime: number;
}

export interface ContactAbuseSnapshot {
  entries: ContactAbuseSnapshotEntry[];
}

@Injectable()
export class AuthAbuseControl implements OnModuleDestroy {
  private readonly logger = new Logger(AuthAbuseControl.name);
  private client?: AuthRedisClient;
  private connecting?: Promise<unknown>;
  private stopped = false;

  constructor(
    @Inject(AUTH_ABUSE_CONFIGURATION)
    private readonly configuration: AbuseConfiguration | undefined,
  ) {}

  private unavailable(
    seconds = this.configuration?.policy.AUTH_REDIS_RETRY_SECONDS ?? 5,
  ): never {
    fail(
      503,
      'SERVICE_UNAVAILABLE',
      'Authentication temporarily unavailable',
      [],
      true,
      seconds,
    );
  }

  private digest(kind: string, value: unknown): string {
    if (!this.configuration) this.unavailable();
    return createHmac('sha256', this.configuration.secret)
      .update(JSON.stringify([kind, value]))
      .digest('hex');
  }

  private contactKey(contact: Contact): string {
    if (
      !['email', 'phone'].includes(contact.channel) ||
      !contact.identifier ||
      contact.identifier !== contact.identifier.trim() ||
      (contact.channel === 'email' &&
        contact.identifier !== contact.identifier.toLowerCase()) ||
      (contact.channel === 'phone' &&
        !/^\+8801[3-9][0-9]{8}$/.test(contact.identifier))
    )
      throw new Error('Auth abuse control requires a normalized contact');
    return this.digest('contact', [contact.channel, contact.identifier]);
  }

  private ipKey(ip: string): string {
    if (!isIP(ip) || ip.includes('%'))
      throw new Error('Auth abuse control requires a validated client IP');
    let canonical =
      isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname.slice(1, -1) : ip;
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
    if (mapped) {
      const bytes = mapped.slice(1).map((part) => parseInt(part, 16));
      canonical = [
        bytes[0] >> 8,
        bytes[0] & 255,
        bytes[1] >> 8,
        bytes[1] & 255,
      ].join('.');
    }
    return this.digest('ip', canonical);
  }

  private extractSafeRedisErrorCode(error: unknown): string {
    const inspectCode = (candidate: unknown): string | undefined => {
      if (!candidate || typeof candidate !== 'object') return undefined;
      const rawCode = (candidate as { code?: unknown }).code;
      if (
        typeof rawCode === 'string' &&
        /^(?:E[A-Z0-9_]{2,31}|ERR_[A-Z0-9_]{2,40})$/.test(rawCode)
      ) {
        return rawCode;
      }
      return undefined;
    };

    const directCode = inspectCode(error);
    if (directCode) return directCode;

    if (error && typeof error === 'object') {
      const causeCode = inspectCode((error as { cause?: unknown }).cause);
      if (causeCode) return causeCode;

      const subErrors = (error as { errors?: unknown }).errors;
      if (Array.isArray(subErrors)) {
        for (const sub of subErrors) {
          const subCode = inspectCode(sub);
          if (subCode) return subCode;
        }
      }
    }

    if (error instanceof Error && typeof error.message === 'string') {
      if (error.message === 'Auth Redis deadline exceeded') {
        return 'DEADLINE_EXCEEDED';
      }
      const prefix = /^([A-Z]{2,24})(?:\s|:|$)/.exec(error.message.trim())?.[1];
      if (prefix && SAFE_REDIS_ERROR_PREFIXES.has(prefix)) {
        return prefix;
      }
    }

    return 'UNKNOWN';
  }

  private logRedisFailure(
    operation: 'connect' | 'evaluate',
    error: unknown,
  ): void {
    const rawName =
      error instanceof Error
        ? error.name
        : error && typeof error === 'object' && 'name' in error
          ? (error as { name?: unknown }).name
          : undefined;
    const errorName =
      typeof rawName === 'string' &&
      /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(rawName)
        ? rawName
        : 'UnknownError';
    const code = this.extractSafeRedisErrorCode(error);
    this.logger.warn(
      `Auth Redis ${operation} failed (errorName=${errorName}, code=${code})`,
    );
  }

  private retireClient(target?: AuthRedisClient): void {
    const active = target ?? this.client;
    if (!target || this.client === target) {
      this.client = undefined;
      this.connecting = undefined;
    }
    if (active) {
      try {
        if (active.isOpen) {
          active.destroy();
        }
      } catch {
        // Ignore cleanup errors on retired client instances.
      }
    }
  }

  private async getConnectedClient(): Promise<AuthRedisClient> {
    if (!this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    let client: AuthRedisClient | undefined;
    try {
      if (!this.client) {
        this.client = createClient({
          url: this.configuration.url,
          RESP: 2,
          maintNotifications: 'disabled',
          disableOfflineQueue: true,
          socket: { connectTimeout: timeout, reconnectStrategy: false },
        });
        // Error events may contain credentials or connection details. Never log their payload.
        this.client.on('error', () => undefined);
      }
      client = this.client;
      if (!client.isReady) {
        if (!this.connecting) {
          const pending = client.connect().finally(() => {
            if (this.connecting === pending) {
              this.connecting = undefined;
            }
          });
          this.connecting = pending;
        }
        await this.withDeadline(this.connecting, timeout);
      }
      if (this.client !== client || !client.isReady) {
        throw new Error('Auth Redis client was retired before becoming ready');
      }
      return client;
    } catch (error) {
      this.logRedisFailure('connect', error);
      this.retireClient(client);
      this.unavailable();
    }
  }

  private async evaluate(
    script: string,
    keys: string[],
    args: (string | number)[],
  ): Promise<ScriptResult> {
    if (!this.configuration || this.stopped) this.unavailable();
    const policy = this.configuration.policy;
    const timeout = policy.AUTH_REDIS_TIMEOUT_MS;
    const policyEntries = Object.entries(policy).filter(
      ([name]) => !name.startsWith('AUTH_REDIS_'),
    );
    const fingerprint = this.digest('policy', policyEntries);
    const lifetime =
      Math.max(
        policy.AUTH_OTP_TTL_SECONDS,
        policy.AUTH_RESEND_COOLDOWN_SECONDS,
        policy.AUTH_SEND_WINDOW_SECONDS,
        policy.AUTH_LOGIN_WINDOW_SECONDS,
        policy.AUTH_LOGIN_LOCKOUT_SECONDS,
      ) * 1000;
    const policyKey = `auth:v1:policy:${this.digest('policy-namespace', 'v1')}`;
    try {
      const client = await this.getConnectedClient();
      return (await this.withDeadline(
        client.withCommandOptions({ timeout }).eval(policyGuard + script, {
          keys: [...keys, policyKey],
          arguments: [fingerprint, String(lifetime), ...args.map(String)],
        }),
        timeout,
      )) as ScriptResult;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logRedisFailure('evaluate', error);
      // An ambiguous command is never replayed here. It may already have changed state.
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  /** The driver's queue timeout ends on socket write; this also bounds reply/handshake waits. */
  private async withDeadline<T>(
    operation: Promise<T>,
    milliseconds: number,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Auth Redis deadline exceeded')),
            milliseconds,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private check([code, milliseconds]: ScriptResult): void {
    const retry = Math.max(1, Math.ceil(milliseconds / 1000));
    switch (code) {
      case 0:
        return;
      case 1:
        return fail(
          429,
          'RESEND_COOLDOWN_ACTIVE',
          'Wait before requesting another code',
          [],
          true,
          retry,
        );
      case 2:
        return fail(
          429,
          'OTP_LIMIT_EXCEEDED',
          'Verification send limit reached',
          [],
          true,
          retry,
        );
      case 3:
        return fail(
          410,
          'VERIFICATION_CODE_EXPIRED',
          'Verification challenge expired',
        );
      case 4:
        return fail(
          409,
          'ALREADY_VERIFIED',
          'Verification challenge already consumed',
        );
      case 5:
        return fail(
          429,
          'VERIFICATION_ATTEMPTS_EXCEEDED',
          'Verification attempt limit reached',
          [],
          true,
          retry,
        );
      case 6:
        return this.unavailable(retry);
      case 7:
        return fail(
          422,
          'VERIFICATION_CODE_INVALID',
          'Verification code is invalid',
        );
      case 8:
        return fail(
          423,
          'ACCOUNT_LOCKED',
          'Login temporarily locked',
          [],
          true,
          retry,
        );
      case 9:
        return fail(
          401,
          'INVALID_CREDENTIALS',
          'Invalid credentials. Please try again.',
        );
      case 10:
        return fail(
          429,
          'RATE_LIMITED',
          'Too many login attempts. Please wait and try again.',
          [],
          true,
          retry,
        );
      default:
        return this.unavailable();
    }
  }

  /** Enforce an atomic per-IP request budget before running database account lookups. */
  async enforceIpQuota(
    scope:
      | 'forgot-password'
      | 'login'
      | 'register'
      | 'refresh'
      | 'verify-email'
      | 'verify-phone'
      | 'verify-otp'
      | 'reset-password',
    ip: string,
  ): Promise<void> {
    if (!this.configuration) this.unavailable();
    const address = this.ipKey(ip);
    const p = this.configuration.policy;
    const isForgotPassword = scope === 'forgot-password';
    const isRegister = scope === 'register';
    const isTightLimit =
      isForgotPassword || isRegister || scope === 'reset-password';
    const keys = isForgotPassword
      ? [`auth:v1:ip:forgot-password:${address}`, `auth:v1:send:ip:${address}`]
      : [`auth:v1:ip:${scope}:${address}`];
    const limit = isTightLimit
      ? p.AUTH_SEND_IP_LIMIT
      : p.AUTH_SEND_IP_LIMIT * 2;
    const windowMs = isTightLimit
      ? p.AUTH_SEND_WINDOW_SECONDS * 1000
      : p.AUTH_LOGIN_WINDOW_SECONDS * 1000;
    const rejectionCode = isForgotPassword || isRegister ? 2 : 10;
    this.check(
      await this.evaluate(ipQuotaScript, keys, [
        limit,
        windowMs,
        rejectionCode,
        keys.length,
      ]),
    );
  }

  private sendKeyScope(purpose?: string): string {
    if (!purpose) return '';
    const normalized = purpose.trim();
    if (!/^[a-z0-9_-]+$/i.test(normalized)) {
      throw new Error('Invalid abuse-control send purpose');
    }
    return `${normalized}:`;
  }

  /** Reserve before provider delivery, including unknown contacts. Delivery failure does not refund quota. */
  async reserveSend(
    contact: Contact,
    ip: string,
    options?: { ipOnly?: boolean; purpose?: string },
  ): Promise<{ retryAfterSeconds: number }> {
    const id = this.contactKey(contact);
    const scope = this.sendKeyScope(options?.purpose);
    const address = this.ipKey(ip);
    if (!this.configuration) this.unavailable();
    const p = this.configuration.policy;
    const args: (string | number)[] = [
      p.AUTH_RESEND_COOLDOWN_SECONDS * 1000,
      p.AUTH_SEND_CONTACT_LIMIT,
      p.AUTH_SEND_IP_LIMIT,
      p.AUTH_SEND_WINDOW_SECONDS * 1000,
    ];
    if (options?.ipOnly) {
      args.push(1);
    }
    const result = await this.evaluate(
      sendScript,
      [
        `auth:v1:send:cooldown:${scope}${id}`,
        `auth:v1:send:contact:${scope}${id}`,
        `auth:v1:send:ip:${address}`,
      ],
      args,
    );
    this.check(result);
    return { retryAfterSeconds: Math.ceil(result[1] / 1000) };
  }

  /** Best-effort cleanup of per-contact send cooldown when a verification or reset flow completes. */
  async clearSendCooldown(contact: Contact, purpose?: string): Promise<void> {
    if (!this.configuration || this.stopped) return;
    let key: string;
    try {
      const trimmed =
        typeof contact.identifier === 'string' ? contact.identifier.trim() : '';
      if (!trimmed) return;
      const canonical: Contact =
        contact.channel === 'email'
          ? { channel: 'email', identifier: trimmed.toLowerCase() }
          : {
              channel: 'phone',
              identifier: trimmed.startsWith('+') ? trimmed : `+${trimmed}`,
            };
      key = `auth:v1:send:cooldown:${this.sendKeyScope(purpose)}${this.contactKey(canonical)}`;
    } catch {
      return;
    }
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).del(key),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /** Store only an opaque generation and attempt state, never the OTP or its digest. */
  async issueChallenge(
    contact: Contact,
    providerValiditySeconds?: number,
    purpose?: string,
  ): Promise<{ expiresInSeconds: number }> {
    if (!this.configuration) this.unavailable();
    const validity =
      providerValiditySeconds ?? this.configuration.policy.AUTH_OTP_TTL_SECONDS;
    if (!Number.isSafeInteger(validity) || validity <= 0)
      throw new Error('Invalid provider challenge validity');
    const ttl = Math.min(
      validity,
      this.configuration.policy.AUTH_OTP_TTL_SECONDS,
    );
    const generation = randomUUID();
    const challengeKey = purpose
      ? `auth:v1:challenge:${purpose}:${this.contactKey(contact)}`
      : `auth:v1:challenge:${this.contactKey(contact)}`;
    this.check(
      await this.evaluate(
        issueScript,
        [challengeKey],
        [generation, ttl * 1000],
      ),
    );
    return { expiresInSeconds: ttl };
  }

  isReady(): boolean {
    return Boolean(this.configuration && !this.stopped);
  }

  async setOtpSecret(
    userId: string,
    digestHex: string,
    ttlSeconds = 600,
    purpose?: string,
  ): Promise<void> {
    if (!this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = purpose
      ? `auth:v1:otp:secret:${purpose}:${userId}`
      : `auth:v1:otp:secret:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).set(key, digestHex, {
          EX: ttlSeconds,
        }),
        timeout,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  async getOtpSecret(userId: string, purpose?: string): Promise<string | null> {
    if (!this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = purpose
      ? `auth:v1:otp:secret:${purpose}:${userId}`
      : `auth:v1:otp:secret:${userId}`;
    try {
      const client = await this.getConnectedClient();
      const val = await this.withDeadline(
        client.withCommandOptions({ timeout }).get(key),
        timeout,
      );
      return val ?? null;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  async deleteOtpSecret(userId: string, purpose?: string): Promise<void> {
    if (!this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = purpose
      ? `auth:v1:otp:secret:${purpose}:${userId}`
      : `auth:v1:otp:secret:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).del(key),
        timeout,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  /**
   * Acquires a short-lived Redis per-user mutation fence so external GoTrue writes
   * (such as password reset) coordinate with concurrent contact/account updates
   * without holding PostgreSQL row locks across outbound HTTP calls.
   *
   * Fails closed with retryable `503 SERVICE_UNAVAILABLE` if Redis is unavailable
   * or errors during acquisition, returns `409 CONCURRENT_ACCOUNT_UPDATE` on confirmed
   * contention, and returns an ownership token ONLY after confirmed `SET NX` success.
   */
  async acquireUserMutationFence(
    userId: string,
    ttlMs = 15_000,
  ): Promise<string> {
    if (!this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:user-mutation-lock:${userId}`;
    const token = randomUUID();
    const safeTtl = Math.max(1000, Math.trunc(ttlMs));
    try {
      const client = await this.getConnectedClient();
      for (let attempt = 0; attempt < 3; attempt++) {
        const acquired = await this.withDeadline(
          client.withCommandOptions({ timeout }).set(key, token, {
            NX: true,
            PX: safeTtl,
          }),
          timeout,
        );
        if (acquired === 'OK') {
          return token;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
      }
      fail(
        409,
        'CONCURRENT_ACCOUNT_UPDATE',
        'Another account security update is already in progress. Please try again shortly.',
        [],
        true,
        2,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  /**
   * Extends the per-user mutation fence TTL atomically only if `token` still owns it.
   * Returns `true` when ownership is confirmed and extended, `false` if ownership was lost.
   */
  async renewUserMutationFence(
    userId: string,
    token: string,
    ttlMs = 15_000,
  ): Promise<boolean> {
    if (!token || !this.configuration || this.stopped) this.unavailable();
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:user-mutation-lock:${userId}`;
    const safeTtl = Math.max(1000, Math.trunc(ttlMs));
    const renewScript =
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], tonumber(ARGV[2])) else return 0 end";
    try {
      const client = await this.getConnectedClient();
      const renewed = await this.withDeadline(
        client.withCommandOptions({ timeout }).eval(renewScript, {
          keys: [key],
          arguments: [token, String(safeTtl)],
        }),
        timeout,
      );
      return Number(renewed) === 1;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      this.unavailable();
    }
  }

  /**
   * Verifies that `token` still owns the per-user mutation fence (and refreshes its lease)
   * right before a protected provider or DB write, failing closed on ownership loss or Redis error.
   */
  async assertUserMutationFenceOwned(
    userId: string,
    token: string,
    ttlMs = 15_000,
  ): Promise<void> {
    const stillOwned = await this.renewUserMutationFence(userId, token, ttlMs);
    if (!stillOwned) {
      fail(
        409,
        'CONCURRENT_ACCOUNT_UPDATE',
        'Account security lock expired or was superseded. Please retry.',
        [],
        true,
        2,
      );
    }
  }

  /** Releases a previously acquired per-user Redis mutation fence only if the token still matches. */
  async releaseUserMutationFence(
    userId: string,
    token: string | null,
  ): Promise<void> {
    if (!token || !this.configuration || this.stopped) return;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:user-mutation-lock:${userId}`;
    const releaseScript =
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).eval(releaseScript, {
          keys: [key],
          arguments: [token],
        }),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /**
   * Persists a non-secret, non-PII pre-provider password-reset operation record
   * before calling GoTrue so uncertain provider outcomes can be reconciled safely.
   */
  async recordPasswordResetOperation(
    userId: string,
    record: {
      operationId: string;
      userId: string;
      channel: 'email' | 'phone';
      status:
        'pending_provider_update' | 'provider_updated' | 'provider_uncertain';
      fromAuthFallback: boolean;
      needsChannelSync: boolean;
      contactHash?: string;
      startedAt: string;
      updatedAt: string;
    },
    ttlSeconds = 86_400,
  ): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-op:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client
          .withCommandOptions({ timeout })
          .set(key, JSON.stringify(record), { EX: ttlSeconds }),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /** Reads any recorded non-secret password-reset operation state for reconciliation. */
  async getPasswordResetOperation(userId: string): Promise<{
    operationId: string;
    userId: string;
    channel: 'email' | 'phone';
    status:
      'pending_provider_update' | 'provider_updated' | 'provider_uncertain';
    fromAuthFallback: boolean;
    needsChannelSync: boolean;
    contactHash?: string;
    startedAt: string;
    updatedAt: string;
  } | null> {
    if (!this.configuration || this.stopped) return null;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-op:${userId}`;
    try {
      const client = await this.getConnectedClient();
      const raw = await this.withDeadline(
        client.withCommandOptions({ timeout }).get(key),
        timeout,
      );
      if (typeof raw !== 'string' || !raw) return null;
      return JSON.parse(raw);
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      return null;
    }
  }

  /** Clears a resolved or confirmed-rejected password-reset operation record. */
  async clearPasswordResetOperation(userId: string): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-op:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).del(key),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /**
   * Persists non-secret, non-PII unfinished password-reset cleanup or bootstrap metadata in Redis
   * so incomplete local session revocation, provider session cleanup, fallback account bootstrap,
   * or channel mapping sync can be reconciled without resubmitting an OTP.
   */
  async recordUnfinishedPasswordResetCleanup(
    userId: string,
    metadata: {
      operationId?: string;
      recoveryOpId?: string;
      localSyncPending: boolean;
      localSessionRevocationPending?: boolean;
      accountSyncPending?: boolean;
      fallbackBootstrapPending?: boolean;
      channelMappingSyncPending?: boolean;
      goTrueRevocationPending: boolean;
      providerUpdateUncertain?: boolean;
      channel: 'email' | 'phone';
      contactHash?: string;
      needsAuthConfirm?: boolean;
      needsAuthContactSync?: boolean;
      recordedAt: string;
    },
    ttlSeconds = 86_400,
  ): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-cleanup:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client
          .withCommandOptions({ timeout })
          .set(key, JSON.stringify(metadata), { EX: ttlSeconds }),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /** Reads unfinished password-reset cleanup metadata for login-time or background reconciliation. */
  async getPendingResetCleanup(userId: string): Promise<{
    operationId?: string;
    recoveryOpId?: string;
    localSyncPending: boolean;
    localSessionRevocationPending?: boolean;
    accountSyncPending?: boolean;
    fallbackBootstrapPending?: boolean;
    channelMappingSyncPending?: boolean;
    goTrueRevocationPending: boolean;
    providerUpdateUncertain?: boolean;
    channel: 'email' | 'phone';
    contactHash?: string;
    needsAuthConfirm?: boolean;
    needsAuthContactSync?: boolean;
    recordedAt: string;
  } | null> {
    if (!this.configuration || this.stopped) return null;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-cleanup:${userId}`;
    try {
      const client = await this.getConnectedClient();
      const raw = await this.withDeadline(
        client.withCommandOptions({ timeout }).get(key),
        timeout,
      );
      if (typeof raw !== 'string' || !raw) return null;
      return JSON.parse(raw);
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      return null;
    }
  }

  /** Clears finished password-reset cleanup metadata once all pending actions succeed. */
  async clearPendingResetCleanup(userId: string): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    const key = `auth:v1:reset-cleanup:${userId}`;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).del(key),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /** Backwards-compatible alias for `getPendingResetCleanup`. */
  async getUnfinishedPasswordResetCleanup(userId: string) {
    return this.getPendingResetCleanup(userId);
  }

  /** Backwards-compatible alias for `clearPendingResetCleanup`. */
  async clearUnfinishedPasswordResetCleanup(userId: string): Promise<void> {
    return this.clearPendingResetCleanup(userId);
  }

  /** The code exists only in memory; Redis reserves the current generation before provider verification. */
  async verifyChallenge(
    contact: Contact,
    code: string,
    verify: (code: string) => Promise<boolean>,
    secretKey?: string,
    purpose?: string,
  ): Promise<void> {
    if (!this.configuration) this.unavailable();
    if (!/^[0-9]{6}$/.test(code))
      fail(
        422,
        'VALIDATION_FAILED',
        'Verification code must contain six digits',
        [
          {
            field: 'code',
            code: 'VALIDATION_FAILED',
            message: 'Enter a six-digit verification code',
          },
        ],
      );
    const challengeKey = purpose
      ? `auth:v1:challenge:${purpose}:${this.contactKey(contact)}`
      : `auth:v1:challenge:${this.contactKey(contact)}`;
    const keys = [challengeKey];
    if (secretKey) keys.push(secretKey);
    const attempt = randomUUID();
    const max = this.configuration.policy.AUTH_OTP_MAX_FAILURES;
    const begin = await this.evaluate(challengeScript, keys, [
      '',
      attempt,
      'begin',
      max,
    ]);
    this.check(begin);
    const generation = begin[2];
    if (!generation) this.unavailable();
    let valid: boolean;
    try {
      valid = await verify(code);
    } catch (err) {
      if (err instanceof HttpException) {
        await this.evaluate(challengeScript, keys, [
          generation,
          attempt,
          'abort',
          max,
        ]).catch(() => undefined);
        throw err;
      }
      this.unavailable(Math.max(1, Math.ceil(begin[1] / 1000)));
    }
    this.check(
      await this.evaluate(challengeScript, keys, [
        generation,
        attempt,
        valid ? 'valid' : 'invalid',
        max,
      ]),
    );
  }

  private isConfirmedTransientProviderError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const err = error as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      cause?: { code?: unknown; name?: unknown };
    };
    const name = typeof err.name === 'string' ? err.name : '';
    const causeName = typeof err.cause?.name === 'string' ? err.cause.name : '';
    if (
      name === 'AbortError' ||
      name === 'TimeoutError' ||
      causeName === 'AbortError' ||
      causeName === 'TimeoutError'
    ) {
      return true;
    }
    const code = typeof err.code === 'string' ? err.code : '';
    const causeCode = typeof err.cause?.code === 'string' ? err.cause.code : '';
    const transientCodes = new Set([
      'ETIMEDOUT',
      'ECONNRESET',
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'ENOTFOUND',
      'EAI_AGAIN',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_HEADERS_TIMEOUT',
      'UND_ERR_BODY_TIMEOUT',
      'UND_ERR_SOCKET',
    ]);
    if (transientCodes.has(code) || transientCodes.has(causeCode)) {
      return true;
    }
    if (
      error instanceof TypeError &&
      typeof err.message === 'string' &&
      /fetch failed|network/i.test(err.message)
    ) {
      return true;
    }
    return false;
  }

  /** Serialize provider calls per identifier+IP so racing failures cannot bypass lockout. */
  async login<T>(
    contact: Contact,
    ip: string,
    authenticate: () => Promise<
      { success: true; value: T } | { success: false }
    >,
  ): Promise<T> {
    if (!this.configuration) this.unavailable();
    const pair = this.digest('login-pair', [
      this.contactKey(contact),
      this.ipKey(ip),
    ]);
    const keys = ['failures', 'lock', 'busy'].map(
      (kind) => `auth:v1:login:${kind}:${pair}`,
    );
    const attempt = randomUUID();
    const p = this.configuration.policy;
    const effectiveBusySeconds = Math.max(
      1,
      Math.min(p.AUTH_LOGIN_BUSY_SECONDS, p.AUTH_LOGIN_WINDOW_SECONDS),
    );
    const args = [
      attempt,
      p.AUTH_LOGIN_MAX_FAILURES,
      p.AUTH_LOGIN_WINDOW_SECONDS * 1000,
      p.AUTH_LOGIN_LOCKOUT_SECONDS * 1000,
      effectiveBusySeconds * 1000,
    ];
    this.check(await this.evaluate(loginScript, keys, ['begin', ...args]));
    let result: { success: true; value: T } | { success: false };
    try {
      result = await authenticate();
    } catch (error) {
      if (this.isConfirmedTransientProviderError(error)) {
        try {
          await this.evaluate(loginScript, keys, ['abort', ...args]);
        } catch {
          // Bounded short busy lease protects recovery even if Redis abort fails.
        }
        this.unavailable(p.AUTH_REDIS_RETRY_SECONDS);
      }
      this.unavailable(effectiveBusySeconds);
    }
    this.check(
      await this.evaluate(loginScript, keys, [
        result.success ? 'valid' : 'invalid',
        ...args,
      ]),
    );
    if (!result.success) this.unavailable();
    return result.value;
  }

  private buildContactClearKeys(
    contacts: ReadonlyArray<Contact>,
    includeSendLimits = true,
  ): string[] {
    const keys = new Set<string>();
    for (const contact of contacts) {
      let id: string;
      try {
        const trimmed =
          typeof contact.identifier === 'string'
            ? contact.identifier.trim()
            : '';
        if (!trimmed) continue;
        const canonical: Contact =
          contact.channel === 'email'
            ? { channel: 'email', identifier: trimmed.toLowerCase() }
            : {
                channel: 'phone',
                identifier: trimmed.startsWith('+') ? trimmed : `+${trimmed}`,
              };
        id = this.contactKey(canonical);
      } catch {
        continue;
      }
      if (includeSendLimits) {
        keys.add(`auth:v1:send:cooldown:${id}`);
        keys.add(`auth:v1:send:contact:${id}`);
      }
      keys.add(`auth:v1:challenge:${id}`);
      keys.add(`auth:v1:challenge:verify_email:${id}`);
      keys.add(`auth:v1:challenge:verify_phone:${id}`);
      keys.add(`auth:v1:challenge:reset_password:${id}`);
      if (includeSendLimits) {
        keys.add(`auth:v1:send:cooldown:reset_password:${id}`);
        keys.add(`auth:v1:send:contact:reset_password:${id}`);
      }
    }
    return [...keys];
  }

  private buildUserOtpKeys(userIds: ReadonlyArray<string>): string[] {
    const keys = new Set<string>();
    for (const userId of userIds) {
      const normalizedId = typeof userId === 'string' ? userId.trim() : '';
      if (!normalizedId) continue;
      keys.add(`auth:v1:otp:secret:${normalizedId}`);
      keys.add(`auth:v1:otp:secret:verify_email:${normalizedId}`);
      keys.add(`auth:v1:otp:secret:verify_phone:${normalizedId}`);
      keys.add(`auth:v1:otp:secret:reset_password:${normalizedId}`);
    }
    return [...keys];
  }

  /**
   * Captures current per-contact Redis abuse-control values/generations and absolute `PEXPIRETIME`
   * timestamps before account deletion commits so post-commit cleanup never erases a concurrent signup.
   */
  async captureContactsState(
    contacts: ReadonlyArray<Contact>,
  ): Promise<ContactAbuseSnapshot | undefined> {
    if (!this.configuration || this.stopped) return undefined;
    const keys = this.buildContactClearKeys(contacts);
    if (keys.length === 0) return { entries: [] };

    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    try {
      const client = await this.getConnectedClient();
      const raw = (await this.withDeadline(
        client.withCommandOptions({ timeout }).eval(captureContactKeysScript, {
          keys,
          arguments: [],
        }),
        timeout,
      )) as unknown[];
      if (!Array.isArray(raw)) return undefined;
      const entries: ContactAbuseSnapshotEntry[] = [];
      for (let i = 0; i < keys.length; i += 1) {
        const kind = raw[i * 3];
        const value = raw[i * 3 + 1];
        const pexpiretime = Number(raw[i * 3 + 2]);
        if (
          (kind === 'string' || kind === 'hash') &&
          typeof value === 'string' &&
          Number.isFinite(pexpiretime) &&
          pexpiretime >= 0
        ) {
          entries.push({ key: keys[i], kind, value, pexpiretime });
        }
      }
      return { entries };
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
      return undefined;
    }
  }

  /**
   * Atomically deletes only pre-commit contact keys whose Redis type, value/generation, and
   * absolute `PEXPIRETIME` match `captureContactsState` (leaving any concurrent signup untouched),
   * while unconditionally clearing UUID-scoped `userIds` OTP secrets.
   */
  async clearCapturedContactsState(
    snapshot: ContactAbuseSnapshot | undefined,
    userIds: ReadonlyArray<string> = [],
  ): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const condEntries = snapshot?.entries ?? [];
    const condKeys = condEntries.map((e) => e.key);
    const userOtpKeys = this.buildUserOtpKeys(userIds);
    const allKeys = [...condKeys, ...userOtpKeys];
    if (allKeys.length === 0) return;

    const args = [String(condEntries.length)];
    for (const entry of condEntries) {
      args.push(entry.kind, entry.value, String(entry.pexpiretime));
    }

    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).eval(clearCapturedKeysScript, {
          keys: allKeys,
          arguments: args,
        }),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /**
   * Best-effort cleanup of per-contact challenge and per-user OTP secret keys after
   * orphaned-account purge, explicitly preserving send-cooldown and send-contact quota keys.
   */
  async clearChallengeState(
    contacts: ReadonlyArray<Contact>,
    userIds: ReadonlyArray<string> = [],
  ): Promise<void> {
    await this.clearContactsState(contacts, userIds, {
      preserveSendLimits: true,
    });
  }

  /**
   * Best-effort cleanup of per-contact rate-limit, cooldown, challenge, and OTP secret keys
   * after account deletion or orphaned-account purge. Pass `preserveSendLimits: true` during
   * registration orphan self-healing so caller send cooldown/contact quotas stay enforced.
   */
  async clearContactsState(
    contacts: ReadonlyArray<Contact>,
    userIds: ReadonlyArray<string> = [],
    options?: { preserveSendLimits?: boolean },
  ): Promise<void> {
    if (!this.configuration || this.stopped) return;
    const includeSendLimits = !options?.preserveSendLimits;
    const keys = Array.from(
      new Set([
        ...this.buildContactClearKeys(contacts, includeSendLimits),
        ...this.buildUserOtpKeys(userIds),
      ]),
    );
    if (keys.length === 0) return;

    const timeout = this.configuration.policy.AUTH_REDIS_TIMEOUT_MS;
    try {
      const client = await this.getConnectedClient();
      await this.withDeadline(
        client.withCommandOptions({ timeout }).del(keys),
        timeout,
      );
    } catch {
      if (this.client?.isOpen) this.client.destroy();
      this.client = undefined;
    }
  }

  /** Clears per-contact abuse-control keys for a single contact identifier. */
  async clearContactState(contact: Contact): Promise<void> {
    await this.clearContactsState([contact]);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.client?.isOpen) this.client.destroy();
    this.client = undefined;
  }
}
