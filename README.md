# AI Career Mentor

**Bangla-first technology career mentoring platform** designed to help developers and students move beyond tutorial hell with structured career roadmaps, verifiable skill progression, and guided mentoring.

> **Project Status:** Active Development (Phase 1 — Supabase Foundation & Gated Auth Slices). The complete MVP is specified and in progress; merge and CI success do not imply production readiness.

---

## Tech Stack & Architecture

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Frontend** | Next.js (App Router) | SSR-ready cookie-based i18n (Bangla-first), dynamic bundle splitting |
| **Backend** | NestJS (TypeScript) | Modular API; TypeORM schema sync & startup migrations are disabled |
| **Database & Auth** | Supabase (PostgreSQL + GoTrue) | Primary database and authentication provider (legacy standalone PG/TypeORM migrations retired per `D001`) |
| **Cache / Abuse Control** | Redis | Rate-limiting and auth abuse control |
| **Tooling & Governance** | Node.js, Python 3, Docker | Managed via internal foundation and alignment scripts |

---

## Prerequisites

Ensure the following tools are installed on your machine before setting up the project:

* **Node.js** `>= 24`
* **npm** `>= 10` *(keep both frontend and backend `package-lock.json` files intact)*
* **Python 3**
* **Docker Engine** (Docker Desktop or Docker Daemon running)
* **Supabase CLI** `2.121.0`

---

## Local Development Setup

All local configuration is generated automatically under the git-ignored `.local/foundation/` directory. Do not copy private configuration from other tasks or assume legacy services are running.

### 1. Install Dependencies & Verify Alignment

```bash
bash scripts/foundation/install.sh
python3 scripts/alignment/verify.py
```

### 2. Start Local Infrastructure & Backend

```bash
node scripts/foundation/local.mjs start
npm --prefix backend run build
node scripts/foundation/local.mjs backend
```

### 3. Build & Start Frontend

Open a **second terminal** in the same repository checkout and run:

```bash
node scripts/foundation/local.mjs frontend-build
node scripts/foundation/local.mjs frontend
```

### 4. Stop Local Services

```bash
node scripts/foundation/local.mjs stop
```

---

## Local Service Ports

| Service | Port | URL / Endpoint |
| :--- | :--- | :--- |
| **Frontend (Next.js)** | `3201` | `http://localhost:3201` |
| **Backend API (NestJS)** | `3200` | `http://localhost:3200` |
| **Supabase API (Kong)** | `56321` | `http://127.0.0.1:56321` |
| **PostgreSQL (Supabase)** | `56322` | `postgresql://127.0.0.1:56322` |
| **Mailpit (Local Email UI)** | `56324` | `http://127.0.0.1:56324` |

---

## Verification & Quality Checks

Run the following scripts to validate application health, baseline compliance, and database lifecycle:

```bash
# Check application health and contracts
bash scripts/foundation/check-apps.sh

# Verify repository baseline
python3 scripts/foundation/verify-baseline.py

# Fresh database lifecycle validation (destructive only to the identified disposable project)
node scripts/foundation/database-check.mjs --disposable
```

For detailed prerequisites, restart procedures, and troubleshooting, refer to the [Operations Runbook](docs/09-operations/runbook.md).

---

## Current Milestone & Delivery Status

* **Latest Merged Slice:** [M01-03 — Email Registration & Resend](docs/07-planning/current-phase/M01-03.md#post-merge-status-and-evidence-2026-10-26) (PR #9)
  * *Delivered:* `A01` / `A04` routes and synthetic test coverage.
  * *Pending / Gated:* Production email provider remains `503`-gated; live delivery, `A02`, and full session integration are not yet verified.
* **Proposed Next Slice:** [M01-04 — Email Verification Establishes Mapped Session](docs/07-planning/master-execution-plan.md#m01-04---email-verification-establishes-mapped-session) *(requires separate authorization)*.
* **Tracking Notes:** `DOC-01`/`DOC-02` and alignment records retain historical evidence. `R32` is partially executed/in progress; `R33` is optional/deferred.

---

## Governance & Documentation

Start at **[START-HERE](docs/00-governance/START-HERE.md)** for the active task and handoff context.

| Document | Purpose |
| :--- | :--- |
| [START-HERE](docs/00-governance/START-HERE.md) | Current maintenance task and handoff entry point |
| [Source of Truth](docs/00-governance/source-of-truth.md) | Authoritative source register |
| [Context Map](docs/00-governance/context-map.md) | System boundaries and domain map |
| [Agent Workflow](docs/00-governance/agent-workflow.md) | Single execution and handoff workflow |
| [AGENTS.md](AGENTS.md) | Shared AI agent rules and constraints |
| [Phase 1 Audit](docs/07-planning/phase-1-audit.md) | Dated phase audit and architecture baseline |
| [Operations Runbook](docs/09-operations/runbook.md) | Setup, validation, restart, and troubleshooting |