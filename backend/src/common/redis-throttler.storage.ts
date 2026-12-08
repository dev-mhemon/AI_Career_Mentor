import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface.js';
import { createClient, createCluster } from 'redis';
import {
  isProductionEnvironment,
  resolveFirstNonBlankValue,
} from '../config.js';
import { fail } from './http.js';
import { sanitizeErrorNameForLog } from './redact.js';

export interface ThrottlerRedisClient {
  readonly isReady: boolean;
  readonly isOpen: boolean;
  connect?(): Promise<unknown>;
  eval(
    script: string,
    options: { keys: string[]; arguments: string[] },
  ): Promise<unknown>;
  close(): Promise<unknown>;
  destroy(): void;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

const DEFAULT_REDIS_TIMEOUT_MS = 1_000;
const DEFAULT_RETRY_AFTER_SECONDS = 5;
const MAX_LOCAL_FALLBACK_ENTRIES = 10_000;

/**
 * Atomic fixed-window rate-limit counter + optional block TTL in Redis (`R37-032`, `SEC-W4-005`).
 * KEYS[1] = hit counter key, KEYS[2] = block key (colocated in same Redis Cluster hash slot)
 * ARGV[1] = ttlMs, ARGV[2] = limit, ARGV[3] = blockDurationMs
 * Returns: { totalHits, timeToExpireMs, isBlocked (0|1), timeToBlockExpireMs }
 */
export const THROTTLER_INCREMENT_LUA = `
local blockPttl = redis.call('PTTL', KEYS[2])
if blockPttl > 0 then
  local curHits = tonumber(redis.call('GET', KEYS[1]) or '0')
  local hitPttl = redis.call('PTTL', KEYS[1])
  if hitPttl < 0 then hitPttl = 0 end
  return {curHits, hitPttl, 1, blockPttl}
end

local ttlMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])

local hits = redis.call('INCR', KEYS[1])
local hitPttl = redis.call('PTTL', KEYS[1])
if hits == 1 or hitPttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ttlMs)
  hitPttl = ttlMs
end

local isBlocked = 0
local outBlockPttl = 0
if hits > limit and blockMs > 0 then
  redis.call('SET', KEYS[2], '1', 'PX', blockMs)
  isBlocked = 1
  outBlockPttl = blockMs
end

return {hits, hitPttl, isBlocked, outBlockPttl}
`;

export class ThrottlerRedisTimeoutError extends Error {
  constructor(message = 'THROTTLER_REDIS_TIMEOUT') {
    super(message);
    this.name = 'ThrottlerRedisTimeoutError';
  }
}

/**
 * Builds Redis Cluster-safe colocated keys (`SEC-W4-005`) using a per-(throttlerName, key)
 * hash tag `{...}` so both KEYS[1] and KEYS[2] always hash to the exact same slot
 * without collapsing independent callers or routes into a single global hot key.
 */
export function buildThrottlerRedisKeys(
  keyPrefix: string,
  throttlerName: string,
  key: string,
): { hitKey: string; blockKey: string; hashTag: string } {
  const safePrefix = keyPrefix.trim() || 'throttle:v1';
  const safeName = throttlerName.trim() || 'default';
  // Strip braces inside the tag so user/route keys cannot terminate the hash tag early.
  const sanitizedTag = `${safeName}:${key}`.replace(/[{}]/g, '_');
  const hashTag = `{${sanitizedTag}}`;
  return {
    hitKey: `${safePrefix}:${hashTag}:hits`,
    blockKey: `${safePrefix}:${hashTag}:block`,
    hashTag,
  };
}

/**
 * Computes the exact Redis Cluster CRC16-CCITT (XMODEM) hash slot (0..16383)
 * following the Redis Cluster hash-tag specification.
 */
export function computeRedisClusterHashSlot(key: string): number {
  let effective = key;
  const openIdx = key.indexOf('{');
  if (openIdx !== -1) {
    const closeIdx = key.indexOf('}', openIdx + 1);
    if (closeIdx !== -1 && closeIdx > openIdx + 1) {
      effective = key.slice(openIdx + 1, closeIdx);
    }
  }
  const bytes = Buffer.from(effective, 'utf8');
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc & 0x3fff;
}

export interface RedisThrottlerStorageOptions {
  redisUrl?: string;
  clusterRootNodes?: readonly string[];
  clusterMode?: boolean;
  keyPrefix?: string;
  timeoutMs?: number;
  isProduction?: boolean;
  retryAfterSeconds?: number;
  clientFactory?: () => ThrottlerRedisClient;
}

interface LocalBucket {
  hits: number;
  expiresAtMs: number;
  blockedUntilMs: number;
}

function isConfigLookup(value: unknown): value is Pick<ConfigService, 'get'> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { get?: unknown }).get === 'function'
  );
}

function parseClusterNodes(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Shared Redis-backed `ThrottlerStorage` (`R37-032`, `SEC-W4-002`, `SEC-W4-005`).
 *
 * - Atomic Lua accounting across multiple backend replicas on both standalone Redis
 *   and Redis Cluster (`{hash_tag}` colocated keys + `createCluster` support).
 * - Safely observes all late Redis resolutions/rejections after timeout and retires
 *   stalled clients so transient Redis faults NEVER produce unhandled rejections.
 * - Fails closed (`503 SERVICE_UNAVAILABLE`) when Redis is unreachable or unconfigured
 *   in production.
 * - Uses a bounded in-memory fallback ONLY in non-production when no Redis URL is configured.
 */
@Injectable()
export class RedisThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly redisUrl: string | undefined;
  private readonly clusterNodes: string[];
  private readonly keyPrefix: string;
  private readonly timeoutMs: number;
  private readonly isProduction: boolean;
  private readonly retryAfterSeconds: number;
  private readonly customClientFactory?: () => ThrottlerRedisClient;
  private client: ThrottlerRedisClient | null = null;
  private connecting: Promise<ThrottlerRedisClient> | null = null;
  private destroyed = false;
  private readonly localFallback = new Map<string, LocalBucket>();

  constructor(
    sourceOrOptions?:
      ConfigService | Record<string, unknown> | RedisThrottlerStorageOptions,
  ) {
    if (
      sourceOrOptions &&
      !isConfigLookup(sourceOrOptions) &&
      ('redisUrl' in sourceOrOptions ||
        'clusterRootNodes' in sourceOrOptions ||
        'clusterMode' in sourceOrOptions ||
        'keyPrefix' in sourceOrOptions ||
        'isProduction' in sourceOrOptions ||
        'clientFactory' in sourceOrOptions)
    ) {
      const opts = sourceOrOptions as RedisThrottlerStorageOptions;
      const explicitNodes = (opts.clusterRootNodes ?? [])
        .map((n) => n.trim())
        .filter((n) => n.length > 0);
      const parsedFromUrl = parseClusterNodes(opts.redisUrl);
      if (explicitNodes.length > 0) {
        this.clusterNodes = explicitNodes;
        this.redisUrl = explicitNodes[0];
      } else if (parsedFromUrl.length > 1 || opts.clusterMode) {
        this.clusterNodes = parsedFromUrl;
        this.redisUrl = parsedFromUrl[0];
      } else {
        this.clusterNodes = [];
        this.redisUrl = parsedFromUrl[0];
      }
      this.keyPrefix = opts.keyPrefix?.trim() || 'throttle:v1';
      this.timeoutMs = opts.timeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS;
      this.isProduction = opts.isProduction ?? false;
      this.retryAfterSeconds =
        opts.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
      this.customClientFactory = opts.clientFactory;
    } else {
      const lookup = sourceOrOptions ?? process.env;
      const readKey = isConfigLookup(lookup)
        ? (key: string) => lookup.get(key)
        : (key: string) => (lookup as Record<string, unknown>)[key];
      const rawCluster = resolveFirstNonBlankValue(readKey, [
        'REDIS_CLUSTER_NODES',
      ]);
      const rawUrl = resolveFirstNonBlankValue(readKey, [
        'REDIS_URL',
        'AUTH_REDIS_URL',
        'IDEMPOTENCY_REDIS_URL',
      ]);
      const clusterModeFlag =
        String(readKey('REDIS_CLUSTER_MODE') ?? '')
          .trim()
          .toLowerCase() === 'true';

      const explicitClusterNodes = parseClusterNodes(rawCluster);
      const urlNodes = parseClusterNodes(rawUrl);
      if (explicitClusterNodes.length > 0) {
        this.clusterNodes = explicitClusterNodes;
        this.redisUrl = explicitClusterNodes[0];
      } else if (
        urlNodes.length > 1 ||
        (clusterModeFlag && urlNodes.length > 0)
      ) {
        this.clusterNodes = urlNodes;
        this.redisUrl = urlNodes[0];
      } else {
        this.clusterNodes = [];
        this.redisUrl = urlNodes[0];
      }

      this.keyPrefix = 'throttle:v1';
      this.timeoutMs = DEFAULT_REDIS_TIMEOUT_MS;
      this.isProduction = isProductionEnvironment({
        get: <T = unknown>(k: string) => readKey(k) as T | undefined,
      });
      this.retryAfterSeconds = DEFAULT_RETRY_AFTER_SECONDS;
    }
  }

  get mode(): 'redis_cluster' | 'redis' | 'memory_fallback' {
    if (this.clusterNodes.length > 0) {
      return 'redis_cluster';
    }
    return this.redisUrl || this.customClientFactory
      ? 'redis'
      : 'memory_fallback';
  }

  private hasRedisBackend(): boolean {
    return Boolean(
      this.redisUrl || this.clusterNodes.length > 0 || this.customClientFactory,
    );
  }

  private retireClient(target: ThrottlerRedisClient | null): void {
    if (!target) {
      return;
    }
    if (this.client === target) {
      this.client = null;
    }
    try {
      target.destroy();
    } catch {
      // ignore destroy errors during retirement
    }
  }

  private raceWithTimeout<T>(
    operation: Promise<T>,
    onTimeout: () => void,
    operationLabel: string,
  ): Promise<T> {
    let settled = false;
    let timedOut = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    return new Promise<T>((resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        timedOut = true;
        try {
          onTimeout();
        } catch {
          // ignore retirement errors
        }
        reject(new ThrottlerRedisTimeoutError('THROTTLER_REDIS_TIMEOUT'));
      }, this.timeoutMs);
      timeoutHandle.unref?.();

      operation.then(
        (value) => {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
            timeoutHandle = undefined;
          }
          if (settled) {
            if (timedOut) {
              this.logger.warn(
                `Throttler Redis ${operationLabel} resolved after timeout; late result discarded`,
              );
            }
            return;
          }
          settled = true;
          resolve(value);
        },
        (err: unknown) => {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
            timeoutHandle = undefined;
          }
          if (settled) {
            if (timedOut) {
              const lateName = sanitizeErrorNameForLog(err, 'UnknownError');
              this.logger.warn(
                `Throttler Redis ${operationLabel} rejected after timeout; safely observed (errorName=${lateName})`,
              );
            }
            return;
          }
          settled = true;
          reject(err);
        },
      );
    });
  }

  private createRedisBackendClient(): ThrottlerRedisClient {
    if (this.customClientFactory) {
      return this.customClientFactory();
    }
    if (this.clusterNodes.length > 0) {
      const cluster = createCluster({
        rootNodes: this.clusterNodes.map((url) => ({ url })),
        defaults: {
          socket: {
            connectTimeout: this.timeoutMs,
            reconnectStrategy: false,
          },
          disableOfflineQueue: true,
        },
        useReplicas: false,
      });
      cluster.on('error', (err) => {
        const name = sanitizeErrorNameForLog(err, 'RedisClusterError');
        this.logger.warn(`Throttler Redis cluster error (errorName=${name})`);
      });
      return cluster as unknown as ThrottlerRedisClient;
    }

    const client = createClient({
      url: this.redisUrl,
      socket: {
        connectTimeout: this.timeoutMs,
        reconnectStrategy: false,
      },
      disableOfflineQueue: true,
    });
    client.on('error', (err) => {
      const name = sanitizeErrorNameForLog(err, 'RedisError');
      this.logger.warn(`Throttler Redis client error (errorName=${name})`);
    });
    return client as unknown as ThrottlerRedisClient;
  }

  private async getConnectedClient(): Promise<ThrottlerRedisClient> {
    if (!this.hasRedisBackend() || this.destroyed) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Rate limiting service temporarily unavailable',
        undefined,
        true,
        this.retryAfterSeconds,
      );
    }
    if (this.client?.isReady) {
      return this.client;
    }
    if (this.client && !this.client.isReady) {
      this.retireClient(this.client);
    }
    if (!this.connecting) {
      const typedClient = this.createRedisBackendClient();
      let connectTimedOut = false;
      const connectOp =
        typeof typedClient.connect === 'function'
          ? typedClient.connect()
          : Promise.resolve();
      const attempt: Promise<ThrottlerRedisClient> = this.raceWithTimeout(
        Promise.resolve(connectOp).then(() => {
          if (this.destroyed || connectTimedOut) {
            this.retireClient(typedClient);
            throw new Error(
              connectTimedOut
                ? 'THROTTLER_REDIS_CONNECT_TIMEOUT'
                : 'THROTTLER_REDIS_DESTROYED',
            );
          }
          this.client = typedClient;
          return typedClient;
        }),
        () => {
          connectTimedOut = true;
          this.retireClient(typedClient);
        },
        'connect',
      )
        .catch((err) => {
          this.retireClient(typedClient);
          throw err;
        })
        .finally(() => {
          if (this.connecting === attempt) {
            this.connecting = null;
          }
        });
      // Observe shared attempt rejection so concurrent callers or late teardown never leave an unhandled rejection.
      attempt.catch(() => undefined);
      this.connecting = attempt;
      return attempt;
    }
    return this.connecting;
  }

  private incrementLocalFallback(
    compositeKey: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): ThrottlerStorageRecord {
    const now = Date.now();
    if (this.localFallback.size >= MAX_LOCAL_FALLBACK_ENTRIES) {
      for (const [k, b] of this.localFallback.entries()) {
        if (b.expiresAtMs <= now && b.blockedUntilMs <= now) {
          this.localFallback.delete(k);
        }
      }
      if (this.localFallback.size >= MAX_LOCAL_FALLBACK_ENTRIES) {
        const oldest = this.localFallback.keys().next().value;
        if (oldest !== undefined) {
          this.localFallback.delete(oldest);
        }
      }
    }

    let bucket = this.localFallback.get(compositeKey);
    if (bucket && bucket.blockedUntilMs > now) {
      return {
        totalHits: bucket.hits,
        timeToExpire: Math.max(0, Math.ceil((bucket.expiresAtMs - now) / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(
          1,
          Math.ceil((bucket.blockedUntilMs - now) / 1000),
        ),
      };
    }

    if (!bucket || bucket.expiresAtMs <= now) {
      bucket = {
        hits: 0,
        expiresAtMs: now + ttlMs,
        blockedUntilMs: 0,
      };
    }
    bucket.hits += 1;
    let isBlocked = false;
    let timeToBlockExpire = 0;
    if (bucket.hits > limit && blockDurationMs > 0) {
      bucket.blockedUntilMs = now + blockDurationMs;
      isBlocked = true;
      timeToBlockExpire = Math.max(1, Math.ceil(blockDurationMs / 1000));
    }
    this.localFallback.set(compositeKey, bucket);
    return {
      totalHits: bucket.hits,
      timeToExpire: Math.max(1, Math.ceil((bucket.expiresAtMs - now) / 1000)),
      isBlocked,
      timeToBlockExpire,
    };
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const safeTtlMs = Math.max(1_000, Math.trunc(ttl));
    const safeLimit = Math.max(1, Math.trunc(limit));
    const safeBlockMs = Math.max(0, Math.trunc(blockDuration));
    const safeName = throttlerName?.trim() || 'default';

    if (!this.hasRedisBackend()) {
      if (this.isProduction) {
        fail(
          503,
          'SERVICE_UNAVAILABLE',
          'Rate limiting service temporarily unavailable',
          undefined,
          true,
          this.retryAfterSeconds,
        );
      }
      return this.incrementLocalFallback(
        `${safeName}:${key}`,
        safeTtlMs,
        safeLimit,
        safeBlockMs,
      );
    }

    const { hitKey, blockKey } = buildThrottlerRedisKeys(
      this.keyPrefix,
      safeName,
      key,
    );

    let activeClient: ThrottlerRedisClient | null = null;
    try {
      activeClient = await this.getConnectedClient();
      const clientForEval = activeClient;
      const evalPromise = Promise.resolve().then(() =>
        clientForEval.eval(THROTTLER_INCREMENT_LUA, {
          keys: [hitKey, blockKey],
          arguments: [
            String(safeTtlMs),
            String(safeLimit),
            String(safeBlockMs),
          ],
        }),
      );

      const evalResult = await this.raceWithTimeout(
        evalPromise,
        () => {
          this.retireClient(clientForEval);
        },
        'eval',
      );

      const arr = Array.isArray(evalResult) ? evalResult : [];
      const totalHits = Number(arr[0] ?? 1);
      const timeToExpireMs = Math.max(0, Number(arr[1] ?? safeTtlMs));
      const isBlocked = Number(arr[2] ?? 0) === 1;
      const timeToBlockExpireMs = Math.max(0, Number(arr[3] ?? 0));

      return {
        totalHits,
        timeToExpire: Math.max(0, Math.ceil(timeToExpireMs / 1000)),
        isBlocked,
        timeToBlockExpire: Math.max(0, Math.ceil(timeToBlockExpireMs / 1000)),
      };
    } catch (error) {
      if (
        error instanceof ThrottlerRedisTimeoutError ||
        (activeClient && !activeClient.isReady)
      ) {
        this.retireClient(activeClient);
      }
      const name = sanitizeErrorNameForLog(error, 'UnknownError');
      this.logger.warn(
        `Shared throttler Redis evaluation failed; failing closed (errorName=${name})`,
      );
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Rate limiting service temporarily unavailable',
        undefined,
        true,
        this.retryAfterSeconds,
      );
    }
  }

  /**
   * Executes a bounded read-only Redis connectivity check for `GET /ready` (`R38-OBS-002`).
   * Returns `'skipped_dev'` when Redis is intentionally unconfigured in non-production,
   * `'ok'` when Redis responds within the configured timeout, and `'error'` otherwise.
   */
  async ping(): Promise<'ok' | 'error' | 'skipped_dev'> {
    if (this.destroyed) {
      return 'error';
    }
    if (!this.hasRedisBackend()) {
      return this.isProduction ? 'error' : 'skipped_dev';
    }
    try {
      const client = await this.getConnectedClient();
      await this.raceWithTimeout(
        Promise.resolve(
          client.eval('return "PONG"', {
            keys: ['{acm:ready}:ping'],
            arguments: [],
          }),
        ),
        () => {
          this.retireClient(client);
        },
        'eval',
      );
      return 'ok';
    } catch {
      return 'error';
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    const c = this.client;
    this.client = null;
    this.connecting = null;
    if (c) {
      try {
        if (c.isOpen) {
          await c.close();
        }
      } catch {
        try {
          c.destroy();
        } catch {
          // ignore
        }
      }
    }
  }
}
