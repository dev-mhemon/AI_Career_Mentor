import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type QueryRunner } from 'typeorm';
import { sanitizeErrorNameForLog } from '../../common/redact.js';
import { DatabaseService } from '../../auth/services/database.service.js';
import {
  readDatabaseRuntimeConfiguration,
  readMaintenanceSchedulerConfiguration,
} from '../../config.js';
import { MetricsService } from '../../observability/metrics.service.js';
import {
  PrivacyRetentionService,
  type PurgeExecutionResult,
} from './privacy-retention.service.js';
import {
  ProviderCleanupService,
  type OutboxBatchResult,
} from './provider-cleanup.service.js';

/**
 * Distinct PostgreSQL session advisory lock keys (`pg_try_advisory_lock(classid, objid)`)
 * ensuring retention purge and provider cleanup outbox runs never overlap across replicas
 * and never block each other.
 */
export const RETENTION_PURGE_ADVISORY_LOCK_KEY = [840_100, 1] as const;
export const PROVIDER_CLEANUP_ADVISORY_LOCK_KEY = [840_100, 2] as const;

export type MaintenanceJobName = 'retention_purge' | 'provider_cleanup';

export type MaintenanceRunOutcome<T> =
  | {
      job: MaintenanceJobName;
      status: 'completed';
      durationMs: number;
      result: T;
    }
  | {
      job: MaintenanceJobName;
      status: 'skipped_locked' | 'skipped_in_flight' | 'skipped_shutting_down';
      durationMs: number;
    }
  | {
      job: MaintenanceJobName;
      status: 'failed';
      durationMs: number;
      errorName: string;
    };

type AdvisoryLockRunner = Pick<QueryRunner, 'connect' | 'query' | 'release'>;

interface AdvisoryLockRow {
  locked?: boolean;
}

/**
 * Coordinates automated background execution of:
 * 1. `PrivacyRetentionService.purgeExpiredData()` (`R08`, `R09`, PRD §52)
 * 2. `ProviderCleanupService.processOutboxBatch()` (`R35`)
 *
 * Guarantees (`R34`):
 * - Separate PostgreSQL distributed advisory locks per job (`pg_try_advisory_lock` /
 *   `pg_advisory_unlock`) pinned to a dedicated `QueryRunner` connection.
 * - Per-job in-process non-overlap guards prevent overlapping ticks on a single instance.
 * - Advisory locks and connections are always released in `finally`, even after errors.
 * - Graceful shutdown cancels timers and awaits in-flight runs cleanly.
 * - Sanitized structured logs emit only job metadata and aggregate counts (zero PII).
 * - Fails closed in production if disabled or misconfigured; defaults to disabled in
 *   non-production (`development`, `test`, `staging`) so tests never trigger destructive purges.
 */
@Injectable()
export class MaintenanceSchedulerService
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnModuleDestroy
{
  private readonly logger = new Logger(MaintenanceSchedulerService.name);

  readonly enabled: boolean;
  readonly retentionPurgeIntervalMs: number;
  readonly providerCleanupIntervalMs: number;
  readonly retentionBatchSize: number;
  readonly providerCleanupBatchSize: number;

  private retentionTimer: ReturnType<typeof setInterval> | null = null;
  private providerCleanupTimer: ReturnType<typeof setInterval> | null = null;
  private isShuttingDown = false;
  private activeRetentionRun: Promise<
    MaintenanceRunOutcome<PurgeExecutionResult>
  > | null = null;
  private activeRetentionAbortController: AbortController | null = null;
  private activeProviderCleanupRun: Promise<
    MaintenanceRunOutcome<OutboxBatchResult>
  > | null = null;

  private readonly configService?: ConfigService;
  private readonly directDatabaseUrl: string | null;
  private readonly mainDatabaseTransactionPooled: boolean;
  private directDataSource: DataSource | null = null;
  private directDataSourceInitPromise: Promise<DataSource> | null = null;

  constructor(
    @Inject(PrivacyRetentionService)
    private readonly privacyRetention: PrivacyRetentionService,
    @Inject(ProviderCleanupService)
    private readonly providerCleanup: ProviderCleanupService,
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
    @Optional()
    @Inject(DataSource)
    private readonly dataSource?: DataSource,
    @Optional()
    @Inject(ConfigService)
    configService?: ConfigService,
    @Optional()
    @Inject(MetricsService)
    private readonly metrics?: MetricsService,
  ) {
    this.configService = configService;
    const cfg = readMaintenanceSchedulerConfiguration(configService ?? {});
    this.enabled = cfg.enabled;
    this.retentionPurgeIntervalMs = cfg.retentionPurgeIntervalMs;
    this.providerCleanupIntervalMs = cfg.providerCleanupIntervalMs;
    this.retentionBatchSize = cfg.retentionBatchSize;
    this.providerCleanupBatchSize = cfg.providerCleanupBatchSize;
    const directRaw = configService?.get<string>('DATABASE_DIRECT_URL')?.trim();
    this.directDatabaseUrl =
      directRaw && directRaw.length > 0 ? directRaw : null;
    const poolMode = configService
      ?.get<string>('DB_POOL_MODE')
      ?.trim()
      .toLowerCase();
    const dbPort = String(
      configService?.get<string | number>('DB_PORT') ?? '',
    ).trim();
    const dbHost = String(configService?.get<string>('DB_HOST') ?? '')
      .trim()
      .toLowerCase();
    const dbUrl = String(configService?.get<string>('DATABASE_URL') ?? '')
      .trim()
      .toLowerCase();
    this.mainDatabaseTransactionPooled =
      poolMode === 'transaction' ||
      dbPort === '6543' ||
      dbHost.includes('pooler') ||
      dbHost.includes('pgbouncer') ||
      dbUrl.includes(':6543/') ||
      dbUrl.includes('pooler') ||
      dbUrl.includes('pgbouncer');
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.assertQueryRunnerCapable();
    this.startTimers();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.shutdown();
  }

  async onModuleDestroy(): Promise<void> {
    await this.shutdown();
  }

  hasActiveTimers(): boolean {
    return this.retentionTimer !== null || this.providerCleanupTimer !== null;
  }

  private assertQueryRunnerCapable(): void {
    if (this.mainDatabaseTransactionPooled && !this.directDatabaseUrl) {
      throw new Error(
        'MaintenanceSchedulerService requires DATABASE_DIRECT_URL when the primary database uses transaction pooling',
      );
    }
    if (this.directDatabaseUrl) {
      return;
    }
    const hasDataSourceRunner =
      typeof this.dataSource?.createQueryRunner === 'function';
    const hasDatabaseRunner =
      typeof this.database?.createQueryRunner === 'function';
    if (!hasDataSourceRunner && !hasDatabaseRunner) {
      throw new Error(
        'MaintenanceSchedulerService requires a PostgreSQL QueryRunner factory for distributed advisory locks',
      );
    }
  }

  protected buildDirectLockDataSourceOptions(connectionString: string) {
    const dbRuntime = readDatabaseRuntimeConfiguration(
      this.configService ?? {},
    );
    return {
      type: 'postgres' as const,
      url: connectionString,
      ssl: dbRuntime.ssl,
      extra: {
        max: 2,
        idleTimeoutMillis: dbRuntime.idleTimeoutMillis,
        connectionTimeoutMillis: dbRuntime.connectionTimeoutMillis,
        statement_timeout: dbRuntime.statementTimeoutMs,
        idle_in_transaction_session_timeout:
          dbRuntime.idleInTransactionSessionTimeoutMs,
      },
      entities: [],
      migrations: [],
      migrationsRun: false,
      synchronize: false,
    };
  }

  protected async getOrCreateDirectDataSource(
    connectionString: string,
  ): Promise<DataSource> {
    if (this.directDataSource?.isInitialized) {
      return this.directDataSource;
    }
    if (!this.directDataSourceInitPromise) {
      const ds = new DataSource(
        this.buildDirectLockDataSourceOptions(connectionString),
      );
      this.directDataSourceInitPromise = ds
        .initialize()
        .then((initialized) => {
          this.directDataSource = initialized;
          return initialized;
        })
        .catch((err) => {
          this.directDataSourceInitPromise = null;
          throw err;
        });
    }
    return this.directDataSourceInitPromise;
  }

  private async createLockRunner(): Promise<AdvisoryLockRunner> {
    if (this.mainDatabaseTransactionPooled && !this.directDatabaseUrl) {
      throw new Error(
        'MaintenanceSchedulerService refuses session advisory locks over transaction-pooled connections without DATABASE_DIRECT_URL',
      );
    }
    if (this.directDatabaseUrl) {
      const directDs = await this.getOrCreateDirectDataSource(
        this.directDatabaseUrl,
      );
      return directDs.createQueryRunner();
    }
    if (typeof this.dataSource?.createQueryRunner === 'function') {
      return this.dataSource.createQueryRunner();
    }
    if (typeof this.database?.createQueryRunner === 'function') {
      return this.database.createQueryRunner();
    }
    throw new Error(
      'MaintenanceSchedulerService requires a PostgreSQL QueryRunner factory for distributed advisory locks',
    );
  }

  private startTimers(): void {
    if (this.isShuttingDown) {
      return;
    }
    if (!this.retentionTimer) {
      this.retentionTimer = setInterval(() => {
        void this.runRetentionPurge();
      }, this.retentionPurgeIntervalMs);
      if (typeof this.retentionTimer.unref === 'function') {
        this.retentionTimer.unref();
      }
    }
    if (!this.providerCleanupTimer) {
      this.providerCleanupTimer = setInterval(() => {
        void this.runProviderCleanup();
      }, this.providerCleanupIntervalMs);
      if (typeof this.providerCleanupTimer.unref === 'function') {
        this.providerCleanupTimer.unref();
      }
    }
    this.logger.log(
      JSON.stringify({
        event: 'maintenance_scheduler_started',
        retentionPurgeIntervalMs: this.retentionPurgeIntervalMs,
        providerCleanupIntervalMs: this.providerCleanupIntervalMs,
        retentionBatchSize: this.retentionBatchSize,
        providerCleanupBatchSize: this.providerCleanupBatchSize,
      }),
    );
  }

  private stopTimers(): void {
    if (this.retentionTimer) {
      clearInterval(this.retentionTimer);
      this.retentionTimer = null;
    }
    if (this.providerCleanupTimer) {
      clearInterval(this.providerCleanupTimer);
      this.providerCleanupTimer = null;
    }
  }

  private async shutdown(drainTimeoutMs = 10_000): Promise<void> {
    this.isShuttingDown = true;
    this.stopTimers();
    if (this.activeRetentionAbortController) {
      this.activeRetentionAbortController.abort();
    }
    const pending: Array<Promise<unknown>> = [];
    if (this.activeRetentionRun) {
      pending.push(this.activeRetentionRun);
    }
    if (this.activeProviderCleanupRun) {
      pending.push(this.activeProviderCleanupRun);
    }
    if (pending.length > 0) {
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled(pending),
          new Promise<void>((resolve) => {
            timeoutHandle = setTimeout(resolve, Math.max(1, drainTimeoutMs));
            timeoutHandle.unref?.();
          }),
        ]);
      } finally {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
        }
      }
    }
    if (this.directDataSource) {
      const dsToClose = this.directDataSource;
      this.directDataSource = null;
      this.directDataSourceInitPromise = null;
      try {
        if (dsToClose.isInitialized) {
          await dsToClose.destroy();
        }
      } catch {
        // Ignore direct DataSource shutdown errors during teardown.
      }
    }
  }

  /**
   * Executes one bounded privacy retention purge cycle under its dedicated PostgreSQL
   * advisory lock (`RETENTION_PURGE_ADVISORY_LOCK_KEY`).
   */
  runRetentionPurge(): Promise<MaintenanceRunOutcome<PurgeExecutionResult>> {
    return this.executeLockedJob(
      'retention_purge',
      RETENTION_PURGE_ADVISORY_LOCK_KEY,
      () => this.activeRetentionRun,
      (run) => {
        this.activeRetentionRun = run;
      },
      async () => {
        const controller = new AbortController();
        this.activeRetentionAbortController = controller;
        if (this.isShuttingDown) {
          controller.abort();
        }
        try {
          const result = await this.privacyRetention.purgeExpiredData({
            batchSize: this.retentionBatchSize,
            signal: controller.signal,
          });
          this.metrics?.recordRetentionPurge(
            result.aborted ? 'aborted' : 'completed',
            result.purgeLagMs,
          );
          return result;
        } finally {
          if (this.activeRetentionAbortController === controller) {
            this.activeRetentionAbortController = null;
          }
        }
      },
      (res) => ({
        rawAnswersPurged: res.rawAnswersPurged,
        messagesDeleted: res.messagesDeleted,
        aiRequestsDeleted: res.aiRequestsDeleted,
        aiContextRecordsDeleted: res.aiContextRecordsDeleted,
        outboxExpiredCount: res.outboxExpiredCount,
        purgeLagMs: res.purgeLagMs,
      }),
    );
  }

  /**
   * Executes one bounded provider cleanup outbox batch cycle under its dedicated PostgreSQL
   * advisory lock (`PROVIDER_CLEANUP_ADVISORY_LOCK_KEY`).
   */
  runProviderCleanup(): Promise<MaintenanceRunOutcome<OutboxBatchResult>> {
    return this.executeLockedJob(
      'provider_cleanup',
      PROVIDER_CLEANUP_ADVISORY_LOCK_KEY,
      () => this.activeProviderCleanupRun,
      (run) => {
        this.activeProviderCleanupRun = run;
      },
      () =>
        this.providerCleanup.processOutboxBatch({
          batchSize: this.providerCleanupBatchSize,
        }),
      (res) => ({
        processedRequests: res.processedRequests,
        entriesAttempted: res.entriesAttempted,
        entriesSucceeded: res.entriesSucceeded,
        entriesFailed: res.entriesFailed,
        entriesExpired: res.entriesExpired,
      }),
    );
  }

  private executeLockedJob<T>(
    job: MaintenanceJobName,
    lockKey: readonly [number, number],
    getActive: () => Promise<MaintenanceRunOutcome<T>> | null,
    setActive: (run: Promise<MaintenanceRunOutcome<T>> | null) => void,
    work: () => Promise<T>,
    summarizeMetrics: (result: T) => Record<string, number>,
  ): Promise<MaintenanceRunOutcome<T>> {
    if (this.isShuttingDown) {
      return Promise.resolve({
        job,
        status: 'skipped_shutting_down',
        durationMs: 0,
      });
    }
    if (getActive() !== null) {
      this.logger.log(
        JSON.stringify({
          event: 'maintenance_job',
          job,
          status: 'skipped_in_flight',
          durationMs: 0,
        }),
      );
      return Promise.resolve({
        job,
        status: 'skipped_in_flight',
        durationMs: 0,
      });
    }

    const startedAt = Date.now();
    const runPromise: Promise<MaintenanceRunOutcome<T>> = (async (): Promise<
      MaintenanceRunOutcome<T>
    > => {
      let qr: AdvisoryLockRunner | null = null;
      let lockAcquired = false;
      try {
        qr = await this.createLockRunner();
        await qr.connect();
        const rawRows = (await qr.query(
          'SELECT pg_try_advisory_lock($1::int, $2::int) AS locked',
          [lockKey[0], lockKey[1]],
        )) as AdvisoryLockRow[] | undefined;
        const acquired = Array.isArray(rawRows) && rawRows[0]?.locked === true;
        if (!acquired) {
          const durationMs = Date.now() - startedAt;
          this.logger.log(
            JSON.stringify({
              event: 'maintenance_job',
              job,
              status: 'skipped_locked',
              durationMs,
            }),
          );
          return {
            job,
            status: 'skipped_locked',
            durationMs,
          };
        }
        lockAcquired = true;

        const result = await work();
        const durationMs = Date.now() - startedAt;
        this.logger.log(
          JSON.stringify({
            event: 'maintenance_job',
            job,
            status: 'completed',
            durationMs,
            ...summarizeMetrics(result),
          }),
        );
        return {
          job,
          status: 'completed',
          durationMs,
          result,
        };
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const errorName = sanitizeErrorNameForLog(error, 'Error');
        this.logger.error(
          JSON.stringify({
            event: 'maintenance_job',
            job,
            status: 'failed',
            durationMs,
            errorName,
          }),
        );
        return {
          job,
          status: 'failed',
          durationMs,
          errorName,
        };
      } finally {
        if (lockAcquired && qr) {
          try {
            await qr.query('SELECT pg_advisory_unlock($1::int, $2::int)', [
              lockKey[0],
              lockKey[1],
            ]);
          } catch {
            // PostgreSQL releases session-level advisory locks automatically on disconnect.
          }
        }
        if (qr) {
          try {
            await qr.release();
          } catch {
            // Ignore connection release errors on closed sockets.
          }
        }
      }
    })().finally(() => {
      if (getActive() === runPromise) {
        setActive(null);
      }
    });

    setActive(runPromise);
    return runPromise;
  }
}
