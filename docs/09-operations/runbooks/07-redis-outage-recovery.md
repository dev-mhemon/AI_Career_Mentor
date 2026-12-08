# Runbook 07 — Redis Outage & Loss-Epoch Recovery (`R14`, `R31`)

## 1. Purpose
Recover safely from Redis unavailability, restarts, failovers, or snapshot restores while preserving `R14` idempotency loss-epoch safety and `R31` auth abuse control integrity.

## 2. Preconditions
- Standalone Redis 7+ configured with `maxmemory-policy noeviction`, TLS (`rediss://`), and authentication.
- `GET /ready` reports `checks.redis === "error"` or API returns fail-closed `503 SERVICE_UNAVAILABLE` on rate-limited/idempotent/auth routes.

## 3. Required Access
- Destination Infrastructure Owner, On-Call Incident Response Owner, and Secrets & Signing Keys Owner (to update `IDEMPOTENCY_REDIS_EPOCH` across all backend replicas).

## 4. Step-by-Step Procedure
1. **Confirm Scope of Outage (Transient Network vs State Loss):**
   - Check Redis uptime (`INFO server` -> `uptime_in_seconds`), memory policy (`CONFIG GET maxmemory-policy` must be `noeviction`), and presence of `idempotency:epoch` (`GET idempotency:epoch`).
   - **Case A — Transient Network / Connection Blip (No State Loss, `idempotency:epoch` intact):** Restore Redis connectivity; `RedisThrottlerStorage`, `AuthAbuseControl`, and `IdempotencyService` reconnect lazily and `GET /ready` returns `200`.
   - **Case B — Flush, Restart Without Persistence, Eviction, or Backup Restore (`R14` Loss-Epoch Barrier):** Proceed strictly through steps 2–5 below.
2. **Mandatory Pre-Restore Traffic Fence:**
   - **BEFORE** any restored Redis snapshot/RDB/AOF accepts application traffic, suspend ingress and stop/scale down serving instances (or roll every serving instance to a brand-new `IDEMPOTENCY_REDIS_EPOCH = E_new`). Never expose a restored Redis carrying an old `idempotency:epoch` to serving traffic.
3. **Confirm Pre-Loss Handler Termination / Write Fence:**
   - Confirm every pre-loss backend container/process has exited (or enforce an active DB write fence on `public.ai_requests`). Elapsed HTTP/statement timeouts alone are NOT proof of termination.
4. **Roll Every Serving Instance to `E_new`:**
   - Update `IDEMPOTENCY_REDIS_EPOCH = E_new` consistently across ALL backend replicas (leaving `IDEMPOTENCY_BOOTSTRAP_ON_INIT` unset/`false`). Verify every instance expects `E_new`.
5. **Reconcile or Wait Replay Window, Then Acknowledge `E_new`:**
   - Either restore missing open replay records (with original response & remaining deadline) OR wait the longest configured `IDEMPOTENCY_TTL_SECONDS` (`86,400s` default) before executing `acknowledgeEpoch(E_new)` and reopening ingress.
6. **`R31` Auth Policy Change (If Changing Limits):**
   - Stop old-policy Auth helper operations and wait the longest old TTL window (OTP validity, resend cooldown, send window, login window, or lockout) before starting all instances with identical new `R31` settings. Never delete the live policy marker to bypass the quiet window.

## 5. Verification
- `GET /ready` returns HTTP `200` (`checks.redis === "ok"`).
- `GET idempotency:epoch` matches `IDEMPOTENCY_REDIS_EPOCH` across all replicas.
- `CONFIG GET maxmemory-policy` confirms `noeviction`.
- Synthetic authenticated smoke test succeeds with HTTP `200` and rate-limit headers/accounting working.

## 6. Rollback / Recovery
- If `E_new` fails validation on any replica, keep ingress fenced (`503`), align `IDEMPOTENCY_REDIS_EPOCH` across every replica, and re-verify before opening traffic.

## 7. Escalation
- **L1:** On-Call Incident Response Owner.
- **L2:** Destination Infrastructure Owner + Redis/Cloud Support.
- **L3:** Project Owner (for downtime vs reconciliation window decision).

## 8. Evidence Requirements
- Incident timeline (UTC), Redis `INFO server` / `maxmemory-policy` output, confirmed handler termination log, new epoch identifier `E_new` (non-secret), and post-recovery `/ready` output.
