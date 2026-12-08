# Runbook 01 — Service Startup

## 1. Purpose
Bring PostgreSQL, Redis, the NestJS backend API/worker runtime, and the Next.js frontend online in dependency order with fail-closed readiness verification.

## 2. Preconditions
- Release candidate Git SHA verified green on CI (`governance`, `frontend`, `backend`, `security-e2e`, `database-ci`).
- All required environment variables from [config-register.md](../../00-governance/config-register.md) provisioned in the target secret manager (zero `replace_*` placeholders).
- Database migrations through latest approved forward migration (`000`–`030`+) already applied.
- Redis configured with `maxmemory-policy noeviction`, TLS (`rediss://`), and authentication credentials (production).

## 3. Required Access
- Deployment orchestrator access (read/deploy) for backend and frontend services.
- Read-only SQL access to verify migration state and `public.system_configurations`.
- Metrics bearer token (`METRICS_AUTH_TOKEN`) or internal network access to `/health`, `/ready`, and `/metrics`.

## 4. Step-by-Step Procedure
1. **Verify PostgreSQL Availability:** Confirm primary database and direct/session pooler (`DATABASE_DIRECT_URL`) accept connections (`SELECT 1`). Confirm `idle_in_transaction_session_timeout` is `60s`.
2. **Verify Redis Availability & Epoch:** Confirm Redis responds to `PING` and `CONFIG GET maxmemory-policy` returns `noeviction`.
   - On a **brand-new zero-traffic** environment only, run one pre-traffic bootstrap step with `IDEMPOTENCY_BOOTSTRAP_ON_INIT=true` so `idempotency:epoch` is seeded (`NX`). Never enable `IDEMPOTENCY_BOOTSTRAP_ON_INIT` on serving replicas.
3. **Verify AI Budget Preflight:** Query `public.system_configurations` for `ai_budget.daily_usd_ceiling`. If absent, background AI generation remains fail-closed until seeded per [Runbook 09](09-ai-budget-exhaustion.md).
4. **Start Backend API & Worker Replicas:** Launch NestJS backend instances with identical `R31` auth abuse settings and `IDEMPOTENCY_REDIS_EPOCH`. Wait for `validateConfiguration()` startup checks to pass.
5. **Gate Ingress on Readiness:** Poll `GET /ready` until HTTP `200` (`status: "ready"`, `checks.database: "ok"`, `checks.queue: "ok"`, `checks.redis: "ok"`).
6. **Start Frontend Runtime:** Launch Next.js runtime with production `NODE_ENV=production`, `NEXT_PUBLIC_SITE_URL` (`https://`), and `NEXT_PUBLIC_API_URL` (`https://`).
7. **Open Public Ingress:** Route production traffic to verified healthy replicas.

## 5. Verification
- `GET /health` returns HTTP `200` with `{"status":"ok","version":"1.5.1","checks":{"database":"ok","queue":"ok"}}`.
- `GET /ready` returns HTTP `200` with `checks.redis === "ok"` and expected `operational` flags.
- `GET /metrics` (authenticated) reports `acm_dependency_ready{dependency="database"} 1`, `queue 1`, `redis 1`.
- Frontend `/login` and `/manifest.webmanifest` return HTTP `200` with `Content-Security-Policy` nonce header and `Strict-Transport-Security`.

## 6. Rollback / Recovery
- If `validateConfiguration()` fails, inspect sanitized startup error message (no secrets logged), correct missing/invalid secret or URL, and redeploy.
- If `GET /ready` returns `503`, keep ingress closed and branch to [Runbook 06](06-migration-failure-and-db-recovery.md) (DB), [Runbook 07](07-redis-outage-recovery.md) (Redis), or [Runbook 14](14-worker-failure-recovery.md) (Queue).

## 7. Escalation
- **L1 (0–15 min):** On-Call Incident Response Owner.
- **L2 (15–30 min):** Destination Infrastructure Owner / Database & Cloud Access Owner.
- **L3 (>30 min):** Project Owner (release hold decision).

## 8. Evidence Requirements
- Record release Git SHA, UTC start/ready timestamps, redacted `/health` and `/ready` JSON outputs, and verification operator name in the deployment log.
