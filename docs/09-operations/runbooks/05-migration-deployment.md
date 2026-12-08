# Runbook 05 — Forward Database Migration Deployment

## 1. Purpose
Apply reviewed forward-only SQL migrations (`supabase/migrations/030_*.sql` and later) safely with zero unreviewed historical edits, minimal table locking, and pre-flight AI budget/config verification.

## 2. Preconditions
- `python3 scripts/foundation/verify-baseline.py` and `python3 scripts/alignment/verify.py` exit `0`.
- Full disposable CI verification (`database-ci.yml`) passed: fresh apply, full pgTAP (`225/225`+), boundary checks, reverse rollback to `0` tables, reapply, and post-reapply pgTAP.
- Historical migrations `000`–`029` are byte-identical (never edited after release).
- Pre-migration backup verified per [Runbook 03](03-database-backup.md).
- **Online Index Safety Rule (`R38-DB-003`):** Any future production index addition on populated high-churn tables (`ai_requests`, `messages`, `quiz_answers`, `daily_plan_items`, `ai_generations`) MUST use `CREATE INDEX CONCURRENTLY` outside a transaction block (with `lock_timeout = '5s'`) rather than blocking table writes with plain `CREATE INDEX`.

## 3. Required Access
- Database & Cloud Access Owner privileged direct/session connection (`DATABASE_DIRECT_URL`, NEVER PgBouncer transaction pooler).

## 4. Step-by-Step Procedure
1. **Verify Current Schema & Lock Headroom:**
   - Connect via `DATABASE_DIRECT_URL` and check for long-running queries or blocking locks:
     ```sql
     SELECT pid, state, now() - query_start AS duration, left(query, 80)
       FROM pg_stat_activity
      WHERE datname = current_database() AND state <> 'idle'
      ORDER BY duration DESC;
     ```
2. **Set Safe Session Guardrails:**
   - Before DDL statements, enforce bounded lock wait so DDL fails cleanly rather than queuing all application traffic:
     ```sql
     SET lock_timeout = '5s';
     SET statement_timeout = '60s';
     ```
3. **Apply Approved Forward Migration(s):**
   - Execute only reviewed forward migration files in strict lexical order (`psql "$DATABASE_DIRECT_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/<file>.sql`).
   - Confirm TypeORM runtime remains `synchronize = false` and `migrationsRun = false`.
4. **Verify Post-Migration Security & Operational Settings (`030`+):**
   ```sql
   SELECT has_database_privilege('PUBLIC', current_database(), 'TEMP') AS pub_temp,
          has_database_privilege('anon', current_database(), 'TEMP') AS anon_temp,
          has_database_privilege('authenticated', current_database(), 'TEMP') AS auth_temp,
          has_database_privilege('service_role', current_database(), 'TEMP') AS svc_temp,
          current_setting('idle_in_transaction_session_timeout') AS idle_tx_timeout;
   ```
5. **Verify `ai_budget.daily_usd_ceiling` Preflight:**
   - Check whether an owner-approved daily USD ceiling exists in `public.system_configurations`:
     ```sql
     SELECT config_key, config_value FROM public.system_configurations
      WHERE config_key IN ('ai_budget.daily_usd_ceiling', 'ai_budget.monthly_usd_ceiling');
     ```
   - If seeding for the first time with explicit owner approval, use `supabase/seeds/ai_budget_ceiling.example.sql` out-of-band.

## 5. Verification
- Migration completes with exit code `0` and zero unexpected errors.
- `pub_temp=f, anon_temp=f, auth_temp=f, svc_temp=t`, `idle_tx_timeout=1min`.
- Autovacuum `reloptions` present on `ai_requests`, `messages`, `quiz_answers`, `ai_context_records`.
- Backend `GET /health` and `GET /ready` return HTTP `200`.

## 6. Rollback / Recovery
- Never blindly execute destructive down-migrations on production without backup/PITR approval.
- If a migration fails mid-flight or causes regression, execute [Runbook 06](06-migration-failure-and-db-recovery.md).

## 7. Escalation
- **L1:** Database & Cloud Access Owner.
- **L2:** Backup & PITR Recovery Owner + On-Call Incident Response Owner.
- **L3:** Project Owner (for PITR restore or forward-fix approval).

## 8. Evidence Requirements
- Migration filename(s), SHA-256 hashes, UTC start/end timestamps, exit codes, and post-migration verification query results archived in deployment log.
