# Runbook 15 — Monitoring, Telemetry & Alert Escalation

## 1. Purpose
Operate application health/readiness probes, Prometheus metrics scraping, alert rule evaluation (`ops/monitoring/prometheus-alerts.yml`), and incident escalation tiers (`C08 §19.1`, `R38-OBS-001`).

## 2. Preconditions
- Backend exposes unversioned `/health`, `/ready`, and `/metrics`.
- `METRICS_AUTH_TOKEN` provisioned in both backend secret store and Prometheus scrape config (production).
- `ops/monitoring/prometheus-alerts.yml` loaded into Prometheus/Alertmanager in staging/production (note: live receiver delivery is validated in funded staging `R40`).

## 3. Required Access
- Monitoring & Alerting Owner (Prometheus/Alertmanager/Grafana or hosted telemetry read/write) and On-Call Incident Response Owner.

## 4. Step-by-Step Procedure
1. **Probe Configuration Standard:**
   - **Liveness / Load Balancer Health (`EP-H01`):** `GET /health`, interval `10–15s`, timeout `3s`, healthy = `200`.
   - **Deep Readiness Gate:** `GET /ready`, interval `15s`, timeout `3s`, healthy = `200` (checks DB, queue, Redis, plus non-secret `operational` flags).
   - **Metrics Scrape:** `GET /metrics` with `Authorization: Bearer <METRICS_AUTH_TOKEN>`, interval `15–30s`.
2. **Correlation Tracing (`X-Request-Id` & `traceparent`):**
   - Every HTTP response emits `X-Request-Id` (preserving valid client UUIDs or generating UUID v4) and propagates W3C `traceparent`.
   - Sync and async `public.ai_requests.http_request_id` correlate directly to API request logs without logging raw prompts or PII.
3. **Alert Triage & Runbook Routing:**
   - `DependencyDatabaseNotReady` -> [Runbook 06](06-migration-failure-and-db-recovery.md)
   - `DependencyQueueNotReady` -> [Runbook 14](14-worker-failure-recovery.md)
   - `DependencyRedisNotReady` -> [Runbook 07](07-redis-outage-recovery.md)
   - `AiFailureRate*` / `AiFallbackRate*` -> [Runbook 08](08-ai-provider-outage.md)
   - `AiDailyBudgetCeilingUnconfigured` -> [Runbook 09](09-ai-budget-exhaustion.md)
   - `RetentionPurgeLagExceeded24h` -> [Runbook 13](13-user-data-deletion.md)
   - `AuthRateLimitingSpike` -> [Runbook 10](10-authentication-abuse-incident.md)
4. **Escalation Matrix:**
   - **SEV-1 (Full Outage / Security Incident / Data Loss Risk):** Acknowledge `<= 10 min`; page On-Call + Infrastructure/DB Owner + Project Owner immediately.
   - **SEV-2 (Degraded AI / Redis Partial / Retention Lag > 24h):** Acknowledge `<= 30 min`; assign On-Call + domain owner; escalate to Project Owner if unresolved after 2 hours.
   - **SEV-3 (Warning Thresholds: AI Failure 2–5%, Fallback 5–10%):** Triage next business window (`<= 4h`); verify no trend toward SEV-2.

## 5. Verification
- Prometheus target status for backend `/metrics` is `UP`.
- `promtool check rules ops/monitoring/prometheus-alerts.yml` passes cleanly.
- Synthetic test alert reaches configured staging Alertmanager receiver (verified in `R40`).

## 6. Rollback / Recovery
- If a noisy alert rule causes alert fatigue, tune `for:` duration only via reviewed PR (never silence critical DB/Redis/retention/security alerts permanently).

## 7. Escalation
- **L1:** Monitoring & Alerting Owner.
- **L2:** On-Call Incident Response Owner.
- **L3:** Project Owner.

## 8. Evidence Requirements
- Prometheus scrape health screenshot/status, Alertmanager test delivery log (in `R40`), and monthly alert review record.
