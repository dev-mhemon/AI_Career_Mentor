import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import {
  readAiGatewayConfiguration,
  readGoogleAiProviderConfiguration,
  validateConfiguration,
} from '../config.js';
import { AI_TASKS, type AIRequestDTO, type AiModelRecord } from './ai.types.js';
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
  type ProviderAdapter,
  type ProviderInvocationRequest,
  type ProviderInvocationResult,
} from './services/provider.adapter.js';
import { QuotaGuardService } from './services/quota-guard.service.js';
import { SyntheticLiveBoundaryService } from './services/synthetic-live-boundary.service.js';
import { VercelAiProviderAdapter } from './services/vercel-ai.adapter.js';

const { generateTextMock, createGoogleMock } = vi.hoisted(() => {
  const generateText = vi.fn();
  const modelFactory = vi.fn((modelId: string) => ({
    provider: 'google.generative-ai',
    modelId,
  }));
  const createGoogle = vi.fn(() => modelFactory);
  return {
    generateTextMock: generateText,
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

const SYNTHETIC_USER_ID = '11111111-1111-4111-8111-111111111111';
const REAL_USER_ID = '99999999-9999-4999-8999-999999999999';
const PHONE_USER_ID = '88888888-8888-4888-8888-888888888888';
const UNKNOWN_USER_ID = '77777777-7777-4777-8777-777777777777';
const SUSPENDED_SYNTHETIC_USER_ID = '66666666-6666-4666-8666-666666666666';
const INACTIVE_SYNTHETIC_USER_ID = '55555555-5555-4555-8555-555555555555';
const LINKED_OAUTH_SYNTHETIC_USER_ID = '54444444-4444-4444-8444-444444444444';
const PHONE_PLACEHOLDER_USER_ID = '53333333-3333-4333-8333-333333333333';
const MENTOR_PLACEHOLDER_USER_ID = '52222222-2222-4222-8222-222222222222';
const PROMPT_ID = '33333333-3333-4333-8333-333333333333';
const GENERATION_ID = '44444444-4444-4444-8444-444444444444';

const BASE_STARTUP_ENV: Record<string, unknown> = {
  NODE_ENV: 'test',
  SUPABASE_URL: 'http://127.0.0.1:56321',
  SUPABASE_ANON_KEY: 'sb_publishable_local_test_key',
  DB_HOST: '127.0.0.1',
  DB_PORT: '56322',
  DB_USER: 'postgres',
  DB_PASSWORD: 'local-test-password',
  DB_NAME: 'postgres',
};

const PROD_APPROVED_GOOGLE_MODEL: AiModelRecord = {
  id: '22222222-2222-4222-8222-222222222221',
  provider_key: 'google',
  model_identifier: 'gemini-3.8-flash',
  display_name: 'Google Gemini 3.8 Flash (Production Approved)',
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

const SYNTHETIC_LIVE_GOOGLE_MODEL: AiModelRecord = {
  id: '22222222-2222-4222-8222-222222222222',
  provider_key: 'google_synthetic_live',
  model_identifier: 'gemini-3.8-flash',
  display_name: 'Google Gemini 3.8 Flash (Synthetic-Live)',
  input_price_per_m_units: 0.75,
  output_price_per_m_units: 3.75,
  pricing_status: 'verified',
  pricing_verified_at: new Date().toISOString(),
  pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: false,
  fallback_rank: 1,
  is_active: true,
};

const OFFLINE_SYNTHETIC_MODEL: AiModelRecord = {
  id: '22222222-2222-4222-8222-222222222223',
  provider_key: 'synthetic',
  model_identifier: 'synthetic-offline-v1',
  display_name: 'Offline Synthetic',
  input_price_per_m_units: 0,
  output_price_per_m_units: 0,
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: false,
  fallback_rank: 1,
  is_active: true,
};

const UNSUPPORTED_OPENAI_MODEL: AiModelRecord = {
  id: '22222222-2222-4222-8222-222222222224',
  provider_key: 'openai',
  model_identifier: 'gpt-4o-mini',
  display_name: 'Unsupported OpenAI',
  input_price_per_m_units: 0.15,
  output_price_per_m_units: 0.6,
  pricing_status: 'verified',
  approved_tasks: [...AI_TASKS],
  real_user_data_approved: false,
  fallback_rank: 1,
  is_active: true,
};

function makeConfigService(values: Record<string, unknown>): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function makeBaseRequest(overrides: Partial<AIRequestDTO> = {}): AIRequestDTO {
  return {
    task: 'mentor_chat',
    user_id: SYNTHETIC_USER_ID,
    context: { target_role: 'backend-development', target_level: 'junior' },
    untrusted_inputs: ['How should I study PostgreSQL indexes?'],
    output_schema: 'mentor_chat.v1',
    language: 'en',
    idempotency_key: 'idem-synth-live-1',
    budget: {
      max_input_units: 2_000,
      max_output_units: 500,
      timeout_ms: 5_000,
    },
    ...overrides,
  };
}

function expectHttpCode(err: unknown, status: number, code: string): boolean {
  expect(err).toBeInstanceOf(HttpException);
  const httpErr = err as HttpException;
  expect(httpErr.getStatus()).toBe(status);
  expect((httpErr.getResponse() as { code?: string }).code).toBe(code);
  return true;
}

describe('Synthetic-Live Execution Mode Security & C08 §18.1 Isolation', () => {
  let modelsInDb: AiModelRecord[];
  let usersById: Record<
    string,
    {
      id: string;
      email: string | null;
      phone: string | null;
      status: string;
      has_disallowed_provider?: boolean;
    }
  >;
  let queryMock: ReturnType<typeof vi.fn>;
  let databaseMock: DatabaseService;
  let providerInvokeSpy: ReturnType<
    typeof vi.fn<
      (request: ProviderInvocationRequest) => Promise<ProviderInvocationResult>
    >
  >;

  beforeEach(() => {
    vi.clearAllMocks();
    generateTextMock.mockReset();

    modelsInDb = [
      OFFLINE_SYNTHETIC_MODEL,
      PROD_APPROVED_GOOGLE_MODEL,
      SYNTHETIC_LIVE_GOOGLE_MODEL,
    ];
    usersById = {
      [SYNTHETIC_USER_ID]: {
        id: SYNTHETIC_USER_ID,
        email: 'eval-backend-en@synthetic.local',
        phone: null,
        status: 'active',
        has_disallowed_provider: false,
      },
      [REAL_USER_ID]: {
        id: REAL_USER_ID,
        email: 'real.learner@gmail.com',
        phone: null,
        status: 'active',
        has_disallowed_provider: false,
      },
      [PHONE_USER_ID]: {
        id: PHONE_USER_ID,
        email: 'eval-phone@synthetic.local',
        phone: '+8801712345678',
        status: 'active',
        has_disallowed_provider: false,
      },
      [SUSPENDED_SYNTHETIC_USER_ID]: {
        id: SUSPENDED_SYNTHETIC_USER_ID,
        email: 'eval-suspended@synthetic.local',
        phone: null,
        status: 'suspended',
        has_disallowed_provider: false,
      },
      [INACTIVE_SYNTHETIC_USER_ID]: {
        id: INACTIVE_SYNTHETIC_USER_ID,
        email: 'eval-inactive@synthetic.local',
        phone: null,
        status: 'deleted',
        has_disallowed_provider: false,
      },
      [LINKED_OAUTH_SYNTHETIC_USER_ID]: {
        id: LINKED_OAUTH_SYNTHETIC_USER_ID,
        email: 'eval-linked@synthetic.local',
        phone: null,
        status: 'active',
        has_disallowed_provider: true,
      },
      [PHONE_PLACEHOLDER_USER_ID]: {
        id: PHONE_PLACEHOLDER_USER_ID,
        email: 'phone-user@phone.invalid',
        phone: null,
        status: 'active',
        has_disallowed_provider: false,
      },
      [MENTOR_PLACEHOLDER_USER_ID]: {
        id: MENTOR_PLACEHOLDER_USER_ID,
        email: `phone-${MENTOR_PLACEHOLDER_USER_ID}@synthetic.mentor`,
        phone: null,
        status: 'active',
        has_disallowed_provider: false,
      },
    };

    const templates = new Map(
      getBuiltInPromptTemplates().map((t) => [t.task, t]),
    );

    queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM public.users')) {
        const userId = String(params?.[0] ?? '').toLowerCase();
        return usersById[userId] ? [usersById[userId]] : [];
      }
      if (sql.includes('FROM public.ai_models')) {
        return modelsInDb;
      }
      if (sql.includes('FROM public.system_configurations')) {
        return [{ config_value: 50 }];
      }
      if (sql.includes('AS used_count')) {
        return [{ used_count: 0 }];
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

    databaseMock = {
      query: queryMock,
      transaction: vi.fn(
        async (
          _userId: string | null,
          op: (db: { query: typeof queryMock }) => Promise<unknown>,
        ) => op({ query: queryMock }),
      ),
    } as unknown as DatabaseService;

    providerInvokeSpy = vi.fn<
      (request: ProviderInvocationRequest) => Promise<ProviderInvocationResult>
    >(async (req: ProviderInvocationRequest) => ({
      output: {
        content: `Verified response from ${req.model.provider_key}:${req.model.model_identifier}`,
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      },
      inputUnits: 120,
      outputUnits: 40,
      usageVerified: true,
      latencyMs: 35,
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function buildGateway(
    envValues: Record<string, unknown>,
    adapterOverride?: ProviderAdapter,
  ): AiGatewayService {
    const config = makeConfigService(envValues);
    const circuitBreaker = new CircuitBreakerService();
    const modelRouter = new ModelRouterService(
      databaseMock,
      circuitBreaker,
      config,
    );
    const promptManager = new PromptManagerService(databaseMock);
    const contextBuilder = new ContextBuilderService();
    const outputValidator = new OutputValidatorService();
    const quotaGuard = new QuotaGuardService(databaseMock, config);
    const boundary = new SyntheticLiveBoundaryService(databaseMock, config);
    const adapter: ProviderAdapter = adapterOverride ?? {
      invoke: providerInvokeSpy,
    };

    return new AiGatewayService(
      quotaGuard,
      promptManager,
      contextBuilder,
      modelRouter,
      circuitBreaker,
      outputValidator,
      adapter,
      boundary,
      config,
    );
  }

  it('requires explicit AI_SYNTHETIC_LIVE_APPROVED=true and rejects invalid values', () => {
    expect(() =>
      readAiGatewayConfiguration({
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'synthetic_live',
      }),
    ).toThrow(
      'AI_SYNTHETIC_LIVE_APPROVED=true is required when AI_EXECUTION_MODE=synthetic_live',
    );

    expect(() =>
      readAiGatewayConfiguration({
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'false',
      }),
    ).toThrow(
      'AI_SYNTHETIC_LIVE_APPROVED=true is required when AI_EXECUTION_MODE=synthetic_live',
    );

    expect(() =>
      readAiGatewayConfiguration({
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'yes-please',
      }),
    ).toThrow('Invalid AI_SYNTHETIC_LIVE_APPROVED');
  });

  it('enforces SEC-01 fail-closed environment allowlist across startup and runtime (rejects missing/blank/unknown NODE_ENV and prod/production/live aliases)', async () => {
    // Rejects missing, blank, or unknown NODE_ENV values
    for (const invalidNodeEnv of [undefined, '', '   ', 'qa', 'custom']) {
      expect(() =>
        validateConfiguration({
          ...BASE_STARTUP_ENV,
          NODE_ENV: invalidNodeEnv,
          AI_EXECUTION_MODE: 'synthetic_live',
          AI_SYNTHETIC_LIVE_APPROVED: 'true',
          GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        }),
      ).toThrow(
        'AI_EXECUTION_MODE=synthetic_live requires NODE_ENV to be explicitly set to development, test, or staging',
      );
    }

    // Rejects prod, production, and live aliases across all 5 environment variables
    for (const prodKey of [
      'NODE_ENV',
      'APP_ENV',
      'VERCEL_ENV',
      'DEPLOY_ENV',
      'ENVIRONMENT',
    ] as const) {
      for (const alias of ['prod', 'production', 'live', 'PROD', 'Live']) {
        expect(() =>
          validateConfiguration({
            ...BASE_STARTUP_ENV,
            NODE_ENV: 'development',
            [prodKey]: alias,
            AI_EXECUTION_MODE: 'synthetic_live',
            AI_SYNTHETIC_LIVE_APPROVED: 'true',
            GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
          }),
        ).toThrow(
          'AI_EXECUTION_MODE=synthetic_live is forbidden in production',
        );
      }
    }

    // Accepts explicit development, test, and staging NODE_ENV on loopback
    for (const allowedEnv of ['development', 'test', 'staging']) {
      expect(() =>
        validateConfiguration({
          ...BASE_STARTUP_ENV,
          NODE_ENV: allowedEnv,
          AI_EXECUTION_MODE: 'synthetic_live',
          AI_SYNTHETIC_LIVE_APPROVED: 'true',
          GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        }),
      ).not.toThrow();
    }

    // Identical fail-closed check at runtime when process.env mutates
    const synthLiveGateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
    });

    for (const [key, value] of [
      ['NODE_ENV', ''],
      ['NODE_ENV', 'unknown'],
      ['NODE_ENV', 'prod'],
      ['NODE_ENV', 'live'],
      ['APP_ENV', 'prod'],
      ['ENVIRONMENT', 'production'],
      ['DEPLOY_ENV', 'live'],
    ] as const) {
      vi.stubEnv(key, value);
      await expect(
        synthLiveGateway.execute(makeBaseRequest()),
      ).rejects.toSatisfy((err) =>
        expectHttpCode(err, 503, 'AI_SERVICE_ERROR'),
      );
      vi.unstubAllEnvs();
    }
    expect(providerInvokeSpy).not.toHaveBeenCalled();
  });

  it('enforces SEC-03 account eligibility (rejects suspended, inactive, linked phone/OAuth providers, and phone.invalid/synthetic.mentor placeholder domains)', async () => {
    // Disallowed placeholder domains rejected in config
    for (const badDomain of [
      'phone.invalid',
      'sub.phone.invalid',
      'synthetic.mentor',
      'sub.synthetic.mentor',
    ]) {
      expect(() =>
        readAiGatewayConfiguration({
          NODE_ENV: 'test',
          AI_EXECUTION_MODE: 'synthetic_live',
          AI_SYNTHETIC_LIVE_APPROVED: 'true',
          AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: badDomain,
        }),
      ).toThrow(
        'Invalid AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: must use reserved non-routable domains (.local, .invalid, .test, .example)',
      );
    }

    const gateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
      AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: 'synthetic.local',
    });

    for (const blockedUserId of [
      SUSPENDED_SYNTHETIC_USER_ID,
      INACTIVE_SYNTHETIC_USER_ID,
      LINKED_OAUTH_SYNTHETIC_USER_ID,
      PHONE_PLACEHOLDER_USER_ID,
      MENTOR_PLACEHOLDER_USER_ID,
    ]) {
      await expect(
        gateway.execute(makeBaseRequest({ user_id: blockedUserId })),
      ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));
    }

    expect(providerInvokeSpy).not.toHaveBeenCalled();
  });

  it('enforces SEC-04 fail-closed deep-nesting scanner and mandatory UUID allowlist on non-loopback staging', async () => {
    // Non-loopback DB_HOST or SUPABASE_URL requires AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS
    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        NODE_ENV: 'staging',
        DB_HOST: 'db.staging.supabase.co',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
      }),
    ).toThrow(
      'AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS is required when AI_EXECUTION_MODE=synthetic_live targets a non-loopback database or Supabase host',
    );

    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        NODE_ENV: 'staging',
        SUPABASE_URL: 'https://staging-project.supabase.co',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
      }),
    ).toThrow(
      'AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS is required when AI_EXECUTION_MODE=synthetic_live targets a non-loopback database or Supabase host',
    );

    // Non-loopback staging succeeds when AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS is explicitly provided
    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        NODE_ENV: 'staging',
        DB_HOST: 'db.staging.supabase.co',
        SUPABASE_URL: 'https://staging-project.supabase.co',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS: SYNTHETIC_USER_ID,
      }),
    ).not.toThrow();

    // Excessively nested context (depth > 8) fails closed even when PII is hidden past depth 8
    const gateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
    });

    const deepNestedPii = {
      l1: {
        l2: {
          l3: {
            l4: {
              l5: {
                l6: {
                  l7: {
                    l8: {
                      l9: 'secret.real.user@gmail.com',
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const deepNestedBenign = {
      l1: {
        l2: {
          l3: {
            l4: {
              l5: {
                l6: {
                  l7: {
                    l8: {
                      l9: 'benign-value',
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    await expect(
      gateway.execute(makeBaseRequest({ context: deepNestedPii })),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    await expect(
      gateway.execute(makeBaseRequest({ context: deepNestedBenign })),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    expect(providerInvokeSpy).not.toHaveBeenCalled();
  });

  it('enforces SEC-05 background scheduler isolation by rejecting TECH_UPDATE_SCHEDULER_ENABLED=true under synthetic_live', () => {
    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        TECH_UPDATE_SCHEDULER_ENABLED: 'true',
      }),
    ).toThrow(
      'TECH_UPDATE_SCHEDULER_ENABLED=true is forbidden when AI_EXECUTION_MODE=synthetic_live',
    );
  });

  it('fails closed at startup when synthetic_live mode lacks provider credentials or configures non-reserved email domains', () => {
    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
      }),
    ).toThrow(
      'GOOGLE_GENERATIVE_AI_API_KEY (or deprecated GEMINI_API_KEY) is required when AI_EXECUTION_MODE=synthetic_live',
    );

    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: 'gmail.com',
      }),
    ).toThrow(
      'Invalid AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: must use reserved non-routable domains (.local, .invalid, .test, .example)',
    );

    // Valid non-production synthetic_live configuration succeeds
    expect(() =>
      validateConfiguration({
        ...BASE_STARTUP_ENV,
        AI_EXECUTION_MODE: 'synthetic_live',
        AI_SYNTHETIC_LIVE_APPROVED: 'true',
        GOOGLE_GENERATIVE_AI_API_KEY: 'test-live-key',
        AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: 'synthetic.local,eval.invalid',
        AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS: SYNTHETIC_USER_ID,
      }),
    ).not.toThrow();

    expect(
      readGoogleAiProviderConfiguration({
        GOOGLE_GENERATIVE_AI_API_KEY: 'canonical-key',
        GEMINI_API_KEY: 'legacy-key',
      }),
    ).toEqual({
      apiKey: 'canonical-key',
      apiKeySource: 'GOOGLE_GENERATIVE_AI_API_KEY',
      timeoutMs: 30_000,
    });
  });

  it('enforces synthetic-only model routing (real_user_data_approved=false AND provider_key<>synthetic) and rejects real_user-approved models', async () => {
    const gateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
    });

    const okRes = await gateway.execute(makeBaseRequest());
    expect(okRes.status).toBe('ok');
    expect(okRes.model_id).toBe(SYNTHETIC_LIVE_GOOGLE_MODEL.id);
    expect(okRes.provider_id).toBe('google_synthetic_live');
    expect(providerInvokeSpy).toHaveBeenCalledTimes(1);
    expect(providerInvokeSpy.mock.calls[0][0]).toMatchObject({
      mode: 'synthetic_live',
      model: {
        id: SYNTHETIC_LIVE_GOOGLE_MODEL.id,
        real_user_data_approved: false,
      },
    });

    // When only real_user_data_approved=true and offline synthetic models exist -> fail closed, ZERO fallback to real_user
    providerInvokeSpy.mockClear();
    modelsInDb = [PROD_APPROVED_GOOGLE_MODEL, OFFLINE_SYNTHETIC_MODEL];
    await expect(gateway.execute(makeBaseRequest())).rejects.toSatisfy((err) =>
      expectHttpCode(err, 503, 'AI_BUDGET_EXHAUSTED'),
    );
    expect(providerInvokeSpy).not.toHaveBeenCalled();
  });

  it('rejects unsupported providers and mismatched approval flags directly inside VercelAiProviderAdapter', async () => {
    const synthLiveAdapter = new VercelAiProviderAdapter({
      apiKey: 'test-live-key',
      allowedMode: 'synthetic_live',
    });

    // real_user_data_approved=true rejected in synthetic_live mode
    await expect(
      synthLiveAdapter.invoke({
        requestId: '11111111-1111-4111-8111-111111111111',
        model: PROD_APPROVED_GOOGLE_MODEL,
        task: 'mentor_chat',
        language: 'en',
        systemPrompt: 'sys',
        userEnvelope: 'env',
        outputSchemaId: 'mentor_chat.v1',
        maxOutputUnits: 500,
        timeoutMs: 5000,
        mode: 'synthetic_live',
      }),
    ).rejects.toMatchObject({
      name: 'ProviderInvocationError',
      kind: 'policy_rejected',
      statusCode: 503,
    });

    // Unsupported provider key rejected
    await expect(
      synthLiveAdapter.invoke({
        requestId: '11111111-1111-4111-8111-111111111111',
        model: UNSUPPORTED_OPENAI_MODEL,
        task: 'mentor_chat',
        language: 'en',
        systemPrompt: 'sys',
        userEnvelope: 'env',
        outputSchemaId: 'mentor_chat.v1',
        maxOutputUnits: 500,
        timeoutMs: 5000,
        mode: 'synthetic_live',
      }),
    ).rejects.toMatchObject({
      name: 'ProviderInvocationError',
      kind: 'policy_rejected',
      statusCode: 503,
    });

    // Silent switch to real_user rejected
    await expect(
      synthLiveAdapter.invoke({
        requestId: '11111111-1111-4111-8111-111111111111',
        model: SYNTHETIC_LIVE_GOOGLE_MODEL,
        task: 'mentor_chat',
        language: 'en',
        systemPrompt: 'sys',
        userEnvelope: 'env',
        outputSchemaId: 'mentor_chat.v1',
        maxOutputUnits: 500,
        timeoutMs: 5000,
        mode: 'real_user',
      }),
    ).rejects.toMatchObject({
      name: 'ProviderInvocationError',
      kind: 'policy_rejected',
      statusCode: 503,
    });

    // Valid synthetic_live google_synthetic_live model invokes Vercel AI SDK
    generateTextMock.mockResolvedValueOnce({
      text: JSON.stringify({
        content: 'Synthetic live reply.',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      }),
      output: {
        content: 'Synthetic live reply.',
        language: 'en',
        safety_mode: false,
        learning_claim_recorded: false,
      },
      usage: { inputTokens: 50, outputTokens: 20 },
    });
    const res = await synthLiveAdapter.invoke({
      requestId: '11111111-1111-4111-8111-111111111111',
      model: SYNTHETIC_LIVE_GOOGLE_MODEL,
      task: 'mentor_chat',
      language: 'en',
      systemPrompt: 'sys',
      userEnvelope: 'env',
      outputSchemaId: 'mentor_chat.v1',
      maxOutputUnits: 500,
      timeoutMs: 5000,
      mode: 'synthetic_live',
    });
    expect(res.output).toMatchObject({ content: 'Synthetic live reply.' });
  });

  it('prevents client-supplied synthetic flags from bypassing server DB account validation and blocks real users', async () => {
    const gateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
      AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: 'synthetic.local',
      AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS: SYNTHETIC_USER_ID,
    });

    const spoofedFlags = {
      is_synthetic: true,
      synthetic: true,
      synthetic_account: true,
      execution_mode: 'synthetic_live',
      target_role: 'backend-development',
    };

    // 1. Real-user email (@gmail.com) with spoofed synthetic flags -> 403 FORBIDDEN, zero provider calls
    await expect(
      gateway.execute(
        makeBaseRequest({
          user_id: REAL_USER_ID,
          context: spoofedFlags,
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    // 2. Account carrying a personal phone number -> 403 FORBIDDEN
    await expect(
      gateway.execute(
        makeBaseRequest({
          user_id: PHONE_USER_ID,
          context: spoofedFlags,
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    // 3. Unknown / fabricated user UUID not in public.users -> 403 FORBIDDEN
    await expect(
      gateway.execute(
        makeBaseRequest({
          user_id: UNKNOWN_USER_ID,
          context: spoofedFlags,
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    expect(providerInvokeSpy).not.toHaveBeenCalled();

    // 4. Spoofed synthetic control keys are stripped even when ContextBuilderService runs
    const built = new ContextBuilderService().buildContext(
      makeBaseRequest({ context: spoofedFlags }),
    );
    expect('is_synthetic' in built.sanitizedContext).toBe(false);
    expect('synthetic' in built.sanitizedContext).toBe(false);
    expect('synthetic_account' in built.sanitizedContext).toBe(false);
    expect('execution_mode' in built.sanitizedContext).toBe(false);
  });

  it('blocks real-user personal context and PII from reaching the AI provider in synthetic_live mode', async () => {
    const gateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
    });

    // Personal key in context
    await expect(
      gateway.execute(
        makeBaseRequest({
          context: {
            full_name: 'Md. Rahim Uddin',
            target_role: 'backend-development',
          },
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    // Real public email in untrusted_inputs
    await expect(
      gateway.execute(
        makeBaseRequest({
          untrusted_inputs: [
            'My personal email is learner.real@gmail.com, help me with SQL',
          ],
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    // BD mobile number in context string
    await expect(
      gateway.execute(
        makeBaseRequest({
          context: {
            goal_summary: 'Reach me at +8801712345678 for mentoring',
          },
        }),
      ),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 403, 'FORBIDDEN'));

    expect(providerInvokeSpy).not.toHaveBeenCalled();
  });

  it('forbids silent fallback to real_user mode and prevents real_user servers from accepting synthetic_live requests', async () => {
    const synthLiveGateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'synthetic_live',
      AI_SYNTHETIC_LIVE_APPROVED: 'true',
    });

    await expect(
      synthLiveGateway.execute(makeBaseRequest({ mode: 'real_user' })),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 503, 'AI_SERVICE_ERROR'));

    await expect(
      synthLiveGateway.execute(makeBaseRequest({ mode: 'synthetic' })),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 503, 'AI_SERVICE_ERROR'));

    // Runtime NODE_ENV flip to production also fails closed immediately
    vi.stubEnv('NODE_ENV', 'production');
    await expect(synthLiveGateway.execute(makeBaseRequest())).rejects.toSatisfy(
      (err) => expectHttpCode(err, 503, 'AI_SERVICE_ERROR'),
    );
    vi.unstubAllEnvs();

    // Server in real_user mode rejects per-request synthetic_live escalation and preserves normal real_user routing
    const realUserGateway = buildGateway({
      NODE_ENV: 'test',
      AI_EXECUTION_MODE: 'real_user',
    });

    await expect(
      realUserGateway.execute(makeBaseRequest({ mode: 'synthetic_live' })),
    ).rejects.toSatisfy((err) => expectHttpCode(err, 503, 'AI_SERVICE_ERROR'));
    expect(providerInvokeSpy).not.toHaveBeenCalled();

    const normalRealRes = await realUserGateway.execute(
      makeBaseRequest({ user_id: REAL_USER_ID }),
    );
    expect(normalRealRes.status).toBe('ok');
    expect(normalRealRes.model_id).toBe(PROD_APPROVED_GOOGLE_MODEL.id);
    expect(normalRealRes.provider_id).toBe('google');
  });
});
