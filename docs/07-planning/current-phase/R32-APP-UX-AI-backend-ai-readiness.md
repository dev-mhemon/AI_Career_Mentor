# R32-APP-UX-AI — Backend AI Readiness: Vercel AI SDK + Synthetic-Live Mode

- **Task ID**: `R32-APP-UX-AI-BACKEND-AI-READINESS`
- **Date**: `2026-12-04`
- **Branch**: `feat/r32-backend-ai-readiness`
- **Base Checkpoint**: `origin/main` @ `27ea94c0676a363aaceea7d17b57b4112f2f2d58` (PR #72 merge commit; verified `MERGED` at `2026-12-04T09:53:43Z`)
- **Prior Local Branch**: `qualify/r32-app-ux-ai-wcag-slice-03a-f` (`86c7c14c476641efbcc84ebde1ab06b62c3b6e3f`)
- **Task State**: `IMPLEMENTED` / `EXECUTED` locally (uncommitted; awaiting owner review & commit/PR authorization; NOT accepted/merged/deployed)
- **Overall R32-APP-UX-AI Status**: `in_progress / partially_executed` (Slice 03B-Local, Slice 03B-Hosted, and manual AT validation remain pending)

---

## 1. Approved Owner Decisions Applied

| Decision | Binding Direction |
|---|---|
| **D1-A** | Execute Slice 03B-Local (separate follow-up task after this PR) using local Docker Supabase, local Redis, live NestJS backend, and real Gemini API; keep Slice 03B-Hosted (`R14`/`R22`/`R23`/`R25`, cloud TLS/proxy, real email/SMS) explicitly `BLOCKED`. |
| **D2-A** | Implement a secure, fail-closed `AI_EXECUTION_MODE=synthetic_live` execution mode enforcing `C08 §18.1` without weakening `real_user` or offline `synthetic` modes. |
| **D3-A** | Migrate Google Gemini provider integration from `@google/genai` to the mandatory **Vercel AI SDK** (`ai` + `@ai-sdk/google`, `C08 D-AI-01`) and remove `@google/genai`. |
| **D4-B** | Keep `docs/08-testing/AI-evaluation.md`, `docs/08-testing/QA-plan.md`, and `docs/09-operations/deployment.md` in `Draft / review pending` status; only adopted C01–C09 specifications are binding. |

---

## 2. Source Specifications & Contracts Followed

- `docs/02-architecture/AI-System-Design.md` (C08 v1.1.1 — Adopted): `§1.3`, `§2.3` (`F-01`), `§4.3`, `§5.1`, `§6.2.1–6.2.8`, `§18.1–18.2`, `D-AI-01` (FROZEN), `D-AI-02`, `D-AI-07`, `D-AI-08`, `D-AI-09`.
- `docs/05-api/API-Specification.md` (C05 v1.5.1 — Adopted): Zero public HTTP route, DTO, error envelope, or opt-in SSE contract changes (`AiModule` retains `controllers: []`).
- `docs/04-database/Data-Model-Schema.md` (C06 v1.2.2 — Adopted) & frozen migrations `000–027`: Zero schema modifications; zero changes to `000–027`, `supabase/rollbacks/`, `supabase/tests/database/`, or `planning/reviewed-baseline/`.

---

## 3. Architecture & Implementation Changes

### A. Vercel AI SDK Migration (`C08 D-AI-01`)
1. **Dependencies (`backend/package.json`, `backend/package-lock.json`)**:
   - Uninstalled `@google/genai` (`^3.6.1`) — verified zero `@google/genai` references remain anywhere in `backend/`.
   - Installed `ai` (`^7.1.0`) and `@ai-sdk/google` (`^4.0.132`).
2. **Provider Adapter (`backend/src/ai/services/vercel-ai.adapter.ts`)**:
   - Replaced `GeminiProviderAdapter` with `VercelAiProviderAdapter implements ProviderAdapter` using `createGoogleGenerativeAI({ apiKey })` from `@ai-sdk/google` and `generateText({ ..., output: Output.json({ name: request.outputSchemaId }), maxRetries: 0, abortSignal })` from `ai`.
   - Preserves all 9 C08 task JSON contracts, structured output validation (`OutputValidatorService`), `mentor_chat` text/safety/study-claim/language-reflection guardrails, opt-in SSE (`MentorController` streams DB-committed validated replies unchanged), `@ai-sdk/google` `thinkingConfig` (`minimal` for flash-lite, `low` for full flash on fast JSON tasks, omitted on long-form tasks), defensive markdown fence stripping (`NoObjectGeneratedError` recovery + `stripMarkdownJsonFences`), accurate token usage extraction (`usage.inputTokens` + `usage.outputTokens` without double-counting `reasoningTokens`), bounded candidate timeout + abort handling, circuit-breaker failover, and sanitized error/log mapping (zero credentials or user text ever exposed).
   - Enforces defense-in-depth mode, provider allowlist (`google` in `real_user`; `google` / `google_synthetic_live` in `synthetic_live`), and `real_user_data_approved` verification directly inside `invoke()`.
3. **Canonical Credential Configuration (`C08 §18.2`)**:
   - `readGoogleAiProviderConfiguration()` in `backend/src/config.ts` (with backward-compatible alias `readGeminiProviderConfiguration`) resolves `GOOGLE_GENERATIVE_AI_API_KEY` first and falls back to deprecated `GEMINI_API_KEY` without echoing values in errors or logs.

### B. Secure Fail-Closed `synthetic_live` Execution Mode (`C08 §18.1`)
1. **Startup & Config Validation (`backend/src/config.ts`, `backend/src/ai/ai.types.ts`)**:
   - Extended `AiExecutionMode` to `'real_user' | 'synthetic' | 'synthetic_live'`.
   - `AI_EXECUTION_MODE=synthetic_live` **fails closed at startup and service construction** if:
     - Any production marker (`NODE_ENV`, `APP_ENV`, `VERCEL_ENV`, `DEPLOY_ENV`) equals `'production'`.
     - Explicit `AI_SYNTHETIC_LIVE_APPROVED=true` is missing or false.
     - Live Google credentials (`GOOGLE_GENERATIVE_AI_API_KEY` or deprecated `GEMINI_API_KEY`) are missing (startup throws; `AiModule` also binds `UnconfiguredSyntheticLiveProviderAdapter` fail-closed).
     - `AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS` contains any non-reserved public domain (strictly restricted to RFC 2606 / RFC 6761 reserved non-routable suffixes `.local`, `.invalid`, `.test`, `.example`; defaults to `synthetic.local,synthetic.invalid`).
     - `AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS` contains any malformed UUID.
2. **Server-Controlled Synthetic Account & Data Boundary (`backend/src/ai/services/synthetic-live-boundary.service.ts`)**:
   - Never trusts client-supplied synthetic flags (`is_synthetic`, `synthetic`, `synthetic_account`, `execution_mode`, etc. — also stripped by `ContextBuilderService`).
   - Re-checks runtime production environment markers before every call.
   - Queries `public.users` in PostgreSQL by server-authenticated `user_id` (`SELECT id, email::text AS email, phone, status::text AS status FROM public.users WHERE id = $1 LIMIT 1`) and rejects (`403 FORBIDDEN`) any missing user, any account with a non-null `phone`, any account whose email domain is not a server-approved reserved non-routable synthetic domain, or any user outside `AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS` (when configured).
   - Scans raw `request.context` and `request.untrusted_inputs` before egress and rejects (`403 FORBIDDEN`) personal/sensitive keys (`email`, `phone`, `full_name`, `real_name`, `nid`, tokens, etc.) and real-user personal data (non-reserved emails, BD/international phones, NIDs, JWTs, API keys, URL credentials) before any external provider call can occur.
3. **Strict Model Routing & Zero Silent Mode Switching (`backend/src/ai/services/model-router.service.ts`, `backend/src/ai/services/ai-gateway.service.ts`, `backend/src/ai/ai.module.ts`)**:
   - `synthetic_live` routes **only** active non-synthetic models with `real_user_data_approved = false` (`provider_key <> 'synthetic'`).
   - `real_user` routes **only** active non-synthetic models with `real_user_data_approved = true` (`provider_key <> 'synthetic'`) — unchanged behavior.
   - `synthetic` offline mode remains unchanged and rejects `real_user` and `synthetic_live` requests.
   - Requests cannot escalate a `real_user` server into `synthetic_live`, and a `synthetic_live` server rejects `mode: 'real_user'` / `mode: 'synthetic'` rather than silently switching modes.
4. **Non-Production Model Seed (`scripts/ai/seed-synthetic-live-models.sql`)**:
   - Controlled non-production SQL seed inserting `provider_key = 'google_synthetic_live'` rows (`gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) with `real_user_data_approved = false` without touching frozen migrations `000–027` or production `real_user_data_approved = true` rows.

---

## 4. Changed Files

- **Modified**:
  - `backend/package.json`
  - `backend/package-lock.json`
  - `backend/.env.example`
  - `backend/src/config.ts`
  - `backend/src/config.spec.ts`
  - `backend/src/ai/ai.types.ts`
  - `backend/src/ai/ai.module.ts`
  - `backend/src/ai/services/ai-gateway.service.ts`
  - `backend/src/ai/services/context-builder.service.ts`
  - `backend/src/ai/services/model-router.service.ts`
  - `backend/src/ai/services/provider.adapter.ts`
  - `backend/src/technology-update/services/technology-update-scheduler.service.ts`
  - `backend/src/technology-update/technology-update-scheduler.service.spec.ts`
  - `docs/00-governance/config-register.md`
  - `docs/00-governance/START-HERE.md`
- **Added**:
  - `backend/src/ai/services/vercel-ai.adapter.ts`
  - `backend/src/ai/services/vercel-ai.adapter.spec.ts`
  - `backend/src/ai/services/synthetic-live-boundary.service.ts`
  - `backend/src/ai/synthetic-live-security.spec.ts`
  - `scripts/ai/seed-synthetic-live-models.sql`
  - `docs/07-planning/current-phase/R32-APP-UX-AI-backend-ai-readiness.md`
- **Deleted**:
  - `backend/src/ai/services/gemini-provider.adapter.ts`
  - `backend/src/ai/services/gemini-provider.adapter.spec.ts`
- **Preserved Untracked (from prior readiness review)**:
  - `docs/07-planning/current-phase/R32-APP-UX-AI-slice-03b-readiness-decisions.md`

---

## 5. Security Audit Remediation (SEC-01 through SEC-05)

All five findings from the read-only security review were remediated and verified with regression tests:

| Finding | Severity | Remediation Implemented | Verification Result |
|---|---|---|---|
| **SEC-01** — Fail-Closed Environment Detection | HIGH | Replaced blocklist with shared fail-closed `assertNonProductionEnvironmentForSyntheticLive()` in `backend/src/config.ts` and `SyntheticLiveBoundaryService`: requires `NODE_ENV` in `{development, test, staging}`, rejects missing/blank/unknown `NODE_ENV`, and rejects `prod`/`production`/`live` aliases across `NODE_ENV`, `APP_ENV`, `VERCEL_ENV`, `DEPLOY_ENV`, and `ENVIRONMENT` identically at startup and runtime. | **PASS** (`synthetic-live-security.spec.ts` + `config.spec.ts`) |
| **SEC-02** — Executable SQL Seed Protection | HIGH | Added executable `DO $$ ... $$` guard inside `BEGIN ... COMMIT` before any `INSERT` in `scripts/ai/seed-synthetic-live-models.sql`: requires `app.allow_synthetic_live_seed = 'yes'`, aborts if any real-user, null-email, phone-attached, placeholder (`@phone.invalid`, `@synthetic.mentor`), or non-reserved email row exists in `public.users`, aborts if any `phone`/`google`/`facebook` row exists in `public.user_auth_providers`, and documents the safe `PGOPTIONS` execution command. | **PASS** (verified against disposable local PostgreSQL `127.0.0.1:56322`: missing opt-in failed with `0` rows; real Gmail user failed with `0` rows; `@phone.invalid` placeholder failed with `0` rows; linked Google OAuth failed with `0` rows; approved synthetic-only sandbox succeeded inserting 3 `google_synthetic_live` rows while leaving 3 production `google` rows untouched; full rollback verified) |
| **SEC-03** — Synthetic Account Eligibility | MEDIUM | `SyntheticLiveBoundaryService` now requires `account.status === 'active'`, queries `EXISTS (... FROM public.user_auth_providers WHERE provider IN ('phone', 'google', 'facebook'))` to reject linked phone/OAuth identities, and `isReservedSyntheticEmailDomain()` explicitly rejects `phone.invalid` and `synthetic.mentor` (and subdomains). | **PASS** (`synthetic-live-security.spec.ts` + `config.spec.ts`) |
| **SEC-04** — Deep Payload Fail-Closed & Staging UUID Allowlist | MEDIUM | Changed `containsProhibitedPersonalData()` cutoff `if (depth > 8)` from `return false` to `return true` (fail-closed rejection of payloads exceeding inspection depth). Added startup guard in `validateConfiguration()` requiring `AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS` whenever `synthetic_live` targets a non-loopback `DB_HOST` or `SUPABASE_URL` while keeping local disposable loopback usable. | **PASS** (`synthetic-live-security.spec.ts` + `config.spec.ts`) |
| **SEC-05** — Background Scheduler Isolation | LOW | Rejected `TECH_UPDATE_SCHEDULER_ENABLED=true` under `AI_EXECUTION_MODE=synthetic_live` in both `validateConfiguration()` and `TechnologyUpdateSchedulerService` constructor so background sweeps cannot load real-user context in `synthetic_live` mode. | **PASS** (`config.spec.ts` + `synthetic-live-security.spec.ts` + `technology-update-scheduler.service.spec.ts`) |

---

## 6. Verification Results (All Mocked — Zero Live Gemini Credits Spent)

| Check | Command | Exit Code | Result |
|---|---|---|---|
| TypeScript Check | `cd backend && npx tsc --noEmit` | `0` | `PASS` (0 errors) |
| ESLint Check | `cd backend && npm run lint` | `0` | `PASS` (0 errors, 0 warnings) |
| NestJS Build | `cd backend && npm run build` | `0` | `PASS` |
| Backend Full Test Suite | `cd backend && npm test` | `0` | **`PASS` — `83/83` test files, `1,174/1,174` tests, `0` failed** |
| Focused Security Regression Suites | `cd backend && npx vitest run src/ai/synthetic-live-security.spec.ts src/ai/services/vercel-ai.adapter.spec.ts src/config.spec.ts src/technology-update/technology-update-scheduler.service.spec.ts` | `0` | **`PASS` — `4/4` files, `57/57` tests** (`synthetic-live-security.spec.ts` `11/11`, `vercel-ai.adapter.spec.ts` `15/15`, `config.spec.ts` `19/19`, `technology-update-scheduler.service.spec.ts` `12/12`) |
| Backend Redis Integration Suite | `cd backend && AUTH_ABUSE_TEST_REDIS_URL=redis://127.0.0.1:56379 AUTH_ABUSE_TEST_DISPOSABLE=yes npm run test:redis` | `0` | **`PASS` — `1/1` test file (`test/auth-abuse.redis.ts`), `22/22` tests** |
| SQL Seed Guard Verification | Local disposable Docker PostgreSQL `127.0.0.1:56322` (non-production, rolled-back isolation) | `0` | **`PASS`** (5/5 scenarios: missing opt-in, real user, `@phone.invalid`, linked OAuth, synthetic-only pass + zero mutation rollback) |
| Legacy SDK Removal Check | `git grep -n "@google/genai" -- backend/` | `1` (0 matches) | `PASS` (zero references remain) |
| Baseline Integrity | `python scripts/foundation/verify-baseline.py` | `0` | `PASS` |
| Alignment & Link Integrity | `python scripts/alignment/verify.py` | `0` | `PASS` |
| Git Diff Hygiene | `git diff --check` | `0` | `PASS` |

*(No shared frontend API/DTO contracts changed; zero files under `frontend/` were modified.)*

---

## 7. Remaining Blockers & Next Action

1. **Owner Authorization for Delivery**: Review local diff on `feat/r32-backend-ai-readiness` and authorize commit, push, PR creation, and CI monitoring.
2. **Slice 03B-Local (Next Qualification Task after Merge)**: Seed `scripts/ai/seed-synthetic-live-models.sql` into local Docker Supabase, provision server-verified `@synthetic.local` accounts, start live NestJS in `AI_EXECUTION_MODE=synthetic_live` + `AI_SYNTHETIC_LIVE_APPROVED=true`, and run the 8-role × 3-language (24-cell) live Gemini, RLS, Redis idempotency, prompt-injection, and fallback qualification.
3. **Slice 03B-Hosted (`BLOCKED — Infrastructure`)**: Hosted cloud staging provisioning, `deployment.md` operational owners, managed PgBouncer (`R25`), managed Redis `noeviction` (`R14`/`R31`), real email/SMS delivery, load/capacity (`R22`), and PITR restore (`R23`).
4. **Manual Accessibility (`BLOCKED / PARTIAL`)**: Windows NVDA remains `OWNER-ABORTED / PARTIAL` (registration title & heading announced; remaining flows untested); native macOS/iOS Safari + VoiceOver remains `DEFERRED / NOT EXECUTED` (Apple hardware unavailable). Complete WCAG 2.1 AA conformance is not claimed.
