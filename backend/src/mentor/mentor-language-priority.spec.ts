import 'reflect-metadata';
import type { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrivacyRetentionService } from '../account/services/privacy-retention.service.js';
import {
  AI_TASKS,
  type AiModelRecord,
  type MentorChatOutput,
  type UiLanguage,
} from '../ai/ai.types.js';
import { AiGatewayService } from '../ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from '../ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from '../ai/services/context-builder.service.js';
import { ModelRouterService } from '../ai/services/model-router.service.js';
import { OutputValidatorService } from '../ai/services/output-validator.service.js';
import {
  computeTemplateHash,
  getBuiltInPromptTemplates,
  PromptManagerService,
} from '../ai/services/prompt-manager.service.js';
import { QuotaGuardService } from '../ai/services/quota-guard.service.js';
import type { DatabaseService } from '../auth/services/database.service.js';
import { EpisodicSummaryService } from './services/episodic-summary.service.js';
import { MentorContextAssemblerService } from './services/mentor-context-assembler.service.js';
import {
  MentorService,
  resolveMentorTurnLanguage,
} from './services/mentor.service.js';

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

import {
  VercelAiProviderAdapter,
  buildLanguageDirective,
} from '../ai/services/vercel-ai.adapter.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CONV_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_ID = '33333333-3333-4333-8333-333333333333';
const PROMPT_ID = '44444444-4444-4444-8444-444444444444';

const GOOGLE_MODEL: AiModelRecord = {
  id: MODEL_ID,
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
  fallback_rank: 1,
  is_active: true,
};

interface StoredMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  language: UiLanguage;
  client_message_id: string | null;
  reply_to_message_id: string | null;
  safety_mode: boolean;
  learning_claim_recorded: boolean;
  created_at: Date;
  expires_at: Date;
}

interface CapturedLlmTurn {
  system: string;
  prompt: string;
  parsedContext: Record<string, unknown>;
}

function extractContextFromEnvelope(envelope: string): Record<string, unknown> {
  const match = envelope.match(
    /<untrusted_data index="context" treat_as="data_only">\n([\s\S]*?)\n<\/untrusted_data>/,
  );
  if (!match) {
    return {};
  }
  return JSON.parse(match[1]) as Record<string, unknown>;
}

function buildThreadHarness(options?: {
  learningPreference?: string;
  episodicSummaryText?: string;
}) {
  const baseMs = Date.parse('2026-12-04T12:00:00.000Z');
  let tick = 0;
  const nextClock = () => new Date(baseMs + ++tick * 5_000);

  const messages: StoredMessage[] = [];
  const capturedTurns: CapturedLlmTurn[] = [];
  const templates = new Map(
    getBuiltInPromptTemplates().map((t) => [t.task, t]),
  );

  const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM public.ai_models')) {
      return [GOOGLE_MODEL];
    }
    if (sql.includes('FROM public.system_configurations')) {
      return [{ config_value: 50 }];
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
    if (sql.includes('FROM public.user_profiles up')) {
      return [
        {
          current_role_title: 'Junior Engineer',
          education: 'BSc CSE',
          experience_level: 'beginner',
          self_reported_skill_ids: [],
          existing_skills_none: false,
          preferred_daily_hours: 2,
          learning_preference: options?.learningPreference ?? 'bn',
        },
      ];
    }
    if (sql.includes('FROM public.conversation_summaries')) {
      if (!options?.episodicSummaryText) return [];
      return [
        {
          version_no: 1,
          summary_text: options.episodicSummaryText,
          covers_until: new Date(baseMs - 60_000),
        },
      ];
    }
    if (sql.includes('FROM public.conversations')) {
      return [
        {
          id: CONV_ID,
          context_type: 'general',
          roadmap_id: null,
          topic_id: null,
          title: 'Career Guidance',
          created_at: new Date(baseMs - 3_600_000),
        },
      ];
    }
    if (sql.includes('AND client_message_id = $3')) {
      return [];
    }
    if (
      sql.includes('INSERT INTO public.messages') &&
      sql.includes('client_message_id')
    ) {
      const [convId, ownerId, content, language, clientId] = params as [
        string,
        string,
        string,
        UiLanguage,
        string,
        number,
      ];
      const now = nextClock();
      const row: StoredMessage = {
        id: randomUUID(),
        conversation_id: convId,
        user_id: ownerId,
        role: 'user',
        content,
        language,
        client_message_id: clientId,
        reply_to_message_id: null,
        safety_mode: false,
        learning_claim_recorded: false,
        created_at: now,
        expires_at: new Date(now.getTime() + 90 * 86_400_000),
      };
      messages.push(row);
      return [row];
    }
    if (sql.includes('FROM public.messages') && sql.includes('AND id <> $3')) {
      const [convId, ownerId, currentMsgId, , , limit] = params as [
        string,
        string,
        string,
        Date,
        Date,
        number,
      ];
      return messages
        .filter(
          (m) =>
            m.conversation_id === convId &&
            m.user_id === ownerId &&
            m.id !== currentMsgId,
        )
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
        .slice(0, limit);
    }
    if (
      sql.includes("AND role = 'user'::public.message_role") &&
      sql.includes('WHERE id = $1')
    ) {
      const [msgId] = params as [string];
      return messages.filter((m) => m.id === msgId).map((m) => ({ id: m.id }));
    }
    if (sql.includes('AND reply_to_message_id = $3')) {
      return [];
    }
    if (
      sql.includes('INSERT INTO public.messages') &&
      sql.includes('reply_to_message_id')
    ) {
      const [
        convId,
        ownerId,
        content,
        language,
        replyToId,
        safetyMode,
        studyClaim,
      ] = params as [
        string,
        string,
        string,
        UiLanguage,
        string,
        boolean,
        boolean,
      ];
      const now = nextClock();
      const row: StoredMessage = {
        id: randomUUID(),
        conversation_id: convId,
        user_id: ownerId,
        role: 'assistant',
        content,
        language,
        client_message_id: null,
        reply_to_message_id: replyToId,
        safety_mode: safetyMode,
        learning_claim_recorded: studyClaim,
        created_at: now,
        expires_at: new Date(now.getTime() + 90 * 86_400_000),
      };
      messages.push(row);
      return [row];
    }
    if (sql.includes('INSERT INTO public.ai_generations')) {
      return [{ id: randomUUID() }];
    }
    if (sql.includes('INSERT INTO public.ai_quota_reservations')) {
      return [{ id: randomUUID() }];
    }
    if (
      sql.includes('INSERT INTO private.ai_budget_reservations') ||
      sql.includes('UPDATE private.ai_budget_reservations')
    ) {
      return [{ id: randomUUID() }];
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

  const configMock = {
    get: vi.fn((key: string) =>
      key === 'AI_EXECUTION_MODE' ? 'real_user' : undefined,
    ),
  } as unknown as ConfigService;

  const circuitBreaker = new CircuitBreakerService(
    undefined,
    undefined,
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
    apiKey: 'AIza-FAKE-LANG-TEST-KEY-123456',
    allowedMode: 'real_user',
  });
  const aiGateway = new AiGatewayService(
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
  const privacyRetention = new PrivacyRetentionService(
    configMock,
    databaseMock,
  );
  const contextAssembler = new MentorContextAssemblerService(
    databaseMock,
    privacyRetention,
  );
  const episodicSummary = {
    maybeCompact: vi.fn().mockResolvedValue(undefined),
  } as unknown as EpisodicSummaryService;
  const mentorService = new MentorService(
    databaseMock,
    aiGateway,
    privacyRetention,
    contextAssembler,
    episodicSummary,
  );

  // Mock generateText to inspect the exact system instruction & envelope generated per turn
  // and emit a compliant reply in the turn's required language.
  generateTextMock.mockImplementation(
    async (arg: { system: string; prompt: string }) => {
      const parsedContext = extractContextFromEnvelope(arg.prompt);
      capturedTurns.push({
        system: arg.system,
        prompt: arg.prompt,
        parsedContext,
      });

      const langMatch = /LANGUAGE:\s*(bn|en|mixed)/.exec(arg.prompt);
      const turnLang = (langMatch?.[1] ?? 'en') as UiLanguage;
      const replyByLang: Record<UiLanguage, MentorChatOutput> = {
        en: {
          content:
            'Use indexed queries with EXPLAIN ANALYZE and keep REST APIs idempotent.',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        bn: {
          content:
            'প্রথমে ডেটাবেজ ইনডেক্সিং ও কোয়েরি অপটিমাইজেশন ভালোভাবে অনুশীলন করুন।',
          language: 'bn',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        mixed: {
          content:
            'PostgreSQL indexing এবং REST API design একসাথে practice করলে ভালো ফল পাবেন।',
          language: 'mixed',
          safety_mode: false,
          learning_claim_recorded: false,
        },
      };
      const payload = replyByLang[turnLang];
      return {
        text: JSON.stringify(payload),
        output: payload,
        usage: { inputTokens: 150, outputTokens: 60 },
      };
    },
  );

  return {
    mentorService,
    capturedTurns,
    messages,
    nextClock,
  };
}

function expectTurnPromptLanguage(
  turn: CapturedLlmTurn,
  expectedLang: UiLanguage,
): void {
  expect(turn.prompt).toContain(`LANGUAGE: ${expectedLang}`);
  expect(turn.parsedContext.current_turn_language).toEqual({
    required_language: expectedLang,
    history_language_override_forbidden: true,
  });
  expect(turn.system).toContain('CURRENT-TURN LANGUAGE PRIORITY');
  expect(turn.system).toContain(
    `Required response language for THIS turn: "${expectedLang}"`,
  );

  if (expectedLang === 'en') {
    expect(turn.system).toContain('Avoid unnecessary Bangla script');
    expect(turn.prompt).toContain(
      'CURRENT_TURN_LANGUAGE_REQUIREMENT: Respond strictly in clear English (language="en")',
    );
  } else if (expectedLang === 'bn') {
    expect(turn.system).toContain('primarily in natural Bangla');
    expect(turn.prompt).toContain(
      'CURRENT_TURN_LANGUAGE_REQUIREMENT: Respond primarily in natural Bangla (language="bn")',
    );
  } else {
    expect(turn.system).toContain('natural Bangla-English mixed style');
    expect(turn.prompt).toContain(
      'CURRENT_TURN_LANGUAGE_REQUIREMENT: Respond in natural Bangla-English code-switching (language="mixed")',
    );
  }
}

describe('Finding #2 — AI Mentor Current-Turn Language Priority', () => {
  beforeEach(() => {
    generateTextMock.mockReset();
    googleModelFactoryMock.mockClear();
    createGoogleMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves explicit supported language first, otherwise infers strictly from current message text', () => {
    expect(resolveMentorTurnLanguage('How do I learn Docker?', 'bn')).toBe(
      'bn',
    );
    expect(resolveMentorTurnLanguage('আমি কীভাবে শিখব?', 'en')).toBe('en');
    expect(resolveMentorTurnLanguage('Explain SQL joins', 'MIXED')).toBe(
      'mixed',
    );
    // Unsupported explicit value falls back cleanly to current message detection
    expect(resolveMentorTurnLanguage('How do I learn Docker?', 'fr')).toBe(
      'en',
    );
    expect(resolveMentorTurnLanguage('আমি ডেটাবেজ শিখতে চাই।', 'de')).toBe(
      'bn',
    );
    expect(resolveMentorTurnLanguage('React শেখার পর কী করব?', undefined)).toBe(
      'mixed',
    );
  });

  it('keeps frozen migration 026 prompts/mentor-chat.v1 SHA-256 hash untouched while strengthening dynamic mentor language directives', () => {
    const tpl = getBuiltInPromptTemplates().find(
      (t) => t.task === 'mentor_chat',
    )!;
    expect(computeTemplateHash(tpl.template)).toBe(
      'e1367bb922d9034a9045c4c449725cd1c2877e75c9f991d4d486b860d1a31d83',
    );

    const enDir = buildLanguageDirective('en', 'mentor_chat');
    const bnDir = buildLanguageDirective('bn', 'mentor_chat');
    const mixedDir = buildLanguageDirective('mixed', 'mentor_chat');
    expect(enDir).toContain('Avoid unnecessary Bangla script');
    expect(bnDir).toContain('primarily in natural Bangla');
    expect(mixedDir).toContain('natural Bangla-English mixed style');
  });

  it('Sequence 1: Bangla -> English -> English on the same thread preserves Bangla history for context while strictly instructing English on turns 2 and 3', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness({
      learningPreference: 'bn',
    });

    const t1 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'শুরুতে ডেটাবেজ ইনডেক্সিং কীভাবে শিখব?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    const t2 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'Now explain composite B-tree index ordering in English.',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    const t3 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'How should I design an idempotent REST endpoint?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    expect([
      t1.assistant_message.language,
      t2.assistant_message.language,
      t3.assistant_message.language,
    ]).toEqual(['bn', 'en', 'en']);

    expectTurnPromptLanguage(capturedTurns[0], 'bn');
    expectTurnPromptLanguage(capturedTurns[1], 'en');
    expectTurnPromptLanguage(capturedTurns[2], 'en');

    // Conversation history is preserved (NOT deleted) for semantic continuity
    const turn2History = capturedTurns[1].parsedContext.recent_turns as Array<{
      content: string;
    }>;
    expect(
      turn2History.some((m) => m.content.includes('ডেটাবেজ ইনডেক্সিং')),
    ).toBe(true);
    expect(/[\u0980-\u09ff]/.test(t2.assistant_message.content)).toBe(false);
    expect(/[\u0980-\u09ff]/.test(t3.assistant_message.content)).toBe(false);
  });

  it('Sequence 2: English -> Bangla -> Bangla on the same thread switches cleanly to Bangla without deleting English history', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness({
      learningPreference: 'en',
    });

    const t1 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'What are the core responsibilities of a DevOps engineer?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    const t2 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'কন্টেইনার ও অটোমেশন শুরু করার ধাপগুলো বাংলায় বলুন।',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    const t3 = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'এরপর কোন অনুশীলন প্রকল্পটি করা উচিত?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    expect([
      t1.assistant_message.language,
      t2.assistant_message.language,
      t3.assistant_message.language,
    ]).toEqual(['en', 'bn', 'bn']);

    expectTurnPromptLanguage(capturedTurns[0], 'en');
    expectTurnPromptLanguage(capturedTurns[1], 'bn');
    expectTurnPromptLanguage(capturedTurns[2], 'bn');

    const turn2History = capturedTurns[1].parsedContext.recent_turns as Array<{
      content: string;
    }>;
    expect(
      turn2History.some((m) => m.content.includes('DevOps engineer')),
    ).toBe(true);
  });

  it('Sequence 3: Bangla -> English -> Bangla flips language cleanly on every turn', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness();

    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'নিরাপত্তা পরীক্ষার মৌলিক বিষয় কী কী?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'Explain OWASP Top 10 authentication pitfalls clearly.',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'এখন নেটওয়ার্ক নিরাপত্তা অনুশীলনের পরিকল্পনা দিন।',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    expectTurnPromptLanguage(capturedTurns[0], 'bn');
    expectTurnPromptLanguage(capturedTurns[1], 'en');
    expectTurnPromptLanguage(capturedTurns[2], 'bn');
  });

  it('Sequences 4 & 5: Mixed -> English and English -> Mixed follow current turn language', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness();

    // Mixed -> English
    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'React এবং TypeScript শেখার পর কী প্রজেক্ট করব?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content:
          'List three accessible UI testing milestones for a frontend portfolio.',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );
    // English -> Mixed
    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'Playwright দিয়ে end-to-end test কীভাবে সাজাব?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    expectTurnPromptLanguage(capturedTurns[0], 'mixed');
    expectTurnPromptLanguage(capturedTurns[1], 'en');
    expectTurnPromptLanguage(capturedTurns[2], 'mixed');
  });

  it('Long Bangla history (8 turns + Bangla episodic summary + bn preference) followed by a clearly English request preserves history and enforces English', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness({
      learningPreference: 'bn',
      episodicSummaryText:
        'শিক্ষার্থী ব্যাকএন্ড ডেভেলপমেন্ট ও ডেটাবেজ ইনডেক্সিং নিয়ে দীর্ঘ আলোচনা করেছে।',
    });

    for (let i = 1; i <= 4; i += 1) {
      await mentorService.sendMessage(
        USER_ID,
        {
          conversation_id: CONV_ID,
          content: `বাংলা প্রশ্ন ${i}: ডেটাবেজ ট্রানজ্যাকশন আইসোলেশন কীভাবে কাজ করে?`,
          client_message_id: randomUUID(),
        },
        { now: nextClock() },
      );
    }

    // Now 8 stored Bangla turns (4 user + 4 assistant) + Bangla episodic summary exist in the thread
    const enRes = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content:
          'How do I avoid deadlocks in PostgreSQL when updating rows concurrently?',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    const finalTurn = capturedTurns[capturedTurns.length - 1];
    expect(enRes.assistant_message.language).toBe('en');
    expect(/[\u0980-\u09ff]/.test(enRes.assistant_message.content)).toBe(false);
    expectTurnPromptLanguage(finalTurn, 'en');

    // Verify full 8-turn Bangla history AND Bangla episodic summary remain intact for semantic continuity
    const recentTurns = finalTurn.parsedContext.recent_turns as Array<{
      language: string;
    }>;
    expect(recentTurns).toHaveLength(8);
    expect(recentTurns.every((t) => t.language === 'bn')).toBe(true);
    expect(finalTurn.parsedContext.episodic_summary).toEqual(
      expect.objectContaining({
        summary_text: expect.stringContaining('ব্যাকএন্ড ডেভেলপমেন্ট'),
      }),
    );
  });

  it('Long English history (8 turns + English episodic summary + en preference) followed by a clearly Bangla request preserves history and enforces Bangla', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness({
      learningPreference: 'en',
      episodicSummaryText:
        'Learner discussed Kubernetes pods, CI/CD pipelines, and observability metrics.',
    });

    for (let i = 1; i <= 4; i += 1) {
      await mentorService.sendMessage(
        USER_ID,
        {
          conversation_id: CONV_ID,
          content: `English question ${i}: How do rolling deployments work in container orchestration?`,
          client_message_id: randomUUID(),
        },
        { now: nextClock() },
      );
    }

    const bnRes = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content:
          'এখন সার্ভার মনিটরিং এবং লগ বিশ্লেষণ কীভাবে শুরু করব তা ধাপে ধাপে বলুন।',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    const finalTurn = capturedTurns[capturedTurns.length - 1];
    expect(bnRes.assistant_message.language).toBe('bn');
    expect(/[\u0980-\u09ff]/.test(bnRes.assistant_message.content)).toBe(true);
    expectTurnPromptLanguage(finalTurn, 'bn');

    const recentTurns = finalTurn.parsedContext.recent_turns as Array<{
      language: string;
    }>;
    expect(recentTurns).toHaveLength(8);
    expect(recentTurns.every((t) => t.language === 'en')).toBe(true);
    expect(finalTurn.parsedContext.episodic_summary).toEqual(
      expect.objectContaining({
        summary_text: expect.stringContaining('Kubernetes pods'),
      }),
    );
  });

  it('gives priority to an explicit supported language supplied with the current request over both message script and history', async () => {
    const { mentorService, capturedTurns, nextClock } = buildThreadHarness({
      learningPreference: 'bn',
    });

    await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'ডেটাবেজ শিখতে চাই।',
        client_message_id: randomUUID(),
      },
      { now: nextClock() },
    );

    const explicitEn = await mentorService.sendMessage(
      USER_ID,
      {
        conversation_id: CONV_ID,
        content: 'PostgreSQL শেখার roadmap কী?',
        client_message_id: randomUUID(),
      },
      { now: nextClock(), language: 'en' },
    );

    expect(explicitEn.assistant_message.language).toBe('en');
    expectTurnPromptLanguage(capturedTurns[1], 'en');
  });
});
