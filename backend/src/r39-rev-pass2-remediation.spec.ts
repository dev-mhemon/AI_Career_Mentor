import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { UsageService } from './admin/services/usage.service.js';
import type { AiModelRecord } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import {
  ContextBuilderService,
  estimateConservativeBillingInputUnits,
} from './ai/services/context-builder.service.js';
import { ModelRouterService } from './ai/services/model-router.service.js';
import { OutputValidatorService } from './ai/services/output-validator.service.js';
import { PromptManagerService } from './ai/services/prompt-manager.service.js';
import type { ProviderAdapter } from './ai/services/provider.adapter.js';
import {
  DAILY_USD_CEILING_CONFIG_KEY,
  QuotaGuardService,
} from './ai/services/quota-guard.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import {
  formatSanitizedErrorForLog,
  redactLogPayload,
  redactSensitiveString,
  sanitizeErrorForLog,
  sanitizeStackForLog,
} from './common/redact.js';
import {
  MAX_TRACKED_SERIES,
  MetricsService,
  normalizeRouteMetricLabel,
} from './observability/metrics.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_1_ID = '33333333-3333-4333-8333-333333333331';
const PROMPT_ID = '44444444-4444-4444-8444-444444444444';

function makeModel(overrides: Partial<AiModelRecord> = {}): AiModelRecord {
  return {
    id: MODEL_1_ID,
    provider_key: 'google',
    model_identifier: 'gemini-3.8-flash',
    display_name: 'Primary Test',
    input_price_per_m_units: 0.75,
    output_price_per_m_units: 3.75,
    pricing_status: 'verified',
    pricing_verified_at: new Date().toISOString(),
    pricing_source: 'https://ai.google.dev/gemini-api/docs/pricing',
    approved_tasks: ['mentor_chat', 'roadmap_generate'],
    real_user_data_approved: true,
    fallback_rank: 1,
    is_active: true,
    ...overrides,
  };
}

describe('R39-REV Pass 2 — Comprehensive Targeted Security Remediation (REV-001/002/004/006/008/011)', () => {
  describe('REV-001: Atomic settlement, crash-safe accounting, invalid/missing settlement & conservative input estimation', () => {
    it('executes ai_generations insert and budget settlement in ONE transaction and rejects missing or invalid settlement', async () => {
      const txOrder: string[] = [];
      let updateReturning: Array<{ id?: string }> = [{ id: 'res-1' }];
      const query = vi.fn(async (sql: string) => {
        if (sql.includes('INSERT INTO public.ai_generations')) {
          txOrder.push('insert_generation');
          return [{ id: 'gen-1' }];
        }
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          txOrder.push('settle_reservation');
          return updateReturning;
        }
        if (sql.includes('UPDATE public.ai_requests')) {
          txOrder.push('complete_request');
          return [[{ id: REQ_ID }], 1];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: 0.42 }];
        }
        return [];
      });
      const transaction = vi.fn(async (_u, op) => op({ query }));
      const metrics = new MetricsService();
      const quotaGuard = new QuotaGuardService(
        { query, transaction } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );

      const genId = await quotaGuard.finalizeGenerationSuccess(
        {
          requestId: REQ_ID,
          task: 'roadmap_generate',
          featureKey: 'roadmap_generator',
          providerKey: 'google',
          modelId: MODEL_1_ID,
          promptVersionId: PROMPT_ID,
          outputSchemaId: 'roadmap.v1',
          validationStatus: 'passed',
          fallbackUsed: false,
          language: 'en',
          inputUnits: 1000,
          outputUnits: 500,
          latencyMs: 300,
          output: { ok: true },
          attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
          pricingKnown: true,
        },
        REQ_ID,
        {
          attemptKey: `${REQ_ID}:c0:${MODEL_1_ID}`,
          status: 'succeeded',
          actualUsd: 0.003,
          inputUnits: 1000,
          outputUnits: 500,
          pricingKnown: true,
        },
      );

      expect(genId).toBe('gen-1');
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(txOrder).toEqual([
        'insert_generation',
        'settle_reservation',
        'complete_request',
      ]);
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_cost_burn_usd 0.42',
      );

      // Missing reservation row MUST fail closed (never silently succeed)
      updateReturning = [];
      await expect(
        quotaGuard.settleAttemptBudget({
          attemptKey: 'nonexistent-key',
          status: 'succeeded',
          actualUsd: 0.01,
          inputUnits: 100,
          outputUnits: 50,
          pricingKnown: true,
        }),
      ).rejects.toMatchObject({ status: 503 });

      // Invalid/NaN/negative actualUsd MUST fail closed (never turn into $0)
      updateReturning = [{ id: 'res-1' }];
      await expect(
        quotaGuard.settleAttemptBudget({
          attemptKey: 'k-nan',
          status: 'succeeded',
          actualUsd: Number.NaN,
          inputUnits: 100,
          outputUnits: 50,
          pricingKnown: true,
        }),
      ).rejects.toMatchObject({ status: 503 });

      await expect(
        quotaGuard.settleAttemptBudget({
          attemptKey: 'k-missing-usd',
          status: 'succeeded',
          inputUnits: 100,
          outputUnits: 50,
          pricingKnown: true,
        }),
      ).rejects.toMatchObject({ status: 503 });
    });

    it('computes conservative billing input units including system prompt, Bangla, Unicode, emoji, and framing', () => {
      const systemPrompt =
        'You are an expert career mentor. Follow JSON schema strictly.';
      const banglaAndEmoji =
        'আমি ব্যাকএন্ড ইঞ্জিনিয়ার হতে চাই 🚀🎯 PostgreSQL ও Node.js শিখতে চাই।';

      const conservative = estimateConservativeBillingInputUnits({
        systemPrompt,
        userEnvelope: banglaAndEmoji,
      });
      const naiveDiv4 = Math.ceil(
        Buffer.byteLength(banglaAndEmoji, 'utf8') / 4,
      );
      const exactBytes =
        Buffer.byteLength(systemPrompt, 'utf8') +
        Buffer.byteLength(banglaAndEmoji, 'utf8');

      expect(conservative).toBe(
        exactBytes + Math.ceil(exactBytes * 0.02) + 256,
      );
      expect(conservative).toBeGreaterThan(naiveDiv4 * 4);
      // System prompt alone increases reservation upper bound
      const withoutSystem = estimateConservativeBillingInputUnits({
        systemPrompt: '',
        userEnvelope: banglaAndEmoji,
      });
      expect(conservative).toBeGreaterThan(withoutSystem);
    });
  });

  describe('REV-011: Explicit reservation outcomes, duplicate blocking & worker attempt identity', () => {
    it('distinguishes created vs existing_in_flight / already_succeeded / already_failed / already_billing_unknown / conflict', async () => {
      let existingStatus: string | null = null;
      let insertReturnsRow = true;

      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.system_configurations')) {
          if (params?.[0] === DAILY_USD_CEILING_CONFIG_KEY) {
            return [{ config_value: 100 }];
          }
          return [];
        }
        if (sql.includes('daily_spend_usd')) return [{ daily_spend_usd: 0 }];
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          return insertReturnsRow ? [{ id: 'res-new' }] : [];
        }
        if (sql.includes('FROM private.ai_budget_reservations')) {
          return existingStatus
            ? [
                {
                  status: existingStatus,
                  reserved_usd: 0.1,
                  pricing_known: true,
                },
              ]
            : [];
        }
        return [];
      });
      const quotaGuard = new QuotaGuardService(
        {
          query,
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        new ConfigService({}),
      );

      const created = await quotaGuard.reserveAttemptBudget({
        attemptKey: 'k-new',
        task: 'roadmap_generate',
        model: makeModel(),
        maxInputUnits: 1000,
        maxOutputUnits: 500,
        timeoutMs: 10_000,
      });
      expect(created.outcome).toBe('created');

      insertReturnsRow = false;
      const expectedMap: Array<[string | null, string]> = [
        ['in_flight', 'existing_in_flight'],
        ['succeeded', 'already_succeeded'],
        ['failed', 'already_failed'],
        ['billing_unknown', 'already_billing_unknown'],
        [null, 'conflict'],
      ];
      for (const [dbStatus, expectedOutcome] of expectedMap) {
        existingStatus = dbStatus;
        const res = await quotaGuard.reserveAttemptBudget({
          attemptKey: `k-${dbStatus ?? 'none'}`,
          task: 'roadmap_generate',
          model: makeModel(),
          maxInputUnits: 1000,
          maxOutputUnits: 500,
          timeoutMs: 10_000,
        });
        expect(res.outcome).toBe(expectedOutcome);
      }
    });

    it('blocks duplicate worker delivery before calling providerAdapter and allocates distinct canonical key on new workerAttemptCount', async () => {
      const seenKeys: string[] = [];
      const metrics = new MetricsService();
      const reserveMock = vi.fn(async (req: { attemptKey: string }) => {
        const duplicate = seenKeys.includes(req.attemptKey);
        seenKeys.push(req.attemptKey);
        return {
          outcome: duplicate
            ? ('existing_in_flight' as const)
            : ('created' as const),
          attemptKey: req.attemptKey,
          reservedUsd: 0.01,
          pricingKnown: true,
        };
      });
      const quotaGuard = {
        reserveUserQuota: vi.fn().mockResolvedValue({
          reservationId: null,
          telemetryRequestId: REQ_ID,
        }),
        reserveAttemptBudget: reserveMock,
        settleAttemptBudget: vi.fn().mockResolvedValue(undefined),
        touchQuotaReservation: vi.fn().mockResolvedValue(undefined),
        recordGenerationTelemetry: vi.fn().mockResolvedValue('gen-1'),
        finalizeGenerationSuccess: vi.fn().mockResolvedValue(null),
        finalizeGenerationFailure: vi.fn().mockResolvedValue(undefined),
        failQuotaReservation: vi.fn().mockResolvedValue(undefined),
      } as unknown as QuotaGuardService;

      const providerInvoke = vi.fn().mockResolvedValue({
        output: { reply: 'ok', language: 'en' },
        inputUnits: 100,
        outputUnits: 50,
        latencyMs: 200,
        sources: [],
      });
      const providerAdapter: ProviderAdapter = { invoke: providerInvoke };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'system prompt instructions',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        {
          selectCandidates: vi.fn().mockResolvedValue({
            candidates: [makeModel()],
            totalApprovedCount: 1,
            quarantinedCount: 0,
          }),
        } as unknown as ModelRouterService,
        new CircuitBreakerService(),
        {
          validate: vi.fn((_t, _s, out) => out),
        } as unknown as OutputValidatorService,
        providerAdapter,
        undefined,
        new ConfigService({}),
        metrics,
      );

      const baseReq = {
        request_id: REQ_ID,
        task: 'mentor_chat' as const,
        user_id: USER_ID,
        context: { topic: 'retry-test' },
        output_schema: 'mentor_chat.v1',
        language: 'en' as const,
        idempotency_key: 'idem-worker-retry',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 8000,
        },
      };

      // Worker attempt #1 succeeds and returns canonical attempt_key
      const first = await gateway.execute(baseReq, {
        persistTelemetry: false,
        workerAttemptCount: 1,
      });
      expect(first.attempt_key).toBe(`${REQ_ID}:w1:c0:${MODEL_1_ID}`);
      expect(providerInvoke).toHaveBeenCalledTimes(1);

      // Duplicate delivery of worker attempt #1 -> BLOCKED (409), provider NOT invoked again!
      await expect(
        gateway.execute(baseReq, {
          persistTelemetry: false,
          workerAttemptCount: 1,
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(providerInvoke).toHaveBeenCalledTimes(1);
      expect(metrics.renderPrometheus()).toContain(
        'outcome="duplicate_blocked"',
      );

      // Genuinely new worker retry (#2) gets distinct canonical key and executes cleanly
      const retry2 = await gateway.execute(baseReq, {
        persistTelemetry: false,
        workerAttemptCount: 2,
      });
      expect(retry2.attempt_key).toBe(`${REQ_ID}:w2:c0:${MODEL_1_ID}`);
      expect(providerInvoke).toHaveBeenCalledTimes(2);
    });
  });

  describe('REV-002 & REV-008: Quoted JSON/OAuth redaction, sanitize-before-truncate PEM & cyclic causes', () => {
    it('redacts quoted JSON credentials, escaped JSON, Google OAuth tokens, and nested sensitive context keys', () => {
      const jsonPayload = JSON.stringify({
        password: 'SuperSecretPassword99!',
        provider_refresh_token: '1//googleRefreshSecretToken999',
        provider_token: 'ya29.googleAccessSecretToken888',
        oauth_access_token: 'opaque-oauth-secret-777',
        client_secret: 'client-secret-666',
        nested: {
          google_refresh_token: '1//nestedRefreshToken555',
          safe_note: 'Learning TypeScript generics',
        },
      });
      const redactedJson = redactSensitiveString(jsonPayload);
      for (const secret of [
        'SuperSecretPassword99!',
        'googleRefreshSecretToken999',
        'googleAccessSecretToken888',
        'opaque-oauth-secret-777',
        'client-secret-666',
        'nestedRefreshToken555',
      ]) {
        expect(redactedJson).not.toContain(secret);
      }
      expect(redactedJson).toContain('Learning TypeScript generics');

      // Embedded escaped JSON inside arbitrary error prose
      const proseWithEscapedJson =
        'Provider rejected payload: {\\"password\\":\\"EscapedPass123\\",\\"provider_refresh_token\\":\\"1//EscapedGoogleTok999\\"}';
      const redactedProse = redactSensitiveString(proseWithEscapedJson);
      expect(redactedProse).not.toContain('EscapedPass123');
      expect(redactedProse).not.toContain('EscapedGoogleTok999');

      // ContextBuilder strips all OAuth/provider keys recursively
      const ctx = new ContextBuilderService().buildContext({
        task: 'mentor_chat',
        user_id: USER_ID,
        context: {
          nested: {
            provider_token: 'tok-a',
            provider_refresh_token: 'tok-b',
            provider_access_token: 'tok-c',
            oauth_access_token: 'tok-d',
            oauth_refresh_token: 'tok-e',
            google_access_token: 'tok-f',
            google_refresh_token: 'tok-g',
            client_secret: 'tok-h',
            id_token: 'tok-i',
            skill: 'Node.js Streams',
          },
        },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-oauth-keys',
        budget: {
          max_input_units: 2000,
          max_output_units: 500,
          timeout_ms: 5000,
        },
      });
      expect(ctx.userEnvelope).toContain('Node.js Streams');
      for (const s of [
        'tok-a',
        'tok-b',
        'tok-c',
        'tok-d',
        'tok-e',
        'tok-f',
        'tok-g',
        'tok-h',
        'tok-i',
      ]) {
        expect(ctx.userEnvelope).not.toContain(s);
      }
      expect(redactLogPayload({ normal: 'plain text' })).toEqual({
        normal: 'plain text',
      });
    });

    it('sanitizes multiline PEM keys spanning beyond truncation boundary, later stack lines, cyclic causes, and non-Error throws', () => {
      const multilinePem = [
        'Error: Signing failed',
        '-----BEGIN PRIVATE KEY-----',
        'LINE1SECRETBODYAAAAAAAAAAAAAAAAAAAAAA',
        'LINE2SECRETBODYBBBBBBBBBBBBBBBBBBBBBB',
        'LINE3SECRETBODYCCCCCCCCCCCCCCCCCCCCCC',
        'LINE4SECRETBODYDDDDDDDDDDDDDDDDDDDDDD',
        'LINE5SECRETBODYEEEEEEEEEEEEEEEEEEEEEE',
        'LINE6SECRETBODYFFFFFFFFFFFFFFFFFFFFFF',
        'LINE7SECRETBODYGGGGGGGGGGGGGGGGGGGGGG',
        'LINE8SECRETBODYHHHHHHHHHHHHHHHHHHHHHH',
        'LINE9SECRETBODYIIIIIIIIIIIIIIIIIIIIII',
        '-----END PRIVATE KEY-----',
        '    at signToken (/app/src/auth.ts:10:5)',
      ].join('\n');

      const pemErr = new Error('Signing failed');
      pemErr.stack = multilinePem;

      const sanitizedStack = sanitizeStackForLog(pemErr, 8, 1200);
      expect(sanitizedStack).toBeDefined();
      expect(sanitizedStack).not.toContain('LINE1SECRETBODY');
      expect(sanitizedStack).not.toContain('LINE9SECRETBODY');
      expect(sanitizedStack).toContain('[REDACTED_SECRET]');

      // Cyclic error cause must terminate cleanly without stack overflow
      const cyclic = new Error(
        'Failed with ya29.secretGoogleToken12345678',
      ) as Error & { cause?: unknown };
      cyclic.cause = cyclic;
      const cyclicOut = sanitizeStackForLog(cyclic);
      expect(cyclicOut).toContain('[CYCLIC_ERROR_CAUSE]');
      expect(cyclicOut).not.toContain('secretGoogleToken12345678');

      // Non-Error thrown object containing secret must be redacted
      const nonErr = formatSanitizedErrorForLog({
        password: 'RawThrownPassword123',
        provider_refresh_token: '1//RawThrownRefresh456',
      });
      expect(nonErr).not.toContain('RawThrownPassword123');
      expect(nonErr).not.toContain('RawThrownRefresh456');
      expect(
        sanitizeErrorForLog('postgres://u:BadPass99@h/db').message,
      ).not.toContain('BadPass99');
    });
  });

  describe('REV-004 & REV-006: C08 budget alerts, route label privacy, cardinality cap & C05 UsageSummaryDTO alignment', () => {
    it('evaluates C08 daily utilization thresholds (79%, 80%, 99%, 100%, >100%) and validates alert YAML rules', async () => {
      const metrics = new MetricsService();
      let spend = 0;
      let ceiling: number | null = 10;
      const query = vi.fn(async (sql: string) => {
        if (sql.includes('FROM public.system_configurations')) {
          return ceiling !== null ? [{ config_value: ceiling }] : [];
        }
        if (sql.includes('daily_spend_usd')) {
          return [{ daily_spend_usd: spend }];
        }
        return [];
      });
      const quotaGuard = new QuotaGuardService(
        {
          query,
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        new ConfigService({}),
        metrics,
      );

      // 79% -> normal
      spend = 7.9;
      expect(
        (await quotaGuard.evaluateDailySpendCeiling('roadmap_generate')).status,
      ).toBe('normal');
      // 80% -> warning
      spend = 8.0;
      expect(
        (await quotaGuard.evaluateDailySpendCeiling('roadmap_generate')).status,
      ).toBe('warning');
      // 99% -> warning
      spend = 9.9;
      expect(
        (await quotaGuard.evaluateDailySpendCeiling('roadmap_generate')).status,
      ).toBe('warning');
      // 100% -> critical + throttled
      spend = 10.0;
      const at100 =
        await quotaGuard.evaluateDailySpendCeiling('roadmap_generate');
      expect(at100.status).toBe('critical');
      expect(at100.throttled).toBe(true);
      // 115% -> critical
      spend = 11.5;
      expect(
        (await quotaGuard.evaluateDailySpendCeiling('roadmap_generate')).status,
      ).toBe('critical');
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_budget_ceiling_usd 10',
      );
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_cost_burn_usd 11.5',
      );

      // Missing ceiling emits 0 safely (no div-by-zero in PromQL)
      ceiling = null;
      quotaGuard.invalidateCache();
      const unconf =
        await quotaGuard.evaluateDailySpendCeiling('roadmap_generate');
      expect(unconf.status).toBe('unconfigured');
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_budget_ceiling_usd 0',
      );
      expect(metrics.renderPrometheus()).toContain(
        'acm_ai_daily_budget_configured 0',
      );

      // Alert YAML includes C08 80% warning & 100% critical alerts guarded by ceiling > 0
      const alertsYml = readFileSync(
        resolve(process.cwd(), '../ops/monitoring/prometheus-alerts.yml'),
        'utf8',
      );
      expect(alertsYml).toContain('AiDailyBudgetUtilizationWarning');
      expect(alertsYml).toContain('AiDailyBudgetUtilizationCritical');
      expect(alertsYml).toContain('acm_ai_daily_budget_ceiling_usd > 0');
      expect(alertsYml).toContain('>= 0.80');
      expect(alertsYml).toContain('>= 1.00');
    });

    it('normalizes routes without leaking emails, phones, JWTs, or arbitrary slugs and enforces cardinality cap', () => {
      expect(normalizeRouteMetricLabel('/health')).toBe('/health');
      expect(
        normalizeRouteMetricLabel('/api/v1/roadmaps/:id', {
          matchedTemplate: true,
        }),
      ).toBe('/api/v1/roadmaps/:id');
      expect(
        normalizeRouteMetricLabel(
          '/api/v1/roadmaps/11111111-1111-4111-8111-111111111111',
        ),
      ).toBe('/api/v1/roadmaps/:id');
      expect(normalizeRouteMetricLabel('/api/v1/quizzes/42')).toBe(
        '/api/v1/quizzes/:num',
      );

      // Sensitive/unmatched paths MUST collapse to 'unmatched'
      expect(normalizeRouteMetricLabel('/api/v1/users/alice@example.com')).toBe(
        'unmatched',
      );
      expect(normalizeRouteMetricLabel('/api/v1/verify/+8801712345678')).toBe(
        'unmatched',
      );
      expect(
        normalizeRouteMetricLabel(
          '/api/v1/auth/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig12345',
        ),
      ).toBe('unmatched');
      expect(
        normalizeRouteMetricLabel('/api/v1/profile/my-private-user-slug-xyz'),
      ).toBe('unmatched');

      // Cardinality cap prevents unbounded series growth
      const metrics = new MetricsService();
      for (let i = 0; i < MAX_TRACKED_SERIES + 50; i += 1) {
        metrics.recordHttpRequest('GET', `/api/v1/route-${i}`, 200, 10, {
          matchedTemplate: true,
        });
      }
      const prom = metrics.renderPrometheus();
      const seriesCount = prom
        .split('\n')
        .filter((l) => l.startsWith('acm_http_requests_total{')).length;
      expect(seriesCount).toBeLessThanOrEqual(MAX_TRACKED_SERIES);
    });

    it('keeps UsageSummaryDTO strictly aligned with frozen C05 and ensures historical date-range queries NEVER overwrite current operational metrics (Pass-3 REV-004)', async () => {
      const metrics = new MetricsService();
      metrics.setUnknownPricingGenerations(1);
      metrics.setPendingReservedUsd(0.25);

      const query = vi.fn(async () => [
        {
          summary: {
            ai: {
              requests: 1,
              failures: 0,
              fallbacks_used: 1,
              usage_units: { input: 200000, output: 100000 },
              estimated_cost_usd: 2.2,
              unknown_pricing_generations: 99,
              pending_reserved_usd: 99.75,
              by_day: [],
              by_feature: [],
              by_provider: [],
            },
          },
        },
      ]);
      const usageService = new UsageService(
        {
          transaction: vi.fn(async (_u, op) => op({ query })),
        } as unknown as DatabaseService,
        metrics,
      );

      const dto = await usageService.getUsageSummary(USER_ID, {
        from: '2026-11-24',
        to: '2026-11-25',
      });

      // Frozen C05 v1.5.1 UsageSummaryDTO MUST NOT expose non-C05 keys publicly
      expect('unknown_pricing_generations' in dto.ai).toBe(false);
      expect('pending_reserved_usd' in dto.ai).toBe(false);
      expect(dto.ai.estimated_cost_usd).toBe(2.2);

      // Historical admin query MUST NOT overwrite live operational gauges
      const prom = metrics.renderPrometheus();
      expect(prom).toContain('acm_ai_unknown_pricing_generations 1');
      expect(prom).toContain('acm_ai_pending_reserved_usd 0.25');
      expect(prom).not.toContain('acm_ai_unknown_pricing_generations 99');
      expect(prom).not.toContain('acm_ai_pending_reserved_usd 99.75');
    });
  });
});
