# R37 — Wave 1 + Wave 2 Security & Reliability Remediation Evidence Report

- **Status:** `IMPLEMENTED` / Locally `EXECUTED` (Unstaged, Uncommitted; Owner Git-Delivery Authorization Pending)
- **Date:** 2026-12-05
- **Repository:** `dev-mhemon/AI_Career_Mentor` (`E:\AI_Career_Mentor`)
- **Isolated Worktree:** `E:\AI_Career_Mentor-r37-wave12-remediation`
- **Branch:** `fix/r37-wave-1-2-security-reliability`
- **Starting & Final Baseline SHA (`origin/main`):** `4566d8ecf04b9aecb0081df8930f57de6c31f86a`
- **External Expenditure:** `$0.00` (Zero live Gemini/OpenAI/Anthropic API calls; zero paid services; zero cloud provisioning)
- **R38 Status:** **NOT STARTED** (Awaiting separate owner authorization after Git delivery and Wave 3 / staging review)

---

## 1. Executive Summary

Both **Wave 1 (Immediate Security & Supply Chain — 7 findings)** and **Wave 2 (Reliability, Data Integrity & AI Core — 9 findings)** have been implemented and locally verified in the isolated worktree `E:\AI_Career_Mentor-r37-wave12-remediation` without modifying frozen migrations `000–027`, C01–C09 contracts, or any pre-existing worktree/branch.

- **Wave 1 Verdict:** **RESOLVED (7/7 findings fixed and verified)**
- **Wave 2 Verdict:** **RESOLVED (9/9 findings fixed and verified)**
- **Total Findings:** `16 RESOLVED`, `0 PARTIAL`, `0 BLOCKED`
- **Git State:** All changes remain **unstaged and uncommitted** on `fix/r37-wave-1-2-security-reliability`; primary checkout `E:\AI_Career_Mentor` and all sibling worktrees remain untouched.

---

## 2. Findings Resolution Register (16/16 Resolved)

### Wave 1 — Immediate Security & Supply Chain (7/7 Resolved)

| Finding | Severity | Status | Root Cause & Implemented Fix | Key Files |
|---|---|---|---|---|
| **R37-001** | Critical | **RESOLVED** | `next@16.3.8` had 9 published advisories (including 2 unauthenticated RCEs, DoS, Edge cookie exposure). Upgraded `next` and `eslint-config-next` to `16.5.0` and patched transitive frontend dev dependencies (`frontend/package.json`, `frontend/package-lock.json`). Verified `0` vulnerabilities across both prod and full `npm audit`. | `frontend/package.json`, `frontend/package-lock.json` |
| **R37-002** | High | **RESOLVED** | `ReauthVerificationService` previously accepted any existing/stale Bearer JWT as `reauth_token` via `/auth/v1/user` without checking signature, freshness, ambient-token reuse, or password-account policy. Implemented ambient-token rejection, OAuth-only account enforcement (`auth.users.encrypted_password` + `user_auth_providers`), cryptographic ES256/JWKS verification (`iss`, `aud`, `sub`, `session_id`, `exp`), 5-minute freshness validation (`iat` + `amr.method === 'oauth'`), and live GoTrue check. | `backend/src/account/services/reauth-verification.service.ts`, `backend/src/account/controllers/account.controller.ts`, `backend/src/account/services/account-deletion.service.ts` |
| **R37-003** | High | **RESOLVED** | `AccessGuard` skipped `revoked_at` checks when `accountInspection: true` (`GET /auth/me`) or `allowUnverifiedContact: true` (`POST /auth/identities/link`, `POST /auth/contact`), and rejected repeat `POST /auth/logout` with `403`. Added explicit `session_revoked` + `auth_session_exists` checks failing closed with `401 INVALID_TOKEN` on all routes except `POST /auth/logout` (`allowRevokedSession: true`), restoring idempotent repeat logout (`C05 §17.1`). | `backend/src/auth/policy.ts`, `backend/src/auth/guards/access.guard.ts`, `backend/src/auth/controllers/auth.controller.ts` |
| **R37-004** | High | **RESOLVED** | Backend prod dependencies (`body-parser`, `multer` via `@nestjs/platform-express`, `qs`) and dev dependencies (`cross-spawn`, `vite`, `tmp`/`undici` via unused `@nestjs/mau`) had High/Critical CVEs. Ran `npm audit fix` (no `--force`, no overrides), removed unused `@nestjs/mau` devDependency, and added `npm audit --omit=dev --audit-level=high` CI gates for both frontend and backend in `.github/workflows/ci.yml`. Verified `0` vulnerabilities in both prod and full backend `npm audit`. | `backend/package.json`, `backend/package-lock.json`, `.github/workflows/ci.yml` |
| **R37-014** | Medium | **RESOLVED** | `POST /auth/refresh`, `/verify-email`, `/verify-phone`, `/verify-otp`, and `/reset-password` lacked pre-DB / pre-GoTrue per-IP Redis quotas. Extended `AuthAbuseControl.enforceIpQuota` scopes (`refresh`, `verify-email`, `verify-phone`, `verify-otp`, `reset-password`), passed `@Req()` in `AuthController.refresh`, and enforced fail-closed Redis IP quotas before DB/GoTrue calls. | `backend/src/auth/abuse-control/abuse-control.service.ts`, `backend/src/auth/controllers/auth.controller.ts`, `backend/src/auth/services/auth.service.ts` |
| **R37-015** | Medium | **RESOLVED** | `supabase/seeds/admin_bootstrap.sql` fell back to hardcoded `admin1234` when `app.admin_bootstrap_password` was unset. Removed hardcoded fallback and added fail-closed `RAISE EXCEPTION` checks rejecting missing or `< 16`-character passwords without printing the supplied value. Verified transactionally (`ROLLBACK`) against local PostgreSQL. | `supabase/seeds/admin_bootstrap.sql` |
| **R37-029** | Low | **RESOLVED** | `ReauthVerificationService.verifyPhonePasswordFromDatabase` passed raw TypeORM `QueryFailedError` (carrying plaintext password in `.parameters`) to `logger.error`. Added `sanitizeErrorForLog()` logging only `errorName` and safe PostgreSQL `code` across all error logs in `ReauthVerificationService`. | `backend/src/account/services/reauth-verification.service.ts` |

### Wave 2 — Reliability, Data Integrity & AI Core (9/9 Resolved)

| Finding | Severity | Status | Root Cause & Implemented Fix | Key Files |
|---|---|---|---|---|
| **R37-005** | High | **RESOLVED** | `AiGatewayService` validated output outside the candidate loop, marking invalid candidates healthy in `CircuitBreakerService` and failing without failover (`C08 §4.3/§14.1`). Moved `outputValidator.validate()` inside the candidate loop, released canary without calling `recordSuccess()` on invalid output, preserved accurate `fallbackUsed` telemetry, and continued to eligible fallback candidates. | `backend/src/ai/services/ai-gateway.service.ts` |
| **R37-006** | High | **RESOLVED** | `computeCandidateTimeoutMs()` capped rank 1 & 2 at `10s` for `60–90s` async tasks, and `VercelAiProviderAdapter` clamped explicit budgets to `defaultTimeoutMs` (`30s`). Preserved sync `10s`/`<=25s` caps while allocating proportional `60%` remaining budgets for async (`>25s`) tasks, and updated `VercelAiProviderAdapter` to bound explicit budgets at `120s` and use `defaultTimeoutMs` only when absent. | `backend/src/ai/services/ai-gateway.service.ts`, `backend/src/ai/services/vercel-ai.adapter.ts` |
| **R37-007** | High | **RESOLVED** | `MaintenanceSchedulerService` acquired session-level `pg_try_advisory_lock` on the main pooled `DataSource`. Added `DATABASE_DIRECT_URL` support with TLS-hardened direct `DataSource` lifecycle cleanup and fail-closed startup/runtime rejection when transaction pooling (`DB_POOL_MODE=transaction`, port `6543`, `pooler`/`pgbouncer`) is detected without `DATABASE_DIRECT_URL`. | `backend/src/account/services/maintenance-scheduler.service.ts` |
| **R37-008** | High | **RESOLVED** | `TechnologyUpdateSchedulerService.getOrCreateDirectDataSource()` omitted TLS and timeouts. Reused `readDatabaseRuntimeConfiguration()` to apply production TLS (`rejectUnauthorized: true`, `DB_SSL_CA`/`DB_SSL_CA_PATH`) and bounded `idleTimeoutMillis`, `connectionTimeoutMillis`, and `statement_timeout`. | `backend/src/technology-update/services/technology-update-scheduler.service.ts` |
| **R37-009** | High | **RESOLVED** | `AccountDeletionService` used process-local `Map`/`Set` for `H-IDEM` and awaited Redis `captureContactsState` inside the PG write transaction. Removed process-local `idempotencyStore`/`inFlightRequests`, wired Redis-backed `IdempotencyService.execute()` (`R14`, fail-closed `503` when unavailable, hashed payload fingerprint with zero raw secrets in Redis), and moved pre-commit contact capture outside the PostgreSQL write transaction. | `backend/src/account/services/account-deletion.service.ts`, `backend/src/account/account.module.ts` |
| **R37-010** | High | **RESOLVED** | `PostgresJobQueueConsumer` and `JobReaperService` had synchronous `onModuleDestroy()` hooks that did not await active polls/sweeps before DB pool teardown. Implemented `BeforeApplicationShutdown` + async `onModuleDestroy()` + bounded `shutdown(drainTimeoutMs)` stopping intervals and awaiting in-flight promises. | `backend/src/jobs/services/postgres-job-queue.consumer.ts`, `backend/src/jobs/services/job-reaper.service.ts` |
| **R37-011** | High | **RESOLVED** | `AuthAbuseControl.getConnectedClient()` destroyed `this.client` on error/timeout without clearing `this.connecting`. Implemented identity-safe `retireClient(target)` clearing both `this.client` and `this.connecting` and verifying client identity/readiness before return. | `backend/src/auth/abuse-control/abuse-control.service.ts` |
| **R37-012** | High | **RESOLVED** | `ApiExceptionFilter` silently swallowed unhandled `500` errors and `main.ts` had no process-level rejection handlers. Added sanitized structured JSON `Logger.error` for `status >= 500` (with `requestId`, `method`, safe route path, `errorName`, redacted stack) and guarded `unhandledRejection`/`uncaughtException` graceful shutdown handlers in `main.ts`. | `backend/src/common/http.ts`, `backend/src/main.ts` |
| **R37-013** | High | **RESOLVED** | `AuthService.oauthSessionProviders` grew unbounded in memory. Replaced with bounded TTL/LRU cache (`max = 10,000`, `TTL = 1h`) with read-refresh, expiry pruning, LRU eviction, and explicit deletion on `logout()`. | `backend/src/auth/services/auth.service.ts` |

---

## 3. Exact Files Modified / Added

### Modified Tracked Files (27)
- `.github/workflows/ci.yml`
- `backend/package.json`
- `backend/package-lock.json`
- `backend/src/account/account.module.ts`
- `backend/src/account/account-deletion.spec.ts`
- `backend/src/account/controllers/account.controller.ts`
- `backend/src/account/services/account-deletion.service.ts`
- `backend/src/account/services/maintenance-scheduler.service.ts`
- `backend/src/account/services/reauth-verification.service.ts`
- `backend/src/ai/services/ai-gateway.service.ts`
- `backend/src/ai/services/vercel-ai.adapter.ts`
- `backend/src/auth/abuse-control/abuse-control.service.ts`
- `backend/src/auth/controllers/auth.controller.ts`
- `backend/src/auth/controllers/auth.controller.spec.ts`
- `backend/src/auth/guards/access.guard.ts`
- `backend/src/auth/guards/access.guard.spec.ts`
- `backend/src/auth/policy.ts`
- `backend/src/auth/services/auth.service.ts`
- `backend/src/auth/services/verify-email.spec.ts`
- `backend/src/common/http.ts`
- `backend/src/jobs/services/job-reaper.service.ts`
- `backend/src/jobs/services/postgres-job-queue.consumer.ts`
- `backend/src/main.ts`
- `backend/src/technology-update/services/technology-update-scheduler.service.ts`
- `frontend/package.json`
- `frontend/package-lock.json`
- `supabase/seeds/admin_bootstrap.sql`

### New Regression Test & Evidence Files (3)
- `backend/src/r37-wave1-security.spec.ts` (8 tests covering `R37-002`, `R37-014`, `R37-015`, `R37-029`)
- `backend/src/r37-wave2-reliability.spec.ts` (9 tests covering `R37-005` through `R37-013`)
- `docs/07-planning/current-phase/R37-wave-1-2-security-reliability-remediation.md` (this report)

*(Plus 4 new `R37-003` revoked-session & repeat-logout regression tests added to `backend/src/auth/guards/access.guard.spec.ts`.)*

---

## 4. Verification Evidence (Sequential Execution)

| Check | Command | Exit Code | Result / Counts |
|---|---|---:|---|
| **Backend Vitest (Full)** | `npm test` (in `backend/`) | `0` | **PASS** — `92/92` test files, `1,247/1,247` tests |
| **Backend Redis Integration** | `AUTH_ABUSE_TEST_REDIS_URL=redis://127.0.0.1:56379 AUTH_ABUSE_TEST_DISPOSABLE=yes npm run test:redis` | `0` | **PASS** — `1/1` test file, `22/22` tests against real local disposable Redis |
| **Backend TypeScript** | `npx tsc --noEmit` | `0` | **PASS** — 0 errors |
| **Backend ESLint** | `npm run lint` | `0` | **PASS** — 0 errors, 0 warnings |
| **Backend Production Build** | `npm run build` | `0` | **PASS** (`nest build`) |
| **Backend Supply Chain (Prod)** | `npm audit --omit=dev --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Backend Supply Chain (Full)** | `npm audit --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Frontend ESLint** | `npm run lint` (in `frontend/`) | `0` | **PASS** — 0 errors |
| **Frontend Production Build** | `npm run build` (`Next.js 16.5.0`) | `0` | **PASS** — 18/18 routes compiled cleanly |
| **Frontend TypeScript (Post-Build)** | `npx tsc --noEmit` | `0` | **PASS** — 0 errors |
| **Frontend Vitest (Full)** | `npm test` | `0` | **PASS** — `93/93` test files, `1,212/1,212` tests |
| **Frontend Supply Chain (Prod)** | `npm audit --omit=dev --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Frontend Supply Chain (Full)** | `npm audit --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Admin Seed Validation (Live PG)** | Transactional `psql` (`ROLLBACK`) against local `supabase_db_ai-career-mentor-foundation` | `0` | **PASS** — missing password rejected, `<16` chars rejected, `>=16` chars succeeded and rolled back cleanly |
| **Governance Baseline** | `python scripts/foundation/verify-baseline.py` | `0` | **PASS** — 179 entries + 022–027 intact |
| **Governance Alignment** | `python scripts/alignment/verify.py` | `0` | **PASS** — 9 exact hashes + 66 link sources |
| **Diff Hygiene** | `git diff --check` | `0` | **PASS** |
| **Frontend Playwright Browser E2E** | `npm run test:e2e` | — | **NOT RUN** (requires spawning live dev/harness server processes; not executed in this local pass) |

---

## 5. Remaining Blockers & Next Action

- **Wave 1 & Wave 2 Blockers:** None (`16/16` resolved locally).
- **Remaining Production Readiness Items (Outside Wave 1–2 Scope):**
  - R37 Wave 3 (`R37-016`–`R37-027`: AI task quotas / `C08 §15` daily cost ceiling, unified output safety/language enforcement across all 9 tasks, 15m login lockout window, production Redis TLS/env startup checks, job worker concurrency, retention `AbortSignal` + `service_role`, `ProfileController` duplicate guards, N+1/unbounded queries, forward migration `028` indexes, `proxy.ts` `ES-03`).
  - R37 Wave 4 (`R37-028`, `R37-030`–`R37-033`: backend `AppModule` E2E security suite, additive `009_*.test.sql` pgTAP suite, nonce CSP, `keepAliveTimeout`, pinned CI/Docker digests).
  - Hosted cloud qualification (`Slice 03B-Hosted`), `R22` capacity, `R23` PITR drill, and separate owner release acceptance.
- **R38 Status:** **NOT STARTED.**
- **Recommended Next Action:** Owner review of the unstaged diff in `E:\AI_Career_Mentor-r37-wave12-remediation` (`fix/r37-wave-1-2-security-reliability`), followed by explicit owner authorization for Git commit, push, and PR creation.
