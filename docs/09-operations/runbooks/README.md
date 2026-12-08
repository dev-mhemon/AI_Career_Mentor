# Operational Runbooks Index (`R38-GOV-002`)

Canonical operational procedures for AI Career Mentor. Every runbook follows the 8-part standard (**Purpose, Preconditions, Required access, Step-by-step procedure, Verification, Rollback/recovery, Escalation, Evidence requirements**) and aligns with [deployment.md](../deployment.md), [runbook.md](../runbook.md), [config-register.md](../../00-governance/config-register.md), and [prometheus-alerts.yml](../../../ops/monitoring/prometheus-alerts.yml).

| # | Runbook | Primary Scope |
|---|---|---|
| 01 | [01-service-startup.md](01-service-startup.md) | Ordered startup of PostgreSQL, Redis, backend API/worker, and frontend |
| 02 | [02-service-shutdown.md](02-service-shutdown.md) | Graceful SIGTERM drain of HTTP, job worker, and schedulers |
| 03 | [03-database-backup.md](03-database-backup.md) | Automated backups, WAL archiving, and logical snapshot verification |
| 04 | [04-pitr-recovery.md](04-pitr-recovery.md) | `R23` Point-in-Time Recovery (`RPO < 5m`, `RTO < 30m`) and read-only catalog checks |
| 05 | [05-migration-deployment.md](05-migration-deployment.md) | Forward-only SQL migration rollout, `CONCURRENTLY` index policy, and budget preflight |
| 06 | [06-migration-failure-and-db-recovery.md](06-migration-failure-and-db-recovery.md) | Failed migration triage, lock recovery, and database unavailability response |
| 07 | [07-redis-outage-recovery.md](07-redis-outage-recovery.md) | `R14` idempotency loss-epoch traffic fence, recovery acknowledgement, and `R31` abuse control recovery |
| 08 | [08-ai-provider-outage.md](08-ai-provider-outage.md) | Multi-provider fallback monitoring, cooldown triage, and `EP-AD05` feature kill-switch |
| 09 | [09-ai-budget-exhaustion.md](09-ai-budget-exhaustion.md) | `ai_budget.daily_usd_ceiling` fail-closed throttling, out-of-band seeding, and spend investigation |
| 10 | [10-authentication-abuse-incident.md](10-authentication-abuse-incident.md) | OTP/login brute-force mitigation, session revocation, and `R31` rate-limit response |
| 11 | [11-security-incident-response.md](11-security-incident-response.md) | Containment, privilege revocation, forensic log preservation, and notification |
| 12 | [12-secret-rotation.md](12-secret-rotation.md) | Zero-leak rotation for HMAC, receipt, encryption, Redis, Supabase, and admin secrets |
| 13 | [13-user-data-deletion.md](13-user-data-deletion.md) | `R08`/`R09` retention purge lag recovery and `R35` OAuth provider cleanup outbox |
| 14 | [14-worker-failure-recovery.md](14-worker-failure-recovery.md) | `PostgresJobQueueConsumer`, `JobReaperService`, and `R25` scheduler recovery |
| 15 | [15-monitoring-and-alert-escalation.md](15-monitoring-and-alert-escalation.md) | `/health`, `/ready`, `/metrics`, Prometheus alert triage, and escalation matrix |
