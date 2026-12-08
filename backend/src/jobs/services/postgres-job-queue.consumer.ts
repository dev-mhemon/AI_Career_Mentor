import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
  BeforeApplicationShutdown,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseService } from '../../auth/services/database.service.js';
import { readJobWorkerConfiguration } from '../../config.js';
import { MetricsService } from '../../observability/metrics.service.js';
import type { JobKind } from '../dto/job-status.dto.js';
import type { JobQueryExecutor } from './job-producer.service.js';
import { computeRetryBackoffSeconds } from './job-reaper.service.js';

/** Injection token allowing deterministic jitter RNG injection in tests. */
export const JOB_QUEUE_RANDOM = Symbol('JOB_QUEUE_RANDOM');

/** Injection token allowing custom worker identity override in tests. */
export const JOB_WORKER_ID = Symbol('JOB_WORKER_ID');

/** Attempt fence `(request_id, locked_by, attempt_count)` per `R13`. */
export interface JobAttemptFence {
  requestId: string;
  lockedBy: string;
  attemptCount: number;
}

/** Claimed row returned by `FOR UPDATE SKIP LOCKED` on `public.ai_requests`. */
export interface ClaimedJobRow {
  id: string;
  user_id: string;
  task: string;
  feature_key: string | null;
  job_kind: string;
  status: string;
  attempt_count: number;
  locked_by: string;
  locked_at: Date | string;
  created_at: Date | string;
  language: string | null;
  subject_type: string | null;
  subject_id: string | null;
  idempotency_key: string | null;
  input_payload: Record<string, unknown> | null;
}

/** Execution payload produced outside DB transactions prior to the atomic commit gate. */
export interface JobExecutionResult {
  resultType: string;
  resultId: string;
  providerKey: string;
  modelId: string;
  promptVersionId: string;
  outputSchemaId: string;
  fallbackUsed: boolean;
  language: 'bn' | 'en' | 'mixed' | null;
  inputUnits: number;
  outputUnits: number;
  latencyMs: number;
  outputHash?: string;
  output: unknown;
  /**
   * When true, the handler reused an already-approved shared artifact without invoking an AI provider,
   * so the commit gate skips inserting a synthetic `public.ai_generations` row.
   */
  skipAiGeneration?: boolean;
  /** Optional explicit pricing-known flag from AI Gateway (`R39-REV-001`). */
  pricingKnown?: boolean;
  /** Canonical provider-attempt identity shared with `private.ai_budget_reservations` (`R39-REV-001`, `R39-REV-011`). */
  attemptKey?: string;
  /** Optional optimistic topic revision stamp carried from `execute` to `persistArtifact`. */
  topicRevision?: string;
}

/** Commit-gate context supplied to `JobHandler.persistArtifact` inside the R13 atomic transaction. */
export interface JobCommitContext {
  /** Inserted `public.ai_generations.id` when an AI generation ran, or `null` when skipped/reused. */
  aiGenerationId: string | null;
}

/** Domain callback interface executed by `PostgresJobQueueConsumer`. */
export interface JobHandler {
  /** Runs external/AI generation outside DB transactions; must respect `signal`. */
  execute(job: ClaimedJobRow, signal: AbortSignal): Promise<JobExecutionResult>;

  /** Verifies `expected_refs` inside the commit-gate transaction (`STALE_JOB_INPUT` on drift). */
  verifyExpectedRefs?(
    tx: JobQueryExecutor,
    job: ClaimedJobRow,
  ): Promise<{ ok: boolean; reason?: string }>;

  /** Atomically persists domain artifacts inside the same commit-gate transaction. */
  persistArtifact(
    tx: JobQueryExecutor,
    job: ClaimedJobRow,
    result: JobExecutionResult,
    context?: JobCommitContext,
  ): Promise<{ resultType?: string; resultId?: string } | void>;

  /**
   * Optional callback invoked inside the fenced terminal-failure transaction whenever
   * a job transitions to terminal `failed` (`retryable = false`).
   */
  onTerminalFailure?(
    tx: JobQueryExecutor,
    job: ClaimedJobRow,
    errorCode: string,
  ): Promise<void>;
}

/** Alias exported for multi-module job handler registration. */
export type JobQueueHandler = JobHandler;

export type JobProcessOutcome =
  | {
      outcome: 'succeeded';
      jobId: string;
      resultType: string;
      resultId: string;
    }
  | { outcome: 'fence_lost'; jobId: string }
  | {
      outcome: 'failed_requeued';
      jobId: string;
      errorCode: string;
      nextAttemptDelaySeconds: number;
    }
  | { outcome: 'failed_terminal'; jobId: string; errorCode: string };

interface LockedGateRow {
  id: string;
  user_id: string;
  task: string;
  feature_key: string | null;
  status: string;
  locked_by: string | null;
  attempt_count: number | string;
  lease_valid: boolean;
  within_deadline: boolean;
}

interface OwnerAccessRow {
  user_status: string;
  feature_allowed: boolean;
}

interface PreCommitRecheckRow {
  within_deadline: boolean;
  user_status: string;
  feature_allowed: boolean;
}

class CommitLeaseExpiredError extends Error {
  constructor() {
    super('WORKER_LEASE_EXPIRED');
  }
}

class CommitFenceLostError extends Error {
  constructor() {
    super('FENCE_LOST');
  }
}

const KINDS_REQUIRING_EXPECTED_REFS: ReadonlySet<string> = new Set([
  'roadmap_generate',
  'roadmap_revision',
  'merge_proposal',
  'topic_content',
  'practice_review',
]);

/**
 * Unwraps TypeORM PostgreSQL `UPDATE ... RETURNING` tuple `[rows, rowCount]` into a plain row array.
 */
function extractReturningRows<T>(raw: unknown): T[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  if (
    raw.length === 2 &&
    Array.isArray(raw[0]) &&
    (typeof raw[1] === 'number' || raw[1] === null || raw[1] === undefined)
  ) {
    return raw[0] as T[];
  }
  return raw as T[];
}

function jobRequiresExpectedRefCheck(job: ClaimedJobRow): boolean {
  if (KINDS_REQUIRING_EXPECTED_REFS.has(job.job_kind)) {
    return true;
  }
  const refs = job.input_payload?.expected_refs;
  return (
    typeof refs === 'object' &&
    refs !== null &&
    !Array.isArray(refs) &&
    Object.keys(refs as Record<string, unknown>).length > 0
  );
}

const SAFE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  AI_TIMEOUT: 'AI generation timed out. Please try again.',
  AI_SERVICE_ERROR: 'AI service encountered an error. Please try again later.',
  AI_GENERATION_FAILED: 'AI generation failed. No partial data was saved.',
  AI_VALIDATION_FAILED:
    'AI output failed validation and was discarded. Please try again.',
  AI_BUDGET_EXHAUSTED:
    'AI capacity is temporarily unavailable. Existing data remains accessible.',
  UNSUPPORTED_LANGUAGE: 'Input must be in Bangla, English, or mixed language.',
  STALE_JOB_INPUT:
    'Source data changed before the job ran. Please refresh and try again.',
  WORKER_LEASE_EXPIRED:
    'Job processing interrupted and exceeded recovery limits.',
  ACCOUNT_SUSPENDED: 'Account is not active for job completion.',
  FEATURE_DISABLED: 'Feature is disabled for this account.',
};

function classifyExecutionError(error: unknown): {
  errorCode: string;
  safeMessage: string;
  retryable: boolean;
} {
  if (error && typeof error === 'object') {
    const candidate = error as {
      code?: unknown;
      retryable?: unknown;
      getResponse?: () => unknown;
    };
    const responseBody =
      typeof candidate.getResponse === 'function'
        ? candidate.getResponse()
        : candidate;
    if (responseBody && typeof responseBody === 'object') {
      const rec = responseBody as { code?: unknown; retryable?: unknown };
      if (typeof rec.code === 'string' && rec.code in SAFE_FAILURE_MESSAGES) {
        const retryable =
          typeof rec.retryable === 'boolean'
            ? rec.retryable
            : !['UNSUPPORTED_LANGUAGE', 'STALE_JOB_INPUT'].includes(rec.code);
        return {
          errorCode: rec.code,
          safeMessage: SAFE_FAILURE_MESSAGES[rec.code],
          retryable,
        };
      }
      if (rec.retryable === false) {
        return {
          errorCode: 'AI_GENERATION_FAILED',
          safeMessage: SAFE_FAILURE_MESSAGES.AI_GENERATION_FAILED,
          retryable: false,
        };
      }
    }
  }
  return {
    errorCode: 'AI_GENERATION_FAILED',
    safeMessage: SAFE_FAILURE_MESSAGES.AI_GENERATION_FAILED,
    retryable: true,
  };
}

function sha256Hex(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value ?? null), 'utf8')
    .digest('hex');
}

/**
 * Durable PostgreSQL `FOR UPDATE SKIP LOCKED` job consumer (`ADR-017`, `R12`, `R13`).
 *
 * Guarantees:
 * - Commits the `SKIP LOCKED` claim (`queued -> preparing`) BEFORE any external AI call.
 * - Maintains a 30s fenced heartbeat (`(request_id, locked_by, attempt_count)`).
 * - Re-locks the request row before domain writes, verifies fence, lease freshness (`120s`),
 *   1h total deadline, owner active/feature access, and `expected_refs` (`STALE_JOB_INPUT`),
 *   then writes domain artifact + `ai_generations` + `status='succeeded'` + `input_payload = NULL`
 *   in ONE atomic transaction.
 * - Clears `input_payload = NULL` on terminal failures and uses two-step `preparing -> failed`
 *   then separate `failed -> queued` for bounded retries (`< 5` attempts, `< 1h` age).
 */
@Injectable()
export class PostgresJobQueueConsumer
  implements BeforeApplicationShutdown, OnModuleDestroy
{
  private readonly logger = new Logger(PostgresJobQueueConsumer.name);
  readonly workerId: string;
  readonly leaseSeconds: number;
  readonly heartbeatSeconds: number;
  readonly maxAttempts: number;
  readonly maxAgeSeconds: number;
  readonly pollIntervalMs: number;
  readonly concurrency: number;
  private readonly randomFn: () => number;
  private readonly handlers = new Map<string, JobHandler>();
  private fallbackHandler: JobHandler | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollingActive = false;
  private pollingInFlight = false;
  private activePollPromise: Promise<unknown> | null = null;
  private readonly activeJobPromises = new Set<Promise<void>>();
  private readonly activeJobAbortControllers = new Set<AbortController>();
  private readonly defaultShutdownDrainMs: number;
  private configuredConcurrency: number;
  private stoppedExplicitly = false;
  private destroyed = false;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
    @Optional() @Inject(JOB_QUEUE_RANDOM) randomFn?: () => number,
    @Optional() @Inject(JOB_WORKER_ID) workerId?: string,
    @Optional()
    @Inject(MetricsService)
    private readonly metrics?: MetricsService,
  ) {
    const cfg = readJobWorkerConfiguration(configService ?? process.env);
    this.leaseSeconds = cfg.leaseSeconds;
    this.heartbeatSeconds = cfg.heartbeatSeconds;
    this.maxAttempts = cfg.maxAttempts;
    this.maxAgeSeconds = cfg.maxAgeSeconds;
    this.pollIntervalMs = cfg.pollIntervalMs;
    this.concurrency = cfg.concurrency;
    this.configuredConcurrency = cfg.concurrency;
    const rawDrain = Number(
      configService?.get?.<string | number>('JOB_SHUTDOWN_DRAIN_MS') ??
        process.env.JOB_SHUTDOWN_DRAIN_MS,
    );
    this.defaultShutdownDrainMs =
      Number.isInteger(rawDrain) && rawDrain >= 1_000 && rawDrain <= 60_000
        ? rawDrain
        : 10_000;
    this.randomFn = randomFn ?? Math.random;
    this.workerId =
      typeof workerId === 'string' && workerId.trim()
        ? workerId.trim()
        : `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
  }

  /** Returns the current number of in-flight async jobs held by this replica's semaphore. */
  getActiveJobCount(): number {
    return this.activeJobPromises.size;
  }

  /** Returns the configured maximum in-flight job concurrency for this replica (`1..10`). */
  getMaxConcurrency(): number {
    return this.configuredConcurrency;
  }

  /**
   * Registers a domain `JobHandler` for a specific `public.job_kind` so multiple
   * NestJS modules (`RoadmapModule`, `LearningModule`, etc.) share one queue consumer.
   */
  registerHandler(jobKind: JobKind, handler: JobHandler): void {
    this.handlers.set(jobKind, handler);
  }

  /** Returns the deterministically sorted list of registered `job_kind` values. */
  getRegisteredKinds(): string[] {
    return Array.from(this.handlers.keys()).sort();
  }

  private async runTx<T>(
    operation: (tx: JobQueryExecutor) => Promise<T>,
  ): Promise<T> {
    if (typeof this.database.transaction === 'function') {
      return this.database.transaction(
        null,
        (db) => operation(db),
        false,
        false,
        true,
      );
    }
    return operation(this.database);
  }

  /**
   * Claims up to `batchSize` queued async jobs via `FOR UPDATE SKIP LOCKED`
   * on `idx_ai_requests_queue` and commits `queued -> preparing` before returning.
   * - `jobKinds === undefined`: filters by registered handler kinds when any are registered.
   * - `jobKinds === null`: claims unfiltered (used when a fallback handler is active).
   * - `jobKinds` non-empty array: filters strictly by `AND job_kind = ANY($5::public.job_kind[])`.
   * - `jobKinds` explicit empty array (`[]`): returns `[]` immediately without querying.
   */
  async claimBatch(
    batchSize = 1,
    jobKinds?: readonly string[] | null,
  ): Promise<ClaimedJobRow[]> {
    const boundedLimit = Math.max(1, Math.min(50, Math.floor(batchSize)));
    if (Array.isArray(jobKinds) && jobKinds.length === 0) {
      return [];
    }
    const effectiveKinds =
      jobKinds === null
        ? []
        : jobKinds !== undefined
          ? Array.from(new Set(jobKinds))
          : this.getRegisteredKinds();
    const hasKindFilter = effectiveKinds.length > 0;
    const params: unknown[] = hasKindFilter
      ? [
          this.maxAttempts,
          this.maxAgeSeconds,
          boundedLimit,
          this.workerId,
          effectiveKinds,
        ]
      : [this.maxAttempts, this.maxAgeSeconds, boundedLimit, this.workerId];
    const kindClause = hasKindFilter
      ? '\n              AND job_kind = ANY($5::public.job_kind[])'
      : '';

    const raw = await this.runTx((tx) =>
      tx.query<unknown>(
        `WITH candidates AS (
           SELECT id
             FROM public.ai_requests
            WHERE is_async = true
              AND status = 'queued'
              AND available_at <= clock_timestamp()
              AND attempt_count < $1
              AND created_at > clock_timestamp() - ($2 * interval '1 second')${kindClause}
            ORDER BY available_at ASC, id ASC
            LIMIT $3
            FOR UPDATE SKIP LOCKED
         )
         UPDATE public.ai_requests r
            SET status = 'preparing',
                locked_by = $4,
                locked_at = clock_timestamp()
           FROM candidates c
          WHERE r.id = c.id
         RETURNING r.id,
                   r.user_id,
                   r.task::text AS task,
                   r.feature_key::text AS feature_key,
                   r.job_kind::text AS job_kind,
                   r.status::text AS status,
                   r.attempt_count,
                   r.locked_by,
                   r.locked_at,
                   r.created_at,
                   r.language::text AS language,
                   r.subject_type,
                   r.subject_id,
                   r.idempotency_key,
                   r.input_payload`,
        params,
      ),
    );
    return extractReturningRows<ClaimedJobRow>(raw);
  }

  /**
   * Renews lease timestamp strictly while the attempt fence `(id, locked_by, attempt_count)`
   * still owns `'preparing'` AND the job has not exceeded `maxAgeSeconds`. Zero updated rows indicates fence loss or deadline expiry.
   */
  async sendHeartbeat(fence: JobAttemptFence): Promise<boolean> {
    const raw = await this.runTx((tx) =>
      tx.query<unknown>(
        `UPDATE public.ai_requests
            SET locked_at = clock_timestamp()
          WHERE id = $1
            AND status = 'preparing'
            AND locked_by = $2
            AND attempt_count = $3
            AND created_at > clock_timestamp() - ($4 * interval '1 second')
         RETURNING id`,
        [
          fence.requestId,
          fence.lockedBy,
          fence.attemptCount,
          this.maxAgeSeconds,
        ],
      ),
    );
    return extractReturningRows<{ id: string }>(raw).length > 0;
  }

  /**
   * Executes a single claimed job with fenced heartbeats outside DB transactions,
   * followed by an atomic commit gate (`R13`).
   */
  async processClaimedJob(
    job: ClaimedJobRow,
    handler: JobHandler,
  ): Promise<JobProcessOutcome> {
    const fence: JobAttemptFence = {
      requestId: job.id,
      lockedBy: job.locked_by,
      attemptCount: Number(job.attempt_count),
    };
    const abortController = new AbortController();
    this.activeJobAbortControllers.add(abortController);
    let fenceLost = false;
    let heartbeatInFlight = false;

    const stopHeartbeat = () => {
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const pulseHeartbeat = async () => {
      if (fenceLost || abortController.signal.aborted || heartbeatInFlight) {
        return;
      }
      heartbeatInFlight = true;
      try {
        const renewed = await this.sendHeartbeat(fence);
        if (!renewed) {
          fenceLost = true;
          abortController.abort(new Error('Attempt fence lost'));
          stopHeartbeat();
        }
      } catch {
        this.logger.warn(
          `Heartbeat failed for job ${job.id} (HEARTBEAT_ERROR)`,
        );
        fenceLost = true;
        abortController.abort(new Error('Heartbeat error'));
        stopHeartbeat();
      } finally {
        heartbeatInFlight = false;
      }
    };

    let heartbeatTimer: ReturnType<typeof setInterval> | null = setInterval(
      () => {
        void pulseHeartbeat();
      },
      this.heartbeatSeconds * 1_000,
    );
    heartbeatTimer.unref?.();

    let execResult: JobExecutionResult;
    try {
      execResult = await handler.execute(job, abortController.signal);
    } catch (error) {
      stopHeartbeat();
      if (fenceLost || abortController.signal.aborted) {
        return { outcome: 'fence_lost', jobId: job.id };
      }
      return this.recordExecutionFailure(
        fence,
        classifyExecutionError(error),
        job,
        handler,
      );
    } finally {
      stopHeartbeat();
      this.activeJobAbortControllers.delete(abortController);
    }

    if (fenceLost || abortController.signal.aborted) {
      await this.recordUncommittedBillableAttempt(job, fence, execResult);
      return { outcome: 'fence_lost', jobId: job.id };
    }

    try {
      const outcome = await this.commitSucceededJob(
        job,
        fence,
        handler,
        execResult,
      );
      this.metrics?.recordJobOutcome(job.job_kind, outcome.outcome);
      if (outcome.outcome !== 'succeeded') {
        await this.recordUncommittedBillableAttempt(job, fence, execResult);
      }
      return outcome;
    } catch (commitError) {
      await this.recordUncommittedBillableAttempt(job, fence, execResult);
      const classified = classifyExecutionError(commitError);
      this.metrics?.recordJobOutcome(job.job_kind, 'commit_error');
      this.logger.warn(
        `Commit gate aborted for job ${job.id} (${classified.errorCode})`,
      );
      return this.recordExecutionFailure(fence, classified, job, handler);
    }
  }

  /**
   * Persists an idempotent `public.ai_generations` accounting row outside any rolled-back
   * commit transaction when a worker already executed a billable LLM call but lost its fence,
   * expired, or failed during artifact persistence (`R38-AI-003`).
   */
  private async recordUncommittedBillableAttempt(
    job: ClaimedJobRow,
    fence: JobAttemptFence,
    execResult: JobExecutionResult,
  ): Promise<void> {
    if (
      execResult.skipAiGeneration === true ||
      (execResult.inputUnits <= 0 && execResult.outputUnits <= 0)
    ) {
      return;
    }
    const outputHash = execResult.outputHash ?? sha256Hex(execResult.output);
    const attemptKey =
      typeof execResult.attemptKey === 'string' &&
      execResult.attemptKey.trim().length > 0
        ? execResult.attemptKey.trim().slice(0, 255)
        : `${fence.requestId}:w${fence.attemptCount}:c0:${execResult.modelId}`;
    try {
      await this.runTx(async (tx) => {
        await tx.query(
          `INSERT INTO public.ai_generations (
             request_id,
             task,
             provider_key,
             model_id,
             prompt_version_id,
             output_schema_id,
             validation_status,
             fallback_used,
             language,
             input_units,
             output_units,
             latency_ms,
             output_hash,
             attempt_key,
             pricing_known
           )
           VALUES (
             $1,
             $2::public.ai_task,
             $3,
             $4,
             $5,
             $6,
             'failed'::public.ai_validation_status,
             $7,
             $8::public.ui_language,
             $9,
             $10,
             $11,
             $12,
             $13,
             $14
           )
           ON CONFLICT (attempt_key) WHERE attempt_key IS NOT NULL DO NOTHING`,
          [
            fence.requestId,
            job.task,
            execResult.providerKey,
            execResult.modelId,
            execResult.promptVersionId,
            execResult.outputSchemaId,
            execResult.fallbackUsed,
            execResult.language,
            Math.max(0, Math.trunc(execResult.inputUnits)),
            Math.max(0, Math.trunc(execResult.outputUnits)),
            Math.max(0, Math.trunc(execResult.latencyMs)),
            outputHash,
            attemptKey,
            execResult.pricingKnown !== false,
          ],
        );
      });
    } catch {
      this.metrics?.recordAiBillingPersistenceFailure('worker_uncommitted');
      this.logger.warn(
        `Unable to persist uncommitted billable worker attempt accounting for job ${job.id}`,
      );
    }
  }

  private async commitSucceededJob(
    job: ClaimedJobRow,
    fence: JobAttemptFence,
    handler: JobHandler,
    execResult: JobExecutionResult,
  ): Promise<JobProcessOutcome> {
    try {
      return await this.runTx(async (tx) => {
        const lookupRows = await tx.query<
          Array<{ user_id: string; feature_key: string | null }>
        >(
          `SELECT user_id,
                feature_key::text AS feature_key
           FROM public.ai_requests
          WHERE id = $1`,
          [fence.requestId],
        );
        const lookup = Array.isArray(lookupRows) ? lookupRows[0] : undefined;
        if (!lookup) {
          return { outcome: 'fence_lost', jobId: fence.requestId };
        }

        // Lock owner row FIRST (`users FOR SHARE` -> `ai_requests FOR UPDATE`) to stay deadlock-safe
        const accessRows = await tx.query<OwnerAccessRow[]>(
          `SELECT u.status::text AS user_status,
                CASE
                  WHEN $2::public.feature_key IS NULL THEN true
                  ELSE private.effective_feature_access($1, $2::public.feature_key)
                END AS feature_allowed
           FROM public.users u
          WHERE u.id = $1
          FOR SHARE OF u`,
          [lookup.user_id, lookup.feature_key],
        );

        const lockedRows = await tx.query<LockedGateRow[]>(
          `SELECT id,
                user_id,
                task::text AS task,
                feature_key::text AS feature_key,
                status::text AS status,
                locked_by,
                attempt_count,
                (locked_at IS NOT NULL AND locked_at > clock_timestamp() - ($2 * interval '1 second')) AS lease_valid,
                (created_at > clock_timestamp() - ($3 * interval '1 second')) AS within_deadline
           FROM public.ai_requests
          WHERE id = $1
          FOR UPDATE`,
          [fence.requestId, this.leaseSeconds, this.maxAgeSeconds],
        );
        const locked = Array.isArray(lockedRows) ? lockedRows[0] : undefined;
        if (
          !locked ||
          locked.user_id !== lookup.user_id ||
          locked.status !== 'preparing' ||
          locked.locked_by !== fence.lockedBy ||
          Number(locked.attempt_count) !== fence.attemptCount ||
          locked.lease_valid === false
        ) {
          return { outcome: 'fence_lost', jobId: fence.requestId };
        }

        if (locked.within_deadline === false) {
          await this.markTerminalFailureInTx(
            tx,
            fence,
            'WORKER_LEASE_EXPIRED',
            SAFE_FAILURE_MESSAGES.WORKER_LEASE_EXPIRED,
            job,
            handler,
          );
          return {
            outcome: 'failed_terminal',
            jobId: fence.requestId,
            errorCode: 'WORKER_LEASE_EXPIRED',
          };
        }

        const access = Array.isArray(accessRows) ? accessRows[0] : undefined;
        if (!access || access.user_status !== 'active') {
          await this.markTerminalFailureInTx(
            tx,
            fence,
            'ACCOUNT_SUSPENDED',
            SAFE_FAILURE_MESSAGES.ACCOUNT_SUSPENDED,
            job,
            handler,
          );
          return {
            outcome: 'failed_terminal',
            jobId: fence.requestId,
            errorCode: 'ACCOUNT_SUSPENDED',
          };
        }
        if (access.feature_allowed === false) {
          await this.markTerminalFailureInTx(
            tx,
            fence,
            'FEATURE_DISABLED',
            SAFE_FAILURE_MESSAGES.FEATURE_DISABLED,
            job,
            handler,
          );
          return {
            outcome: 'failed_terminal',
            jobId: fence.requestId,
            errorCode: 'FEATURE_DISABLED',
          };
        }

        const requiresRefCheck = jobRequiresExpectedRefCheck(job);
        if (
          requiresRefCheck &&
          typeof handler.verifyExpectedRefs !== 'function'
        ) {
          await this.markTerminalFailureInTx(
            tx,
            fence,
            'STALE_JOB_INPUT',
            SAFE_FAILURE_MESSAGES.STALE_JOB_INPUT,
            job,
            handler,
          );
          return {
            outcome: 'failed_terminal',
            jobId: fence.requestId,
            errorCode: 'STALE_JOB_INPUT',
          };
        }

        if (typeof handler.verifyExpectedRefs === 'function') {
          const refCheck = await handler.verifyExpectedRefs(tx, job);
          if (!refCheck.ok) {
            await this.markTerminalFailureInTx(
              tx,
              fence,
              'STALE_JOB_INPUT',
              SAFE_FAILURE_MESSAGES.STALE_JOB_INPUT,
              job,
              handler,
            );
            return {
              outcome: 'failed_terminal',
              jobId: fence.requestId,
              errorCode: 'STALE_JOB_INPUT',
            };
          }
        }

        // Unconditionally recheck deadline & live owner/feature access under row locks immediately before persistArtifact
        const recheckRows = await tx.query<PreCommitRecheckRow[]>(
          `SELECT (r.created_at > clock_timestamp() - ($2 * interval '1 second')) AS within_deadline,
                u.status::text AS user_status,
                CASE
                  WHEN $4::public.feature_key IS NULL THEN true
                  ELSE private.effective_feature_access($3, $4::public.feature_key)
                END AS feature_allowed
           FROM public.ai_requests r
           JOIN public.users u ON u.id = $3
          WHERE r.id = $1`,
          [
            fence.requestId,
            this.maxAgeSeconds,
            locked.user_id,
            locked.feature_key,
          ],
        );
        const recheck = Array.isArray(recheckRows) ? recheckRows[0] : undefined;
        if (recheck) {
          if (recheck.within_deadline === false) {
            await this.markTerminalFailureInTx(
              tx,
              fence,
              'WORKER_LEASE_EXPIRED',
              SAFE_FAILURE_MESSAGES.WORKER_LEASE_EXPIRED,
              job,
              handler,
            );
            return {
              outcome: 'failed_terminal',
              jobId: fence.requestId,
              errorCode: 'WORKER_LEASE_EXPIRED',
            };
          }
          if (recheck.user_status !== 'active') {
            await this.markTerminalFailureInTx(
              tx,
              fence,
              'ACCOUNT_SUSPENDED',
              SAFE_FAILURE_MESSAGES.ACCOUNT_SUSPENDED,
              job,
              handler,
            );
            return {
              outcome: 'failed_terminal',
              jobId: fence.requestId,
              errorCode: 'ACCOUNT_SUSPENDED',
            };
          }
          if (recheck.feature_allowed === false) {
            await this.markTerminalFailureInTx(
              tx,
              fence,
              'FEATURE_DISABLED',
              SAFE_FAILURE_MESSAGES.FEATURE_DISABLED,
              job,
              handler,
            );
            return {
              outcome: 'failed_terminal',
              jobId: fence.requestId,
              errorCode: 'FEATURE_DISABLED',
            };
          }
        }

        const outputHash =
          execResult.outputHash ?? sha256Hex(execResult.output);
        let aiGenerationId: string | null = null;
        if (execResult.skipAiGeneration !== true) {
          const workerAttemptKey =
            typeof execResult.attemptKey === 'string' &&
            execResult.attemptKey.trim().length > 0
              ? execResult.attemptKey.trim().slice(0, 255)
              : `${fence.requestId}:w${fence.attemptCount}:c0:${execResult.modelId}`;
          const genRaw = await tx.query<unknown>(
            `INSERT INTO public.ai_generations (
             request_id,
             task,
             provider_key,
             model_id,
             prompt_version_id,
             output_schema_id,
             validation_status,
             fallback_used,
             language,
             input_units,
             output_units,
             latency_ms,
             output_hash,
             attempt_key,
             pricing_known
           )
           VALUES (
             $1,
             $2::public.ai_task,
             $3,
             $4,
             $5,
             $6,
             $7::public.ai_validation_status,
             $8,
             $9::public.ui_language,
             $10,
             $11,
             $12,
             $13,
             $14,
             $15
           )
           ON CONFLICT (attempt_key) WHERE attempt_key IS NOT NULL DO NOTHING
           RETURNING id`,
            [
              fence.requestId,
              locked.task,
              execResult.providerKey,
              execResult.modelId,
              execResult.promptVersionId,
              execResult.outputSchemaId,
              'passed',
              execResult.fallbackUsed,
              execResult.language,
              Math.max(0, Math.trunc(execResult.inputUnits)),
              Math.max(0, Math.trunc(execResult.outputUnits)),
              Math.max(0, Math.trunc(execResult.latencyMs)),
              outputHash,
              workerAttemptKey,
              execResult.pricingKnown !== false,
            ],
          );
          const genRows = extractReturningRows<{ id: string }>(genRaw);
          aiGenerationId = genRows[0]?.id ? String(genRows[0].id) : null;
        }

        // Recheck lease/deadline before persistArtifact for both generated and reused (skipAiGeneration) paths
        const postInsertRows = await tx.query<
          Array<{ lease_valid?: boolean; within_deadline?: boolean }>
        >(
          `SELECT (locked_at IS NOT NULL AND locked_at > clock_timestamp() - ($2 * interval '1 second')) AS lease_valid,
                  (created_at > clock_timestamp() - ($3 * interval '1 second')) AS within_deadline
             FROM public.ai_requests
            WHERE id = $1`,
          [fence.requestId, this.leaseSeconds, this.maxAgeSeconds],
        );
        const postInsert = Array.isArray(postInsertRows)
          ? postInsertRows[0]
          : undefined;
        if (postInsert?.within_deadline === false) {
          throw new CommitLeaseExpiredError();
        }
        if (postInsert?.lease_valid === false) {
          throw new CommitFenceLostError();
        }

        const persisted = await handler.persistArtifact(tx, job, execResult, {
          aiGenerationId,
        });
        const resultType = persisted?.resultType ?? execResult.resultType;
        const resultId = persisted?.resultId ?? execResult.resultId;

        const finalizedRaw = await tx.query<unknown>(
          `UPDATE public.ai_requests
            SET status = 'succeeded',
                result_type = $4,
                result_id = $5,
                provider_key = $6,
                model_id = $7,
                fallback_used = $8,
                prompt_version_id = $9,
                input_units = $10,
                output_units = $11,
                latency_ms = $12,
                validation_status = 'passed'::public.ai_validation_status,
                retryable = false,
                error_code = NULL,
                error_message = NULL,
                finished_at = clock_timestamp(),
                input_payload = NULL
          WHERE id = $1
            AND status = 'preparing'
            AND locked_by = $2
            AND attempt_count = $3
            AND created_at > clock_timestamp() - ($13 * interval '1 second')
         RETURNING id`,
          [
            fence.requestId,
            fence.lockedBy,
            fence.attemptCount,
            resultType,
            resultId,
            execResult.skipAiGeneration === true
              ? null
              : execResult.providerKey,
            execResult.skipAiGeneration === true ? null : execResult.modelId,
            execResult.fallbackUsed,
            execResult.skipAiGeneration === true
              ? null
              : execResult.promptVersionId,
            Math.max(0, Math.trunc(execResult.inputUnits)),
            Math.max(0, Math.trunc(execResult.outputUnits)),
            Math.max(0, Math.trunc(execResult.latencyMs)),
            this.maxAgeSeconds,
          ],
        );
        const finalized = extractReturningRows<{ id: string }>(finalizedRaw);

        if (finalized.length === 0) {
          const deadlineRows = await tx.query<
            Array<{ within_deadline?: boolean }>
          >(
            `SELECT (created_at > clock_timestamp() - ($2 * interval '1 second')) AS within_deadline
               FROM public.ai_requests
              WHERE id = $1`,
            [fence.requestId, this.maxAgeSeconds],
          );
          const deadlineCheck = Array.isArray(deadlineRows)
            ? deadlineRows[0]
            : undefined;
          if (deadlineCheck?.within_deadline === false) {
            throw new CommitLeaseExpiredError();
          }
          throw new CommitFenceLostError();
        }

        return {
          outcome: 'succeeded',
          jobId: fence.requestId,
          resultType,
          resultId,
        };
      });
    } catch (error) {
      if (error instanceof CommitFenceLostError) {
        return { outcome: 'fence_lost', jobId: fence.requestId };
      }
      if (error instanceof CommitLeaseExpiredError) {
        const updated = await this.runTx((tx) =>
          this.markTerminalFailureInTx(
            tx,
            fence,
            'WORKER_LEASE_EXPIRED',
            SAFE_FAILURE_MESSAGES.WORKER_LEASE_EXPIRED,
            job,
            handler,
          ),
        );
        if (!updated) {
          return { outcome: 'fence_lost', jobId: fence.requestId };
        }
        return {
          outcome: 'failed_terminal',
          jobId: fence.requestId,
          errorCode: 'WORKER_LEASE_EXPIRED',
        };
      }
      throw error;
    }
  }

  private async markTerminalFailureInTx(
    tx: JobQueryExecutor,
    fence: JobAttemptFence,
    errorCode: string,
    safeMessage: string,
    job?: ClaimedJobRow,
    handler?: JobHandler,
  ): Promise<boolean> {
    const raw = await tx.query<unknown>(
      `UPDATE public.ai_requests
          SET status = 'failed',
              error_code = $4,
              error_message = $5,
              retryable = false,
              finished_at = clock_timestamp(),
              input_payload = NULL
        WHERE id = $1
          AND status = 'preparing'
          AND locked_by = $2
          AND attempt_count = $3
       RETURNING id`,
      [
        fence.requestId,
        fence.lockedBy,
        fence.attemptCount,
        errorCode,
        safeMessage,
      ],
    );
    const updated = extractReturningRows<{ id: string }>(raw).length > 0;
    if (updated && job && typeof handler?.onTerminalFailure === 'function') {
      await handler.onTerminalFailure(tx, job, errorCode);
    }
    return updated;
  }

  private async recordExecutionFailure(
    fence: JobAttemptFence,
    failure: { errorCode: string; safeMessage: string; retryable: boolean },
    job?: ClaimedJobRow,
    handler?: JobHandler,
  ): Promise<JobProcessOutcome> {
    return this.runTx(async (tx) => {
      const canRetry =
        failure.retryable && fence.attemptCount < this.maxAttempts;
      if (!canRetry) {
        const updated = await this.markTerminalFailureInTx(
          tx,
          fence,
          failure.errorCode,
          failure.safeMessage,
          job,
          handler,
        );
        if (!updated) {
          return { outcome: 'fence_lost', jobId: fence.requestId };
        }
        return {
          outcome: 'failed_terminal',
          jobId: fence.requestId,
          errorCode: failure.errorCode,
        };
      }

      // Step 1: preparing -> failed (retryable = true, preserving input_payload within deadline)
      const failedRaw = await tx.query<unknown>(
        `UPDATE public.ai_requests
            SET status = 'failed',
                error_code = $4,
                error_message = $5,
                retryable = true,
                finished_at = clock_timestamp()
          WHERE id = $1
            AND status = 'preparing'
            AND locked_by = $2
            AND attempt_count = $3
         RETURNING id`,
        [
          fence.requestId,
          fence.lockedBy,
          fence.attemptCount,
          failure.errorCode,
          failure.safeMessage,
        ],
      );
      const failedRows = extractReturningRows<{ id: string }>(failedRaw);
      if (failedRows.length === 0) {
        return { outcome: 'fence_lost', jobId: fence.requestId };
      }

      // Step 2: separate UPDATE failed -> queued (never preparing -> queued)
      const delaySeconds = computeRetryBackoffSeconds(
        fence.attemptCount,
        this.randomFn,
      );
      const requeuedRaw = await tx.query<unknown>(
        `UPDATE public.ai_requests
            SET status = 'queued',
                available_at = clock_timestamp() + ($2 * interval '1 second')
          WHERE id = $1
            AND status = 'failed'
            AND retryable = true
            AND attempt_count < $3
            AND created_at > clock_timestamp() - ($4 * interval '1 second')
         RETURNING id`,
        [fence.requestId, delaySeconds, this.maxAttempts, this.maxAgeSeconds],
      );
      const requeuedRows = extractReturningRows<{ id: string }>(requeuedRaw);
      if (requeuedRows.length === 0) {
        const terminalRaw = await tx.query<unknown>(
          `UPDATE public.ai_requests
              SET retryable = false,
                  input_payload = NULL
            WHERE id = $1
              AND status = 'failed'
           RETURNING id`,
          [fence.requestId],
        );
        const terminalUpdated =
          extractReturningRows<{ id: string }>(terminalRaw).length > 0;
        if (
          terminalUpdated &&
          job &&
          typeof handler?.onTerminalFailure === 'function'
        ) {
          await handler.onTerminalFailure(tx, job, failure.errorCode);
        }
        return {
          outcome: 'failed_terminal',
          jobId: fence.requestId,
          errorCode: failure.errorCode,
        };
      }

      return {
        outcome: 'failed_requeued',
        jobId: fence.requestId,
        errorCode: failure.errorCode,
        nextAttemptDelaySeconds: delaySeconds,
      };
    });
  }

  /**
   * Claims and starts processing up to `batchSize` queued jobs concurrently, waiting for EVERY
   * started job to settle (`Promise.allSettled`) before returning or rethrowing so `pollingInFlight`
   * cannot clear while sibling jobs are still running.
   *
   * Supports both registry mode (`pollOnce(batchSize?)`) and backward-compatible single-handler mode
   * (`pollOnce(handler, batchSize?)`).
   */
  async pollOnce(
    handlerOrBatchSize?: JobHandler | number,
    batchSizeArg?: number,
  ): Promise<JobProcessOutcome[]> {
    const fallbackHandler =
      typeof handlerOrBatchSize === 'object' && handlerOrBatchSize !== null
        ? handlerOrBatchSize
        : undefined;
    const effectiveBatchSize =
      typeof handlerOrBatchSize === 'number'
        ? handlerOrBatchSize
        : (batchSizeArg ?? 1);

    if (!fallbackHandler && this.handlers.size === 0) {
      return [];
    }

    const claimed = await this.claimBatch(
      effectiveBatchSize,
      fallbackHandler ? null : undefined,
    );
    if (claimed.length === 0) {
      return [];
    }

    const settled = await Promise.allSettled(
      claimed.map((job) => {
        const resolvedHandler =
          this.handlers.get(job.job_kind) ?? fallbackHandler;
        if (!resolvedHandler) {
          this.logger.warn(
            JSON.stringify({
              operation: 'job_queue.dispatch',
              code: 'UNREGISTERED_JOB_KIND',
              jobKind: job.job_kind,
              jobId: job.id,
            }),
          );
          return Promise.resolve<JobProcessOutcome>({
            outcome: 'fence_lost',
            jobId: job.id,
          });
        }
        return this.processClaimedJob(job, resolvedHandler);
      }),
    );
    const outcomes: JobProcessOutcome[] = [];
    let firstError: unknown;
    let hasError = false;
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        outcomes.push(item.value);
      } else if (!hasError) {
        hasError = true;
        firstError = item.reason;
      }
    }
    if (hasError) {
      throw firstError;
    }
    return outcomes;
  }

  /**
   * Claims up to `availableSlots` jobs using the per-process in-flight semaphore (`1..10`)
   * and schedules each claimed job concurrently without blocking remaining slots on a single
   * long-running AI invocation (`R37-023`).
   */
  private async claimAndDispatchAvailableSlots(
    maxConcurrency: number,
  ): Promise<void> {
    if (this.destroyed || this.stoppedExplicitly || this.pollingInFlight) {
      return;
    }
    const availableSlots = Math.max(
      0,
      maxConcurrency - this.activeJobPromises.size,
    );
    if (availableSlots <= 0) {
      return;
    }
    if (!this.fallbackHandler && this.handlers.size === 0) {
      return;
    }

    this.pollingInFlight = true;
    try {
      const claimed = await this.claimBatch(
        availableSlots,
        this.fallbackHandler ? null : undefined,
      );
      if (claimed.length === 0) {
        return;
      }

      for (const job of claimed) {
        const resolvedHandler =
          this.handlers.get(job.job_kind) ?? this.fallbackHandler;
        if (!resolvedHandler) {
          this.logger.warn(
            JSON.stringify({
              operation: 'job_queue.dispatch',
              code: 'UNREGISTERED_JOB_KIND',
              jobKind: job.job_kind,
              jobId: job.id,
            }),
          );
          continue;
        }
        const jobPromise = this.processClaimedJob(job, resolvedHandler)
          .then(() => undefined)
          .catch(() => {
            this.logger.warn('Queue worker job failed (JOB_QUEUE_JOB_ERROR)');
          })
          .finally(() => {
            this.activeJobPromises.delete(jobPromise);
          });
        this.activeJobPromises.add(jobPromise);
        void jobPromise;
      }
    } finally {
      this.pollingInFlight = false;
    }
  }

  /**
   * Starts a single idempotent bounded-concurrency polling loop (`pollIntervalMs`, `JOB_WORKER_CONCURRENCY`).
   * Safe to invoke from multiple modules' `onModuleInit()` hooks.
   */
  start(handlerOrBatchSize?: JobHandler | number, batchSizeArg?: number): void {
    if (this.destroyed) {
      return;
    }
    this.stoppedExplicitly = false;
    const incomingFallback =
      typeof handlerOrBatchSize === 'object' && handlerOrBatchSize !== null
        ? handlerOrBatchSize
        : undefined;
    if (incomingFallback) {
      this.fallbackHandler = incomingFallback;
    }
    if (this.pollTimer !== null) {
      this.pollingActive = true;
      return;
    }
    const requestedConcurrency =
      typeof handlerOrBatchSize === 'number'
        ? handlerOrBatchSize
        : (batchSizeArg ?? this.concurrency);
    const effectiveConcurrency = Math.max(
      1,
      Math.min(Math.trunc(requestedConcurrency), 10),
    );
    this.configuredConcurrency = effectiveConcurrency;

    this.pollTimer = setInterval(() => {
      if (this.pollingInFlight || this.destroyed) {
        return;
      }
      const pollRun = this.claimAndDispatchAvailableSlots(effectiveConcurrency)
        .then(() => this.refreshQueueDepthMetric())
        .catch(() => {
          this.logger.warn('Queue poll failed (JOB_QUEUE_POLL_ERROR)');
        })
        .finally(() => {
          if (this.activePollPromise === pollRun) {
            this.activePollPromise = null;
          }
        });
      this.activePollPromise = pollRun;
      void pollRun;
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();
    this.pollingActive = true;
  }

  /** Queries pending async job queue depth and updates `acm_ai_queue_depth_pending` (`C08 §19.1`, `R39-REV-004`). */
  async refreshQueueDepthMetric(): Promise<number | null> {
    if (!this.metrics) {
      return null;
    }
    try {
      const rows = await this.runTx((tx) =>
        tx.query<Array<{ pending_count: number | string }>>(
          `SELECT count(*)::int AS pending_count
             FROM public.ai_requests
            WHERE is_async = true
              AND status = 'queued'`,
        ),
      );
      const count = Number(
        Array.isArray(rows) ? (rows[0]?.pending_count ?? 0) : 0,
      );
      if (Number.isFinite(count) && count >= 0) {
        this.metrics.setQueueDepthPending(count);
        return count;
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Stops the background polling loop. */
  stop(): void {
    this.stoppedExplicitly = true;
    this.pollingActive = false;
    this.fallbackHandler = null;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /**
   * Returns whether the durable job queue consumer is actively polling,
   * has at least one registered handler or an active fallback handler,
   * and is not stopped or shutting down.
   */
  isReady(): boolean {
    return (
      !this.destroyed &&
      !this.stoppedExplicitly &&
      this.pollingActive &&
      (this.handlers.size > 0 || Boolean(this.fallbackHandler))
    );
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.shutdown();
  }

  async onModuleDestroy(): Promise<void> {
    await this.shutdown();
  }

  /**
   * Gracefully stops polling and awaits any active poll claim and all in-flight
   * jobs within a bounded deadline (`R38-OBS-002`). If in-flight jobs exceed the drain
   * deadline, aborts their `AbortController` signals so handlers stop promptly before DB close.
   */
  async shutdown(drainTimeoutMs = this.defaultShutdownDrainMs): Promise<void> {
    this.destroyed = true;
    this.stop();
    const pending: Array<Promise<unknown>> = [];
    if (this.activePollPromise) {
      pending.push(this.activePollPromise);
    }
    for (const activeJob of this.activeJobPromises) {
      pending.push(activeJob);
    }
    if (pending.length === 0) {
      return;
    }
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      await Promise.race([
        Promise.allSettled(pending),
        new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(
            () => {
              timedOut = true;
              for (const controller of this.activeJobAbortControllers) {
                if (!controller.signal.aborted) {
                  controller.abort(new Error('WORKER_SHUTDOWN_DRAIN_TIMEOUT'));
                }
              }
              resolve();
            },
            Math.max(1, drainTimeoutMs),
          );
          timeoutHandle.unref?.();
        }),
      ]);
      if (timedOut) {
        this.logger.warn(
          JSON.stringify({
            event: 'worker_shutdown_drain_timeout',
            drainTimeoutMs,
            abortedControllers: this.activeJobAbortControllers.size,
          }),
        );
      }
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }
}
