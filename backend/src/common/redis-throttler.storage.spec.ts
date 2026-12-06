import 'reflect-metadata';
import { Controller, Get, HttpException, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { SkipThrottle, Throttle, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { AppThrottlerGuard } from './app-throttler.guard.js';
import { configureHttp } from './http.js';
import {
  buildThrottlerRedisKeys,
  computeRedisClusterHashSlot,
  RedisThrottlerStorage,
  type ThrottlerRedisClient,
} from './redis-throttler.storage.js';

@Controller()
class GlobalThrottleProbeController {
  @SkipThrottle()
  @Get('health')
  health() {
    return {
      status: 'ok',
      version: 'test',
      time: new Date().toISOString(),
      checks: { database: 'ok', queue: 'ok' },
    };
  }

  @Post('auth/register')
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  register() {
    return { registered: true };
  }

  @Post('auth/login')
  login() {
    return { loggedIn: true };
  }

  @Get('profile')
  profile() {
    return { user: 'probe' };
  }

  @Get('roadmaps')
  roadmaps() {
    return { items: [] };
  }
}

function makeStubRedisClient(evalImpl: ThrottlerRedisClient['eval']): {
  client: ThrottlerRedisClient;
  destroySpy: ReturnType<typeof vi.fn>;
} {
  const destroySpy = vi.fn();
  const client: ThrottlerRedisClient = {
    isReady: true,
    isOpen: true,
    connect: vi.fn().mockResolvedValue(undefined),
    eval: vi.fn(evalImpl),
    close: vi.fn().mockResolvedValue(undefined),
    destroy: destroySpy,
  };
  return { client, destroySpy };
}

describe('SEC-W4-002 — RedisThrottlerStorage Late-Rejection Lifecycle & Fail-Closed Safety', () => {
  it('succeeds when Redis resolves before timeout', async () => {
    const { client } = makeStubRedisClient(async () => [1, 60_000, 0, 0]);
    const storage = new RedisThrottlerStorage({
      redisUrl: 'redis://127.0.0.1:6379',
      timeoutMs: 100,
      isProduction: true,
      clientFactory: () => client,
    });

    const record = await storage.increment('k1', 60_000, 10, 0, 'default');
    expect(record).toEqual({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    await storage.onModuleDestroy();
  });

  it('fails closed with 503 when Redis rejects before timeout', async () => {
    const { client } = makeStubRedisClient(async () => {
      throw new Error('REDIS_CONN_RESET');
    });
    const storage = new RedisThrottlerStorage({
      redisUrl: 'redis://127.0.0.1:6379',
      timeoutMs: 100,
      isProduction: true,
      clientFactory: () => client,
    });

    await expect(
      storage.increment('k1', 60_000, 10, 0, 'default'),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof HttpException && err.getStatus() === 503,
    );
    await storage.onModuleDestroy();
  });

  it('handles Redis timeout + late rejection + late resolution + repeated concurrent failures with ZERO unhandledRejection events', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      let factoryCount = 0;
      const destroySpies: Array<ReturnType<typeof vi.fn>> = [];

      const storage = new RedisThrottlerStorage({
        redisUrl: 'redis://127.0.0.1:6379',
        timeoutMs: 25,
        isProduction: true,
        clientFactory: () => {
          factoryCount += 1;
          const callIndex = factoryCount;
          const { client, destroySpy } = makeStubRedisClient(() => {
            if (callIndex % 2 === 1) {
              // Late rejection AFTER timeout
              return new Promise((_resolve, reject) => {
                setTimeout(
                  () => reject(new Error(`LATE_REDIS_REJECT_${callIndex}`)),
                  55,
                );
              });
            }
            // Late resolution AFTER timeout
            return new Promise((resolve) => {
              setTimeout(() => resolve([99, 60_000, 0, 0]), 55);
            });
          });
          destroySpies.push(destroySpy);
          return client;
        },
      });

      // 1. Single timeout + late rejection
      await expect(
        storage.increment('late-reject', 60_000, 10, 0, 'default'),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof HttpException && err.getStatus() === 503,
      );

      // 2. Single timeout + late resolution (must discard late result & retire stalled client)
      await expect(
        storage.increment('late-resolve', 60_000, 10, 0, 'default'),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof HttpException && err.getStatus() === 503,
      );

      // 3. Repeated concurrent late failures
      const concurrentResults = await Promise.allSettled(
        Array.from({ length: 8 }, (_, idx) =>
          storage.increment(`burst-${idx}`, 60_000, 10, 0, 'default'),
        ),
      );
      expect(
        concurrentResults.every(
          (r) =>
            r.status === 'rejected' &&
            r.reason instanceof HttpException &&
            r.reason.getStatus() === 503,
        ),
      ).toBe(true);

      // Wait for ALL late rejections and resolutions to settle
      await new Promise((r) => setTimeout(r, 120));

      expect(unhandled).toEqual([]);
      // Every timed-out client was retired via destroy()
      expect(destroySpies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
      await storage.onModuleDestroy();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('never silently falls back to in-memory throttling in production when Redis URL is absent', async () => {
    const storage = new RedisThrottlerStorage({
      isProduction: true,
    });
    await expect(
      storage.increment('prod-no-redis', 60_000, 10, 0, 'default'),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof HttpException && err.getStatus() === 503,
    );
  });
});

describe('SEC-W4-005 — Redis Cluster Hash-Tag Keys & Global AppThrottlerGuard', () => {
  it('colocates KEYS[1] and KEYS[2] in the same Redis Cluster hash slot while isolating callers and stripping braces', () => {
    const pairs = [
      buildThrottlerRedisKeys(
        'throttle:v1',
        'default',
        'global:default:ip:10.0.0.1',
      ),
      buildThrottlerRedisKeys(
        'throttle:v1',
        'default',
        'global:default:ip:10.0.0.2',
      ),
      buildThrottlerRedisKeys('throttle:v1', 'auth', 'injected}{hot}key'),
    ];

    for (const pair of pairs) {
      const slot1 = computeRedisClusterHashSlot(pair.hitKey);
      const slot2 = computeRedisClusterHashSlot(pair.blockKey);
      expect(slot1).toBe(slot2);
      expect(slot1).toBeGreaterThanOrEqual(0);
      expect(slot1).toBeLessThan(16384);
    }

    // Brace injection sanitized so hash tag is never terminated early
    expect(pairs[2]!.hashTag).toBe('{auth:injected__hot_key}');

    // Distinct callers do NOT collapse into a single global hot key
    const slots = new Set(
      Array.from({ length: 20 }, (_, i) =>
        computeRedisClusterHashSlot(
          buildThrottlerRedisKeys('throttle:v1', 'default', `ip:203.0.113.${i}`)
            .hitKey,
        ),
      ),
    );
    expect(slots.size).toBeGreaterThan(10);
  });

  it('enforces global rate limits across /api/v1/* routes, preserves route-specific register limits without double-counting, excludes /health, ignores untrusted X-Forwarded-For, and fails closed on Redis outage', async () => {
    const storage = new RedisThrottlerStorage({ isProduction: false });
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: 4 }],
          storage,
        }),
      ],
      controllers: [GlobalThrottleProbeController],
      providers: [
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();

    try {
      // 1. /health is deliberately excluded (@SkipThrottle)
      for (let i = 0; i < 6; i++) {
        const healthRes = await request(app.getHttpServer()).get('/health');
        expect(healthRes.status).toBe(200);
      }

      // 2. Route-specific POST /api/v1/auth/register limit = 2 (no double-counting: 2 succeed, 3rd returns 429)
      const r1 = await request(app.getHttpServer()).post(
        '/api/v1/auth/register',
      );
      const r2 = await request(app.getHttpServer()).post(
        '/api/v1/auth/register',
      );
      const r3 = await request(app.getHttpServer()).post(
        '/api/v1/auth/register',
      );
      expect(r1.status).toBe(201);
      expect(r2.status).toBe(201);
      expect(r3.status).toBe(429);
      expect(r3.body.error.code).toBe('RATE_LIMITED');
      expect(Number.isInteger(r3.body.error.retryAfterSeconds)).toBe(true);
      expect(r3.headers['retry-after']).toBe(
        String(r3.body.error.retryAfterSeconds),
      );

      // 3. Rotating across protected routes (/profile, /roadmaps, /auth/login) AND spoofing
      // untrusted X-Forwarded-For hits the exact same global bucket (limit = 4 -> 4 pass, 5th returns 429)
      const g1 = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('X-Forwarded-For', '198.51.100.1');
      const g2 = await request(app.getHttpServer())
        .get('/api/v1/roadmaps')
        .set('X-Forwarded-For', '198.51.100.2');
      const g3 = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '198.51.100.3');
      const g4 = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('X-Forwarded-For', '198.51.100.4');
      const g5 = await request(app.getHttpServer())
        .get('/api/v1/roadmaps')
        .set('X-Forwarded-For', '198.51.100.5');

      expect(g1.status).toBe(200);
      expect(g2.status).toBe(200);
      expect(g3.status).toBe(201);
      expect(g4.status).toBe(200);
      expect(g5.status).toBe(429);
      expect(g5.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await app.close();
    }

    // 4. Production Redis outage fails closed (503) on protected routes while /health remains 200
    const prodBrokenStorage = new RedisThrottlerStorage({
      isProduction: true,
    });
    const prodMod = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: 10 }],
          storage: prodBrokenStorage,
        }),
      ],
      controllers: [GlobalThrottleProbeController],
      providers: [
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
      ],
    }).compile();

    const prodApp = prodMod.createNestApplication();
    configureHttp(prodApp);
    await prodApp.init();

    try {
      const healthRes = await request(prodApp.getHttpServer()).get('/health');
      expect(healthRes.status).toBe(200);

      const profRes = await request(prodApp.getHttpServer()).get(
        '/api/v1/profile',
      );
      expect(profRes.status).toBe(503);
      expect(profRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      await prodApp.close();
    }
  });
});
