import 'reflect-metadata';
import { HttpException, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import { readAiModelCooldownConfiguration } from '../config.js';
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
import {
  VercelAiProviderAdapter,
  extractProviderRetryAfterMs,
} from './services/vercel-ai.adapter.js';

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

function okMentorPayload(
  content = 'Focus on PostgreSQL B-tree indexes first.',
): MentorChatOutput {
  return {
    content,
    language: 'en',
    safety_mode: false,
    learning_claim_recorded: false,
  };
}

function makeSuccessResult(payload: MentorChatOutput = okMentorPayload()) {
  return {
    text: JSON.stringify(payload),
    output: payload,
    usage: { inputTokens: 120, outputTokens: 45 },
  };
}

function makeGatewayHarness(options: {
  clockFn: () => number;
  randomFn?: () => number;
  models?: AiModelRecord[];
  configOverrides?: Record<string, string | undefined>;
  apiKey?: string;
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

  const adapter = new VercelAiProviderAdapter({
    apiKey: options.apiKey ?? 'AIza-FAKE-COOLDOWN-TEST-KEY-987654321',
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

function makeMentorRequest(
  idempotencyKey: string,
  untrustedInput = 'Explain REST APIs.',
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

describe('Finding #1 — Per-Model Transient Cooldown & Intelligent Fallback', () => {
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

  it('extracts provider Retry-After (seconds & HTTP-date) and Google RetryInfo retryDelay cleanly', () => {
    const errDeltaSeconds = new APICallError({
      message: 'RESOURCE_EXHAUSTED',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'Retry-After': '42' },
      isRetryable: true,
    });
    expect(extractProviderRetryAfterMs(errDeltaSeconds, nowMs)).toBe(42_000);

    const futureHttpDate = new Date(nowMs + 27_000).toUTCString();
    const errHttpDate = new APICallError({
      message: 'RESOURCE_EXHAUSTED',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'retry-after': futureHttpDate },
      isRetryable: true,
    });
    expect(extractProviderRetryAfterMs(errHttpDate, nowMs)).toBe(27_000);

    const errGoogleRetryInfo = new APICallError({
      message: 'RESOURCE_EXHAUSTED',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      requestBodyValues: {},
      statusCode: 429,
      responseBody: JSON.stringify({
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.RetryInfo',
              retryDelay: '18.5s',
            },
          ],
        },
      }),
      isRetryable: true,
    });
    expect(extractProviderRetryAfterMs(errGoogleRetryInfo, nowMs)).toBe(18_500);
  });

  it('honors HTTP 429 Retry-After, skips rank-1 during cooldown on repeated requests, and records accurate sanitized fallback telemetry', async () => {
    const secretKey = 'AIza-SUPER-SECRET-SHOULD-NEVER-LOG-429';
    const privatePrompt = 'My private mentor prompt about transitioning jobs';
    const { gateway, circuitBreaker, quotaGuard } = makeGatewayHarness({
      clockFn: () => nowMs,
      apiKey: secretKey,
    });

    // Call 1: rank-1 fails with 429 + Retry-After: 35s; rank-2 succeeds immediately
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: `RESOURCE_EXHAUSTED for ${secretKey}`,
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { 'Retry-After': '35' },
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    const first = await gateway.execute(
      makeMentorRequest('idem-429-1', privatePrompt),
    );
    expect(first.model_id).toBe(RANK2_MODEL.id);
    expect(first.fallback_used).toBe(true);
    expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(true);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      reason: 'rate_limit',
      consecutiveFailures: 1,
      remainingMs: 35_000,
    });

    // Telemetry persisted to public.ai_generations marks fallbackUsed=true and rank-2 modelId
    expect(quotaGuard.finalizeGenerationSuccess).toHaveBeenLastCalledWith(
      expect.objectContaining({
        modelId: RANK2_MODEL.id,
        fallbackUsed: true,
      }),
      null,
    );

    // Calls 2..5 during the 35s cooldown: rank-1 is NEVER invoked; rank-2 handles every request immediately
    nowMs += 10_000;
    for (let i = 2; i <= 5; i += 1) {
      generateTextMock.mockResolvedValueOnce(makeSuccessResult());
      const res = await gateway.execute(
        makeMentorRequest(`idem-429-${i}`, privatePrompt),
      );
      expect(res.model_id).toBe(RANK2_MODEL.id);
      expect(res.fallback_used).toBe(true);
    }

    // Total provider calls across 5 requests: 1 failed rank-1 + 5 successful rank-2 = 6 (NOT 10!)
    const calledModelIds = generateTextMock.mock.calls.map(
      ([arg]) => (arg as { model: { modelId: string } }).model.modelId,
    );
    expect(calledModelIds).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);

    // Verify structured telemetry logs capture failed model, classification, cooldown activation, selected model, fallbackUsed
    // and NEVER leak API keys or user prompts
    const allLogs = [
      ...warnSpy.mock.calls.map((c: unknown[]) => String(c[0])),
      ...logSpy.mock.calls.map((c: unknown[]) => String(c[0])),
    ].join('\n');
    expect(allLogs).toContain('failedModel=gemini-3.8-flash');
    expect(allLogs).toContain('classification=rate_limit');
    expect(allLogs).toContain('cooldownActivated=true');
    expect(allLogs).toContain('cooldownMs=35000');
    expect(allLogs).toContain('selectedModel=gemini-3.5-flash-lite');
    expect(allLogs).toContain('fallbackUsed=true');
    expect(allLogs).not.toContain(secretKey);
    expect(allLogs).not.toContain(privatePrompt);
  });

  it('cascades cleanly from rank-1 (503) to rank-2 (503) to rank-3 and skips both cooled-down models on subsequent turns', async () => {
    const { gateway, circuitBreaker } = makeGatewayHarness({
      clockFn: () => nowMs,
      randomFn: () => 0.5, // zero jitter offset -> exact base 15_000ms
    });

    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'UNAVAILABLE: gemini-3.8-flash overloaded',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 503,
          isRetryable: true,
        }),
      )
      .mockRejectedValueOnce(
        new APICallError({
          message: 'UNAVAILABLE: gemini-3.5-flash-lite overloaded',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
          requestBodyValues: {},
          statusCode: 503,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    const res1 = await gateway.execute(makeMentorRequest('idem-503-cascade-1'));
    expect(res1.model_id).toBe(RANK3_MODEL.id);
    expect(res1.fallback_used).toBe(true);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      reason: 'provider_unavailable',
      remainingMs: 15_000,
    });
    expect(circuitBreaker.getCooldownState(RANK2_MODEL.id)).toMatchObject({
      active: true,
      reason: 'provider_unavailable',
      remainingMs: 15_000,
    });

    // Next request goes straight to rank-3 in a single provider call
    generateTextMock.mockResolvedValueOnce(makeSuccessResult());
    const res2 = await gateway.execute(makeMentorRequest('idem-503-cascade-2'));
    expect(res2.model_id).toBe(RANK3_MODEL.id);
    expect(res2.fallback_used).toBe(true);
    expect(generateTextMock).toHaveBeenCalledTimes(4);
    expect(
      (generateTextMock.mock.calls[3][0] as { model: { modelId: string } })
        .model.modelId,
    ).toBe('gemini-3.1-flash-lite');
  });

  it('activates cooldown on provider timeout and transient network failures (ECONNRESET / fetch failed)', async () => {
    const { gateway, circuitBreaker } = makeGatewayHarness({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
    });

    // Rank-1 hits timeout (504 DEADLINE_EXCEEDED) -> rank-2 succeeds
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'DEADLINE_EXCEEDED while calling model',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 504,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    const resTimeout = await gateway.execute(makeMentorRequest('idem-timeout'));
    expect(resTimeout.model_id).toBe(RANK2_MODEL.id);
    expect(resTimeout.fallback_used).toBe(true);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      reason: 'timeout',
    });

    // Rank-2 hits transient network error (fetch failed / ECONNRESET) -> falls back to rank-3 and cools down rank-2
    const netErr = new TypeError('fetch failed', {
      cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
    });
    generateTextMock
      .mockRejectedValueOnce(netErr)
      .mockResolvedValueOnce(makeSuccessResult());

    const resNet = await gateway.execute(makeMentorRequest('idem-net-err'));
    expect(resNet.model_id).toBe(RANK3_MODEL.id);
    expect(resNet.fallback_used).toBe(true);
    expect(circuitBreaker.getCooldownState(RANK2_MODEL.id)).toMatchObject({
      active: true,
      reason: 'network_error',
    });
  });

  it('does NOT place permanent non-transient errors (400, 401, 403, or output validation failure) into cooldown or circuit breaker', async () => {
    const { gateway, circuitBreaker } = makeGatewayHarness({
      clockFn: () => nowMs,
    });

    const permanentCases = [
      { statusCode: 400, message: 'INVALID_ARGUMENT: malformed field' },
      { statusCode: 401, message: 'UNAUTHENTICATED: invalid API key' },
      { statusCode: 403, message: 'PERMISSION_DENIED: key restricted' },
    ] as const;

    for (const tc of permanentCases) {
      generateTextMock.mockRejectedValueOnce(
        new APICallError({
          message: tc.message,
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: tc.statusCode,
          isRetryable: false,
        }),
      );

      await expect(
        gateway.execute(makeMentorRequest(`idem-perm-${tc.statusCode}`)),
      ).rejects.toBeInstanceOf(HttpException);

      expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(false);
      expect(circuitBreaker.isAvailable(RANK1_MODEL.id)).toBe(true);
      expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('CLOSED');
    }

    // Output validation failure (e.g. forbidden job guarantee) must also NEVER activate cooldown
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        content: 'We guarantee 100% job placement as Job Ready!',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      }),
      output: {
        content: 'We guarantee 100% job placement as Job Ready!',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      },
      usage: { inputTokens: 80, outputTokens: 20 },
    });

    await expect(
      gateway.execute(makeMentorRequest('idem-validation-fail')),
    ).rejects.toSatisfy((err) => {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(502);
      return true;
    });

    expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(false);
    expect(circuitBreaker.isAvailable(RANK1_MODEL.id)).toBe(true);
    expect(circuitBreaker.getState(RANK1_MODEL.id)).toBe('CLOSED');
  });

  it('applies exponential backoff with configurable max cooldown & jitter, expires into single half-open probe, and recovers cleanly', async () => {
    const jitterSamples = [0.0, 1.0 - Number.EPSILON, 0.5, 0.5]; // -15%, +15%, 0%, 0%
    let sampleIdx = 0;
    const { gateway, circuitBreaker } = makeGatewayHarness({
      clockFn: () => nowMs,
      randomFn: () => jitterSamples[sampleIdx++] ?? 0.5,
      configOverrides: {
        AI_MODEL_COOLDOWN_BASE_MS: '10000',
        AI_MODEL_COOLDOWN_MAX_MS: '35000',
      },
    });

    // Failure #1 (no Retry-After): base 10s * 0.85 = 8,500ms
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'RESOURCE_EXHAUSTED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    await gateway.execute(makeMentorRequest('idem-exp-1'));
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      consecutiveFailures: 1,
      remainingMs: 8_500,
    });

    // Advance past 8,500ms -> cooldown expires into single half-open probe
    nowMs += 8_500;
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: true,
      probeInFlight: false,
    });

    // Failure #2 on half-open probe: 10s * 2 = 20s * 1.15 = 23,000ms
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'RESOURCE_EXHAUSTED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    await gateway.execute(makeMentorRequest('idem-exp-2'));
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      consecutiveFailures: 2,
      remainingMs: 23_000,
    });

    // Advance past 23,000ms -> Failure #3: 10s * 4 = 40s capped at configured max 35,000ms
    nowMs += 23_000;
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'RESOURCE_EXHAUSTED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    await gateway.execute(makeMentorRequest('idem-exp-3'));
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: true,
      consecutiveFailures: 3,
      remainingMs: 35_000,
    });

    // Advance past 35,000ms -> Half-open probe SUCCEEDS -> resets streak to 0 and restores primary!
    nowMs += 35_000;
    generateTextMock.mockResolvedValueOnce(makeSuccessResult());
    const recovered = await gateway.execute(makeMentorRequest('idem-exp-ok'));
    expect(recovered.model_id).toBe(RANK1_MODEL.id);
    expect(recovered.fallback_used).toBe(false);
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      consecutiveFailures: 0,
    });
  });

  it('prevents concurrent recovery-probe storms after cooldown expiry by admitting only one half-open probe', async () => {
    const { gateway, circuitBreaker } = makeGatewayHarness({
      clockFn: () => nowMs,
      randomFn: () => 0.5,
    });

    // Put rank-1 into 15s cooldown
    generateTextMock
      .mockRejectedValueOnce(
        new APICallError({
          message: 'RESOURCE_EXHAUSTED',
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce(makeSuccessResult());

    await gateway.execute(makeMentorRequest('idem-storm-setup'));
    expect(circuitBreaker.isInCooldown(RANK1_MODEL.id)).toBe(true);

    // Expire cooldown
    nowMs += 15_000;

    // Hold the single rank-1 recovery probe in flight while 4 concurrent requests arrive
    let resolveProbe!: (val: ReturnType<typeof makeSuccessResult>) => void;
    const probePromise = new Promise<ReturnType<typeof makeSuccessResult>>(
      (resolve) => {
        resolveProbe = resolve;
      },
    );

    const invokedModels: string[] = [];
    generateTextMock.mockImplementation(
      (arg: { model: { modelId: string } }) => {
        invokedModels.push(arg.model.modelId);
        if (arg.model.modelId === 'gemini-3.8-flash') {
          return probePromise;
        }
        return Promise.resolve(makeSuccessResult());
      },
    );

    const concurrentCalls = [
      gateway.execute(makeMentorRequest('idem-storm-1')),
      gateway.execute(makeMentorRequest('idem-storm-2')),
      gateway.execute(makeMentorRequest('idem-storm-3')),
      gateway.execute(makeMentorRequest('idem-storm-4')),
      gateway.execute(makeMentorRequest('idem-storm-5')),
    ];

    // Allow async pre-provider steps to schedule all 5 requests before resolving the single probe
    await new Promise<void>((resolve) => setImmediate(resolve));

    // Only ONE request probed rank-1; the other 4 went straight to rank-2 fallback
    expect(invokedModels.filter((m) => m === 'gemini-3.8-flash')).toHaveLength(
      1,
    );
    expect(
      invokedModels.filter((m) => m === 'gemini-3.5-flash-lite'),
    ).toHaveLength(4);

    resolveProbe(makeSuccessResult());
    const results = await Promise.all(concurrentCalls);

    expect(results[0].model_id).toBe(RANK1_MODEL.id);
    expect(results[0].fallback_used).toBe(false);
    for (const fallbackRes of results.slice(1)) {
      expect(fallbackRes.model_id).toBe(RANK2_MODEL.id);
      expect(fallbackRes.fallback_used).toBe(true);
    }
    expect(circuitBreaker.getCooldownState(RANK1_MODEL.id)).toMatchObject({
      active: false,
      pendingProbe: false,
      consecutiveFailures: 0,
    });
  });

  it('validates AI_MODEL_COOLDOWN_BASE_MS and AI_MODEL_COOLDOWN_MAX_MS configuration bounds', () => {
    expect(readAiModelCooldownConfiguration({})).toEqual({
      baseMs: 15_000,
      maxMs: 120_000,
    });
    expect(
      readAiModelCooldownConfiguration({
        AI_MODEL_COOLDOWN_BASE_MS: '5000',
        AI_MODEL_COOLDOWN_MAX_MS: '60000',
      }),
    ).toEqual({
      baseMs: 5_000,
      maxMs: 60_000,
    });
    expect(() =>
      readAiModelCooldownConfiguration({
        AI_MODEL_COOLDOWN_BASE_MS: '20000',
        AI_MODEL_COOLDOWN_MAX_MS: '10000',
      }),
    ).toThrow(/AI_MODEL_COOLDOWN_MAX_MS/);
    expect(() =>
      readAiModelCooldownConfiguration({ AI_MODEL_COOLDOWN_BASE_MS: '500' }),
    ).toThrow(/Invalid AI_MODEL_COOLDOWN_BASE_MS/);
  });
});
