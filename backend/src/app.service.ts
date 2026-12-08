import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectThrottlerStorage } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { MaintenanceSchedulerService } from './account/services/maintenance-scheduler.service.js';
import { QuotaGuardService } from './ai/services/quota-guard.service.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import { PostgresJobQueueConsumer } from './jobs/services/postgres-job-queue.consumer.js';
import { MetricsService } from './observability/metrics.service.js';
import { TechnologyUpdateSchedulerService } from './technology-update/services/technology-update-scheduler.service.js';

export const HEALTH_CONTRACT_VERSION = '1.5.1';
export const HEALTH_PROBE_TIMEOUT_MS = 2000;

export type HealthCheckStatus = 'ok' | 'error';
export type RedisReadinessStatus = 'ok' | 'error' | 'skipped_dev';

export type HealthResponseDTO = {
  status: 'ok' | 'unavailable';
  version: string;
  time: string;
  checks: {
    database: HealthCheckStatus;
    queue: HealthCheckStatus;
  };
};

export type ReadinessResponseDTO = {
  status: 'ready' | 'not_ready';
  version: string;
  time: string;
  checks: {
    database: HealthCheckStatus;
    queue: HealthCheckStatus;
    redis: RedisReadinessStatus;
  };
  operational: {
    daily_budget_configured: boolean;
    maintenance_enabled: boolean;
    tech_update_scheduler_enabled: boolean;
  };
};

@Injectable()
export class AppService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AppService.name);
  private readonly inFlightProbes = new Map<
    'database' | 'queue',
    Promise<boolean>
  >();

  constructor(
    private readonly dataSource: DataSource,
    @Optional()
    @Inject(PostgresJobQueueConsumer)
    private readonly jobQueueConsumer?: PostgresJobQueueConsumer,
    @Optional()
    @InjectThrottlerStorage()
    private readonly throttlerStorage?: unknown,
    @Optional()
    @Inject(QuotaGuardService)
    private readonly quotaGuard?: QuotaGuardService,
    @Optional()
    @Inject(MaintenanceSchedulerService)
    private readonly maintenanceScheduler?: MaintenanceSchedulerService,
    @Optional()
    @Inject(TechnologyUpdateSchedulerService)
    private readonly techUpdateScheduler?: TechnologyUpdateSchedulerService,
    @Optional()
    @Inject(MetricsService)
    private readonly metrics?: MetricsService,
  ) {}

  async onApplicationBootstrap() {
    if (this.dataSource.isInitialized) {
      this.logger.log('Database connected successfully');
    } else {
      this.logger.error('Database connection failed');
    }
  }

  private async runBoundedReadProbe(
    probeKey: 'database' | 'queue',
    sql: string,
    useServiceRole: boolean,
    timeoutMs = HEALTH_PROBE_TIMEOUT_MS,
  ): Promise<boolean> {
    if (!this.dataSource?.isInitialized) {
      return false;
    }

    const existing = this.inFlightProbes.get(probeKey);
    if (existing) {
      return existing;
    }

    const boundedMs = Math.max(100, Math.floor(timeoutMs));

    const executeProbe = async (): Promise<boolean> => {
      if (typeof this.dataSource.createQueryRunner === 'function') {
        const qr = this.dataSource.createQueryRunner();
        let txStarted = false;
        try {
          await qr.connect();
          await qr.startTransaction('READ COMMITTED');
          txStarted = true;
          await qr.query('SET LOCAL TRANSACTION READ ONLY');
          await qr.query(`SET LOCAL statement_timeout = ${boundedMs}`);
          if (useServiceRole) {
            await qr.query('SET LOCAL ROLE service_role');
          }
          await qr.query(sql);
          await qr.commitTransaction();
          txStarted = false;
          return true;
        } catch {
          if (txStarted) {
            try {
              await qr.rollbackTransaction();
            } catch {
              // Suppress rollback diagnostics to keep health probes silent and secret-free.
            }
          }
          return false;
        } finally {
          try {
            await qr.release();
          } catch {
            // Suppress release diagnostics.
          }
        }
      }

      await this.dataSource.query(sql);
      return true;
    };

    // Single-flight coalescing bounds the shared probe itself to `boundedMs` from
    // probe start so all joined callers observe the same timeout outcome, while
    // retaining the map entry until the underlying runner settles (preventing
    // connection pile-up; pool acquisition itself is bounded via connectionTimeoutMillis).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const rawProbe = executeProbe()
      .catch(() => false)
      .finally(() => {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        if (this.inFlightProbes.get(probeKey) === boundedOutcome) {
          this.inFlightProbes.delete(probeKey);
        }
      });

    const sharedTimeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), boundedMs);
      timer.unref?.();
    });

    const boundedOutcome = Promise.race([rawProbe, sharedTimeout]);
    this.inFlightProbes.set(probeKey, boundedOutcome);
    return boundedOutcome;
  }

  private async checkDatabase(): Promise<HealthCheckStatus> {
    const ok = await this.runBoundedReadProbe('database', 'SELECT 1', false);
    if (!ok) {
      this.logger.warn('Health check failed: database probe unavailable');
    }
    return ok ? 'ok' : 'error';
  }

  private isQueueConsumerReady(): boolean {
    const consumer = this.jobQueueConsumer;
    if (!consumer) {
      return false;
    }
    return typeof consumer.isReady !== 'function' || consumer.isReady();
  }

  private async checkQueue(): Promise<HealthCheckStatus> {
    if (!this.isQueueConsumerReady()) {
      this.logger.warn('Health check failed: queue consumer not ready');
      return 'error';
    }

    const ok = await this.runBoundedReadProbe(
      'queue',
      "SELECT 1 FROM public.ai_requests WHERE is_async = true AND status = 'queued' LIMIT 1",
      true,
    );
    if (!ok) {
      this.logger.warn('Health check failed: durable queue probe unavailable');
    }
    return ok ? 'ok' : 'error';
  }

  /**
   * Executes canonical C05 `EP-H01` (`GET /health`) readiness probes against PostgreSQL
   * and the durable `public.ai_requests` job queue. Never leaks secrets or provider metadata
   * and never writes `R24` user activity.
   */
  async getHealth(): Promise<HealthResponseDTO> {
    const [database, probedQueue] = await Promise.all([
      this.checkDatabase(),
      this.checkQueue(),
    ]);

    let queue: HealthCheckStatus = probedQueue;
    if (queue === 'ok' && !this.isQueueConsumerReady()) {
      this.logger.warn(
        'Health check failed: queue consumer became unready during probe',
      );
      queue = 'error';
    }

    const healthy = database === 'ok' && queue === 'ok';
    const payload: HealthResponseDTO = {
      status: healthy ? 'ok' : 'unavailable',
      version: HEALTH_CONTRACT_VERSION,
      time: new Date().toISOString(),
      checks: {
        database,
        queue,
      },
    };

    if (!healthy) {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }

  private async checkRedis(): Promise<RedisReadinessStatus> {
    const storage = this.throttlerStorage as
      Partial<Pick<RedisThrottlerStorage, 'ping'>> | undefined;
    if (!storage || typeof storage.ping !== 'function') {
      return 'skipped_dev';
    }
    return storage.ping();
  }

  /**
   * Executes deep operational readiness checks (`GET /ready`, `R38-OBS-002`):
   * - PostgreSQL database connectivity (`database`)
   * - Durable job queue consumer liveness + queue readability (`queue`)
   * - Fail-closed Redis connectivity (`redis`)
   * - Non-secret operational status flags (`daily_budget_configured`, schedulers)
   */
  async getReadiness(): Promise<ReadinessResponseDTO> {
    const [database, probedQueue, redis, budgetStatus] = await Promise.all([
      this.checkDatabase(),
      this.checkQueue(),
      this.checkRedis(),
      this.quotaGuard
        ? this.quotaGuard.getBudgetReadinessStatus().catch(() => ({
            dailyCeilingConfigured: false,
            monthlyCeilingConfigured: false,
          }))
        : Promise.resolve({
            dailyCeilingConfigured: false,
            monthlyCeilingConfigured: false,
          }),
    ]);

    let queue: HealthCheckStatus = probedQueue;
    if (queue === 'ok' && !this.isQueueConsumerReady()) {
      queue = 'error';
    }

    this.metrics?.setDependencyReady('database', database === 'ok');
    this.metrics?.setDependencyReady('queue', queue === 'ok');
    this.metrics?.setDependencyReady('redis', redis !== 'error');
    this.metrics?.setDailyBudgetConfigured(budgetStatus.dailyCeilingConfigured);
    if (
      this.metrics &&
      this.quotaGuard &&
      typeof this.quotaGuard.refreshOperationalBudgetMetrics === 'function'
    ) {
      await this.quotaGuard
        .refreshOperationalBudgetMetrics()
        .catch(() => undefined);
    }

    const ready =
      database === 'ok' &&
      queue === 'ok' &&
      (redis === 'ok' || redis === 'skipped_dev');

    const payload: ReadinessResponseDTO = {
      status: ready ? 'ready' : 'not_ready',
      version: HEALTH_CONTRACT_VERSION,
      time: new Date().toISOString(),
      checks: {
        database,
        queue,
        redis,
      },
      operational: {
        daily_budget_configured: budgetStatus.dailyCeilingConfigured,
        maintenance_enabled: Boolean(this.maintenanceScheduler?.enabled),
        tech_update_scheduler_enabled: Boolean(
          this.techUpdateScheduler?.schedulerEnabled,
        ),
      },
    };

    if (!ready) {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
