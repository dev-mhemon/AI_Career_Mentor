# R39 — Performance & Capacity Qualification Evidence (`R38-PERF-001`)

**Date:** `2026-12-07`  
**Engine:** CI-pinned `supabase/postgres@sha256:b15d862126dd2dac02da524696ccfde2dcce2ceaee0a58973b2727befe492706` (`PostgreSQL 17.11.0.004`, disposable loopback container)  
**Migrations Applied:** `000`–`030` (`30` migrations, including `C06 §20` autovacuum & `idle_in_transaction_session_timeout = '60s'`)  
**Active Harness:** `scripts/db/perf/seed_volume_realistic.sql`, `scripts/db/perf/explain_checks_r39.sql`, `scripts/db/perf/run-r22-local.sh`  
**Frozen Baseline Preserved:** `planning/reviewed-baseline/scripts/db/perf/*` untouched (`verify-baseline.py` exit `0`).  
**Raw Evidence Log:** `E:\AI_Career_Mentor-r39-review-bundle\evidence\wave6-r22-perf.log`

## 1. Realistic R22 Dataset Profile (`120 MB` DB, `9s` Seed Duration)

| Table | Target / Verified Row Count | Total Table + Index Size | Notes |
|---|---:|---:|---|
| `public.users` | `100` | `200 kB` | Exact C06 R22 cohort |
| `public.roadmaps` | `300` | `224 kB` | 3 roadmaps per user |
| `public.roadmap_items` | `12,000` | `5,512 kB` | 40 items per roadmap |
| `public.daily_plan_items` | `60,000` | `20 MB` | 200 days per roadmap (50% completed / 50% pending) |
| `public.messages` | `210,000` | `55 MB` | 2,100 messages per user |
| `public.ai_requests` | `100,000` | `25 MB` | 1,000 queued async + 99,000 succeeded sync |
| `public.skill_progress` | `5,000` | `1,368 kB` | **Realistic 4-state distribution:** `not_started=2,000`, `learning=1,000`, `practicing=1,000`, `proficient=1,000` |

## 2. Cold & Warm `EXPLAIN (ANALYZE, FORMAT JSON)` Results — **9/9 PASS (Both Passes)**

Cold pass ran immediately after `docker restart` of PostgreSQL (empty `shared_buffers`); warm pass ran immediately afterward.

| # | C06/C07 Query Assertion | Latency Budget | Cold Pass (ms) | Warm Pass (ms) | Verified Index Used | Result |
|---:|---|---:|---:|---:|---|---|
| 1 | Active roadmaps | `<= 5 ms` | `0.073 ms` | `0.083 ms` | `idx_roadmaps_user_status` | **PASS** |
| 2 | Roadmap items of current version | `<= 5 ms` | `0.290 ms` | `0.268 ms` | `uq_roadmap_items_` | **PASS** |
| 3 | Today next incomplete day | `<= 5 ms` | `0.060 ms` | `0.096 ms` | `idx_daily_plan_items_open` | **PASS** |
| 4 | **Progress by state (`R38-PERF-001` fix)** | `<= 10 ms` | **`0.045 ms`** | **`0.041 ms`** | **`idx_skill_progress_user_state`** | **PASS** |
| 5 | Message history page (keyset 20) | `<= 10 ms` | `0.180 ms` | `0.177 ms` | `idx_messages_conversation_created` | **PASS** |
| 6 | Job polling (`EP-J01`) | `<= 5 ms` | `0.157 ms` | `0.101 ms` | `idx_ai_requests_` | **PASS** |
| 7 | Worker queue claim (`SKIP LOCKED`) | `<= 5 ms` | `1.009 ms` | `0.725 ms` | `idx_ai_requests_queue` | **PASS** |
| 8 | Usage by feature (30 days) | `<= 300 ms` | `44.218 ms` | `58.848 ms` | Aggregate scan | **PASS** |
| 9 | Admin usage summary (`EP-AD08`) | `<= 1,000 ms` | `404.354 ms` | `355.860 ms` | `private.admin_usage_summary` | **PASS** |

- **Container Resource Snapshot:** `cpu=0.06%`, `mem=169.3 MiB / 7.673 GiB`; active connections `1` + idle `1`; zero lock contention (`AccessShareLock=1`, `ExclusiveLock=1` self-session).

## 3. 100-VU `k6` Load Qualification Scope (Honest Boundary)

- Created reproducible 100-VU load script [scripts/db/perf/k6-load-test.js](../../../scripts/db/perf/k6-load-test.js) enforcing C05 thresholds (`http_req_failed < 1%`, `/health` & `/ready` `P95 < 300ms`, authenticated `/api/v1/profile` `P95 < 1000ms`, zero paid AI spend).
- **Local Execution Status:** `NOT EXECUTED` — `k6` binary is not installed on this local Windows workstation, and per R39 qualification rules, production capacity certification (`R32-CAPACITY`) requires executing `k6-load-test.js` against a funded production-parity staging deployment with live PgBouncer connection-ceiling monitoring (`R40`). R39 therefore honestly marks `R38-PERF-001` as **`PARTIALLY_REMEDIATED`** (local R22 DB benchmark 9/9 PASS + k6 script authored; staging 100-VU execution pending `R40`).
