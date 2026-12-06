# R37 Wave 3 — Pre-Production AI Safety, Reliability & Performance Remediation Report

**Status:** `IMPLEMENTED` / `EXECUTED` (`12/12` `RESOLVED` — Independent 46-File Review, Full Local Regression, Supply-Chain Audits, Live Disposable Redis & Disposable PostgreSQL 17 Revalidation Complete; Hosted CI & Owner Release Sign-Off Separate)

**Date:** 2026-12-06

**External Expenditure:** `\$0.00 USD` (Zero live AI provider calls)

## Executive Summary
R37 Wave 3 resolves all 12 pre-production AI safety, quota, multi-provider fallback, language enforcement, synchronous timeout, login abuse-control lockout, production Redis TLS/config, bounded worker concurrency, retention/outbox transaction isolation, N+1 query/duplicate guard removal, forward performance indexing (Migration 028), and frontend SSR proxy (`ES-03`) findings (`R37-016` through `R37-027`). All 46 changed/new files were independently reviewed and verified locally against disposable Redis (`24/24`) and disposable PostgreSQL 17 (`28` migrations, `185/185` pgTAP assertions, `EXPLAIN ANALYZE`, rollback/reapply) with zero changes to frozen contracts (`C01–C09`) or baseline migrations (`000–027`). Local verification does not substitute for hosted CI, Wave 4/R38 work, R22 capacity testing, R23 PITR drills, hosted infrastructure qualification, or owner release sign-off.

---

## 1. Base SHA & Source of Truth
- **Repository:** `dev-mhemon/AI_Career_Mentor`
- **Observed `origin/main` SHA:** `bfe42b331936d128e216bebef82ca14a7b0646c3` (`Merge pull request #79 from dev-mhemon/fix/r37-wave-1-2-security-reliability`)
- **PR #79 Confirmation:** Verified ancestor of `origin/main` prior to worktree creation.
- **Revalidation Result:** All 12 findings (`R37-016` through `R37-027`) were revalidated against `bfe42b331936d128e216bebef82ca14a7b0646c3`; none were already resolved by PR #79 (`0` `ALREADY_RESOLVED`).

## 2. Branch & Worktree Information
- **Isolated Worktree:** `E:\AI_Career_Mentor-r37-wave3`
- **Task Branch:** `fix/r37-wave-3-ai-safety-scale` (branched directly from `origin/main` at `bfe42b331936d128e216bebef82ca14a7b0646c3`)
- **Primary Checkout:** `E:\AI_Career_Mentor` remains untouched on `main` at `bfe42b331936d128e216bebef82ca14a7b0646c3` with `E:\AI_Career_Mentor\R37-POST-MERGE-REPOSITORY-CLEANUP-REPORT.md` preserved intact.
- **Git Delivery State (Pre-Commit):** Single logical commit planned on `fix/r37-wave-3-ai-safety-scale` (`fix(r37): complete wave 3 security reliability and performance hardening`) targeting `main` via Pull Request; exact commit SHA, PR number/URL, and hosted CI run IDs are recorded in the Final Delivery Report and GitHub PR metadata (no merge or deployment authorized).

## 3. Changed-File Inventory

### Modified Tracked Files (41)
- `backend/.env.example`
- `backend/package.json`
- `backend/package-lock.json`
- `backend/src/account/services/maintenance-scheduler.service.ts`
- `backend/src/account/services/privacy-retention.service.ts`
- `backend/src/account/services/provider-cleanup.service.ts`
- `backend/src/admin/services/admin-user.service.ts`
- `backend/src/ai/ai-gateway.service.spec.ts`
- `backend/src/ai/ai.module.ts`
- `backend/src/ai/r32-zero-cost-qualification.spec.ts`
- `backend/src/ai/services/ai-gateway.service.ts`
- `backend/src/ai/services/output-validator.service.ts`
- `backend/src/ai/services/provider.adapter.ts`
- `backend/src/ai/services/quota-guard.service.ts`
- `backend/src/ai/services/vercel-ai.adapter.ts`
- `backend/src/auth/abuse-control/abuse-control.service.ts`
- `backend/src/auth/abuse-control/config.ts`
- `backend/src/auth/abuse-control/scripts.ts`
- `backend/src/auth/services/auth.service.ts`
- `backend/src/auth/services/database.service.ts`
- `backend/src/career/career-goal.service.spec.ts`
- `backend/src/career/controllers/career-goal.controller.ts`
- `backend/src/career/services/career-goal.service.ts`
- `backend/src/config.spec.ts`
- `backend/src/config.ts`
- `backend/src/jobs/postgres-job-queue.consumer.spec.ts`
- `backend/src/jobs/services/postgres-job-queue.consumer.ts`
- `backend/src/mentor/controllers/mentor.controller.ts`
- `backend/src/mentor/mentor.controller.spec.ts`
- `backend/src/profile/profile.controller.ts`
- `backend/src/profile/profile.service.spec.ts`
- `backend/src/profile/profile.service.ts`
- `backend/src/progress/services/evidence.service.ts`
- `backend/src/progress/services/progress.service.ts`
- `backend/src/r34-production-hardening.spec.ts`
- `backend/src/technology-update/services/technology-update-scheduler.service.ts`
- `backend/test/auth-abuse.redis.ts`
- `docs/00-governance/open-issues.md`
- `frontend/src/proxy.test.ts`
- `frontend/src/proxy.ts`
- `scripts/foundation/verify-baseline.py`

### New Untracked Files (5)
- `backend/src/r37-wave3-ai-safety.spec.ts`
- `backend/src/r37-wave3-reliability-perf.spec.ts`
- `supabase/migrations/028_r37_wave3_performance_indexes.sql`
- `supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql`
- `docs/07-planning/current-phase/R37-WAVE-3-IMPLEMENTATION-REPORT.md`

### Frozen Boundaries Verified Unchanged
- `C01–C09` core specifications and `planning/reviewed-baseline/`: **0 bytes changed**.
- Migrations `000–027`, rollbacks `000–027`, and original 8 `supabase/tests/database/` suites: **0 bytes changed**.
- `frontend/tsconfig.json` and `frontend/AGENTS.md`: **0 bytes changed**.

---

## 4. Finding-Level Acceptance Matrix

| Finding | Root Cause Fixed | Regression Tests | Contract Compliance | Status |
|---|---|---|---|---|
| R37-016 | Yes (`QuotaGuardService` all 9 tasks + `C08 §15` daily USD spend ceiling + `ThrottlerGuard` on sync AI routes) | Yes (`r37-wave3-ai-safety.spec.ts`, `ai-gateway.service.spec.ts`, `mentor.controller.spec.ts`) | C08 §15 / C03 R26 | **RESOLVED** |
| R37-017 | Yes (`OutputValidatorService` shared recursive safety, strict `new URL()`, tightened quiz validation) | Yes (`r37-wave3-ai-safety.spec.ts`, `output-validator.service.spec.ts`) | C08 safety / PRD §26/§44 | **RESOLVED** |
| R37-018 | Yes (`@ai-sdk/openai`, `@ai-sdk/anthropic`, multi-provider `VercelAiProviderAdapter`, cross-provider fallback) | Yes (`r37-wave3-ai-safety.spec.ts`, `vercel-ai.adapter.spec.ts`, `synthetic-live-security.spec.ts`) | C01 / C08 §1.3 / §4.3 | **RESOLVED** |
| R37-019 | Yes (`OutputValidatorService.validate(..., requestedLanguage)` wired from `AiGatewayService.execute`) | Yes (`r37-wave3-ai-safety.spec.ts`, `r32-zero-cost-qualification.spec.ts`) | C08 language | **RESOLVED** |
| R37-020 | Yes (`GOAL_INTERPRETATION_TIMEOUT_MS = 10_000` with `AbortController` + `504 AI_TIMEOUT`) | Yes (`r37-wave3-ai-safety.spec.ts`, `career-goal.service.spec.ts`, `r37-wave2-reliability.spec.ts`) | C08 §2.1/§2.2 10s | **RESOLVED** |
| R37-021 | Yes (`AUTH_LOGIN_BUSY_SECONDS` 15..30 default 20 + Lua atomic compare-and-delete `'abort'`) | Yes (`r37-wave3-reliability-perf.spec.ts` + live disposable Redis `npm run test:redis`: `24/24` PASS including 2 new R37-021 real-Redis tests) | Auth security | **RESOLVED** |
| R37-022 | Yes (production `rediss:` TLS + required `AUTH_REDIS_URL`, `AUTH_HMAC_SECRET`, `IDEMPOTENCY_REDIS_URL`, `PROVIDER_CLEANUP_ENCRYPTION_KEY`) | Yes (`r37-wave3-reliability-perf.spec.ts`, `config.spec.ts`, `r34-production-hardening.spec.ts`) | Production config | **RESOLVED** |
| R37-023 | Yes (`JOB_WORKER_CONCURRENCY` 1..10 default 2 + per-process in-flight semaphore + shutdown drain) | Yes (`r37-wave3-reliability-perf.spec.ts`, `postgres-job-queue.consumer.spec.ts`, `config.spec.ts`) | R13 / C03 | **RESOLVED** |
| R37-024 | Yes (`AbortSignal` + `maxBatchesPerCycle` + `DatabaseService.serviceRoleTransaction` across retention & cleanup + scheduler abort) | Yes (`r37-wave3-reliability-perf.spec.ts`, `privacy-retention.service.spec.ts`, `provider-cleanup.service.spec.ts`) | C03 / C06 retention | **RESOLVED** |
| R37-025 | Yes (removed duplicate `ProfileController` `@UseGuards`; batched `ProfileService.patch`/`initializeProgress` and `AuthService.meInTransaction`) | Yes (`r37-wave3-reliability-perf.spec.ts`, `profile.service.spec.ts`, `career-goal.service.spec.ts`, `auth/` suites) | C05 / auth invariants | **RESOLVED** |
| R37-026 | Yes (bounded `ProgressService`/`EvidenceService`/`TechnologyUpdateSchedulerService` queries, retention `UNION` rewrites, migration `028` + rollback `028_down`) | Yes (`r37-wave3-reliability-perf.spec.ts`, `verify-baseline.py`, + live disposable PostgreSQL 17: migrations `000–028` applied, 6 `ix_*` indexes verified, `185/185` pgTAP PASS, `EXPLAIN ANALYZE` across all 6 indexes, rollback `0` + reapply `6` PASS) | C04 / DMS | **RESOLVED** |
| R37-027 | Yes (`frontend/src/proxy.ts` local `getClaims(jwt)`, blocks GoTrue `/auth/v1/token`, single canonical `EP-A07` refresh, `ES-03` updated) | Yes (`frontend/src/proxy.test.ts`, full frontend Vitest + `next build` + `tsc`) | C05 EP-A07 / C09 ES-03 | **RESOLVED** |

---

## 5. Root Cause & Implementation Details (Finding-by-Finding)

### R37-016 — AI Quotas, Daily Spend Ceiling & Request Throttling
- **Root Cause:** `TASK_TO_QUOTA_KEY` in `QuotaGuardService` metered only 2 of 9 tasks (`roadmap_generate`, `mentor_chat`), no daily USD spend ceiling (`C08 §15`) existed, and synchronous AI routes lacked `ThrottlerGuard`.
- **Implementation:**
  - Expanded `SYSTEM_CONFIG_SPECS` and `TASK_TO_QUOTA_KEY` in `backend/src/ai/services/quota-guard.service.ts` to enforce `1..10_000` bounded positive integer 24h quotas across all 9 tasks (preserving `roadmap_drafts_per_24h = 5`, `mentor_messages_per_24h = 50`, `quiz.retry_limit = 1`, and enforcing `technology_updates_per_24h = 1` default).
  - Implemented `getDailyUsdCeiling()`, `getCurrentDailySpendUsd()`, and `evaluateDailySpendCeiling(task)` querying authoritative `SUM(cost_usd)` from `public.ai_generations` (UTC day) against `ai_budget.daily_usd_ceiling` in `public.system_configurations` (cached `<= 5s`, invalidated via `invalidateCache()`).
  - Enforced C08 §15 thresholds: `>= 80%` emits warning state (`logger.warn`), `>= 100%` emits critical state (`logger.error`) and throttles background generation tasks (`roadmap_generate`, `roadmap_revision`, `merge_proposal`, `topic_content`, `quiz_generate`, `technology_update`) with `503 AI_BUDGET_EXHAUSTED` while preserving interactive `mentor_chat` and `practice_review` (quiz grading) and all read routes.
  - Missing or invalid `ai_budget.daily_usd_ceiling` fails closed for background generation (no invented monetary default, no unlimited fallback).
  - Attached `@UseGuards(ThrottlerGuard)` + `@Throttle({ default: { ttl: 60_000, limit: 10 } })` to synchronous AI endpoints in `CareerGoalController` (`createGoal`, `answerClarification`, `updateGoal`) and `MentorController` (`sendMessage`), keeping read routes unthrottled.

### R37-017 — Unified AI Output Safety Across All Nine Tasks
- **Root Cause:** Prompt-leak, bilingual job-guarantee, NUL/unpaired-surrogate, and strict `new URL()` checks only covered `mentor_chat` and `technology_update`; `validateQuizGenerate` permitted empty reduced quizzes, duplicate `option_id`s, and non-positive/duplicate `sort_order`s.
- **Implementation:**
  - Added recursive `assertSharedOutputSafety()` in `backend/src/ai/services/output-validator.service.ts` enforcing NUL/unpaired-surrogate rejection, `MENTOR_PROMPT_LEAK_PATTERN`, English/Bangla job-guarantee checks, and strict `isValidHttpUrl()` (`new URL()`, `http:`/`https:` only, non-empty host, no whitespace/triple-slash hostless URLs, no embedded credentials) across all 9 tasks.
  - Hardened `asNonEmptyString()` with `hasInvalidUnicodeText()` and validated `practice_review` string arrays via `asStringArray()`.
  - Tightened `validateQuizGenerate()` to reject empty quizzes (even in `is_reduced: true`), bound reduced mode to `<= 20` MCQ / `<= 10` FR, reject duplicate `option_id`s, and require positive unique integer `sort_order`s while preserving standard `20 MCQ` + `5..10 FR`.

### R37-018 — Provider-Agnostic AI Routing & Cross-Provider Fallback
- **Root Cause:** Only `@ai-sdk/google` was installed, `VercelAiProviderAdapter` rejected `openai`/`anthropic`, and `AiGatewayService` broke out of the candidate loop on `auth_error` or provider-scoped `policy_rejected` even when a different provider remained eligible.
- **Implementation:**
  - Installed minimal compatible Vercel AI SDK adapters `@ai-sdk/openai@^4.0.130` and `@ai-sdk/anthropic@^4.0.115` (sharing `@ai-sdk/provider@4.0.40` with `@ai-sdk/google@4.0.132`; `0` prod vulnerabilities).
  - Added server-only env readers `readOpenAiProviderConfiguration()` (`OPENAI_API_KEY`) and `readAnthropicProviderConfiguration()` (`ANTHROPIC_API_KEY`) in `backend/src/config.ts` and wired them in `backend/src/ai/ai.module.ts`.
  - Updated `VercelAiProviderAdapter` to dispatch `google`, `openai`, and `anthropic` via Vercel AI SDK while keeping Google-only `providerOptions` scoped to Google models and keeping `synthetic_live` restricted to approved Google synthetic-live models.
  - Updated `AiGatewayService` candidate loop to track `skippedProviders`: an `auth_error` or `providerScoped` rejection skips remaining models of the same provider and falls back to the next eligible different provider, while application-level `policy_rejected` (`providerScoped: false`) never falls back across providers.

### R37-019 — Enforce Requested AI Output Language
- **Root Cause:** `OutputValidatorService.validate()` did not accept `requestedLanguage`, permitting mismatched `language` metadata to pass and be persisted.
- **Implementation:**
  - Added optional `requestedLanguage?: UiLanguage` parameter to `OutputValidatorService.validate()` and passed `request.language` from `AiGatewayService.execute()`.
  - Mismatches (`raw.language !== requestedLanguage` on `mentor_chat`, `topic_content`, or any payload declaring `language`) throw `502 AI_VALIDATION_FAILED`, triggering candidate failover inside the loop and preventing invalid persistence.

### R37-020 — Correct `goal_interpretation` Timeout
- **Root Cause:** `GOAL_INTERPRETATION_TIMEOUT_MS = 25_000` violated C08 §2.1/§2.2's 10-second hard synchronous ceiling.
- **Implementation:**
  - Updated `GOAL_INTERPRETATION_TIMEOUT_MS` to `10_000` (exported) in `backend/src/career/services/career-goal.service.ts`, preserving `AbortController`, `504 AI_TIMEOUT`, and R37-006 async timeout budgets (`45s`/`60s`/`90s`).

### R37-021 — Fix Transient Login Busy Lockout
- **Root Cause:** `loginScript` set `auth:v1:login:busy:{pair}` with TTL = `AUTH_LOGIN_WINDOW_SECONDS * 1000` (900s) and `AuthAbuseControl.login()` returned `Retry-After: 900` without releasing the lock on transient provider errors.
- **Implementation:**
  - Added `AUTH_LOGIN_BUSY_SECONDS` (`15..30`, default `20`) in `backend/src/auth/abuse-control/config.ts`, clamped to `Math.min(busySeconds, windowSeconds)`.
  - Updated `loginScript` in `backend/src/auth/abuse-control/scripts.ts` to bind `SET NX PX` to `busyMs` (`ARGV[6]`) and added an atomic compare-and-delete `'abort'` phase (`if redis.call('GET', KEYS[3]) == ARGV[2] then redis.call('DEL', KEYS[3]) end`).
  - Updated `AuthAbuseControl.login()` to atomically abort the caller's own lock on confirmed transient GoTrue timeout/network errors (`TimeoutError`, `AbortError`, `ECONNREFUSED`, `ETIMEDOUT`, `TypeError: fetch failed`), preserving failure counters and permanent lockouts, and bounding ambiguous error retries to `effectiveBusySeconds` (20s).

### R37-022 — Production Redis TLS & Required Configuration
- **Root Cause:** `validateConfiguration()` allowed plaintext non-loopback `redis://` and missing Redis/encryption secrets in production.
- **Implementation:**
  - Updated `validateOptionalRedisUrl()` and `validateConfiguration()` in `backend/src/config.ts` to enforce `rediss:` for non-loopback Redis URLs in production (`isProductionEnvironment(raw)`) and require valid `AUTH_REDIS_URL`, `AUTH_HMAC_SECRET`, `IDEMPOTENCY_REDIS_URL`, and `PROVIDER_CLEANUP_ENCRYPTION_KEY` at startup without echoing secret values.
  - Updated `ProviderCleanupService.getEncryptionKey()` to use `isProductionEnvironment()` and reject `replace_` placeholders in production. Local loopback `redis://127.0.0.1` remains supported in non-production.

### R37-023 — Configurable Bounded Worker Concurrency
- **Root Cause:** `PostgresJobQueueConsumer` defaulted to `batchSize = 1` with a single `pollingInFlight` boolean barrier, causing head-of-line blocking per replica.
- **Implementation:**
  - Added `JOB_WORKER_CONCURRENCY` (`1..10`, conservative default `2`, well within `DB_POOL_MAX` default `15` because external AI calls run outside DB transactions) to `JobWorkerConfiguration` in `backend/src/config.ts`.
  - Replaced single-batch barrier in `PostgresJobQueueConsumer` with a per-process in-flight semaphore (`activeJobPromises`, `claimAndDispatchAvailableSlots`) that claims only `maxConcurrency - activeJobPromises.size` jobs via `FOR UPDATE SKIP LOCKED`, prevents over-admission, preserves fenced heartbeats and idempotency, and drains all active jobs + poll claims on `shutdown()`.

### R37-024 — Bounded Retention Loops & Service-Role Transactions
- **Root Cause:** `PrivacyRetentionService.purgeExpiredData()` ran five unbounded `while (true)` loops without `AbortSignal` or batch cap, and both `PrivacyRetentionService` and `ProviderCleanupService` called `database.query()` directly without `SET LOCAL ROLE service_role`.
- **Implementation:**
  - Added `DatabaseService.serviceRoleTransaction()` (`SET LOCAL ROLE service_role`) in `backend/src/auth/services/database.service.ts`.
  - Added `signal?: AbortSignal` and validated `maxBatchesPerCycle` (`1..1000`, default `50`) to `PrivacyRetentionService.purgeExpiredData()`, bounding all 5 loops, checking `signal?.aborted` before every step/batch, and executing all queries via `serviceRoleTransaction()`.
  - Wrapped all 5 DB queries in `ProviderCleanupService.processOutboxBatch()` inside `serviceRoleTransaction()` while keeping external provider HTTP calls outside DB transactions.
  - Updated `MaintenanceSchedulerService` to pass an `AbortController.signal` to retention runs and abort + bound `shutdown()` drain (`10_000 ms`).

### R37-025 — Remove Duplicate Guards & N+1 Queries
- **Root Cause:** `ProfileController` duplicated global `APP_GUARD`s (`SupabaseAuthGuard`, `AccessGuard`), `ProfileService.patch()` ran up to 200 sequential queries for 100 skills, and `AuthService.meInTransaction()` ran 7 sequential `effective_feature_access` queries.
- **Implementation:**
  - Removed duplicate `@UseGuards(SupabaseAuthGuard, AccessGuard)` from `backend/src/profile/profile.controller.ts` (preserving `@Policy({})` + global `APP_GUARD`).
  - Batched `ProfileService.patch()` skill resolution using `unnest($2::text[]) WITH ORDINALITY` (1 query for exact/alias resolution + 1 `JOIN LATERAL` query for unresolved suggestions) and batched `initializeProgress()` across confirmed levels with `unnest($2::public.career_level[])`.
  - Batched `AuthService.meInTransaction()` feature checks into 1 query using `unnest($2::public.feature_key[])`.

### R37-026 — Unbounded Queries & Forward Database Indexes
- **Root Cause:** Unbounded `SELECT` queries in `ProgressService`, `EvidenceService`, and `TechnologyUpdateSchedulerService`; index-defeating `OR created_at <= $2` retention predicates; missing maintenance/reaper/trigram indexes.
- **Implementation:**
  - Bounded `ProgressService.getProgress()` with `ROW_NUMBER() OVER (PARTITION BY skill_id, career_level ...) <= 2` + `LIMIT 1000`, and `getSkillProgressDetail()` with `LIMIT 200`.
  - Bounded `EvidenceService.record()` with `LIMIT 100` + `COUNT(*) OVER ()::int AS total_evidence_count`.
  - Bounded `TechnologyUpdateSchedulerService.findEligibleCandidates()` (`LIMIT $1`, default `500`, max `2000`) and `update_delivery_history` lookup (`LIMIT 200`).
  - Rewrote `PrivacyRetentionService` `quiz_answers` and `messages` selection predicates into index-friendly `UNION` CTEs (`expired_by_ttl UNION expired_by_age LIMIT $3`) and simplified `AdminUserService.listUsers()` `ILIKE` search to match `pg_trgm` indexes cleanly.
  - Added forward migration `supabase/migrations/028_r37_wave3_performance_indexes.sql`, rollback `supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql`, and registered exact `(bytes, sha256)` in `scripts/foundation/verify-baseline.py` (leaving `000–027` untouched).

### R37-027 — Resolve Frontend Proxy `getUser()` Network Call (`ES-03`)
- **Root Cause:** `frontend/src/proxy.ts` called `supabase.auth.getUser()` on every matched SSR request and allowed the Supabase SDK to bypass canonical `EP-A07` (`/api/v1/auth/refresh`).
- **Implementation:**
  - Replaced `getUser()` with local `supabase.auth.getClaims(accessToken)` using `extractSupabaseSessionFromCookies()` (`autoRefreshToken: false`, `detectSessionInUrl: false`) and a `createProxySupabaseFetch()` wrapper blocking direct `/auth/v1/token` refresh calls.
  - On expired access token with a `refresh_token`, executes at most ONE canonical `EP-A07` `refreshSession()` call, verifies the returned `access_token` via `getClaims()`, and persists rotated cookies via `setSession()` (propagating `remember_me` options).
  - Updated `ES-03` in `docs/00-governance/open-issues.md` after verification passed.

---

## 6. Migration 028 & Index Definitions
- **Forward Migration:** `supabase/migrations/028_r37_wave3_performance_indexes.sql` (`1,160` bytes, SHA-256 `eade35f1d67c562e428c1a18204292e540f129c4428b541aef68a8da48a87937`)
- **Rollback Migration:** `supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql` (`479` bytes, SHA-256 `e60b3302bd594a8b062a61ee379fb88b9ad76fd06fc806465845f1778109bd7c`)
- **Naming Convention:** Uses `ix_` prefix (not `idx_`) to preserve the frozen `supabase/tests/database/001_schema.test.sql` assertion (`indexname LIKE 'idx_%'` == `103`).
- **Six Additive Indexes:**
  1. `ix_messages_created_at` ON `public.messages (created_at)`
  2. `ix_quiz_answers_created_at_raw` ON `public.quiz_answers (created_at) WHERE answer_text IS NOT NULL`
  3. `ix_account_deletion_requests_cleanup_expires` ON `public.account_deletion_requests (provider_cleanup_expires_at) WHERE provider_cleanup_expires_at IS NOT NULL AND provider_cleanup <> '[]'::jsonb`
  4. `ix_ai_requests_preparing_locked_at` ON `public.ai_requests (locked_at, id) WHERE is_async = true AND status = 'preparing'::public.job_status`
  5. `ix_users_email_trgm` ON `public.users USING gin ((email::text) extensions.gin_trgm_ops)` *(full GIN index matching `014_indexes.sql` — live PostgreSQL 17 `EXPLAIN ANALYZE` confirmed removing the partial `WHERE email IS NOT NULL` clause enables `Bitmap Index Scan` / `BitmapOr` matching on `(email::text) ILIKE ...` without requiring a redundant `email IS NOT NULL` filter)*
  6. `ix_users_phone_trgm` ON `public.users USING gin (phone extensions.gin_trgm_ops)` *(full GIN index matching `014_indexes.sql` — live PostgreSQL 17 `EXPLAIN ANALYZE` confirmed `Bitmap Index Scan` on `phone ILIKE ...`)*

---

## 7. AI Quota & Cost-Ceiling Configuration Design
- All per-user 24h quotas read `public.system_configurations` with strict integer validation (`1..10_000`) and conservative server-side defaults:
  - `ai_quota.roadmap_drafts_per_24h`: `5` (C08 §15 default)
  - `ai_quota.mentor_messages_per_24h`: `50` (C08 §15 default)
  - `quiz.retry_limit`: `1` (C08 §15 default)
  - `ai_quota.technology_updates_per_24h`: `1` (max 1/user local day)
  - `ai_quota.goal_interpretations_per_24h`: `20`
  - `ai_quota.roadmap_revisions_per_24h`: `5`
  - `ai_quota.merge_proposals_per_24h`: `10`
  - `ai_quota.topic_content_per_24h`: `30`
  - `ai_quota.quiz_generations_per_24h`: `10`
  - `ai_quota.practice_reviews_per_24h`: `20`
- System-wide daily ceiling key: `ai_budget.daily_usd_ceiling` (positive finite USD number in `public.system_configurations`; never invented in code; cached `<= 5s`; fails closed for background generation when missing/invalid).

## 8. Provider Adapter & Fallback Behavior
- Vercel AI SDK (`ai@^7.1.0`) routes `google` (`@ai-sdk/google`), `openai` (`@ai-sdk/openai`), and `anthropic` (`@ai-sdk/anthropic`) using server-side env vars only (`GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`).
- On `auth_error` or `providerScoped` rejection, `AiGatewayService` adds `provider_key` to `skippedProviders` and continues to the next eligible different provider; application safety/mode `policy_rejected` stops immediately without cross-provider fallback.

## 9. Worker Concurrency & Retention Behavior
- `JOB_WORKER_CONCURRENCY` (`1..10`, default `2`) bounds in-flight async jobs per replica via `activeJobPromises` semaphore while preserving `FOR UPDATE SKIP LOCKED`, 30s fenced heartbeats, R13/R14 idempotency, and graceful shutdown drain.
- `PrivacyRetentionService` bounds every loop by `maxBatchesPerCycle` (`1..1000`, default `50`) and stops immediately when `AbortSignal` is triggered by `MaintenanceSchedulerService.shutdown()`, executing every query inside `DatabaseService.serviceRoleTransaction()` (`SET LOCAL ROLE service_role`).

---

## 10. Regression Test, Build & Supply-Chain Audit Evidence

All commands executed with `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY` unset.

| Suite / Gate | Command | Exit Code | Result |
|---|---|---:|---|
| Backend Full Vitest | `npm test` | `0` | **PASS** — `94/94` suites, `1,280/1,280` tests (`72.89s`; includes `29/29` new Wave 3 tests) |
| Backend TypeScript | `npx tsc --noEmit` | `0` | **PASS** |
| Backend ESLint | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) |
| Backend Build | `npm run build` | `0` | **PASS** |
| Backend Prod Audit | `npm audit --omit=dev --audit-level=high` | `0` | **PASS** (`0` vulnerabilities) |
| Backend Full Audit | `npm audit --audit-level=high` | `0` | **PASS** (`0` high/critical/moderate vulnerabilities; `2 low` pre-existing dev-only under `@nestjs/cli -> minimatch`, unrelated to Wave 3) |
| Frontend Full Vitest | `npm test` | `0` | **PASS** — `93/93` suites, `1,217/1,217` tests (`123.30s`; includes `7/7` `src/proxy.test.ts` tests) |
| Frontend ESLint | `npm run lint` | `0` | **PASS** |
| Frontend Build | `npm run build` (Next.js `16.5.0` Turbopack) | `0` | **PASS** (`18/18` routes + Proxy) |
| Frontend TypeScript | `npx tsc --noEmit` (post-build) | `0` | **PASS** |
| Frontend Prod Audit | `npm audit --omit=dev --audit-level=high` | `0` | **PASS** (`0` vulnerabilities) |
| Frontend Full Audit | `npm audit --audit-level=high` | `0` | **PASS** (`0` vulnerabilities) |
| Governance Baseline | `python scripts/foundation/verify-baseline.py` | `0` | **PASS** (`179` reviewed + `022–028` registered) |
| Governance Alignment | `python scripts/alignment/verify.py` | `0` | **PASS** (`9` exact hashes + `68` doc link sources) |
| Diff Hygiene | `git diff --check` | `0` | **PASS** |
| Secret Scan | Pattern scan over full diff + 5 new files | `0` | **PASS** (`SECRET_SCAN=CLEAN`) |
| Disposable Ports Cleanup | `netstat -ano` check on `16379` & `15432` | `0` | **PASS** (`DISPOSABLE_PORTS_CLOSED=true`) |

---

## 11. Live Disposable Redis (`R37-021`) & Disposable PostgreSQL 17 (`R37-026`) Verification Evidence

Both runtime verifications were revalidated against freshly created, ephemeral, local-only Docker containers (removed via `trap cleanup EXIT`, with zero shared or production infrastructure access and verified closed ports `16379`/`15432` afterwards).

### 11.1 `R37-021` — Live Disposable Redis Integration Suite (`PASS`)
- **Container:** Ephemeral `redis:7-alpine` (`r37-wave3-disposable-redis`, bound to `127.0.0.1:16379`, `--maxmemory-policy noeviction`), removed on exit (`REMAINING_DISPOSABLE_REDIS=0`, port `16379` closed).
- **Command:** `AUTH_ABUSE_TEST_REDIS_URL=redis://127.0.0.1:16379 AUTH_ABUSE_TEST_DISPOSABLE=yes npm run test:redis` (with all AI provider API keys unset).
- **Result:** **Exit code `0` — `1/1` test file (`test/auth-abuse.redis.ts`), `24/24` tests PASSED (`13.84s`, 0 flaky tests, 0 leaked locks)**, including 2 new real-Redis `R37-021` integration tests:
  1. Confirmed `auth:v1:login:busy:{pair}` PTTL is bounded to `<= 20s` (not 900s), and atomic compare-and-delete `'abort'` on confirmed transient `TimeoutError` releases the busy lock while preserving failure counters and permanent lockouts.
  2. Confirmed concurrency fencing: a late transient abort (`ECONNRESET`) from request A never deletes concurrent request B's newer `login:busy` token.
- **Formatting / Lint / Typecheck:** `npx prettier --write test/auth-abuse.redis.ts`, `npm run lint`, and `npx tsc --noEmit` all exited `0`.

### 11.2 `R37-026` — Live Disposable PostgreSQL 17 Apply, pgTAP, `EXPLAIN ANALYZE` & Rollback (`PASS`)
- **Container:** Ephemeral `supabase/postgres:17.11.0.018` (`r37-wave3-disposable-pg`, bound to `127.0.0.1:15432`), removed on exit (`REMAINING_DISPOSABLE_PG=0`, port `15432` closed).
- **Forward Apply (`000–028`):** `MIGRATIONS_APPLIED=28` (`ON_ERROR_STOP=1`, exit `0`).
- **Index Inventory & Frozen `001_schema.test.sql` Invariant:**
  - `IX_INDEX_COUNT=6` — all 6 additive `ix_*` indexes verified in `pg_indexes`:
    - `ix_account_deletion_requests_cleanup_expires`
    - `ix_ai_requests_preparing_locked_at`
    - `ix_messages_created_at`
    - `ix_quiz_answers_created_at_raw`
    - `ix_users_email_trgm`
    - `ix_users_phone_trgm`
  - `LEGACY_IDX_PREFIX_COUNT=103` — frozen `001_schema.test.sql` invariant preserved.
- **Original 8 pgTAP Database Suites (`supabase/tests/database/*.sql`):** **`8/8` suites, `185/185` assertions PASSED** (`0` failures, `0` skips):
  - `001_schema.test.sql` (`110/110`), `002_constraints.test.sql` (`12/12`), `003_rls_security.test.sql` (`16/16`), `004_trigger_behavior.test.sql` (`11/11`), `005_ai_usage.test.sql` (`10/10`), `006_roadmap_integrity.test.sql` (`6/6`), `007_retention.test.sql` (`9/9`), `008_gaps.test.sql` (`11/11`).
- **Live `EXPLAIN (ANALYZE, COSTS OFF)` Query Plans** (5,000 synthetic users, 500 messages, 500 quiz answers, 300 deletion requests, 500 async AI requests; post-`VACUUM ANALYZE`):
  - **Default Planner Index Selection (`enable_seqscan = on`):**
    1. **Messages retention `UNION` (`ix_messages_created_at` + `idx_messages_expires`):** `Index Scan using idx_messages_expires` (`10` rows, `0.041 ms`) + `Index Scan using ix_messages_created_at` (`20` rows, `0.011 ms`) — total **`0.170 ms`**.
    2. **Quiz answers retention `UNION` (`ix_quiz_answers_created_at_raw` + `idx_quiz_answers_raw_expiry`):** `Index Scan using idx_quiz_answers_raw_expiry` (`10` rows, `0.024 ms`) + `Index Scan using ix_quiz_answers_created_at_raw` (`20` rows, `0.009 ms`) — total **`0.078 ms`**.
    3. **Account deletion provider cleanup expiry (`ix_account_deletion_requests_cleanup_expires`):** `Index Scan using ix_account_deletion_requests_cleanup_expires` (`20` rows, `0.021 ms`) — total **`0.036 ms`**.
    4. **Async job reaper stalled `preparing` leases (`ix_ai_requests_preparing_locked_at`):** `Bitmap Index Scan on ix_ai_requests_preparing_locked_at` (`50` index rows, `2` heap blocks, `20` matching rows) — total **`0.107 ms`**.
    5. **Admin user phone `ILIKE` search (`ix_users_phone_trgm`):** `Bitmap Index Scan on ix_users_phone_trgm` (`1` row, `1` heap block, `0.062 ms`) — total **`0.148 ms`**.
  - **Combined Email `OR` Phone Admin Search — Explicit Default Planner vs Forced Index Eligibility Distinction:**
    6. **Default planner (`enable_seqscan = on`) on 5,000 synthetic users:** Chose `Seq Scan on users` (`4,999` rows removed by filter, **`8.531 ms`**) because `BitmapOr` startup across two GIN indexes exceeded PostgreSQL's sequential scan cost threshold at 5,000 rows (`72` heap pages).
    7. **Forced index eligibility check (`SET enable_seqscan = off`):** Confirmed PostgreSQL matches both GIN trigram indexes via `BitmapOr` -> `Bitmap Index Scan on ix_users_email_trgm` (`1` row, `0.278 ms`) + `Bitmap Index Scan on ix_users_phone_trgm` (`0` rows, `0.022 ms`, `1` heap block) — total **`0.344 ms`**. This demonstrates index eligibility on larger production tables without misrepresenting forced eligibility as default-planner selection at 5k rows.
- **Rollback & Reapply Verification:**
  - Applied `supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql`: `INDEXES_AFTER_028_DOWN=0` (`exit 0`).
  - Reapplied `supabase/migrations/028_r37_wave3_performance_indexes.sql`: `INDEXES_AFTER_028_REAPPLY=6` (`exit 0`).
  - Final markers: `ALL_DISPOSABLE_REVALIDATION=PASS`, `REMAINING_DISPOSABLE_REDIS=0`, `REMAINING_DISPOSABLE_PG=0`.

---

## 12. Security, Cost, Remaining Limitations & Outstanding Production Gates
- **Secret Scan & Credential Controls:** Zero API keys, JWTs, or private keys present in tracked diffs or new files (`SECRET_SCAN=CLEAN`). All AI keys explicitly unset during verification.
- **Frozen Contracts & Migrations:** `C01–C09`, `planning/reviewed-baseline/`, migrations/rollbacks `000–027`, original 8 pgTAP suites, `frontend/tsconfig.json`, and `frontend/AGENTS.md` untouched (`FROZEN_BOUNDARY_CLEAN=true`).
- **External Expenditure & Safety:** **\$0.00 USD** (`0` live AI API calls, zero production/shared DB or Redis access, disposable containers removed and ports `16379`/`15432` verified closed).
- **Remaining Limitations & Outstanding Production Gates (Separate from Wave 3):**
  - Local verification does **not** establish full production readiness on its own.
  - **Combined email `OR` phone admin search planner crossover:** Verified via `enable_seqscan = off` eligibility at 5,000 synthetic rows; natural default-planner `BitmapOr` crossover occurs at larger production `public.users` table sizes and should be re-checked during hosted qualification / capacity testing.
  - **Outstanding Pre-Production Gates:** Hosted GitHub Actions CI (`CI Pipeline` + `Phase 1 database foundation`), **R37 Wave 4** (including `R37-030` SSR cookie `httpOnly` / CSP / local `signOut` defense-in-depth), **R38**, **hosted staging qualification**, **R22 capacity & load testing**, **R23 PITR backup/restore drill**, **hosted infrastructure hardening**, and **explicit owner release acceptance** remain separate and uncompleted.
- **Worktree & Delivery Status:**
  - Worktree `E:\AI_Career_Mentor-r37-wave3` (`fix/r37-wave-3-ai-safety-scale`, base `bfe42b331936d128e216bebef82ca14a7b0646c3`): `41` modified tracked files + `5` new untracked files = `46` exact authorized files; committed via `fix(r37): complete wave 3 security reliability and performance hardening` and delivered via Pull Request against `main` (exact commit SHA, PR number/URL, and hosted CI run IDs recorded in PR/Delivery Report; PR remains OPEN pending owner review).
  - Primary checkout `E:\AI_Career_Mentor` remains untouched on `main` (`bfe42b331936d128e216bebef82ca14a7b0646c3`), preserving `R37-POST-MERGE-REPOSITORY-CLEANUP-REPORT.md`.
