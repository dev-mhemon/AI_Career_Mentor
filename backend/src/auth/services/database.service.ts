import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, type QueryRunner } from 'typeorm';
import { fail } from '../../common/http.js';
import { sanitizeErrorForLog } from '../../common/redact.js';
@Injectable()
export class DatabaseService {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(private readonly source: DataSource) {}
  async query<T = any>(query: string, parameters?: unknown[]): Promise<T> {
    return this.source.query(query, parameters);
  }
  createQueryRunner(): QueryRunner {
    return this.source.createQueryRunner();
  }
  /**
   * Executes a database operation inside a `READ COMMITTED` transaction with
   * `SET LOCAL ROLE service_role` and no user-scoped advisory lock (`R37-024`).
   * Used by background retention, provider-cleanup outbox, and maintenance workers.
   */
  async serviceRoleTransaction<T>(
    operation: (db: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.transaction(null, operation, false, false, true);
  }
  /** All application writes use a real transaction; the lock precedes data access. */
  async transaction<T>(
    userId: string | null,
    operation: (db: EntityManager) => Promise<T>,
    active = true,
    foreground = false,
    useServiceRole = true,
  ): Promise<T> {
    const runInTransaction = async (db: EntityManager): Promise<T> => {
      if (useServiceRole) {
        await db.query('SET LOCAL ROLE service_role');
      }
      if (userId) {
        await db.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [userId],
        );
        // Acquire the same per-user hashtext advisory lock used by OAuth bootstrap and recovery
        // conflict checks BEFORE locking public.users FOR UPDATE to prevent AB-BA lock inversion.
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
          userId,
        ]);
        const [account] = await db.query(
          'SELECT status FROM public.users WHERE id=$1 FOR UPDATE',
          [userId],
        );
        if (active && !account)
          fail(401, 'AUTH_REQUIRED', 'Application account not found');
        if (active && account.status !== 'active')
          fail(403, 'ACCOUNT_SUSPENDED', 'Account suspended');
      }
      const result = await operation(db);
      if (userId && foreground) {
        // C05 R24: server time; serialized, coalesced and committed with the successful action.
        await db.query(
          `UPDATE public.users SET last_active_at=GREATEST(COALESCE(last_active_at,'-infinity'::timestamptz),clock_timestamp())
          WHERE id=$1 AND (last_active_at IS NULL OR last_active_at <= clock_timestamp()-interval '5 minutes')`,
          [userId],
        );
      }
      return result;
    };

    if (typeof this.source.createQueryRunner === 'function') {
      const qr = this.source.createQueryRunner();
      let transactionStarted = false;
      try {
        await qr.connect();
        await qr.startTransaction('READ COMMITTED');
        transactionStarted = true;
        const result = await runInTransaction(qr.manager);
        await qr.commitTransaction();
        return result;
      } catch (error) {
        if (transactionStarted) {
          try {
            await qr.rollbackTransaction();
          } catch (rollbackError) {
            const sanitized = sanitizeErrorForLog(rollbackError);
            this.logger.error(
              `Transaction rollback failed: ${sanitized.name}: ${sanitized.message}`,
            );
          }
        }
        throw error;
      } finally {
        try {
          await qr.release();
        } catch (releaseError) {
          const sanitized = sanitizeErrorForLog(releaseError);
          this.logger.error(
            `Transaction release failed: ${sanitized.name}: ${sanitized.message}`,
          );
        }
      }
    }

    return this.source.transaction('READ COMMITTED', runInTransaction);
  }
}
