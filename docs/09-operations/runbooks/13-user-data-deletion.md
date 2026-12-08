# Runbook 13 — User Data Deletion & Retention Purge Operations (`R08`, `R09`, `R35`)

## 1. Purpose
Operate and troubleshoot automated physical data deletion, `R08`/`R09` privacy retention purges (raw quiz answers `<= 90d`, mentor messages `<= 90d`, AI operational logs/context `<= 30d`), and `R35` OAuth provider revocation outbox processing.

## 2. Preconditions
- Alert `RetentionPurgeLagExceeded24h` fired, `MaintenanceSchedulerService` reports failures, or a user deletion request (`EP-P08`) has stuck `provider_cleanup_status = 'failed'`.

## 3. Required Access
- Database & Cloud Access Owner (read-only/privileged SQL via `DATABASE_DIRECT_URL`) and On-Call Incident Response Owner.

## 4. Step-by-Step Procedure
1. **Verify Scheduler Health & Configuration:**
   - Check `GET /ready` -> `operational.maintenance_enabled === true`.
   - Verify `DATABASE_DIRECT_URL` is configured when primary `DB_PORT=6543` (PgBouncer transaction pool cannot hold session advisory locks).
   - Inspect effective retention settings in `public.system_configurations`:
     ```sql
     SELECT config_key, config_value
       FROM public.system_configurations
      WHERE config_key IN (
        'retention.raw_response_days',
        'retention.mentor_message_days',
        'retention.ai_operational_log_days'
      );
     ```
2. **Inspect Retention Lag & Outbox Backlog (Zero PII Queries):**
   ```sql
   SELECT
     (SELECT min(created_at) FROM public.quiz_answers WHERE answer_text IS NOT NULL AND (raw_text_expires_at <= now() OR created_at <= now() - interval '90 days')) AS oldest_expired_quiz_answer,
     (SELECT min(created_at) FROM public.messages WHERE created_at <= now() - interval '90 days') AS oldest_expired_message,
     (SELECT min(created_at) FROM public.ai_requests WHERE created_at <= now() - interval '30 days') AS oldest_expired_ai_request,
     (SELECT min(created_at) FROM public.ai_context_records WHERE expires_at <= now() OR created_at <= now() - interval '30 days') AS oldest_expired_context;

   SELECT status, provider_cleanup_status, count(*)
     FROM public.account_deletion_requests
    GROUP BY 1, 2;
   ```
3. **Remediate Retention Purge Lag:**
   - Confirm no stale session advisory lock `(840100, 1)` is stuck in `pg_locks`.
   - If backlog is large, temporarily increase `PRIVACY_RETENTION_MAX_BATCHES_PER_CYCLE` (within safe bounds) or shorten `MAINTENANCE_RETENTION_INTERVAL_MS` to drain backlog without long table locks.
4. **Remediate `R35` OAuth Provider Cleanup Failures:**
   - Facebook revocation requires `FACEBOOK_APP_ACCESS_TOKEN` (or `FACEBOOK_CLIENT_ID` + `FACEBOOK_CLIENT_SECRET`).
   - Google OAuth revocation requires an encrypted OAuth token payload (`{"token":"..."}`); entries storing only OIDC `sub` remain fail-closed (`failed` until 30-day scrub) rather than falsely claiming revocation.
   - Fix missing/expired provider credentials per [Runbook 12](12-secret-rotation.md); exponential backoff (`2^attempts * 60s`, max 24h) automatically retries eligible rows.

## 5. Verification
- `acm_retention_purge_lag_seconds` drops to `0` (`< 86400`).
- All four `oldest_expired_*` queries return `NULL`.
- `account_deletion_requests` outbox retries succeed and expired payloads >30d are scrubbed.

## 6. Rollback / Recovery
- Purge deletes are intentionally irreversible for privacy compliance; never run ad-hoc `DELETE` without exact retention predicates matching `PrivacyRetentionService`.

## 7. Escalation
- **L1:** On-Call Incident Response Owner.
- **L2:** Database & Cloud Access Owner.
- **L3:** Project Owner (for any regulatory data-subject inquiry or >24h retention SLA breach).

## 8. Evidence Requirements
- Sanitized aggregate purge counts, lag seconds before/after, and `account_deletion_requests` status summary (zero user emails, phones, or message content).
