# Career Profile Refresh Recovery, Auth Header Polish & P0-01 Single Dashboard Action

Task / goal / observable acceptance:
- Follow-up implementation on PR #66 branch `fix/career-profile-refresh-and-auth-header`, rebased onto `main` (`92072e05a34fb4c507a77f6f3e435304d6a3793b`, post-PR #65 merge):
  - **P0 — Career Profile Confirmation Form Refresh Recovery (`C05` `EP-C03`):**
    - Synchronize strictly resource-ID-only `?goalId=<uuid>` into `/career-profile` when opening a pending goal confirmation panel or creating a new goal (never storing goal text, PII, or tokens in query params).
    - Recover eligible `clarifying` or `awaiting_confirmation` goals server-side in `CareerProfilePage` (`searchParams` -> UUID validation -> authenticated read-only `EP-C03` `getCareerGoal`) without duplicating goals or triggering AI/creation mutations on reload.
    - Preserve `?goalId=<uuid>` and surface a localized retryable recovery alert on transient `EP-C03` read failures (network errors, HTTP 5xx, rate limits), cleaning `?goalId=` only for invalid UUIDs, definitive unavailable responses (`404`/`403`/`400`/`422`/`RESOURCE_NOT_FOUND`), or non-editable goal statuses.
    - Persist user-scoped canonical role selection (`readPendingGoalRoles` / `writePendingGoalRole` / `clearPendingGoalRole`) alongside existing pending target career level helpers (`readPendingGoalTargetLevels` / `writePendingGoalTargetLevel` / `clearPendingGoalTargetLevel`), hydrated via SSR-safe `useSyncExternalStore` and validated strictly against current server-provided role options; clear stale selections on confirmation, edit, discontinuation, deletion, or invalid state.
    - Maintain full URL & history lifecycle: opening adds `goalId`, refresh preserves Step 2 of 2 + selected role + selected level, Back/Cancel and successful confirmation close the panel and remove `goalId`, invalid/missing/foreign/already-confirmed IDs safely fall back to the goals list without exposing resource existence, and browser Back/Forward (`popstate`, stale-RSC protection, goal-scoped URL cleanup, and unified `GoalWorkspaceState` via central `transitionWorkspace` with orthogonal navigation/server-rev/per-goal-mutation ownership) remain consistent alongside existing RSC refresh, mutation revision, race-condition, and pagination guards.
  - **P1 — Login & Signup Header Redesign ONLY:**
    - Redesigned `frontend/src/app/(auth)/layout.tsx` into a clean horizontal sticky top header (AI Career Mentor logo + brand name + responsive compact tagline on left, `ThemeToggle` + `LanguageSwitcher` on right, subtle bottom border, teal design tokens, zero mobile overflow).
    - Preserved `LoginForm`, `RegisterForm`, `VerifyForm`, `ForgotPasswordForm`, `ResetPasswordForm`, form card width/padding, inputs, tabs, OAuth buttons, consent checkbox, and auth logic 100% untouched.
  - **P0-01 — Duplicate Dashboard Navigation Cleanup:**
    - Removed the redundant header-level `Go to Dashboard` button in `frontend/src/app/(onboarding)/layout.tsx` and kept strictly one secondary `Go to Dashboard` (`ড্যাশবোর্ডে যান`) action alongside primary `Generate My Roadmap Now` in `GoalClarifyForm`.

Status: delivery/checks; separate owner acceptance:
- `SPECIFIED`: `C01`–`C09` adopted specifications, `C05` `EP-C02`/`EP-C03`/`EP-C05`/`EP-R01`/`EP-J01`, `C09` Screen 11 & Screen 14, and owner follow-up instructions.
- `IMPLEMENTED`: PR #66 branch `fix/career-profile-refresh-and-auth-header` rebased cleanly onto `main` (`92072e05a34fb4c507a77f6f3e435304d6a3793b`), followed by `cb87f847`, `61d90b97` (unified `GoalWorkspaceState`), and the consolidated Groups A–E invariant commit resolving all 5 CodeRabbit review `#6166104278` findings plus 5 audit-identified sibling defects (`1b`, `2b`, `3b`, `4b`, `5b`) via regression-first verification (do not merge).
- `EXECUTED` (Local Verification): Baseline regression run on `61d90b97` reproduced all `9` confirmed failures (`9 failed | 55 passed` in `page.test.tsx` + `career-profile-view.test.tsx`); post-fix fresh run passed TypeScript `tsc --noEmit`, ESLint (`0` errors, `0` warnings), targeted Vitest (`2/2` files, `64/64` tests covering M1–M11 and `T1a`–`T10`), full frontend Vitest (`90/90` files, `1,192/1,192` tests), Playwright E2E (`9/9` real-browser scenarios across `360x800`..`1440x900`, EN/BN, light/dark themes), Next.js `16.3.8` production build (`32` routes), `verify-baseline.py`, `alignment/verify.py`, and `git diff --check` — all exit `0`.
- `ACCEPTED`: Pending hosted CI on the consolidated Groups A–E commit, fresh CodeRabbit verification, and separate owner acceptance/merge.

Allowed scope / exclusions:
- Allowed: Career Profile page/view + goal setup/clarify persistence, `(auth)/layout.tsx` header only, `(onboarding)/layout.tsx` & `goal-clarify-form.tsx` single Dashboard action, Playwright isolated `NEXT_DIST_DIR` support, unit/integration/E2E tests, and governance task record.
- Exclusions verified untouched:
  - Zero edits to `LoginForm`, `RegisterForm`, `VerifyForm`, `ForgotPasswordForm`, `ResetPasswordForm`, `login/page.tsx`, `register/page.tsx`, or any form/auth logic.
  - Zero database migrations, zero backend changes, zero API contract changes, zero new dependencies.
  - Zero bytes modified in `planning/reviewed-baseline/`, the 9 adopted core docs (`C01`–`C09`), `docs/00-governance/source-manifest.json`, `supabase/**`, `backend/**`, or `scripts/**`.
  - Kept strictly separate from Daily Study Plan feature-gating and Gemini 503 reliability work.

Sources and scoped instructions / approved exceptions:
- Root [AGENTS.md](../../../AGENTS.md), [START-HERE](../../00-governance/START-HERE.md), [workflow](../../00-governance/agent-workflow.md), [P0-01 record](P0-01.md), [API Specification](../../05-api/API-Specification.md), [UI/UX Specification](../../01-product/UIUX-Specification.md).

Root / branch / base / full HEAD:
- Root: `E:/AI_Career_Mentor`
- Branch: `fix/career-profile-refresh-and-auth-header`
- Base: `main` (`92072e05a34fb4c507a77f6f3e435304d6a3793b`, post-PR #65 merge; originally stacked on `e781c730eeff14708ea857f7494b500c590af699`, cleanly rebased to `891ec7578c45f3b14412570574f7154fc19d5410` before the CodeRabbit minor-findings remediation commit).

Committed source versus owner/task worktree changes:
- Rebased cleanly onto `main` (`92072e05a34fb4c507a77f6f3e435304d6a3793b`) with zero conflicts; PR #67 untouched; all changes isolated on PR #66 branch `fix/career-profile-refresh-and-auth-header`.

Changed files and decisions:
- Career Profile refresh state recovery (P0):
  - `frontend/src/app/(app)/career-profile/page.tsx` — `searchParams` UUID validation + canonical lowercase normalization for valid UUIDs (`requestedGoalId`) while preserving exact raw `cleanGoalIdParamValue` for non-UUID cleanup; read-only `EP-C03` recovery preserving `?goalId=` and passing serializable `initialRecoveryGoalId`/`initialRecoveryError` on transient network/5xx failures.
  - `frontend/src/components/career/career-profile-view.tsx` — Unified `GoalWorkspaceState` discriminated union (`idle` | `loading` | `panel` | `recovery_error`) coordinated through central `transitionWorkspace`, plus Groups A–E boundary invariants: unified `localGoalRevisions` + post-reconciliation `panel.goalRevision` computation (Group A), shared bounded `runWorkspaceGoalLookup` guaranteeing `loading` termination across `popstate` and `retryRecoverGoal` (Group B), `normalizeGoalId`/`goalIdsMatch` canonicalizing valid UUIDs while preserving exact non-UUID matching (Group C), verified `EP-C02` pagination-aware `shouldClosePanelFromList` (`!goalsError && next_cursor === null`) in RSC and post-delete reconciliation (Group D), and synchronous `commitGoals` + immediate non-editable update for deleted editable goals before `listCareerGoals` (Group E).
  - `frontend/src/components/onboarding/goal-setup-form.tsx` — User-scoped `readPendingGoalRoles` / `writePendingGoalRole` / `clearPendingGoalRole` helpers.
  - `frontend/src/components/onboarding/goal-clarify-form.tsx` — SSR-safe `useSyncExternalStore` restoration for pending role & level, server-option validation, persistence on role/level change, cleanup on confirm/resync.
  - `frontend/src/app/(app)/career-profile/page.test.tsx` (`7` tests, including `T4a` uppercase UUID normalization and non-UUID preservation) & `frontend/src/components/career/career-profile-view.test.tsx` (`57` tests, including deterministic M1–M11 and Groups A–E regression tests `T1a`, `T1b`, `T2`, `T3a`, `T3b`, `T4b`, `T5a`, `T5b`, `T10`).
- Auth header redesign only (P1):
  - `frontend/src/app/(auth)/layout.tsx` — Horizontal top header (brand left, ThemeToggle + LanguageSwitcher right, subtle bottom border); zero form/card changes.
  - `frontend/src/app/(auth)/layout.test.tsx` (new, 3 tests verifying header layout & untouched LoginForm/RegisterForm).
- Duplicate Dashboard navigation fix (P0-01):
  - `frontend/src/app/(onboarding)/layout.tsx` — Removed redundant header-level `Go to Dashboard` link.
  - `frontend/src/components/onboarding/goal-clarify-form.tsx` — Kept strictly one secondary `Go to Dashboard` action next to `Generate My Roadmap Now`.
  - Updated `frontend/src/app/(onboarding)/onboarding/page.test.tsx`, `onboarding-wizard.test.tsx`, `onboarding-flow.test.tsx`, `frontend/e2e/p0-01-onboarding-roadmap-handoff.spec.ts`.
- Playwright E2E & isolated distDir support:
  - `frontend/e2e/career-profile-refresh-and-auth-header.spec.ts` (new, 3 comprehensive real-browser E2E specs).
  - `frontend/e2e/support/e2e-harness-server.mjs`, `frontend/next.config.ts`, `frontend/playwright.config.ts`, `frontend/eslint.config.mjs`, `frontend/.gitignore`.
- Governance:
  - `docs/07-planning/current-phase/P0-01-career-profile-refresh-and-auth-header.md` and `docs/00-governance/START-HERE.md`.

Completed work / findings:
- Real-browser Playwright verification caught a Next.js 16 soft RSC `goBack()` prop-sync edge case where `initialClarifyingGoal` transitions from a recovered goal back to `null`; resolved in `CareerProfileView` prop-sync logic and verified via `page.goBack()` + `page.goForward()` after `page.reload()`.
- Verified zero horizontal overflow and horizontal alignment across `360x800`, `768x1024`, `1280x800`, `1440x900` in EN/BN and light/dark themes.

Checks: command | exit | environment/scope | tested identity | artifact:
- Baseline regression run on `61d90b97`: `npx vitest run src/app/\(app\)/career-profile/page.test.tsx src/components/career/career-profile-view.test.tsx` (in `frontend/`) | `1` (expected baseline failure) | Git Bash on Windows, Node `v24.11.1`, Vitest `5.0.3` | Unmodified `61d90b97` + new tests `T1a`–`T10` | `9 failed | 55 passed (64)` — reproduced all 5 CodeRabbit findings + 5 sibling defects (`1b`, `2b`, `3b`, `4b`, `5b`)
- `npx vitest run src/app/\(app\)/career-profile/page.test.tsx src/components/career/career-profile-view.test.tsx` (in `frontend/`) | `0` | Git Bash on Windows, Node `v24.11.1`, Vitest `5.0.3` | Post-Groups-A-E worktree on `61d90b97` | `2/2` files, `64/64` tests passed (`11.79s`)
- `npx tsc --noEmit` (in `frontend/`) | `0` | Git Bash on Windows, Node `v24.11.1` | Post-Groups-A-E worktree on `61d90b97` | `0` errors
- `npm run lint` (in `frontend/`) | `0` | Git Bash on Windows, ESLint | Post-Groups-A-E worktree on `61d90b97` | `0` errors, `0` warnings
- `npx vitest run --maxWorkers=4` (in `frontend/`) | `0` | Git Bash on Windows, Vitest `5.0.3` | Post-Groups-A-E worktree on `61d90b97` | `90/90` files, `1,192/1,192` tests passed (`142.43s`)
- `npm run build` (in `frontend/`) | `0` | Git Bash on Windows, Next.js `16.3.8` Turbopack | Post-Groups-A-E worktree on `61d90b97` | Clean production build (`32` routes, `0` errors)
- `npm run test:e2e` (in `frontend/`) | `0` | Git Bash on Windows, Playwright Chrome headless + local C05 harness | Post-Groups-A-E worktree on `61d90b97` | `9/9` E2E specs passed (`1.9m`)
- `python scripts/foundation/verify-baseline.py` | `0` | Git Bash on Windows, Python `3.15.2` | Post-Groups-A-E worktree on `61d90b97` | `179` entries, SQL byte-identical
- `python scripts/alignment/verify.py` | `0` | Git Bash on Windows, Python `3.15.2` | Post-Groups-A-E worktree on `61d90b97` | `9` exact doc hashes, `55` maintained doc link sources valid
- `git diff --check` | `0` | Git Bash on Windows, Git | Post-Groups-A-E worktree on `61d90b97` | Clean

Failed / skipped / not-run checks:
- Backend test/lint/build were not re-run locally because `backend/**` was untouched; GitHub Actions `CI Pipeline` runs the full matrix (`governance`, `frontend`, `backend`, `foundation`) on PR #66.

Protected-source and full-diff review:
- Confirmed zero changes to `LoginForm`, `RegisterForm`, auth pages, `backend/**`, `supabase/**`, `planning/reviewed-baseline/`, or `C01`–`C09`; zero temporary build/test artifacts or secrets committed.

Blockers / unresolved owner decisions:
- PR #65 is merged into `main` (`92072e05a34fb4c507a77f6f3e435304d6a3793b`), PR #66 targets `main` cleanly, and all 5 CodeRabbit review `#6166104278` findings plus 5 sibling defects (`1b`, `2b`, `3b`, `4b`, `5b`) have been resolved via Groups A–E. Separate owner acceptance/merge remains pending.

Next action: inputs | deliverables | dependencies | acceptance:
- Verify hosted CI, Vercel, and CodeRabbit on the follow-up commit; await separate owner acceptance and merge of PR #66.
