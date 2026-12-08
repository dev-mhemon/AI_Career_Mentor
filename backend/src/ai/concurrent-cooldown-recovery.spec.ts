import 'reflect-metadata';
import { type ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import { ApiExceptionFilter } from '../common/http.js';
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
import {
  ProviderInvocationError,
  type ProviderAdapter,
  type ProviderInvocationRequest,
  type ProviderInvocationResult,
} from './services/provider.adapter.js';
import type { QuotaGuardService } from './services/quota-guard.service.js';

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

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function okMentorPayload(
  content = 'Focus on PostgreSQL indexing fundamentals.',
): MentorChatOutput {
  return {
    content,
    language: 'en',
    safety_mode: false,
    learning_claim_recorded: false,
  };
}

function makeSdkSuccess(payload: MentorChatOutput = okMentorPayload()) {
  return {
    text: JSON.stringify(payload),
    output: payload,
    usage: { inputTokens: 120, outputTokens: 45 },
  };
}

function makeAdapterSuccess(
  payload: MentorChatOutput = okMentorPayload(),
): ProviderInvocationResult {
  return {
    output: payload,
    inputUnits: 120,
    outputUnits: 45,
    usageVerified: true,
    latencyMs: 25,
  };
}

interface ContractErrorBody {
  code?: string;
  message?: string;
  details?: unknown[];
  retryable?: boolean;
  retryAfterSeconds?: number | null;
}

function expectContractError(
  error: unknown,
  expectedStatus: number,
  expectedCode: string,
  expected?: {
    retryable?: boolean;
    retryAfterSeconds?: number | null;
  },
): ContractErrorBody {
  expect(error).toBeInstanceOf(HttpException);
  const httpErr = error as HttpException;
  expect(httpErr.getStatus()).toBe(expectedStatus);
  const body = httpErr.getResponse() as ContractErrorBody;
  expect(body.code).toBe(expectedCode);
  if (expected?.retryable !== undefined) {
    expect(body.retryable).toBe(expected.retryable);
  }
  if (expected && 'retryAfterSeconds' in expected) {
    if (expected.retryAfterSeconds === null) {
      expect('retryAfterSeconds' in body).toBe(false);
    } else {
      expect(body.retryAfterSeconds).toBe(expected.retryAfterSeconds);
    }
  }
  return body;
}

function serializeViaExceptionFilter(error: unknown): {
  statusCode: number;
  headers: Record<string, string | number>;
  jsonBody: Record<string, unknown>;
} {
  const headers: Record<string, string | number> = {
    'X-Request-Id': 'req-test-001',
  };
  let statusCode = 0;
  let jsonBody: Record<string, unknown> = {};

  const responseMock = {
    setHeader: vi.fn((name: string, value: string | number) => {
      headers[name] = value;
    }),
    getHeader: vi.fn((name: string) => headers[name]),
    status: vi.fn((code: number) => {
      statusCode = code;
      return {
        json: vi.fn((payload: Record<string, unknown>) => {
          jsonBody = payload;
        }),
      };
    }),
  };

  const hostMock = {
    switchToHttp: () => ({
      getRequest: () => ({ path: '/api/v1/mentor/messages' }),
      getResponse: () => responseMock,
    }),
  } as unknown as ArgumentsHost;

  new ApiExceptionFilter().catch(error, hostMock);
  return { statusCode, headers, jsonBody };
}

function makeRequest(idempotencyKey: string, timeoutMs = 10_000) {
  return {
    task: 'mentor_chat' as const,
    user_id: USER_ID,
    context: {},
    untrusted_inputs: ['Explain database transactions.'],
    output_schema: 'mentor_chat.v1',
    language: 'en' as const,
    idempotency_key: idempotencyKey,
    mode: 'real_user' as const,
    budget: {
      max_input_units: 4_000,
      max_output_units: 1_500,
      timeout_ms: timeoutMs,
    },
  };
}

function makeHarness(options: {
  clockFn: () => number;
  randomFn?: () => number;
  models?: AiModelRecord[];
  customAdapter?: ProviderAdapter;
  configOverrides?: Record<string, string | undefined>;
}) {
  const modelsFromDb = options.models ?? [
    RANK3_MODEL,
    RANK1_MODEL,
    RANK2_MODEL,
  ];
  const templates = new Map(
    getBuiltInPromptTemplates().map((t) => [t.task, t]),
  );

  const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM public.ai_models')) {
      return modelsFromDb;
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
    ...options.configOverrides,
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

  const quotaGuard = {
    reserveUserQuota: vi.fn().mockResolvedValue({
      reservationId: null,
      telemetryRequestId: '77777777-7777-4777-8777-777777777777',
    }),
    touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
    finalizeGenerationSuccess: vi.fn().mockResolvedValue(GENERATION_ID),
    finalizeGenerationFailure: vi.fn().mockResolvedValue(null),
    failQuotaReservation: vi.fn().mockResolvedValue(undefined),
  } as unknown as QuotaGuardService;

  const adapter: ProviderAdapter =
    options.customAdapter ??
    new VercelAiProviderAdapter({
      apiKey: 'AIza-MOCK-CONCURRENT-COOLDOWN-TEST-KEY',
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
    quotaGuard,
    adapter,
  };
}

describe('R32 Slice 03B — Concurrent Cooldown & Half-Open Recovery Remediation', () => {
  let nowMs: number;

  beforeEach(() => {
    nowMs = 1_700_000_000_000;
    generateTextMock.mockReset();
    googleModelFactoryMock.mockClear();
    createGoogleMock.mockClear();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns 503 AI_BUDGET_EXHAUSTED with bounded retryAfterSeconds and Retry-After header when all models are actively cooling down', async () => {
    const { gateway, circuitBreaker } = makeHarness({ clockFn: () => nowMs });

    // Place all 3 models into active cooldown with distinct remaining delays (120s, 30s, 15s)
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 65_258_000, // Google RetryInfo clamped to max 120s
    });
    circuitBreaker.recordTransientCooldown(
      RANK2_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 30_000 },
    );
    circuitBreaker.recordTransientCooldown(
      RANK3_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 15_000 },
    );

    let caught: unknown;
    try {
      await gateway.execute(makeRequest('idem-all-cooling'));
    } catch (err) {
      caught = err;
    }

    expectContractError(caught, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: 15,
    });
    expect(generateTextMock).not.toHaveBeenCalled();

    // Verify canonical C05 error envelope + HTTP Retry-After header serialization
    const serialized = serializeViaExceptionFilter(caught);
    expect(serialized.statusCode).toBe(503);
    expect(serialized.headers['Retry-After']).toBe(15);
    expect(serialized.jsonBody).toMatchObject({
      success: false,
      error: {
        code: 'AI_BUDGET_EXHAUSTED',
        retryable: true,
        retryAfterSeconds: 15,
        requestId: 'req-test-001',
      },
    });
  });

  it('returns 503 AI_BUDGET_EXHAUSTED (never 502) when all models have active half-open probes (both selection-time and concurrent admission race)', async () => {
    const { gateway, circuitBreaker } = makeHarness({ clockFn: () => nowMs });

    // Put all 3 models into cooldown, then advance past expiry so all 3 enter pending half-open state
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 15_000,
    });
    circuitBreaker.recordTransientCooldown(
      RANK2_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 15_000 },
    );
    circuitBreaker.recordTransientCooldown(
      RANK3_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 15_000 },
    );
    nowMs += 15_000;

    // Hold all 3 half-open probes in flight via controlled deferreds (exact Slice 03B 5x burst scenario)
    const deferredByModel = new Map<
      string,
      Deferred<ReturnType<typeof makeSdkSuccess>>
    >([
      ['gemini-3.8-flash', createDeferred()],
      ['gemini-3.5-flash-lite', createDeferred()],
      ['gemini-3.1-flash-lite', createDeferred()],
    ]);
    const invokeCounts = new Map<string, number>();

    generateTextMock.mockImplementation(
      (arg: { model: { modelId: string } }) => {
        const modelId = arg.model.modelId;
        invokeCounts.set(modelId, (invokeCounts.get(modelId) ?? 0) + 1);
        return deferredByModel.get(modelId)!.promise;
      },
    );

    // 1. Fire 5 concurrent requests simultaneously (hits execution-loop acquireAttempt race for reqs 4 & 5)
    const burstPromises = Array.from({ length: 5 }, (_, idx) =>
      gateway.execute(makeRequest(`idem-all-probes-race-${idx}`)),
    );
    const settledBurstPromise = Promise.allSettled(burstPromises);

    await new Promise<void>((resolve) => setImmediate(resolve));

    // Exactly ONE probe per model in flight — zero duplicate provider invocations
    expect(invokeCounts.get('gemini-3.8-flash')).toBe(1);
    expect(invokeCounts.get('gemini-3.5-flash-lite')).toBe(1);
    expect(invokeCounts.get('gemini-3.1-flash-lite')).toBe(1);

    // 2. While all 3 probes are STILL in flight, send a 6th request (hits selection-time route.candidates.length === 0)
    let selectionTimeErr: unknown;
    try {
      await gateway.execute(makeRequest('idem-all-probes-selection'));
    } catch (err) {
      selectionTimeErr = err;
    }
    expectContractError(selectionTimeErr, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: null,
    });

    // Resolve probes: rank-1 fails 429 (RetryInfo 64.8s -> clamped 64.873s), rank-2 & rank-3 succeed
    deferredByModel.get('gemini-3.8-flash')!.reject(
      new APICallError({
        message: 'RESOURCE_EXHAUSTED',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 429,
        responseBody: JSON.stringify({
          error: {
            code: 429,
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                retryDelay: '64.873s',
              },
            ],
          },
        }),
        isRetryable: true,
      }),
    );
    deferredByModel.get('gemini-3.5-flash-lite')!.resolve(makeSdkSuccess());
    deferredByModel.get('gemini-3.1-flash-lite')!.resolve(makeSdkSuccess());

    const outcomes = await settledBurstPromise;
    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');

    // 2 probes succeeded (rank-2, rank-3); 3 rejected (rank-1 429 owner + 2 concurrent overflow requests)
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(3);

    // Every rejected request MUST receive 503 AI_BUDGET_EXHAUSTED — ZERO 502 AI_SERVICE_ERROR
    for (const rej of rejected) {
      expectContractError(rej.reason, 503, 'AI_BUDGET_EXHAUSTED', {
        retryable: true,
      });
    }

    // Still strictly 1 invocation per model (no duplicate probes)
    expect(invokeCounts.get('gemini-3.8-flash')).toBe(1);
    expect(invokeCounts.get('gemini-3.5-flash-lite')).toBe(1);
    expect(invokeCounts.get('gemini-3.1-flash-lite')).toBe(1);

    // Rank-2 and rank-3 recovered cleanly; rank-1 backed off with consecutiveFailures = 2
    expect(circuitBreaker.getCooldownState(RANK2_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      probeInFlight: false,
      consecutiveFailures: 0,
    });
    expect(circuitBreaker.getCooldownState(RANK3_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      probeInFlight: false,
      consecutiveFailures: 0,
    });
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      probeInFlight: false,
      consecutiveFailures: 2,
    });
  });

  it('returns 503 AI_BUDGET_EXHAUSTED for mixed active cooldown and active half-open probe states (both cooldown probes and HALF_OPEN circuit canaries)', async () => {
    const { gateway, circuitBreaker } = makeHarness({ clockFn: () => nowMs });

    // Rank-1 & Rank-2 actively cooling down; Rank-3 has an active cooldown recovery probe in flight
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 60_000,
    });
    circuitBreaker.recordTransientCooldown(
      RANK2_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 30_000 },
    );
    circuitBreaker.recordTransientCooldown(
      RANK3_MODEL.id,
      'provider_unavailable',
      { retryAfterMs: 10_000 },
    );
    nowMs += 10_000; // Rank-3 expired into pendingProbe; Rank-1 (50s) & Rank-2 (20s) still cooling

    const rank3Deferred = createDeferred<ReturnType<typeof makeSdkSuccess>>();
    generateTextMock.mockImplementationOnce(() => rank3Deferred.promise);

    const probeCall = gateway.execute(makeRequest('idem-mixed-probe-owner'));
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(circuitBreaker.getUnavailabilityReason(RANK1_MODEL.id)).toBe(
      'cooldown_active',
    );
    expect(circuitBreaker.getUnavailabilityReason(RANK2_MODEL.id)).toBe(
      'cooldown_active',
    );
    expect(circuitBreaker.getUnavailabilityReason(RANK3_MODEL.id)).toBe(
      'cooldown_probe_in_flight',
    );

    // Concurrent request while mixed cooldown + active probe exists -> 503 AI_BUDGET_EXHAUSTED (no invented retryAfterSeconds)
    let mixedErr: unknown;
    try {
      await gateway.execute(makeRequest('idem-mixed-overflow'));
    } catch (err) {
      mixedErr = err;
    }
    expectContractError(mixedErr, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: null,
    });

    rank3Deferred.resolve(makeSdkSuccess());
    const ownerRes = await probeCall;
    expect(ownerRes.model_id).toBe(RANK3_MODEL.id);
    expect(ownerRes.fallback_used).toBe(true);

    // Also verify HALF_OPEN circuit canary in flight + cooldown on other models -> 503 AI_BUDGET_EXHAUSTED
    for (let i = 0; i < CircuitBreakerService.FAILURE_THRESHOLD; i += 1) {
      circuitBreaker.recordFailure(RANK3_MODEL.id);
    }
    expect(circuitBreaker.getState(RANK3_MODEL.id)).toBe('OPEN');
    nowMs += 60_000;
    expect(circuitBreaker.getState(RANK3_MODEL.id)).toBe('HALF_OPEN');

    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 20_000,
    });
    circuitBreaker.recordTransientCooldown(RANK2_MODEL.id, 'rate_limit', {
      retryAfterMs: 20_000,
    });

    const canaryDeferred = createDeferred<ReturnType<typeof makeSdkSuccess>>();
    generateTextMock.mockImplementationOnce(() => canaryDeferred.promise);
    const canaryCall = gateway.execute(makeRequest('idem-halfopen-canary'));
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(circuitBreaker.getUnavailabilityReason(RANK3_MODEL.id)).toBe(
      'half_open_probe_in_flight',
    );

    let canaryMixedErr: unknown;
    try {
      await gateway.execute(makeRequest('idem-halfopen-mixed-overflow'));
    } catch (err) {
      canaryMixedErr = err;
    }
    expectContractError(canaryMixedErr, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: null,
    });

    canaryDeferred.resolve(makeSdkSuccess());
    await expect(canaryCall).resolves.toMatchObject({
      model_id: RANK3_MODEL.id,
      status: 'ok',
    });
  });

  it('allows exactly one probe owner among five concurrent requests competing for a single half-open model and rejects the other four with 503', async () => {
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      models: [RANK1_MODEL],
    });

    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 15_000,
    });
    nowMs += 15_000;

    const probeDeferred = createDeferred<ReturnType<typeof makeSdkSuccess>>();
    let invokeCount = 0;
    generateTextMock.mockImplementation(() => {
      invokeCount += 1;
      return probeDeferred.promise;
    });

    const fiveCalls = Promise.allSettled(
      Array.from({ length: 5 }, (_, idx) =>
        gateway.execute(makeRequest(`idem-single-halfopen-${idx}`)),
      ),
    );

    await new Promise<void>((resolve) => setImmediate(resolve));

    // Strictly ONE probe invocation
    expect(invokeCount).toBe(1);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id).probeInFlight).toBe(
      true,
    );

    probeDeferred.resolve(makeSdkSuccess());
    const outcomes = await fiveCalls;

    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    expect(invokeCount).toBe(1);

    for (const rej of rejected) {
      expectContractError(rej.reason, 503, 'AI_BUDGET_EXHAUSTED', {
        retryable: true,
        retryAfterSeconds: null,
      });
    }

    // Cooldown fully cleared after probe success
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      probeInFlight: false,
      consecutiveFailures: 0,
    });
  });

  it('preserves normal fallback routing when an eligible fallback model remains available while rank-1 has an active half-open probe', async () => {
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      models: [RANK1_MODEL, RANK2_MODEL],
    });

    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 15_000,
    });
    nowMs += 15_000;

    const rank1Deferred = createDeferred<ReturnType<typeof makeSdkSuccess>>();
    const invoked: string[] = [];
    generateTextMock.mockImplementation(
      (arg: { model: { modelId: string } }) => {
        invoked.push(arg.model.modelId);
        if (arg.model.modelId === 'gemini-3.8-flash') {
          return rank1Deferred.promise;
        }
        return Promise.resolve(makeSdkSuccess());
      },
    );

    const calls = Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        gateway.execute(makeRequest(`idem-fallback-avail-${idx}`)),
      ),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(invoked.filter((m) => m === 'gemini-3.8-flash')).toHaveLength(1);
    expect(invoked.filter((m) => m === 'gemini-3.5-flash-lite')).toHaveLength(
      4,
    );

    rank1Deferred.resolve(makeSdkSuccess());
    const results = await calls;
    expect(results[0]).toMatchObject({
      model_id: RANK1_MODEL.id,
      fallback_used: false,
    });
    for (const res of results.slice(1)) {
      expect(res).toMatchObject({
        model_id: RANK2_MODEL.id,
        fallback_used: true,
      });
    }
  });

  it('restores exponential cooldown/backoff and RetryInfo clamping when a half-open probe fails with transient 429/503', async () => {
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
      models: [RANK1_MODEL],
    });

    // Initial transient failure -> 15s cooldown (streak = 1)
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit');
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      consecutiveFailures: 1,
      remainingMs: 15_000,
    });

    // Expire into half-open -> probe fails with 503 (no Retry-After) -> exponential backoff 30s (streak = 2)
    nowMs += 15_000;
    generateTextMock.mockRejectedValueOnce(
      new APICallError({
        message: 'UNAVAILABLE',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 503,
        isRetryable: true,
      }),
    );

    let err1: unknown;
    try {
      await gateway.execute(makeRequest('idem-probe-fail-503'));
    } catch (err) {
      err1 = err;
    }
    expectContractError(err1, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: 30,
    });
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      probeInFlight: false,
      consecutiveFailures: 2,
      remainingMs: 30_000,
    });

    // Expire 30s -> probe fails with 429 + 18-hour Google RetryInfo -> clamped to 120s (streak = 3)
    nowMs += 30_000;
    generateTextMock.mockRejectedValueOnce(
      new APICallError({
        message: 'RESOURCE_EXHAUSTED',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 429,
        responseBody: JSON.stringify({
          error: {
            code: 429,
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                retryDelay: '65258s',
              },
            ],
          },
        }),
        isRetryable: true,
      }),
    );

    let err2: unknown;
    try {
      await gateway.execute(makeRequest('idem-probe-fail-retryinfo'));
    } catch (err) {
      err2 = err;
    }
    expectContractError(err2, 503, 'AI_BUDGET_EXHAUSTED', {
      retryable: true,
      retryAfterSeconds: 120,
    });
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      probeInFlight: false,
      consecutiveFailures: 3,
      remainingMs: 120_000,
    });
  });

  it('safely releases probe ownership when a probe throws an unexpected exception without leaving stuck locks', async () => {
    const customAdapter: ProviderAdapter = {
      invoke: vi
        .fn<
          (req: ProviderInvocationRequest) => Promise<ProviderInvocationResult>
        >()
        .mockRejectedValueOnce(new Error('Unexpected runtime adapter crash'))
        .mockResolvedValueOnce(makeAdapterSuccess()),
    };
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      models: [RANK1_MODEL],
      customAdapter,
    });

    // Move RANK1 into pending half-open probe state
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 15_000,
    });
    nowMs += 15_000;

    // Probe throws unexpected non-ProviderInvocationError -> preserves 502 AI_SERVICE_ERROR AND releases probe ownership
    let caught: unknown;
    try {
      await gateway.execute(makeRequest('idem-probe-exception'));
    } catch (err) {
      caught = err;
    }
    expectContractError(caught, 502, 'AI_SERVICE_ERROR', { retryable: true });

    // Ownership MUST NOT be stuck!
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id).probeInFlight).toBe(
      false,
    );
    expect(circuitBreaker.isAvailable(RANK1_MODEL.id)).toBe(true);

    // Next request acquires the probe cleanly and succeeds, clearing cooldown state
    const recovered = await gateway.execute(
      makeRequest('idem-probe-after-exception'),
    );
    expect(recovered.model_id).toBe(RANK1_MODEL.id);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      probeInFlight: false,
      consecutiveFailures: 0,
    });
  });

  it('releases probe ownership cleanly on both provider timeout and external AbortSignal timeout with zero stuck locks', async () => {
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
      models: [RANK1_MODEL],
    });

    // 1. Provider timeout (504 DEADLINE_EXCEEDED) during half-open probe -> settles ownership + enters backoff cooldown
    circuitBreaker.recordTransientCooldown(RANK1_MODEL.id, 'rate_limit', {
      retryAfterMs: 15_000,
    });
    nowMs += 15_000;

    generateTextMock.mockRejectedValueOnce(
      new APICallError({
        message: 'DEADLINE_EXCEEDED',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
        requestBodyValues: {},
        statusCode: 504,
        isRetryable: true,
      }),
    );

    let providerTimeoutErr: unknown;
    try {
      await gateway.execute(makeRequest('idem-probe-provider-timeout'));
    } catch (err) {
      providerTimeoutErr = err;
    }
    expectContractError(providerTimeoutErr, 504, 'AI_TIMEOUT', {
      retryable: true,
    });
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      probeInFlight: false,
      reason: 'timeout',
      consecutiveFailures: 2,
      remainingMs: 30_000,
    });

    // Advance 30s -> probe slot is available again (not stuck!)
    nowMs += 30_000;
    expect(circuitBreaker.isAvailable(RANK1_MODEL.id)).toBe(true);

    // 2. Caller AbortSignal aborts while half-open probe is in flight -> releases probe ownership immediately
    const abortController = new AbortController();
    const hangingDeferred = createDeferred<ReturnType<typeof makeSdkSuccess>>();
    generateTextMock.mockImplementationOnce(() => hangingDeferred.promise);

    const abortedCall = gateway.execute(
      makeRequest('idem-probe-caller-abort'),
      { signal: abortController.signal },
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id).probeInFlight).toBe(
      true,
    );

    abortController.abort();
    hangingDeferred.reject(
      Object.assign(new Error('Request aborted'), { name: 'AbortError' }),
    );

    let abortErr: unknown;
    try {
      await abortedCall;
    } catch (err) {
      abortErr = err;
    }
    expectContractError(abortErr, 504, 'AI_TIMEOUT', { retryable: true });
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id).probeInFlight).toBe(
      false,
    );
    expect(circuitBreaker.isAvailable(RANK1_MODEL.id)).toBe(true);

    // Next request immediately succeeds and clears cooldown
    generateTextMock.mockResolvedValueOnce(makeSdkSuccess());
    const recovered = await gateway.execute(
      makeRequest('idem-probe-after-abort'),
    );
    expect(recovered.model_id).toBe(RANK1_MODEL.id);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      probeInFlight: false,
      consecutiveFailures: 0,
    });
  });

  it('preserves existing error classification for genuine upstream 5xx, 400/401/403, timeout, and OPEN 5xx circuit quarantine (never converts them into 503)', async () => {
    const { gateway, circuitBreaker } = makeHarness({
      clockFn: () => nowMs,
      models: [RANK1_MODEL],
    });

    // 1. Genuine upstream 502 Bad Gateway -> 502 AI_SERVICE_ERROR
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
      gateway.execute(makeRequest('idem-genuine-502')),
    ).rejects.toSatisfy((err) => {
      expectContractError(err, 502, 'AI_SERVICE_ERROR', { retryable: true });
      return true;
    });

    // 2. Genuine upstream 400 invalid_request & 401 auth_error -> 502 AI_SERVICE_ERROR
    for (const statusCode of [400, 401] as const) {
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: `Permanent upstream ${statusCode}`,
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode,
          isRetryable: false,
        }),
      );
      await expect(
        gateway.execute(makeRequest(`idem-genuine-${statusCode}`)),
      ).rejects.toSatisfy((err) => {
        expectContractError(err, 502, 'AI_SERVICE_ERROR');
        return true;
      });
    }

    // 3. Genuine 504 timeout -> 504 AI_TIMEOUT
    const timeoutAdapter: ProviderAdapter = {
      invoke: vi
        .fn()
        .mockRejectedValueOnce(
          new ProviderInvocationError('timeout', 'Upstream timed out', 504),
        ),
    };
    const timeoutHarness = makeHarness({
      clockFn: () => nowMs,
      models: [RANK1_MODEL],
      customAdapter: timeoutAdapter,
    });
    await expect(
      timeoutHarness.gateway.execute(makeRequest('idem-genuine-timeout')),
    ).rejects.toSatisfy((err) => {
      expectContractError(err, 504, 'AI_TIMEOUT', { retryable: true });
      return true;
    });

    // 4. All models quarantined in OPEN circuit state (5 consecutive 5xx failures) -> 502 AI_SERVICE_ERROR
    for (let i = 0; i < CircuitBreakerService.FAILURE_THRESHOLD; i += 1) {
      circuitBreaker.recordFailure(RANK1_MODEL.id);
    }
    expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('OPEN');
    await expect(
      gateway.execute(makeRequest('idem-circuit-open-502')),
    ).rejects.toSatisfy((err) => {
      expectContractError(err, 502, 'AI_SERVICE_ERROR', { retryable: true });
      return true;
    });
  });

  it('passes 25 repeated deterministic concurrency rounds across mixed probe outcomes with zero race conditions, duplicate probes, 502 misclassifications, or lock leaks', async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      for (let round = 0; round < 25; round += 1) {
        const { gateway, circuitBreaker } = makeHarness({
          clockFn: () => nowMs,
          randomFn: () => 0.5,
        });

        // Put all 3 models into expired-cooldown half-open state
        for (const m of [RANK1_MODEL, RANK2_MODEL, RANK3_MODEL]) {
          circuitBreaker.recordTransientCooldown(m.id, 'rate_limit', {
            retryAfterMs: 15_000,
          });
        }
        nowMs += 15_000;

        const deferreds = new Map<
          string,
          Deferred<ReturnType<typeof makeSdkSuccess>>
        >([
          ['gemini-3.8-flash', createDeferred()],
          ['gemini-3.5-flash-lite', createDeferred()],
          ['gemini-3.1-flash-lite', createDeferred()],
        ]);
        const counts = new Map<string, number>();

        generateTextMock.mockReset();
        generateTextMock.mockImplementation(
          (arg: { model: { modelId: string } }) => {
            const id = arg.model.modelId;
            counts.set(id, (counts.get(id) ?? 0) + 1);
            return deferreds.get(id)!.promise;
          },
        );

        // Fire 6 concurrent requests (3 probe winners + 3 overflow requests)
        const roundPromise = Promise.allSettled(
          Array.from({ length: 6 }, (_, idx) =>
            gateway.execute(makeRequest(`idem-stress-r${round}-${idx}`)),
          ),
        );

        await new Promise<void>((resolve) => setImmediate(resolve));

        // Exactly 1 probe per model every single round
        expect(counts.get('gemini-3.8-flash')).toBe(1);
        expect(counts.get('gemini-3.5-flash-lite')).toBe(1);
        expect(counts.get('gemini-3.1-flash-lite')).toBe(1);

        // Vary resolution order and outcomes deterministically across rounds
        const mod = round % 3;
        if (mod === 0) {
          // All 3 probes succeed
          deferreds.get('gemini-3.1-flash-lite')!.resolve(makeSdkSuccess());
          deferreds.get('gemini-3.8-flash')!.resolve(makeSdkSuccess());
          deferreds.get('gemini-3.5-flash-lite')!.resolve(makeSdkSuccess());
        } else if (mod === 1) {
          // Rank-1 gets 429, Rank-2 & Rank-3 succeed
          deferreds.get('gemini-3.8-flash')!.reject(
            new APICallError({
              message: 'RESOURCE_EXHAUSTED',
              url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
              requestBodyValues: {},
              statusCode: 429,
              responseHeaders: { 'Retry-After': '20' },
              isRetryable: true,
            }),
          );
          deferreds.get('gemini-3.5-flash-lite')!.resolve(makeSdkSuccess());
          deferreds.get('gemini-3.1-flash-lite')!.resolve(makeSdkSuccess());
        } else {
          // All 3 probes fail transiently (429 / 503 / 503)
          deferreds.get('gemini-3.8-flash')!.reject(
            new APICallError({
              message: 'RESOURCE_EXHAUSTED',
              url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
              requestBodyValues: {},
              statusCode: 429,
              isRetryable: true,
            }),
          );
          deferreds.get('gemini-3.5-flash-lite')!.reject(
            new APICallError({
              message: 'UNAVAILABLE',
              url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
              requestBodyValues: {},
              statusCode: 503,
              isRetryable: true,
            }),
          );
          deferreds.get('gemini-3.1-flash-lite')!.reject(
            new APICallError({
              message: 'UNAVAILABLE',
              url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
              requestBodyValues: {},
              statusCode: 503,
              isRetryable: true,
            }),
          );
        }

        const outcomes = await roundPromise;
        const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
        const rejected = outcomes.filter((o) => o.status === 'rejected');

        const expectedFulfilled = mod === 0 ? 3 : mod === 1 ? 2 : 0;
        expect(fulfilled).toHaveLength(expectedFulfilled);
        expect(rejected).toHaveLength(6 - expectedFulfilled);

        // ZERO 502 misclassifications in any round
        for (const rej of rejected) {
          expectContractError(rej.reason, 503, 'AI_BUDGET_EXHAUSTED', {
            retryable: true,
          });
        }

        // ZERO leaked probe locks after every round
        for (const m of [RANK1_MODEL, RANK2_MODEL, RANK3_MODEL]) {
          expect(circuitBreaker.getCooldownState(m.id).probeInFlight).toBe(
            false,
          );
        }
      }
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
