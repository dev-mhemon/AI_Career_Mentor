# R37 Wave 4 — Implementation & Local Verification Report

**Task:** R37 Wave 4 — Complete P3 Security, Integration, Infrastructure & Reliability Hardening  
**Repository:** `dev-mhemon/AI_Career_Mentor`  
**Implementation Worktree:** `E:\AI_Career_Mentor-r37-wave4`  
**Primary Checkout (Untouched):** `E:\AI_Career_Mentor` (`main` @ `1222ddff7d4dcadcd95ea4b11b9b99fcbc0edd9c`)  
**Feature Branch:** `fix/r37-wave-4-hardening-verification`  
**Base Commit SHA:** `1222ddff7d4dcadcd95ea4b11b9b99fcbc0edd9c` (`origin/main`, post-PR #80)  
**HEAD Commit SHA:** `1222ddff7d4dcadcd95ea4b11b9b99fcbc0edd9c` (`0` commits created; `0` staged; `0` pushes; `0` PRs)  
**External AI Cost Spent:** `\$0.00 USD` (zero live AI provider calls; all AI provider keys unset throughout execution)  
**Lifecycle State:** `SPECIFIED` -> `IMPLEMENTED` -> `EXECUTED` (Owner sign-off / `ACCEPTED` pending)

---

## 1. Executive Summary

All **5/5** authorized R37 Wave 4 P3 findings (`R37-028`, `R37-030`, `R37-031`, `R37-032`, `R37-033`) have been implemented in the isolated worktree `E:\AI_Career_Mentor-r37-wave4` and verified locally against real disposable Redis, real disposable PostgreSQL 17, real NestJS `AppModule` Supertest E2E, and real multi-browser Playwright (Chromium, Firefox, WebKit) running against a real local Next.js production server (`next start` with live per-request nonce CSP) and real local NestJS backend (`node dist/main.js`).

| Finding | Priority | Remediation Summary | Verification Evidence | Status |
|---|---|---|---|---|
| **R37-028** | P3 | Disposable-PG safety guard (`disposable-pg.guard.ts`), real `AppModule` + ES256 JWKS Supertest security E2E (`r37-wave4-security.pg-e2e.ts`), additive pgTAP suite (`009_r37_wave4_security.test.sql`), and live-stack multi-browser Playwright smoke (`r37-wave4-live-stack.spec.ts`) without `e2e-harness-server.mjs` | `14/14` real-AppModule PG E2E PASS; `211/211` pgTAP (`185` baseline + `26` Wave 4) PASS; `3/3` live-stack Playwright browsers (**Chromium**, **Firefox**, **WebKit**) PASS | **RESOLVED** (`EXECUTED`) |
| **R37-030** | P3 | Per-request cryptographic nonce CSP (`security-headers.ts`, `proxy.ts`, `next.config.ts`) removing `'unsafe-inline'`/`'unsafe-eval'` from production `script-src` and bare `https:` from `connect-src`; SSR cookie hardening (`server.ts`, `proxy.ts`) + `logoutAction` `{ scope: 'local' }` + accurate `@supabase/ssr` `HttpOnly` architecture documentation (`ES-03`) | `127/127` targeted frontend Vitest PASS; `1,219/1,219` full frontend Vitest PASS; live Next.js production server verified distinct per-request nonces and `0` CSP violations across Chromium, Firefox, WebKit | **RESOLVED** (`EXECUTED`) |
| **R37-031** | P3 | Forward-only migration `029_r37_wave4_private_function_hardening.sql` + matching rollback `029_down`: requires `au.role = 'platform_admin'` in `private.is_admin()` and enforces caller identity boundary (`p_user_id IS DISTINCT FROM (SELECT auth.uid())`) in `private.effective_feature_access` for `authenticated` while preserving `service_role`/`postgres`/`supabase_admin`; frozen `015_functions.sql` untouched | `211/211` pgTAP PASS; `029_down` rollback verified (`029_up_has_caller_guard=yes` -> `029_down_has_caller_guard=no`); `029` reapplied and `009` (`26/26`) re-PASS; live RLS & cross-user tests in `AppModule` E2E PASS | **RESOLVED** (`EXECUTED`) |
| **R37-032** | P3 | Shared Redis-backed `RedisThrottlerStorage` with atomic Lua script wired in `AppModule`; Node HTTP server `keepAliveTimeout = 65_000` / `headersTimeout = 66_000` in `http.ts`/`main.ts`; verified SHA-256 Docker digests (`backend/Dockerfile`, `ci.yml`, `database-ci.yml`), verified 40-char commit SHAs for all GitHub Actions, and verified `npm audit --omit=dev --audit-level=high` CI gates | `25/25` real disposable-Redis integration tests PASS (incl. multi-instance `RedisThrottlerStorage`); live HTTP timeout unit test PASS; `0` high/critical prod audit vulnerabilities in backend & frontend | **RESOLVED** (`EXECUTED`) |
| **R37-033** | P3 | Explicit `topologyScope = 'per_instance'` documented on `CircuitBreakerService`; 6 sensitive keys synced into `ContextBuilderService.SENSITIVE_OBJECT_KEYS`; full SSRF-hardened pinned-IP HTTPS transport (`external-source-ssrf.ts`) wired into `TechnologyUpdateSourceService`; single-statement batch DB writes in `DailyPlanService`, `QuizGenerateJobHandler`, and `QuizService`; `ES-05` omits `retryAfterSeconds` when absent (no `null`) | `1,290/1,290` full backend Vitest PASS (incl. `r37-wave4-hardening.spec.ts`, query-count batch assertions, SSRF suite, `ES-05` contract); live `AppModule` `401`/`422` responses verified omitting `retryAfterSeconds` | **RESOLVED** (`EXECUTED`) |

---

## 2. Detailed Remediation Breakdown by Finding

### 2.1 `R37-028` — Real Integration, Security E2E, Additive pgTAP & Live-Stack Playwright Coverage
- **Part A — Disposable PostgreSQL Safety Guard:** Added `backend/test/disposable-pg.guard.ts` enforcing `DISPOSABLE_PG_E2E=yes`, non-production environment, strict loopback `DB_HOST` (`127.0.0.1`/`localhost`/`::1`), refusal of hosted cloud DB hostnames (`supabase.co`, `supabase.com`, `rds.amazonaws.com`, etc.), disposable `DB_NAME` regex (`/^r37_w4_e2e_[a-z0-9_]{4,48}$/`), and live server identity check via `SELECT current_database(), inet_server_addr()`. Unit-tested in `backend/src/r37-wave4-hardening.spec.ts`.
- **Part B — Real `AppModule` + Real Disposable PostgreSQL Security E2E:** Added `backend/test/r37-wave4-security.pg-e2e.ts`, `backend/test/support/local-auth-stub.ts` (ephemeral loopback ES256 JWKS + `/auth/v1/logout`), `backend/vitest.config.security-e2e.ts`, and `npm run test:e2e:security` in `backend/package.json`. Boots the real `AppModule`, real `SupabaseAuthGuard`, real `SupabaseStrategy` (genuine ES256 JWT verification via HTTP JWKS), real `AccessGuard`, and real `DatabaseService` against disposable PostgreSQL 17 with migrations `000`–`029` applied (`0` mocking of guards, DB, or locks). Verified `14/14` tests across:
  - Missing/malformed/expired JWT rejection (`401`), unapproved session rejection on protected routes (`403`) with `GET /api/v1/auth/me` account-inspection exception (`200`), unverified-contact inspection (`200` on `/auth/me`, `403` on `/profile`), suspended user inspection (`200` on `/auth/me`, `403` on `/profile`), revoked session rejection (`401` on both `/profile` and `/auth/me`), and live `POST /api/v1/auth/logout` revocation + idempotent repeat logout (`200`).
  - Cross-user tenant isolation (`userA` vs `userB`) across Profile, Career Goals, Roadmaps, Daily Plan, Quiz Attempts, Mentor Conversations, Account Deletion Requests (`404 DELETION_REQUEST_NOT_FOUND` for `userA`, `200` for `userB`), and `platform_admin` authorization on `/api/v1/admin/*` (`403 ADMIN_REQUIRED` vs `200`).
  - Real PostgreSQL concurrency (advisory-lock serialization under concurrent transactions with zero lost updates), transaction rollback atomicity, RLS tenant isolation under `SET LOCAL ROLE authenticated`, and migration `029` caller boundaries.
- **Part C — Live-Stack Multi-Browser Playwright Smoke Test:** Added `frontend/e2e-live/r37-wave4-live-stack.spec.ts`, `frontend/playwright.live.config.ts`, `frontend/e2e-live/support/live-auth-stub.mjs` (ONLY `/auth/v1/*` Supabase GoTrue/JWKS endpoints — ZERO `/api/v1/*` mocking; never runs `e2e-harness-server.mjs`), and `npm run test:e2e:live` in `frontend/package.json`. Executed against real local Next.js production build (`next start`, `NODE_ENV=production`) + real local NestJS (`node dist/main.js`) + real disposable PostgreSQL 17 + real disposable Redis across **Chromium**, **Firefox**, and **WebKit** (`3/3` PASS), verifying distinct per-request production CSP nonces, real UI login, authenticated `/profile` and `/dashboard` navigation with real PostgreSQL User A data and zero User B leakage, real session refresh (`POST /api/v1/auth/refresh`), UI User Menu -> Sign Out cookie cleanup + `/profile` redirect to `/login`, and zero CSP violations / console errors / page errors / 5xx responses.
- **Part D — Additive pgTAP Security Suite:** Added `supabase/tests/database/009_r37_wave4_security.test.sql` (`plan(26)`) covering migrations `022`–`029` (session approval/revocation, grants, RLS isolation, `private.effective_feature_access` same-user/cross-user/null/`service_role`, `private.is_admin()`, and seeds `025`–`027`). Registered in `scripts/foundation/verify-baseline.py` and enforced alongside the 185 baseline assertions in `scripts/foundation/database-check.mjs`.

### 2.2 `R37-030` — Per-Request Nonce CSP & SSR Cookie Hardening
- Created `frontend/src/lib/security-headers.ts` (`generateCspNonce`, `buildContentSecurityPolicy`, `buildFrontendSecurityHeaders`).
- Updated `frontend/src/proxy.ts` to mint a fresh cryptographic per-request nonce (`128`-bit base64) and apply `x-nonce` + `Content-Security-Policy` to request headers, pass-through responses, and redirect responses, plus production HTTPS cookie defaults (`SameSite=Lax`, `Path=/`, `Secure`).
- Updated `frontend/next.config.ts` to re-export helpers, enforce explicit `connect-src` origins (removing bare `https:` and wildcards), and eliminate `'unsafe-inline'` and `'unsafe-eval'` from production `script-src`.
- Updated `frontend/src/lib/supabase/server.ts` to enforce `SameSite=Lax`, `Path=/`, and production HTTPS `Secure` defaults, and corrected the JSDoc comment to accurately document why `@supabase/ssr` leaves auth cookies non-`HttpOnly` (`ES-03`) for browser SDK OAuth PKCE cookie sync without a full BFF cookie-proxy redesign.
- Updated `frontend/src/lib/auth/actions.ts` (`logoutAction`) to call `supabase.auth.signOut({ scope: 'local' })` instead of global sign-out, with explicit regression assertion in `frontend/src/lib/auth/actions.test.ts`.

### 2.3 `R37-031` — Forward-Only PostgreSQL Private-Function Hardening (Migration `029`)
- Added `supabase/migrations/029_r37_wave4_private_function_hardening.sql` (SHA-256 `12138bc75ab873a0986f2b634bfbda8853ae874a67b68612ce910fae9a2bbc8a`, `2,450` bytes):
  - Hardens `private.is_admin()` to require `au.role = 'platform_admin'::public.admin_role` in addition to `u.status = 'active'`.
  - Hardens `private.effective_feature_access(p_user_id uuid, p_feature public.feature_key)` to enforce caller identity boundary (`p_user_id IS DISTINCT FROM (SELECT auth.uid())` returns `false` when caller role `COALESCE(NULLIF(NULLIF(current_setting('role', true), ''), 'none'), session_user)` is not in `('service_role', 'postgres', 'supabase_admin')`), while preserving `SECURITY DEFINER`, `SET search_path = ''`, and exact `GRANT`/`REVOKE` permissions.
- Added matching rollback `supabase/rollbacks/029_r37_wave4_private_function_hardening_down.sql` (SHA-256 `fea9ec45a3c366f56f5f21d6f6df79d1bb4c11c98e879e36bd8f6f774f2b8b9c`, `1,597` bytes).
- Frozen `supabase/migrations/015_functions.sql` and all `000`–`028` migrations/rollbacks and `001`–`008` pgTAP suites remain **byte-identical**.

### 2.4 `R37-032` — Shared Redis Throttler, HTTP Timeouts, Pinned Digests & CI Audit Gates
- Created `backend/src/common/redis-throttler.storage.ts` (`RedisThrottlerStorage` with atomic Lua script `THROTTLER_INCREMENT_LUA`, fail-closed `503 SERVICE_UNAVAILABLE` in production or on Redis errors, bounded dev fallback when Redis URL unset) and wired into `ThrottlerModule.forRootAsync` in `backend/src/app.module.ts`. Added multi-instance real-Redis throttling test in `backend/test/auth-abuse.redis.ts`.
- Added `HTTP_KEEP_ALIVE_TIMEOUT_MS = 65_000`, `HTTP_HEADERS_TIMEOUT_MS = 66_000`, and `configureHttpServerTimeouts(app)` in `backend/src/common/http.ts`, wired in `backend/src/main.ts` and `configureHttp()`.
- Pinned all Docker image references to verified multi-arch SHA-256 digests and all GitHub Actions `uses:` to verified 40-char commit SHAs:
  - `backend/Dockerfile`: `node:24.19.0-alpine@sha256:d32cdf619f63fe0471182d08996dd516c6275bb5fd31ae06e55a570bd9e1ad43`
  - `.github/workflows/ci.yml`: `redis:7.4.9-alpine@sha256:6ab0b6e7381779332f97b8ca76193e45b0756f38d4c0dcda72dbb3c32061ab99`, `actions/checkout@11d5960a326750d5838078e36cf38b85af677262`, `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`, and verified `npm audit --omit=dev --audit-level=high` gates active for both backend and frontend.
  - `.github/workflows/database-ci.yml`: verified 40-char SHAs (`actions/checkout`, `actions/setup-node`, `supabase/setup-cli@1dedf2c611547ede7232d26866dd3c56ab903bbb`, `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f63607fa02`) and verified SHA-256 `docker pull ... && docker tag ...` for all 5 upstream Supabase stack images (`supabase/postgres:17.11.0.004`, `supabase/gotrue:v2.197.0`, `library/kong:2.8.1`, `postgrest/postgrest:v16.4`, `axllent/mailpit:v1.31.3`).

### 2.5 `R37-033` — Circuit Breaker Scope, Sensitive Keys, SSRF Protection, Batch Writes & `ES-05`
- **Circuit Breaker Topology:** Documented explicit `readonly topologyScope = 'per_instance'` on `backend/src/ai/services/circuit-breaker.service.ts` (intentional per-instance transient fault isolation, distinct from Redis-backed durable quota/throttling).
- **Sensitive Object Keys:** Added and exported `SENSITIVE_OBJECT_KEYS` in `backend/src/ai/services/context-builder.service.ts` including all 6 keys (`fullname`, `realname`, `homeaddress`, `streetaddress`, `dateofbirth`, `dob`).
- **SSRF Protection:** Created `backend/src/technology-update/services/external-source-ssrf.ts` (`isBlockedIpAddress`, `assertSafeExternalSourceUrl`, `defaultPinnedHttpsTransport`, `fetchSafeExternalSource`) blocking non-HTTPS, credentials-in-URL, loopback/private/link-local/metadata/CGNAT/ULA/IPv4-mapped IPv6 CIDRs, DNS rebinding (pinned resolved IP with TLS SNI `servername` + `socket.remoteAddress` recheck), HTTPS->HTTP redirect downgrades, and excessive redirects (`<= 3`), and wired it into `backend/src/technology-update/services/technology-update-source.service.ts` (removing unused `readResponseTextWithinLimit`).
- **Batch DB Writes:** Replaced row-by-row `INSERT` loops with single parameterized multi-row `INSERT` statements in `backend/src/learning/services/daily-plan.service.ts` (`createDailyPlan`, `rebuildDailyPlan`), `backend/src/quiz/services/quiz-generate-job.handler.ts` (`quiz_questions`), and `backend/src/quiz/services/quiz.service.ts` (unanswered blank free-response `quiz_answers`), with explicit single-query count assertions in `daily-plan.service.spec.ts` and `quiz-generate-job.handler.spec.ts`.
- **Error Serialization (`ES-05`):** Updated `backend/src/common/http.ts` (`fail()`, `ApiExceptionFilter`, `ValidationPipe`) to omit `retryAfterSeconds` from JSON error payloads when absent instead of emitting `retryAfterSeconds: null`, while preserving numeric `retryAfterSeconds` and HTTP `Retry-After` header when present. Updated `docs/00-governance/open-issues.md` (`ES-03` & `ES-05`).

---

## 3. Complete Verification Evidence

All commands were executed inside `E:\AI_Career_Mentor-r37-wave4` with `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY` unset (`\$0.00` external AI spend).

| Check | Command | Exit Code | Result / Evidence |
|---|---|---|---|
| **Backend Unit & Integration Suite** | `cd backend && npm test` | `0` | **PASS** — `95/95` test files, `1,290/1,290` tests passed (`0` failed, `0` skipped) |
| **Backend TypeScript** | `cd backend && npx tsc --noEmit` | `0` | **PASS** — `0` errors |
| **Backend ESLint + Prettier** | `cd backend && npm run lint` | `0` | **PASS** — `0` errors, `0` warnings |
| **Backend Nest Build** | `cd backend && npm run build` | `0` | **PASS** — clean `dist/` emit |
| **Backend Prod npm Audit** | `cd backend && npm audit --omit=dev --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Frontend Unit & Integration Suite** | `cd frontend && npm test` | `0` | **PASS** — `93/93` test files, `1,219/1,219` tests passed (`0` failed) |
| **Frontend Targeted Post-Edit Re-Run** | `cd frontend && npx vitest run src/lib/supabase/server.test.ts src/lib/security-headers.test.ts src/proxy.test.ts src/lib/auth/actions.test.ts` | `0` | **PASS** — `4/4` files, `127/127` tests passed |
| **Frontend ESLint** | `cd frontend && npm run lint` | `0` | **PASS** — `0` errors, `0` warnings |
| **Frontend Production Build** | `cd frontend && npm run build` | `0` | **PASS** — Next.js `16.5.0` (Turbopack), `18/18` static pages + dynamic proxy |
| **Frontend TypeScript** | `cd frontend && npx tsc --noEmit` | `0` | **PASS** — `0` errors (with `frontend/tsconfig.json` `0` bytes diff) |
| **Frontend Prod npm Audit** | `cd frontend && npm audit --omit=dev --audit-level=high` | `0` | **PASS** — `found 0 vulnerabilities` |
| **Live Disposable Redis (`redis:7-alpine`, `noeviction`)** | `cd backend && AUTH_ABUSE_TEST_DISPOSABLE=yes AUTH_ABUSE_TEST_REDIS_URL=redis://127.0.0.1:16379 npm run test:redis` | `0` | **PASS** — `25/25` real-Redis tests passed (incl. multi-instance `RedisThrottlerStorage`) |
| **Live Disposable PG 17 Migrations + All 9 pgTAP Suites** | `supabase/postgres:17.11.0.018` (`127.0.0.1:15432`, DB `r37_w4_e2e_aad454f7`): apply `000`–`029` + run `001`–`009` | `0` | **PASS** — `211/211` pgTAP assertions (`001`: 110, `002`: 12, `003`: 16, `004`: 11, `005`: 10, `006`: 6, `007`: 9, `008`: 11, `009`: 26; `0` failures) |
| **Live Disposable PG 17 `029_down` Rollback + Reapply** | Apply `029_down`, verify caller guard removed, reapply `029`, re-run `009_r37_wave4_security.test.sql` | `0` | **PASS** — `029_up_has_caller_guard=yes`, `029_down_has_caller_guard=no`, reapplied `009`: `26/26` PASS |
| **Real `AppModule` Disposable-PG Security E2E** | `cd backend && DISPOSABLE_PG_E2E=yes ... npm run test:e2e:security` | `0` | **PASS** — `14/14` real-`AppModule` tests passed (`0` mocked guards/DB/locks) |
| **Live-Stack Multi-Browser Playwright Smoke** | Real Next.js prod (`127.0.0.1:3219`, `NODE_ENV=production`) + Real NestJS (`127.0.0.1:3220`) + Real Disposable PG 17 + Real Disposable Redis -> `cd frontend && npm run test:e2e:live` | `0` | **PASS** — `3/3` browsers passed: **Chromium** (`5.2s`), **Firefox** (`8.6s`), **WebKit** (`5.3s`); distinct nonces, `0` CSP violations, `0` console/page errors, `0` 5xx |
| **Container Teardown** | `docker ps -a --filter "name=r37-w4-"` | `0` | **PASS** — `REMAINING_DISPOSABLE_CONTAINERS=0` |
| **Governance Baseline Verifier** | `python scripts/foundation/verify-baseline.py` | `0` | **PASS** — `179` reviewed entries byte-identical; scoped SQL `022`–`029` & `009` registered |
| **Governance Alignment Verifier** | `python scripts/alignment/verify.py` | `0` | **PASS** — `9` exact hashes, historical equality, `68` maintained link sources |
| **Whitespace / Conflict Check** | `git diff --check` | `0` | **PASS** — clean |
| **Secret Pattern Scan** | Regex scan across `git diff` + all untracked files | `0` | **PASS** — `SECRET_SCAN=CLEAN` |
| **Frozen & Protected Files Integrity** | `git diff --name-only` across `planning/reviewed-baseline/`, `C01`–`C09`, `000`–`028`, `001`–`008`, `frontend/tsconfig.json`, `frontend/AGENTS.md` | `0` | **PASS** — `0` modified frozen/protected files |

---

## 4. Changed & Created File Manifest

### Modified Tracked Files (32)
- `.github/workflows/ci.yml`
- `.github/workflows/database-ci.yml`
- `backend/Dockerfile`
- `backend/package.json`
- `backend/src/ai/concurrent-cooldown-recovery.spec.ts`
- `backend/src/ai/services/circuit-breaker.service.ts`
- `backend/src/ai/services/context-builder.service.ts`
- `backend/src/app.module.ts`
- `backend/src/common/http.spec.ts`
- `backend/src/common/http.ts`
- `backend/src/learning/daily-plan.service.spec.ts`
- `backend/src/learning/services/daily-plan.service.ts`
- `backend/src/main.ts`
- `backend/src/quiz/quiz-generate-job.handler.spec.ts`
- `backend/src/quiz/services/quiz-generate-job.handler.ts`
- `backend/src/quiz/services/quiz.service.ts`
- `backend/src/r34-production-hardening.spec.ts`
- `backend/src/technology-update/services/technology-update-source.service.ts`
- `backend/src/technology-update/technology-update-scheduler.service.spec.ts`
- `backend/test/auth-abuse.redis.ts`
- `docs/00-governance/open-issues.md`
- `frontend/next.config.ts`
- `frontend/package.json`
- `frontend/src/lib/auth/actions.test.ts`
- `frontend/src/lib/auth/actions.ts`
- `frontend/src/lib/security-headers.test.ts`
- `frontend/src/lib/supabase/server.ts`
- `frontend/src/proxy.test.ts`
- `frontend/src/proxy.ts`
- `frontend/vitest.config.ts`
- `scripts/foundation/database-check.mjs`
- `scripts/foundation/verify-baseline.py`

### New Untracked Files (15)
- `backend/src/common/redis-throttler.storage.ts`
- `backend/src/r37-wave4-hardening.spec.ts`
- `backend/src/technology-update/services/external-source-ssrf.ts`
- `backend/test/disposable-pg.guard.ts`
- `backend/test/r37-wave4-security.pg-e2e.ts`
- `backend/test/support/local-auth-stub.ts`
- `backend/vitest.config.security-e2e.ts`
- `docs/07-planning/current-phase/R37-WAVE-4-IMPLEMENTATION-REPORT.md`
- `frontend/e2e-live/r37-wave4-live-stack.spec.ts`
- `frontend/e2e-live/support/live-auth-stub.mjs`
- `frontend/playwright.live.config.ts`
- `frontend/src/lib/security-headers.ts`
- `supabase/migrations/029_r37_wave4_private_function_hardening.sql`
- `supabase/rollbacks/029_r37_wave4_private_function_hardening_down.sql`
- `supabase/tests/database/009_r37_wave4_security.test.sql`

---

## 5. Known Limitations & Architectural Dispositions

1. **SSR Auth Cookie `HttpOnly` (`R37-030` / `ES-03`):** `@supabase/ssr` intentionally defaults auth cookies to `httpOnly: false` so browser-side Supabase clients (`createSupabaseBrowserClient`, required for OAuth PKCE redirects) can synchronize session state. Enforcing `HttpOnly` without a full Backend-for-Frontend (BFF) cookie-proxy redesign would break browser SDK OAuth PKCE synchronization. Defense-in-depth is enforced via per-request nonce CSP (no `'unsafe-inline'`/`'unsafe-eval'` in production `script-src`), `SameSite=Lax`, `Path=/`, production HTTPS `Secure`, and `{ scope: 'local' }` sign-out.
2. **Circuit Breaker Topology (`R37-033`):** `CircuitBreakerService` explicitly declares `topologyScope = 'per_instance'` for fast transient upstream fault isolation per backend process, while durable cross-replica rate limiting (`RedisThrottlerStorage`), auth abuse control (`AuthAbuseControl`), and HTTP idempotency (`IdempotencyService`) are Redis-backed.
3. **Live-Stack Auth Stub Scope (`R37-028`):** The live-stack Playwright test runs real Next.js (`next start`), real NestJS (`node dist/main.js`), real disposable PostgreSQL 17, and real disposable Redis, while isolating only Supabase GoTrue/JWKS endpoints (`/auth/v1/*`) in `frontend/e2e-live/support/live-auth-stub.mjs` so no external Supabase cloud project is contacted and `\$0.00` external cost is incurred. Zero `/api/v1/*` routes are mocked.
4. **PostgreSQL `006_roadmap_integrity.test.sql` Clean-DB Isolation:** Existing pgTAP suite `006_roadmap_integrity.test.sql` expects a clean database before application-level E2E fixtures are seeded; running all 9 pgTAP suites (`001`–`009`) prior to E2E fixture seeding preserves full clean-DB isolation (`211/211` PASS).

---

## 6. Final Git & Safety State

- **Worktree:** `E:\AI_Career_Mentor-r37-wave4` on `fix/r37-wave-4-hardening-verification` @ `1222ddff7d4dcadcd95ea4b11b9b99fcbc0edd9c`
- **Primary Checkout:** `E:\AI_Career_Mentor` untouched on `main` @ `1222ddff7d4dcadcd95ea4b11b9b99fcbc0edd9c` (`R37-POST-MERGE-REPOSITORY-CLEANUP-REPORT.md` preserved)
- **Commits Created:** `0` | **Staged Files:** `0` | **Pushes:** `0` | **PRs Opened:** `0` | **Deployments:** `0`
- **Next Authorized Action Required:** Owner review of implementation & report, followed by explicit authorization for commit, push, and PR creation (no R38 work initiated).
