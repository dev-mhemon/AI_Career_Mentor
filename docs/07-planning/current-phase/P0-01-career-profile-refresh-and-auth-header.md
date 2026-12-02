# Career Profile Refresh Recovery, Auth Header Polish & P0-01 Single Dashboard Action

Task / goal / observable acceptance:
- Follow-up implementation on branch `fix/career-profile-refresh-and-auth-header` stacked on open PR #65 (`feature/p0-01-onboarding-roadmap-handoff` `e781c730eeff14708ea857f7494b500c590af699`, `main` `04b11142c192ebd88555bc83639c5aba5caa2372`):
  - **P0 — Career Profile Confirmation Form Refresh Recovery (`C05` `EP-C03`):**
    - Synchronize strictly resource-ID-only `?goalId=<uuid>` into `/career-profile` when opening a pending goal confirmation panel or creating a new goal (never storing goal text, PII, or tokens in query params).
    - Recover eligible `clarifying` or `awaiting_confirmation` goals server-side in `CareerProfilePage` (`searchParams` -> UUID validation -> authenticated read-only `EP-C03` `getCareerGoal`) without duplicating goals or triggering AI/creation mutations on reload.
    - Persist user-scoped canonical role selection (`readPendingGoalRoles` / `writePendingGoalRole` / `clearPendingGoalRole`) alongside existing pending target career level helpers (`readPendingGoalTargetLevels` / `writePendingGoalTargetLevel` / `clearPendingGoalTargetLevel`), hydrated via SSR-safe `useSyncExternalStore` and validated strictly against current server-provided role options; clear stale selections on confirmation, edit, discontinuation, deletion, or invalid state.
    - Maintain full URL & history lifecycle: opening adds `goalId`, refresh preserves Step 2 of 2 + selected role + selected level, Back/Cancel and successful confirmation close the panel and remove `goalId`, invalid/missing/foreign/already-confirmed IDs safely fall back to the goals list without exposing resource existence, and browser Back/Forward (`popstate` + Next.js soft RSC prop sync) remain consistent alongside existing RSC refresh, mutation revision, race-condition, and pagination guards.
  - **P1 — Login & Signup Header Redesign ONLY:**
    - Redesigned `frontend/src/app/(auth)/layout.tsx` into a clean horizontal sticky top header (AI Career Mentor logo + brand name + responsive compact tagline on left, `ThemeToggle` + `LanguageSwitcher` on right, subtle bottom border, teal design tokens, zero mobile overflow).
    - Preserved `LoginForm`, `RegisterForm`, `VerifyForm`, `ForgotPasswordForm`, `ResetPasswordForm`, form card width/padding, inputs, tabs, OAuth buttons, consent checkbox, and auth logic 100% untouched.
  - **P0-01 — Duplicate Dashboard Navigation Cleanup:**
    - Removed the redundant header-level `Go to Dashboard` button in `frontend/src/app/(onboarding)/layout.tsx` and kept strictly one secondary `Go to Dashboard` (`ড্যাশবোর্ডে যান`) action alongside primary `Generate My Roadmap Now` in `GoalClarifyForm`.

Status: delivery/checks; separate owner acceptance:
- `SPECIFIED`: `C01`–`C09` adopted specifications, `C05` `EP-C02`/`EP-C03`/`EP-C05`/`EP-R01`/`EP-J01`, `C09` Screen 11 & Screen 14, and owner follow-up instructions.
- `IMPLEMENTED`: Branch `fix/career-profile-refresh-and-auth-header` from `feature/p0-01-onboarding-roadmap-handoff` (`e781c730eeff14708ea857f7494b500c590af699`), separate commits per independent workstream, submitted as a new reviewable GitHub PR (do not merge).
- `EXECUTED` (Local Verification): TypeScript `tsc --noEmit`, ESLint (`0` errors, `0` warnings), full frontend Vitest (`89/89` files, `1,127/1,127` tests), Playwright E2E (`9/9` real-browser scenarios across `360x800`..`1440x900`, EN/BN, light/dark themes), Next.js `16.3.8` production build (`32` routes), `verify-baseline.py`, `alignment/verify.py`, and `git diff --check` — all exit `0`.
- `ACCEPTED`: Pending hosted CI, review, and separate owner acceptance/merge.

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
- Base: `feature/p0-01-onboarding-roadmap-handoff` (`e781c730eeff14708ea857f7494b500c590af699`, open PR #65 on top of `main` `04b11142c192ebd88555bc83639c5aba5caa2372`).

Committed source versus owner/task worktree changes:
- Clean checkout of `feature/p0-01-onboarding-roadmap-handoff` (`e781c730eeff14708ea857f7494b500c590af699`); PR #65 untouched; all follow-up changes isolated on `fix/career-profile-refresh-and-auth-header`.

Changed files and decisions:
- Career Profile refresh state recovery (P0):
  - `frontend/src/app/(app)/career-profile/page.tsx` — `searchParams` UUID validation + read-only `EP-C03` recovery.
  - `frontend/src/components/career/career-profile-view.tsx` — Resource-ID-only `?goalId=` URL sync, `popstate` + RSC prop-sync consistency, `initialClarifyingGoal` hydration, stale/invalid param cleanup.
  - `frontend/src/components/onboarding/goal-setup-form.tsx` — User-scoped `readPendingGoalRoles` / `writePendingGoalRole` / `clearPendingGoalRole` helpers.
  - `frontend/src/components/onboarding/goal-clarify-form.tsx` — SSR-safe `useSyncExternalStore` restoration for pending role & level, server-option validation, persistence on role/level change, cleanup on confirm/resync.
  - `frontend/src/app/(app)/career-profile/page.test.tsx` (new, 5 tests) & `frontend/src/components/career/career-profile-view.test.tsx` (+3 comprehensive URL/reload/popstate/role+level tests).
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
- `npx tsc --noEmit` (in `frontend/`) | `0` | Windows PowerShell, Node `v24.11.1` | Final branch worktree | `0` errors
- `npm run lint` (in `frontend/`) | `0` | Windows PowerShell, ESLint | Final branch worktree | `0` errors, `0` warnings
- `npx vitest run --maxWorkers=4` (in `frontend/`) | `0` | Windows PowerShell, Vitest `5.0.3` | Final branch worktree | `89/89` files, `1,127/1,127` tests passed
- `npm run test:e2e` (in `frontend/`) | `0` | Windows PowerShell, Playwright Chrome headless + local C05 harness | Final branch worktree | `9/9` E2E specs passed (`1.7m`), EN/BN light/dark screenshots verified
- `NEXT_DIST_DIR=.next-build npm run build` (in `frontend/`) | `0` | Windows PowerShell, Next.js `16.3.8` Turbopack | Final branch worktree | Clean production build (`32` routes, `0` errors)
- `python scripts/foundation/verify-baseline.py` | `0` | Windows PowerShell, Python `3.15.2` | Final branch worktree | `179` entries, SQL byte-identical
- `python scripts/alignment/verify.py` | `0` | Windows PowerShell, Python `3.15.2` | Final branch worktree | `9` exact doc hashes, `55` maintained doc link sources valid
- `git diff --check` | `0` | Windows PowerShell, Git | Final branch worktree | Clean

Failed / skipped / not-run checks:
- Backend test/lint/build were not re-run locally because `backend/**` was untouched; GitHub Actions `CI Pipeline` will run the full matrix on the PR.
- Production build used isolated `NEXT_DIST_DIR=.next-build` so an active local `next dev` process on `localhost:3001` was not interrupted.

Protected-source and full-diff review:
- Confirmed zero changes to `LoginForm`, `RegisterForm`, auth pages, `backend/**`, `supabase/**`, `planning/reviewed-baseline/`, or `C01`–`C09`; zero temporary build/test artifacts or secrets committed.

Blockers / unresolved owner decisions:
- PR #65 remains open awaiting owner merge; this follow-up PR targets `feature/p0-01-onboarding-roadmap-handoff` cleanly so its diff stays strictly scoped (and retargets to `main` upon PR #65 merge).

Next action: inputs | deliverables | dependencies | acceptance:
- Owner reviews PR #65 and this follow-up PR, verifies hosted CI, and performs separate owner acceptance/merge.
