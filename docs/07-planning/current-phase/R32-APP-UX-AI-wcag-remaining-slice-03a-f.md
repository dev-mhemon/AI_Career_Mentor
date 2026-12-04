# R32-APP-UX-AI — Slice 03A-F: Remaining Accessibility Qualification

Task / goal / observable acceptance:
- Starting from verified merged **PR #71** (`e6ecfbc07c7ab636f08ee783c726a71be6598196`), investigate and complete the missing **Firefox `axe-core` accessibility scans** (Objective 1), execute **Windows NVDA screen-reader validation** where available (Objective 2), and arrange/execute **native macOS/iOS Safari VoiceOver validation** where available (Objective 3).
- Record all findings with severity and WCAG 2.1 AA success criteria, fix only confirmed defects within approved scope, verify cross-browser Playwright, Vitest, TypeScript, ESLint, Next.js build, and governance checks, and stop locally without committing, pushing, opening a PR, merging, deploying, or starting Slice 03B.

Status: delivery/checks; separate owner acceptance:
- `SPECIFIED`: Adopted C09 UI/UX Specification v2.0.2 ([UIUX-Specification.md](../../01-product/UIUX-Specification.md) §2–§3, §6–§8), [QA plan](../../08-testing/QA-plan.md) (`Draft / review pending`), [R32 Slice 03A task record](R32-APP-UX-AI-wcag-21-aa-slice-03a.md) (merged in PR #71), and root [AGENTS.md](../../../AGENTS.md).
- `IMPLEMENTED`:
  - **Objective 1 — Firefox `axe-core` Crash Root Cause & Remediation (`R32-A11Y-M03` resolved)**:
    - Diagnosed the exact deterministic Playwright Firefox `159.0` (`firefox-1572`) tab crash (`Error: page.evaluate: Page crashed` on `/onboarding/skills` and `/quiz/[attemptId]`) via rule-by-rule and element-by-element bisection plus `DEBUG=pw:browser` diagnostics:
      1. Confirmed crash reproduces in both headless and `--headed` modes and with IonMonkey JIT disabled (`javascript.options.ion: false`), ruling out headless SWGL and SpiderMonkey JIT.
      2. Bisected the trigger directly to `axe-core` `4.13.0` reading `Element.prototype.ariaLabelledByElements` / `ariaDescribedByElements` on `<button role="switch" aria-labelledby="...">` (`ToggleSwitch`) and `<section aria-labelledby="quiz-start-heading">` after Playwright's isolated utility world (`getByRole` / `getByLabel`) interacted with the element — **upstream Mozilla Bug 2090055 / Playwright Issues #43967 & #44135** (Gecko content-process null-pointer write / Signal 11 across utility and main worlds).
      3. Verified Firefox `159.0` ignores the legacy `accessibility.ARIAElementReflection.enabled` pref (`'ariaLabelledByElements' in Element.prototype === true`), and verified experimentally that removing only the JS ARIA Element Reflection getters on `Element.prototype` inside the Firefox-only `beforeEach` `page.addInitScript` in `frontend/e2e/r32-wcag-accessibility-slice-03a.spec.ts` causes `axe-core` `4.13.0` to evaluate 100% of standard `aria-labelledby` / `aria-describedby` / `aria-controls` / `aria-owns` IDREF attributes directly with full WCAG 2.1 AA violation detection preserved and zero production application changes.
    - **Zero new application accessibility defects were uncovered across all 42 Firefox scans** (Firefox reported 0 `axe-core` WCAG 2.1 AA violations, 0 horizontal overflows, 0 skipped headings, and 0 mobile `360×800` touch-target violations, matching Chrome and Playwright WebKit).
  - **Objective 2 — Windows NVDA Screen-Reader Validation**: **BLOCKED / NOT EXECUTED** — NVDA is not installed on this local Windows 11 host (`Get-Command nvda` = `NOT_FOUND`, absent from `C:\Program Files (x86)\NVDA\nvda.exe`, `C:\Program Files\NVDA\nvda.exe`, `%LOCALAPPDATA%\NVDA\nvda.exe`, Windows Uninstall registry hives `HKLM`/`WOW6432Node`/`HKCU`, and running processes). System software installation requires explicit owner approval.
  - **Objective 3 — Native macOS / iOS Safari VoiceOver Validation**: **BLOCKED / NOT EXECUTED** — Local environment is Windows 11 x64 (`PowerShell Desktop 5.1.26100.10068`) with no configured macOS SSH host (`~/.ssh/config` absent), no BrowserStack / SauceLabs / remote device credentials (`REMOTE_MAC_ENV=NONE`), and no connected cloud device plugins. Native macOS/iOS Safari + VoiceOver requires real Apple hardware or an owner-approved cloud device service; Playwright WebKit `27.2` on Windows does not substitute for native Safari or VoiceOver.
- `EXECUTED`:
  - **Firefox `159.0` (`firefox-1572`) Complete WCAG 2.1 AA Suite**: **`4/4` tests passed (`1.8m`, exit `0`)** — **42/42 `axe-core` `4.13.0` scans**, **0 violations**, **0 horizontal overflows**, **0 skipped headings**, **12/12 Phase D keyboard checks passed**.
  - **Full 3-Browser WCAG 2.1 AA Suite (`Chromium` + `Firefox` + `Playwright WebKit`)**: **`12/12` tests passed (`4.4m`, exit `0`)** — **126/126 live `axe-core` `4.13.0` scans** (`Chrome 158.0.8127.91` 42/42, `Firefox 159.0` 42/42, `Playwright WebKit 27.2` 42/42), **0 violations** across all three engines.
  - **Vitest**: **`6/6` test files, `83/83` tests passed (`15.69s`, exit `0`)**.
  - **TypeScript (`npx tsc --noEmit`)**: exit `0`.
  - **ESLint (`npm run lint`)**: exit `0` (`0` errors, `0` warnings).
  - **Next.js Production Build (`npm run build`)**: exit `0` (`Next.js 16.3.8` Turbopack, `8.1s` compile, `4.4s` typecheck, `18/18` static pages).
  - **Governance / Hygiene**: `verify-baseline.py`, `alignment/verify.py`, and `git diff --check` executed after documentation updates (recorded below).
- `ACCEPTED`: **Pending owner review and separate acceptance.** Full WCAG 2.1 AA conformance is **not claimed** because manual assistive-technology verification (Windows NVDA and native macOS/iOS Safari VoiceOver) remains blocked/unexecuted. Overall **`R32-APP-UX-AI` remains `in_progress / partially_executed`**.

Allowed scope / exclusions:
- In scope: Dedicated branch `qualify/r32-app-ux-ai-wcag-slice-03a-f` from merged PR #71 (`e6ecfbc07c7ab636f08ee783c726a71be6598196`), Firefox `axe-core` root-cause investigation and minimal test-harness workaround in `frontend/e2e/r32-wcag-accessibility-slice-03a.spec.ts`, AT environment verification, cross-browser/unit/build/governance verification, this task record, and minimal `docs/00-governance/START-HERE.md` update.
- Exclusions preserved: Zero edits to C01–C09, `planning/reviewed-baseline/`, `package.json`, `package-lock.json`, `supabase/**`, `backend/**`, or historical task records; PR #71 untouched; zero system installations (NVDA not installed); no commit, push, PR creation, merge, deployment, or Slice 03B execution.

Sources and scoped instructions / approved exceptions:
- Verified merged PR #71 (`5a0ef98903a7442a1d486745a664deeb15197eab` merged at `e6ecfbc07c7ab636f08ee783c726a71be6598196`, `2026-12-04T08:14:20Z`; post-merge `main` CI passed: `CI Pipeline` `47295790945`, `Phase 1 database foundation` `47295791376`).
- Upstream references confirming Firefox `159.0` crash root cause: Mozilla Bug `2090055`, Playwright Issues `#43967` & `#44135`.

Root / branch / base / full HEAD:
- Root: `E:\AI_Career_Mentor` (PowerShell Desktop `5.1.26100.10068`, Node `v24.11.1`, `@playwright/test` `1.65.2`, `axe-core` `4.13.0`, Playwright Firefox `159.0` `firefox-1572`, System Firefox `161.0.1`).
- Verified `origin/main` base: **`e6ecfbc07c7ab636f08ee783c726a71be6598196`** (PR #71 merge commit).
- Dedicated task branch: `qualify/r32-app-ux-ai-wcag-slice-03a-f` (HEAD `e6ecfbc07c7ab636f08ee783c726a71be6598196`, uncommitted local changes only).

Committed source versus owner/task worktree changes:
- Base committed source: `e6ecfbc07c7ab636f08ee783c726a71be6598196` (`origin/main`).
- Uncommitted task worktree changes (`3` files total: `2` modified, `1` untracked):
  - `frontend/e2e/r32-wcag-accessibility-slice-03a.spec.ts` (added Firefox-only `beforeEach` `addInitScript` workaround for Mozilla Bug `2090055` / Playwright `#43967` & `#44135`)
  - `docs/00-governance/START-HERE.md` (reconciled merged PR #71 and Slice 03A-F local status)
  - `docs/07-planning/current-phase/R32-APP-UX-AI-wcag-remaining-slice-03a-f.md` (new)
- Generated `frontend/tsconfig.json` churn reverted after every Playwright run.

Completed work / findings:

### 1. Automated Cross-Browser WCAG 2.1 AA Matrix (All 28 Routes / 25 C09 Screens)
| Browser Engine | Tests Passed | `axe-core` Scans | Violations | Horizontal Overflow | Skipped Headings | Duration | Exit |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chrome `158.0.8127.91` (`chromium`) | 4/4 | **42/42** | **0** | **0** | **0** | part of `4.4m` | `0` |
| Firefox `159.0` (`firefox-1572`) | **4/4** | **42/42** | **0** | **0** | **0** | `1.8m` solo; part of `4.4m` | **`0`** |
| Playwright WebKit `27.2` *(Windows x64 — not macOS/iOS Safari)* | 4/4 | **42/42** | **0** | **0** | **0** | part of `4.4m` | `0` |
| **Combined 3-Browser Run** | **12/12** | **126/126** | **0** | **0** | **0** | **`4.4m`** | **`0`** |

### 2. Findings & Severity Register (Slice 03A-F)
| ID | Severity | WCAG / C09 Criterion | Classification & Evidence | Status |
|---|---|---|---|---|
| `R32-A11Y-M03` | **Minor (Tooling / Engine)** | Cross-browser automated WCAG verification | Playwright Firefox `159.0` (`firefox-1572`) crashed (`Page crashed` / Signal 11) during `axe.run()` on `/onboarding/skills` (`ToggleSwitch` `aria-labelledby`) and `/quiz/[attemptId]` (`<section aria-labelledby="quiz-start-heading">`) due to upstream **Mozilla Bug 2090055 / Playwright #43967 & #44135**. Resolved in Firefox test harness `beforeEach` while retaining 100% IDREF rule evaluation; verified **42/42** Firefox scans passing with **0 violations**. | **Resolved & Verified** |
| `R32-A11Y-AT-01` | **Release Blocker (Manual AT)** | WCAG 2.1 AA — Name/Role/Value (4.1.2), Status Messages (4.1.3), Focus Order (2.4.3), Labels/Instructions (3.3.2) | **Windows NVDA** not installed locally (`Get-Command`, standard install dirs, Uninstall registry, and running processes all absent). Cannot be executed without installing NVDA (requires owner approval) or running on an NVDA-equipped QA workstation. | **Blocked / Not Executed** |
| `R32-A11Y-AT-02` | **Release Blocker (Manual AT)** | WCAG 2.1 AA — Native Safari/VoiceOver semantics, iOS touch & rotor navigation | **Native macOS / iOS Safari + VoiceOver** unavailable on Windows 11 host (no macOS SSH host, no BrowserStack/SauceLabs/cloud device service configured). Playwright WebKit `27.2` does not test native Safari/VoiceOver. | **Blocked / Not Executed** |
| `R32-A11Y-M01` / `M02` | **Minor (Carried from Slice 03A)** | C09 `>= 44×44px` tablet polish | Onboarding header brand link `142.6×40px` and draft breadcrumb/external links (`14–18px` inline-flex) at tablet `768×1024`; 0 small targets on mobile `360×800`. Confirmed identical in Firefox. | Carried / Documented |

### 3. Manual Assistive-Technology Execution Protocol (Ready for Owner / QA Operator)
Once NVDA (Windows) and macOS/iOS Safari + VoiceOver are provisioned, execute the following 9-flow manual screen-reader checklist against the verified build:
1. **Registration & Login (`/register`, `/login`)**: Verify `Tabs` (`Email` / `Phone`) selection announcement, `aria-invalid` + error message announcement on empty submit, focus landing on first invalid field, and Bangla (`bn`) / English (`en`) pronunciation switching (`<html lang>`).
2. **Onboarding (`/onboarding/profile` → `/onboarding/clarify`)**: Verify `Stepper` current step (`aria-current="step"`), `ToggleSwitch` (`No prior technical skills`, `aria-checked`, description), `RadioCard` group (`Hands-on`), and `GoalSetupForm` combobox (`aria-expanded`, `aria-activedescendant`, `Escape`).
3. **Roadmap Draft & Lock (`/roadmaps/[id]/draft`)**: Verify landmark navigation (`SkipLink` → `<main>`), heading outline (`h1`→`h2`→`h3`→`h4`), `Report issue` `<Modal>` (`role="dialog"`, `aria-modal`, Tab trap, Escape focus restoration).
4. **Dashboard & Navigation (`/dashboard`)**: Verify desktop `Sidebar` (`aria-current="page"`) and mobile/iOS `BottomNavigation` 5-tab announcements + `todayReadyDot` `sr-only` text.
5. **Career Profile (`/career-profile`)**: Verify `<dl>` term/definition pairing (`Learning Style`, `Daily Study Hours`, `Timezone`).
6. **Today & Daily Plan (`/today`, `/daily-plan`)**: Verify sequential Day cards, `AIExplanationCard` heading levels (`h1`→`h2`→`h3`→`h4`, zero skips), and offline/reconnected `role="status"` live banners.
7. **Quiz & AI Practice Review (`/quiz/[attemptId]`)**: Verify intro heading, `radiogroup` MCQ labels, textarea autosave status, unanswered-confirm modal, and graded review announcements.
8. **Progress & AI Mentor (`/progress`, `/mentor`)**: Verify populated skill mastery heading outline, mentor message stream, character counter, and send button feedback.
9. **Settings & Admin (`/settings`, `/admin/users`)**: Verify deletion/status confirmation modals and `AdminUserDetailDrawer` announcement + `Escape` focus restoration to the `Inspect` button (specifically verifying macOS/iOS Safari VoiceOver behavior).

### 4. Actual Recorded Time Measurements
| Activity | Start (`+06:00`) | End (`+06:00`) | Elapsed |
|---|---|---|---:|
| Preflight, PR #71/CI verification, branch creation & NVDA/macOS environment checks | `14:24:16` | `14:24:58` | `42s` |
| Firefox `159.0` crash root-cause diagnostics (`DEBUG=pw:browser`, `--headed`, rule/button bisection, Mozilla Bug `2090055` verification) | `14:25:10` | `14:36:47` | `11m 37s` |
| Firefox-only workaround + solo Firefox 42-scan verification (`4/4` passed) | `14:37:03` | `14:39:14` | `2m 11s` |
| Combined 3-browser WCAG suite (`12/12` passed, `126/126` scans) | `14:39:52` | `14:44:16` | `4m 24s` |
| Vitest (`6/6`, `83/83`), `tsc --noEmit`, `eslint`, `next build` | `14:44:33` | `14:46:14` | `1m 41s` |
| Documentation & governance verification | `14:46:15` | recorded below | — |

Checks (exact commands, exit codes, tested source identity):
- Tested source identity: branch `qualify/r32-app-ux-ai-wcag-slice-03a-f`, base `origin/main` `e6ecfbc07c7ab636f08ee783c726a71be6598196` + uncommitted Slice 03A-F changes (`3` files, clean `frontend/tsconfig.json`).
- `npx playwright test e2e/r32-wcag-accessibility-slice-03a.spec.ts --project=firefox`: **exit `0`** (`4/4` passed, `1.8m`, `42/42` scans, `0` violations).
- `npx playwright test e2e/r32-wcag-accessibility-slice-03a.spec.ts --project=chromium --project=firefox --project=webkit`: **exit `0`** (`12/12` passed, `4.4m`, `126/126` scans, `0` violations).
- `npx vitest run` (6 accessibility/focus suites): **exit `0`** (`6/6` files, `83/83` tests, `15.69s`).
- `npx tsc --noEmit`: **exit `0`**.
- `npm run lint`: **exit `0`** (`0` errors, `0` warnings).
- `npm run build`: **exit `0`** (`Next.js 16.3.8` Turbopack, `8.1s` compile, `18/18` static pages).
- Governance & diff hygiene (`verify-baseline.py`, `alignment/verify.py`, `git diff --check`): executed immediately after documentation updates.

Remaining Blockers & Recommended Next Action:
- **Remaining Blockers**:
  1. **Windows NVDA manual screen-reader validation** (requires owner approval to install NVDA locally or execution on an NVDA-equipped workstation).
  2. **Native macOS / iOS Safari + VoiceOver validation** (requires macOS/iOS hardware or an owner-approved cloud device testing service).
  3. **Overall `R32-APP-UX-AI` blockers**: Above manual AT checks + **Slice 03B** (live staging backend, Supabase, and 8-role × 3-language Gemini AI benchmark) + separate owner release acceptance.
- **Recommended Next Action**:
  1. Authorize delivery (commit, push, PR) of the 3-file Firefox WCAG completion patch on `qualify/r32-app-ux-ai-wcag-slice-03a-f` so CI/local runs achieve **126/126 automated WCAG 2.1 AA scans across all 3 engines**.
  2. Decide how to unblock manual AT verification: (a) approve local NVDA installation on Windows for Objective 2, and (b) designate a macOS/iOS device or approved cloud device platform for Objective 3 (or explicitly defer manual AT sign-off to the staging release-acceptance checklist while authorizing **Slice 03B**).
