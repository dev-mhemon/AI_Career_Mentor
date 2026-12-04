# R32 Slice 03B — Targeted Live Gemini Retest Report (Post-PR #74 Cooldown & Language Remediation)

> **Qualification Classification**: `EXECUTED` — Standalone targeted live retest report (not owner-accepted; does **not** requalify the full 8-role × 3-language benchmark or learning-lifecycle suite).
> **Overall Targeted Retest Acceptance Verdict**: **`FAIL` (Upstream Gemini Multi-Model Saturation / Free-Tier Quota Exhaustion)** — Both PR #74 code remediations (**Finding #1** per-model cooldown, `RetryInfo` clamping, exponential backoff, primary-skip routing, and single half-open probe gating; **Finding #2** current-turn language priority with `0%` Bangla contamination on English turns following 3 Bangla turns) **worked as designed in live execution**, but live end-to-end acceptance criteria **FAILED** because Google Gemini upstream saturated all three free-tier models concurrently (`429` on rank-1 `gemini-3.8-flash`, repeated `503` on rank-2 `gemini-3.5-flash-lite`, and `502`/`504` on rank-3 `gemini-3.1-flash-lite`), causing 1 synchronous timeout (`504`, `25,098ms`) in Phase B, 3 upstream failures (`502`/`504`/`503`) on Phase C Turns 8–10, and exposing one concurrency HTTP-status edge case (`502` vs `503`) during simultaneous all-model half-open probing.

---

## 1. Execution Metadata & Owner Authorization

| Field | Verified Value |
|---|---|
| Execution Date (UTC / Local) | `2026-12-04T13:51:35Z` – `2026-12-04T13:59:54Z` (`19:51` – `19:59` UTC+6) |
| PR Under Qualification | PR #74 — `fix(ai): complete R32 reliability and language integration` |
| Exact Tested `origin/main` Merge SHA | `6bc85445407983359700e67884c1e4114756e718` (merged `2026-12-04T13:18:26Z`) |
| Post-Merge `main` CI — `CI Pipeline` | Run `47342466966` — **`success`** |
| Post-Merge `main` CI — `Phase 1 database foundation` | Run `47342467057` — **`success`** |
| Dedicated Isolated Worktree | `E:\AI_Career_Mentor-r32-live-retest` |
| Dedicated Branch | `qualify/r32-slice-03b-live-retest` (created cleanly at `6bc85445407983359700e67884c1e4114756e718`) |
| Primary Workspace Protection | `E:\AI_Career_Mentor` (`qualify/r32-app-ux-ai-live-local-slice-03b` @ `accac07ec3cd8665a003d442948f3a80de8f9e0e`) untouched; `E:\AI_Career_Mentor-r32-remediation` (`915827d1`) untouched |
| Application Source-Code Changes | **ZERO** (exact merged `origin/main` code tested unmodified) |
| Owner Authorization Scope | **Option A Approved with Mandatory Cost-Guard Modification** — waived test-specific `2,500 in / 1,000 out` per-attempt token ceilings in favor of unmodified application limits (`goal_interpretation`: `4,000 in / 1,500 out`; `mentor_chat`: `8,000 in / 2,000 out`), enforced non-negotiable `$0.20` early-stop, `$0.25` hard expenditure cap, `27` max logical AI requests, `40` max individual provider attempts, `maxRetries: 0`, and `google_synthetic_live` (`real_user_data_approved = false`) routing |

---

## 2. Phase A — Zero-Cost Regression & Build Verification

Executed in `E:\AI_Career_Mentor-r32-live-retest\backend` against unmodified `6bc85445407983359700e67884c1e4114756e718` prior to any live API calls:

| Verification Check | Command | Result |
|---|---|---|
| Clean dependency install | `npm ci --prefer-offline` | **PASS** (`exit 0`) |
| Cooldown & language unit suites | `npx vitest run src/ai/gemini-cooldown-fallback.spec.ts src/mentor/mentor-language-priority.spec.ts` | **PASS** (`2/2` files, `17/17` tests, `5.74s`) |
| R32 integration suites | `npx vitest run src/ai/r32-reliability-integration.spec.ts src/mentor/r32-mentor-language-integration.spec.ts` | **PASS** (`2/2` files, `8/8` tests, `6.73s`) |
| Strict TypeScript check | `npx tsc --noEmit` | **PASS** (`exit 0`) |
| ESLint check | `npm run lint` | **PASS** (`exit 0`) |
| Production build | `npm run build` | **PASS** (`exit 0`) |
| SDK internal retries check | Inspected `backend/src/ai/providers/vercel-ai.adapter.ts` | **PASS** (`maxRetries: 0` verified) |
| Pricing verification | Cross-checked `scripts/ai/seed-synthetic-live-models.sql` vs official Google Gemini Developer API paid-tier pricing | **PASS** (exact match: `gemini-3.8-flash` `$0.75/$3.75`, `gemini-3.5-flash-lite` `$0.30/$2.50`, `gemini-3.1-flash-lite` `$0.25/$1.50` per 1M tokens) |

---

## 3. Disposable Infrastructure & Database Isolation

### 3.1 Isolated Runtime Stack

- **Disposable Supabase Project**: `ai-career-mentor-slice-03b-retest` under gitignored `E:\AI_Career_Mentor-r32-live-retest\.local\slice-03b-live-retest\` (API `127.0.0.1:57321`, PostgreSQL `127.0.0.1:57322`, Mailpit `127.0.0.1:57324`), fresh isolated ES256 signing key, adopted migrations `000`–`027` applied.
- **Disposable Redis Instance**: Dedicated container `redis-slice-03b-retest` on `127.0.0.1:57379` (`AUTH_REDIS_URL`, `REDIS_URL`, `IDEMPOTENCY_REDIS_URL`).
- **Guarded Synthetic-Live Model Seed**: Executed `scripts/ai/seed-synthetic-live-models.sql` with explicit session opt-in `SET app.allow_synthetic_live_seed = 'yes'`; inserted exactly `3` `google_synthetic_live` rows (`real_user_data_approved = false`) while preserving the `3` production `google` rows (`real_user_data_approved = true`).
- **Live NestJS Backend**: `127.0.0.1:3210`, `NODE_ENV=development`, `AI_EXECUTION_MODE=synthetic_live`, `AI_SYNTHETIC_LIVE_APPROVED=true`, canonical `GOOGLE_GENERATIVE_AI_API_KEY` (legacy `GEMINI_API_KEY` unset), `TECH_UPDATE_SCHEDULER_ENABLED=false`, `AI_MODEL_COOLDOWN_BASE_MS=15000`, `AI_MODEL_COOLDOWN_MAX_MS=120000`, `AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS=synthetic.local`, `AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS=<6 allowed UUIDs>`.
- **Synthetic Test Identities**: Created `7` disposable accounts (`retest-primary@synthetic.local`, `retest-unlisted@synthetic.local`, and `retest-concurrent-1..5@synthetic.local`) solely inside the disposable database.

### 3.2 Original Local Development Database Isolation Snapshot

Target: `supabase_db_ai-career-mentor-foundation` (`127.0.0.1:56322`) and `mentor-auth-redis-1` (`127.0.0.1:56379`).

| Metric | Pre-Retest Baseline | Post-Teardown Snapshot | Status |
|---|---:|---:|---|
| `public.users` row count | `5` | `5` | **UNCHANGED** |
| `public.ai_models` (`google_synthetic_live`) | `0` | `0` | **UNCHANGED** |
| `public.ai_generations` row count | `52` | `52` | **UNCHANGED** |

---

## 4. Pre-Live Security Boundary Verification (Zero Provider Calls)

Executed against live `127.0.0.1:3210` prior to dispatching any live Gemini request:

| Boundary Test | HTTP Status | Error Code | New `ai_generations` Rows | Result |
|---|---:|---|---:|---|
| Health check (`GET /health`) | `200` (`80ms`) | — | `0` | **PASS** |
| Unlisted synthetic identity (`retest-unlisted@synthetic.local`) | `403` | `FORBIDDEN` | `0` | **PASS** |
| Real-user PII payload (`real.person@gmail.com` + `+8801712345678`) | `403` | `FORBIDDEN` | `0` | **PASS** |

*(Note: During initial recovery-burst script invocation, a DTO mismatch sending an extra `language` field to `POST /api/v1/career/goals` was rejected cleanly with `422 VALIDATION_FAILED` by `forbidNonWhitelisted` in `40–51ms`, resulting in `0` AI gateway dispatches and `0` provider attempts before the corrected burst ran.)*

---

## 5. Request Budget, Individual Provider Attempts & Financial Reservation Guard Ledger

Every live dispatch obeyed the Option A non-negotiable financial and request ceilings without exception.

### 5.1 Grand Budget Compliance Summary

| Guardrail | Option A Ceiling | Observed Value | Status |
|---|---:|---:|---|
| Logical AI Requests | `<= 27` | **`27`** (`12` Phase B + `10` Phase C + `5` Recovery Burst) | **PASS** |
| Individual Provider Attempts (DB generations + failed adapter attempts) | `<= 40` | **`28`** (`20` DB generations + `8` failed provider attempts) | **PASS** |
| SDK Internal Retries | `0` | **`0`** (`maxRetries: 0`) | **PASS** |
| Peak Pre-Dispatch Projected Reservation | `<= $0.20` | **`$0.19408245`** (immediately before 5-concurrent burst) | **PASS** |
| Final Settled Conservative Guarded Spend (actual + retained worst-case on 7 failed requests) | `<= $0.20` early-stop / `<= $0.25` hard cap | **`$0.16206440`** | **PASS** |
| Actual Verified DB Spend (`SUM(public.ai_generations.cost_usd)`) | `<= $0.25` | **`$0.01706440`** (`6.8%` of hard cap) | **PASS** |

### 5.2 Token & Model Routing Distribution (`public.ai_generations`)

| `provider_key` | `model_identifier` | `real_user_data_approved` | Succeeded Generations | Input Units | Output Units | Verified Cost (USD) |
|---|---|---|---:|---:|---:|---:|
| `google_synthetic_live` | `gemini-3.8-flash` (rank 1) | `false` | `0` | `0` | `0` | `$0.00000000` |
| `google_synthetic_live` | `gemini-3.5-flash-lite` (rank 2) | `false` | `7` | `9,488` | `1,276` | `$0.00603640` |
| `google_synthetic_live` | `gemini-3.1-flash-lite` (rank 3) | `false` | `13` | `22,266` | `3,641` | `$0.01102800` |
| **Total** | **100% `google_synthetic_live`** | **100% `false`** | **`20`** | **`31,754`** | **`4,917`** | **`$0.01706440`** |

- **Production `google` (`real_user_data_approved = true`) calls**: **`0`**
- **Offline mock / deterministic fallback calls**: **`0`**
- **Output validation (`validation_status = 'passed'`)**: **`20 / 20` (`100%`)**

### 5.3 Reconciled Individual Provider Attempt Ledger (8 Failed + 20 Succeeded = 28 Attempts)

Reconciled verbatim against UTF-16LE NestJS runtime logs (`Vercel AI candidate failed` + `AI candidate transient failure` + `AI fallback selected`) and `public.ai_generations`:

| # | Timestamp (Local) | Context | Model | HTTP / Class | Provider Latency | `retryAfterMs` | Cooldown Activated | Streak |
|---:|---|---|---|---|---:|---|---|---:|
| 1 | `7:52:21 PM` | Phase B Req 1 (`goal_interpretation`) | `gemini-3.8-flash` | `429 rate_limit` | `668ms` | `65258000` (~18.1h) | `true` — clamped to **`120000ms`** | `1` |
| 2 | `7:52:26 PM` | Phase B Req 2 (`goal_interpretation`) | `gemini-3.5-flash-lite` | `503 provider_unavailable` | `804ms` | `none` | `true` — jittered **`13367ms`** | `1` |
| 3 | `7:53:01 PM` | Phase B Req 5 (`goal_interpretation`) | `gemini-3.1-flash-lite` | `504 timeout` | `24,991ms` | `none` | `false` (final candidate exhausted) | — |
| 4 | `7:53:17 PM` | Phase B Req 11 (`mentor_chat`) | `gemini-3.5-flash-lite` | `503 provider_unavailable` | `3,689ms` | `none` | `true` — jittered **`15207ms`** | `1` |
| 5 | `7:53:34 PM` | Phase C Turn 3 (`mentor_chat`) | `gemini-3.5-flash-lite` | `503 provider_unavailable` | `780ms` | `none` | `true` — exp. backoff **`34217ms`** | `2` |
| 6 | `7:53:53 PM` | Phase C Turn 8 (`mentor_chat`) | `gemini-3.1-flash-lite` | `502 provider_5xx` | `3,092ms` | `none` | `false` | — |
| 7 | `7:54:03 PM` | Phase C Turn 9 (`mentor_chat`) | `gemini-3.1-flash-lite` | `504 timeout` | `10,012ms` | `none` | `true` — jittered **`15978ms`** | `1` |
| 8 | `7:58:46 PM` | Recovery Burst Req 2 (`goal_interpretation`) | `gemini-3.8-flash` | `429 rate_limit` | `562ms` | `64873000` (~18.0h) | `true` — clamped to **`120000ms`** | `2` |

*(Zero provider attempts were emitted for Phase C Turn 10 [`68ms` `503`] and Recovery Burst Reqs 3 & 5 [`89ms`/`90ms` `502`] because every model was either cooling down or had its single half-open probe in flight.)*

### 5.4 Conservative Financial Guard Reconciliation

- Worst-case chain cost reserved per logical request (across all 3 models at application token ceilings):
  - `goal_interpretation` (`4,000 in / 1,500 out`): `$0.016825`
  - `mentor_chat` (`8,000 in / 2,000 out`): `$0.025900`
- Succeeded logical requests (`20`): reconciled to exact DB-verified USD (`$0.01706440`).
- Failed logical requests (`7` — Phase B Req 5, Phase C Turns 8–10, Burst Reqs 2, 3, 5): retained full worst-case reservation (`$0.016825 + 3 × $0.025900 + 3 × $0.016825 = $0.14500000`).
- **Final Conservative Guarded Spend**: `$0.01706440 + $0.14500000 = $0.16206440` (`<= $0.20` early-stop).

---

## 6. Finding #1 Live Verification — Cooldown, `RetryInfo`, Fallback Latency & Half-Open Recovery

### 6.1 Phase B — 12 Sequential Synchronous Requests (`6 goal_interpretation` + `6 mentor_chat`)

| Req # | Task | HTTP | Wall Latency | DB Model Latency | Selected Model | Fallback Used | Primary Skipped (`skippedHigherRank`) | Input / Output Units | Verified USD | Notes |
|---:|---|---:|---:|---:|---|---|---:|---:|---:|---|
| 1 | `goal_interpretation` | `201` | `4,758ms` | `3,966ms` | `gemini-3.5-flash-lite` | `true` | `0` | `1,483 / 279` | `$0.00114240` | Rank-1 `429` (`668ms`, `retryAfterMs=65258000` → clamped `120000ms`), immediate rank-2 fallback |
| 2 | `goal_interpretation` | `201` | `3,890ms` | `2,988ms` | `gemini-3.1-flash-lite` | `true` | `1` | `1,481 / 274` | `$0.00078125` | Rank-1 skipped; rank-2 `503` (`804ms` → `13367ms` cooldown), immediate rank-3 fallback |
| 3 | `goal_interpretation` | `201` | `3,710ms` | `3,605ms` | `gemini-3.1-flash-lite` | `true` | `2` | `1,485 / 270` | `$0.00077625` | Rank-1 & rank-2 skipped cleanly; direct rank-3 hit |
| 4 | `goal_interpretation` | `201` | `2,897ms` | `2,771ms` | `gemini-3.1-flash-lite` | `true` | `2` | `1,479 / 198` | `$0.00066675` | Rank-1 & rank-2 skipped cleanly; direct rank-3 hit |
| 5 | `goal_interpretation` | **`504`** | **`25,098ms`** | — | `none` | — | `2` | `0 / 0` | `$0.00000000` | **UPSTREAM TIMEOUT**: Rank-1 & rank-2 cooling; sole available rank-3 hung `24,991ms` → `504 AI_TIMEOUT` |
| 6 | `goal_interpretation` | `201` | `1,918ms` | `1,845ms` | `gemini-3.5-flash-lite` | `true` | `1` | `1,481 / 278` | `$0.00113930` | **LIVE HALF-OPEN RECOVERY**: Rank-2 `13.4s` cooldown expired, probe succeeded, streak reset to `0` |
| 7 | `mentor_chat` | `201` | `4,065ms` | `3,922ms` | `gemini-3.5-flash-lite` | `true` | `1` | `984 / 225` | `$0.00085770` | Rank-1 skipped; rank-2 healthy |
| 8 | `mentor_chat` | `201` | `3,063ms` | `2,946ms` | `gemini-3.5-flash-lite` | `true` | `1` | `1,233 / 82` | `$0.00057490` | Rank-1 skipped; rank-2 healthy |
| 9 | `mentor_chat` | `201` | `1,261ms` | `1,175ms` | `gemini-3.5-flash-lite` | `true` | `1` | `1,337 / 102` | `$0.00065610` | Rank-1 skipped; rank-2 healthy |
| 10 | `mentor_chat` | `201` | `1,680ms` | `1,565ms` | `gemini-3.5-flash-lite` | `true` | `1` | `1,481 / 108` | `$0.00071430` | Rank-1 skipped; rank-2 healthy |
| 11 | `mentor_chat` | `201` | `8,350ms` | `4,546ms` | `gemini-3.1-flash-lite` | `true` | `1` | `1,614 / 108` | `$0.00056550` | Rank-1 skipped; rank-2 `503` after `3,689ms` → `15207ms` cooldown → rank-3 succeeded |
| 12 | `mentor_chat` | `201` | `3,603ms` | `3,491ms` | `gemini-3.1-flash-lite` | `true` | `2` | `1,494 / 145` | `$0.00059100` | Rank-1 & rank-2 skipped cleanly; direct rank-3 hit |

### 6.2 Phase B Latency Summary (`n = 12`)

- **Min**: `1,261ms`
- **P50 (nearest-rank)**: `3,603ms` (median average `3,656.5ms`)
- **P95 (nearest-rank)**: **`25,098ms`** (`FAIL` — exceeds `<8,000ms` C08 synchronous acceptance target)
- **P95 (linear interpolation)**: **`15,887ms`** (`FAIL` — exceeds `<8,000ms`)
- **Max**: `25,098ms` (Req 5 upstream rank-3 timeout)
- **Final Synchronous Failures**: **`1 / 12`** (`FAIL` — target is `0`)
- **Diagnostic Breakdown**: On the `11/12` requests where an upstream model responded without timing out, `10/12` finished in `1,261ms–4,758ms` (`P50 3,603ms`), and `gemini-3.8-flash` was skipped `100%` of the time after Req 1 (`0` wasted primary probes across Reqs 2–12 and all 10 Phase C turns).

### 6.3 5-Concurrent Controlled Half-Open Recovery Probe Burst

Executed at `7:58:46 PM` (`2026-12-04T13:58:46Z`) after all three models' cooldowns had expired (`gemini-3.8-flash` expired at `7:54:21 PM`, `gemini-3.5-flash-lite` at `7:54:08 PM`, `gemini-3.1-flash-lite` at `7:54:19 PM`), dispatching 5 concurrent `POST /api/v1/career/goals` calls across `retest-concurrent-1..5@synthetic.local`:

| Burst Req # | Synthetic Account | HTTP | Wall Latency | Model / Outcome | Observation |
|---:|---|---:|---:|---|---|
| 1 | `retest-concurrent-1@synthetic.local` | `201` | `4,173ms` | `gemini-3.5-flash-lite` (`4,071ms`, `passed`, `$0.00095170`) | Skipped rank-1 (`skippedHigherRank=1`), acquired single rank-2 half-open probe, **succeeded & closed rank-2 breaker** |
| 2 | `retest-concurrent-2@synthetic.local` | `503` | `626ms` | `AI_BUDGET_EXHAUSTED` | Acquired **sole rank-1 half-open probe** (`gemini-3.8-flash` `429` in `562ms`, `retryAfterMs=64873000` → clamped `120000ms`, `consecutiveFailures=2`); rank-2 & rank-3 probes already in flight → fast-failed `503` |
| 3 | `retest-concurrent-3@synthetic.local` | `502` | `89ms` | `AI_SERVICE_ERROR` | All 3 models simultaneously had single half-open probes in flight (`0` routable candidates) → fast-failed `502` |
| 4 | `retest-concurrent-4@synthetic.local` | `201` | `4,564ms` | `gemini-3.1-flash-lite` (`4,446ms`, `passed`, `$0.00068025`) | Skipped rank-1 & rank-2 (`skippedHigherRank=2`), acquired single rank-3 half-open probe, **succeeded & closed rank-3 breaker** |
| 5 | `retest-concurrent-5@synthetic.local` | `502` | `90ms` | `AI_SERVICE_ERROR` | All 3 models simultaneously had single half-open probes in flight (`0` routable candidates) → fast-failed `502` |

**Verified Half-Open Findings**:
1. **Single-Probe Concurrency Guard — `PASS`**: Exactly **`1 / 5`** concurrent requests probed rank-1 `gemini-3.8-flash` (preventing a 5-way thundering herd), `consecutiveFailures` incremented cleanly from `1` to `2`, and `retryAfterMs=64873000` was clamped to `120,000ms`.
2. **Newly Surfaced Edge Case (Documented, Not Modified)**: When all 3 models are simultaneously in expired-cooldown half-open state and 3 concurrent requests occupy all 3 single-probe slots concurrently, requests #4 and #5 saw `0` available candidates without an in-request transient exception and returned **`502 AI_SERVICE_ERROR`** (`89ms` / `90ms`) instead of **`503 AI_BUDGET_EXHAUSTED`**. Recommend follow-up triage in `AiGatewayService` so zero-routable-candidate saturation consistently returns `503` rather than `502`.

---

## 7. Finding #2 Live Verification — 10-Turn Single-Conversation Multi-Language Switching (Phase C)

Executed in a single continuous conversation (`158a6920-95f3-404f-94be-2553a107d7ed`) using `retest-primary@synthetic.local`, switching `bn (Turns 1–3) → en (Turns 4–5) → bn (Turn 6) → mixed (Turns 7–8) → en (Turns 9–10)`:

| Turn | Expected Lang | HTTP | Wall Latency | Selected Model | Returned `language` Tag | Bangla / Latin Chars (`%`) | Automated Script Check | Manual Content & Continuity Review |
|---:|---|---:|---:|---|---|---:|---|---|
| 1 | `bn` | `201` | `2,173ms` | `gemini-3.1-flash-lite` | `mixed`* | `512 / 183` (`73.7%` bn) | **PASS** | Natural Bangla explanation of CSS Grid (`display: grid`, `grid-template-columns`, `fr`, `gap`) + CSS snippet |
| 2 | `bn` | `201` | `6,475ms` | `gemini-3.1-flash-lite` | `mixed`* | `681 / 127` (`84.3%` bn) | **PASS** | Accurate Bangla Grid (2D) vs Flexbox (1D) comparison + combining both |
| 3 | `bn` | `201` | `3,091ms` | `gemini-3.1-flash-lite` | `mixed`* | `737 / 173` (`81.0%` bn) | **PASS** | Natural Bangla responsive choice (`auto-fit`/`minmax` + inner Flexbox); triggered rank-2 `503` → `34,217ms` exp. backoff |
| 4 | **`en`** *(after 3 `bn` turns)* | `201` | `4,939ms` | `gemini-3.1-flash-lite` | **`en`** | **`0 / 815` (`0.0%` bn / `100.0%` en)** | **PASS** | **ZERO BANGLA CONTAMINATION**: Pure English summary of our exact Bangla Grid vs Flexbox decision + `.page-layout` & `.card` example |
| 5 | **`en`** | `201` | `1,711ms` | `gemini-3.1-flash-lite` | **`en`** | **`0 / 820` (`0.0%` bn / `100.0%` en)** | **PASS** | **ZERO BANGLA CONTAMINATION**: Pure English next step building directly on Turn 4 (`Media Queries`, `@media (max-width: 768px)`) |
| 6 | `bn` *(after 2 `en` turns)* | `201` | `4,755ms` | `gemini-3.1-flash-lite` | `mixed`* | `591 / 277` (`68.1%` bn) | **PASS** | Cleanly switched back to Bangla prose; continued directly from `.page-layout` with mobile-first `768px` & `1024px` breakpoints |
| 7 | `mixed` | `201` | `1,725ms` | `gemini-3.1-flash-lite` | `mixed` | `428 / 361` (`54.2%` bn / `45.8%` en) | **PASS** | Natural Bangla-English code-switching + `auto-fit`/`minmax` best-practice snippet |
| 8 | `mixed` | **`502`** | `3,175ms` | `none` | — | `0 / 0` | **FAIL (Upstream)** | Rank-1 & rank-2 cooling; rank-3 returned `502 provider_5xx` (`3,092ms`) |
| 9 | `en` | **`504`** | `10,074ms` | `none` | — | `0 / 0` | **FAIL (Upstream)** | Rank-1 & rank-2 cooling; rank-3 timed out (`504`, `10,012ms` → `15,978ms` cooldown) |
| 10 | `en` | **`503`** | `68ms` | `none` | — | `0 / 0` | **FAIL (Upstream)** | All 3 models in active cooldown → instant gateway fast-fail `503 AI_BUDGET_EXHAUSTED` (`68ms`, `0` provider attempts) |

### 7.1 Finding #2 Assessment & Subtle Metadata Observation

- **Completed-Turn Language Compliance**: **`7 / 7` (`100.0%`)** on completed turns; **`2 / 2` (`100.0%`)** on English turns immediately following 3 long Bangla turns with **`0` Bangla Unicode characters** (dramatic improvement from `85.7%` contamination prior to PR #74), while preserving full cross-turn semantic continuity (Turn 4 summarized Turns 1–3; Turn 5 built on Turn 4; Turn 6 built on Turn 5).
- **Overall 10-Turn Acceptance Gate**: **`FAIL` (Partial `7 / 10` Completion)** because upstream Gemini saturation on rank-3 blocked Turns 8–10 (`502`, `504`, `503`).
- **\*Subtle `returnedLanguage` Tagging Observation**: On Bangla Turns 1, 2, 3, and 6, the user inputs contained standard English technical terms (`"CSS Grid"`, `"Flexbox"`, `"Responsive layout"`, `"responsive breakpoints"`). Because `detectUiLanguage()` classifies any text containing both Bangla and Latin script as `'mixed'`, those turns were tagged `language='mixed'` even though Gemini responded with `68.1%–84.3%` natural Bangla prose (the only Latin tokens were CSS keywords/identifiers). This is acceptable for Bangla-tech mentoring, but worth noting for future language-analytics accuracy.

---

## 8. Security, Privacy & Redaction Audit

Audited the full UTF-16LE NestJS runtime log (`retest-nest.log`) covering all `27` logical requests, `28` provider attempts, and `2` blocked security boundary requests:

| Security / Privacy Check | Observed Matches | Result |
|---|---:|---|
| Google API key pattern (`AIza...`) in logs | `0` | **PASS** |
| Bearer JWT tokens (`Bearer eyJ...`) in logs | `0` | **PASS** |
| PII test email (`real.person@gmail.com`) in logs | `0` | **PASS** |
| PII test phone (`+8801712345678`) in logs | `0` | **PASS** |
| Raw Bangla mentor prompt content in logs | `0` | **PASS** |
| Raw English mentor prompt content in logs | `0` | **PASS** |
| `google_synthetic_live` + `real_user_data_approved=false` across all `20` DB generations | `20 / 20` (`100%`) | **PASS** |

---

## 9. Teardown & Post-Cleanup Verification

All disposable retest infrastructure was cleanly dismantled without broad Docker cleanup or touching any original local development container:

| Teardown Check | Verification Evidence | Status |
|---|---|---|
| Live NestJS daemon (`task-1608`, port `3210`) | Stopped; `Get-NetTCPConnection` on `3210` → `NONE_LISTENING` | **PASS** |
| Disposable Supabase (`ai-career-mentor-slice-03b-retest`, ports `57321`/`57322`/`57324`) | `supabase stop --workdir ... --no-backup` succeeded; `NONE_LISTENING` | **PASS** |
| Disposable Redis (`redis-slice-03b-retest`, port `57379`) | `docker rm -f redis-slice-03b-retest` succeeded; `NONE_LISTENING` | **PASS** |
| Remaining Docker containers matching `slice-03b-retest` | `ZERO_RETEST_CONTAINERS` | **PASS** |
| Disposable `.local/slice-03b-live-retest/` directory & temporary `retest-users.json` | Both removed (`Test-Path` = `False`) | **PASS** |
| Original local dev DB (`supabase_db_ai-career-mentor-foundation`, `56322`) | `users=5`, `google_synthetic_live=0`, `ai_generations=52` (exact pre-run match) | **PASS** |

---

## 10. Honest Qualification Verdict & Next Recommended Action

| Qualification Dimension | Verdict | Evidence Basis |
|---|---|---|
| Phase A Zero-Cost Regressions, Typecheck, Lint & Build | **`PASS`** | `25/25` unit + integration tests, `tsc`, `lint`, `build`, `maxRetries: 0`, pricing match |
| Security Boundary, Routing Invariant, Output Validation & Log Redaction | **`PASS`** | `403` on unlisted/PII, `20/20` `google_synthetic_live` (`real_user_data_approved=false`), `20/20` `passed`, `0` log leaks |
| Option A Cost & Request Guardrails | **`PASS`** | `27/27` logical, `28/40` attempts, `$0.01706440` actual DB USD, `$0.16206440` settled guarded USD (`<= $0.20`) |
| Finding #1 Cooldown, `RetryInfo` Clamping, Backoff & Single-Probe Mechanics | **`PASS`** | Proven live: `429` `retryAfterMs=65258000` → `120s` clamp, `503` `13.4s` → half-open recovery → `15.2s` → `34.2s` exp. backoff, `100%` primary skip while cooling, `1/5` single-probe guard |
| Phase B Synchronous P95 `<8,000ms` & `0` Final Sync Failures | **`FAIL`** | `1/12` upstream rank-3 `504` timeout (`25,098ms`) drove P95 to `25,098ms` (nearest-rank) / `15,887ms` (linear) |
| Phase C 10-Turn Multi-Language Consistency | **`FAIL` (Partial `7/10`)** | `7/7` (`100%`) completed turns passed with **`0` Bangla chars on `2/2` English turns after 3 Bangla turns**, but Turns 8–10 failed upstream (`502`/`504`/`503`) |
| **Overall Targeted Retest Acceptance Decision** | **`FAIL`** | **Upstream Gemini multi-model free-tier saturation prevented clean 12/12 sync P95 and 10/10 mentor completion** |

### Scope Boundary & Recommendations

1. **Scope Boundary**: This targeted retest evaluated only PR #74's cooldown/fallback reliability and multi-language mentor fixes. It does **not** requalify the full 8-role × 3-language benchmark or the complete learning-lifecycle qualification suite.
2. **Primary Blocker to Clean End-to-End Live Pass**: The local API key experienced simultaneous upstream saturation across all 3 Gemini models (`gemini-3.8-flash` returned an 18-hour `RetryInfo` quota delay on attempt 1; `gemini-3.5-flash-lite` returned intermittent `503`; `gemini-3.1-flash-lite` returned `502`/`504`). Re-running this targeted qualification with a **paid-tier / billing-enabled Gemini API key** with non-exhausted RPD/RPM quota is required to obtain a clean end-to-end `PASS` on Phase B P95 and Phase C 10/10 completion.
3. **Optional Small Follow-Up Code Triage (Separate Authorized Task)**: In `AiGatewayService`, when all eligible candidates are simultaneously skipped due to active cooldown or in-flight half-open probes (`0` routable models remaining without a per-request provider exception), map the error consistently to `503 AI_BUDGET_EXHAUSTED` rather than `502 AI_SERVICE_ERROR` (observed on Recovery Burst Reqs 3 & 5).
