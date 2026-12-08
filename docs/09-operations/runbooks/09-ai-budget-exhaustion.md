# Runbook 09 — AI Budget Exhaustion & Ceiling Configuration

## 1. Purpose
Handle fail-closed `503 AI_BUDGET_EXHAUSTED` throttling caused either by unconfigured `ai_budget.daily_usd_ceiling` or by reaching 80% warning / 100% critical daily/monthly spend limits (`C08 §15`, `R38-AI-001`).

## 2. Preconditions
- `GET /ready` reports `operational.daily_budget_configured: false`, alert `AiDailyBudgetCeilingUnconfigured` fires, OR background generation requests return `503 AI_BUDGET_EXHAUSTED`.
- **Policy Invariant (`C08 §15`):** Interactive `mentor_chat` and `practice_review` remain exempt from global background budget throttling; existing data reads remain accessible.

## 3. Required Access
- Project Owner written approval for any USD spending ceiling change.
- Database & Cloud Access Owner (`DATABASE_DIRECT_URL`) to update `public.system_configurations`.
- Platform Admin (`EP-AD08` usage review, `EP-AD05` emergency kill-switch).

## 4. Step-by-Step Procedure
1. **Determine Cause (Unconfigured vs Genuine Spend Cap):**
   ```sql
   SELECT config_key, config_value, updated_at
     FROM public.system_configurations
    WHERE config_key IN ('ai_budget.daily_usd_ceiling', 'ai_budget.monthly_usd_ceiling');

   SELECT date_trunc('day', created_at AT TIME ZONE 'UTC') AS utc_day,
          task,
          count(*) AS requests,
          sum(COALESCE(cost_usd, 0)) AS total_usd
     FROM public.ai_requests
    WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
    GROUP BY 1, 2
    ORDER BY total_usd DESC;
   ```
   - Also check `public.ai_generations` for any rows with `pricing_known = false` or high retry counts (`validation_status = 'failed'`).
2. **Case A — Unconfigured Ceiling (First Deployment):**
   - Obtain written Project Owner USD ceiling value (NEVER invent a limit).
   - Seed out-of-band using [supabase/seeds/ai_budget_ceiling.example.sql](../../../supabase/seeds/ai_budget_ceiling.example.sql):
     ```sql
     SET app.ai_daily_usd_ceiling = '<OWNER_APPROVED_USD>';
     \i supabase/seeds/ai_budget_ceiling.example.sql
     RESET app.ai_daily_usd_ceiling;
     ```
3. **Case B — Genuine Spend Spike / Exhaustion (100% Reached):**
   - Identify whether traffic is legitimate growth or abuse/retry loop (`ai_requests` grouped by `task`, `status`, and per-user counts — never inspect raw chat text).
   - If an abuse or retry loop is found: engage `EP-AD05` kill-switch for the runaway feature or suspend abusive user(s) via `EP-AD03`.
   - If legitimate demand: request Project Owner written approval before raising `ai_budget.daily_usd_ceiling` (or wait until UTC midnight reset).

## 5. Verification
- `GET /ready` reports `operational.daily_budget_configured: true`.
- `GET /metrics` reports `acm_ai_daily_budget_configured 1`.
- Authorized background generation test succeeds without `AI_BUDGET_EXHAUSTED`.

## 6. Rollback / Recovery
- If spend accelerates unexpectedly after raising the ceiling, immediately revert `ai_budget.daily_usd_ceiling` to the prior approved value or disable non-essential generation features via `EP-AD05`.

## 7. Escalation
- **L1:** On-Call Incident Response Owner.
- **L2:** Database & Cloud Access Owner.
- **L3:** Project Owner (sole authority for USD spending ceilings).

## 8. Evidence Requirements
- Owner approval reference, SQL execution timestamp, non-PII daily spend breakdown by task, and post-change `/ready` output.
