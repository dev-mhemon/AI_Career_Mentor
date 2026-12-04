# R32 Slice 03B — Concurrent Cooldown & Half-Open Recovery Remediation

> **Status**: `IMPLEMENTED` / `EXECUTED` (Local verification only — uncommitted for owner review; hosted CI not run; no commit, push, PR, merge, or deploy).
> **Final Verdict**: **`PASS — Ready for owner review`**

---

## 1. Root Cause

Direct code inspection of `backend/src/ai/services/circuit-breaker.service.ts`, `backend/src/ai/services/model-router.service.ts`, and `backend/src/ai/services/ai-gateway.service.ts` confirmed **two interacting defects** (plus missing bounded `retryAfterSeconds` propagation) that caused concurrent requests during simultaneous half-open recovery to return `502 AI_SERVICE_ERROR` instead of `503 AI_BUDGET_EXHAUSTED` (C05 `API-Specification.md` §15.12 / line 1713):

1. **Selection-Time Misclassification (`ModelRouterService` + `AiGatewayService`)**:
   - `ModelRouterService.selectCandidates()` skips unavailable models via read-only `circuitBreaker.isAvailable(model.id)` and increments `quarantinedCount`.
   - Previously, it only incremented `cooldownSkippedCount` when `circuitBreaker.isInCooldown(model.id)` returned `true` (active cooldown window `now < cooldownUntilMs`).
   - Once a model's cooldown expired and a single half-open recovery probe was in flight (`cooldownPendingProbe && cooldownProbeInFlight`) — or when a `HALF_OPEN` circuit canary was in flight (`state === 'HALF_OPEN' && canaryInFlight`) — `isAvailable()` returned `false`, `quarantinedCount` incremented, **but `isInCooldown()` returned `false`**.
   - `AiGatewayService` checked `cooldownSkippedCount > 0 && cooldownSkippedCount === quarantinedCount`, which evaluated to `false` whenever all models had active half-open probes or a mix of active cooldowns and active half-open probes, falling through to `502 AI_SERVICE_ERROR`.

2. **Execution-Loop Concurrency Race (`AiGatewayService`)**:
   - `ModelRouterService.selectCandidates()` is async and read-only (does not consume probe ownership). When multiple concurrent requests arrive while all models are in expired-cooldown half-open state (`cooldownPendingProbe === true, cooldownProbeInFlight === false`), all requests receive the full `route.candidates` list.
   - As each request enters the execution loop and calls `circuitBreaker.acquireAttempt(candidate.id)`, the first N requests (one per model) claim the single half-open probe slots; subsequent concurrent requests receive `{ allowed: false }` for every candidate and exit the loop with `lastInvocation === null` and **zero provider attempts**.
   - Because `lastFailureKind` defaulted to `'provider_error'`, the post-loop error handler fell through directly to `502 AI_SERVICE_ERROR` (exact behavior observed on Burst Requests 3 & 5 in `89ms`/`90ms` during the live Slice 03B retest).

3. **Retry Metadata & Defensive Probe Settlement**:
   - `AiGatewayService` omitted `retryAfterSeconds` on `503 AI_BUDGET_EXHAUSTED` even when every eligible model in the pool was actively cooling down with a known positive remaining delay.
   - An outer `finally` probe-release safety net was also added in `AiGatewayService.execute()` so an acquired probe reservation cannot leak under any unexpected exception path.

---

## 2. Exact Files Changed

Strict scope respected (`3` production source files, `1` new test suite, `1` remediation evidence report; zero migrations, seed changes, frontend changes, C01–C09 changes, or dependency changes):

| File | Change Type | Purpose |
|---|---|---|
| `backend/src/ai/services/circuit-breaker.service.ts` | Modified (`+28/-15`) | Added `CircuitUnavailabilityReason` type and read-only `getUnavailabilityReason(modelId)` (`cooldown_active`, `cooldown_probe_in_flight`, `half_open_probe_in_flight`, `circuit_open`), delegated `isAvailable()` to it; preserved `acquireAttempt()` return shape unchanged |
| `backend/src/ai/services/model-router.service.ts` | Modified (`+48/-7`) | Extended `RouteSelectionResult` with optional `probeInFlightSkippedCount`, `eligibleModelIds`, and bounded `retryAfterSeconds` (set only when all skipped models are in `cooldown_active` with `remainingMs > 0`) |
| `backend/src/ai/services/ai-gateway.service.ts` | Modified (`+105/-17`) | Classified all-cooldown / all-probe-in-flight / mixed temporary unavailability at both selection-time and admission-denial loop exit as `503 AI_BUDGET_EXHAUSTED` (`retryable: true`) with non-invented bounded `retryAfterSeconds`; preserved genuine upstream `502`/`504` errors; added outer `finally` safety release for `activeProbe` |
| `backend/src/ai/concurrent-cooldown-recovery.spec.ts` | Added | Deterministic concurrency, half-open probe ownership, error classification, retry metadata, and 25-round stress regression suite (zero live API calls) |
| `docs/07-planning/current-phase/R32-APP-UX-AI-concurrent-cooldown-remediation.md` | Added | This remediation evidence document |

---

## 3. Minimal Correction Implemented

- **`CircuitBreakerService.getUnavailabilityReason(modelId)`**: Read-only classification returning `'circuit_open' | 'cooldown_active' | 'half_open_probe_in_flight' | 'cooldown_probe_in_flight' | null` without mutating or consuming any probe slot. Keeps `acquireAttempt()`'s exact `{ allowed, canaryToken, generation }` return contract intact.
- **`ModelRouterService.selectCandidates()`**: Tracks `cooldownSkippedCount` and `probeInFlightSkippedCount` separately from 5xx `circuit_open` quarantine, exposes `eligibleModelIds`, and computes `retryAfterSeconds = Math.max(1, Math.ceil(minCooldownRemainingMs / 1_000))` **only** when `candidates.length === 0` and every skipped model is in `cooldown_active` with a positive remaining delay (never inventing retry durations when a probe is actively in flight).
- **`AiGatewayService.execute()`**:
  - At selection time (`route.candidates.length === 0`), returns `503 AI_BUDGET_EXHAUSTED` (`retryable: true`, `retryAfterSeconds: route.retryAfterSeconds`) whenever `cooldownSkippedCount + probeInFlightSkippedCount === route.quarantinedCount`.
  - During the candidate loop, tracks `providerAttempts`, `admissionDeniedCount`, and `admissionDeniedByCooldownOrProbeCount`. When the loop exits with `!lastInvocation`, `providerAttempts === 0`, and `lastFailureKind !== 'timeout'`, and all skipped/denied models were unavailable due to cooldown or active half-open probes, returns `503 AI_BUDGET_EXHAUSTED` (`retryable: true`, `retryAfterSeconds` computed via `computePoolCooldownRetryAfterSeconds(eligibleModelIds)` only when every model in the pool is actively cooling down).
  - Preserves genuine upstream provider error classification (`502 AI_SERVICE_ERROR` for `5xx`, `400`/`401`/`403`, `policy_rejected`, and `OPEN` 5xx circuit quarantine; `504 AI_TIMEOUT` for timeouts; `503 AI_BUDGET_EXHAUSTED` for `429`/`503`/`budget_exceeded`).
  - Tracks `activeProbe` and releases it via `circuitBreaker.releaseCanary()` in a `finally` block if any unexpected failure occurs before probe settlement.

---

## 4. Before / After Behaviour

| Scenario | Before Fix | After Fix |
|---|---|---|
| All models actively cooling down (`15s` / `30s` / `120s`) | `503 AI_BUDGET_EXHAUSTED` (`retryAfterSeconds: null`) | `503 AI_BUDGET_EXHAUSTED`, `retryable: true`, `retryAfterSeconds: 15`, HTTP `Retry-After: 15` |
| All 3 models simultaneously have active half-open probes (selection time) | **`502 AI_SERVICE_ERROR`** | **`503 AI_BUDGET_EXHAUSTED`**, `retryable: true`, `retryAfterSeconds: null` |
| 5 concurrent requests racing on 3 expired-cooldown half-open models (Reqs 4 & 5 overflow) | **`502 AI_SERVICE_ERROR`** (`~89–90ms`) | **`503 AI_BUDGET_EXHAUSTED`**, `retryable: true`, zero `502`s, strictly 1 probe per model |
| Mixed active cooldown + active half-open probe (`cooldown_probe_in_flight` or `half_open_probe_in_flight`) | **`502 AI_SERVICE_ERROR`** | **`503 AI_BUDGET_EXHAUSTED`**, `retryable: true`, `retryAfterSeconds: null` |
| 5 concurrent requests on 1 half-open model with healthy rank-2 fallback | 1 rank-1 probe + 4 rank-2 fallbacks | Unchanged: 1 rank-1 probe + 4 rank-2 fallbacks (`fallback_used: true`) |
| Genuine upstream `502` / `400` / `401` / `OPEN` 5xx circuit quarantine | `502 AI_SERVICE_ERROR` | Unchanged: `502 AI_SERVICE_ERROR` |
| Genuine upstream `504` timeout | `504 AI_TIMEOUT` | Unchanged: `504 AI_TIMEOUT` |

---

## 5. Regression Scenarios & Results

Executed in `backend/src/ai/concurrent-cooldown-recovery.spec.ts` (`10/10` tests **PASS**, `230ms`, zero live API calls):

| # | Regression Scenario | Expected Result | Observed Result |
|---:|---|---|---|
| 1 | All models actively cooling down (`120s`, `30s`, `15s`) | `503 AI_BUDGET_EXHAUSTED`, `retryable: true`, `retryAfterSeconds: 15`, `Retry-After: 15` | **PASS** |
| 2 | All 3 models have active half-open probes (both 5x concurrent admission race and 6th selection-time call) | `503 AI_BUDGET_EXHAUSTED`, `0` `502`s, strictly `1` invocation per model | **PASS** |
| 3 | Mixed active cooldown + active half-open probe (both post-cooldown probe and `HALF_OPEN` circuit canary) | `503 AI_BUDGET_EXHAUSTED`, `retryable: true`, `retryAfterSeconds: null` | **PASS** |
| 4 | Five concurrent requests competing for one half-open model (no fallback) | Exactly `1` probe owner (`1` invocation); other `4` get `503 AI_BUDGET_EXHAUSTED`; `0` `502`s | **PASS** |
| 5 | Eligible fallback model remains available while rank-1 holds active half-open probe | `1` rank-1 probe + `4` rank-2 fallbacks succeed (`fallback_used: true`) | **PASS** |
| 6 | Half-open probe succeeds | Cooldown cleared (`active: false`, `pendingProbe: false`, `probeInFlight: false`, `consecutiveFailures: 0`) | **PASS** |
| 7 | Half-open probe fails with `503` (exponential backoff `30s`) and `429` + 18h Google `RetryInfo` (clamped `120s`) | Cooldown/backoff restored (`streak` `1 -> 2 -> 3`), bounded `retryAfterSeconds` (`30`, `120`) preserved | **PASS** |
| 8 | Probe throws unexpected non-`ProviderInvocationError` exception | Ownership released safely (`probeInFlight: false`, `isAvailable: true`); `502 AI_SERVICE_ERROR` preserved; next request recovers | **PASS** |
| 9 | Probe times out (`504 DEADLINE_EXCEEDED` and external `AbortSignal` abort) | Zero stuck ownership; provider timeout activates backoff cooldown and releases slot; caller abort releases immediately | **PASS** |
| 10 | Genuine upstream `502`, `400`, `401`, `504` timeout, and `OPEN` 5xx circuit quarantine | Existing `502 AI_SERVICE_ERROR` / `504 AI_TIMEOUT` preserved (never converted to `503`) | **PASS** |

---

## 6. Concurrency & Half-Open Probe Evidence

- **Repeated Deterministic Concurrency Stress Test (`25` consecutive rounds × `6` concurrent requests across `3` half-open models = `150` concurrent executions)**:
  - Verified across 3 deterministic outcome patterns (all 3 probes succeed; rank-1 `429` + rank-2/rank-3 succeed; all 3 probes fail transiently with `429`/`503`/`503`).
  - **Duplicate provider invocations**: `0` (strictly `1` invocation per model in every round).
  - **Unexpected `502 AI_SERVICE_ERROR` responses**: `0`.
  - **Leaked probe locks (`probeInFlight === true` post-round)**: `0`.
  - **Unhandled promise rejections**: `0`.
- **Composed Reliability Integration Benchmark (`src/ai/r32-reliability-integration.spec.ts`)**:
  - `[PERF_SUMMARY] primaryFailAndFallbackMs=1.44 avgCooldownSkipMs=0.55 maxCooldownSkipMs=0.72 recoveryCoordination5xMs=2.34` (zero artificial sleeps).

---

## 7. Backend Test Results

All tests executed offline with `GOOGLE_GENERATIVE_AI_API_KEY=''` and `GEMINI_API_KEY=''`:

| Suite | Command | Result |
|---|---|---|
| Full backend AI suite (including new concurrent cooldown suite) | `npx vitest run src/ai/` | **PASS** — `9/9` files, `85/85` tests (`11.36s`) |
| AI consumer suites (`mentor`, `career`, `roadmap`) | `npx vitest run src/mentor/ src/career/ src/roadmap/` | **PASS** — `13/13` files, `143/143` tests (`23.41s`) |
| Full offline backend test suite | `npm test` (`vitest run`) | **PASS** — `88/88` files, `1,209/1,209` tests (`127.50s`) |

*(Hosted GitHub Actions CI has not been run; no PR or push has been created.)*

---

## 8. Lint, Build & Governance Results

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| ESLint | `npm run lint` | `0` | **PASS** (`0` errors, `0` warnings) |
| TypeScript typecheck | `npx tsc --noEmit` | `0` | **PASS** |
| NestJS build | `npm run build` | `0` | **PASS** |
| Reviewed baseline verifier | `python scripts/foundation/verify-baseline.py` | `0` | **PASS** (`179` reviewed entries, SQL `000`–`027` verified) |
| Alignment & link verifier | `python scripts/alignment/verify.py` | `0` | **PASS** |
| Whitespace / conflict check | `git diff --check` | `0` | **PASS** |

---

## 9. Confirmation of Zero Live API Expenditure

- **Authorized & Actual Gemini / External AI Expenditure**: **`$0.00` USD** (`0` live Gemini, OpenAI, Anthropic, or external AI API calls).
- **Secrets & Environment**: No API keys were read, printed, or committed; `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_API_KEY` were explicitly cleared in test shells.
- **Infrastructure**: No disposable Supabase or Redis containers were started; no production database or real-user data was accessed.

---

## 10. Final Branch, Base SHA & Git Status

- **Isolated Worktree**: `E:\AI_Career_Mentor-r32-cooldown-fix`
- **Branch**: `fix/r32-slice-03b-concurrent-cooldown-response`
- **Base / HEAD SHA**: `6bc85445407983359700e67884c1e4114756e718` (`origin/main`, PR #74 merged)
- **Git Actions Prohibited & Honored**: Zero commits, zero staged files, zero pushes, zero PRs, zero changes to `main`.
- **Working Tree Scope** (all changes left uncommitted for owner review):
  - `M backend/src/ai/services/ai-gateway.service.ts`
  - `M backend/src/ai/services/circuit-breaker.service.ts`
  - `M backend/src/ai/services/model-router.service.ts`
  - `?? backend/src/ai/concurrent-cooldown-recovery.spec.ts`
  - `?? docs/07-planning/current-phase/R32-APP-UX-AI-concurrent-cooldown-remediation.md`
- **Sibling Worktrees Verified Untouched**:
  - `E:\AI_Career_Mentor` (`qualify/r32-app-ux-ai-live-local-slice-03b` @ `accac07e`) — untouched
  - `E:\AI_Career_Mentor-r32-live-retest` (`qualify/r32-slice-03b-live-retest` @ `6bc85445`, live-retest report preserved) — untouched
  - `E:\AI_Career_Mentor-r32-remediation` (`fix/r32-slice-03b-gemini-cooldown-language` @ `915827d1`) — untouched

---

## 11. Remaining Risks & Limitations

1. **In-Process Cooldown Scope**: `CircuitBreakerService` cooldown and half-open probe state remains in-process per NestJS instance (unchanged from PR #74). Multi-instance horizontal scaling would require a separately reviewed shared state design if needed later.
2. **Upstream Free-Tier Quota Saturation**: This remediation eliminates the `502` misclassification during concurrent half-open recovery, but clean end-to-end live Gemini P95 and 10/10 qualification still requires a quota-backed / paid-tier Gemini API key so all three model tiers are not simultaneously exhausted upstream.
3. **Hosted CI Pending**: Hosted GitHub Actions CI will run only after separate owner authorization to commit, push, and open a PR.

---

**Final Verdict: `PASS — Ready for owner review`**
