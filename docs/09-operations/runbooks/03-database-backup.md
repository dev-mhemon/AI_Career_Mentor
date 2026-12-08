# Runbook 03 — Database Backup & WAL Archiving

## 1. Purpose
Ensure continuous Point-in-Time Recovery (PITR) WAL archiving and periodic verified logical backups meet C06 §18 (`RPO < 5 minutes`, `RTO < 30 minutes`).

## 2. Preconditions
- Hosted PostgreSQL/Supabase tier with PITR enabled (staging and production).
- Encrypted off-instance backup storage with restricted IAM access.
- Zero production dumps stored on developer workstations or inside Git repositories.

## 3. Required Access
- Backup & PITR Recovery Owner credentials (Supabase project admin / cloud backup console read/verify).

## 4. Step-by-Step Procedure
1. **Verify Continuous WAL Archiving (Daily Check):**
   - Inspect Supabase Dashboard -> Database -> Backups -> Point in Time Recovery status; confirm WAL archiving status is `Active` and latest archived WAL timestamp is `< 5 minutes` old.
2. **Verify Scheduled Base Backups:**
   - Confirm daily automated base backups completed without error and retention meets policy (`>= 7` days staging, `>= 30` days production).
3. **On-Demand Pre-Change Logical Snapshot (Before Major Migrations):**
   - Execute schema-only or encrypted custom-format snapshot against a read replica or low-traffic window using `pg_dump --format=custom --no-owner --no-privileges` into an encrypted cloud bucket (never local unencrypted disk):
     ```bash
     pg_dump "$DATABASE_DIRECT_URL" --format=custom --schema=public --schema=private --no-owner --no-privileges | gzip > pre-migration-<YYYYMMDD-HHMM>.dump.gz
     ```
   - Generate SHA-256 checksum of the encrypted backup object and upload to immutable backup storage; immediately delete temporary local staging file.
4. **Verify Backup Integrity:** Periodically restore latest backup into an isolated disposable environment following [Runbook 04](04-pitr-recovery.md).

## 5. Verification
- PITR panel shows green continuous WAL archiving (`lag < 5 minutes`).
- Pre-change backup archive exists in encrypted storage with non-zero size and recorded SHA-256 digest.
- No credentials or raw user data written to terminal logs or repository directories.

## 6. Rollback / Recovery
- If WAL archiving stalls or fails, pause non-essential schema changes immediately, open a priority support ticket with the database provider, and trigger an encrypted logical snapshot until WAL archiving resumes.

## 7. Escalation
- **L1:** Backup & PITR Recovery Owner.
- **L2:** Database & Cloud Access Owner + Supabase/Cloud Support.

## 8. Evidence Requirements
- Monthly/pre-release backup status record containing: timestamp (UTC), latest WAL archive timestamp, backup retention setting, checksum of any pre-migration dump, and last PITR drill date.
