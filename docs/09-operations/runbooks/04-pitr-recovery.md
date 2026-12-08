# Runbook 04 — PITR Disaster Recovery (`R23`)

## 1. Purpose
Restore PostgreSQL to a precise point in time into an isolated recovery project while proving `RPO < 5 minutes`, `RTO < 30 minutes`, intact schema/catalog counts, and safe non-production verification.

## 2. Preconditions
- PITR enabled on source project with WAL coverage across target recovery timestamp `T_target`.
- **CRITICAL PROHIBITION (`R23`):** NEVER replay `019_tests.sql` or `020_gaps_and_alignment.sql` DDL against a post-`020` restored database.
- Isolated recovery Supabase/PostgreSQL project available (never overwrite live production during a drill).

## 3. Required Access
- Backup & PITR Recovery Owner and Database & Cloud Access Owner privileges.

## 4. Step-by-Step Procedure
1. **Record Target & Start Time (`T_start`):**
   - For scheduled drills: write monotonic synthetic sentinel rows (`sentinel_seq`, `committed_at_utc`) every 30s on staging prior to cutoff, recording `S_source_max` and `T_source_max`.
   - For real incidents: freeze application writes (scale backend to `0` or suspend ingress per [Runbook 02](02-service-shutdown.md)) and record exact incident timestamp `T_target`.
2. **Initiate Isolated PITR Restore:**
   - Trigger Supabase PITR restore to `T_target` into an isolated recovery instance. Record `T_ready` when PostgreSQL accepts connections (`RTO = T_ready - T_start`; target `< 30 minutes`).
3. **Run Read-Only Catalog & Migration Verification:**
   ```sql
   SELECT
     (SELECT count(*) FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS public_tables,
     (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e') AS public_enums,
     (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'private') AS private_functions,
     current_setting('idle_in_transaction_session_timeout') AS idle_tx_timeout;
   ```
   - Confirm `public_tables = 50`, `public_enums = 45`, `private_functions >= 22`, and verify TEMP privilege revocation (`has_database_privilege('authenticated', current_database(), 'TEMP') = false`).
   - For drills: query latest recovered sentinel (`T_recovered_max`) and compute `RPO = T_source_max - T_recovered_max` (target `< 5 minutes`).
4. **Isolated Application Smoke Test:**
   - Boot a single temporary backend pointing to the restored DB with **strict isolation**:
     - Dedicated disposable Redis (NEVER shared staging/production Redis).
     - `AI_EXECUTION_MODE=synthetic`, `TECH_UPDATE_SCHEDULER_ENABLED=false`, `MAINTENANCE_SCHEDULER_ENABLED=false`, and ALL live AI/email/SMS keys unset.
   - Verify `GET /health` returns HTTP `200`. Tear down temporary smoke instance immediately afterward.
5. **Production Cutover (Incident Only):**
   - Execute Redis `R14` epoch rotation ([Runbook 07](07-redis-outage-recovery.md)) before reopening traffic, update `DB_HOST`/`DATABASE_DIRECT_URL` to promoted recovery instance, and follow [Runbook 01](01-service-startup.md).

## 5. Verification
- `RPO < 5 minutes` and `RTO < 30 minutes` recorded and met.
- Read-only catalog counts and security privileges match baseline `000`–`030`+.
- Zero accidental outbound AI/email/SMS calls during drill verification.

## 6. Rollback / Recovery
- If recovery timestamp `T_target` still contains corruption, repeat PITR restore to an earlier `T_target` in a fresh recovery instance.

## 7. Escalation
- **L1:** Backup & PITR Recovery Owner.
- **L2:** Database & Cloud Access Owner + On-Call Incident Response Owner.
- **L3:** Project Owner (mandatory sign-off before production cutover).

## 8. Evidence Requirements
- Redacted recovery report containing: `T_start`, `T_target`, `T_ready`, measured `RTO`, measured `RPO`, read-only catalog query outputs, and operator sign-off.
