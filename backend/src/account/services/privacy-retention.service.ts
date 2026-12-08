import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../auth/services/database.service.js';
import { sanitizeErrorForLog } from '../../common/redact.js';

export const RETENTION_RAW_RESPONSE_CONFIG_KEY = 'retention.raw_response_days';
export const RETENTION_MENTOR_MESSAGE_CONFIG_KEY =
  'retention.mentor_message_days';
export const RETENTION_AI_OPERATIONAL_CONFIG_KEY =
  'retention.ai_operational_log_days';

/**
 * Result returned by `PrivacyRetentionService.purgeExpiredData`.
 */
export interface PurgeExecutionResult {
  /** Number of raw quiz answer texts redacted (`answer_text = NULL`). */
  rawAnswersPurged: number;
  /** Number of expired mentor messages deleted. */
  messagesDeleted: number;
  /** Number of expired AI operational request rows deleted. */
  aiRequestsDeleted: number;
  /** Number of expired AI context memory records deleted. */
  aiContextRecordsDeleted: number;
  /** Number of expired account deletion outbox records scrubbed. */
  outboxExpiredCount: number;
  /** ISO-8601 timestamp of the oldest retained raw record before purge, or `null`. */
  oldestRetainedTimestamp: string | null;
  /** Measured physical purge lag in milliseconds beyond declared cutoff. */
  purgeLagMs: number;
  /** Total wall-clock execution time for the purge run in milliseconds. */
  durationMs: number;
  /** True when the purge cycle stopped early due to AbortSignal cancellation (`R37-024`). */
  aborted?: boolean;
  /** Number of purge batches executed during this cycle (`R37-024`). */
  batchesExecuted?: number;
}

export const DEFAULT_MAX_BATCHES_PER_CYCLE = 50;
export const MAX_ALLOWED_BATCHES_PER_CYCLE = 1_000;

/** Default and clamped retention ceilings per PRD §52 and DDD R08/R09. */
export const DEFAULT_RAW_RESPONSE_DAYS = 90;
export const MAX_RAW_RESPONSE_DAYS = 90;
export const MIN_RAW_RESPONSE_DAYS = 1;

export const DEFAULT_MENTOR_MESSAGE_DAYS = 90;
export const MAX_MENTOR_MESSAGE_DAYS = 90;
export const MIN_MENTOR_MESSAGE_DAYS = 1;

export const DEFAULT_AI_OPERATIONAL_DAYS = 30;
export const MAX_AI_OPERATIONAL_DAYS = 30;
export const MIN_AI_OPERATIONAL_DAYS = 1;

/** Alert threshold for purge lag: 24 hours in milliseconds (`R32`). */
export const PURGE_LAG_ALERT_THRESHOLD_MS = 24 * 60 * 60 * 1000;

/**
 * Service enforcing privacy retention cutoffs and executing physical purge operations (`R08`, `R09`, PRD §52).
 *
 * Enforces dual-predicate read cutoffs (earlier of `expires_at` and `created_at + 90d`), clamps retention
 * windows to canonical ceilings (90d raw text / 90d messages / 30d AI operational requests / 30d outbox),
 * executes idempotent physical purge batches, measures purge lag, and emits alerts when physical purge
 * lags beyond acceptable bounds.
 */
@Injectable()
export class PrivacyRetentionService {
  private readonly logger = new Logger(PrivacyRetentionService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}

  /**
   * Retrieves the configured retention window for raw quiz answer text in days (clamped 1..90).
   *
   * @returns Configured retention in days.
   */
  getRawResponseRetentionDays(): number {
    const rawVal =
      this.config.get<string | number>('RETENTION_RAW_RESPONSE_DAYS') ??
      process.env.RETENTION_RAW_RESPONSE_DAYS;
    const parsed =
      typeof rawVal === 'number' ? rawVal : parseInt(String(rawVal), 10);
    if (Number.isNaN(parsed)) {
      return DEFAULT_RAW_RESPONSE_DAYS;
    }
    return Math.min(
      MAX_RAW_RESPONSE_DAYS,
      Math.max(MIN_RAW_RESPONSE_DAYS, parsed),
    );
  }

  /**
   * Retrieves the configured retention window for mentor messages in days (clamped 1..90).
   *
   * @returns Configured retention in days.
   */
  getMentorMessageRetentionDays(): number {
    const rawVal =
      this.config.get<string | number>('RETENTION_MENTOR_MESSAGE_DAYS') ??
      process.env.RETENTION_MENTOR_MESSAGE_DAYS;
    const parsed =
      typeof rawVal === 'number' ? rawVal : parseInt(String(rawVal), 10);
    if (Number.isNaN(parsed)) {
      return DEFAULT_MENTOR_MESSAGE_DAYS;
    }
    return Math.min(
      MAX_MENTOR_MESSAGE_DAYS,
      Math.max(MIN_MENTOR_MESSAGE_DAYS, parsed),
    );
  }

  /**
   * Retrieves the configured retention window for AI operational request logs in days (clamped 1..30).
   *
   * @returns Configured retention in days.
   */
  getAiOperationalRetentionDays(): number {
    const rawVal =
      this.config.get<string | number>('RETENTION_AI_OPERATIONAL_DAYS') ??
      process.env.RETENTION_AI_OPERATIONAL_DAYS;
    const parsed =
      typeof rawVal === 'number' ? rawVal : parseInt(String(rawVal), 10);
    if (Number.isNaN(parsed)) {
      return DEFAULT_AI_OPERATIONAL_DAYS;
    }
    return Math.min(
      MAX_AI_OPERATIONAL_DAYS,
      Math.max(MIN_AI_OPERATIONAL_DAYS, parsed),
    );
  }

  /**
   * Calculates the strict cutoff Date for mentor message queries (`R08`).
   * Messages created before this timestamp or having `expires_at <= now` must not be returned to callers.
   *
   * @param now - Reference execution time.
   * @returns Cutoff Date.
   */
  getMentorMessageCutoffDate(now: Date = new Date()): Date {
    const days = this.getMentorMessageRetentionDays();
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  }

  /**
   * Calculates the strict cutoff Date for raw quiz answer text queries (`PRD §52`).
   *
   * @param now - Reference execution time.
   * @returns Cutoff Date.
   */
  getRawAnswerCutoffDate(now: Date = new Date()): Date {
    const days = this.getRawResponseRetentionDays();
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  }

  /**
   * Calculates the strict cutoff Date for AI operational request logs (`R09`).
   *
   * @param now - Reference execution time.
   * @returns Cutoff Date.
   */
  getAiRequestCutoffDate(now: Date = new Date()): Date {
    const days = this.getAiOperationalRetentionDays();
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  }

  /**
   * Evaluates the canonical dual-predicate raw text expiry condition:
   * Returns `true` if either the explicit expiry timestamp has passed OR the record is older
   * than the declared 90-day retention ceiling (`R08`, PRD §52).
   *
   * @param record - Object with `created_at` and optional `expires_at` or `raw_text_expires_at`.
   * @param now - Reference timestamp.
   * @returns Boolean indicating whether raw text has expired.
   */
  isRawTextExpired(
    record: {
      created_at: Date | string;
      expires_at?: Date | string | null;
      raw_text_expires_at?: Date | string | null;
    },
    now: Date = new Date(),
  ): boolean {
    const nowTime = now.getTime();
    if (record.expires_at) {
      const expTime = new Date(record.expires_at).getTime();
      if (!Number.isNaN(expTime) && expTime <= nowTime) {
        return true;
      }
    }
    if (record.raw_text_expires_at) {
      const rawExpTime = new Date(record.raw_text_expires_at).getTime();
      if (!Number.isNaN(rawExpTime) && rawExpTime <= nowTime) {
        return true;
      }
    }
    const createdAtTime = new Date(record.created_at).getTime();
    const rawCeilingDate = this.getRawAnswerCutoffDate(now);
    return (
      !Number.isNaN(createdAtTime) && createdAtTime <= rawCeilingDate.getTime()
    );
  }

  /**
   * Executes the physical privacy and data retention purge runner (`R08`, `R09`, PRD §52).
   *
   * Redacts raw answer text to NULL, deletes expired mentor messages, deletes AI operational
   * request records older than 30 days, purges TTL-expired AI context memory, scrubs expired
   * deletion outbox references, and computes physical purge lag metrics.
   *
   * @param options - Execution options including reference time and batch size.
   * @returns Structured `PurgeExecutionResult`.
   */
  private async runServiceRole<T>(
    operation: (db: {
      query<R = unknown>(sql: string, params?: unknown[]): Promise<R>;
    }) => Promise<T>,
  ): Promise<T> {
    if (typeof this.database.serviceRoleTransaction === 'function') {
      return this.database.serviceRoleTransaction((db) => operation(db));
    }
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
   * Resolves and validates `maxBatchesPerCycle` (`1..1000`, default `50`).
   */
  private resolveMaxBatchesPerCycle(explicit?: number): number {
    if (explicit !== undefined) {
      if (
        typeof explicit !== 'number' ||
        !Number.isInteger(explicit) ||
        explicit < 1 ||
        explicit > MAX_ALLOWED_BATCHES_PER_CYCLE
      ) {
        throw new Error(
          `Invalid maxBatchesPerCycle: expected an integer between 1 and ${MAX_ALLOWED_BATCHES_PER_CYCLE}`,
        );
      }
      return explicit;
    }
    const raw = this.config.get<number | string>(
      'PRIVACY_RETENTION_MAX_BATCHES_PER_CYCLE',
    );
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return DEFAULT_MAX_BATCHES_PER_CYCLE;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed)) {
      return DEFAULT_MAX_BATCHES_PER_CYCLE;
    }
    return Math.min(Math.max(parsed, 1), MAX_ALLOWED_BATCHES_PER_CYCLE);
  }

  /**
   * Resolves effective retention days from authoritative `public.system_configurations`
   * (`retention.raw_response_days`, `retention.mentor_message_days`, `retention.ai_operational_log_days`)
   * with strict C06/R26 clamping (`1..90`, `1..90`, `1..30`) and safe fallback (`R38-PRIV-003`).
   */
  async resolveEffectiveRetentionDays(): Promise<{
    rawDays: number;
    messageDays: number;
    aiDays: number;
    source: 'system_configurations' | 'fallback';
  }> {
    const fallbackRaw = this.getRawResponseRetentionDays();
    const fallbackMessage = this.getMentorMessageRetentionDays();
    const fallbackAi = this.getAiOperationalRetentionDays();

    try {
      const rows = await this.runServiceRole((db) =>
        db.query<Array<{ config_key: string; config_value: unknown }>>(
          `SELECT config_key, config_value
             FROM public.system_configurations
            WHERE config_key = ANY($1::text[])`,
          [
            [
              RETENTION_RAW_RESPONSE_CONFIG_KEY,
              RETENTION_MENTOR_MESSAGE_CONFIG_KEY,
              RETENTION_AI_OPERATIONAL_CONFIG_KEY,
            ],
          ],
        ),
      );
      if (!Array.isArray(rows) || rows.length === 0) {
        return {
          rawDays: fallbackRaw,
          messageDays: fallbackMessage,
          aiDays: fallbackAi,
          source: 'fallback',
        };
      }
      const map = new Map<string, unknown>(
        rows.map((r) => [r.config_key, r.config_value]),
      );
      const clampDbInt = (
        key: string,
        min: number,
        max: number,
        fallback: number,
      ): number => {
        const val = map.get(key);
        const numeric =
          typeof val === 'number'
            ? val
            : typeof val === 'string' && /^\d+$/.test(val.trim())
              ? Number(val.trim())
              : NaN;
        if (!Number.isInteger(numeric)) {
          return fallback;
        }
        return Math.min(max, Math.max(min, numeric));
      };
      return {
        rawDays: clampDbInt(
          RETENTION_RAW_RESPONSE_CONFIG_KEY,
          MIN_RAW_RESPONSE_DAYS,
          MAX_RAW_RESPONSE_DAYS,
          fallbackRaw,
        ),
        messageDays: clampDbInt(
          RETENTION_MENTOR_MESSAGE_CONFIG_KEY,
          MIN_MENTOR_MESSAGE_DAYS,
          MAX_MENTOR_MESSAGE_DAYS,
          fallbackMessage,
        ),
        aiDays: clampDbInt(
          RETENTION_AI_OPERATIONAL_CONFIG_KEY,
          MIN_AI_OPERATIONAL_DAYS,
          MAX_AI_OPERATIONAL_DAYS,
          fallbackAi,
        ),
        source: 'system_configurations',
      };
    } catch (err) {
      const sanitized = sanitizeErrorForLog(err);
      this.logger.warn(
        `Failed to read retention windows from system_configurations; using safe bounded fallback: ${sanitized.name}: ${sanitized.message}`,
      );
      return {
        rawDays: fallbackRaw,
        messageDays: fallbackMessage,
        aiDays: fallbackAi,
        source: 'fallback',
      };
    }
  }

  async purgeExpiredData(
    options: {
      now?: Date;
      batchSize?: number;
      maxBatchesPerCycle?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<PurgeExecutionResult> {
    const startTime = Date.now();
    const now = options.now ?? new Date();
    const batchSize = Math.max(1, options.batchSize ?? 1000);
    const maxBatchesPerCycle = this.resolveMaxBatchesPerCycle(
      options.maxBatchesPerCycle,
    );
    const signal = options.signal;

    let oldestTimestamp: string | null = null;
    let purgeLagMs = 0;
    let rawAnswersPurged = 0;
    let messagesDeleted = 0;
    let aiRequestsDeleted = 0;
    let aiContextRecordsDeleted = 0;
    let outboxExpiredCount = 0;
    let batchesExecuted = 0;

    if (signal?.aborted) {
      return {
        rawAnswersPurged,
        messagesDeleted,
        aiRequestsDeleted,
        aiContextRecordsDeleted,
        outboxExpiredCount,
        oldestRetainedTimestamp: oldestTimestamp,
        purgeLagMs,
        durationMs: Date.now() - startTime,
        aborted: true,
        batchesExecuted,
      };
    }

    const { rawDays, messageDays, aiDays } =
      await this.resolveEffectiveRetentionDays();

    const rawCutoff = new Date(now.getTime() - rawDays * 24 * 60 * 60 * 1000);
    const messageCutoff = new Date(
      now.getTime() - messageDays * 24 * 60 * 60 * 1000,
    );
    const aiCutoff = new Date(now.getTime() - aiDays * 24 * 60 * 60 * 1000);

    // 1. Measure oldest retained timestamps across raw quiz answers, messages, and AI operational requests (`R08`/`R09`, `R38-PRIV-003`)
    try {
      const oldestRows = await this.runServiceRole((db) =>
        db.query<
          Array<{
            oldest?: Date | string | null;
            oldest_raw?: Date | string | null;
            oldest_msg?: Date | string | null;
            oldest_ai?: Date | string | null;
          }>
        >(
          `SELECT LEAST(
                    (SELECT min(created_at) FROM public.quiz_answers WHERE answer_text IS NOT NULL),
                    (SELECT min(created_at) FROM public.messages)
                  ) AS oldest,
                  (SELECT min(created_at) FROM public.quiz_answers WHERE answer_text IS NOT NULL) AS oldest_raw,
                  (SELECT min(created_at) FROM public.messages) AS oldest_msg,
                  (SELECT min(created_at) FROM public.ai_requests) AS oldest_ai`,
        ),
      );
      const row = Array.isArray(oldestRows) ? oldestRows[0] : undefined;
      if (row) {
        const computeLag = (
          ts: Date | string | null | undefined,
          windowDays: number,
        ): number => {
          if (!ts) return 0;
          const date = new Date(ts);
          if (Number.isNaN(date.getTime())) return 0;
          const age = now.getTime() - date.getTime();
          const expected = windowDays * 24 * 60 * 60 * 1000;
          return age > expected ? age - expected : 0;
        };
        if (row.oldest) {
          const oldestDate = new Date(row.oldest);
          oldestTimestamp = oldestDate.toISOString();
        }
        const rawTextLag =
          row.oldest_raw || row.oldest_msg
            ? Math.max(
                computeLag(row.oldest_raw, rawDays),
                computeLag(row.oldest_msg, messageDays),
              )
            : computeLag(row.oldest, Math.max(rawDays, messageDays));
        const aiLag = computeLag(row.oldest_ai, aiDays);
        purgeLagMs = Math.max(rawTextLag, aiLag);
      }
    } catch (err) {
      const sanitized = sanitizeErrorForLog(err);
      this.logger.warn(
        `Failed to inspect oldest retained timestamp: ${sanitized.name}: ${sanitized.message}`,
      );
    }

    if (purgeLagMs > PURGE_LAG_ALERT_THRESHOLD_MS) {
      this.logger.warn(
        `PURGE_LAG_ALERT: Physical retention purge lag (${Math.round(
          purgeLagMs / 3600000,
        )}h) exceeded alert threshold of 24h`,
      );
    }

    const runBoundedPurgeLoop = async (
      stepLabel: string,
      sql: string,
      params: unknown[],
    ): Promise<number> => {
      let total = 0;
      let stepBatches = 0;
      try {
        while (stepBatches < maxBatchesPerCycle && !signal?.aborted) {
          stepBatches += 1;
          batchesExecuted += 1;
          const res = await this.runServiceRole((db) =>
            db.query<Array<{ count: string | number }>>(sql, params),
          );
          const count =
            Array.isArray(res) && res[0]?.count !== undefined
              ? Number(res[0].count)
              : 0;
          total += count;
          if (count < batchSize || signal?.aborted) {
            break;
          }
        }
      } catch (err) {
        const sanitized = sanitizeErrorForLog(err);
        this.logger.error(
          `Error ${stepLabel}: ${sanitized.name}: ${sanitized.message}`,
        );
        throw err;
      }
      return total;
    };

    // 2. Physical Purge Step 1: Redact raw quiz answer text in bounded index-friendly batches
    rawAnswersPurged = await runBoundedPurgeLoop(
      'purging raw quiz answers',
      `WITH expired_by_ttl AS (
         SELECT id
           FROM public.quiz_answers
          WHERE answer_text IS NOT NULL
            AND raw_text_expires_at <= $1
          ORDER BY raw_text_expires_at ASC
          LIMIT $3
       ),
       expired_by_age AS (
         SELECT id
           FROM public.quiz_answers
          WHERE answer_text IS NOT NULL
            AND created_at <= $2
          ORDER BY created_at ASC
          LIMIT $3
       ),
       batch AS (
         SELECT id FROM expired_by_ttl
         UNION
         SELECT id FROM expired_by_age
         LIMIT $3
       ),
       purged AS (
         UPDATE public.quiz_answers
            SET answer_text = NULL,
                raw_text_purged_at = $1
          WHERE id IN (SELECT id FROM batch)
         RETURNING 1
       )
       SELECT count(*) AS count FROM purged`,
      [now, rawCutoff, batchSize],
    );

    // 3. Physical Purge Step 2: Delete expired mentor messages in bounded index-friendly batches
    if (!signal?.aborted) {
      messagesDeleted = await runBoundedPurgeLoop(
        'purging expired messages',
        `WITH expired_by_ttl AS (
           SELECT id
             FROM public.messages
            WHERE expires_at <= $1
            ORDER BY expires_at ASC
            LIMIT $3
         ),
         expired_by_age AS (
           SELECT id
             FROM public.messages
            WHERE created_at <= $2
            ORDER BY created_at ASC
            LIMIT $3
         ),
         batch AS (
           SELECT id FROM expired_by_ttl
           UNION
           SELECT id FROM expired_by_age
           LIMIT $3
         ),
         deleted AS (
           DELETE FROM public.messages
            WHERE id IN (SELECT id FROM batch)
           RETURNING 1
         )
         SELECT count(*) AS count FROM deleted`,
        [now, messageCutoff, batchSize],
      );
    }

    // 4. Physical Purge Step 3: Delete expired AI operational requests (30d ceiling) in bounded batches
    if (!signal?.aborted) {
      aiRequestsDeleted = await runBoundedPurgeLoop(
        'purging expired AI requests',
        `WITH batch AS (
           SELECT id
             FROM public.ai_requests
            WHERE created_at <= $1
            ORDER BY created_at ASC
            LIMIT $2
         ),
         deleted AS (
           DELETE FROM public.ai_requests
            WHERE id IN (SELECT id FROM batch)
           RETURNING 1
         )
         SELECT count(*) AS count FROM deleted`,
        [aiCutoff, batchSize],
      );
    }

    // 5. Physical Purge Step 4: Delete TTL-expired (or >30d ceiling) AI context memory in bounded batches
    if (!signal?.aborted) {
      aiContextRecordsDeleted = await runBoundedPurgeLoop(
        'purging expired AI context records',
        `WITH batch AS (
           SELECT id
             FROM public.ai_context_records
            WHERE valid_until < $1
               OR created_at <= $2
            ORDER BY valid_until ASC
            LIMIT $3
         ),
         deleted AS (
           DELETE FROM public.ai_context_records
            WHERE id IN (SELECT id FROM batch)
           RETURNING 1
         )
         SELECT count(*) AS count FROM deleted`,
        [now, aiCutoff, batchSize],
      );
    }

    // 6. Physical Purge Step 5: Scrub expired deletion request provider outbox entries in bounded batches
    if (!signal?.aborted) {
      outboxExpiredCount = await runBoundedPurgeLoop(
        'scrubbing expired provider outbox entries',
        `WITH batch AS (
           SELECT id
             FROM public.account_deletion_requests
            WHERE provider_cleanup_expires_at IS NOT NULL
              AND provider_cleanup_expires_at <= $1
              AND provider_cleanup <> '[]'::jsonb
            ORDER BY provider_cleanup_expires_at ASC
            LIMIT $2
         ),
         updated AS (
           UPDATE public.account_deletion_requests
              SET provider_cleanup = '[]'::jsonb,
                  provider_cleanup_expires_at = NULL,
                  updated_at = clock_timestamp()
            WHERE id IN (SELECT id FROM batch)
           RETURNING 1
         )
         SELECT count(*) AS count FROM updated`,
        [now, batchSize],
      );
    }

    const durationMs = Date.now() - startTime;

    return {
      rawAnswersPurged,
      messagesDeleted,
      aiRequestsDeleted,
      aiContextRecordsDeleted,
      outboxExpiredCount,
      oldestRetainedTimestamp: oldestTimestamp,
      purgeLagMs,
      durationMs,
      aborted: Boolean(signal?.aborted),
      batchesExecuted,
    };
  }
}
