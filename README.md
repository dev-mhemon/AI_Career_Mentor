# AI Career Mentor

**AI Career Mentor** is a Bangla-first (with English secondary support) responsive web application and PWA designed to help students and software developers move beyond tutorial hell. It guides learners through dynamic tech career goals, structured multi-roadmap planning (up to three active roadmaps with one locked Focus Roadmap), sequential daily study plans, MCQ and free-response practice quizzes with AI review, evidence-based skill progression, a contextual AI mentor, and personalized daily technology updates.

> **Project Status:** Core application milestones (`M01`–`M14`) and bilingual (`bn`/`en`) SSR & theme polish are implemented and merged on `main` (14 NestJS modules across 85 OpenAPI routes, 25+ Next.js App Router screens, and 27 PostgreSQL migrations). **Not yet production-deployed:** live email, SMS, OAuth, and AI providers fail closed (`503 SERVICE_UNAVAILABLE`) unless explicitly configured; local development defaults to Mailpit OTP capture and supports offline synthetic AI mode (`AI_EXECUTION_MODE=synthetic`). Staging multi-provider qualification, live browser viewport checks, capacity/PITR drills, and release sign-off remain open.

## Live System Status & Monitoring

- **Live System Status:** [ai-career-mentor.betteruptime.com](https://ai-career-mentor.betteruptime.com/) — Public Better Stack uptime status page. Automated external uptime monitoring checks backend and PostgreSQL database health via `GET /health`.

---

## Architecture & Tech Stack

| Layer | Technology & Verified Versions | Key Responsibilities & Constraints |
| :--- | :--- | :--- |
| **Frontend** | Next.js `16.3.8` (App Router), React `19.2.8`, TypeScript `^6.0.2`, Tailwind CSS `^4` | 25+ learner & admin screens (all 25 specified screens plus audit logs & privacy policy), PWA manifest (`/manifest.webmanifest`, no offline-learning Service Worker or Web Push), cookie-based SSR i18n (`bn` default / `en`) & light/dark theme. Browser `@supabase/ssr` `^0.12.7` / `@supabase/supabase-js` `^2.117.2` handle Auth/OAuth redirects only — all domain reads/writes go through the NestJS API. |
| **Backend** | NestJS `^12.0.1` (`@nestjs/platform-express`, ESM), TypeScript `^6.0.2`, TypeORM `^1.1.1` + `pg` `^8.23.1` | Modular REST API under `/api/v1/*` plus unversioned `GET /health` readiness probe. TypeORM acts solely as a transactional PostgreSQL connection manager (`entities: []`, `migrations: []`, `synchronize: false`, `migrationsRun: false`). Verifies ES256 Supabase JWTs via `jwks-rsa` `^4.1.0`; hosts internal-only AI Gateway (`@google/genai` `^3.6.1` or offline synthetic adapter), durable Postgres job worker (`FOR UPDATE SKIP LOCKED`), and optional Nodemailer SMTP (`^10.6.1`) / Resend / webhook / TextBee transports. |
| **Auth & Primary DB** | Supabase CLI `2.121.0` — PostgreSQL `17` (`17.11.0.004`), GoTrue Auth (`v2.197.0`), Kong (`2.8.1`), PostgREST (`v16.4`), Mailpit (`v1.31.3`) | Single provider for both Auth and primary PostgreSQL storage (50 `public` tables with RLS + `private.approved_auth_sessions` across 27 frozen migrations). Also backs durable async AI jobs (`public.ai_requests`). |
| **Cache, Abuse Control & Idempotency** | Redis `7.4.9-alpine` (`redis` `^6.3.0`, `--maxmemory-policy noeviction`) | Auth OTP/login rate limiting & lockouts (`AuthAbuseControlModule`), HMAC-hashed 6-digit OTP secret store, and 24-hour `Idempotency-Key` replay protection with fail-closed loss-epoch verification (`IdempotencyService`). |
| **Testing & CI** | Node.js `>=24.0.0` (CI `24.19.0`), npm lockfiles, Vitest `^5.0.3`, Testing Library, Supertest `^7.0.0`, pgTAP, Python 3, Docker Compose | Unit/integration/E2E suites in Vitest, real Redis integration suite, pgTAP SQL lifecycle harness, and read-only Python governance/baseline verifiers run in GitHub Actions (`.github/workflows/ci.yml` & `database-ci.yml`). |

### Local Service Architecture

```text
  Browser / PWA
       │
       ├──────────────────────────────────────────────────────┐
       ▼                                                      │ (OAuth redirect /
┌─────────────────────────┐                                   │  PKCE callback)
│  Next.js Frontend       │  http://127.0.0.1:3201            │
│  App Router + SSR i18n  │                                   ▼
└────────────┬────────────┘                       ┌───────────────────────┐
             │ /api/v1/* & /health                │  Supabase API (Kong)  │
             ▼                                    │  GoTrue Auth + JWKS   │
┌─────────────────────────┐  JWT / Auth Admin     │  127.0.0.1:56321      │
│  NestJS Backend API     ├──────────────────────►└───────────┬───────────┘
│  + Durable Job Worker   │                                   │
│  http://127.0.0.1:3200  │                                   ▼
└───┬────────┬────────┬───┘                       ┌───────────────────────┐
    │        │        │    Direct session SQL     │  PostgreSQL 17        │
    │        │        └──────────────────────────►│  127.0.0.1:56322      │
    │        │                                    │  (50 tables + queue)  │
    │        │                                    └───────────────────────┘
    │        │  Rate limits, OTPs & 24h replay
    │        ▼
    │  ┌─────────────────────────┐
    │  │  Redis 7.4 (noeviction) │  redis://127.0.0.1:56379
    │  └─────────────────────────┘
    │
    │  Local email & non-prod SMS OTP capture (or optional Gemini / TextBee / SMTP / Resend)
    ▼
┌─────────────────────────┐
│  Mailpit Web UI & API   │  http://127.0.0.1:56324
└─────────────────────────┘
```

---

## Repository Structure

```text
.
├── frontend/               # Next.js 16 App Router app (src/app/, components/, lib/, public/icons/)
├── backend/                # NestJS 12 modular API (14 modules in src/, test/, compose.auth-test.yml)
├── supabase/               # Pinned config.toml, 27 migrations (000–027), 27 rollbacks, seeds/, tests/
├── scripts/
│   ├── foundation/         # Local stack launcher (local.mjs), install, app/DB checks, baseline verifier
│   └── alignment/          # Spec-hash and Markdown link verifier (verify.py)
├── docs/                   # Product specs (01–05), architecture, planning (07), QA (08), ops (09), governance (00)
├── planning/               # Immutable reviewed baseline package (planning/reviewed-baseline/)
├── .github/workflows/      # CI pipelines (ci.yml, database-ci.yml)
├── AGENTS.md               # Shared AI agent rules and engineering constraints
└── README.md               # This developer guide
```

> Local runtime state is generated automatically inside the git-ignored `.local/foundation/` directory, and verification logs are written to git-ignored `artifacts/`.

---

## Prerequisites

Verify these tools are installed before starting:

- **Node.js** `>= 24.0.0` *(CI pins `24.19.0`; `scripts/foundation/install.sh` enforces major version `>= 24`)*
- **npm** `>= 10` *(bundled with Node 24; preserve committed `backend/package-lock.json` and `frontend/package-lock.json` — do not use `pnpm` or `yarn`)*
- **Python 3** *(invoked as `python3` on Linux/macOS/Git Bash or `python` on native Windows; override with `PYTHON_BIN` if needed)*
- **Docker Engine** with **Docker Compose** *(Docker Desktop running on Windows/macOS, or Docker Daemon on Linux)*
- **Supabase CLI** **`2.121.0`** *(exact pinned version; place on `PATH` or point `SUPABASE_BIN` to the executable)*

**Platform & Network Notes:**
- **Windows:** Use **Git Bash** for `.sh` scripts (`install.sh`, `check-apps.sh`), or follow the native PowerShell commands noted below and in [runbook.md](docs/09-operations/runbook.md#windows-powershell).
- **First-run network access:** Required for `npm ci`, pulling Supabase/Redis images from `docker.io` (overrideable via `SUPABASE_INTERNAL_IMAGE_REGISTRY`), and downloading Google Fonts (`Hind Siliguri`, `Inter`, `Geist`, `JetBrains Mono`) during `next build`.

---

## Local Development Setup

Follow these steps from the **repository root** to get the full stack running locally.

### 1. Clone, Install Dependencies & Verify Integrity

**macOS / Linux / Windows (Git Bash):**

```bash
git clone https://github.com/dev-mhemon/AI_Career_Mentor.git
cd AI_Career_Mentor
bash scripts/foundation/install.sh
python3 scripts/alignment/verify.py
```

**Windows (Native PowerShell):**

```powershell
git clone https://github.com/dev-mhemon/AI_Career_Mentor.git
cd AI_Career_Mentor
python scripts/foundation/verify-baseline.py
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
python scripts/alignment/verify.py
```

### 2. Understand Local Environment Configuration

You do **not** need to hand-create `.env` files to run the default local stack:

- `node scripts/foundation/local.mjs start` generates an isolated, git-ignored runtime directory at `.local/foundation/` (overrideable via `MENTOR_LOCAL_DIR`) containing ES256 JWT signing keys (`supabase/signing_keys.json`), Supabase status (`status.json`), and ready-to-use `backend.json` / `frontend.json` configs pointing to loopback ports (`56321`, `56322`, `56324`, `56379`, `3200`, `3201`) with non-production local HMAC/encryption defaults.
- **Optional overrides:** To configure optional providers (such as `AI_EXECUTION_MODE=synthetic`, `GEMINI_API_KEY`, Google/Facebook OAuth client IDs/secrets, or `TEXTBEE_API_KEY`), copy [`backend/.env.example`](backend/.env.example) to a git-ignored `backend/.env`. When `local.mjs` starts Supabase or the backend, it merges `process.env`, `backend/.env`, and `.local/foundation/backend.json` (injecting OAuth pairs into `.local/foundation/supabase/config.toml` automatically while keeping generated local DB/Supabase URLs authoritative over stale `.env` values).
- See [`frontend/.env.example`](frontend/.env.example) and [config-register.md](docs/00-governance/config-register.md) for the complete public environment variable catalog. Never commit `.env` files or `.local/`.

### 3. Start Local Supabase (PostgreSQL 17, Auth, API, Mailpit)

```bash
node scripts/foundation/local.mjs start
```

This verifies all SQL baseline hashes, generates local ES256 signing keys, starts the isolated `ai-career-mentor-foundation` Supabase stack (with unused services like Realtime, Storage, Edge Runtime, and Studio excluded), and waits until Auth, JWKS, and PostgREST are ready. The command is repeatable and does **not** wipe existing database data.

### 4. Start Local Redis & Bootstrap the Idempotency Epoch

Auth rate limiting, OTP verification, and 24-hour idempotent mutation replay all require Redis on port `56379`:

```bash
docker compose -p mentor-m01-02-auth-test -f backend/compose.auth-test.yml up -d --wait
```

Because `IdempotencyService` fails closed (`503`) if Redis has no `idempotency:epoch` marker on a fresh container, initialize the local epoch key once after starting a new Redis container:

```bash
docker compose -p mentor-m01-02-auth-test -f backend/compose.auth-test.yml exec -T redis redis-cli SET idempotency:epoch epoch-v1 NX
```

*(Alternatively, pass `IDEMPOTENCY_BOOTSTRAP_ON_INIT=true` once on the initial backend launch.)*

### 5. Build & Start the Backend (Terminal 1)

```bash
npm --prefix backend run build
node scripts/foundation/local.mjs backend
```

**Helpful local backend options:**
- **Watch / hot-reload mode:** `node scripts/foundation/local.mjs backend-dev`
- **Offline AI flows (no Gemini API key needed):** `AI_EXECUTION_MODE` defaults to `real_user` (which fails closed without `GEMINI_API_KEY`). Launch with `AI_EXECUTION_MODE=synthetic` to exercise goal interpretation, roadmaps, quizzes, mentor chat, and tech updates offline:
  - **Git Bash / macOS / Linux:** `AI_EXECUTION_MODE=synthetic node scripts/foundation/local.mjs backend-dev`
  - **PowerShell:** `$env:AI_EXECUTION_MODE='synthetic'; node scripts/foundation/local.mjs backend-dev`

### 6. Build & Start the Frontend (Terminal 2)

Open a **second terminal** at the repository root and run:

```bash
node scripts/foundation/local.mjs frontend-build
node scripts/foundation/local.mjs frontend
```

`frontend-build` injects `NEXT_PUBLIC_*` values from `.local/foundation/frontend.json` at build time (rebuild if Supabase URLs/keys change). `local.mjs frontend` serves the production build at `http://127.0.0.1:3201`.

### 7. Verify It Works

Once both terminals are running, check each endpoint:

1. **Backend Health (`EP-H01`):**
   ```bash
   curl http://127.0.0.1:3200/health
   ```
   Expected HTTP `200` JSON:
   ```json
   {
     "status": "ok",
     "version": "1.5.1",
     "time": "2026-12-01T00:00:00.000Z",
     "checks": {
       "database": "ok",
       "queue": "ok"
     }
   }
   ```
2. **Frontend Application:** Open `http://127.0.0.1:3201` (landing page) or `http://127.0.0.1:3201/login` — should render the Bangla-first UI with `BN`/`EN` language switching and light/dark theme toggle.
3. **Supabase Auth & API Gateway:** Open `http://127.0.0.1:56321/auth/v1/health` (and JWKS at `http://127.0.0.1:56321/auth/v1/.well-known/jwks.json`).
4. **Mailpit (Local OTP Inbox):** Open `http://127.0.0.1:56324` — sign up on `/register` and retrieve the 6-digit verification code here (non-production phone OTPs also appear in Mailpit as `<phone>@sms.local` when `TEXTBEE_API_KEY` is unset).
5. **Note on Supabase Studio:** Studio (`56323`) is disabled in `supabase/config.toml` and excluded by `local.mjs start` to keep the local stack lightweight.

---

## Local Services & Port Map

| Service | Port | Purpose | URL / Endpoint |
| :--- | :---: | :--- | :--- |
| **Frontend (Next.js via `local.mjs`)** | `3201` | Production frontend server & Supabase Auth `site_url` | `http://127.0.0.1:3201` |
| **Frontend (`npm --prefix frontend run dev`)** | `3001` | Direct Next.js dev server *(optional; requires `frontend/.env.local`)* | `http://127.0.0.1:3001` |
| **Backend API (NestJS)** | `3200` | Modular API (`/api/v1/*`), `GET /health`, and durable job worker | `http://127.0.0.1:3200` |
| **Supabase API (Kong)** | `56321` | GoTrue Auth (`/auth/v1`), JWKS, and PostgREST (`/rest/v1`) | `http://127.0.0.1:56321` |
| **PostgreSQL 17 (Supabase)** | `56322` | Primary application + Auth database *(credentials in `.local/foundation/status.json`)* | `postgresql://127.0.0.1:56322/postgres` |
| **Mailpit (Local SMTP / HTTP UI)** | `56324` | Local inbox & `/api/v1/send` capture for email and non-prod SMS OTPs | `http://127.0.0.1:56324` |
| **Redis 7.4 (`compose.auth-test.yml`)** | `56379` | Auth abuse controls, OTP HMAC store, and 24h `H-IDEM` replay cache | `redis://127.0.0.1:56379` |
| **Supabase Studio** *(disabled)* | `56323` | Configured with `enabled = false` in `supabase/config.toml`; excluded by `local.mjs` | Not started by default |

> Ephemeral verification scripts temporarily bind ports `3202` (`application-check.mjs`) and `3203` (`frontend-check.mjs`).

---

## Testing, Verification & Teardown

### Static Governance & Baseline Checks

Run these read-only checks on every change (including documentation-only updates; use `python` on native Windows PowerShell):

```bash
python3 scripts/foundation/verify-baseline.py
python3 scripts/alignment/verify.py
git diff --check
```

### Backend Lint, Typecheck, Tests & Build

```bash
npm --prefix backend run lint
node backend/node_modules/typescript/bin/tsc --noEmit --incremental false -p backend/tsconfig.json
npm --prefix backend test
npm --prefix backend run build
```

### Frontend Lint, Typecheck, Tests & Build

```bash
npm --prefix frontend run lint
node frontend/node_modules/next/dist/bin/next typegen frontend
node frontend/node_modules/typescript/bin/tsc --noEmit --incremental false -p frontend/tsconfig.json
npm --prefix frontend test
node scripts/foundation/local.mjs frontend-build
```

### Redis, E2E & Real HTTP Contract Checks

Requires local Redis (step 4) and/or Supabase (step 3) to be running:

```bash
# Auth abuse-control integration suite against disposable local Redis (Git Bash / Unix)
AUTH_ABUSE_TEST_REDIS_URL=redis://127.0.0.1:56379 AUTH_ABUSE_TEST_DISPOSABLE=yes npm --prefix backend run test:redis

# Backend E2E and real Auth/HTTP/DB contract checks (requires running local Supabase)
node scripts/foundation/local.mjs backend-e2e
node scripts/foundation/application-check.mjs
node scripts/foundation/frontend-check.mjs

# Run all app lint/unit/build/e2e/http checks and record redacted logs to artifacts/checks/ (Git Bash / Unix)
bash scripts/foundation/check-apps.sh
```

### Disposable Database Lifecycle Validation

> **Warning:** Destructive to the target database. Only run against the positively identified disposable local `ai-career-mentor-foundation` stack on loopback port `56322` — **never** against shared, staging, or hosted databases.

```bash
node scripts/foundation/database-check.mjs --disposable
```

This verifies baseline SQL hashes, runs a fresh `db reset` across all 27 migrations, executes all 8 original pgTAP suites (185 assertions), runs all 27 reverse rollbacks and asserts zero remaining `public` tables, reapplies all 27 migrations, re-runs the 185 pgTAP assertions, and finishes with foundation boundary SQL tests and `scripts/foundation/concurrency.mjs`.

### Clean Teardown

Press `Ctrl+C` in the backend and frontend terminals, then stop the Docker infrastructure:

```bash
node scripts/foundation/local.mjs stop
docker compose -p mentor-m01-02-auth-test -f backend/compose.auth-test.yml down
```

`local.mjs stop` stops only the `ai-career-mentor-foundation` Supabase containers while preserving Docker volumes.

---

## Common Troubleshooting

- **Missing `signing_keys.json` when running `supabase start` directly:**
  `supabase/config.toml` sets `signing_keys_path = "./signing_keys.json"`, which is git-ignored. Always start Supabase via `node scripts/foundation/local.mjs start`, which generates local ES256 signing keys inside `.local/foundation/supabase/` and runs the CLI against `--workdir .local/foundation`.
- **`503 SERVICE_UNAVAILABLE` or Redis `ECONNREFUSED` on Auth / OTP / mutation routes:**
  `local.mjs start` does **not** start Redis, even though it sets `AUTH_REDIS_URL=redis://127.0.0.1:56379`. Start Redis with `docker compose -p mentor-m01-02-auth-test -f backend/compose.auth-test.yml up -d --wait`. If idempotent mutations still return `503`, seed the `idempotency:epoch` key as shown in Step 4 (`IdempotencyService` intentionally refuses to auto-seed at runtime).
- **Local OTP emails/SMS not arriving, or hitting `429 RATE_LIMITED` / `423 ACCOUNT_LOCKED`:**
  - Check Mailpit at `http://127.0.0.1:56324` — `local.mjs` automatically sets `MAILPIT_URL=http://127.0.0.1:56324`, capturing email OTPs and non-production phone OTPs (`<phone>@sms.local`).
  - Default abuse-control limits enforce a `60s` resend cooldown, `3` sends per contact / `10` per IP per `15 min`, and a `15 min` lockout after `5` failed logins (GoTrue also configures `[auth.rate_limit] email_sent = 2` when SMTP is enabled). To reset local dev counters, recreate the disposable Redis container (`down` then `up -d --wait` and re-seed `idempotency:epoch`).
  - When testing real SMTP (`SMTP_HOST`) locally, start the backend directly without `local.mjs` and with `MAILPIT_URL` unset, because `MAILPIT_URL` has higher transport precedence (see [`backend/.env.example`](backend/.env.example)).
- **`GET /health` returns `503` (`checks.database` or `checks.queue` is `"error"`):**
  Confirm Supabase PostgreSQL is running on `127.0.0.1:56322`, migrations `000`–`027` are applied (`public.ai_requests` exists), and `.local/foundation/backend.json` is fresh. See [runbook.md — `EP-H01` Triage](docs/09-operations/runbook.md#ep-h01-get-health-triage-200-vs-503).
- **AI features return `503` / unconfigured provider locally:**
  `AI_EXECUTION_MODE` defaults to `real_user` and fails closed when `GEMINI_API_KEY` is absent. Set `AI_EXECUTION_MODE=synthetic` for offline synthetic responses, or provide `GEMINI_API_KEY` in `backend/.env`.
- **`frontend-build` fails downloading Google Fonts:**
  `next/font/google` fetches `Hind Siliguri`, `Inter`, `Geist`, and `JetBrains Mono` at build time. Ensure outbound HTTPS access to `fonts.googleapis.com` and `fonts.gstatic.com` (and configure proxy/CA certs if behind a corporate firewall).
- **Windows CLI / Python / SQL hash errors:**
  Verify `supabase --version` outputs exactly `2.121.0` (set `SUPABASE_BIN` if not on `PATH`). On native PowerShell, set `$env:PYTHON_BIN = (Get-Command python.exe).Source` and `$env:PYTHONUTF8 = '1'`. If `verify-baseline.py` reports a SQL hash mismatch, check Git line-ending conversion against `.gitattributes` — never edit manifest hashes.

---

## Documentation & Governance

Engineering governance, authoritative specifications (`C01`–`C09`), and AI-agent handoff protocols are maintained under `docs/`. Start at **[START-HERE.md](docs/00-governance/START-HERE.md)** for the active task record and reading order.

| Document | Purpose |
| :--- | :--- |
| [AGENTS.md](AGENTS.md) | Shared AI agent rules, branch/worktree policy, and safety invariants |
| [START-HERE.md](docs/00-governance/START-HERE.md) | Active task/handoff entry point and onboarding reading path |
| [Source of Truth](docs/00-governance/source-of-truth.md) | Authoritative `C01`–`C09` specification register & conflict-resolution rules |
| [Context Map](docs/00-governance/context-map.md) | Task-area mapping across specs, source directories, and test suites |
| [Agent Workflow](docs/00-governance/agent-workflow.md) | Standard execution, verification, review, and handoff procedure |
| [Config Register](docs/00-governance/config-register.md) | Public environment variable inventory, visibility, and code consumers |
| [Operations Runbook](docs/09-operations/runbook.md) | Detailed local setup, Windows PowerShell workflow, Redis policy, and `/health` triage |
| [Deployment Plan](docs/09-operations/deployment.md) | Environment topology, operational ownership, rollout/rollback, `R22`/`R23` plans *(draft; no deploy authorized)* |
| [Master Execution Plan](docs/07-planning/master-execution-plan.md) | Milestone roadmap (`M00`–`M14`) and product scope boundaries |
| [Latest Milestone Record (M14-01)](docs/07-planning/current-phase/M14-01.md) | Complete UX/PWA qualification, `EP-H01`, 8-gate checks, and `R32` sub-gate ledger |
| [Frontend Architecture](docs/02-architecture/frontend-architecture.md) | 25-screen App Router map, 29/29 UI components, PWA & telemetry design |
| [Backend Architecture](docs/02-architecture/backend-architecture.md) | NestJS module boundaries, auth/transactions, durable jobs, and AI Gateway |
| [DB Schema Map](docs/04-database/DB-schema-map.md) | Frozen `000`–`027` migration inventory (50 public tables, RLS, `E01` exceptions) |
| [OpenAPI Spec](docs/05-api/openapi.yaml) | Complete 85-route OpenAPI 3.0 wire contract (`81` canonical + `4` aliases) |
| [QA Plan & R32 Ledger](docs/08-testing/QA-plan.md) | Full `M01`–`M14` verification matrix and release acceptance gates |
