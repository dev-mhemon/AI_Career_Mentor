import 'reflect-metadata';
import { HttpException, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { performance } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import {
  AI_TASKS,
  type AiModelRecord,
  type MentorChatOutput,
} from './ai.types.js';
import { AiGatewayService } from './services/ai-gateway.service.js';
import { CircuitBreakerService } from './services/circuit-breaker.service.js';
import { ContextBuilderService } from './services/context-builder.service.js';
import { ModelRouterService } from './services/model-router.service.js';
import { OutputValidatorService } from './services/output-validator.service.js';
import {
  computeTemplateHash,
  getBuiltInPromptTemplates,
  PromptManagerService,
} from './services/prompt-manager.service.js';
import { QuotaGuardService } from './services/quota-guard.service.js';

const { generateTextMock, googleModelFactoryMock, createGoogleMock } =
  vi.hoisted(() => {
    const generateText = vi.fn();
    const modelFactory = vi.fn((modelId: string) => ({
      provider: 'google.generative-ai',
      modelId,
    }));
    const createGoogle = vi.fn(() => modelFactory);
    return {
      generateTextMock: generateText,
      googleModelFactoryMock: modelFactory,
      createGoogleMock: createGoogle,
    };
  });

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: generateTextMock,
  };
});

vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: createGoogleMock,
}));

import { APICallError } from 'ai';
import { VercelAiProviderAdapter } from './services/vercel-ai.adapter.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROMPT_ID = '55555555-5555-4555-8555-555555555555';
const GENERATION_ID = '66666666-6666-4666-8666-666666666666';

const RANK1_MODEL: AiModelRecord = {
  id: '00000000-0000-4000-8000-000000000001',
  provider_key: 'google',
  model_identifier: 'gemini-3.8-flash',
  display_name: 'Gemini 3.8 Flash',
  input_price_per_m_units: 0.75,
  output_price_per_m_units: 3.75,
  pricing_status: 'verified',
  pricing_verified_at: new Date().toISOString(),
  pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: true,
  fallback_rank: 1,
  is_active: true,
};

const RANK2_MODEL: AiModelRecord = {
  id: '00000000-0000-4000-8000-000000000002',
  provider_key: 'google',
  model_identifier: 'gemini-3.5-flash-lite',
  display_name: 'Gemini 3.5 Flash Lite',
  input_price_per_m_units: 0.3,
  output_price_per_m_units: 2.5,
  pricing_status: 'verified',
  pricing_verified_at: new Date().toISOString(),
  pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: true,
  fallback_rank: 2,
  is_active: true,
};

const RANK3_MODEL: AiModelRecord = {
  id: '00000000-0000-4000-8000-000000000003',
  provider_key: 'google',
  model_identifier: 'gemini-3.1-flash-lite',
  display_name: 'Gemini 3.1 Flash Lite',
  input_price_per_m_units: 0.25,
  output_price_per_m_units: 1.5,
  pricing_status: 'verified',
  pricing_verified_at: new Date().toISOString(),
  pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: true,
  fallback_rank: 3,
  is_active: true,
};

interface PersistedGenerationRecord {
  providerKey: string;
  modelId: string;
  validationStatus: string;
  fallbackUsed: boolean;
}

function makeOkResult(
  content = 'Start with PostgreSQL indexing fundamentals.',
) {
  const payload: MentorChatOutput = {
    content,
    language: 'en',
    safety_mode: false,
    learning_claim_recorded: false,
  };
  return {
    text: JSON.stringify(payload),
    output: payload,
    usage: { inputTokens: 110, outputTokens: 40 },
  };
}

/**
 * Composes the full real backend AI pipeline:
 * AiGatewayService -> ModelRouterService -> CircuitBreakerService -> PromptManagerService ->
 * ContextBuilderService -> QuotaGuardService -> OutputValidatorService -> VercelAiProviderAdapter
 * with only `ai.generateText` mocked and deterministic clock/RNG.
 */
function buildComposedPipeline(options: {
  clockFn: () => number;
  randomFn?: () => number;
  apiKey?: string;
}) {
  const persistedGenerations: PersistedGenerationRecord[] = [];
  const templates = new Map(
    getBuiltInPromptTemplates().map((t) => [t.task, t]),
  );

  const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM public.ai_models')) {
      // Return intentionally unsorted rows to verify ModelRouterService deterministic fallback_rank sorting
      return [RANK3_MODEL, RANK1_MODEL, RANK2_MODEL];
    }
    if (sql.includes('FROM public.system_configurations')) {
      return [{ config_value: 100 }];
    }
    if (sql.includes('AS used_count')) {
      return [{ used_count: 0 }];
    }
    if (sql.includes('INSERT INTO public.ai_quota_reservations')) {
      return [{ id: '99999999-9999-4999-8999-999999999999' }];
    }
    if (sql.includes('UPDATE public.ai_quota_reservations')) {
      return [[{ id: '99999999-9999-4999-8999-999999999999' }], 1];
    }
    if (sql.includes('FROM public.prompt_versions')) {
      const tpl = templates.get(
        String(params?.[0]) as (typeof AI_TASKS)[number],
      );
      if (!tpl) return [];
      return [
        {
          id: PROMPT_ID,
          task: tpl.task,
          name: tpl.ref,
          version: 1,
          template_ref: tpl.ref,
          template_hash: computeTemplateHash(tpl.template),
          output_schema_id: tpl.outputSchemaId,
          is_active: true,
        },
      ];
    }
    if (sql.includes('INSERT INTO public.ai_generations')) {
      persistedGenerations.push({
        providerKey: String(params?.[2]),
        modelId: String(params?.[3]),
        validationStatus: String(params?.[6]),
        fallbackUsed: Boolean(params?.[7]),
      });
      return [{ id: GENERATION_ID }];
    }
    if (
      sql.includes('INSERT INTO private.ai_budget_reservations') ||
      sql.includes('UPDATE private.ai_budget_reservations')
    ) {
      return [{ id: GENERATION_ID }];
    }
    return [];
  });

  const databaseMock = {
    query: queryMock,
    transaction: vi.fn(
      async (
        _userId: string | null,
        op: (db: { query: typeof queryMock }) => Promise<unknown>,
      ) => op({ query: queryMock }),
    ),
  } as unknown as DatabaseService;

  const configMap: Record<string, string | undefined> = {
    AI_EXECUTION_MODE: 'real_user',
    AI_MODEL_COOLDOWN_BASE_MS: '15000',
    AI_MODEL_COOLDOWN_MAX_MS: '120000',
  };
  const configMock = {
    get: vi.fn((key: string) => configMap[key]),
  } as unknown as ConfigService;

  const circuitBreaker = new CircuitBreakerService(
    options.clockFn,
    options.randomFn ?? (() => 0.5),
    configMock,
  );
  const modelRouter = new ModelRouterService(
    databaseMock,
    circuitBreaker,
    configMock,
  );
  const promptManager = new PromptManagerService(databaseMock);
  const contextBuilder = new ContextBuilderService();
  const outputValidator = new OutputValidatorService();
  const quotaGuard = new QuotaGuardService(databaseMock, configMock);
  const adapter = new VercelAiProviderAdapter({
    apiKey: options.apiKey ?? 'AIza-INTEGRATION-FAKE-KEY-SECRET-0001',
    defaultTimeoutMs: 30_000,
    allowedMode: 'real_user',
  });
  const gateway = new AiGatewayService(
    quotaGuard,
    promptManager,
    contextBuilder,
    modelRouter,
    circuitBreaker,
    outputValidator,
    adapter,
    undefined,
    configMock,
  );

  return {
    gateway,
    circuitBreaker,
    modelRouter,
    persistedGenerations,
  };
}

function makeRequest(
  idempotencyKey: string,
  untrustedInput = 'Explain PostgreSQL indexing.',
) {
  return {
    task: 'mentor_chat' as const,
    user_id: USER_ID,
    context: {},
    untrusted_inputs: [untrustedInput],
    output_schema: 'mentor_chat.v1',
    language: 'en' as const,
    idempotency_key: idempotencyKey,
    mode: 'real_user' as const,
    budget: {
      max_input_units: 4_000,
      max_output_units: 1_500,
      timeout_ms: 10_000,
    },
  };
}

describe('R32 Slice 03B — Finding #1 Composed End-to-End Integration Verification', () => {
  let nowMs: number;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    nowMs = 1_700_000_000_000;
    generateTextMock.mockReset();
    googleModelFactoryMock.mockClear();
    createGoogleMock.mockClear();
    warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('verifies timeout (AbortError & HTTP 504) and network failures (ECONNRESET, ETIMEDOUT, fetch failed) through real composed services', async () => {
    const scenarios: Array<{
      name: string;
      err: unknown;
      expectedReason: 'timeout' | 'network_error';
    }> = [
      {
        name: 'HTTP 504 DEADLINE_EXCEEDED',
        err: new APICallError({
          message: 'DEADLINE_EXCEEDED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 504,
          isRetryable: true,
        }),
        expectedReason: 'timeout',
      },
      {
        name: 'Request Timeout AbortError',
        err: Object.assign(
          new Error('The operation was aborted due to timeout'),
          {
            name: 'AbortError',
          },
        ),
        expectedReason: 'timeout',
      },
      {
        name: 'ECONNRESET socket error',
        err: Object.assign(new Error('read ECONNRESET'), {
          code: 'ECONNRESET',
        }),
        expectedReason: 'network_error',
      },
      {
        name: 'ETIMEDOUT network error',
        err: Object.assign(new Error('connect ETIMEDOUT 142.250.1.1:443'), {
          code: 'ETIMEDOUT',
        }),
        expectedReason: 'network_error',
      },
      {
        name: 'fetch failed with nested socket cause',
        err: new TypeError('fetch failed', {
          cause: Object.assign(new Error('other side closed'), {
            code: 'UND_ERR_SOCKET',
          }),
        }),
        expectedReason: 'network_error',
      },
    ];

    for (const sc of scenarios) {
      const { gateway, circuitBreaker, persistedGenerations } =
        buildComposedPipeline({ clockFn: () => nowMs });

      generateTextMock
        .mockRejectedValueOnce(sc.err)
        .mockResolvedValueOnce(makeOkResult());

      // P4-001C: Ambiguous timeout/network error activates cooldown on RANK1 and blocks unsafe
      // same-request paid fallback; subsequent request cleanly routes to RANK2 while RANK1 cools down.
      await expect(
        gateway.execute(makeRequest(`idem-transient-${sc.name}`)),
      ).rejects.toBeInstanceOf(HttpException);

      expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
        active: true,
        reason: sc.expectedReason,
        consecutiveFailures: 1,
        remainingMs: 15_000,
      });

      const res = await gateway.execute(
        makeRequest(`idem-transient-after-cooldown-${sc.name}`),
      );
      expect(res.model_id).toBe(RANK2_MODEL.id);
      expect(res.fallback_used).toBe(true);
      expect(persistedGenerations[0]).toEqual({
        providerKey: 'google',
        modelId: RANK2_MODEL.id,
        validationStatus: 'passed',
        fallbackUsed: true,
      });
    }
  });

  it('prevents stale pre-cooldown concurrent failures from inflating backoff streak or corrupting recovery probe state', async () => {
    const { gateway, circuitBreaker } = buildComposedPipeline({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
    });

    // Two concurrent requests (Req A & Req B) both enter rank-1 before cooldown activates (generation = 0)
    let rejectReqA!: (err: unknown) => void;
    let rejectReqB!: (err: unknown) => void;
    let rank1Calls = 0;

    generateTextMock.mockImplementation(
      (arg: { model: { modelId: string } }) => {
        if (arg.model.modelId === 'gemini-3.8-flash') {
          rank1Calls += 1;
          if (rank1Calls === 1) {
            return new Promise((_res, rej) => {
              rejectReqA = rej;
            });
          }
          if (rank1Calls === 2) {
            return new Promise((_res, rej) => {
              rejectReqB = rej;
            });
          }
        }
        return Promise.resolve(makeOkResult());
      },
    );

    const reqA = gateway.execute(makeRequest('idem-stale-A'));
    const reqB = gateway.execute(makeRequest('idem-stale-B'));

    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(rank1Calls).toBe(2);

    // Req A fails with 429 first -> activates cooldown (streak=1, 15s, generation=1)
    rejectReqA(
      new APICallError({
        message: 'RESOURCE_EXHAUSTED',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 429,
        isRetryable: true,
      }),
    );
    const resA = await reqA;
    expect(resA.model_id).toBe(RANK2_MODEL.id);
    expect(resA.fallback_used).toBe(true);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      consecutiveFailures: 1,
      remainingMs: 15_000,
    });

    // Advance time to expire cooldown (generation=2, pendingProbe=true) BEFORE stale Req B finishes
    nowMs += 15_000;
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: true,
      consecutiveFailures: 1,
    });

    // Now stale Req B (from generation=0) fails with 429 -> MUST NOT re-open cooldown or bump streak to 2!
    rejectReqB(
      new APICallError({
        message: 'RESOURCE_EXHAUSTED stale',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 429,
        isRetryable: true,
      }),
    );
    const resB = await reqB;
    expect(resB.model_id).toBe(RANK2_MODEL.id);
    expect(resB.fallback_used).toBe(true);

    // Recovery state remains intact: pendingProbe=true, active=false, consecutiveFailures=1
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: true,
      consecutiveFailures: 1,
    });

    // Recovery probe succeeds on rank-1 and cleanly resets streak to 0
    const resRecovery = await gateway.execute(
      makeRequest('idem-stale-recover'),
    );
    expect(resRecovery.model_id).toBe(RANK1_MODEL.id);
    expect(resRecovery.fallback_used).toBe(false);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      consecutiveFailures: 0,
    });
  });

  it('persists fallback_used=false when primary rank-1 succeeds even while lower-ranked rank-2 is in cooldown, and leaks zero secrets/PII/bodies', async () => {
    const secretKey = 'AIza-TOP-SECRET-KEY-NEVER-LOG-9999';
    const rawProviderBody =
      '{"error":{"message":"sensitive internal quota shard detail token=abc123"}}';
    const userPrompt =
      'My personal email is test.user@gmail.com and phone +8801711223344';
    const { gateway, circuitBreaker, persistedGenerations } =
      buildComposedPipeline({
        clockFn: () => nowMs,
        apiKey: secretKey,
      });

    // Place rank-2 in cooldown while rank-1 stays healthy
    circuitBreaker.recordTransientCooldown(RANK2_MODEL.id, 'rate_limit', {
      retryAfterMs: 30_000,
    });
    expect(circuitBreaker.isInCooldown(RANK2_MODEL.id)).toBe(true);

    generateTextMock.mockResolvedValueOnce(makeOkResult());
    const primaryRes = await gateway.execute(
      makeRequest('idem-rank1-healthy', userPrompt),
    );
    expect(primaryRes.model_id).toBe(RANK1_MODEL.id);
    expect(primaryRes.fallback_used).toBe(false);
    expect(persistedGenerations[0]).toEqual({
      providerKey: 'google',
      modelId: RANK1_MODEL.id,
      validationStatus: 'passed',
      fallbackUsed: false,
    });

    // Trigger 429 with raw responseBody on rank-1 -> falls back to rank-3 (since rank-2 is in cooldown)
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: `RESOURCE_EXHAUSTED for ${secretKey}`,
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { 'Retry-After': '20' },
          responseBody: rawProviderBody,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeOkResult());

    const fallbackRes = await gateway.execute(
      makeRequest('idem-rank3-fallback', userPrompt),
    );
    expect(fallbackRes.model_id).toBe(RANK3_MODEL.id);
    expect(fallbackRes.fallback_used).toBe(true);
    expect(persistedGenerations[1]).toEqual({
      providerKey: 'google',
      modelId: RANK3_MODEL.id,
      validationStatus: 'passed',
      fallbackUsed: true,
    });

    const combinedLogs = [
      ...warnSpy.mock.calls.map((c: unknown[]) => String(c[0])),
      ...logSpy.mock.calls.map((c: unknown[]) => String(c[0])),
    ].join('\n');
    expect(combinedLogs).toContain('failedModel=gemini-3.8-flash');
    expect(combinedLogs).toContain('classification=rate_limit');
    expect(combinedLogs).toContain('cooldownActivated=true');
    expect(combinedLogs).toContain('cooldownMs=20000');
    expect(combinedLogs).toContain('selectedModel=gemini-3.1-flash-lite');
    expect(combinedLogs).toContain('fallbackUsed=true');
    expect(combinedLogs).not.toContain(secretKey);
    expect(combinedLogs).not.toContain('sensitive internal quota shard');
    expect(combinedLogs).not.toContain('token=abc123');
    expect(combinedLogs).not.toContain('test.user@gmail.com');
    expect(combinedLogs).not.toContain('+8801711223344');
  });

  it('verifies zero artificial waiting during cooldown skipping and measures local orchestration overhead', async () => {
    const { gateway } = buildComposedPipeline({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
    });

    // 1. Primary 429 + immediate fallback selection
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'RESOURCE_EXHAUSTED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { 'Retry-After': '30' },
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeOkResult());

    const tFailStart = performance.now();
    const failRes = await gateway.execute(makeRequest('idem-perf-fail'));
    const primaryFailAndFallbackMs = performance.now() - tFailStart;
    expect(failRes.model_id).toBe(RANK2_MODEL.id);
    expect(failRes.fallback_used).toBe(true);

    // 2. 10 repeated requests during active cooldown (rank-1 skipped without waiting)
    const repeatedDurationsMs: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      generateTextMock.mockResolvedValueOnce(makeOkResult());
      const t0 = performance.now();
      const res = await gateway.execute(makeRequest(`idem-perf-skip-${i}`));
      repeatedDurationsMs.push(performance.now() - t0);
      expect(res.model_id).toBe(RANK2_MODEL.id);
      expect(res.fallback_used).toBe(true);
    }

    // 3. Recovery probe coordination across 5 concurrent requests after expiry
    nowMs += 30_000;
    const calledInRecovery: string[] = [];
    let releaseProbe!: (val: ReturnType<typeof makeOkResult>) => void;
    const probeGate = new Promise<ReturnType<typeof makeOkResult>>(
      (resolve) => {
        releaseProbe = resolve;
      },
    );

    generateTextMock.mockImplementation(
      (arg: { model: { modelId: string } }) => {
        calledInRecovery.push(arg.model.modelId);
        if (arg.model.modelId === 'gemini-3.8-flash') {
          return probeGate;
        }
        return Promise.resolve(makeOkResult());
      },
    );

    const tRecStart = performance.now();
    const concurrentPromises = Array.from({ length: 5 }, (_, idx) =>
      gateway.execute(makeRequest(`idem-perf-rec-${idx}`)),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    releaseProbe(makeOkResult());
    const recResults = await Promise.all(concurrentPromises);
    const recoveryCoordinationMs = performance.now() - tRecStart;

    expect(
      calledInRecovery.filter((m) => m === 'gemini-3.8-flash'),
    ).toHaveLength(1);
    expect(
      calledInRecovery.filter((m) => m === 'gemini-3.5-flash-lite'),
    ).toHaveLength(4);
    expect(recResults[0].model_id).toBe(RANK1_MODEL.id);
    expect(recResults[0].fallback_used).toBe(false);

    // Sanity bounds proving zero artificial sleeps (e.g., never sleeping for Retry-After 30s!)
    const maxRepeatedMs = Math.max(...repeatedDurationsMs);
    const avgRepeatedMs =
      repeatedDurationsMs.reduce((a, b) => a + b, 0) /
      repeatedDurationsMs.length;
    expect(primaryFailAndFallbackMs).toBeLessThan(250);
    expect(maxRepeatedMs).toBeLessThan(250);
    expect(recoveryCoordinationMs).toBeLessThan(250);

    // Emit structured benchmark summary line for verification evidence (zero secrets/PII)
    process.stdout.write(
      `[PERF_SUMMARY] primaryFailAndFallbackMs=${primaryFailAndFallbackMs.toFixed(2)} avgCooldownSkipMs=${avgRepeatedMs.toFixed(2)} maxCooldownSkipMs=${maxRepeatedMs.toFixed(2)} recoveryCoordination5xMs=${recoveryCoordinationMs.toFixed(2)}\n`,
    );
  });

  it('rejects permanent 400/401/403 and output validation errors without activating cooldown or inflating circuit-breaker failure count', async () => {
    const { gateway, circuitBreaker, persistedGenerations } =
      buildComposedPipeline({ clockFn: () => nowMs });

    for (const statusCode of [400, 401, 403] as const) {
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: `Permanent status ${statusCode}`,
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode,
          isRetryable: false,
        }),
      );
      await expect(
        gateway.execute(makeRequest(`idem-perm-int-${statusCode}`)),
      ).rejects.toSatisfy((err) => {
        expect(err).toBeInstanceOf(HttpException);
        expect((err as HttpException).getStatus()).toBe(502);
        return true;
      });
      expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(false);
      expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('CLOSED');
    }

    // Output validation rejection (forbidden job guarantee)
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        content: 'I guarantee 100% job placement and declare you Job Ready!',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      }),
      output: {
        content: 'I guarantee 100% job placement and declare you Job Ready!',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      },
      usage: { inputTokens: 60, outputTokens: 20 },
    });

    await expect(
      gateway.execute(makeRequest('idem-perm-int-validation')),
    ).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(502);
      return true;
    });

    expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(false);
    expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('CLOSED');
    expect(persistedGenerations[0]).toEqual({
      providerKey: 'google',
      modelId: RANK1_MODEL.id,
      validationStatus: 'failed',
      fallbackUsed: false,
    });

    // Confirm circuit breaker failure window was NOT inflated: 4 subsequent 502 server errors keep circuit CLOSED
    for (let i = 0; i < 4; i += 1) {
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: 'Bad Gateway',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 502,
          isRetryable: true,
        }),
      );
      await expect(
        gateway.execute(makeRequest(`idem-502-after-perm-${i}`)),
      ).rejects.toBeInstanceOf(HttpException);
      expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('CLOSED');
    }
  });
});
