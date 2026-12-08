import { Injectable } from '@nestjs/common';

const HTTP_DURATION_BUCKETS_MS = [50, 100, 300, 1000, 3000, 10000] as const;
const AI_DURATION_BUCKETS_MS = [
  250, 500, 1000, 2000, 3000, 5000, 8000, 15000, 30000, 60000,
] as const;
export const MAX_TRACKED_SERIES = 500;
const UUID_SEGMENT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;
const SAFE_OPERATIONAL_ROUTES = new Set(['/health', '/ready', '/metrics']);
const SAFE_TEMPLATE_PARAM_PATTERN = /^:[a-zA-Z_][a-zA-Z0-9_]{0,31}$/;
const SAFE_STATIC_SEGMENT_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const KNOWN_API_STATIC_SEGMENTS = new Set([
  'api',
  'v1',
  'auth',
  'login',
  'logout',
  'register',
  'refresh',
  'me',
  'sync',
  'oauth',
  'session',
  'identities',
  'link',
  'contact',
  'verify',
  'email',
  'phone',
  'resend',
  'forgot-password',
  'reset-password',
  'profile',
  'preferences',
  'skills',
  'catalog',
  'career-goals',
  'goals',
  'clarify',
  'confirm',
  'confirm-level',
  'roadmaps',
  'draft',
  'lock',
  'focus',
  'archive',
  'versions',
  'revisions',
  'merges',
  'undo',
  'daily-plan',
  'today',
  'topics',
  'content',
  'complete',
  'quizzes',
  'attempts',
  'submit',
  'practice-reviews',
  'progress',
  'evidence',
  'achievements',
  'mentor',
  'conversations',
  'messages',
  'technology-updates',
  'tech-updates',
  'jobs',
  'feedback',
  'ratings',
  'reports',
  'account',
  'delete',
  'deletion-status',
  'admin',
  'users',
  'suspend',
  'unsuspend',
  'features',
  'overrides',
  'audit-logs',
  'usage',
]);

interface HistogramState {
  buckets: number[];
  sum: number;
  count: number;
}

function escapePromLabelValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) {
    return '';
  }
  return `{${entries
    .map(([k, v]) => `${k}="${escapePromLabelValue(v)}"`)
    .join(',')}}`;
}

/**
 * Normalizes an HTTP route label for Prometheus without exposing PII, tokens, or
 * unbounded user-supplied path segments (`R39-REV-004`).
 *
 * - Matched Express/Nest router templates (`matchedTemplate: true`) are validated to
 *   contain only safe static segments and `:param` placeholders.
 * - Unmatched or unrecognized paths (including emails, phone numbers, JWT-like tokens,
 *   or arbitrary user slugs) collapse to the fixed low-cardinality label `'unmatched'`.
 */
export function normalizeRouteMetricLabel(
  rawRoute: string,
  options?: { matchedTemplate?: boolean },
): string {
  const trimmed = (rawRoute || '').split('?')[0]?.split('#')[0]?.trim() || '';
  if (!trimmed || trimmed === 'unmatched' || trimmed === 'unknown') {
    return 'unmatched';
  }
  if (SAFE_OPERATIONAL_ROUTES.has(trimmed)) {
    return trimmed;
  }
  if (!trimmed.startsWith('/')) {
    return 'unmatched';
  }
  // Immediately reject any raw PII/secret/encoding indicators
  if (
    trimmed.includes('@') ||
    trimmed.includes('+') ||
    trimmed.includes('%') ||
    trimmed.includes('eyJ') ||
    trimmed.includes('.') ||
    trimmed.length > 120
  ) {
    return 'unmatched';
  }

  const rawSegments = trimmed.split('/').filter((s) => s.length > 0);
  if (rawSegments.length === 0 || rawSegments.length > 8) {
    return 'unmatched';
  }

  const normalizedSegments: string[] = [];
  for (const seg of rawSegments) {
    if (SAFE_TEMPLATE_PARAM_PATTERN.test(seg)) {
      normalizedSegments.push(seg);
      continue;
    }
    if (UUID_SEGMENT_PATTERN.test(seg)) {
      normalizedSegments.push(':id');
      continue;
    }
    if (NUMERIC_SEGMENT_PATTERN.test(seg)) {
      normalizedSegments.push(':num');
      continue;
    }
    if (options?.matchedTemplate) {
      if (!SAFE_STATIC_SEGMENT_PATTERN.test(seg)) {
        return 'unmatched';
      }
      normalizedSegments.push(seg);
      continue;
    }
    // Outside verified Express route templates, only known canonical API static segments are accepted;
    // any arbitrary slug or unknown path collapses to 'unmatched'.
    if (!KNOWN_API_STATIC_SEGMENTS.has(seg.toLowerCase())) {
      return 'unmatched';
    }
    normalizedSegments.push(seg.toLowerCase());
  }

  return `/${normalizedSegments.join('/')}`;
}

/**
 * Zero-dependency Prometheus text-format observability metrics registry (`R38-OBS-001`, `R39-REV-004`, `C08 §19.1`).
 * Never stores user IDs, emails, phones, prompts, or tokens in metric labels.
 * Note: Gauges are refreshed from authoritative PostgreSQL queries on budget evaluation,
 * reservation, settlement, and readiness probes. In multi-instance deployments, per-instance
 * gauges reflect the latest authoritative DB read performed by that replica.
 */
@Injectable()
export class MetricsService {
  private readonly startedAtMs = Date.now();
  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();
  private readonly httpDurationHistograms = new Map<string, HistogramState>();
  private readonly aiDurationHistograms = new Map<string, HistogramState>();

  private incrementCounter(
    metricName: string,
    labels: Record<string, string>,
    delta = 1,
  ): void {
    const safeDelta = Number.isFinite(delta) && delta > 0 ? delta : 0;
    if (safeDelta === 0) return;
    const key = `${metricName}${formatLabels(labels)}`;
    if (!this.counters.has(key) && this.counters.size >= MAX_TRACKED_SERIES) {
      return;
    }
    this.counters.set(key, (this.counters.get(key) ?? 0) + safeDelta);
  }

  private setGauge(
    metricName: string,
    labels: Record<string, string>,
    value: number,
  ): void {
    if (!Number.isFinite(value)) return;
    const key = `${metricName}${formatLabels(labels)}`;
    if (!this.gauges.has(key) && this.gauges.size >= MAX_TRACKED_SERIES) {
      return;
    }
    this.gauges.set(key, value);
  }

  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
    options?: { matchedTemplate?: boolean },
  ): void {
    const safeMethod = (method || 'UNKNOWN').toUpperCase().slice(0, 16);
    const safeRoute = normalizeRouteMetricLabel(route, options);
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    const safeDuration =
      Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;

    this.incrementCounter('acm_http_requests_total', {
      method: safeMethod,
      route: safeRoute,
      status_class: statusClass,
    });

    const histKey = `${safeMethod}|${safeRoute}`;
    let hist = this.httpDurationHistograms.get(histKey);
    if (!hist) {
      if (this.httpDurationHistograms.size < MAX_TRACKED_SERIES) {
        hist = {
          buckets: new Array<number>(HTTP_DURATION_BUCKETS_MS.length).fill(0),
          sum: 0,
          count: 0,
        };
        this.httpDurationHistograms.set(histKey, hist);
      }
    }
    if (hist) {
      hist.count += 1;
      hist.sum += safeDuration;
      for (let i = 0; i < HTTP_DURATION_BUCKETS_MS.length; i += 1) {
        if (safeDuration <= HTTP_DURATION_BUCKETS_MS[i]!) {
          hist.buckets[i]! += 1;
        }
      }
    }
  }

  /**
   * Records a logical AI gateway request outcome (distinct from individual provider attempts)
   * with finite sync/async latency histogram buckets (`C08 §19.1`, `R39-REV-004`).
   */
  recordAiCall(params: {
    task: string;
    status: 'succeeded' | 'failed';
    fallbackUsed: boolean;
    latencyMs: number;
    mode?: 'sync' | 'async';
    inputUnits?: number;
    outputUnits?: number;
  }): void {
    const task = (params.task || 'unknown').slice(0, 48);
    const mode = params.mode === 'async' ? 'async' : 'sync';
    const safeDuration =
      Number.isFinite(params.latencyMs) && params.latencyMs >= 0
        ? params.latencyMs
        : 0;

    this.incrementCounter('acm_ai_requests_total', {
      task,
      status: params.status,
      fallback: params.fallbackUsed ? 'true' : 'false',
    });

    if (Number.isFinite(params.latencyMs) && params.latencyMs >= 0) {
      this.incrementCounter(
        'acm_ai_latency_ms_sum',
        { task },
        params.latencyMs,
      );
      this.incrementCounter('acm_ai_latency_ms_count', { task }, 1);

      const histKey = `${mode}|${task}`;
      let hist = this.aiDurationHistograms.get(histKey);
      if (!hist && this.aiDurationHistograms.size < MAX_TRACKED_SERIES) {
        hist = {
          buckets: new Array<number>(AI_DURATION_BUCKETS_MS.length).fill(0),
          sum: 0,
          count: 0,
        };
        this.aiDurationHistograms.set(histKey, hist);
      }
      if (hist) {
        hist.count += 1;
        hist.sum += safeDuration;
        for (let i = 0; i < AI_DURATION_BUCKETS_MS.length; i += 1) {
          if (safeDuration <= AI_DURATION_BUCKETS_MS[i]!) {
            hist.buckets[i]! += 1;
          }
        }
      }
    }

    if (typeof params.inputUnits === 'number' && params.inputUnits > 0) {
      this.incrementCounter(
        'acm_ai_tokens_total',
        { task, direction: 'input' },
        params.inputUnits,
      );
    }
    if (typeof params.outputUnits === 'number' && params.outputUnits > 0) {
      this.incrementCounter(
        'acm_ai_tokens_total',
        { task, direction: 'output' },
        params.outputUnits,
      );
    }
  }

  /**
   * Records an individual AI provider attempt (separate from logical request counts)
   * plus schema validation failures (`C08 §19.1`, `R39-REV-004`).
   */
  recordAiProviderAttempt(params: {
    task: string;
    provider: string;
    outcome:
      | 'succeeded'
      | 'validation_failed'
      | 'timeout'
      | 'provider_error'
      | 'budget_exhausted'
      | 'policy_rejected'
      | 'duplicate_blocked';
  }): void {
    const task = (params.task || 'unknown').slice(0, 48);
    const provider = (params.provider || 'unknown').slice(0, 32);
    this.incrementCounter('acm_ai_provider_attempts_total', {
      task,
      provider,
      outcome: params.outcome,
    });
    if (params.outcome === 'validation_failed') {
      this.incrementCounter('acm_ai_validation_failures_total', {
        task,
        provider,
      });
    }
  }

  recordAiUnknownPricingEvent(
    task: string,
    action: 'blocked' | 'recorded',
  ): void {
    this.incrementCounter('acm_ai_unknown_pricing_events_total', {
      task: (task || 'unknown').slice(0, 48),
      action,
    });
  }

  recordAiBillingPersistenceFailure(stage: string): void {
    this.incrementCounter('acm_ai_billing_persistence_failures_total', {
      stage: (stage || 'unknown').slice(0, 32),
    });
  }

  /**
   * Records a financial reservation overrun (`actual_usd > reserved_usd`) so operators receive
   * an immediate critical alert and reconciliation audit trail without capping verified cost (`R39-REV-001`).
   */
  recordAiBudgetOverrun(
    task: string,
    provider: string,
    overrunUsd: number,
  ): void {
    const safeTask = (task || 'unknown').slice(0, 48);
    const safeProvider = (provider || 'unknown').slice(0, 32);
    this.incrementCounter('acm_ai_budget_reservation_overruns_total', {
      task: safeTask,
      provider: safeProvider,
    });
    if (Number.isFinite(overrunUsd) && overrunUsd > 0) {
      this.incrementCounter(
        'acm_ai_budget_reservation_overrun_usd_total',
        { task: safeTask, provider: safeProvider },
        Number(overrunUsd.toFixed(8)),
      );
    }
  }

  /**
   * Records durable budget reservation reconciliation transitions (e.g., expired `in_flight -> billing_unknown`,
   * missing/partial/invalid usage metadata, unknown pricing) (`R39-REV-001`, `R39-REV-011`).
   */
  recordAiBudgetReconciliation(reason: string, count = 1): void {
    const safeCount =
      Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
    if (safeCount === 0) return;
    this.incrementCounter(
      'acm_ai_budget_reconciliations_total',
      { reason: (reason || 'unknown').slice(0, 48) },
      safeCount,
    );
  }

  setDailyCostBurnUsd(costUsd: number): void {
    if (Number.isFinite(costUsd) && costUsd >= 0) {
      this.setGauge(
        'acm_ai_daily_cost_burn_usd',
        {},
        Number(costUsd.toFixed(8)),
      );
    }
  }

  /**
   * Sets configured daily USD budget ceiling gauge (`C08 §19.1`, `R39-REV-004`).
   * Unconfigured ceilings emit `0` (while `acm_ai_daily_budget_configured` emits `0`)
   * so PromQL utilization expressions guard on `acm_ai_daily_budget_ceiling_usd > 0`.
   */
  setDailyBudgetCeilingUsd(ceilingUsd: number | null): void {
    if (
      typeof ceilingUsd === 'number' &&
      Number.isFinite(ceilingUsd) &&
      ceilingUsd > 0
    ) {
      this.setGauge(
        'acm_ai_daily_budget_ceiling_usd',
        {},
        Number(ceilingUsd.toFixed(8)),
      );
      this.setDailyBudgetConfigured(true);
    } else {
      this.setGauge('acm_ai_daily_budget_ceiling_usd', {}, 0);
      this.setDailyBudgetConfigured(false);
    }
  }

  /**
   * Exposes pending/in-flight/billing_unknown reserved USD on the authenticated operational
   * `/metrics` surface without altering frozen C05 `UsageSummaryDTO` (`R39-REV-006`).
   */
  setPendingReservedUsd(reservedUsd: number): void {
    if (Number.isFinite(reservedUsd) && reservedUsd >= 0) {
      this.setGauge(
        'acm_ai_pending_reserved_usd',
        {},
        Number(reservedUsd.toFixed(8)),
      );
    }
  }

  /**
   * Exposes daily unknown-pricing generation count on the authenticated operational
   * `/metrics` surface without altering frozen C05 `UsageSummaryDTO` (`R39-REV-006`).
   */
  setUnknownPricingGenerations(count: number): void {
    if (Number.isFinite(count) && count >= 0) {
      this.setGauge(
        'acm_ai_unknown_pricing_generations',
        {},
        Math.trunc(count),
      );
    }
  }

  setQueueDepthPending(depth: number): void {
    if (Number.isFinite(depth) && depth >= 0) {
      this.setGauge('acm_ai_queue_depth_pending', {}, Math.trunc(depth));
    }
  }

  recordJobOutcome(kind: string, outcome: string): void {
    this.incrementCounter('acm_job_queue_outcomes_total', {
      kind: (kind || 'unknown').slice(0, 48),
      outcome: (outcome || 'unknown').slice(0, 32),
    });
  }

  recordRetentionPurge(status: string, purgeLagMs?: number): void {
    this.incrementCounter('acm_maintenance_runs_total', {
      job: 'retention_purge',
      status: (status || 'unknown').slice(0, 32),
    });
    if (typeof purgeLagMs === 'number' && Number.isFinite(purgeLagMs)) {
      this.setGauge(
        'acm_retention_purge_lag_seconds',
        {},
        Math.max(0, Math.round(purgeLagMs / 1000)),
      );
    }
  }

  setDependencyReady(dependency: string, ready: boolean): void {
    this.setGauge(
      'acm_dependency_ready',
      { dependency: (dependency || 'unknown').slice(0, 32) },
      ready ? 1 : 0,
    );
  }

  setDailyBudgetConfigured(configured: boolean): void {
    this.setGauge('acm_ai_daily_budget_configured', {}, configured ? 1 : 0);
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# HELP acm_process_uptime_seconds Process uptime in seconds.',
      '# TYPE acm_process_uptime_seconds gauge',
      `acm_process_uptime_seconds ${((Date.now() - this.startedAtMs) / 1000).toFixed(3)}`,
    ];

    if (this.counters.size > 0) {
      lines.push(
        '# TYPE acm_http_requests_total counter',
        '# TYPE acm_ai_requests_total counter',
        '# TYPE acm_ai_provider_attempts_total counter',
        '# TYPE acm_ai_validation_failures_total counter',
        '# TYPE acm_ai_unknown_pricing_events_total counter',
        '# TYPE acm_ai_billing_persistence_failures_total counter',
        '# TYPE acm_ai_budget_reservation_overruns_total counter',
        '# TYPE acm_ai_budget_reservation_overrun_usd_total counter',
        '# TYPE acm_ai_budget_reconciliations_total counter',
        '# TYPE acm_ai_tokens_total counter',
        '# TYPE acm_job_queue_outcomes_total counter',
        '# TYPE acm_maintenance_runs_total counter',
      );
      for (const [series, value] of Array.from(this.counters.entries()).sort(
        ([a], [b]) => a.localeCompare(b),
      )) {
        lines.push(`${series} ${value}`);
      }
    }

    if (this.httpDurationHistograms.size > 0) {
      lines.push(
        '# HELP acm_http_request_duration_ms HTTP request duration in milliseconds.',
        '# TYPE acm_http_request_duration_ms histogram',
      );
      for (const [histKey, state] of Array.from(
        this.httpDurationHistograms.entries(),
      ).sort(([a], [b]) => a.localeCompare(b))) {
        const sep = histKey.indexOf('|');
        const method = histKey.slice(0, sep);
        const route = histKey.slice(sep + 1);
        for (let i = 0; i < HTTP_DURATION_BUCKETS_MS.length; i += 1) {
          lines.push(
            `acm_http_request_duration_ms_bucket${formatLabels({
              method,
              route,
              le: String(HTTP_DURATION_BUCKETS_MS[i]!),
            })} ${state.buckets[i]!}`,
          );
        }
        lines.push(
          `acm_http_request_duration_ms_bucket${formatLabels({
            method,
            route,
            le: '+Inf',
          })} ${state.count}`,
        );
        lines.push(
          `acm_http_request_duration_ms_sum${formatLabels({ method, route })} ${state.sum.toFixed(3)}`,
        );
        lines.push(
          `acm_http_request_duration_ms_count${formatLabels({ method, route })} ${state.count}`,
        );
      }
    }

    if (this.aiDurationHistograms.size > 0) {
      lines.push(
        '# HELP acm_ai_request_duration_ms AI logical request latency in milliseconds by execution mode and task.',
        '# TYPE acm_ai_request_duration_ms histogram',
      );
      for (const [histKey, state] of Array.from(
        this.aiDurationHistograms.entries(),
      ).sort(([a], [b]) => a.localeCompare(b))) {
        const sep = histKey.indexOf('|');
        const mode = histKey.slice(0, sep);
        const task = histKey.slice(sep + 1);
        for (let i = 0; i < AI_DURATION_BUCKETS_MS.length; i += 1) {
          lines.push(
            `acm_ai_request_duration_ms_bucket${formatLabels({
              mode,
              task,
              le: String(AI_DURATION_BUCKETS_MS[i]!),
            })} ${state.buckets[i]!}`,
          );
        }
        lines.push(
          `acm_ai_request_duration_ms_bucket${formatLabels({
            mode,
            task,
            le: '+Inf',
          })} ${state.count}`,
        );
        lines.push(
          `acm_ai_request_duration_ms_sum${formatLabels({ mode, task })} ${state.sum.toFixed(3)}`,
        );
        lines.push(
          `acm_ai_request_duration_ms_count${formatLabels({ mode, task })} ${state.count}`,
        );
      }
    }

    if (this.gauges.size > 0) {
      lines.push(
        '# TYPE acm_dependency_ready gauge',
        '# TYPE acm_retention_purge_lag_seconds gauge',
        '# TYPE acm_ai_daily_budget_configured gauge',
        '# TYPE acm_ai_daily_budget_ceiling_usd gauge',
        '# TYPE acm_ai_daily_cost_burn_usd gauge',
        '# TYPE acm_ai_pending_reserved_usd gauge',
        '# TYPE acm_ai_unknown_pricing_generations gauge',
        '# TYPE acm_ai_queue_depth_pending gauge',
      );
      for (const [series, value] of Array.from(this.gauges.entries()).sort(
        ([a], [b]) => a.localeCompare(b),
      )) {
        lines.push(`${series} ${value}`);
      }
    }

    return `${lines.join('\n')}\n`;
  }
}
