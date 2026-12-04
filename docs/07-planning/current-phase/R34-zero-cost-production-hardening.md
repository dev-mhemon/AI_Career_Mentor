# R34 — Zero-Cost Production Security and Infrastructure Hardening

- **Task ID:** `R34-ZERO-COST-PRODUCTION-HARDENING`
- **Status:** `IMPLEMENTED` / `EXECUTED` locally (CI pending on PR; separate owner review & acceptance required; **NOT production-ready**)
- **Worktree:** `E:\AI_Career_Mentor-r34-hardening`
- **Branch:** `fix/r34-zero-cost-production-hardening`
- **Base Commit (`origin/main`):** `70dfea4fe50b62d1924a444dd2d79c6e3476a2c5` (post-PR #76)
- **External AI / Cloud Expenditure:** `$0.00` (all AI API keys cleared during verification; zero external API calls)
- **Governance Scope:** Zero modifications to `planning/reviewed-baseline/`, C01–C09 specifications, `supabase/migrations/`, `supabase/rollbacks/`, or the original eight `supabase/tests/database/` suites.

---

## 1. Part A — Preserved Legacy Local Files Disposition

Before creating the isolated R34 worktree, all existing worktrees and uncommitted local files were audited and preserved untouched (none were deleted, overwritten, stashed, or mixed into R34):

| # | Full Path | Worktree / Branch | Git Status | In `origin/main`? | Disposition |
|---|---|---|---|---|---|
| 1 | `E:\AI_Career_Mentor\docs\00-governance\START-HERE.md` | Primary (`qualify/r32-app-ux-ai-live-local-slice-03b`, `accac07e`) | Modified | Yes (stale pre-PR #74 local diff) | Preserved untouched in primary worktree; R34 updates `START-HERE.md` cleanly from `origin/main` on the R34 branch only. |
| 2 | `E:\AI_Career_Mentor\docs\07-planning\current-phase\R32-APP-UX-AI-live-local-slice-03b.md` | Primary (`qualify/r32-app-ux-ai-live-local-slice-03b`, `accac07e`) | Untracked | No | Preserved untouched in primary worktree; historical Slice 03B-Local report (optional separate docs-only archival PR). |
| 3 | `E:\AI_Career_Mentor\docs\07-planning\current-phase\R32-APP-UX-AI-slice-03b-readiness-decisions.md` | Primary (`qualify/r32-app-ux-ai-live-local-slice-03b`, `accac07e`) | Untracked | No | Preserved untouched in primary worktree; historical PR #72 review & D1–D4 decision memo (optional separate docs-only archival PR). |
| 4 | `E:\AI_Career_Mentor-r32-live-retest\docs\07-planning\current-phase\R32-APP-UX-AI-live-local-retest-post-cooldown-language.md` | `r32-live-retest` (`qualify/r32-slice-03b-live-retest`, `6bc85445`) | Untracked | No | Preserved untouched in `r32-live-retest` worktree; historical post-PR #74 targeted retest report (optional separate docs-only archival PR). |

---

## 2. R33 Production-Readiness Findings Addressed

R34 remediates four zero-cost engineering and security blockers identified in the R33 Production Readiness Gap Assessment:

1. **Database Transport, Pooling, and Timeout Hardening** — `TypeOrmModule` previously lacked PostgreSQL SSL/TLS enforcement, CA verification, pool bounds, idle timeout, and statement timeout.
2. **Fail-Closed Production Environment, CORS, and HTTP Security Headers** — `resolveCorsOrigin()` previously defaulted to `origin: true` when `CORS_ALLOWED_ORIGINS` was unset, `validateConfiguration()` allowed `http:` `SUPABASE_URL` and `MAILPIT_URL` in production, and neither the NestJS backend nor Next.js frontend set standard HTTP security headers (`HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) or disabled `X-Powered-By`.
3. **Automated Privacy Retention & Provider Cleanup Maintenance Schedulers (`R08`, `R09`, `R35`)** — `PrivacyRetentionService.purgeExpiredData()` and `ProviderCleanupService.processOutboxBatch()` existed as services but had no runtime scheduler, distributed advisory lock coordination, or graceful shutdown lifecycle.
4. **Production Backend Container Packaging** — No hardened multi-stage `backend/Dockerfile` or `backend/.dockerignore` existed for reproducible non-root container builds and deployments.

---

## 3. Technical Implementation & Security Decisions

### 3.1 Pillar 1 — Database Security (`backend/src/config.ts`, `backend/src/app.module.ts`, `backend/.env.example`)

- Added `isProductionEnvironment(source)` evaluating `NODE_ENV`, `APP_ENV`, `VERCEL_ENV`, `DEPLOY_ENV`, and `ENVIRONMENT` against `/^(?:prod|production|live)$/i`.
- Added `readDatabaseRuntimeConfiguration(source)` and `buildTypeOrmPostgresOptions(source)` wired into `TypeOrmModule.forRootAsync` in `backend/src/app.module.ts` (preserving `entities: []`, `migrations: []`, `migrationsRun: false`, `synchronize: false` per D001).
- **TLS & CA Enforcement:**
  - Production and non-loopback `DB_HOST` default to `ssl: { rejectUnauthorized: true }`.
  - Production rejects `DB_SSL=false`, `DB_SSL=disable`, invalid `DB_SSL`, and `DB_SSL_REJECT_UNAUTHORIZED=false` at startup.
  - Supports `DB_SSL_CA` (inline PEM, with escaped `\n` normalization) OR `DB_SSL_CA_PATH` (readable PEM file); rejects conflicting simultaneous settings, unreadable files, and non-PEM content.
  - Preserves loopback (`127.0.0.1`, `localhost`, `::1`, `[::1]`) non-TLS behavior in non-production development/test environments.
- **Bounded Pool & Timeouts:**
  - `DB_POOL_MAX`: default `15` (bounds `1..100`)
  - `DB_POOL_IDLE_TIMEOUT_MS`: default `30000` (bounds `1000..300000`)
  - `DB_CONNECTION_TIMEOUT_MS`: default `5000` (bounds `1000..60000`)
  - `DB_STATEMENT_TIMEOUT_MS`: default `15000` (bounds `1000..120000`, passed as `extra.statement_timeout`)

### 3.2 Pillar 2 — HTTP & Environment Security (`backend/src/config.ts`, `backend/src/common/http.ts`, `backend/src/main.ts`, `frontend/next.config.ts`)

- **Fail-Closed Production CORS:** `resolveCorsAllowedOrigins()` / `resolveCorsOrigin()` rejects missing, blank, or non-`https:` `CORS_ALLOWED_ORIGINS` in production (never falls back to `origin: true`). Non-production preserves `origin: true` when unset.
- **Production Environment Guards (`validateConfiguration()`):**
  - Enforces `https:` protocol on `SUPABASE_URL` and `SUPABASE_JWKS_URL` (if set) in production.
  - Rejects any non-empty `MAILPIT_URL` in production.
  - Validates database runtime config, maintenance scheduler config, and CORS allowlist at startup.
- **Backend HTTP Security Headers (`backend/src/common/http.ts`):**
  - Disables Express `x-powered-by`.
  - Sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()` on every response.
- **Frontend Next.js Security Headers (`frontend/next.config.ts`):**
  - Sets `poweredByHeader: false` and `async headers()` for `source: '/(.*)'` via `buildFrontendSecurityHeaders()`.
  - Applies `Strict-Transport-Security`, `Content-Security-Policy` (including `default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and production omission of `'unsafe-eval'` and loopback `http:` origins), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

### 3.3 Pillar 3 — Automated Maintenance Schedulers (`backend/src/account/services/maintenance-scheduler.service.ts`, `backend/src/account/account.module.ts`, `backend/src/auth/services/database.service.ts`)

- Coordinates periodic execution of BOTH:
  1. `PrivacyRetentionService.purgeExpiredData({ batchSize })` (`R08`, `R09`, PRD §52)
  2. `ProviderCleanupService.processOutboxBatch({ batchSize })` (`R35`)
- **Configuration (`readMaintenanceSchedulerConfiguration()`):**
  - `MAINTENANCE_SCHEDULER_ENABLED`: defaults to `true` in production and **fails closed** if explicitly set to `false` in production; defaults to `false` in non-production (`development`, `test`, `staging`) so automated test suites never run destructive maintenance operations.
  - `RETENTION_PURGE_INTERVAL_MS`: default `21600000` (6h; bounds `60000..86400000`).
  - `PROVIDER_CLEANUP_INTERVAL_MS`: default `300000` (5m; bounds `30000..3600000`).
  - `MAINTENANCE_RETENTION_BATCH_SIZE`: default `500` (bounds `1..1000`).
  - `MAINTENANCE_PROVIDER_CLEANUP_BATCH_SIZE`: default `25` (bounds `1..100`).
- **Distributed Advisory-Lock Architecture:**
  - Uses two distinct PostgreSQL session advisory lock key pairs (`pg_try_advisory_lock($1::int, $2::int)` / `pg_advisory_unlock($1::int, $2::int)`) on a dedicated `QueryRunner` connection per run:
    - `RETENTION_PURGE_ADVISORY_LOCK_KEY = [840100, 1]`
    - `PROVIDER_CLEANUP_ADVISORY_LOCK_KEY = [840100, 2]`
  - Separate keys allow retention purge and provider cleanup to run independently without blocking each other, while preventing duplicate execution of the same job across horizontally scaled replicas (`skipped_locked`).
  - Per-job in-process overlap guards prevent overlapping timer ticks within one instance (`skipped_in_flight`).
  - `finally` blocks guarantee `pg_advisory_unlock` and `qr.release()` even when underlying database operations throw exceptions.
  - Implements `OnApplicationBootstrap`, `BeforeApplicationShutdown`, and `OnModuleDestroy`: creates `.unref()` interval timers, stops timers on shutdown, and awaits in-flight runs via `Promise.allSettled` before exit.
  - Emits sanitized structured JSON logs containing only event/job name, status, duration, aggregate numeric counts, and sanitized `errorName` — never raw error messages, emails, phone numbers, tokens, or SQL payloads.

### 3.4 Pillar 4 — Production Backend Dockerfile (`backend/Dockerfile`, `backend/.dockerignore`)

- Multi-stage `node:24.19.0-alpine` image matching CI Node version:
  1. `deps`: reproducible `npm ci --ignore-scripts`
  2. `builder`: compiles NestJS TypeScript via `npm run build`
  3. `prod-deps`: installs production-only runtime dependencies (`npm ci --omit=dev --ignore-scripts && npm cache clean --force`)
  4. `runner`: copies only `package.json`, production `node_modules`, and `dist/` owned by `node:node`
- Runs as non-root `USER node` (UID `1000`), exposes `3200`, sets `STOPSIGNAL SIGTERM`, executes `CMD ["node", "dist/main.js"]` directly as PID 1 for NestJS shutdown hooks, and defines a zero-dependency Node `fetch` `HEALTHCHECK` against `http://127.0.0.1:${PORT}/health`.
- `backend/.dockerignore` excludes `.env`, `.env.*` (except `.env.example`), `node_modules`, `dist`, tests, coverage, logs, and git metadata.

---

## 4. Verification Evidence (Local Execution, `$0.00` Spend)

All commands ran inside `E:\AI_Career_Mentor-r34-hardening` with `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY` cleared from the shell environment:

| Check | Command | Result | Exit Code |
|---|---|---|---|
| Backend ESLint | `cd backend && npm run lint` | PASS (`0` errors, `0` warnings) | `0` |
| Backend TypeScript | `cd backend && npx tsc --noEmit` | PASS | `0` |
| Backend Build | `cd backend && npm run build` | PASS | `0` |
| Backend Unit & Integration Suite | `cd backend && npm test` | **PASS (`90/90` files, `1,226/1,226` tests)** — includes `12` new tests in `src/r34-production-hardening.spec.ts` | `0` |
| Frontend ESLint | `cd frontend && npm run lint` | PASS (`0` errors) | `0` |
| Frontend Vitest Suite | `cd frontend && npx vitest run --maxWorkers=2` | **PASS (`93/93` files, `1,212/1,212` tests)** — includes `2` new tests in `src/lib/security-headers.test.ts` | `0` |
| Frontend Next.js Production Build | `cd frontend && npm run build` | PASS (`Next.js 16.3.8`, TypeScript + `18/18` static pages) | `0` |
| Frontend TypeScript | `cd frontend && npx tsc --noEmit` | PASS | `0` |
| Docker Production Image Build & Inspection | `docker build -f backend/Dockerfile -t ai-career-mentor-backend:r34-verify backend` + `docker inspect` + `docker run --rm --entrypoint sh` + `docker rmi` | **PASS**: `User=node` (`uid=1000`), `StopSignal=SIGTERM`, `HEALTHCHECK` on `/health`, `CMD ["node","dist/main.js"]`, `DIST_MAIN_OK`, `NO_ENV_OK`, `NO_SRC_OK`, `NO_DEVDEPS_OK`; temp image removed | `0` |
| Immutable Baseline Verifier | `python scripts/foundation/verify-baseline.py` | PASS (`179` reviewed entries, `21` forward / `21` rollback / `8` TAP suites byte-identical; `022..027` registered) | `0` |
| Alignment & Link Verifier | `python scripts/alignment/verify.py` | PASS (`9` exact hashes, historical equality, maintained links, baseline/SQL invariants) | `0` |
| Whitespace / Patch Check | `git diff --check` | PASS | `0` |

---

## 5. Known Limitations & Remaining Production Blockers

R34 hardens application-level security, maintenance automation, and container packaging at `$0.00` cost, **but the system is NOT yet production-ready**. The following blockers remain outside R34 scope:

1. **Hosted Cloud Infrastructure Provisioning:** Managed PostgreSQL/Supabase production project, dedicated Redis 7+ (`noeviction`) instance for auth abuse control & `R14` idempotency, backend container hosting, frontend hosting, DNS/TLS certificates, and secret manager integration.
2. **Live Billing-Enabled AI Qualification:** Full 8-role × 3-language live Gemini qualification on a billing-enabled key (`R32 Slice 03B-Hosted`) and production AI cost/alert thresholds.
3. **Observability, Monitoring, and Alerting:** Production error tracking, structured log aggregation, latency/SLO dashboards, purge-lag alert routing, and incident paging.
4. **Operational & Resilience Drills:** Disposable capacity/load qualification (`R22`) and PostgreSQL point-in-time recovery (`R23`) drill on hosted infrastructure.
5. **External Delivery & Revocation Adapters:** Live production verification of email (Resend/SMTP) and SMS (TextBee) delivery, plus external OAuth revocation adapters beyond Supabase GoTrue admin deletion.
6. **Manual Assistive Technology Qualification:** Full Windows NVDA keyboard/screen-reader sweep and native macOS/iOS Safari + VoiceOver validation.
7. **Deployment & CI/CD Pipelines:** Automated container registry publishing, staging deployment workflow, and release rollback runbook execution.
8. **Separate Owner Release Acceptance:** Final human review and sign-off across all release gates.
