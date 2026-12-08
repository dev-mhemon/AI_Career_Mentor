# Runbook 06 — Migration Failure & Database Recovery

## 1. Purpose
Contain a failed forward migration, resolve lock/connection exhaustion, and recover database availability without corrupting schema state or historical migrations.

## 2. Preconditions
- Pre-migration backup verified per [Runbook 03](03-database-backup.md).
- Direct/session SQL connection (`DATABASE_DIRECT_URL`) available.

## 3. Required Access
- Database & Cloud Access Owner and Backup & PITR Recovery Owner privileges.

## 4. Step-by-Step Procedure
1. **Stop Further Migration Steps Immediately:** Do not re-run a partially applied non-idempotent migration before inspecting database state.
2. **Capture Exact Error & Transaction State:**
   - Record the PostgreSQL SQLSTATE, statement line, and whether the migration ran inside `BEGIN ... COMMIT;` (PostgreSQL rolls back transactional DDL atomically on error).
3. **Check for Blocking Locks or `idle in transaction` Sessions:**
   ```sql
   SELECT pid, usename, state, wait_event_type, wait_event,
          now() - xact_start AS xact_age, left(query, 100)
     FROM pg_stat_activity
    WHERE datname = current_database() AND state <> 'idle'
    ORDER BY xact_age DESC NULLS LAST;
   ```
   - Cancel stuck non-critical queries (`SELECT pg_cancel_backend(<pid>);`); if an `idle in transaction` blocker exceeds `60s` (`idle_in_transaction_session_timeout`), terminate only the confirmed stuck PID (`SELECT pg_terminate_backend(<pid>);`).
4. **If an `INDEX CONCURRENTLY` Failed Mid-Build:**
   - Inspect `pg_index` for `indisvalid = false`:
     ```sql
     SELECT n.nspname, c.relname
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT i.indisvalid;
     ```
   - Drop only confirmed invalid index via `DROP INDEX CONCURRENTLY <name>;` before retrying.
5. **If Schema Was Partially Mutated Outside a Transaction:**
   - Pause new application rollout (keep previous healthy app version running or drain traffic).
   - Decide with Project Owner between: (a) reviewed forward-fix migration tested on disposable PG first, or (b) isolated PITR restore per [Runbook 04](04-pitr-recovery.md).

## 5. Verification
- Zero invalid indexes (`indisvalid = false`), zero long-held blocking locks, and `GET /health` + `GET /ready` return HTTP `200`.

## 6. Rollback / Recovery
- Execute [Runbook 04](04-pitr-recovery.md) if data or schema integrity cannot be restored cleanly with a forward fix. Never edit historical migrations `000`–`029`.

## 7. Escalation
- **L1:** Database & Cloud Access Owner.
- **L2:** Backup & PITR Recovery Owner + On-Call Incident Response Owner.
- **L3:** Project Owner (PITR cutover or forward-fix approval).

## 8. Evidence Requirements
- Redacted PostgreSQL error log, `pg_stat_activity` snapshot, resolution SQL/SHA, and post-recovery `/ready` output.
