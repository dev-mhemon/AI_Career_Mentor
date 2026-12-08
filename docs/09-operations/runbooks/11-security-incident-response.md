# Runbook 11 — Security Incident Response

## 1. Purpose
Provide deterministic containment, eradication, forensic preservation, and notification procedures for confirmed or suspected security incidents (credential leak, unauthorized access, tenant isolation concern, or supply-chain compromise).

## 2. Preconditions
- Credible alert or report of security compromise affecting application code, secrets, PostgreSQL, Redis, Supabase Auth, or third-party providers.

## 3. Required Access
- On-Call Incident Response Owner, Secrets & Signing Keys Owner, Database & Cloud Access Owner, Platform Admin, and Project Owner.

## 4. Step-by-Step Procedure
1. **Declare Incident & Assign Commander (0–15 min):**
   - Open an access-controlled incident record with UTC timeline. Preserve `X-Request-Id` / `traceparent` references and immutable logs BEFORE mutating state.
   - Never paste secrets, JWTs, passwords, or raw user PII into chat or Git.
2. **Immediate Containment:**
   - **Compromised User/Admin Account:** Suspend account (`EP-AD03` or SQL) and revoke all `private.approved_auth_sessions` + `auth.sessions` + `auth.refresh_tokens`.
   - **Compromised Server Secret / API Key:** Execute immediate rotation per [Runbook 12](12-secret-rotation.md).
   - **Compromised AI/Feature Vector:** Disable affected feature globally via `EP-AD05` (`PATCH /api/v1/admin/features`).
   - **Suspected DB / RLS Compromise:** Suspend public ingress ([Runbook 02](02-service-shutdown.md)), audit `pg_stat_activity`, `public.admin_audit_logs`, and `has_database_privilege` (`TEMP`/RLS checks from migration `030`).
3. **Forensic Investigation:**
   - Inspect `public.admin_audit_logs`, ingress logs, CI/CD audit logs, and GitHub repository activity for unauthorized commits, workflow runs, or role grants.
   - Verify baseline integrity (`python3 scripts/foundation/verify-baseline.py`).
4. **Eradication & Recovery:**
   - Deploy verified clean build from signed/reviewed commit SHA, rotate all potentially exposed credentials, and execute `R14` Redis epoch roll ([Runbook 07](07-redis-outage-recovery.md)) if shared infrastructure was affected.
5. **Post-Incident Review & Notification:**
   - Produce a blameless root-cause postmortem within 72 hours, file remediation tickets, and complete any required regulatory/user notifications authorized by the Project Owner.

## 5. Verification
- All compromised sessions/keys revoked and confirmed rejected (`401`/`403`).
- Clean build verified via CI, `/health` (`200`), `/ready` (`200`), and security regression checks.

## 6. Rollback / Recovery
- If containment actions inadvertently disrupted healthy functionality, restore verified clean artifacts and configs only after root cause is eradicated.

## 7. Escalation
- **Immediate (P0/P1):** Project Owner + On-Call Incident Response Owner + Secrets & Signing Keys Owner.
- **External (as required):** Supabase Security, hosting vendor security, legal/compliance advisor.

## 8. Evidence Requirements
- Redacted incident timeline, affected asset list, rotation timestamps, `admin_audit_logs` IDs, clean release SHA, and signed postmortem.
