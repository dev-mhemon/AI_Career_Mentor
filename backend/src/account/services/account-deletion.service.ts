import { Injectable, Logger, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  AuthAbuseControl,
  type Contact,
  type ContactAbuseSnapshot,
} from '../../auth/abuse-control/abuse-control.service.js';
import { DatabaseService } from '../../auth/services/database.service.js';
import { fail } from '../../common/http.js';
import { sanitizeErrorForLog } from '../../common/redact.js';
import { IdempotencyService } from '../../jobs/services/idempotency.service.js';
import {
  AccountDeletionRequestInput,
  AccountDeletionStatusDto,
  DeletionRequestStatus,
  validateAccountDeletionRequest,
} from '../dto/account-deletion.dto.js';
import type { AccountDeletionAuthContext } from '../guards/deletion-receipt.guard.js';
import { DeletionReceiptService } from './deletion-receipt.service.js';
import {
  OutboxBatchResult,
  ProviderCleanupService,
} from './provider-cleanup.service.js';
import {
  PrivacyRetentionService,
  PurgeExecutionResult,
} from './privacy-retention.service.js';
import { ReauthVerificationService } from './reauth-verification.service.js';

/** Strict UUID matcher for user and request identifiers. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Canonical route used for Redis-backed `H-IDEM` scoping (`C05 §13.1`, `R14`). */
const ACCOUNT_DELETION_IDEMPOTENCY_ROUTE = '/api/v1/account/deletion-requests';

/**
 * Database row shape returned from `public.account_deletion_requests`.
 * Note: `provider_cleanup` is never selected or returned to API callers per `R35`.
 */
interface AccountDeletionRequestRow {
  id: string;
  user_id: string | null;
  status: DeletionRequestStatus;
  requested_at: Date | string;
  completed_at: Date | string | null;
  provider_deletion_requested: boolean;
}

/**
 * Checks whether a database error represents a PostgreSQL unique constraint violation (`23505`).
 */
function isPostgresUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as {
    code?: unknown;
    driverError?: { code?: unknown };
  };
  return err.code === '23505' || err.driverError?.code === '23505';
}

/**
 * Normalizes a Date or string database timestamp into an ISO-8601 string.
 */
function toIsoTimestamp(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

/**
 * Service implementing `EP-X01` (`requestDeletion`) and `EP-X02` (`getCurrentStatus`)
 * for M03-02 Account Deletion: Re-Authentication, Atomic Cascade Execution & Tombstone Preservation (`R05`, `R06`).
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly deletionReceiptService: DeletionReceiptService,
    private readonly reauthVerificationService: ReauthVerificationService,
    @Optional()
    private readonly providerCleanupService?: ProviderCleanupService,
    @Optional()
    private readonly privacyRetentionService?: PrivacyRetentionService,
    @Optional()
    private readonly abuseControl?: AuthAbuseControl,
    @Optional()
    private readonly idempotencyService?: IdempotencyService,
  ) {}

  /**
   * Computes a deterministic SHA-256 hash of the canonical request payload for idempotency checking
   * without passing raw passwords or reauth tokens into Redis.
   */
  private buildIdempotencyBodyFingerprint(dto: AccountDeletionRequestInput): {
    confirmation: string;
    payload_digest: string;
  } {
    const canonical = {
      confirmation: dto.confirmation ?? '',
      password: dto.password ?? '',
      reauth_token: dto.reauth_token ?? '',
    };
    const payloadDigest = createHash('sha256')
      .update(JSON.stringify(canonical))
      .digest('hex');
    return {
      confirmation: dto.confirmation ?? '',
      payload_digest: payloadDigest,
    };
  }

  /**
   * Executes a database operation inside a transaction with `active = false`
   * (preserving `AZ-SUSP` access for suspended accounts) and `useServiceRole = false`
   * (retaining the database owner connection role without switching to `service_role`,
   * as GoTrue session/token cascade deletion on `auth.refresh_tokens` and `auth.sessions`
   * requires database owner privileges not granted to the unprivileged `service_role` role),
   * or falls back to `database.query` when `transaction` is omitted in lightweight unit test mocks.
   */
  private async runWithDatabase<T>(
    userId: string | null,
    foreground: boolean,
    fn: (runner: { query: DatabaseService['query'] }) => Promise<T>,
  ): Promise<T> {
    if (typeof this.database.transaction === 'function') {
      return this.database.transaction(
        userId,
        (db) => fn(db),
        false,
        foreground,
        // useServiceRole = false: auth.refresh_tokens & auth.sessions cascade
        // requires the database owner/superuser role; service_role has no grant on auth.*
        false,
      );
    }
    return fn(this.database);
  }

  /**
   * Maps a database row from `public.account_deletion_requests` to `AccountDeletionStatusDto`.
   */
  private mapRowToStatusDto(
    row: AccountDeletionRequestRow,
    receipt?: { receipt: string; expiresAt: string },
  ): AccountDeletionStatusDto {
    const dto: AccountDeletionStatusDto = {
      id: row.id,
      status: row.status,
      requested_at: toIsoTimestamp(row.requested_at),
      completed_at:
        row.completed_at === null || row.completed_at === undefined
          ? null
          : toIsoTimestamp(row.completed_at),
      provider_deletion_requested: Boolean(row.provider_deletion_requested),
    };

    if (receipt) {
      dto.deletion_receipt = receipt.receipt;
      dto.receipt_expires_at = receipt.expiresAt;
    }

    return dto;
  }

  /**
   * `EP-X01` (`POST /api/v1/account/deletion-requests`):
   * 1. Validates explicit `"DELETE"` confirmation and mutually exclusive credentials.
   * 2. Enforces caller-scoped idempotency key reuse rules (`409 IDEMPOTENCY_KEY_REUSED` or cached response replay).
   * 3. Verifies live re-authentication via password or OAuth `reauth_token` (`401 REAUTH_REQUIRED`).
   * 4. Executes atomic cascade inside a single transaction:
   *    - Inserts `public.account_deletion_requests` row (`status = 'in_progress'`).
   *    - Revokes all approved sessions in `private.approved_auth_sessions`.
   *    - Revokes GoTrue auth refresh tokens & sessions (fail-closed atomic transaction).
   *    - Deletes user from `public.users`, triggering `trg_users_complete_deletion` which transitions
   *      the request to `status = 'completed'` and `user_id = NULL` (`R05`).
   *    - Strictly validates completed tombstone row from DB (never fabricating synthetic status).
   *    - Mints a 24-hour `DeletionReceipt` (`R06`).
   * 5. Returns `202 Accepted` with completed status and receipt.
   *
   * @param userId - Authenticated caller's `public.users.id` UUID.
   * @param dto - Request payload (`AccountDeletionRequestDTO`).
   * @param idempotencyKey - Optional `Idempotency-Key` header (`H-IDEM`).
   * @returns `AccountDeletionStatusDto` including `deletion_receipt` and `receipt_expires_at`.
   */
  async requestDeletion(
    userId: string,
    dto: AccountDeletionRequestInput,
    idempotencyKey?: string,
    ambientAccessToken?: string,
  ): Promise<AccountDeletionStatusDto> {
    if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
      fail(401, 'AUTH_REQUIRED', 'Valid authenticated user ID is required');
    }

    const validatedDto = validateAccountDeletionRequest(dto);

    const executeDeletion = async (): Promise<AccountDeletionStatusDto> => {
      // 2. Live Re-Authentication Verification (GoTrue / identity provider)
      await this.reauthVerificationService.verifyReauthentication(
        userId,
        {
          password: validatedDto.password,
          reauth_token: validatedDto.reauth_token,
          ambient_access_token: ambientAccessToken,
        },
        this.database,
      );

      // 2b. Pre-commit Redis contact state capture OUTSIDE the PostgreSQL write transaction (R37-009)
      let preCommitAbuseSnapshot: ContactAbuseSnapshot | undefined;
      if (typeof this.abuseControl?.captureContactsState === 'function') {
        const preCommitContacts: Contact[] = [];
        try {
          const userContactRows = await this.database.query<
            Array<{ email?: string | null; phone?: string | null }>
          >(
            `SELECT email, phone
               FROM public.users
              WHERE id = $1::uuid
              LIMIT 1`,
            [userId],
          );
          const providerContactRows = await this.database.query<
            Array<{ provider?: string | null; contact_value?: string | null }>
          >(
            `SELECT provider, contact_value
               FROM public.user_auth_providers
              WHERE user_id = $1::uuid`,
            [userId],
          );
          if (Array.isArray(userContactRows)) {
            for (const row of userContactRows) {
              if (typeof row?.email === 'string' && row.email.trim()) {
                preCommitContacts.push({
                  channel: 'email',
                  identifier: row.email.trim(),
                });
              }
              if (typeof row?.phone === 'string' && row.phone.trim()) {
                preCommitContacts.push({
                  channel: 'phone',
                  identifier: row.phone.trim(),
                });
              }
            }
          }
          if (Array.isArray(providerContactRows)) {
            for (const row of providerContactRows) {
              if (
                (row?.provider === 'email' || row?.provider === 'phone') &&
                typeof row?.contact_value === 'string' &&
                row.contact_value.trim()
              ) {
                preCommitContacts.push({
                  channel: row.provider,
                  identifier: row.contact_value.trim(),
                });
              }
            }
          }
        } catch {
          // Best-effort pre-commit contact lookup; UUID-scoped cleanup still runs post-commit
        }
        preCommitAbuseSnapshot = await this.abuseControl
          .captureContactsState(preCommitContacts)
          .catch(() => undefined);
      }

      // 3. Atomic Database Cascade Transaction (R05 — zero Redis I/O inside PG tx)
      const deletedContacts: Contact[] = [];
      let inserted:
        | {
            row: AccountDeletionRequestRow;
            receipt: { receipt: string; expiresAt: string };
          }
        | undefined;

      const collectContactRows = (
        result: unknown,
        emailField = 'email',
        phoneField = 'phone',
      ) => {
        const rows =
          Array.isArray(result) && Array.isArray(result[0])
            ? result[0]
            : Array.isArray(result)
              ? result
              : [];
        for (const r of rows as Array<Record<string, unknown>>) {
          const rawEmail = r?.[emailField];
          if (typeof rawEmail === 'string' && rawEmail.trim()) {
            deletedContacts.push({
              channel: 'email',
              identifier: rawEmail.trim().toLowerCase(),
            });
          }
          const rawPhone = r?.[phoneField];
          if (typeof rawPhone === 'string' && rawPhone.trim()) {
            const trimmed = rawPhone.trim();
            deletedContacts.push({
              channel: 'phone',
              identifier: trimmed.startsWith('+') ? trimmed : `+${trimmed}`,
            });
          }
        }
      };

      try {
        inserted = await this.runWithDatabase(userId, false, async (db) => {
          // 3a. Insert active account deletion request row
          const rows = await db.query<AccountDeletionRequestRow[]>(
            `INSERT INTO public.account_deletion_requests (
               user_id,
               status,
               provider_deletion_requested,
               requested_at,
               provider_cleanup,
               provider_cleanup_expires_at
             )
             VALUES (
               $1::uuid,
               'in_progress',
               false,
               now(),
               '[]'::jsonb,
               now() + interval '30 days'
             )
             RETURNING id,
                       user_id,
                       status,
                       requested_at,
                       completed_at,
                       provider_deletion_requested`,
            [userId],
          );
          const row = Array.isArray(rows) ? rows[0] : undefined;
          if (!row) {
            fail(
              500,
              'DATABASE_ERROR',
              'Failed to persist account deletion request',
            );
          }

          // 3b. Query user_auth_providers and populate bounded provider cleanup outbox (R35)
          if (this.providerCleanupService) {
            try {
              const providerRows = await db.query<
                Array<{
                  provider: string;
                  provider_subject: string;
                  contact_value?: string | null;
                  provider_token_ciphertext?: string | null;
                }>
              >(
                `SELECT p.provider,
                        p.provider_subject,
                        p.contact_value,
                        t.token_ciphertext AS provider_token_ciphertext
                   FROM public.user_auth_providers p
                   LEFT JOIN private.oauth_revocation_tokens t
                     ON t.user_id = p.user_id
                    AND t.provider = p.provider
                  WHERE p.user_id = $1::uuid`,
                [userId],
              );
              if (Array.isArray(providerRows) && providerRows.length > 0) {
                for (const p of providerRows) {
                  if (
                    p.provider === 'email' &&
                    typeof p.contact_value === 'string' &&
                    p.contact_value.trim()
                  ) {
                    deletedContacts.push({
                      channel: 'email',
                      identifier: p.contact_value.trim().toLowerCase(),
                    });
                  } else if (
                    p.provider === 'phone' &&
                    typeof p.contact_value === 'string' &&
                    p.contact_value.trim()
                  ) {
                    const trimmed = p.contact_value.trim();
                    deletedContacts.push({
                      channel: 'phone',
                      identifier: trimmed.startsWith('+')
                        ? trimmed
                        : `+${trimmed}`,
                    });
                  }
                }
                const outboxEntries =
                  this.providerCleanupService.buildOutboxEntries(
                    row.id,
                    userId,
                    providerRows.map((p) => ({
                      provider: p.provider,
                      providerSubject: p.provider_subject,
                      providerTokenCiphertext: p.provider_token_ciphertext,
                    })),
                  );
                if (outboxEntries.length > 0) {
                  await db.query(
                    `UPDATE public.account_deletion_requests
                        SET provider_cleanup = $2::jsonb,
                            provider_cleanup_expires_at = now() + interval '30 days'
                      WHERE id = $1::uuid`,
                    [row.id, JSON.stringify(outboxEntries)],
                  );
                }
              }
            } catch (outboxError) {
              const sanitized = sanitizeErrorForLog(outboxError);
              this.logger.error(
                `Failed to build or persist provider cleanup outbox: ${sanitized.name}: ${sanitized.message}`,
              );
              throw outboxError;
            }
          }

          // 3c. Revoke all approved sessions in DB
          await db.query(
            `UPDATE private.approved_auth_sessions
                SET revoked_at = clock_timestamp(),
                    updated_at = clock_timestamp()
              WHERE user_id = $1::uuid
                AND revoked_at IS NULL`,
            [userId],
          );

          // 3d. Revoke GoTrue auth refresh tokens & sessions (fail-closed atomic transaction)
          await db.query(
            `UPDATE auth.refresh_tokens
                SET revoked = true,
                    updated_at = clock_timestamp()
              WHERE user_id = $1::text
                AND COALESCE(revoked, false) = false`,
            [userId],
          );
          await db.query(`DELETE FROM auth.sessions WHERE user_id = $1::uuid`, [
            userId,
          ]);

          // 3d. Delete user from public.users first (triggers trg_users_complete_deletion BEFORE DELETE
          // and cascades public PII/contact tables while nulling account_deletion_requests.user_id),
          // then hard-delete auth.identities and auth.users so credentials are 100% freed.
          const deletedPublicUsers = await db.query(
            `DELETE FROM public.users WHERE id = $1::uuid RETURNING email, phone`,
            [userId],
          );
          collectContactRows(deletedPublicUsers);
          const deletedAuthUsers = await db.query(
            `WITH deleted_identities AS (
               DELETE FROM auth.identities WHERE user_id = $1::uuid
             )
             DELETE FROM auth.users WHERE id = $1::uuid RETURNING email, phone`,
            [userId],
          );
          collectContactRows(deletedAuthUsers);

          // 3e. Select and strictly validate completed tombstone row (never fabricated in production)
          const tombstoneRows = await db.query<AccountDeletionRequestRow[]>(
            `SELECT id,
                    user_id,
                    status,
                    requested_at,
                    completed_at,
                    provider_deletion_requested
               FROM public.account_deletion_requests
              WHERE id = $1::uuid
              LIMIT 1`,
            [row.id],
          );
          const tombstoneRow = Array.isArray(tombstoneRows)
            ? tombstoneRows[0]
            : undefined;

          if (
            !tombstoneRow ||
            tombstoneRow.status !== 'completed' ||
            tombstoneRow.user_id !== null ||
            !tombstoneRow.completed_at
          ) {
            fail(
              500,
              'DATABASE_ERROR',
              'Account deletion cascade failed to achieve completed tombstone state',
            );
          }

          return {
            row: tombstoneRow,
            receipt: this.deletionReceiptService.mintReceipt(tombstoneRow.id),
          };
        });
      } catch (error) {
        if (isPostgresUniqueViolation(error)) {
          fail(
            409,
            'DELETION_ALREADY_REQUESTED',
            'An active account deletion request already exists',
          );
        }
        throw error;
      }

      if (!inserted) {
        fail(
          500,
          'DATABASE_ERROR',
          'Failed to persist account deletion request',
        );
      }

      // 3f. Immediately dispatch GoTrue Admin hard-delete (`should_soft_delete: false`) when configured
      // so Supabase Auth releases email/phone right away (404 when already removed in SQL succeeds cleanly).
      try {
        await this.providerCleanupService?.dispatchProviderDeletion(
          'supabase',
          userId,
        );
      } catch {
        // Non-fatal: PostgreSQL transaction already hard-deleted public.users and auth.users
      }

      // 3g. Race-safe post-commit cleanup: delete only unchanged pre-commit contact keys via
      // capture-and-compare (preserving any concurrent registration started after commit),
      // while always clearing UUID-scoped userId OTP secrets.
      if (this.abuseControl) {
        if (
          typeof this.abuseControl.clearCapturedContactsState === 'function'
        ) {
          await this.abuseControl
            .clearCapturedContactsState(preCommitAbuseSnapshot, [userId])
            .catch(() => undefined);
        } else {
          await this.abuseControl
            .clearContactsState?.(deletedContacts, [userId])
            .catch(() => undefined);
        }
      }

      return this.mapRowToStatusDto(inserted.row, inserted.receipt);
    };

    // 1. Redis-backed H-IDEM Idempotency (C05 §13.1, R14) — fail closed when Redis is unavailable
    if (idempotencyKey) {
      if (!this.idempotencyService) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Idempotency service is temporarily unavailable',
          undefined,
          true,
          5,
        );
      }
      const idempotentResult =
        await this.idempotencyService.execute<AccountDeletionStatusDto>(
          {
            userId,
            idempotencyKey,
            method: 'POST',
            route: ACCOUNT_DELETION_IDEMPOTENCY_ROUTE,
            body: this.buildIdempotencyBodyFingerprint(validatedDto),
          },
          async () => {
            const responseBody = await executeDeletion();
            return { statusCode: 202, responseBody };
          },
        );
      return idempotentResult.responseBody;
    }

    return executeDeletion();
  }

  /**
   * `EP-X02` (`GET /api/v1/account/deletion-requests/current`):
   * Queries the current deletion request status either by `id = request_id` when authenticated
   * via `DeletionReceipt` (returning the row even when `user_id IS NULL` for completed tombstones)
   * or by `user_id` (latest request) when authenticated via Bearer JWT.
   *
   * Throws `404 DELETION_REQUEST_NOT_FOUND` when no matching row exists.
   *
   * @param authContext - Resolved authentication context from `DeletionReceiptGuard`.
   * @returns `AccountDeletionStatusDto` without receipt fields.
   */
  async getCurrentStatus(
    authContext: AccountDeletionAuthContext,
  ): Promise<AccountDeletionStatusDto> {
    if (!authContext || typeof authContext !== 'object') {
      fail(401, 'AUTH_REQUIRED', 'Authentication context is required');
    }

    if (authContext.mode === 'receipt') {
      if (
        typeof authContext.requestId !== 'string' ||
        !UUID_PATTERN.test(authContext.requestId)
      ) {
        fail(401, 'INVALID_TOKEN', 'Invalid deletion receipt request_id');
      }

      const row = await this.runWithDatabase(null, false, async (db) => {
        const rows = await db.query<AccountDeletionRequestRow[]>(
          `SELECT id,
                  user_id,
                  status,
                  requested_at,
                  completed_at,
                  provider_deletion_requested
             FROM public.account_deletion_requests
            WHERE id = $1::uuid
            LIMIT 1`,
          [authContext.requestId],
        );
        return Array.isArray(rows) ? rows[0] : undefined;
      });

      if (!row) {
        fail(
          404,
          'DELETION_REQUEST_NOT_FOUND',
          'Account deletion request not found',
        );
      }

      return this.mapRowToStatusDto(row);
    }

    if (
      typeof authContext.userId !== 'string' ||
      !UUID_PATTERN.test(authContext.userId)
    ) {
      fail(401, 'AUTH_REQUIRED', 'Valid authenticated user ID is required');
    }

    const row = await this.runWithDatabase(
      authContext.userId,
      false,
      async (db) => {
        const rows = await db.query<AccountDeletionRequestRow[]>(
          `SELECT id,
                  user_id,
                  status,
                  requested_at,
                  completed_at,
                  provider_deletion_requested
             FROM public.account_deletion_requests
            WHERE user_id = $1::uuid
            ORDER BY requested_at DESC, created_at DESC
            LIMIT 1`,
          [authContext.userId],
        );
        return Array.isArray(rows) ? rows[0] : undefined;
      },
    );

    if (!row) {
      fail(
        404,
        'DELETION_REQUEST_NOT_FOUND',
        'Account deletion request not found',
      );
    }

    return this.mapRowToStatusDto(row);
  }

  /**
   * Processes a bounded batch of pending provider cleanup outbox entries (`R35`).
   *
   * @param batchSize - Maximum number of deletion requests to process.
   * @returns Outbox batch processing metrics (`OutboxBatchResult`).
   */
  async processProviderCleanupOutbox(
    batchSize?: number,
  ): Promise<OutboxBatchResult> {
    if (!this.providerCleanupService) {
      return {
        processedRequests: 0,
        entriesAttempted: 0,
        entriesSucceeded: 0,
        entriesFailed: 0,
        entriesExpired: 0,
      };
    }
    return this.providerCleanupService.processOutboxBatch({ batchSize });
  }

  /**
   * Executes the privacy and data retention physical purge runner (`R08`, `R09`, PRD §52).
   *
   * @param options - Execution options including reference time and batch size.
   * @returns Structured `PurgeExecutionResult`.
   */
  async executePrivacyRetentionPurge(options?: {
    now?: Date;
    batchSize?: number;
  }): Promise<PurgeExecutionResult> {
    if (!this.privacyRetentionService) {
      return {
        rawAnswersPurged: 0,
        messagesDeleted: 0,
        aiRequestsDeleted: 0,
        aiContextRecordsDeleted: 0,
        outboxExpiredCount: 0,
        oldestRetainedTimestamp: null,
        purgeLagMs: 0,
        durationMs: 0,
      };
    }
    return this.privacyRetentionService.purgeExpiredData(options);
  }
}
