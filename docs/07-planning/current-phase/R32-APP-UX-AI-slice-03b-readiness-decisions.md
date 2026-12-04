# R32-APP-UX-AI — PR #72 Final Review & Slice 03B Architecture Decision Preparation

- **Task ID**: `R32-APP-UX-AI` (Read-Only PR #72 Review & Slice 03B Readiness Decision Report)
- **Date**: `2026-12-04`
- **Status**: `READ-ONLY REVIEW & ARCHITECTURE DECISION REPORT (Awaiting Owner Decisions D1–D4)`
- **Overall R32-APP-UX-AI Gate Status**: `in_progress / partially_executed` (NOT complete; do NOT close release gate)
- **Repository**: `https://github.com/dev-mhemon/AI_Career_Mentor` (`E:/AI_Career_Mentor`)
- **Inspected Local Checkout**:
  - Branch: `qualify/r32-app-ux-ai-wcag-slice-03a-f` (clean prior to creating this report)
  - Local `HEAD`: `86c7c14c476641efbcc84ebde1ab06b62c3b6e3f`
  - Latest `origin/main`: `27ea94c0676a363aaceea7d17b57b4112f2f2d58` (**PR #72 merge commit**)
- **Execution Boundary**: Strictly non-mutating review and architecture decision preparation. Zero application source edits, zero dependency changes, zero database migrations, zero environment edits, zero secret values inspected or disclosed, zero commits, pushes, PR actions, merges, or deployments, and no Slice 03B branch created.

---

## 1. Executive Summary

1. **PR #72 (`R32 Slice 03A-F: Firefox WCAG 2.1 AA Qualification Completion`)**:
   - **Live GitHub Status**: **ALREADY MERGED** by the repository owner (`dev-mhemon`) at `2026-12-04T09:53:43Z` into `main` at merge commit `27ea94c0676a363aaceea7d17b57b4112f2f2d58`.
   - **Post-Merge `main` CI**: **100% PASSED** (`CI Pipeline` Run `47310793653` and `Phase 1 database foundation` Run `47310793761`).
   - **Independent Audit Classification**: **APPROVE** (retrospective confirmation). All 3 changed files are narrowly scoped, zero production source or protected governance files were altered, Firefox `axe-core` remediation is technically sound, and accessibility claims do not exceed actual evidence. Two minor post-merge housekeeping notes are recorded below for the next Slice 03B task record.
2. **Manual Accessibility Qualification Status (Honest Preservation)**:
   - **Automated 3-Browser WCAG 2.1 AA Scans**: `126/126 PASS` (Chrome `42/42`, Firefox `42/42`, Playwright WebKit `42/42`, `0` violations).
   - **NVDA Screen Reader (Windows)**: **`OWNER-ABORTED / PARTIAL`** — registration page title and heading were announced; remaining flows were not executed.
   - **Native macOS/iOS Safari + VoiceOver**: **`DEFERRED / NOT EXECUTED`** — Apple hardware unavailable.
   - **WCAG 2.1 AA Conformance**: Complete conformance is **NOT** claimed until manual assistive-technology verification is completed or formally waived by the owner.
3. **Slice 03B Technical Blockers Resolved into Concrete Owner Decisions (D1–D4)**:
   - **D1 — Execution Environment**: Hosted staging does not yet exist. Owner must choose whether Slice 03B runs now as a **Local-Stack Live-Gemini Qualification** (local Docker Supabase + Redis + live NestJS + real Gemini API, with hosted staging infrastructure gates kept explicitly `BLOCKED`) or waits for hosted cloud staging provisioning.
   - **D2 — Synthetic-Live Gemini Routing (`C08 §18.1`)**: Current code rejects live Gemini execution unless `real_user_data_approved = true` and `AI_EXECUTION_MODE = real_user`. Approve the minimal fail-closed `synthetic_live` execution mode design (`NODE_ENV`/`APP_ENV` production guard + explicit `AI_SYNTHETIC_LIVE_APPROVED=true` opt-in + `provider_key <> 'synthetic'` exclusion + staging-only `real_user_data_approved = false` rows) so `C08 §18.1` is satisfied without flipping production approval flags.
   - **D3 — AI SDK Architecture (`C08 §1.3 / F-01 / D-AI-01`)**: Current backend uses `@google/genai` (`^3.6.1`) directly inside `backend/src/ai/services/gemini-provider.adapter.ts`, violating frozen C08 decision `D-AI-01` (mandatory **Vercel AI SDK**). Approve either migrating to `ai` + `@ai-sdk/google` **before** Slice 03B (recommended so live qualification tests the compliant adapter once) or granting an explicit temporary waiver for Slice 03B with a tracked mandatory remediation gate before release.
   - **D4 — Draft Evaluation Documentation**: `docs/08-testing/QA-plan.md`, `docs/08-testing/AI-evaluation.md`, and `docs/09-operations/deployment.md` are all **`Draft / review pending`** per `docs/00-governance/source-of-truth.md`. Owner must either ratify their derived rubrics/checklists or formally confirm that adopted C01/C05/C08 normative thresholds govern Slice 03B while the derived docs remain draft inputs.

---

## 2. Phase 1 — Comprehensive Read-Only Review of PR #72

### 2.1 PR #72 Verified Metadata & CI State

| Field | Verified Value |
|---|---|
| PR Number & Title | `#72` — `R32 Slice 03A-F: Firefox WCAG 2.1 AA Qualification Completion` |
| State | **`MERGED`** (`2026-12-04T09:53:43Z` by `dev-mhemon`) |
| Head Branch / Commit | `qualify/r32-app-ux-ai-wcag-slice-03a-f` @ `86c7c14c476641efbcc84ebde1ab06b62c3b6e3f` |
| Base Branch / Commit | `main` @ `e6ecfbc07c7ab636f08ee783c726a71be6598196` (PR #71 merge) |
| Merge Commit on `origin/main` | `27ea94c0676a363aaceea7d17b57b4112f2f2d58` |
| Mergeability / Conflicts | Clean merge; zero conflicts |
| PR Inline Comments / Unresolved Threads | `0` inline review comments, `0` unresolved conversations |
| PR Checks | `governance` (PASS, 8s), `backend` (PASS, 1m56s), `frontend` (PASS, 1m57s), `foundation` (PASS, 2m43s), `Vercel` (PASS), `Vercel Preview Comments` (PASS); `CodeRabbit` (skipped) |
| Post-Merge `main` CI (`27ea94c0`) | `CI Pipeline` Run `47310793653` (**SUCCESS**); `Phase 1 database foundation` Run `47310793761` (**SUCCESS**) |
| Total Diff Size | `3` files changed, `+137` insertions, `-1` deletion |

### 2.2 Finding-by-Finding Audit

| # | Audit Area | Inspected Evidence | Finding | Severity |
|---|---|---|---|---|
| 1 | **Firefox WCAG Remediation Correctness** | `frontend/e2e/r32-wcag-accessibility-slice-03a.spec.ts` (`+30` lines) | **PASS** — Scoped exclusively to `browserName === 'firefox'` via `test.beforeEach` + `page.addInitScript`. Deletes only the 8 JavaScript ARIA Element Reflection getters on `Element.prototype` (`ariaLabelledByElements`, `ariaDescribedByElements`, `ariaControlsElements`, `ariaOwnsElements`, `ariaActiveDescendantElement`, `ariaDetailsElements`, `ariaErrorMessageElements`, `ariaFlowToElements`) to avoid Mozilla Bug `2090055` / Playwright `#43967` & `#44135` (`TypeError: Element.ariaLabelledByElements getter: Value being assigned to Element is not an object`). All HTML `aria-*` IDREF attributes remain intact and fully audited by `axe-core` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`). | None |
| 2 | **Preservation of Chrome, Edge & WebKit Results** | `frontend/e2e/r32-wcag-accessibility-slice-03a.spec.ts` + task record | **PASS** — Guard `if (browserName !== 'firefox') return;` guarantees zero behavioral change on Chromium, Edge, or WebKit. Combined automated matrix holds at `126/126` scans (`42` Chrome + `42` Firefox + `42` Playwright WebKit) with `0` WCAG 2.1 AA violations. | None |
| 3 | **Scope Hygiene & Production Code Impact** | Full `gh pr diff 72` (`3` files) | **PASS** — Zero application code (`frontend/src/**`, `backend/src/**`), zero dependency files, zero migrations, and zero workflows modified. | None |
| 4 | **Protected Governance & Baseline Integrity** | `planning/reviewed-baseline/`, C01–C09, `supabase/migrations/`, `supabase/rollbacks/`, `supabase/tests/database/` | **PASS** — Zero protected files modified; `governance` and `foundation` CI workflows passed both pre-merge and post-merge (`27ea94c0`). | None |
| 5 | **Accessibility Claims vs. Evidence** | `docs/07-planning/current-phase/R32-APP-UX-AI-wcag-remaining-slice-03a-f.md` (`+106` lines) | **PASS** — Explicitly refuses to claim full WCAG 2.1 AA conformance; accurately documents Playwright WebKit != native macOS/iOS Safari VoiceOver, records NVDA and VoiceOver manual gaps with severity and WCAG SC references (`1.3.1`, `2.1.1`, `2.4.3`, `3.3.1`, `4.1.2`, `4.1.3`), and includes a concrete 9-flow manual AT protocol. | None |
| 6 | **`START-HERE.md` Governance Alignment** | `docs/00-governance/START-HERE.md` (`+1 / -1` line) | **PASS (with post-merge housekeeping note)** — Accurately reconciled PR #71 (`e6ecfbc0`) and kept overall `R32-APP-UX-AI` at `in_progress / partially_executed`. Because `START-HERE.md` was committed prior to PR #72 merge, its wording still says "uncommitted local delivery pending owner review"; this is normal pre-merge wording and should be updated to cite merge commit `27ea94c0` on the next authorized task branch. | Info (Housekeeping) |
| 7 | **Subsequent Owner NVDA Attempt Update** | `R32-APP-UX-AI-wcag-remaining-slice-03a-f.md` vs. post-commit owner NVDA run | **INFO** — At PR #72 commit time (`14:47+06:00`), NVDA was accurately recorded as `BLOCKED / NOT EXECUTED`. Following the owner's subsequent partial NVDA test on Windows, all Slice 03B and onward tracking records must preserve the updated status: **NVDA = `OWNER-ABORTED / PARTIAL`** (registration page title and heading announced; remaining flows not tested) and **Native macOS/iOS Safari + VoiceOver = `DEFERRED / NOT EXECUTED`**. | Info (Housekeeping) |

### 2.3 PR #72 Classification

**Classification: `APPROVE` (Already Merged by Owner at `27ea94c0676a363aaceea7d17b57b4112f2f2d58` — Verified Safe & Green)**

PR #72 introduced zero defects, passed every required pre-merge and post-merge CI check (`governance`, `backend`, `frontend`, `foundation`, `Vercel`), preserved all immutable baselines, and made no overstated WCAG claims. No revert or follow-up fix to PR #72 is needed.

---

## 3. Phase 2 — Slice 03B Architecture & Governance Decision Analysis

### 3.1 Blocker A — Execution Environment: Hosted Staging vs. Local Docker + Live NestJS + Real Gemini

#### Current Infrastructure Audit (Verified Read-Only)
- **Hosted Staging Environment**: Does **not** exist yet. No non-loopback staging URLs (`STAGING_API_URL`, `STAGING_FRONTEND_URL`, staging Supabase project, staging Redis, or cloud deployment target) are configured. In `docs/09-operations/deployment.md`, all 7 operational ownership domains are currently `Pending owner assignment`.
- **Local Live Stack (Available Today on Developer Workstation)**:
  - Local Docker Supabase (`127.0.0.1:56321` Auth/API, `127.0.0.1:56322` PostgreSQL) — running and healthy; all 8 canonical benchmark roles (`frontend-development`, `backend-development`, `full-stack-development`, `qa-automation-sdet`, `devops`, `mobile-development`, `cybersecurity`, `ai-ml-engineering`) exist as `approved` in `public.career_roles` (among 13 approved roles).
  - Local Docker Redis (`127.0.0.1:56379`) — running and healthy.
  - Live NestJS backend (`:3200`) and Next.js frontend (`:3000`) — stopped right now, immediately startable on demand.
  - `backend/.env` — `GEMINI_API_KEY` is configured (`SET_NONEMPTY`); database/Redis URLs are strictly loopback (`127.0.0.1`); `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` are unset.

#### Capability Comparison Matrix

| Qualification Dimension | Local Docker Supabase + Redis + Live NestJS + Real Gemini | Hosted Cloud Staging (Supabase + Managed Redis + Cloud Backend/Frontend) |
|---|---|---|
| **8-Role × 3-Language (24-Cell) Live Gemini Benchmark** (quality, JSON schema parse rate `>98%`, multilingual parity `<=10%`, forbidden-claim check) | **TESTABLE** (real Gemini API responses, full NestJS `AiGatewayService` + `OutputValidatorService` + PostgreSQL persistence) | **TESTABLE** |
| **AI Latency Budgets** (sync P95 `<8s` / hard `10s`, async accept `<300ms`, worker P95 `<45s`) | **PARTIAL / INDICATIVE** (measures real Gemini API + local DB latency; excludes cloud egress/ingress RTT and shared-pool contention) | **FULL RELEASE-GRADE** |
| **Prompt Injection Resistance, `<untrusted_data>` Isolation & PII/Secret Redaction Before Egress** | **TESTABLE** (identical `ContextBuilderService` + live Gemini behavior) | **TESTABLE** |
| **PostgreSQL RLS Cross-User Isolation & Admin Privacy Boundary** | **TESTABLE** (real PostgreSQL 17 RLS policies via local Supabase) | **TESTABLE** |
| **Redis `H-IDEM` Idempotency, Rate Limiting & Circuit Breaker / Intra-Provider Fallback Telemetry (`fallback_used`)** | **TESTABLE** (real Redis + live NestJS + Gemini fallback chain `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`) | **TESTABLE** |
| **Failure Atomicity & `generation-off` Degradation** | **TESTABLE** | **TESTABLE** |
| **Cross-Provider Fallback (`Google` → `OpenAI` / `Anthropic`)** | **BLOCKED** unless secondary provider keys are provisioned and SDK abstraction supports them | **BLOCKED** until secondary provider keys + Vercel AI SDK are configured |
| **Cloud TLS, Ingress/Reverse Proxy (`AUTH_TRUSTED_PROXY_CIDRS`), CORS & Production Header Security** | **NOT TESTABLE** (loopback only) | **REQUIRED FOR RELEASE** |
| **Managed Supabase PgBouncer Transaction Pool (`6543`) + Direct Session Pool (`5432`) Parity (`R25`)** | **NOT TESTABLE** | **REQUIRED FOR RELEASE** |
| **Managed Redis `noeviction`, TLS & Failover (`R14`, `R31`)** | **NOT TESTABLE** | **REQUIRED FOR RELEASE** |
| **Real Email/SMS OTP Provider Delivery (Resend / SSL Wireless)** | **NOT TESTABLE** (local mailpit / mock) | **REQUIRED FOR RELEASE** |
| **Load / Capacity Qualification (`R22`) & PITR Restore Drill (`R23`)** | **NOT TESTABLE** | **REQUIRED FOR RELEASE** |

#### Architectural Conclusion for Blocker A
- **Recommendation**: Split Slice 03B cleanly into two explicitly labeled gates:
  1. **Slice 03B-Local (Local-Stack Live-Gemini Qualification)**: Execute now (once D2/D3/D4 are decided) against isolated local Docker Supabase + Redis + live NestJS + real Gemini API to qualify the entire application AI/security/RLS/idempotency/24-cell multilingual benchmark surface without waiting for cloud provisioning.
  2. **Slice 03B-Hosted (Hosted Staging Infrastructure & Release-Gate Qualification)**: Remains explicitly **`BLOCKED`** until hosted staging infrastructure (cloud backend/frontend, staging Supabase project with PgBouncer, managed Redis, email/SMS providers, and operational owners in `deployment.md`) is provisioned.
- **Hard Governance Rule**: Local-stack evidence **must never** be reported as hosted staging sign-off, and overall `R32-APP-UX-AI` cannot close until both hosted staging and manual accessibility gates are satisfied or formally signed off by the owner.

---

### 3.2 Blocker B — Synthetic-Live Gemini Routing (`C08 §18.1` Compliance)

#### Why Current Code Blocks `real_user_data_approved = false` Live Gemini Execution
Exact blocking points verified in the codebase:
1. `backend/src/ai/ai.types.ts` — `AiExecutionMode` only allows `'real_user' | 'synthetic'`.
2. `backend/src/config.ts` (`readAiGatewayConfiguration`) — Only parses `'real_user'` or `'synthetic'`.
3. `backend/src/ai/ai.module.ts` (lines 51–75) — Binds `SyntheticProviderAdapter` when `executionMode === 'synthetic'` (offline canned JSON, never calls Gemini) and binds `GeminiProviderAdapter` (or `UnconfiguredRealUserProviderAdapter`) only when `executionMode !== 'synthetic'`.
4. `backend/src/ai/services/model-router.service.ts` (lines 61–88) —
   - Forces any non-`'synthetic'` mode to `'real_user'` and sets `requireRealUserApproval = true`, executing `WHERE is_active = true AND $1::public.ai_task = ANY(approved_tasks) AND ($2::boolean = false OR real_user_data_approved = true)`.
   - In `'synthetic'` mode, `requireRealUserApproval = false` returns `synthetic/synthetic-offline-v1` (rank 1, input price `0.000000`) ahead of real models without excluding `provider_key = 'synthetic'`.
5. `backend/src/ai/services/gemini-provider.adapter.ts` (lines 365–371) — Explicitly throws `ProviderInvocationError('policy_rejected', ..., 503)` whenever `request.mode === 'synthetic'`.
6. `supabase/migrations/027_seed_gemini_real_user_models.sql` (immutable applied migration) — Seeds `google/gemini-3.8-flash` (rank 1), `google/gemini-3.5-flash-lite` (rank 2), and `google/gemini-3.1-flash-lite` (rank 3) with `real_user_data_approved = true`. Under `C08 §18.1`, staging/evaluation Gemini rows that have NOT received signed zero-retention/no-training real-user-data approval must carry `real_user_data_approved = false` and must only receive synthetic data.

#### Smallest Safe Solution: Fail-Closed `synthetic_live` Execution Mode
Design principle: **Never flip `real_user_data_approved` to `true` to bypass `C08 §18.1`, never weaken `real_user` mode, and never allow `synthetic_live` in production.**

1. **Extend Execution Mode Type (`backend/src/ai/ai.types.ts` & `backend/src/config.ts`)**:
   - Change `AiExecutionMode = 'real_user' | 'synthetic' | 'synthetic_live'`.
   - Parse `AI_EXECUTION_MODE=synthetic_live` in `readAiGatewayConfiguration()`.
2. **Hard Fail-Closed Production Startup Guard (`backend/src/config.ts`)**:
   - In `readAiGatewayConfiguration()` / `validateBackendConfig()`:
     - If `AI_EXECUTION_MODE === 'synthetic_live'` AND (`NODE_ENV === 'production'` OR `APP_ENV === 'production'`), **throw a fatal startup configuration error** immediately (application refuses to boot).
     - Require an explicit secondary opt-in environment variable `AI_SYNTHETIC_LIVE_APPROVED=true`; if missing or false when `AI_EXECUTION_MODE === 'synthetic_live'`, **throw a fatal startup error**.
   - Result: Accidental production deployment with `synthetic_live` is structurally impossible.
3. **Provider Binding (`backend/src/ai/ai.module.ts`)**:
   - `executionMode === 'synthetic'`: binds `SyntheticProviderAdapter` (rejects `'real_user'` and `'synthetic_live'` requests).
   - `executionMode === 'real_user'` OR `executionMode === 'synthetic_live'`: binds the live provider adapter (fails closed with `UnconfiguredRealUserProviderAdapter` if API key is missing — never silently falls back to `SyntheticProviderAdapter`).
4. **Model Selection (`backend/src/ai/services/model-router.service.ts`)**:
   - Preserve 3 distinct modes in `selectCandidates(task, requestedMode)`:
     - `'real_user'` (default fail-closed): `WHERE is_active = true AND $1::public.ai_task = ANY(approved_tasks) AND real_user_data_approved = true AND provider_key <> 'synthetic'` (adds defense-in-depth exclusion of `'synthetic'`).
     - `'synthetic_live'`: `WHERE is_active = true AND $1::public.ai_task = ANY(approved_tasks) AND provider_key <> 'synthetic'` (selects active real-provider models even when `real_user_data_approved = false`, while strictly excluding the offline mock `'synthetic'` provider).
     - `'synthetic'`: `WHERE is_active = true AND $1::public.ai_task = ANY(approved_tasks) AND provider_key = 'synthetic'` (deterministic offline mock only).
   - **Never** allow a runtime HTTP request parameter to override the server-configured `AI_EXECUTION_MODE` into `synthetic_live`.
5. **Live Provider Adapter Guard (`gemini-provider.adapter.ts` or new `vercel-ai.adapter.ts`)**:
   - Accept `request.mode === 'real_user' || request.mode === 'synthetic_live'`; continue rejecting `request.mode === 'synthetic'` with `policy_rejected` (`503`).
6. **Staging Model Row Provisioning Without Mutating Frozen `027`**:
   - Preserve `supabase/migrations/027_seed_gemini_real_user_models.sql` byte-for-byte.
   - For local/staging synthetic-live qualification, apply a dedicated non-production staging seed script (e.g., `supabase/seeds/staging_ai_models.sql` — applied only to disposable local/staging databases, never production) that sets `real_user_data_approved = false` on the `google` Gemini rows in that non-production database, proving end-to-end that `real_user` mode rejects them (`503` / zero eligible models) while `synthetic_live` mode routes to live Gemini cleanly.
7. **Real-User-Data Leakage Safeguards**:
   - **Environment Isolation**: `synthetic_live` runs exclusively against a disposable local/staging PostgreSQL database containing zero real user accounts or imported production data.
   - **Unconditional Redaction & Prompt Isolation**: `ContextBuilderService` PII/secret redaction and `<untrusted_data>` delimiter wrapping stay unconditionally active in `synthetic_live` mode (no bypass paths).
   - **Auditability Without Content Leakage**: Structured logs and telemetry tag `execution_mode: 'synthetic_live'` while continuing to omit raw prompts, completions, JWTs, and API keys (`AGENTS.md`, `C08 §17`).
   - **Explicit `real_user` Rejection Proof**: Automated test verifies that when `real_user_data_approved = false`, `AI_EXECUTION_MODE=real_user` fails closed and makes zero outbound provider calls.

#### Estimated Scope for Blocker B
- **Files touched (4–5 backend files + 1 non-production seed + unit tests)**: `backend/src/ai/ai.types.ts`, `backend/src/config.ts`, `backend/src/ai/ai.module.ts`, `backend/src/ai/services/model-router.service.ts`, active provider adapter, `backend/.env.example`, `docs/00-governance/config-register.md`, plus targeted Vitest specs.
- **Public C05 API impact**: Zero.
- **Complexity**: Small (~0.5 day including regression tests).

---

### 3.3 Blocker C — AI SDK Architecture (`@google/genai` vs. Mandatory Vercel AI SDK)

#### Current Implementation Audit
- `backend/package.json` line 29 declares `"@google/genai": "^3.6.1"`.
- `@google/genai` is imported in **only one production file**: `backend/src/ai/services/gemini-provider.adapter.ts` (`508` lines), injected behind the internal `AI_PROVIDER_ADAPTER` (`ProviderAdapter`) interface in `backend/src/ai/ai.module.ts` (`controllers: []`).
- Zero NestJS controllers, zero domain services (`roadmap`, `quiz`, `practice`, `mentor-chat`, `career-goals`), and zero frontend modules import `@google/genai`.

#### Exact C08 Specification Violations
Reading `docs/02-architecture/AI-System-Design.md` (C08 v1.1.1 — **Adopted / Active**):
1. **`C08 §1.3` (Architectural Boundaries)**: *"All model communications must route through the approved provider abstraction layer (**Vercel AI SDK**, PRD §47)."* — Direct `@google/genai` usage violates this requirement.
2. **`C08 F-01` & `D-AI-01` (FROZEN Decision)**: Mandates **Vercel AI SDK** as the unified provider abstraction layer across `Google`, `OpenAI`, and `Anthropic`.
3. **`C08 §18.2` (Provider Credential Convention)**: Specifies `GOOGLE_GENERATIVE_AI_API_KEY` (the standard `@ai-sdk/google` environment variable), whereas current `backend/src/config.ts` only reads `GEMINI_API_KEY`.
4. **Multi-Provider Fallback Readiness**: Direct `@google/genai` locks the live adapter to a single vendor SDK; adding `OpenAI` or `Anthropic` fallback later would force duplicate raw-SDK adapters instead of routing through Vercel AI SDK's unified `generateText()` interface.

#### Minimum Safe Migration Plan (Do NOT Implement Until Authorized)
1. **Dependencies (`backend/package.json` + `backend/package-lock.json`)**:
   - Add `ai` and `@ai-sdk/google` (pinned compatible versions for Node `>=24` / TypeScript `6` / ESM `"type": "module"`).
   - Remove `@google/genai` once parity tests pass so no raw vendor SDK remains in the backend bundle.
   - *(Note: Adding/removing npm dependencies requires explicit owner authorization.)*
2. **New Adapter (`backend/src/ai/services/vercel-ai.adapter.ts`)**:
   - Implement `VercelAiProviderAdapter implements ProviderAdapter` (same `invoke(request: ProviderInvocationRequest): Promise<ProviderInvocationResult>` contract).
   - Dispatch on `request.model.provider_key`:
     - `'google'` → `createGoogleGenerativeAI({ apiKey })(request.model.model_identifier)` via `generateText(...)` from `ai`.
     - Unknown / unconfigured providers (`'openai'`, `'anthropic'`, etc.) → fail closed with `ProviderInvocationError('provider_error', ..., 503)` until their `@ai-sdk/*` packages and keys are enabled.
   - Preserve every verified behavior from `gemini-provider.adapter.ts`:
     - `TASK_JSON_CONTRACTS` strict task system instructions.
     - JSON output enforcement (`providerOptions.google` `responseMimeType: 'application/json'` and `thinkingConfig` budget controls for Flash / Flash-Lite models).
     - `maxOutputTokens` cap (`request.maxOutputTokens ?? 2048`).
     - Dual cancellation/timeout handling (`abortSignal: controller.signal` + deterministic `timeoutPromise` race).
     - `stripMarkdownJsonFences()` sanitizer before handing output to `OutputValidatorService`.
     - Exact token accounting mapping (`usage.inputTokens` / `usage.outputTokens` / reasoning tokens) into `inputTokens` and `outputTokens`.
     - Error normalization (`mapProviderError` → `'timeout'` `504`, `'rate_limit'` `429`, `'provider_error'` `503`, `'policy_rejected'` `503`) with zero prompt/key logging.
3. **Configuration (`backend/src/config.ts`, `backend/.env.example`, `docs/00-governance/config-register.md`)**:
   - Read `GOOGLE_GENERATIVE_AI_API_KEY` first (`C08 §18.2`), falling back cleanly to `GEMINI_API_KEY` for backward compatibility with existing local `.env` setups.
4. **DI Swap (`backend/src/ai/ai.module.ts`)**:
   - Swap `GeminiProviderAdapter` for `VercelAiProviderAdapter` inside `AI_PROVIDER_ADAPTER` factory.

#### Public API Contract Impact
- **ZERO** — Because `AiModule` has `controllers: []` and all callers depend only on `AiGatewayService` → `AI_PROVIDER_ADAPTER` (`ProviderAdapter`), all 82 C05 HTTP endpoints, DTO schemas, error envelopes, headers, and frontend contracts remain 100% unchanged.

#### Required Regression Tests for Migration
- New `backend/src/ai/services/vercel-ai.adapter.spec.ts` matching 100% of coverage in `gemini-provider.adapter.spec.ts` (success path, fence stripping, timeout/abort, `429` rate limit, `503` provider error, `synthetic` rejection, `synthetic_live` acceptance, thinkingConfig/token usage mapping, sanitized error messages).
- Existing suites re-verified green:
  - `ai-gateway.service.spec.ts`
  - `model-router-circuit-breaker.spec.ts`
  - `output-validator.service.spec.ts`
  - `prompt-security-privacy.spec.ts`
  - `config.spec.ts`
  - `m14-cross-cutting.spec.ts`
- Full backend `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `npm test` (unit + Redis integration where applicable).

#### Estimated Scope for Blocker C
- **Files touched**: `backend/package.json`, `backend/package-lock.json`, `backend/src/ai/services/vercel-ai.adapter.ts` (new), `backend/src/ai/services/vercel-ai.adapter.spec.ts` (new), `backend/src/ai/ai.module.ts`, `backend/src/config.ts`, `backend/.env.example`, `docs/00-governance/config-register.md`, and removal of `gemini-provider.adapter.ts` + its spec.
- **Complexity**: Small–Medium (~0.5–1 day). **Strongly recommended BEFORE running the 24-cell live Gemini benchmark** so the live benchmark qualifies the C08-compliant Vercel AI SDK adapter once rather than repeating paid live-model runs twice.

---

### 3.4 Blocker D — Evaluation Documentation Approval Status

Per `docs/00-governance/source-of-truth.md` (inspected directly):

| Document | Governance Class | Approval Status | Binding Authority Today? | Role in Slice 03B |
|---|---|---|---|---|
| **C01–C09** (`PRD v1.4.1`, `SAD v1.1.1`, `DDD v1.2.2`, `DIS v1.1.1`, `API Spec v1.5.1`, `DMS v1.2.2`, `DB Validation Report v1.1`, `AI-SD v1.1.1`, `UIUX Spec v2.0.2`) | Core Specifications | **Adopted / Active** | **YES — Binding** | Normative requirements: `>98%` JSON schema parsing (`C08`), `>=90%` benchmark quality (`C08`), `<=10%` multilingual parity (`C08`), sync P95 `<8s` / hard `10s`, async accept `<300ms`, worker P95 `<45s`, `C08 §18.1` staging privacy rule, `D-AI-01` Vercel AI SDK, `C05` API/error contracts, `C06` RLS & SQL schema. |
| `docs/08-testing/QA-plan.md` | Derived Testing Plan | **`Draft / review pending`** | **NO** | Defines M01–M14 release ledger, R32 sub-gate breakdown, and operational sign-off structure. Cannot be treated as an approved contract without owner ratification. |
| `docs/08-testing/AI-evaluation.md` | Derived AI Eval Rubric | **`Draft / review pending`** | **NO** | Defines the concrete 8-role × 3-language (24-cell) benchmark rubric, scoring dimensions, and M05–M11 guardrail test scenarios. Needs owner sign-off (or explicit interim adoption) before its scoring thresholds gate release. |
| `docs/09-operations/deployment.md` | Derived Ops Runbook | **`Draft / review pending`** | **NO** | Defines staging/production topology, 7 operational owner roles (all currently `Pending owner assignment`), rollout/rollback procedures, and `R22`/`R23` drills. Required before hosted staging qualification. |

#### Owner Action Required for Blocker D
- **Option D4-A (Recommended)**: Owner explicitly ratifies `QA-plan.md` and `AI-evaluation.md` evaluation rubrics for Slice 03B (updating their status to approved in a dedicated governance commit, or recording written owner adoption in the Slice 03B authorization prompt) while leaving `deployment.md` draft until hosted staging owners are assigned.
- **Option D4-B**: Keep all three derived documents as `Draft / review pending`, and explicitly instruct Slice 03B to enforce **adopted C01/C05/C08 normative thresholds only**, using `AI-evaluation.md` / `QA-plan.md` strictly as non-binding execution checklists.

---

## 4. Security Implications & Architecture Compliance Assessment

1. **Privacy & Data-Boundary Risk (`C08 §18.1`, `AGENTS.md`)**:
   - Using `real_user_data_approved = true` in staging solely to bypass routing checks would violate `C08 §18.1` and blur the production privacy boundary. The proposed `synthetic_live` mode preserves `real_user` fail-closed semantics while enforcing a hard startup refusal under `NODE_ENV=production` / `APP_ENV=production` and requiring `AI_SYNTHETIC_LIVE_APPROVED=true`.
2. **Secret & Telemetry Hygiene**:
   - No API keys, JWTs, raw practice/chat content, or `process.env` dumps may be logged or written to benchmark artifacts. All Slice 03B benchmark reports must record only structured scores, latency percentiles, schema validation outcomes, token counts, model identifiers, and sanitized defect summaries.
3. **Architecture Compliance (`D-AI-01` / `C08 §1.3`)**:
   - Keeping `@google/genai` directly constitutes an active specification violation against frozen C08 decision `D-AI-01`. Migrating behind `AI_PROVIDER_ADAPTER` using `ai` + `@ai-sdk/google` removes this violation with zero external API impact and unlocks clean multi-provider fallback (`OpenAI` / `Anthropic`) later.
4. **Database & Baseline Immutability**:
   - Applied migrations `000`–`027` (including `027_seed_gemini_real_user_models.sql`), `planning/reviewed-baseline/`, C01–C09, `supabase/rollbacks/`, and the original 8 `supabase/tests/database/` suites remain byte-identical throughout all proposed changes.

---

## 5. Explicit Owner Decisions Required Before Slice 03B Implementation

| Decision ID | Decision Topic | Options | Recommended Choice |
|---|---|---|---|
| **D1** | **Slice 03B Execution Environment** | **D1-A**: Run **Slice 03B-Local** now (local Docker Supabase + Redis + live NestJS + real Gemini) and keep **Slice 03B-Hosted** explicitly `BLOCKED` until cloud staging is provisioned.<br>**D1-B**: Pause Slice 03B completely until hosted cloud staging is provisioned. | **D1-A** (unblocks immediate 24-cell AI, RLS, idempotency, and security qualification while remaining 100% honest about hosted staging blockers) |
| **D2** | **Synthetic-Live Gemini Routing (`C08 §18.1`)** | **D2-A**: Authorize implementing the fail-closed `synthetic_live` execution mode (`NODE_ENV`/`APP_ENV` production refusal + `AI_SYNTHETIC_LIVE_APPROVED=true` + `provider_key <> 'synthetic'` + non-production `real_user_data_approved = false` seed).<br>**D2-B**: Provide signed zero-retention/no-training real-user-data approval evidence for the active Gemini tier so `real_user_data_approved = true` is contractually valid. | **D2-A** (cleanest compliance with `C08 §18.1` for synthetic testing without waiting on vendor DPA/zero-retention legal sign-off) |
| **D3** | **Vercel AI SDK Migration (`D-AI-01`)** | **D3-A**: Authorize migrating `GeminiProviderAdapter` → `VercelAiProviderAdapter` (`ai` + `@ai-sdk/google`, removing `@google/genai`, adding `GOOGLE_GENERATIVE_AI_API_KEY` with `GEMINI_API_KEY` fallback) **before** running the 24-cell live Gemini benchmark.<br>**D3-B**: Issue an explicit written temporary waiver for Slice 03B using `@google/genai` and schedule mandatory Vercel AI SDK migration before MVP release. | **D3-A** (small 0.5–1 day scope, zero C05 API impact, avoids running paid 24-cell live evaluations twice) |
| **D4** | **Draft Evaluation Documentation Status** | **D4-A**: Ratify `AI-evaluation.md` and `QA-plan.md` rubrics for Slice 03B (keep `deployment.md` draft until cloud owners are assigned).<br>**D4-B**: Keep all 3 docs `Draft / review pending` and treat adopted C01/C05/C08 thresholds as the sole normative pass/fail criteria for Slice 03B. | **D4-A** (or **D4-B** if owner prefers not to promote docs yet; either cleanly resolves ambiguity once stated) |

---

## 6. Phase 3 — Recommended Ordered Execution Sequence & Dependencies

```mermaid
flowchart TD
    S1["Step 1: PR #72 Owner Merge & Green main CI (COMPLETE @ 27ea94c0)"] --> S2["Step 2: Owner Approvals (D1–D4) + Eval Doc Status Clarification"]
    S2 --> S3["Step 3: Backend Prep PR — Vercel AI SDK Migration (D3) + synthetic_live Mode (D2)"]
    S3 --> S4["Step 4: Slice 03B-Local — 24-Cell Live Gemini, RLS, Redis & Security Qualification"]
    S4 --> S5["Step 5: Slice 03B-Hosted — Cloud Staging Provisioning, Infra/Email/SMS/R22/R23 Qualification"]
    S4 --> S6A["Step 6A: Complete Manual Accessibility (Remaining Windows NVDA Flows + Native Safari VoiceOver)"]
    S5 --> S6B["Step 6B: Final R32-APP-UX-AI Release Gate Review & Owner Sign-Off"]
    S6A --> S6B
```

| Step | Action | Status | Dependencies | Scope & Exit Criteria |
|---|---|---|---|---|
| **Step 1** | Owner review & merge of PR #72 (`Slice 03A-F`) | **COMPLETE** (`27ea94c0676a363aaceea7d17b57b4112f2f2d58`, post-merge CI green) | None | Verified merged on `origin/main`; `CI Pipeline` (`47310793653`) and `Phase 1 database foundation` (`47310793761`) succeeded. |
| **Step 2** | Owner decisions on D1–D4 & evaluation documentation status | **BLOCKED — AWAITING OWNER** | Step 1 | Owner explicitly confirms D1 (Local vs. Hosted), D2 (`synthetic_live` design), D3 (Vercel AI SDK timing), and D4 (`QA-plan.md` / `AI-evaluation.md` authority). |
| **Step 3** | Dedicated Backend AI Readiness PR (Vercel AI SDK + `synthetic_live` mode) | **PENDING** | Step 2 (D2, D3) | Branched from `27ea94c0`; installs `ai` + `@ai-sdk/google` (removes `@google/genai`), implements `VercelAiProviderAdapter` + fail-closed `synthetic_live` mode + `GOOGLE_GENERATIVE_AI_API_KEY` fallback + full Vitest/lint/build/CI verification + `START-HERE.md` reconciliation. |
| **Step 4** | Slice 03B-Local Qualification (Local Docker Supabase + Redis + Live NestJS + Real Gemini) | **PENDING** | Step 3 (if D3-A) + D1-A | Runs 8-role × 3-language (24-cell) live Gemini benchmark (`>98%` JSON parse, `>=90%` quality, `<=10%` parity), prompt injection & PII redaction tests, RLS isolation, Redis `H-IDEM` idempotency, fallback telemetry, and failure atomicity; produces sanitized evidence report. |
| **Step 5** | Hosted Staging Provisioning & Slice 03B-Hosted Qualification | **BLOCKED — INFRASTRUCTURE** | Cloud staging env + `deployment.md` owner assignment + Step 4 | Qualifies cloud TLS/proxy (`AUTH_TRUSTED_PROXY_CIDRS`), managed PgBouncer (`R25`), managed Redis `noeviction` (`R14`/`R31`), real Resend/SSL Wireless delivery, load/capacity (`R22`), and PITR restore (`R23`). |
| **Step 6** | Manual Accessibility Completion & Final R32 Release-Gate Decision | **BLOCKED — MANUAL AT + STEP 5** | Step 5 + Windows NVDA completion + Apple hardware/VoiceOver session | Complete remaining Windows NVDA flows (currently `OWNER-ABORTED / PARTIAL`) and native macOS/iOS Safari + VoiceOver validation (currently `DEFERRED / NOT EXECUTED`), or obtain explicit owner risk acceptance before closing `R32-APP-UX-AI`. |

---

## 7. Next Action

- **Exact Next Task to Execute**: Await owner decisions on **D1–D4** above.
- **Once D2 and D3-A are authorized**: Create a fresh branch from `origin/main` (`27ea94c0676a363aaceea7d17b57b4112f2f2d58`) to implement **Step 3** (Vercel AI SDK migration + fail-closed `synthetic_live` mode + `START-HERE.md` post-PR-#72 reconciliation), verify in CI, and then execute **Step 4** (Slice 03B-Local 24-cell live Gemini, Supabase RLS, Redis idempotency, and security qualification).
