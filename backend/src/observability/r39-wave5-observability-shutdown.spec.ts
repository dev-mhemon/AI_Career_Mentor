import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { AppController } from '../app.controller.js';
import { AppService } from '../app.service.js';
import { QuotaGuardService } from '../ai/services/quota-guard.service.js';
import { configureHttp } from '../common/http.js';
import { PostgresJobQueueConsumer } from '../jobs/services/postgres-job-queue.consumer.js';
import { TechnologyUpdateSchedulerService } from '../technology-update/services/technology-update-scheduler.service.js';
import { MetricsController } from './metrics.controller.js';
import { MetricsService } from './metrics.service.js';
import { getCurrentRequestId } from './request-context.js';
import type { DatabaseService } from '../auth/services/database.service.js';
import type { AiGatewayService } from '../ai/services/ai-gateway.service.js';
import type { TechnologyUpdateSourceService } from '../technology-update/services/technology-update-source.service.js';

@Controller('obs-probe')
class ObservabilityProbeController {
  @Get()
  probe() {
    return { requestId: getCurrentRequestId() };
  }
}

describe('R39 Wave 5 — Observability, Readiness & Graceful Shutdown (R38-OBS-001, R38-OBS-002)', () => {
  it('correlates X-Request-Id & traceparent through AsyncLocalStorage and exports Prometheus /metrics with token protection', async () => {
    const metrics = new MetricsService();
    const config = {
      get: vi.fn((k: string) =>
        k === 'METRICS_AUTH_TOKEN' ? 'r39-metrics-bearer-token' : undefined,
      ),
    } as unknown as ConfigService;

    const moduleRef = await Test.createTestingModule({
      controllers: [ObservabilityProbeController, MetricsController],
      providers: [
        { provide: MetricsService, useValue: metrics },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();

    try {
      const inboundId = '11111111-2222-4333-8444-555555555555';
      const traceparent =
        '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
      const probeRes = await request(app.getHttpServer())
        .get('/api/v1/obs-probe')
        .set('X-Request-Id', inboundId)
        .set('traceparent', traceparent)
        .expect(200);

      expect(probeRes.headers['x-request-id']).toBe(inboundId);
      expect(probeRes.headers['traceparent']).toBe(traceparent);
      expect(probeRes.body.data.requestId).toBe(inboundId);

      // /metrics rejects unauthenticated requests when METRICS_AUTH_TOKEN is configured
      await request(app.getHttpServer()).get('/metrics').expect(401);

      // /metrics serves Prometheus text exposition with valid bearer token
      metrics.recordAiCall({
        task: 'mentor_chat',
        status: 'succeeded',
        fallbackUsed: false,
        latencyMs: 420,
        inputUnits: 120,
        outputUnits: 80,
      });
      metrics.recordRetentionPurge('completed', 120_000);

      const metricsRes = await request(app.getHttpServer())
        .get('/metrics')
        .set('Authorization', 'Bearer r39-metrics-bearer-token')
        .expect(200);
      expect(metricsRes.headers['content-type']).toContain('text/plain');
      expect(metricsRes.text).toContain('acm_http_requests_total');
      expect(metricsRes.text).toContain('acm_ai_requests_total');
      expect(metricsRes.text).toContain('acm_retention_purge_lag_seconds 120');
    } finally {
      await app.close();
    }
  });

  it('serves GET /ready (200 ready / 503 not_ready on Redis or DB failure) while preserving GET /health contract', async () => {
    let dbOk = true;
    let redisStatus: 'ok' | 'error' | 'skipped_dev' = 'ok';
    const dataSource = {
      isInitialized: true,
      query: vi.fn(async () => {
        if (!dbOk) throw new Error('DB_DOWN');
        return [{ '?column?': 1 }];
      }),
    } as unknown as DataSource;
    const queueConsumer = {
      isReady: vi.fn(() => true),
    } as unknown as PostgresJobQueueConsumer;
    const throttlerStorage = {
      ping: vi.fn(async () => redisStatus),
    };
    const quotaGuard = {
      getBudgetReadinessStatus: vi.fn(async () => ({
        dailyCeilingConfigured: false,
        monthlyCeilingConfigured: false,
      })),
    } as unknown as QuotaGuardService;
    const metrics = new MetricsService();

    const moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: DataSource, useValue: dataSource },
        { provide: PostgresJobQueueConsumer, useValue: queueConsumer },
        { provide: getStorageToken(), useValue: throttlerStorage },
        { provide: QuotaGuardService, useValue: quotaGuard },
        { provide: MetricsService, useValue: metrics },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();

    try {
      // 1. All healthy -> /health 200 & /ready 200
      const healthRes = await request(app.getHttpServer())
        .get('/health')
        .expect(200);
      expect(healthRes.body.status).toBe('ok');
      expect(healthRes.body.checks).toEqual({ database: 'ok', queue: 'ok' });

      const readyRes = await request(app.getHttpServer())
        .get('/ready')
        .expect(200);
      expect(readyRes.body.status).toBe('ready');
      expect(readyRes.body.checks).toEqual({
        database: 'ok',
        queue: 'ok',
        redis: 'ok',
      });
      expect(readyRes.body.operational.daily_budget_configured).toBe(false);

      // 2. Redis down -> /ready returns 503 not_ready (fails closed), recovers when Redis returns
      redisStatus = 'error';
      const redisDownRes = await request(app.getHttpServer())
        .get('/ready')
        .expect(503);
      expect(redisDownRes.body.status).toBe('not_ready');
      expect(redisDownRes.body.checks.redis).toBe('error');

      redisStatus = 'ok';
      await request(app.getHttpServer()).get('/ready').expect(200);

      // 3. DB down -> both /health and /ready return 503
      dbOk = false;
      const dbDownHealth = await request(app.getHttpServer())
        .get('/health')
        .expect(503);
      expect(dbDownHealth.body.status).toBe('unavailable');
      const dbDownReady = await request(app.getHttpServer())
        .get('/ready')
        .expect(503);
      expect(dbDownReady.body.status).toBe('not_ready');
      expect(dbDownReady.body.checks.database).toBe('error');
    } finally {
      await app.close();
    }
  });

  it('aborts hanging in-flight worker jobs and bounds TechnologyUpdateSchedulerService teardown cleanly (R38-OBS-002)', async () => {
    const db = {
      transaction: vi.fn(),
      query: vi.fn(),
    } as unknown as DatabaseService;
    const consumer = new PostgresJobQueueConsumer(db);

    let capturedSignal: AbortSignal | undefined;
    const hangingJobPromise = consumer.processClaimedJob(
      {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '22222222-2222-4222-8222-222222222222',
        task: 'roadmap_generate',
        feature_key: 'roadmap_generator',
        job_kind: 'roadmap_generate',
        status: 'preparing',
        attempt_count: 1,
        locked_by: consumer.workerId,
        locked_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        language: 'en',
        subject_type: 'career_goal',
        subject_id: '33333333-3333-4333-8333-333333333333',
        idempotency_key: null,
        input_payload: {},
      },
      {
        execute: (_job, signal) =>
          new Promise((_resolve, reject) => {
            capturedSignal = signal;
            signal.addEventListener('abort', () =>
              reject(new Error('ABORTED')),
            );
          }),
        persistArtifact: vi.fn(),
      },
    );
    (
      consumer as unknown as { activeJobPromises: Set<Promise<void>> }
    ).activeJobPromises.add(hangingJobPromise.then(() => undefined));

    const startedAt = Date.now();
    await consumer.shutdown(50);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(1_000);
    expect(capturedSignal?.aborted).toBe(true);
    await expect(hangingJobPromise).resolves.toMatchObject({
      outcome: 'fence_lost',
    });

    // TechnologyUpdateSchedulerService bounded shutdown
    const techScheduler = new TechnologyUpdateSchedulerService(
      {} as DataSource,
      {} as AiGatewayService,
      {} as TechnologyUpdateSourceService,
    );
    (
      techScheduler as unknown as { activeSweepPromise: Promise<unknown> }
    ).activeSweepPromise = new Promise(() => {
      // intentionally never resolves
    });
    const techStart = Date.now();
    await techScheduler.onModuleDestroy(40);
    expect(Date.now() - techStart).toBeLessThan(1_000);
  });

  it('ships deployable Prometheus alert rules covering C08 §19.1, R08 purge lag, and Redis/DB readiness', () => {
    const yaml = readFileSync(
      resolve(process.cwd(), '../ops/monitoring/prometheus-alerts.yml'),
      'utf8',
    );
    expect(yaml).toContain('DependencyDatabaseNotReady');
    expect(yaml).toContain('DependencyRedisNotReady');
    expect(yaml).toContain('AiFailureRateWarning');
    expect(yaml).toContain('AiFailureRateCritical');
    expect(yaml).toContain('AiFallbackRateWarning');
    expect(yaml).toContain('AiFallbackRateCritical');
    expect(yaml).toContain('RetentionPurgeLagExceeded24h');
    expect(yaml).toContain('AiDailyBudgetCeilingUnconfigured');
  });
});
