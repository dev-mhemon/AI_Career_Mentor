# Runbook 12 — Secret & Credential Rotation

## 1. Purpose
Rotate application signing keys, encryption keys, Redis/DB credentials, provider API keys, and platform admin credentials cleanly without logging secrets or breaking fail-closed invariants.

## 2. Preconditions
- New high-entropy secret generated via CSPRNG (`>= 32` random bytes / 64 hex chars where required; never `replace_*`).
- Coordinated maintenance window for secrets that affect active Redis namespaces or in-flight encrypted payloads.

## 3. Required Access
- Secrets & Signing Keys Owner (secret manager write access), Deployment orchestrator access, and Database & Cloud Access Owner (for DB/admin credentials).

## 4. Step-by-Step Procedure
1. **Classify Secret Impact Before Rotating:**
   - **Stateless API Keys (`GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `TEXTBEE_API_KEY`, `METRICS_AUTH_TOKEN`, `FACEBOOK_APP_ACCESS_TOKEN`):**
     1. Mint new key in provider console alongside old key.
     2. Update secret manager and perform rolling restart of backend replicas.
     3. Verify `GET /ready` `200` and confirm new key usage in provider dashboard.
     4. Revoke old key in provider console.
   - **`AUTH_HMAC_SECRET` / `AUTH_OTP_HMAC_SECRET` (Stateful `R31` Redis Keys):**
     - Rotating `AUTH_HMAC_SECRET` changes the Redis keyspace and resets active rate-limit/lockout counters. Coordinate with [Runbook 07](07-redis-outage-recovery.md) quiet window or accept deliberate counter reset only under security incident response. Deploy identically across ALL replicas simultaneously.
   - **`DELETION_RECEIPT_SECRET`:**
     - Rotate in secret manager and roll replicas; note previously issued short-lived deletion receipt tokens expire and users re-authenticate if needed.
   - **`PROVIDER_CLEANUP_ENCRYPTION_KEY` (`R35` AES-256-GCM Outbox):**
     - First drain `public.account_deletion_requests` outbox (`ProviderCleanupService.processOutboxBatch`) until zero pending encrypted payloads remain, THEN rotate key in secret manager and roll replicas (prevents decrypt failure on queued outbox rows).
   - **Redis Password (`AUTH_REDIS_URL`, `IDEMPOTENCY_REDIS_URL`, `REDIS_CLUSTER_NODES`):**
     - Add secondary ACL user/password in Redis, roll backend replicas to new `rediss://user:newpass@host:port`, verify `GET /ready` `200`, then remove old Redis ACL user.
   - **Supabase Service Role / DB Password / Platform Admin Password:**
     - For platform admin password/email rotation, execute the documented SQL rotation block in [supabase/seeds/admin_bootstrap.sql](../../../supabase/seeds/admin_bootstrap.sql), which atomically revokes `private.approved_auth_sessions`, `auth.refresh_tokens`, and `auth.sessions`.

## 5. Verification
- Every backend replica passes `validateConfiguration()` and serves `GET /ready` HTTP `200`.
- Old credentials confirmed revoked/rejected by target provider/service.
- Zero secrets printed in terminal history, CI logs, or Git working tree.

## 6. Rollback / Recovery
- Keep old stateless provider key active until rolling restart completes; if rollout fails, revert secret manager pointer to prior version, diagnose, and retry before revoking old key.

## 7. Escalation
- **L1:** Secrets & Signing Keys Owner.
- **L2:** Destination Infrastructure Owner / Database & Cloud Access Owner.
- **L3:** Project Owner (for emergency JWT secret or `PROVIDER_CLEANUP_ENCRYPTION_KEY` rotation).

## 8. Evidence Requirements
- Secret name (NEVER value), rotation reason (scheduled vs incident), UTC rollover/revocation timestamps, and `/ready` verification confirmation.
