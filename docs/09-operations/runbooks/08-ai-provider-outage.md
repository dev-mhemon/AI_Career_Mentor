# Runbook 08 — AI Provider Outage & Failover

## 1. Purpose
Respond to elevated AI provider error rates (`>2%` warning / `>5%` critical), fallback spikes (`>5%` / `>10%`), or provider outages while protecting existing learner data reads (`PRD §7`, `C08 §19.1`).

## 2. Preconditions
- Alert fired (`AiFailureRateWarning`, `AiFailureRateCritical`, `AiFallbackRateWarning`, or `AiFallbackRateCritical`) or `EP-AD08` admin usage metrics show elevated failures.

## 3. Required Access
- Platform Administrator access (`EP-AD05` feature controls, `EP-AD08` usage view).
- Read access to `/metrics`, sanitized backend logs, and AI provider status pages.

## 4. Step-by-Step Procedure
1. **Verify Blast Radius & Existing-Data Read Safety:**
   - Query `/metrics` (`acm_ai_requests_total`, `acm_job_queue_outcomes_total`) and `EP-AD08` (`GET /api/v1/admin/usage`) to identify which `provider_key` / `model_id` / `task` is failing.
   - Confirm existing learner reads (`GET /api/v1/roadmaps`, `GET /api/v1/plans`, `GET /api/v1/progress`, `GET /api/v1/mentor/history`) remain `200 OK`.
2. **Confirm Automatic Fallback & Cooldown Behavior:**
   - `AiGatewayService` automatically cools down failing models (`AI_MODEL_COOLDOWN_BASE_MS`..`MAX_MS`) and routes to configured fallback models within the sync/async deadline.
   - Inspect provider status dashboards (Google Gemini, OpenAI, Anthropic) for upstream incidents or quota limits.
3. **Engage Feature Kill-Switch If Necessary (`EP-AD05`):**
   - If all fallback models for a workflow are failing and causing user-facing timeouts or queue saturation, disable ONLY the affected `feature_key` (`roadmap_generator`, `daily_plan`, `quiz_practice`, `ai_practice_review`, `ai_mentor`, `technology_update`) via `PATCH /api/v1/admin/features`.
   - Remember: disabling generation features preserves all existing learner reads (except `technology_update`, which is read-gated per `C01`).
4. **Prevent Queue Backlog Poisoning:**
   - Confirm failed async jobs stop at `maxAttempts = 5` / `maxAgeSeconds = 3600` (`PostgresJobQueueConsumer`) without infinite retries.
5. **Re-Enable Gradually After Upstream Recovery:**
   - Once upstream provider status returns green, re-enable affected feature flag(s) via `EP-AD05` and monitor failure/fallback rates for 15 minutes.

## 5. Verification
- `acm_ai_requests_total{status="failed"}` rate drops `< 2%` and `fallback="true"` rate drops `< 5%`.
- `GET /ready` and `GET /health` remain HTTP `200`.

## 6. Rollback / Recovery
- If failure rate spikes again after re-enabling, immediately disable the affected `feature_key` via `EP-AD05` and await upstream provider resolution.

## 7. Escalation
- **L1:** On-Call Incident Response Owner + Platform Admin.
- **L2:** Monitoring & Alerting Owner.
- **L3:** Project Owner (if switching primary approved provider or disabling production AI > 1 hour).

## 8. Evidence Requirements
- Sanitized incident timestamps, affected `provider_key`/`task`, `admin_audit_logs` entry IDs for any `EP-AD05` toggles, and post-recovery metric snapshots (zero raw user prompts/responses).
