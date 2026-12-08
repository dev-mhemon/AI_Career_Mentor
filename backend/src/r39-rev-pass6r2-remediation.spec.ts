import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_TASKS, type AiModelRecord } from './ai/ai.types.js';
import { AiGatewayService } from './ai/services/ai-gateway.service.js';
import { CircuitBreakerService } from './ai/services/circuit-breaker.service.js';
import { ContextBuilderService } from './ai/services/context-builder.service.js';
import { ModelRouterService } from './ai/services/model-router.service.js';
import type { OutputValidatorService } from './ai/services/output-validator.service.js';
import type { PromptManagerService } from './ai/services/prompt-manager.service.js';
import type { ProviderAdapter } from './ai/services/provider.adapter.js';
import {
  DAILY_USD_CEILING_CONFIG_KEY,
  DEFAULT_TRUSTED_PRICING_REGISTRY,
  PRICING_MAX_AGE_DAYS,
  QuotaGuardService,
  TRUSTED_PRICING_MAX_AGE_MS,
  computePricingEvidenceDigest,
  computePricingSnapshotDigest,
  createOfficialPricingSnapshot,
  createTrustedPricingEvidenceRecord,
  createTrustedPricingRegistry,
  evaluateModelPricing,
  getOfficialPricingSnapshot,
  isMeaningfulPricingSource,
  listOfficialPricingSnapshots,
  verifyModelAgainstTrustedPricingRegistry,
  verifyPricingEvidenceRecordIntegrity,
} from './ai/services/quota-guard.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { MetricsService } from './observability/metrics.service.js';

const USER_ID = '88880000-0000-4000-8000-000000000001';
const PROMPT_ID = '88880000-0000-4000-8000-000000000002';
const DETERMINISTIC_NOW_ISO = '2026-12-08T12:00:00.000Z';
const DETERMINISTIC_NOW_MS = Date.parse(DETERMINISTIC_NOW_ISO);

describe('R39-REV Pass-6R2 — Pricing Trust-Boundary Hardening & Lifecycle Integrity Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('F2-A (§11.1): Genuinely Immutable Trusted Pricing Registry', () => {
    it('does not expose any internal Map or mutable array and blocks runtime injection or nested mutation', () => {
      const raw = DEFAULT_TRUSTED_PRICING_REGISTRY as unknown as Record<
        string,
        unknown
      >;

      // 1. No exposed Map or mutable records array property
      expect('byEvidenceId' in raw).toBe(false);
      expect('records' in raw).toBe(false);
      for (const value of Object.values(raw)) {
        expect(value instanceof Map).toBe(false);
        expect(Array.isArray(value)).toBe(false);
      }
      expect(Object.isFrozen(DEFAULT_TRUSTED_PRICING_REGISTRY)).toBe(true);

      // 2. Attempting to add properties or replace methods on default registry throws TypeError
      expect(() => {
        raw.byEvidenceId = new Map();
      }).toThrow(TypeError);
      expect(() => {
        raw.getByEvidenceId = () => null;
      }).toThrow(TypeError);

      // 3. Returned records and nested objects (rateCard, sourceMetadata) are deeply frozen
      const originalRecord = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
        'google:gemini-3.8-flash:paid:2026-12',
      );
      expect(originalRecord).not.toBeNull();
      expect(Object.isFrozen(originalRecord)).toBe(true);
      expect(Object.isFrozen(originalRecord!.rateCard)).toBe(true);
      expect(Object.isFrozen(originalRecord!.sourceMetadata)).toBe(true);

      expect(() => {
        (
          originalRecord as unknown as Record<string, unknown>
        ).inputPricePerMUnits = 0.0001;
      }).toThrow(TypeError);
      expect(() => {
        (
          originalRecord!.rateCard as unknown as Record<string, unknown>
        ).inputPricePerMUnits = 0.0001;
      }).toThrow(TypeError);
      expect(() => {
        (
          originalRecord!.sourceMetadata as unknown as Record<string, unknown>
        ).officialSourceUrl = 'https://attacker.example.com/pricing';
      }).toThrow(TypeError);

      // 4. Subsequent lookups return unchanged trusted evidence; listRecords() array is frozen
      const listed = DEFAULT_TRUSTED_PRICING_REGISTRY.listRecords();
      expect(Object.isFrozen(listed)).toBe(true);
      expect(() => {
        (listed as unknown[]).push(originalRecord);
      }).toThrow(TypeError);

      const secondLookup = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
        'google:gemini-3.8-flash:paid:2026-12',
      );
      expect(secondLookup?.inputPricePerMUnits).toBe(0.75);
      expect(secondLookup?.outputPricePerMUnits).toBe(3.75);
      expect(secondLookup?.sourceMetadata.officialSourceUrl).toBe(
        'https://ai.google.dev/gemini-api/docs/pricing',
      );

      // 5. Mutating input array after createTrustedPricingRegistry() cannot affect internal state
      const seedRecord = createTrustedPricingEvidenceRecord({
        evidenceId: 'google:gemini-3.8-flash:custom-seed:2026-12',
        evidenceVersion: '2026-12.seed',
        providerKey: 'google',
        modelIdentifier: 'gemini-3.8-flash',
        pricingStatus: 'verified',
        availabilityStatus: 'active',
        inputPricePerMUnits: 0.75,
        outputPricePerMUnits: 3.75,
        reasoningPricePerMUnits: null,
        cachedInputPricePerMUnits: 0.075,
        effectiveDate: '2026-12-08',
        verifiedAt: '2026-12-08T00:00:00.000Z',
        officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        approvalStatus: 'approved',
      });
      const mutableInput = [seedRecord];
      const customRegistry = createTrustedPricingRegistry(mutableInput);
      mutableInput.length = 0;
      expect(customRegistry.size()).toBe(1);
      expect(
        customRegistry.getByEvidenceId(
          'google:gemini-3.8-flash:custom-seed:2026-12',
        ),
      ).not.toBeNull();

      // 6. Fabricated evidence IDs remain rejected & production ignores custom test registries
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:custom-seed:2026-12',
          },
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: true,
            trustedPricingRegistry: customRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unknown_registry_identifier',
      });
    });
  });

  describe('F2-B (§11.2): Registry Evidence Freshness (180-Day Policy) & Evidence-Version Binding', () => {
    it('enforces exact 180-day registry freshness boundaries with deterministic clock injection and blocks fresh DB timestamp renewing stale registry evidence', () => {
      const verifiedAtIso = '2026-06-01T00:00:00.000Z';
      const verifiedAtMs = Date.parse(verifiedAtIso);
      const testRec = createTrustedPricingEvidenceRecord({
        evidenceId: 'google:gemini-3.8-flash:boundary-test:2026-06',
        evidenceVersion: '2026-06.1',
        providerKey: 'google',
        modelIdentifier: 'gemini-3.8-flash',
        pricingStatus: 'verified',
        availabilityStatus: 'active',
        inputPricePerMUnits: 0.75,
        outputPricePerMUnits: 3.75,
        reasoningPricePerMUnits: null,
        cachedInputPricePerMUnits: 0.075,
        effectiveDate: '2026-06-01',
        verifiedAt: verifiedAtIso,
        officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        approvalStatus: 'approved',
      });
      const boundaryRegistry = createTrustedPricingRegistry([testRec]);

      expect(PRICING_MAX_AGE_DAYS).toBe(180);

      // 1. Younger than 180 days (179 days) -> ACCEPT
      const at179DaysMs = verifiedAtMs + 179 * 86_400_000;
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: new Date(at179DaysMs).toISOString(),
            pricing_source: 'google:gemini-3.8-flash:boundary-test:2026-06',
          },
          {
            nowMs: at179DaysMs,
            isProduction: false,
            trustedPricingRegistry: boundaryRegistry,
          },
        ),
      ).toMatchObject({ known: true, status: 'verified' });

      // 2. Exactly at the 180-day boundary (180d + 0ms) -> ACCEPT
      const atExactBoundaryMs = verifiedAtMs + TRUSTED_PRICING_MAX_AGE_MS;
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: new Date(atExactBoundaryMs).toISOString(),
            pricing_source: 'google:gemini-3.8-flash:boundary-test:2026-06',
          },
          {
            nowMs: atExactBoundaryMs,
            isProduction: false,
            trustedPricingRegistry: boundaryRegistry,
          },
        ),
      ).toMatchObject({ known: true, status: 'verified' });

      // 3. 1ms past the 180-day boundary -> REJECT even with brand-new DB pricing_verified_at!
      const pastBoundaryMs = verifiedAtMs + TRUSTED_PRICING_MAX_AGE_MS + 1;
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: new Date(pastBoundaryMs).toISOString(),
            pricing_source: 'google:gemini-3.8-flash:boundary-test:2026-06',
          },
          {
            nowMs: pastBoundaryMs,
            isProduction: false,
            trustedPricingRegistry: boundaryRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        status: 'stale',
        rejectionReason: 'stale_registry_evidence',
      });

      // 4. Fresh DB timestamp + 251-day-old registry evidence (reproducing Pass-6R finding) -> REJECT
      const stale251dRec = createTrustedPricingEvidenceRecord({
        evidenceId: 'google:gemini-3.8-flash:stale-251d:2026-04',
        evidenceVersion: '2026-04.1',
        providerKey: 'google',
        modelIdentifier: 'gemini-3.8-flash',
        pricingStatus: 'verified',
        availabilityStatus: 'active',
        inputPricePerMUnits: 0.75,
        outputPricePerMUnits: 3.75,
        reasoningPricePerMUnits: null,
        cachedInputPricePerMUnits: null,
        effectiveDate: '2026-04-01',
        verifiedAt: '2026-04-01T00:00:00.000Z',
        officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        approvalStatus: 'approved',
      });
      const staleRegistry = createTrustedPricingRegistry([stale251dRec]);
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:stale-251d:2026-04',
          },
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: false,
            trustedPricingRegistry: staleRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        status: 'stale',
        rejectionReason: 'stale_registry_evidence',
      });

      // 5. Missing/invalid & future registry timestamps -> REJECT
      const invalidTsRegistry = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.8-flash:invalid-ts:2026-12',
          evidenceVersion: '2026-12.1',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
          pricingStatus: 'verified',
          availabilityStatus: 'active',
          inputPricePerMUnits: 0.75,
          outputPricePerMUnits: 3.75,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: 'not-a-timestamp',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
        createTrustedPricingEvidenceRecord({
          evidenceId: 'google:gemini-3.8-flash:future-ts:2026-12',
          evidenceVersion: '2026-12.1',
          providerKey: 'google',
          modelIdentifier: 'gemini-3.8-flash',
          pricingStatus: 'verified',
          availabilityStatus: 'active',
          inputPricePerMUnits: 0.75,
          outputPricePerMUnits: 3.75,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: null,
          effectiveDate: '2026-12-08',
          verifiedAt: '2026-12-10T00:00:00.000Z',
          officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          approvalStatus: 'approved',
        }),
      ]);
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:invalid-ts:2026-12',
          },
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: false,
            trustedPricingRegistry: invalidTsRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'invalid_evidence_metadata',
      });
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:future-ts:2026-12',
          },
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: false,
            trustedPricingRegistry: invalidTsRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        status: 'stale',
        rejectionReason: 'future_registry_timestamp',
      });

      // 6. Evidence-version & digest binding (exact match -> ACCEPT; mismatch -> REJECT)
      const activeRec = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
        'google:gemini-3.8-flash:paid:2026-12',
      )!;
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:paid:2026-12@2026-12.1',
            pricing_evidence_digest_sha256: activeRec.evidenceDigestSha256,
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: true,
        status: 'verified',
        evidenceVersion: '2026-12.1',
      });

      // Wrong version pinned -> REJECT
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:paid:2026-12@2026-04.1',
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'evidence_version_mismatch',
      });

      // Wrong digest pinned -> REJECT
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-3.8-flash',
            input_price_per_m_units: 0.75,
            output_price_per_m_units: 3.75,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-3.8-flash:paid:2026-12',
            pricing_evidence_digest_sha256: 'f'.repeat(64),
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'evidence_digest_mismatch',
      });

      // isMeaningfulPricingSource respects deterministic nowMs & version pinning
      expect(
        isMeaningfulPricingSource(
          'google:gemini-3.8-flash:stale-251d:2026-04',
          'google',
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: false,
            trustedPricingRegistry: staleRegistry,
          },
        ),
      ).toBe(false);
    });
  });

  describe('F2-C (§11.3): Model Availability Lifecycle & Retired Model Rejection', () => {
    it('accepts verified active models, rejects retired/deprecated/limited/unknown models, prevents cross-provider inheritance, and preserves historical audit evidence', () => {
      // 1. Active direct models across Google, OpenAI, Anthropic -> ACCEPT
      const activeChecks = [
        {
          provider_key: 'google',
          model_identifier: 'gemini-3.8-flash',
          input_price_per_m_units: 0.75,
          output_price_per_m_units: 3.75,
          pricing_status: 'verified' as const,
          pricing_source: 'google:gemini-3.8-flash:paid:2026-12',
        },
        {
          provider_key: 'google',
          model_identifier: 'gemini-3.5-flash-lite',
          input_price_per_m_units: 0.3,
          output_price_per_m_units: 2.5,
          pricing_status: 'verified' as const,
          pricing_source: 'google:gemini-3.5-flash-lite:paid:2026-12',
        },
        {
          provider_key: 'google',
          model_identifier: 'gemini-3.1-flash-lite',
          input_price_per_m_units: 0,
          output_price_per_m_units: 0,
          pricing_status: 'verified_free' as const,
          pricing_source: 'google:gemini-3.1-flash-lite:free-tier:2026-12',
        },
        {
          provider_key: 'openai',
          model_identifier: 'gpt-4o-mini',
          input_price_per_m_units: 0.15,
          output_price_per_m_units: 0.6,
          pricing_status: 'verified' as const,
          pricing_source: 'openai:gpt-4o-mini:paid:2026-12',
        },
        {
          provider_key: 'anthropic',
          model_identifier: 'claude-sonnet-4-6',
          input_price_per_m_units: 3.0,
          output_price_per_m_units: 15.0,
          pricing_status: 'verified' as const,
          pricing_source: 'anthropic:claude-sonnet-4-6:paid:2026-12',
        },
        {
          provider_key: 'anthropic',
          model_identifier: 'claude-haiku-4-5',
          input_price_per_m_units: 1.0,
          output_price_per_m_units: 5.0,
          pricing_status: 'verified' as const,
          pricing_source: 'anthropic:claude-haiku-4-5:paid:2026-12',
        },
      ];
      for (const m of activeChecks) {
        expect(
          evaluateModelPricing(
            { ...m, pricing_verified_at: DETERMINISTIC_NOW_ISO },
            { nowMs: DETERMINISTIC_NOW_MS },
          ),
        ).toMatchObject({ known: true, availabilityStatus: 'active' });
      }

      // 2. Retired direct Anthropic models (claude-3-5-haiku & claude-3-7-sonnet) -> REJECT (both via evidenceId & official URL)
      for (const retired of [
        {
          model_identifier: 'claude-3-5-haiku',
          input_price_per_m_units: 0.8,
          output_price_per_m_units: 4.0,
          evidenceId: 'anthropic:claude-3-5-haiku:paid:2026-04',
        },
        {
          model_identifier: 'claude-3-7-sonnet',
          input_price_per_m_units: 3.0,
          output_price_per_m_units: 15.0,
          evidenceId: 'anthropic:claude-3-7-sonnet:paid:2026-04',
        },
      ]) {
        for (const source of [
          retired.evidenceId,
          'https://docs.anthropic.com/en/docs/about-claude/pricing',
        ]) {
          expect(
            evaluateModelPricing(
              {
                provider_key: 'anthropic',
                model_identifier: retired.model_identifier,
                input_price_per_m_units: retired.input_price_per_m_units,
                output_price_per_m_units: retired.output_price_per_m_units,
                pricing_status: 'verified',
                pricing_verified_at: DETERMINISTIC_NOW_ISO,
                pricing_source: source,
              },
              { nowMs: DETERMINISTIC_NOW_MS },
            ),
          ).toMatchObject({
            known: false,
            rejectionReason: 'model_retired',
          });
        }

        // Historical record & snapshot remain preserved for audit!
        const historical = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
          retired.evidenceId,
        );
        expect(historical).not.toBeNull();
        expect(historical?.availabilityStatus).toBe('retired');
        expect(historical?.approvalStatus).toBe('revoked');
        expect(
          getOfficialPricingSnapshot(historical!.evidenceSnapshotRef),
        ).not.toBeNull();
      }

      // 3. Deprecated model (gemini-2.5-flash) & limited legacy model (gemini-2.5-flash-lite) -> REJECT
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-2.5-flash',
            input_price_per_m_units: 0.3,
            output_price_per_m_units: 2.5,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-2.5-flash:paid:2026-04',
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'model_deprecated',
      });
      expect(
        evaluateModelPricing(
          {
            provider_key: 'google',
            model_identifier: 'gemini-2.5-flash-lite',
            input_price_per_m_units: 0,
            output_price_per_m_units: 0,
            pricing_status: 'verified_free',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'google:gemini-2.5-flash-lite:free-tier:2026-04',
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'model_limited_availability',
      });

      // 4. Unknown availability status -> FAIL CLOSED
      const unknownLifecycleRegistry = createTrustedPricingRegistry([
        createTrustedPricingEvidenceRecord({
          evidenceId: 'openai:gpt-4o-mini:unknown-status:2026-12',
          evidenceVersion: '2026-12.1',
          providerKey: 'openai',
          modelIdentifier: 'gpt-4o-mini',
          pricingStatus: 'verified',
          availabilityStatus: 'unknown',
          inputPricePerMUnits: 0.15,
          outputPricePerMUnits: 0.6,
          reasoningPricePerMUnits: null,
          cachedInputPricePerMUnits: 0.075,
          effectiveDate: '2026-12-08',
          verifiedAt: DETERMINISTIC_NOW_ISO,
          officialSourceUrl: 'https://openai.com/api/pricing',
          approvalStatus: 'approved',
        }),
      ]);
      expect(
        evaluateModelPricing(
          {
            provider_key: 'openai',
            model_identifier: 'gpt-4o-mini',
            input_price_per_m_units: 0.15,
            output_price_per_m_units: 0.6,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'openai:gpt-4o-mini:unknown-status:2026-12',
          },
          {
            nowMs: DETERMINISTIC_NOW_MS,
            isProduction: false,
            trustedPricingRegistry: unknownLifecycleRegistry,
          },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'model_availability_unknown',
      });

      // 5. Cross-provider availability NOT inherited (Bedrock/Vertex cloud alias cannot unlock direct Anthropic)
      expect(
        evaluateModelPricing(
          {
            provider_key: 'aws_bedrock',
            model_identifier: 'claude-3-5-haiku',
            input_price_per_m_units: 0.8,
            output_price_per_m_units: 4.0,
            pricing_status: 'verified',
            pricing_verified_at: DETERMINISTIC_NOW_ISO,
            pricing_source: 'anthropic:claude-3-5-haiku:paid:2026-04',
          },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toMatchObject({
        known: false,
        rejectionReason: 'unsupported_provider',
      });
    });
  });

  describe('F2-D (§11.4): Captured Official Snapshots & Strengthened Canonical Digest Integrity', () => {
    it('verifies all default snapshots & records and rejects tampered snapshot hash, rates, model, provider, effective date, missing approval, or fabricated source', () => {
      // 1. Every captured official snapshot verifies its own SHA-256 digest
      const allSnapshots = listOfficialPricingSnapshots();
      expect(allSnapshots.length).toBeGreaterThanOrEqual(16);
      for (const snap of allSnapshots) {
        expect(snap.snapshotSha256).toBe(computePricingSnapshotDigest(snap));
      }

      // 2. Every record in DEFAULT_TRUSTED_PRICING_REGISTRY binds a real snapshot, all 18 fields, and valid digest
      for (const rec of DEFAULT_TRUSTED_PRICING_REGISTRY.listRecords()) {
        expect(rec.sourceTitle.length).toBeGreaterThan(0);
        expect(rec.pricingSectionRef.length).toBeGreaterThan(0);
        expect(rec.evidenceSnapshotRef.length).toBeGreaterThan(0);
        expect(rec.approvedBy.length).toBeGreaterThan(0);
        expect(rec.evidenceDigestSha256).toBe(
          computePricingEvidenceDigest(rec),
        );
        const snap = getOfficialPricingSnapshot(rec.evidenceSnapshotRef);
        expect(snap).not.toBeNull();
        expect(rec.evidenceSnapshotSha256).toBe(snap!.snapshotSha256);
      }

      const validRec = DEFAULT_TRUSTED_PRICING_REGISTRY.getByEvidenceId(
        'anthropic:claude-sonnet-4-6:paid:2026-12',
      )!;
      expect(
        verifyPricingEvidenceRecordIntegrity(validRec, {
          nowMs: DETERMINISTIC_NOW_MS,
        }),
      ).toEqual({ valid: true });

      // 3. Tampered snapshot hash (snapshot changed while keeping old digest or vice versa) -> REJECT
      const tamperedSnapshotHash = {
        ...validRec,
        evidenceSnapshotSha256: 'a'.repeat(64),
      };
      expect(
        verifyPricingEvidenceRecordIntegrity(tamperedSnapshotHash, {
          nowMs: DETERMINISTIC_NOW_MS,
        }),
      ).toEqual({ valid: false, reason: 'snapshot_hash_mismatch' });

      // Even if recomputed digest matches a mismatched snapshot hash for a known snapshotRef -> REJECT!
      const recomputedWithWrongSnap = createTrustedPricingEvidenceRecord({
        evidenceId: validRec.evidenceId,
        evidenceVersion: validRec.evidenceVersion,
        providerKey: validRec.providerKey,
        modelIdentifier: validRec.modelIdentifier,
        pricingStatus: validRec.pricingStatus,
        availabilityStatus: 'active',
        inputPricePerMUnits: validRec.inputPricePerMUnits,
        outputPricePerMUnits: validRec.outputPricePerMUnits,
        reasoningPricePerMUnits: validRec.reasoningPricePerMUnits,
        cachedInputPricePerMUnits: validRec.cachedInputPricePerMUnits,
        effectiveDate: validRec.effectiveDate,
        verifiedAt: validRec.verifiedAt,
        officialSourceUrl: validRec.officialSourceUrl,
        sourceTitle: validRec.sourceTitle,
        pricingSectionRef: validRec.pricingSectionRef,
        evidenceSnapshotRef: validRec.evidenceSnapshotRef,
        evidenceSnapshotSha256: 'b'.repeat(64),
        approvedBy: validRec.approvedBy,
        approvalStatus: 'approved',
      });
      expect(
        verifyPricingEvidenceRecordIntegrity(recomputedWithWrongSnap, {
          nowMs: DETERMINISTIC_NOW_MS,
        }),
      ).toEqual({ valid: false, reason: 'snapshot_hash_mismatch' });

      // 4. Changed rates, model, provider, or effectiveDate with old digest -> REJECT
      expect(
        verifyPricingEvidenceRecordIntegrity(
          { ...validRec, inputPricePerMUnits: 0.01 },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'invalid_evidence_digest' });
      expect(
        verifyPricingEvidenceRecordIntegrity(
          { ...validRec, modelIdentifier: 'claude-other' },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'snapshot_hash_mismatch' });
      expect(
        verifyPricingEvidenceRecordIntegrity(
          { ...validRec, effectiveDate: '2026-11-01' },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'invalid_evidence_digest' });

      // 5. Missing approvedBy / pending / revoked approval -> REJECT
      const missingApprover = { ...validRec, approvedBy: '' };
      expect(
        verifyPricingEvidenceRecordIntegrity(missingApprover, {
          nowMs: DETERMINISTIC_NOW_MS,
        }),
      ).toEqual({ valid: false, reason: 'invalid_evidence_metadata' });
      expect(
        verifyPricingEvidenceRecordIntegrity(
          { ...validRec, approvalStatus: 'pending' },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'unapproved_evidence' });
      expect(
        verifyPricingEvidenceRecordIntegrity(
          { ...validRec, approvalStatus: 'revoked' },
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'revoked_approval' });

      // 6. Fabricated source URL & arbitrary structured identifier -> REJECT
      expect(
        verifyModelAgainstTrustedPricingRegistry(
          {
            provider_key: 'anthropic',
            model_identifier: 'claude-sonnet-4-6',
            pricing_status: 'verified',
            pricing_source: 'https://evil.example.com/anthropic-pricing',
            input_price_per_m_units: 3.0,
            output_price_per_m_units: 15.0,
          },
          DEFAULT_TRUSTED_PRICING_REGISTRY,
          { nowMs: DETERMINISTIC_NOW_MS },
        ),
      ).toEqual({ valid: false, reason: 'unapproved_provider_url' });

      const customSnap = createOfficialPricingSnapshot({
        snapshotRef: 'snapshot:test:custom',
        officialSourceUrl: 'https://openai.com/api/pricing',
        sourceTitle: 'Test',
        pricingSectionRef: 'Test',
        retrievalDate: '2026-12-08',
        providerKey: 'openai',
        modelIdentifier: 'gpt-4o-mini',
        effectiveDate: '2026-12-08',
        availabilityStatus: 'active',
        pricingFacts: 'test',
        lifecycleSummary: 'active',
      });
      expect(customSnap.snapshotSha256).toHaveLength(64);
    });
  });

  describe('§11.5 Full Execution Path: ModelRouterService -> QuotaGuardService -> AiGatewayService', () => {
    it('excludes retired direct Anthropic models (as primary AND fallback), deprecated models, and stale-registry models while dispatching ONLY active approved model end-to-end', async () => {
      const liveNowIso = new Date().toISOString();
      const retiredHaikuRank1: AiModelRecord = {
        id: '88880000-0000-4000-8000-000000000011',
        provider_key: 'anthropic',
        model_identifier: 'claude-3-5-haiku',
        display_name: 'Retired Claude 3.5 Haiku',
        input_price_per_m_units: 0.8,
        output_price_per_m_units: 4.0,
        pricing_status: 'verified',
        pricing_verified_at: liveNowIso,
        pricing_source: 'anthropic:claude-3-5-haiku:paid:2026-04',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 1,
        is_active: true,
      };
      const deprecatedGemini25Rank2: AiModelRecord = {
        id: '88880000-0000-4000-8000-000000000012',
        provider_key: 'google',
        model_identifier: 'gemini-2.5-flash',
        display_name: 'Deprecated Gemini 2.5 Flash',
        input_price_per_m_units: 0.3,
        output_price_per_m_units: 2.5,
        pricing_status: 'verified',
        pricing_verified_at: liveNowIso,
        pricing_source: 'google:gemini-2.5-flash:paid:2026-04',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 2,
        is_active: true,
      };
      const activeSonnet46Rank3: AiModelRecord = {
        id: '88880000-0000-4000-8000-000000000013',
        provider_key: 'anthropic',
        model_identifier: 'claude-sonnet-4-6',
        display_name: 'Active Claude Sonnet 4.6',
        input_price_per_m_units: 3.0,
        output_price_per_m_units: 15.0,
        pricing_status: 'verified',
        pricing_verified_at: liveNowIso,
        pricing_source: 'anthropic:claude-sonnet-4-6:paid:2026-12@2026-12.1',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 3,
        is_active: true,
      };
      const retiredSonnet37FallbackRank4: AiModelRecord = {
        id: '88880000-0000-4000-8000-000000000014',
        provider_key: 'anthropic',
        model_identifier: 'claude-3-7-sonnet',
        display_name: 'Retired Claude 3.7 Sonnet Fallback',
        input_price_per_m_units: 3.0,
        output_price_per_m_units: 15.0,
        pricing_status: 'verified',
        pricing_verified_at: liveNowIso,
        pricing_source:
          'https://docs.anthropic.com/en/docs/about-claude/pricing',
        approved_tasks: [...AI_TASKS],
        real_user_data_approved: true,
        fallback_rank: 4,
        is_active: true,
      };

      const dbModels = [
        retiredHaikuRank1,
        deprecatedGemini25Rank2,
        activeSonnet46Rank3,
        retiredSonnet37FallbackRank4,
      ];

      const reservations = new Map<
        string,
        { reserved_usd: number; status: string }
      >();
      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM public.ai_models')) return dbModels;
        if (sql.includes('FROM public.system_configurations')) {
          if (params?.[0] === DAILY_USD_CEILING_CONFIG_KEY) {
            return [{ config_value: 20.0 }];
          }
          return [{ config_value: 50 }];
        }
        if (sql.includes('FROM private.ai_budget_state')) {
          return [{ id: 'global', breached_at: null, cleared_at: null }];
        }
        if (sql.includes('daily_spend_usd')) return [{ daily_spend_usd: 0 }];
        if (sql.includes('AS used_count')) return [{ used_count: 0 }];
        if (sql.includes('INSERT INTO public.ai_requests')) {
          return [{ id: '88880000-0000-4000-8000-000000000099' }];
        }
        if (sql.includes('INSERT INTO private.ai_budget_reservations')) {
          reservations.set(String(params?.[0]), {
            reserved_usd: Number(params?.[7] ?? 0),
            status: 'in_flight',
          });
          return [{ id: 'res-p6r2-1' }];
        }
        if (
          sql.includes('FROM private.ai_budget_reservations') &&
          sql.includes('FOR UPDATE')
        ) {
          const rec = reservations.get(String(params?.[0]));
          return rec
            ? [
                {
                  id: 'res-p6r2-1',
                  status: rec.status,
                  reserved_usd: rec.reserved_usd,
                  actual_usd: 0,
                  overrun_usd: 0,
                  input_units: 0,
                  output_units: 0,
                  pricing_known: true,
                },
              ]
            : [];
        }
        if (sql.includes('UPDATE private.ai_budget_reservations')) {
          const rec = reservations.get(String(params?.[0]));
          return [
            {
              id: 'res-p6r2-1',
              reserved_usd: rec?.reserved_usd ?? 0,
              actual_usd: Number(params?.[2] ?? 0),
              overrun_usd: 0,
            },
          ];
        }
        if (sql.includes('INSERT INTO public.ai_generations')) {
          return [{ id: 'gen-p6r2-1' }];
        }
        if (sql.includes('UPDATE public.ai_requests')) {
          return [[{ id: '88880000-0000-4000-8000-000000000099' }], 1];
        }
        return [];
      });
      const db = {
        query,
        transaction: vi.fn(async (_u, op) => op({ query })),
      } as unknown as DatabaseService;

      const config = new ConfigService({
        NODE_ENV: 'test',
        AI_EXECUTION_MODE: 'real_user',
      });
      const circuitBreaker = new CircuitBreakerService();
      const modelRouter = new ModelRouterService(db, circuitBreaker, config);
      const quotaGuard = new QuotaGuardService(
        db,
        config,
        new MetricsService(),
      );

      // 1. ModelRouter filters out retired primary, deprecated rank 2, AND retired fallback rank 4!
      const route = await modelRouter.selectCandidates(
        'mentor_chat',
        'real_user',
      );
      expect(route.candidates.map((c) => c.id)).toEqual([
        activeSonnet46Rank3.id,
      ]);
      expect(route.unverifiedPricingSkippedCount).toBe(3);
      expect(circuitBreaker.getState(retiredHaikuRank1.id)).toBe('CLOSED');
      expect(circuitBreaker.getState(retiredSonnet37FallbackRank4.id)).toBe(
        'CLOSED',
      );

      // 2. Full AiGatewayService dispatches ONLY activeSonnet46Rank3
      const invokeSpy = vi.fn(async () => ({
        output: {
          content: 'Active Claude Sonnet 4.6 response',
          language: 'en',
          safety_mode: false,
          learning_claim_recorded: false,
        },
        inputUnits: 400,
        outputUnits: 150,
        usageVerified: true,
        usageSource: 'provider_authoritative' as const,
        latencyMs: 22,
      }));
      const providerAdapter: ProviderAdapter = { invoke: invokeSpy };

      const gateway = new AiGatewayService(
        quotaGuard,
        {
          resolvePrompt: vi.fn().mockResolvedValue({
            promptVersionId: PROMPT_ID,
            outputSchemaId: 'mentor_chat.v1',
            systemPrompt: 'Base prompt',
            templateHash: 'hash-p6r2',
          }),
        } as unknown as PromptManagerService,
        new ContextBuilderService(),
        modelRouter,
        circuitBreaker,
        {
          validate: vi.fn((_t, _s, output) => output),
        } as unknown as OutputValidatorService,
        providerAdapter,
        undefined,
        config,
      );

      const res = await gateway.execute({
        request_id: '88881111-1111-4111-8111-111111111111',
        task: 'mentor_chat',
        user_id: USER_ID,
        context: { topic: 'lifecycle-trust' },
        output_schema: 'mentor_chat.v1',
        language: 'en',
        idempotency_key: 'idem-p6r2-e2e',
        budget: {
          max_input_units: 2_000,
          max_output_units: 500,
          timeout_ms: 8_000,
        },
        mode: 'real_user',
      });

      expect(res.status).toBe('ok');
      expect(res.model_id).toBe(activeSonnet46Rank3.id);
      expect(res.provider_id).toBe('anthropic');
      expect(res.pricing_known).toBe(true);
      expect(res.cost).toBeGreaterThan(0);
      expect(invokeSpy).toHaveBeenCalledTimes(1);

      // 3. Defense-in-depth: direct QuotaGuardService.reserveAttemptBudget rejects retired & deprecated models
      for (const blocked of [
        retiredHaikuRank1,
        deprecatedGemini25Rank2,
        retiredSonnet37FallbackRank4,
      ]) {
        await expect(
          quotaGuard.reserveAttemptBudget({
            attemptKey: `p6r2-direct-blocked-${blocked.id}`,
            task: 'mentor_chat',
            model: blocked,
            maxInputUnits: 1_000,
            maxOutputUnits: 500,
            timeoutMs: 10_000,
          }),
        ).rejects.toMatchObject({ status: 503 });
      }
    });
  });
});
