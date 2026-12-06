import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { readAiModelCooldownConfiguration } from '../../config.js';
import type { TransientCooldownReason } from './provider.adapter.js';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type CircuitUnavailabilityReason =
  | 'cooldown_active'
  | 'cooldown_probe_in_flight'
  | 'half_open_probe_in_flight'
  | 'circuit_open';

/** Injection token for overriding clock in unit tests. */
export const CIRCUIT_BREAKER_CLOCK = Symbol('CIRCUIT_BREAKER_CLOCK');

/** Injection token for overriding jitter RNG (`[0, 1)`) in unit tests. */
export const CIRCUIT_BREAKER_RANDOM = Symbol('CIRCUIT_BREAKER_RANDOM');

/** Result returned when requesting admission for a provider invocation attempt. */
export interface CircuitAttemptAdmission {
  allowed: boolean;
  /** Non-null reservation token only when admitted as a single controlled recovery probe. */
  canaryToken: string | null;
  /** Monotonic state generation at admission time; guards against late pre-transition outcomes. */
  generation: number;
}

export interface CooldownSnapshot {
  active: boolean;
  pendingProbe: boolean;
  probeInFlight: boolean;
  reason: TransientCooldownReason | null;
  consecutiveFailures: number;
  cooldownUntilMs: number | null;
  remainingMs: number;
}

export interface RecordTransientCooldownOptions {
  retryAfterMs?: number;
  canaryToken?: string | null;
  generation?: number;
}

export interface CooldownActivationResult {
  activated: boolean;
  reason: TransientCooldownReason;
  cooldownMs: number;
  cooldownUntilMs: number | null;
  consecutiveFailures: number;
}

interface BreakerEntry {
  state: CircuitState;
  generation: number;
  failureTimestamps: number[];
  openedAtMs: number | null;
  canaryInFlight: boolean;
  canaryToken: string | null;
  cooldownUntilMs: number | null;
  cooldownStreak: number;
  cooldownReason: TransientCooldownReason | null;
  cooldownPendingProbe: boolean;
  cooldownProbeInFlight: boolean;
  cooldownProbeToken: string | null;
}

/**
 * Per-model circuit breaker (`AI-System-Design.md` §14.2) and bounded transient cooldown:
 * - **Topology Scope (`R37-033`):** Process-local (per-replica) state by design under C02/C08 §14.2.
 *   Each stateless backend replica converges independently on upstream provider failures within at most
 *   `FAILURE_THRESHOLD` (`5`) server errors or `1` transient cooldown error without adding a synchronous
 *   Redis round-trip to every AI gateway hot-path check; cross-replica job/quota coordination remains
 *   backed by PostgreSQL advisory locks and `SKIP LOCKED`. This is NOT cluster-wide shared breaker state.
 * - Circuit breaker (`5xx` server errors):
 *   - `CLOSED`: 5 consecutive failures within 60s -> `OPEN`
 *   - `OPEN`: 60s quarantine -> routes traffic to next `fallback_rank`
 *   - `HALF_OPEN`: allows 1 canary probe -> success closes, failure re-opens for 60s
 * - Per-model transient failure cooldown (`429`, `503`, `timeout`, `network_error`):
 *   - Immediately skips the saturated/unavailable model without waiting.
 *   - Honors provider `Retry-After` / Google `retryDelay` hints (bounded to `[MIN_COOLDOWN_MS, maxCooldownMs]`).
 *   - Applies exponential backoff with bounded jitter on repeated transient failures.
 *   - On cooldown expiry, allows exactly 1 controlled half-open recovery probe so concurrent
 *     requests cannot create a recovery-probe storm.
 */
@Injectable()
export class CircuitBreakerService {
  static readonly FAILURE_THRESHOLD = 5;
  static readonly FAILURE_WINDOW_MS = 60_000;
  static readonly QUARANTINE_MS = 60_000;
  static readonly DEFAULT_COOLDOWN_BASE_MS = 15_000;
  static readonly DEFAULT_COOLDOWN_MAX_MS = 120_000;
  static readonly MIN_COOLDOWN_MS = 1_000;
  static readonly DEFAULT_COOLDOWN_JITTER_RATIO = 0.15;

  /** Explicit architectural disposition (`R37-033`): process-local per-replica state, not cluster-wide. */
  readonly topologyScope = 'per_instance' as const;

  private readonly entries = new Map<string, BreakerEntry>();
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  readonly cooldownBaseMs: number;
  readonly cooldownMaxMs: number;
  readonly cooldownJitterRatio: number;

  constructor(
    @Optional() @Inject(CIRCUIT_BREAKER_CLOCK) nowFn?: () => number,
    @Optional() @Inject(CIRCUIT_BREAKER_RANDOM) randomFn?: () => number,
    @Optional() @Inject(ConfigService) configService?: ConfigService,
  ) {
    this.nowFn = nowFn ?? (() => Date.now());
    this.randomFn = randomFn ?? (() => Math.random());
    const cfg = readAiModelCooldownConfiguration(configService ?? process.env);
    this.cooldownBaseMs = cfg.baseMs;
    this.cooldownMaxMs = cfg.maxMs;
    this.cooldownJitterRatio =
      CircuitBreakerService.DEFAULT_COOLDOWN_JITTER_RATIO;
  }

  private getOrCreate(modelId: string): BreakerEntry {
    let entry = this.entries.get(modelId);
    if (!entry) {
      entry = {
        state: 'CLOSED',
        generation: 0,
        failureTimestamps: [],
        openedAtMs: null,
        canaryInFlight: false,
        canaryToken: null,
        cooldownUntilMs: null,
        cooldownStreak: 0,
        cooldownReason: null,
        cooldownPendingProbe: false,
        cooldownProbeInFlight: false,
        cooldownProbeToken: null,
      };
      this.entries.set(modelId, entry);
    }
    return entry;
  }

  private syncState(entry: BreakerEntry, now: number): void {
    if (
      entry.state === 'OPEN' &&
      entry.openedAtMs !== null &&
      now - entry.openedAtMs >= CircuitBreakerService.QUARANTINE_MS
    ) {
      entry.state = 'HALF_OPEN';
      entry.generation += 1;
      entry.canaryInFlight = false;
      entry.canaryToken = null;
    }

    if (entry.cooldownUntilMs !== null && now >= entry.cooldownUntilMs) {
      entry.cooldownUntilMs = null;
      entry.cooldownPendingProbe = true;
      entry.cooldownProbeInFlight = false;
      entry.cooldownProbeToken = null;
      entry.generation += 1;
    }
  }

  /** Returns the current circuit state for `modelId` after evaluating quarantine expiry. */
  getState(modelId: string): CircuitState {
    const entry = this.getOrCreate(modelId);
    this.syncState(entry, this.nowFn());
    return entry.state;
  }

  /** Returns a read-only snapshot of the per-model transient cooldown state. */
  getCooldownState(modelId: string): CooldownSnapshot {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);
    const active =
      entry.cooldownUntilMs !== null && now < entry.cooldownUntilMs;
    return {
      active,
      pendingProbe: !active && entry.cooldownPendingProbe,
      probeInFlight: !active && entry.cooldownProbeInFlight,
      reason: entry.cooldownReason,
      consecutiveFailures: entry.cooldownStreak,
      cooldownUntilMs: entry.cooldownUntilMs,
      remainingMs:
        active && entry.cooldownUntilMs !== null
          ? Math.max(0, entry.cooldownUntilMs - now)
          : 0,
    };
  }

  /** Returns true while `modelId` is actively inside a transient failure cooldown window. */
  isInCooldown(modelId: string): boolean {
    return this.getCooldownState(modelId).active;
  }

  /**
   * Read-only classification of why `modelId` is currently unavailable, or `null` when eligible.
   * Does not consume a recovery probe slot.
   */
  getUnavailabilityReason(modelId: string): CircuitUnavailabilityReason | null {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);
    if (entry.state === 'OPEN') {
      return 'circuit_open';
    }
    if (entry.cooldownUntilMs !== null && now < entry.cooldownUntilMs) {
      return 'cooldown_active';
    }
    if (entry.state === 'HALF_OPEN' && entry.canaryInFlight) {
      return 'half_open_probe_in_flight';
    }
    if (entry.cooldownPendingProbe && entry.cooldownProbeInFlight) {
      return 'cooldown_probe_in_flight';
    }
    return null;
  }

  /**
   * Read-only availability check for candidate routing without consuming a recovery probe slot.
   */
  isAvailable(modelId: string): boolean {
    return this.getUnavailabilityReason(modelId) === null;
  }

  /**
   * Requests admission for one attempt against `modelId`.
   * Returns a unique `canaryToken` when admitted as the single controlled recovery probe
   * (either `HALF_OPEN` circuit canary or post-cooldown recovery probe), or `canaryToken: null`
   * when admitted in healthy `CLOSED` state, together with the current `generation`.
   */
  acquireAttempt(modelId: string): CircuitAttemptAdmission {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);

    if (entry.state === 'OPEN') {
      return {
        allowed: false,
        canaryToken: null,
        generation: entry.generation,
      };
    }
    if (entry.cooldownUntilMs !== null && now < entry.cooldownUntilMs) {
      return {
        allowed: false,
        canaryToken: null,
        generation: entry.generation,
      };
    }
    if (
      (entry.state === 'HALF_OPEN' && entry.canaryInFlight) ||
      (entry.cooldownPendingProbe && entry.cooldownProbeInFlight)
    ) {
      return {
        allowed: false,
        canaryToken: null,
        generation: entry.generation,
      };
    }

    if (entry.state === 'HALF_OPEN' || entry.cooldownPendingProbe) {
      const token = randomUUID();
      if (entry.state === 'HALF_OPEN') {
        entry.canaryInFlight = true;
        entry.canaryToken = token;
      }
      if (entry.cooldownPendingProbe) {
        entry.cooldownProbeInFlight = true;
        entry.cooldownProbeToken = token;
      }
      return {
        allowed: true,
        canaryToken: token,
        generation: entry.generation,
      };
    }

    return {
      allowed: true,
      canaryToken: null,
      generation: entry.generation,
    };
  }

  /**
   * Compatibility wrapper returning whether `modelId` may be attempted right now.
   * Prefer `acquireAttempt()` when releasing a recovery probe slot on abort/non-transient errors.
   */
  canAttempt(modelId: string): boolean {
    return this.acquireAttempt(modelId).allowed;
  }

  /**
   * Releases a reserved recovery probe slot (`HALF_OPEN` canary and/or post-cooldown probe)
   * ONLY when `canaryToken` matches the active reservation token.
   */
  releaseCanary(modelId: string, canaryToken: string | null): void {
    if (canaryToken === null) {
      return;
    }
    const entry = this.entries.get(modelId);
    if (!entry) {
      return;
    }
    if (
      entry.state === 'HALF_OPEN' &&
      entry.canaryInFlight &&
      entry.canaryToken === canaryToken
    ) {
      entry.canaryInFlight = false;
      entry.canaryToken = null;
    }
    if (
      entry.cooldownPendingProbe &&
      entry.cooldownProbeInFlight &&
      entry.cooldownProbeToken === canaryToken
    ) {
      entry.cooldownProbeInFlight = false;
      entry.cooldownProbeToken = null;
    }
  }

  private computeCooldownDurationMs(
    streak: number,
    retryAfterMs?: number,
  ): number {
    const exponent = Math.max(0, Math.min(streak - 1, 10));
    const exponentialMs = Math.min(
      this.cooldownMaxMs,
      this.cooldownBaseMs * 2 ** exponent,
    );
    const rawRand = this.randomFn();
    const clampedRand =
      Number.isFinite(rawRand) && rawRand >= 0 && rawRand < 1 ? rawRand : 0.5;
    const jitterFactor = 1 + (clampedRand * 2 - 1) * this.cooldownJitterRatio;
    const jitteredBackoffMs = Math.min(
      this.cooldownMaxMs,
      Math.max(
        CircuitBreakerService.MIN_COOLDOWN_MS,
        Math.round(exponentialMs * jitterFactor),
      ),
    );

    const hasProviderHint =
      typeof retryAfterMs === 'number' &&
      Number.isFinite(retryAfterMs) &&
      retryAfterMs > 0;
    if (!hasProviderHint) {
      return jitteredBackoffMs;
    }

    const boundedProviderMs = Math.min(
      this.cooldownMaxMs,
      Math.max(CircuitBreakerService.MIN_COOLDOWN_MS, Math.ceil(retryAfterMs)),
    );

    // On first transient failure, honor the provider's Retry-After / retryDelay directly (bounded).
    // On repeated consecutive failures (streak >= 2), respect the provider hint as a floor
    // while still backing off exponentially so saturated models are not hammered.
    return streak <= 1
      ? boundedProviderMs
      : Math.min(
          this.cooldownMaxMs,
          Math.max(boundedProviderMs, jitteredBackoffMs),
        );
  }

  /**
   * Places `modelId` into a bounded transient failure cooldown (`429`, `503`, `timeout`, `network_error`).
   * Ignores stale-generation outcomes so concurrent pre-cooldown bursts do not multiply backoff streak.
   * Releases any owned `HALF_OPEN` canary slot cleanly so the breaker never deadlocks.
   */
  recordTransientCooldown(
    modelId: string,
    reason: TransientCooldownReason,
    options: RecordTransientCooldownOptions = {},
  ): CooldownActivationResult {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);

    const { retryAfterMs, canaryToken, generation } = options;

    if (generation !== undefined && entry.generation !== generation) {
      return {
        activated: false,
        reason,
        cooldownMs: 0,
        cooldownUntilMs: entry.cooldownUntilMs,
        consecutiveFailures: entry.cooldownStreak,
      };
    }

    if (
      entry.cooldownPendingProbe &&
      entry.cooldownProbeInFlight &&
      canaryToken !== undefined &&
      (canaryToken === null || entry.cooldownProbeToken !== canaryToken)
    ) {
      return {
        activated: false,
        reason,
        cooldownMs: 0,
        cooldownUntilMs: entry.cooldownUntilMs,
        consecutiveFailures: entry.cooldownStreak,
      };
    }

    if (
      entry.state === 'HALF_OPEN' &&
      entry.canaryInFlight &&
      canaryToken !== undefined &&
      (canaryToken === null || entry.canaryToken !== canaryToken)
    ) {
      return {
        activated: false,
        reason,
        cooldownMs: 0,
        cooldownUntilMs: entry.cooldownUntilMs,
        consecutiveFailures: entry.cooldownStreak,
      };
    }

    // Release owned HALF_OPEN canary without deadlocking; cooldown governs when the next probe runs.
    if (
      entry.state === 'HALF_OPEN' &&
      entry.canaryInFlight &&
      (canaryToken === undefined || entry.canaryToken === canaryToken)
    ) {
      entry.canaryInFlight = false;
      entry.canaryToken = null;
    }

    entry.cooldownStreak += 1;
    const cooldownMs = this.computeCooldownDurationMs(
      entry.cooldownStreak,
      retryAfterMs,
    );
    entry.cooldownUntilMs = now + cooldownMs;
    entry.cooldownReason = reason;
    entry.cooldownPendingProbe = true;
    entry.cooldownProbeInFlight = false;
    entry.cooldownProbeToken = null;
    entry.generation += 1;

    return {
      activated: true,
      reason,
      cooldownMs,
      cooldownUntilMs: entry.cooldownUntilMs,
      consecutiveFailures: entry.cooldownStreak,
    };
  }

  /**
   * Resets the circuit to `CLOSED` and clears any transient cooldown streak after a healthy
   * invocation or matching recovery probe. Ignores outcomes from stale state generations so late
   * pre-transition requests cannot clear newer failure windows or end an active quarantine/cooldown.
   */
  recordSuccess(
    modelId: string,
    canaryToken?: string | null,
    generation?: number,
  ): void {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);

    if (generation !== undefined && entry.generation !== generation) {
      return;
    }

    if (entry.state === 'OPEN' && canaryToken !== undefined) {
      return;
    }

    if (
      entry.cooldownUntilMs !== null &&
      now < entry.cooldownUntilMs &&
      canaryToken !== undefined
    ) {
      return;
    }

    if (
      entry.state === 'HALF_OPEN' &&
      canaryToken !== undefined &&
      (canaryToken === null || entry.canaryToken !== canaryToken)
    ) {
      return;
    }

    if (
      entry.cooldownPendingProbe &&
      canaryToken !== undefined &&
      (canaryToken === null || entry.cooldownProbeToken !== canaryToken)
    ) {
      return;
    }

    const wasDegraded =
      entry.state !== 'CLOSED' ||
      entry.cooldownPendingProbe ||
      entry.cooldownUntilMs !== null ||
      entry.cooldownStreak > 0;
    if (wasDegraded) {
      entry.generation += 1;
    }
    entry.state = 'CLOSED';
    entry.failureTimestamps = [];
    entry.openedAtMs = null;
    entry.canaryInFlight = false;
    entry.canaryToken = null;
    entry.cooldownUntilMs = null;
    entry.cooldownStreak = 0;
    entry.cooldownReason = null;
    entry.cooldownPendingProbe = false;
    entry.cooldownProbeInFlight = false;
    entry.cooldownProbeToken = null;
  }

  /**
   * Records a 5xx server failure and transitions `CLOSED -> OPEN` or `HALF_OPEN -> OPEN`.
   * Ignores outcomes from stale state generations and non-owning callers so late failures
   * cannot extend an active `OPEN` quarantine, clobber a `HALF_OPEN` canary, or pollute a new `CLOSED` epoch.
   */
  recordFailure(
    modelId: string,
    canaryToken?: string | null,
    generation?: number,
  ): CircuitState {
    const entry = this.getOrCreate(modelId);
    const now = this.nowFn();
    this.syncState(entry, now);

    if (generation !== undefined && entry.generation !== generation) {
      return entry.state;
    }

    if (
      entry.cooldownPendingProbe &&
      entry.cooldownProbeInFlight &&
      (canaryToken === undefined || entry.cooldownProbeToken === canaryToken)
    ) {
      entry.cooldownProbeInFlight = false;
      entry.cooldownProbeToken = null;
    }

    if (entry.state === 'HALF_OPEN') {
      if (
        canaryToken !== undefined &&
        (canaryToken === null || entry.canaryToken !== canaryToken)
      ) {
        return entry.state;
      }
      entry.state = 'OPEN';
      entry.generation += 1;
      entry.openedAtMs = now;
      entry.failureTimestamps = [];
      entry.canaryInFlight = false;
      entry.canaryToken = null;
      return entry.state;
    }

    if (entry.state === 'OPEN') {
      if (canaryToken !== undefined) {
        return entry.state;
      }
      entry.openedAtMs = now;
      entry.canaryInFlight = false;
      entry.canaryToken = null;
      return entry.state;
    }

    const cutoff = now - CircuitBreakerService.FAILURE_WINDOW_MS;
    entry.failureTimestamps = entry.failureTimestamps.filter(
      (ts) => ts >= cutoff,
    );
    entry.failureTimestamps.push(now);

    if (
      entry.failureTimestamps.length >= CircuitBreakerService.FAILURE_THRESHOLD
    ) {
      entry.state = 'OPEN';
      entry.generation += 1;
      entry.openedAtMs = now;
      entry.failureTimestamps = [];
      entry.canaryInFlight = false;
      entry.canaryToken = null;
    }
    return entry.state;
  }

  reset(modelId?: string): void {
    if (modelId) {
      this.entries.delete(modelId);
      return;
    }
    this.entries.clear();
  }
}
