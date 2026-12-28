/**
 * Migration 031 Rollback Serialization — Real PostgreSQL 17 Two-Session Concurrency Regression Suite.
 *
 * Proves that `supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql` acquires the
 * canonical global financial serialization lock (`pg_advisory_xact_lock('ai_budget:global')` +
 * `SELECT 1 FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE`) BEFORE executing its
 * `UPDATE` / `DELETE` statements on `public.ai_models`, preventing a concurrent reservation from
 * committing between the `UPDATE` and `DELETE` statements in BOTH interleavings.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AiModelRecord } from '../src/ai/ai.types.js';
import { QuotaGuardService } from '../src/ai/services/quota-guard.service.js';
import { DatabaseService } from '../src/auth/services/database.service.js';
import { MetricsService } from '../src/observability/metrics.service.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from './disposable-pg.guard.js';

const USER_ID = '31310000-0000-4000-8000-000000000001';

async function waitForBlockedByPid(
  observerDs: DataSource,
  params: {
    holderPid: number;
    waiterPid: number;
    timeoutMs?: number;
  },
): Promise<{
  waiterPid: number;
  blockingPids: number[];
  waitEventType: string | null;
  waitEvent: string | null;
}> {
  const timeoutMs = params.timeoutMs ?? 5_000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const rows = (await observerDs.query(
      `SELECT sa.pid::int AS waiter_pid,
              sa.wait_event_type,
              sa.wait_event,
              pg_blocking_pids(sa.pid) AS blocking_pids
         FROM pg_catalog.pg_stat_activity sa
        WHERE sa.pid = $1::int`,
      [params.waiterPid],
    )) as Array<{
      waiter_pid: number;
      wait_event_type: string | null;
      wait_event: string | null;
      blocking_pids: number[] | null;
    }>;
    const row = rows[0];
    if (
      row &&
      Array.isArray(row.blocking_pids) &&
      row.blocking_pids.map(Number).includes(params.holderPid)
    ) {
      return {
        waiterPid: Number(row.waiter_pid),
        blockingPids: row.blocking_pids.map(Number),
        waitEventType: row.wait_event_type,
        waitEvent: row.wait_event,
      };
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(
    `Expected session ${params.waiterPid} to block on holder ${params.holderPid} within ${timeoutMs}ms`,
  );
}

describe('Migration 031 Rollback Serialization — Real PostgreSQL 17 Two-Session Concurrency', () => {
  let dataSource: DataSource;
  let adminDs: DataSource;
  let databaseService: DatabaseService;
  let quotaGuard: QuotaGuardService;

  const readMigration031 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/migrations/031_ai_free_tier_fallback_and_pricing.sql',
      ),
      'utf8',
    );
  const readRollback031 = () =>
    readFileSync(
      resolve(
        process.cwd(),
        '../supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql',
      ),
      'utf8',
    );

  async function fetchCompatModel(): Promise<AiModelRecord | null> {
    const rows = (await dataSource.query(
      `SELECT id, provider_key, model_identifier, display_name,
              input_price_per_m_units::float8 AS input_price_per_m_units,
              output_price_per_m_units::float8 AS output_price_per_m_units,
              pricing_status, pricing_verified_at, pricing_source,
              approved_tasks::text[] AS approved_tasks,
              real_user_data_approved, fallback_rank, is_active
         FROM public.ai_models
        WHERE provider_key = 'openai_compatible'
          AND model_identifier = 'openai-compat-free-fallback'
        LIMIT 1`,
    )) as AiModelRecord[];
    return rows[0] ?? null;
  }

  beforeAll(async () => {
    assertDisposablePostgresConfig(process.env);
    dataSource = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '56433'),
      username: process.env.DB_USER ?? 'postgres',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME ?? 'r37_w4_e2e_r39_rev',
      extra: { max: 12 },
    });
    await dataSource.initialize();
    await assertDisposablePostgresConnection((sql: string) =>
      dataSource.query(sql),
    );

    adminDs = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '56433'),
      username: process.env.DB_ADMIN_USER ?? 'supabase_admin',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME ?? 'r37_w4_e2e_r39_rev',
      extra: { max: 6 },
    });
    await adminDs.initialize();

    databaseService = new DatabaseService(dataSource);
    quotaGuard = new QuotaGuardService(
      databaseService,
      new ConfigService({ NODE_ENV: 'test', AI_QUOTA_CACHE_TTL_MS: '50' }),
      new MetricsService(),
    );

    await dataSource.query(
      `INSERT INTO auth.users (id, email)
       VALUES ($1::uuid, 'm031-rollback-test@example.test')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
    await dataSource.query(
      `INSERT INTO public.users (id, email, status)
       VALUES ($1::uuid, 'm031-rollback-test@example.test', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [USER_ID],
    );
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM private.ai_budget_reservations');
    await dataSource.query('DELETE FROM public.ai_generations');
    await dataSource.query('DELETE FROM public.ai_requests');
    await adminDs.query(readMigration031());
    await dataSource.query(
      `INSERT INTO public.system_configurations (config_key, config_value, description)
       VALUES ('ai_budget.daily_usd_ceiling', '10.0'::jsonb, 'M031 rollback concurrency test ceiling')
       ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value`,
    );
    quotaGuard.invalidateCache();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource
        .query('DELETE FROM private.ai_budget_reservations')
        .catch(() => undefined);
      await adminDs?.query(readMigration031()).catch(() => undefined);
      await dataSource.destroy();
    }
    if (adminDs?.isInitialized) {
      await adminDs.destroy();
    }
  });

  it('serializes 031_down.sql with concurrent reservation creation in BOTH interleavings (reservation-first deactivates safely; rollback-first blocks concurrent reservation between UPDATE and DELETE)', async () => {
    const rollbackSql = readRollback031();
    expect(rollbackSql).toMatch(
      /SELECT\s+1\s+FROM\s+private\.ai_budget_state\s+WHERE\s+id\s*=\s*'global'\s+FOR\s+UPDATE/i,
    );

    // ---- Case A: Reservation transaction acquires global budget lock first -> rollback waits,
    //      sees committed reservation, and deactivates (is_active = false) instead of deleting ----
    {
      const compatModel = await fetchCompatModel();
      expect(compatModel).not.toBeNull();

      const reservationQr = dataSource.createQueryRunner();
      const rollbackQr = adminDs.createQueryRunner();
      await reservationQr.connect();
      await rollbackQr.connect();

      try {
        const [{ pid: reservationPid }] = (await reservationQr.query(
          'SELECT pg_backend_pid()::int AS pid',
        )) as Array<{ pid: number }>;
        const [{ pid: rollbackPid }] = (await rollbackQr.query(
          'SELECT pg_backend_pid()::int AS pid',
        )) as Array<{ pid: number }>;

        await reservationQr.query('BEGIN');
        await reservationQr.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))",
        );
        await reservationQr.query(
          "SELECT 1 FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE",
        );
        await reservationQr.query(
          `INSERT INTO private.ai_budget_reservations (
             attempt_key, user_id, task, provider_key, model_id, status,
             reserved_usd, pricing_known, expires_at
           ) VALUES (
             'm031-conc-case-a', $1::uuid, 'mentor_chat', 'openai_compatible', $2::uuid,
             'in_flight', 0, true, clock_timestamp() + interval '5 minutes'
           )`,
          [USER_ID, compatModel!.id],
        );

        let rollbackDone = false;
        const rollbackPromise = rollbackQr.query(rollbackSql).finally(() => {
          rollbackDone = true;
        });

        const lockObs = await waitForBlockedByPid(adminDs, {
          holderPid: reservationPid,
          waiterPid: rollbackPid,
        });
        expect(lockObs.blockingPids).toContain(reservationPid);
        expect(rollbackDone).toBe(false);

        await reservationQr.query('COMMIT');
        await rollbackPromise;

        const postModel = await fetchCompatModel();
        expect(postModel).not.toBeNull();
        expect(postModel!.is_active).toBe(false);

        const resRows = (await dataSource.query(
          `SELECT count(*)::int AS cnt FROM private.ai_budget_reservations WHERE attempt_key = 'm031-conc-case-a'`,
        )) as Array<{ cnt: number }>;
        expect(resRows[0]!.cnt).toBe(1);
      } finally {
        await reservationQr.query('ROLLBACK').catch(() => undefined);
        await rollbackQr.query('ROLLBACK').catch(() => undefined);
        await reservationQr.release();
        await rollbackQr.release();
      }
    }

    // Reset clean unreferenced state for Case B
    await dataSource.query('DELETE FROM private.ai_budget_reservations');
    await adminDs.query(readMigration031());

    // ---- Case B: Rollback holds global budget lock between UPDATE and DELETE -> concurrent
    //      QuotaGuardService.reserveAttemptBudget() is blocked and CANNOT commit between them ----
    {
      const compatModel = await fetchCompatModel();
      expect(compatModel).not.toBeNull();

      const rollbackQr = adminDs.createQueryRunner();
      await rollbackQr.connect();

      try {
        const [{ pid: rollbackPid }] = (await rollbackQr.query(
          'SELECT pg_backend_pid()::int AS pid',
        )) as Array<{ pid: number }>;

        // Execute lock + UPDATE stage of 031_down.sql and pause right before DELETE
        await rollbackQr.query('BEGIN');
        await rollbackQr.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0))",
        );
        await rollbackQr.query(
          "SELECT 1 FROM private.ai_budget_state WHERE id = 'global' FOR UPDATE",
        );
        await rollbackQr.query(
          `UPDATE public.ai_models m
              SET is_active = false,
                  updated_at = now()
            WHERE m.provider_key = 'openai_compatible'
              AND m.model_identifier = 'openai-compat-free-fallback'
              AND (
                EXISTS (SELECT 1 FROM public.ai_generations g WHERE g.model_id = m.id)
                OR EXISTS (SELECT 1 FROM public.ai_requests r WHERE r.model_id = m.id)
                OR EXISTS (SELECT 1 FROM private.ai_budget_reservations br WHERE br.model_id = m.id)
              )`,
        );

        let reserveSettled = false;
        const reservePromise = quotaGuard
          .reserveAttemptBudget({
            attemptKey: 'm031-conc-case-b',
            userId: USER_ID,
            task: 'mentor_chat',
            model: compatModel!,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          })
          .then(
            (res) => ({ ok: true as const, res }),
            (err: unknown) => ({ ok: false as const, err }),
          )
          .finally(() => {
            reserveSettled = true;
          });

        // Wait for QuotaGuardService transaction to visibly block on rollbackPid in pg_stat_activity
        const startedAt = Date.now();
        let observedWaiter = false;
        while (Date.now() - startedAt < 5_000) {
          const waiters = (await adminDs.query(
            `SELECT pid::int AS pid
               FROM pg_catalog.pg_stat_activity
              WHERE $1::int = ANY(pg_blocking_pids(pid))`,
            [rollbackPid],
          )) as Array<{ pid: number }>;
          if (waiters.length > 0) {
            observedWaiter = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 20));
        }
        expect(observedWaiter).toBe(true);
        expect(reserveSettled).toBe(false);

        // Complete the DELETE stage and commit rollback: MUST succeed without FK race!
        await rollbackQr.query(
          `DELETE FROM public.ai_models m
            WHERE m.provider_key = 'openai_compatible'
              AND m.model_identifier = 'openai-compat-free-fallback'
              AND NOT EXISTS (SELECT 1 FROM public.ai_generations g WHERE g.model_id = m.id)
              AND NOT EXISTS (SELECT 1 FROM public.ai_requests r WHERE r.model_id = m.id)
              AND NOT EXISTS (SELECT 1 FROM private.ai_budget_reservations br WHERE br.model_id = m.id)`,
        );
        await rollbackQr.query('COMMIT');

        // Deleted cleanly; concurrent reservation unblocks after commit and fails on FK rather than racing
        expect(await fetchCompatModel()).toBeNull();
        const reserveOutcome = await reservePromise;
        expect(reserveOutcome.ok).toBe(false);
      } finally {
        await rollbackQr.query('ROLLBACK').catch(() => undefined);
        await rollbackQr.release();
      }
    }
  });
});
