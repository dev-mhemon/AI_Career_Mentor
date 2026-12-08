# Runbook 02 — Graceful Service Shutdown

## 1. Purpose
Stop backend API/worker and frontend instances cleanly without corrupting in-flight HTTP requests, async AI job commits, advisory locks, or database connections.

## 2. Preconditions
- Maintenance window or rolling deployment/drain event authorized.
- Orchestrator termination grace period configured `>= 30s` (exceeding backend `JOB_SHUTDOWN_DRAIN_MS` default `10s` and HTTP keep-alive drain).

## 3. Required Access
- Deployment orchestrator access to drain/stop replicas and modify ingress weights.

## 4. Step-by-Step Procedure
1. **Remove From Load Balancer:** Drain ingress traffic away from target frontend and backend instances (wait `>= 10s` for in-flight HTTP keep-alive connections to complete).
2. **Send `SIGTERM` to Backend Process:** NestJS shutdown hooks (`app.enableShutdownHooks()`) trigger in order:
   - `PostgresJobQueueConsumer.beforeApplicationShutdown()` stops polling immediately (`isReady() === false` -> `/health` & `/ready` return `503`), awaits in-flight jobs up to `JOB_SHUTDOWN_DRAIN_MS` (default `10,000ms`), and aborts any remaining `AbortController`s cleanly.
   - `MaintenanceSchedulerService.beforeApplicationShutdown()` clears timers, aborts active retention loops, awaits lock release (`pg_advisory_unlock`), and closes any direct `DataSource`.
   - `TechnologyUpdateSchedulerService.onModuleDestroy()` clears hourly timer, bounds active sweep drain to `10s`, and closes direct `DataSource`.
   - `RedisThrottlerStorage.onModuleDestroy()`, `AuthAbuseControl`, and `IdempotencyService` close Redis sockets cleanly.
   - TypeORM closes pooled PostgreSQL connections.
3. **Send `SIGTERM` to Frontend Process:** Wait for clean exit `0`.
4. **Confirm Process Exit:** Verify exit code `0` and zero lingering processes before terminating container/VM.

## 5. Verification
- Backend logs show clean lifecycle completion with no unhandled rejections.
- `pg_stat_activity` shows zero orphaned sessions or held session advisory locks (`pg_locks WHERE locktype = 'advisory'`) from stopped instances.
- Any aborted in-flight `public.ai_requests` rows in `'preparing'` will be reclaimed safely by `JobReaperService` on surviving replicas once their 120s lease expires.

## 6. Rollback / Recovery
- If a process hangs past grace timeout and receives `SIGKILL`, inspect `pg_locks` on PostgreSQL (dropped TCP sockets automatically release session advisory locks) and allow `JobReaperService` (every 30s) to recover expired `preparing` jobs.
- To restore service, follow [Runbook 01](01-service-startup.md).

## 7. Escalation
- Escalate to On-Call Incident Response Owner if processes consistently require `SIGKILL` or leave stuck database locks.

## 8. Evidence Requirements
- Record UTC drain start, `SIGTERM` timestamp, clean exit code, and `pg_locks` verification if maintenance involved schema/Redis work.
