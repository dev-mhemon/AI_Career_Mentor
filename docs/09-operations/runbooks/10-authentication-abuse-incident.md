# Runbook 10 — Authentication Abuse Incident

## 1. Purpose
Contain OTP flooding, credential stuffing, login brute-force, or session hijack attempts while maintaining anti-enumeration invariants and zero secret/PII leakage.

## 2. Preconditions
- Alert `AuthRateLimitingSpike` fired, unusual SMS/email verification volume reported, or anomalous 401/429 spikes observed on `/api/v1/auth/*`.

## 3. Required Access
- On-Call Incident Response Owner, Platform Admin (`EP-AD03` user suspension), and Edge/WAF/Ingress operator access.

## 4. Step-by-Step Procedure
1. **Verify `R31` & Global Throttler Enforcement:**
   - Confirm `GET /ready` shows `checks.redis === "ok"` (both `AuthAbuseControl` and `AppThrottlerGuard` enforce limits atomically in Redis and fail closed if Redis is down).
   - Verify `AUTH_TRUSTED_PROXY_CIDRS` matches actual ingress/CDN proxy IPs so attackers cannot spoof `X-Forwarded-For`.
2. **Identify Attack Pattern (Metadata Only):**
   - Inspect structured HTTP metrics (`acm_http_requests_total{route=~"/api/v1/auth/.*"}`) and WAF/ingress logs for offending source IPs/ASNs targeting `/auth/register`, `/auth/login`, `/auth/resend-otp`, or `/auth/forgot-password`.
   - Confirm SMS (TextBee) and Email (Resend) spend/quota dashboards are not being drained by distributed IP rotation.
3. **Contain Abuse:**
   - Apply edge/WAF IP/ASN rate limits or blocks for clear botnet sources.
   - For targeted compromised accounts: suspend account via `EP-AD03` (`POST /api/v1/admin/users/:id/suspend`) and revoke all sessions in `private.approved_auth_sessions` + `auth.sessions`:
     ```sql
     UPDATE private.approved_auth_sessions
        SET revoked_at = clock_timestamp(), updated_at = clock_timestamp()
      WHERE user_id = '<TARGET_UUID>'::uuid AND revoked_at IS NULL;
     ```
4. **Verify Revocation Consistency (`R38-SEC-005`):**
   - Confirm revoked sessions receive `401 INVALID_TOKEN` across both normal protected routes (`AccessGuard`) and `POST /api/v1/auth/sync`.
5. **If `R31` Thresholds Must Be Tightened:**
   - Follow the coordinated quiet-window procedure in [Runbook 07](07-redis-outage-recovery.md) (never mix conflicting `R31` settings across instances).

## 5. Verification
- 4xx/429 spike subsides; SMS/email delivery volume returns to baseline.
- Legitimate user login and OTP verification remain functional (`200 OK`).

## 6. Rollback / Recovery
- Remove temporary WAF rules after abuse subsides; lift account suspension via `EP-AD04` only after identity verification.

## 7. Escalation
- **L1:** On-Call Incident Response Owner.
- **L2:** Destination Infrastructure Owner (WAF/CDN) + Secrets Owner (if token/key compromise suspected).
- **L3:** Project Owner (security incident escalation -> [Runbook 11](11-security-incident-response.md)).

## 8. Evidence Requirements
- Attack window UTC timestamps, anonymized source IP/ASN summary, SMS/email volume delta, WAF actions, and `admin_audit_logs` IDs (zero passwords, OTPs, JWTs, or raw contacts).
