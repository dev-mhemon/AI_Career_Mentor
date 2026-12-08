# Runbook 14 — Worker & Scheduler Failure Recovery

## 1. Purpose
Restore durable async AI job processing (`PostgresJobQueueConsumer` + `JobReaperService`) and hourly `R25` technology update scheduling (`TechnologyUpdateSchedulerService`) after stalls, lease expiries, or queue backlogs.

## 2. Preconditions
- Alert `DependencyQueueNotReady` fired, `GET /health` or `GET /ready` reports `checks.queue === "error"`, or `public.ai_requests` queued/preparing depth grows unexpectedly.

## 3. Required Access
- Deployment orchestrator access and read-only SQL access to `public.ai_requests` and `pg_locks`.

## 4. Step-by-Step Procedure
1. **Inspect Queue & Lease State:**
   ```sql
   SELECT status, job_kind, count(*),
          min(created_at) AS oldest_created,
          min(locked_at) AS oldest_locked
     FROM public.ai_requests
    WHERE is_async = true
      AND status IN ('queued', 'preparing')
    GROUP BY 1, 2
    ORDER BY 1, 2;
   ```
2. **Verify Worker Liveness (`GET /ready`):**
   - If `checks.queue === "error"` while `checks.database === "ok"`, inspect backend logs for `JOB_QUEUE_POLL_ERROR` or unexpected consumer shutdown (`stoppedExplicitly` / unhandled error).
   - Restart unhealthy worker replica cleanly ([Runbook 02](02-service-shutdown.md) -> [Runbook 01](01-service-startup.md)).
3. **Verify `JobReaperService` Recovery:**
   - `JobReaperService` sweeps every 30s to reclaim `preparing` jobs whose `locked_at` exceeds `JOB_LEASE_SECONDS` (`120s`) and mark expired jobs (`> 3600s` or `attempt_count >= 5`) terminal `failed` with `input_payload = NULL`.
   - Confirm stalled `preparing` rows decrease within 2–3 minutes after healthy replicas are running.
4. **Verify `R25` Technology Update Scheduler:**
   - Check `GET /ready` -> `operational.tech_update_scheduler_enabled`.
   - Confirm `TECH_UPDATE_DIRECT_DATABASE_URL` (or `DATABASE_DIRECT_URL`) is reachable and pinned session count stays `<= TECH_UPDATE_CONCURRENCY` (max `2` per replica).
   - Check `pg_locks WHERE locktype = 'advisory'` for orphaned locks if a previous replica crashed hard.
5. **Check Upstream AI Cause:**
   - If jobs are claiming cleanly but failing at AI generation or budget checks, branch to [Runbook 08](08-ai-provider-outage.md) or [Runbook 09](09-ai-budget-exhaustion.md).

## 5. Verification
- `GET /health` and `GET /ready` return HTTP `200` (`checks.queue === "ok"`).
- Queued async jobs transition `queued -> preparing -> succeeded` within C08 SLOs (`P95 < 45s`).
- Zero orphaned advisory locks in `pg_locks`.

## 6. Rollback / Recovery
- If a bad release introduced handler crashes, immediately roll back backend image to the last known good SHA ([deployment.md](../deployment.md) §3.3).

## 7. Escalation
- **L1:** On-Call Incident Response Owner.
- **L2:** Destination Infrastructure Owner / Database & Cloud Access Owner.
- **L3:** Project Owner (if disabling async generation features via `EP-AD05` is needed).

## 8. Evidence Requirements
- Queue depth/age query snapshots before and after recovery, replica restart timestamps, and `/ready` HTTP `200` verification.
