import { createHash } from 'node:crypto';
import {
  computePricingSnapshotDigest,
  createOfficialPricingSnapshot,
  getOfficialPricingSnapshot,
  listOfficialPricingSnapshots,
  type ModelAvailabilityStatus,
  type OfficialPricingEvidenceSnapshot,
  type OfficialPricingEvidenceSnapshotPayload,
} from './trusted-pricing-snapshots.js';

export {
  computePricingSnapshotDigest,
  createOfficialPricingSnapshot,
  getOfficialPricingSnapshot,
  listOfficialPricingSnapshots,
  type ModelAvailabilityStatus,
  type OfficialPricingEvidenceSnapshot,
  type OfficialPricingEvidenceSnapshotPayload,
};

export type SupportedRealPricingProvider =
  | 'google'
  | 'google_synthetic_live'
  | 'openai'
  | 'anthropic'
  | 'openai_compatible';

export type PricingEvidenceApprovalStatus = 'approved' | 'pending' | 'revoked';

export const TRUSTED_PRICING_MAX_AGE_DAYS = 180;
export const TRUSTED_PRICING_MAX_AGE_MS =
  TRUSTED_PRICING_MAX_AGE_DAYS * 86_400_000;
export const TRUSTED_PRICING_FUTURE_SKEW_MS = 5 * 60_000;

export interface ApprovedProviderPricingSource {
  readonly host: string;
  readonly canonicalPath: string;
  readonly canonicalUrl: string;
}

/**
 * Exact approved official provider-owned pricing documentation URLs (`P6R-F2`, `P6R2`).
 *
 * Security invariants:
 * - Exact `https:` protocol only (no HTTP, no credentials, no non-default ports, no query/hash).
 * - Exact approved host match only (no wildcards, no arbitrary subdomains).
 * - Exact canonical pricing-page path only (official domains on non-pricing paths are rejected).
 * - NEVER fetched at runtime (zero SSRF exposure).
 */
export const APPROVED_PROVIDER_PRICING_SOURCES: Readonly<
  Record<SupportedRealPricingProvider, readonly ApprovedProviderPricingSource[]>
> = Object.freeze({
  google: Object.freeze([
    Object.freeze({
      host: 'ai.google.dev',
      canonicalPath: '/gemini-api/docs/pricing',
      canonicalUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
    }),
    Object.freeze({
      host: 'cloud.google.com',
      canonicalPath: '/vertex-ai/generative-ai/pricing',
      canonicalUrl: 'https://cloud.google.com/vertex-ai/generative-ai/pricing',
    }),
  ]),
  google_synthetic_live: Object.freeze([
    Object.freeze({
      host: 'ai.google.dev',
      canonicalPath: '/gemini-api/docs/pricing',
      canonicalUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
    }),
    Object.freeze({
      host: 'cloud.google.com',
      canonicalPath: '/vertex-ai/generative-ai/pricing',
      canonicalUrl: 'https://cloud.google.com/vertex-ai/generative-ai/pricing',
    }),
  ]),
  openai: Object.freeze([
    Object.freeze({
      host: 'openai.com',
      canonicalPath: '/api/pricing',
      canonicalUrl: 'https://openai.com/api/pricing',
    }),
    Object.freeze({
      host: 'platform.openai.com',
      canonicalPath: '/docs/pricing',
      canonicalUrl: 'https://platform.openai.com/docs/pricing',
    }),
  ]),
  anthropic: Object.freeze([
    Object.freeze({
      host: 'docs.anthropic.com',
      canonicalPath: '/en/docs/about-claude/pricing',
      canonicalUrl: 'https://docs.anthropic.com/en/docs/about-claude/pricing',
    }),
    Object.freeze({
      host: 'www.anthropic.com',
      canonicalPath: '/pricing',
      canonicalUrl: 'https://www.anthropic.com/pricing',
    }),
  ]),
  openai_compatible: Object.freeze([
    Object.freeze({
      host: 'inference-docs.cerebras.ai',
      canonicalPath: '/support/pricing',
      canonicalUrl: 'https://inference-docs.cerebras.ai/support/pricing',
    }),
    Object.freeze({
      host: 'groq.com',
      canonicalPath: '/pricing',
      canonicalUrl: 'https://groq.com/pricing',
    }),
  ]),
});

export const OPENAI_COMPAT_LOGICAL_MODEL_ID =
  'openai-compat-free-fallback' as const;

export interface ApprovedOpenAiCompatBinding {
  readonly recipientKey: 'cerebras' | 'groq';
  readonly recipientDisplayName: string;
  readonly normalizedBaseUrl: string;
  readonly upstreamModelId: string;
  readonly logicalModelIdentifier: typeof OPENAI_COMPAT_LOGICAL_MODEL_ID;
  readonly evidenceId: string;
  readonly evidenceSnapshotRef: string;
  readonly realUserDataApproved: true;
  readonly pricingStatus: 'verified_free';
}

/**
 * Code-controlled allowlist binding each approved `(normalizedBaseUrl, upstreamModelId)`
 * free-tier OpenAI-compatible recipient to its exact verified `$0/1M` pricing evidence
 * and explicit real-user-data recipient approval.
 *
 * Security invariants:
 * - Arbitrary HTTPS endpoints (e.g. `https://api.openai.com/v1`) and unapproved upstream
 *   models can NEVER inherit the logical `openai-compat-free-fallback` slot's `$0` pricing
 *   or `real_user_data_approved = true` eligibility.
 * - Both config/router readiness and adapter dispatch MUST verify against this allowlist
 *   and confirm the bound registry evidence passes integrity + freshness validation.
 */
export const APPROVED_OPENAI_COMPAT_FREE_BINDINGS: readonly ApprovedOpenAiCompatBinding[] =
  Object.freeze([
    Object.freeze({
      recipientKey: 'cerebras',
      recipientDisplayName: 'Cerebras Inference API (Free Tier)',
      normalizedBaseUrl: 'https://api.cerebras.ai/v1',
      upstreamModelId: 'llama3.1-8b',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId: 'openai_compatible:cerebras:llama3.1-8b:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:cerebras:llama3.1-8b:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
    Object.freeze({
      recipientKey: 'cerebras',
      recipientDisplayName: 'Cerebras Inference API (Free Tier)',
      normalizedBaseUrl: 'https://api.cerebras.ai/v1',
      upstreamModelId: 'llama-3.3-70b',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId: 'openai_compatible:cerebras:llama-3.3-70b:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:cerebras:llama-3.3-70b:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
    Object.freeze({
      recipientKey: 'cerebras',
      recipientDisplayName: 'Cerebras Inference API (Free Tier)',
      normalizedBaseUrl: 'https://api.cerebras.ai/v1',
      upstreamModelId: 'qwen-3-32b',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId: 'openai_compatible:cerebras:qwen-3-32b:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:cerebras:qwen-3-32b:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
    Object.freeze({
      recipientKey: 'groq',
      recipientDisplayName: 'GroqCloud API (Free Tier)',
      normalizedBaseUrl: 'https://api.groq.com/openai/v1',
      upstreamModelId: 'llama-3.3-70b-versatile',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId:
        'openai_compatible:groq:llama-3.3-70b-versatile:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:groq:llama-3.3-70b-versatile:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
    Object.freeze({
      recipientKey: 'groq',
      recipientDisplayName: 'GroqCloud API (Free Tier)',
      normalizedBaseUrl: 'https://api.groq.com/openai/v1',
      upstreamModelId: 'llama-3.1-8b-instant',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId:
        'openai_compatible:groq:llama-3.1-8b-instant:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:groq:llama-3.1-8b-instant:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
    Object.freeze({
      recipientKey: 'groq',
      recipientDisplayName: 'GroqCloud API (Free Tier)',
      normalizedBaseUrl: 'https://api.groq.com/openai/v1',
      upstreamModelId: 'qwen/qwen3-32b',
      logicalModelIdentifier: OPENAI_COMPAT_LOGICAL_MODEL_ID,
      evidenceId: 'openai_compatible:groq:qwen-qwen3-32b:free-tier:2026-12',
      evidenceSnapshotRef:
        'snapshot:openai_compatible:groq:qwen-qwen3-32b:free-tier:2026-12-08',
      realUserDataApproved: true,
      pricingStatus: 'verified_free',
    }),
  ]);

export function isSupportedRealPricingProvider(
  providerKey: string,
): providerKey is SupportedRealPricingProvider {
  return Object.prototype.hasOwnProperty.call(
    APPROVED_PROVIDER_PRICING_SOURCES,
    providerKey,
  );
}

/**
 * Normalizes a candidate HTTPS URL to canonical `https://<lower-host><path-without-trailing-slash>`
 * strictly rejecting HTTP, credentials, non-default ports, query strings, fragments, or path traversal.
 */
export function normalizeCanonicalPricingUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.port && parsed.port !== '443') {
      return null;
    }
    if (parsed.search || parsed.hash) {
      return null;
    }
    if (trimmed.includes('..') || trimmed.includes('\\')) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const rawPath = parsed.pathname;
    const canonicalPath =
      rawPath.length > 1 && rawPath.endsWith('/')
        ? rawPath.slice(0, -1)
        : rawPath;
    if (!host || !canonicalPath || canonicalPath === '/') {
      return null;
    }
    return `https://${host}${canonicalPath}`;
  } catch {
    return null;
  }
}

/**
 * Returns true ONLY if `rawUrl` matches an exact approved host + canonical pricing-page path
 * owned by `providerKey` (`P6R-F2`).
 */
export function isApprovedProviderPricingUrl(
  rawUrl: unknown,
  providerKey: string,
): boolean {
  if (!isSupportedRealPricingProvider(providerKey)) {
    return false;
  }
  const normalized = normalizeCanonicalPricingUrl(rawUrl);
  if (!normalized) {
    return false;
  }
  const allowed = APPROVED_PROVIDER_PRICING_SOURCES[providerKey];
  return allowed.some((entry) => entry.canonicalUrl === normalized);
}

export interface TrustedPricingRateCard {
  readonly inputPricePerMUnits: number;
  readonly outputPricePerMUnits: number;
  readonly reasoningPricePerMUnits: number | null;
  readonly cachedInputPricePerMUnits: number | null;
  readonly currency: 'USD';
  readonly unitBasis: 'per_1m_units';
}

export interface TrustedPricingSourceMetadata {
  readonly officialSourceUrl: string;
  readonly sourceTitle: string;
  readonly pricingSectionRef: string;
  readonly evidenceSnapshotRef: string;
  readonly evidenceSnapshotSha256: string;
}

export interface TrustedPricingEvidencePayload {
  readonly evidenceId: string;
  readonly evidenceVersion: string;
  readonly providerKey: SupportedRealPricingProvider;
  readonly modelIdentifier: string;
  readonly pricingStatus: 'verified' | 'verified_free';
  readonly availabilityStatus: ModelAvailabilityStatus;
  readonly inputPricePerMUnits: number;
  readonly outputPricePerMUnits: number;
  readonly reasoningPricePerMUnits: number | null;
  readonly cachedInputPricePerMUnits: number | null;
  readonly currency: 'USD';
  readonly unitBasis: 'per_1m_units';
  readonly effectiveDate: string;
  readonly verifiedAt: string;
  readonly officialSourceUrl: string;
  readonly sourceTitle: string;
  readonly pricingSectionRef: string;
  readonly evidenceSnapshotRef: string;
  readonly evidenceSnapshotSha256: string;
  readonly approvedBy: string;
  readonly freeTierTermsSummary: string | null;
}

export interface TrustedPricingEvidenceRecord extends TrustedPricingEvidencePayload {
  readonly approvalStatus: PricingEvidenceApprovalStatus;
  readonly evidenceDigestSha256: string;
  readonly rateCard: TrustedPricingRateCard;
  readonly sourceMetadata: TrustedPricingSourceMetadata;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const RATE_TOLERANCE = 1e-9;

function ratesMatch(a: number, b: number): boolean {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(a - b) <= RATE_TOLERANCE
  );
}

function deepCloneAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const cloned = value.map((item) => deepCloneAndFreeze(item));
    return Object.freeze(cloned) as unknown as T;
  }
  const clonedObj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    clonedObj[k] = deepCloneAndFreeze(v);
  }
  return Object.freeze(clonedObj) as T;
}

/**
 * Computes the canonical SHA-256 evidence digest binding provider, model, pricing status,
 * availability lifecycle, exact rates, currency/units, effective date, verification timestamp,
 * official source identity, captured evidence snapshot SHA-256, owner-approval reference,
 * evidence version, and free-tier terms (`P6R2-F2D`).
 *
 * Security note: SHA-256 ensures internal and snapshot integrity; trust rests strictly on
 * owner-reviewed official provider sources in the code-controlled registry.
 */
export function computePricingEvidenceDigest(
  payload: TrustedPricingEvidencePayload,
): string {
  const canonical = JSON.stringify({
    evidenceId: payload.evidenceId,
    evidenceVersion: payload.evidenceVersion,
    providerKey: payload.providerKey,
    modelIdentifier: payload.modelIdentifier,
    pricingStatus: payload.pricingStatus,
    availabilityStatus: payload.availabilityStatus,
    inputPricePerMUnits: payload.inputPricePerMUnits,
    outputPricePerMUnits: payload.outputPricePerMUnits,
    reasoningPricePerMUnits: payload.reasoningPricePerMUnits,
    cachedInputPricePerMUnits: payload.cachedInputPricePerMUnits,
    currency: payload.currency,
    unitBasis: payload.unitBasis,
    effectiveDate: payload.effectiveDate,
    verifiedAt: payload.verifiedAt,
    officialSourceUrl: payload.officialSourceUrl,
    sourceTitle: payload.sourceTitle,
    pricingSectionRef: payload.pricingSectionRef,
    evidenceSnapshotRef: payload.evidenceSnapshotRef,
    evidenceSnapshotSha256: payload.evidenceSnapshotSha256,
    approvedBy: payload.approvedBy,
    freeTierTermsSummary: payload.freeTierTermsSummary,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export interface CreateTrustedPricingEvidenceInput {
  readonly evidenceId: string;
  readonly evidenceVersion: string;
  readonly providerKey: SupportedRealPricingProvider;
  readonly modelIdentifier: string;
  readonly pricingStatus: 'verified' | 'verified_free';
  readonly availabilityStatus?: ModelAvailabilityStatus;
  readonly inputPricePerMUnits: number;
  readonly outputPricePerMUnits: number;
  readonly reasoningPricePerMUnits: number | null;
  readonly cachedInputPricePerMUnits: number | null;
  readonly effectiveDate: string;
  readonly verifiedAt: string;
  readonly officialSourceUrl: string;
  readonly sourceTitle?: string;
  readonly pricingSectionRef?: string;
  readonly evidenceSnapshotRef?: string;
  readonly evidenceSnapshotSha256?: string;
  readonly approvedBy?: string;
  readonly approvalStatus: PricingEvidenceApprovalStatus;
  readonly freeTierTermsSummary?: string | null;
  readonly evidenceDigestSha256?: string;
}

/**
 * Helper to construct a deeply frozen, integrity-hashed trusted pricing evidence record.
 */
export function createTrustedPricingEvidenceRecord(
  input: CreateTrustedPricingEvidenceInput,
): TrustedPricingEvidenceRecord {
  const snapshotFromCatalog = input.evidenceSnapshotRef
    ? getOfficialPricingSnapshot(input.evidenceSnapshotRef)
    : null;
  const availabilityStatus: ModelAvailabilityStatus =
    input.availabilityStatus ??
    snapshotFromCatalog?.availabilityStatus ??
    'active';
  const sourceTitle =
    input.sourceTitle ??
    snapshotFromCatalog?.sourceTitle ??
    `${input.providerKey} Official API Pricing Documentation`;
  const pricingSectionRef =
    input.pricingSectionRef ??
    snapshotFromCatalog?.pricingSectionRef ??
    `${input.modelIdentifier} (${input.pricingStatus})`;
  const evidenceSnapshotRef =
    input.evidenceSnapshotRef ?? `snapshot:custom:${input.evidenceId}`;
  const evidenceSnapshotSha256 =
    input.evidenceSnapshotSha256 ??
    snapshotFromCatalog?.snapshotSha256 ??
    computePricingSnapshotDigest({
      snapshotRef: evidenceSnapshotRef,
      officialSourceUrl: input.officialSourceUrl,
      sourceTitle,
      pricingSectionRef,
      retrievalDate: input.effectiveDate,
      providerKey: input.providerKey,
      modelIdentifier: input.modelIdentifier,
      effectiveDate: input.effectiveDate,
      availabilityStatus,
      pricingFacts: `input=${input.inputPricePerMUnits}, output=${input.outputPricePerMUnits}`,
      lifecycleSummary: `availability=${availabilityStatus}`,
    });
  const approvedBy =
    input.approvedBy ?? 'owner-pricing-review:non-prod-test-fixture';

  const payload: TrustedPricingEvidencePayload = {
    evidenceId: input.evidenceId,
    evidenceVersion: input.evidenceVersion,
    providerKey: input.providerKey,
    modelIdentifier: input.modelIdentifier,
    pricingStatus: input.pricingStatus,
    availabilityStatus,
    inputPricePerMUnits: input.inputPricePerMUnits,
    outputPricePerMUnits: input.outputPricePerMUnits,
    reasoningPricePerMUnits: input.reasoningPricePerMUnits,
    cachedInputPricePerMUnits: input.cachedInputPricePerMUnits,
    currency: 'USD',
    unitBasis: 'per_1m_units',
    effectiveDate: input.effectiveDate,
    verifiedAt: input.verifiedAt,
    officialSourceUrl: input.officialSourceUrl,
    sourceTitle,
    pricingSectionRef,
    evidenceSnapshotRef,
    evidenceSnapshotSha256,
    approvedBy,
    freeTierTermsSummary: input.freeTierTermsSummary ?? null,
  };

  const record: TrustedPricingEvidenceRecord = {
    ...payload,
    approvalStatus: input.approvalStatus,
    evidenceDigestSha256:
      input.evidenceDigestSha256 ?? computePricingEvidenceDigest(payload),
    rateCard: {
      inputPricePerMUnits: payload.inputPricePerMUnits,
      outputPricePerMUnits: payload.outputPricePerMUnits,
      reasoningPricePerMUnits: payload.reasoningPricePerMUnits,
      cachedInputPricePerMUnits: payload.cachedInputPricePerMUnits,
      currency: payload.currency,
      unitBasis: payload.unitBasis,
    },
    sourceMetadata: {
      officialSourceUrl: payload.officialSourceUrl,
      sourceTitle: payload.sourceTitle,
      pricingSectionRef: payload.pricingSectionRef,
      evidenceSnapshotRef: payload.evidenceSnapshotRef,
      evidenceSnapshotSha256: payload.evidenceSnapshotSha256,
    },
  };

  return deepCloneAndFreeze(record);
}

export const TRUSTED_PRICING_REGISTRY = Symbol('TRUSTED_PRICING_REGISTRY');

/**
 * Genuinely immutable trusted pricing registry interface (`P6R2-F2A`).
 *
 * No internal `Map` or mutable array reference ever escapes the closure.
 * All lookup methods return deeply frozen immutable snapshots.
 */
export interface TrustedPricingRegistry {
  readonly getByEvidenceId: (
    evidenceId: string,
  ) => TrustedPricingEvidenceRecord | null;
  readonly findByProviderModelAndUrl: (
    providerKey: string,
    modelIdentifier: string,
    pricingStatus: 'verified' | 'verified_free',
    canonicalUrl: string,
  ) => readonly TrustedPricingEvidenceRecord[];
  readonly listRecords: () => readonly TrustedPricingEvidenceRecord[];
  readonly size: () => number;
}

export function createTrustedPricingRegistry(
  records: readonly TrustedPricingEvidenceRecord[],
): TrustedPricingRegistry {
  const internalRecords: readonly TrustedPricingEvidenceRecord[] =
    Object.freeze(records.map((r) => deepCloneAndFreeze(r)));
  const internalById = new Map<string, TrustedPricingEvidenceRecord>();
  for (const record of internalRecords) {
    internalById.set(record.evidenceId, record);
  }

  return Object.freeze({
    getByEvidenceId(evidenceId: string): TrustedPricingEvidenceRecord | null {
      const found = internalById.get(evidenceId);
      return found ? deepCloneAndFreeze(found) : null;
    },
    findByProviderModelAndUrl(
      providerKey: string,
      modelIdentifier: string,
      pricingStatus: 'verified' | 'verified_free',
      canonicalUrl: string,
    ): readonly TrustedPricingEvidenceRecord[] {
      const matches = internalRecords
        .filter(
          (rec) =>
            rec.providerKey === providerKey &&
            rec.modelIdentifier === modelIdentifier &&
            rec.pricingStatus === pricingStatus &&
            normalizeCanonicalPricingUrl(rec.officialSourceUrl) ===
              canonicalUrl,
        )
        .map((rec) => deepCloneAndFreeze(rec));
      return Object.freeze(matches);
    },
    listRecords(): readonly TrustedPricingEvidenceRecord[] {
      return Object.freeze(internalRecords.map((r) => deepCloneAndFreeze(r)));
    },
    size(): number {
      return internalRecords.length;
    },
  });
}

const OWNER_REVIEW_PASS6R2 = 'owner-pricing-review:r39-rev-pass6r2:2026-12-08';

function fromOfficialSnapshot(params: {
  evidenceId: string;
  evidenceVersion: string;
  snapshotRef: string;
  pricingStatus: 'verified' | 'verified_free';
  inputPricePerMUnits: number;
  outputPricePerMUnits: number;
  reasoningPricePerMUnits: number | null;
  cachedInputPricePerMUnits: number | null;
  verifiedAt: string;
  approvalStatus: PricingEvidenceApprovalStatus;
  freeTierTermsSummary?: string | null;
}): TrustedPricingEvidenceRecord {
  const snap = getOfficialPricingSnapshot(params.snapshotRef);
  if (!snap) {
    throw new Error(`Missing official pricing snapshot: ${params.snapshotRef}`);
  }
  return createTrustedPricingEvidenceRecord({
    evidenceId: params.evidenceId,
    evidenceVersion: params.evidenceVersion,
    providerKey: snap.providerKey,
    modelIdentifier: snap.modelIdentifier,
    pricingStatus: params.pricingStatus,
    availabilityStatus: snap.availabilityStatus,
    inputPricePerMUnits: params.inputPricePerMUnits,
    outputPricePerMUnits: params.outputPricePerMUnits,
    reasoningPricePerMUnits: params.reasoningPricePerMUnits,
    cachedInputPricePerMUnits: params.cachedInputPricePerMUnits,
    effectiveDate: snap.effectiveDate,
    verifiedAt: params.verifiedAt,
    officialSourceUrl: snap.officialSourceUrl,
    sourceTitle: snap.sourceTitle,
    pricingSectionRef: snap.pricingSectionRef,
    evidenceSnapshotRef: snap.snapshotRef,
    evidenceSnapshotSha256: snap.snapshotSha256,
    approvedBy: OWNER_REVIEW_PASS6R2,
    approvalStatus: params.approvalStatus,
    freeTierTermsSummary: params.freeTierTermsSummary ?? null,
  });
}

/**
 * Immutable, code-controlled, owner-reviewed registry of official pricing & lifecycle evidence
 * verified on `2026-12-08` (`P6R-F2`, `P6R2-F2A/B/C/D`).
 *
 * - Active models verified on `2026-12-08` are marked `availabilityStatus: 'active'`, `approvalStatus: 'approved'`.
 * - Retired, deprecated, and legacy-limited models are preserved for auditability with
 *   `approvalStatus: 'revoked'` and their exact lifecycle state (`retired`/`deprecated`/`limited`),
 *   making them unconditionally ineligible for dispatch or fallback.
 * - Database rows in `public.ai_models` remain `pricing_status = 'unknown'` until explicitly verified.
 */
export const DEFAULT_TRUSTED_PRICING_REGISTRY: TrustedPricingRegistry =
  createTrustedPricingRegistry([
    // --- Google Gemini API (Active, Verified 2026-12-08) ---
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-3.8-flash:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:google:gemini-3.8-flash:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.75,
      outputPricePerMUnits: 3.75,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.075,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-3.5-flash-lite:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:google:gemini-3.5-flash-lite:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.3,
      outputPricePerMUnits: 2.5,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.03,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-3.1-flash-lite:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:google:gemini-3.1-flash-lite:paid:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.25,
      outputPricePerMUnits: 1.5,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.025,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-3.1-flash-lite:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:google:gemini-3.1-flash-lite:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Google Gemini API documented Free Tier ($0/1M input & output; rate-limited; non-real-user-data / synthetic-live eligible per C08)',
    }),
    // --- Google Synthetic-Live Alias (Active, Verified 2026-12-08) ---
    fromOfficialSnapshot({
      evidenceId: 'google_synthetic_live:gemini-3.8-flash:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:google_synthetic_live:gemini-3.8-flash:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.75,
      outputPricePerMUnits: 3.75,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.075,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google_synthetic_live:gemini-3.1-flash-lite:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-3.1-flash-lite:paid:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.25,
      outputPricePerMUnits: 1.5,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.025,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId:
        'google_synthetic_live:gemini-3.1-flash-lite:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-3.1-flash-lite:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Google Gemini API Free Tier dedicated to synthetic_live testing (real_user_data_approved=false)',
    }),
    // --- OpenAI API (Active, Verified 2026-12-08) ---
    fromOfficialSnapshot({
      evidenceId: 'openai:gpt-4o-mini:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:openai:gpt-4o-mini:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.15,
      outputPricePerMUnits: 0.6,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.075,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'openai:gpt-4.1-mini:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:openai:gpt-4.1-mini:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.4,
      outputPricePerMUnits: 1.6,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.1,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    // --- Anthropic Claude API (Active, Verified 2026-12-08) ---
    fromOfficialSnapshot({
      evidenceId: 'anthropic:claude-sonnet-4-6:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:anthropic:claude-sonnet-4-6:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 3.0,
      outputPricePerMUnits: 15.0,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.3,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    fromOfficialSnapshot({
      evidenceId: 'anthropic:claude-haiku-4-5:paid:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef: 'snapshot:anthropic:claude-haiku-4-5:2026-12-08',
      pricingStatus: 'verified',
      inputPricePerMUnits: 1.0,
      outputPricePerMUnits: 5.0,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.1,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
    }),
    // --- OpenAI-Compatible Free-Tier Fallback (Active, Verified 2026-12-08, Allowlist-Bound) ---
    fromOfficialSnapshot({
      evidenceId:
        'openai_compatible:openai-compat-free-fallback:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:openai-compat-free-fallback:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Owner-approved free-tier OpenAI-compatible logical fallback slot ($0/1M); runtime dispatch strictly restricted to APPROVED_OPENAI_COMPAT_FREE_BINDINGS (Cerebras & Groq free-tier models)',
    }),
    fromOfficialSnapshot({
      evidenceId: 'openai_compatible:cerebras:llama3.1-8b:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:cerebras:llama3.1-8b:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Cerebras Inference API (https://api.cerebras.ai/v1) llama3.1-8b documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    fromOfficialSnapshot({
      evidenceId: 'openai_compatible:cerebras:llama-3.3-70b:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:cerebras:llama-3.3-70b:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Cerebras Inference API (https://api.cerebras.ai/v1) llama-3.3-70b documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    fromOfficialSnapshot({
      evidenceId: 'openai_compatible:cerebras:qwen-3-32b:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:cerebras:qwen-3-32b:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'Cerebras Inference API (https://api.cerebras.ai/v1) qwen-3-32b documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    fromOfficialSnapshot({
      evidenceId:
        'openai_compatible:groq:llama-3.3-70b-versatile:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:groq:llama-3.3-70b-versatile:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'GroqCloud API (https://api.groq.com/openai/v1) llama-3.3-70b-versatile documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    fromOfficialSnapshot({
      evidenceId:
        'openai_compatible:groq:llama-3.1-8b-instant:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:groq:llama-3.1-8b-instant:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'GroqCloud API (https://api.groq.com/openai/v1) llama-3.1-8b-instant documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    fromOfficialSnapshot({
      evidenceId: 'openai_compatible:groq:qwen-qwen3-32b:free-tier:2026-12',
      evidenceVersion: '2026-12.1',
      snapshotRef:
        'snapshot:openai_compatible:groq:qwen-qwen3-32b:free-tier:2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'approved',
      freeTierTermsSummary:
        'GroqCloud API (https://api.groq.com/openai/v1) qwen/qwen3-32b documented Free Tier ($0/1M); approved real-user fallback recipient',
    }),
    // --- Historical Preserved Records (Retired / Deprecated / Limited — Dispatch Revoked) ---
    fromOfficialSnapshot({
      evidenceId: 'anthropic:claude-3-5-haiku:paid:2026-04',
      evidenceVersion: '2026-04.1',
      snapshotRef: 'snapshot:anthropic:claude-3-5-haiku:retired-2026-02-19',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.8,
      outputPricePerMUnits: 4.0,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.08,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'revoked',
    }),
    fromOfficialSnapshot({
      evidenceId: 'anthropic:claude-3-7-sonnet:paid:2026-04',
      evidenceVersion: '2026-04.1',
      snapshotRef: 'snapshot:anthropic:claude-3-7-sonnet:retired-2026-02-19',
      pricingStatus: 'verified',
      inputPricePerMUnits: 3.0,
      outputPricePerMUnits: 15.0,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: 0.3,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'revoked',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-2.5-flash:paid:2026-04',
      evidenceVersion: '2026-04.1',
      snapshotRef: 'snapshot:google:gemini-2.5-flash:deprecated-2026-12-01',
      pricingStatus: 'verified',
      inputPricePerMUnits: 0.3,
      outputPricePerMUnits: 2.5,
      reasoningPricePerMUnits: null,
      cachedInputPricePerMUnits: null,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'revoked',
    }),
    fromOfficialSnapshot({
      evidenceId: 'google:gemini-2.5-flash-lite:free-tier:2026-04',
      evidenceVersion: '2026-04.1',
      snapshotRef: 'snapshot:google:gemini-2.5-flash-lite:limited-2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'revoked',
      freeTierTermsSummary:
        'Legacy restricted Free Tier (prior 2.5-usage projects only); revoked for general dispatch.',
    }),
    fromOfficialSnapshot({
      evidenceId:
        'google_synthetic_live:gemini-2.5-flash-lite:free-tier:2026-04',
      evidenceVersion: '2026-04.1',
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-2.5-flash-lite:limited-2026-12-08',
      pricingStatus: 'verified_free',
      inputPricePerMUnits: 0,
      outputPricePerMUnits: 0,
      reasoningPricePerMUnits: 0,
      cachedInputPricePerMUnits: 0,
      verifiedAt: '2026-12-08T00:00:00.000Z',
      approvalStatus: 'revoked',
      freeTierTermsSummary:
        'Legacy restricted Free Tier; revoked for general synthetic_live dispatch.',
    }),
  ]);

export type TrustedPricingRejectionReason =
  | 'unsupported_provider'
  | 'missing_model_identifier'
  | 'missing_pricing_source'
  | 'unapproved_provider_url'
  | 'unknown_registry_identifier'
  | 'cross_provider_evidence'
  | 'cross_model_evidence'
  | 'pricing_status_mismatch'
  | 'evidence_version_mismatch'
  | 'evidence_digest_mismatch'
  | 'unregistered_model_or_source'
  | 'revoked_approval'
  | 'unapproved_evidence'
  | 'model_retired'
  | 'model_deprecated'
  | 'model_limited_availability'
  | 'model_availability_unknown'
  | 'stale_registry_evidence'
  | 'future_registry_timestamp'
  | 'snapshot_hash_mismatch'
  | 'invalid_evidence_digest'
  | 'invalid_evidence_metadata'
  | 'rate_card_mismatch';

export type TrustedPricingVerificationResult =
  | {
      valid: true;
      record: TrustedPricingEvidenceRecord;
    }
  | {
      valid: false;
      reason: TrustedPricingRejectionReason;
    };

export interface VerifyPricingEvidenceOptions {
  nowMs?: number;
}

/**
 * Validates internal cryptographic integrity, official snapshot hash binding, model lifecycle
 * availability, approval status, and 180-day registry freshness (`P6R2-F2B/C/D`).
 */
export function verifyPricingEvidenceRecordIntegrity(
  record: TrustedPricingEvidenceRecord,
  options?: VerifyPricingEvidenceOptions,
): { valid: true } | { valid: false; reason: TrustedPricingRejectionReason } {
  const nowMs = options?.nowMs ?? Date.now();

  // 1. Model lifecycle availability check (explicit fail-closed before dispatch)
  if (record.availabilityStatus === 'retired') {
    return { valid: false, reason: 'model_retired' };
  }
  if (record.availabilityStatus === 'deprecated') {
    return { valid: false, reason: 'model_deprecated' };
  }
  if (record.availabilityStatus === 'limited') {
    return { valid: false, reason: 'model_limited_availability' };
  }
  if (record.availabilityStatus !== 'active') {
    return { valid: false, reason: 'model_availability_unknown' };
  }

  // 2. Explicit owner approval status
  if (record.approvalStatus === 'revoked') {
    return { valid: false, reason: 'revoked_approval' };
  }
  if (record.approvalStatus !== 'approved') {
    return { valid: false, reason: 'unapproved_evidence' };
  }

  // 3. Approved provider-owned official URL
  if (
    !isApprovedProviderPricingUrl(record.officialSourceUrl, record.providerKey)
  ) {
    return { valid: false, reason: 'unapproved_provider_url' };
  }

  // 4. Required provenance metadata fields (§7.2)
  if (
    !record.evidenceId?.trim() ||
    !record.evidenceVersion?.trim() ||
    !record.modelIdentifier?.trim() ||
    !record.sourceTitle?.trim() ||
    !record.pricingSectionRef?.trim() ||
    !record.evidenceSnapshotRef?.trim() ||
    !record.approvedBy?.trim() ||
    !ISO_DATE_PATTERN.test(record.effectiveDate) ||
    !SHA256_HEX_PATTERN.test(record.evidenceSnapshotSha256)
  ) {
    return { valid: false, reason: 'invalid_evidence_metadata' };
  }

  // 5. Registry-level freshness enforcement using existing 180-day policy (`P6R2-F2B`)
  const registryVerifiedMs = Date.parse(record.verifiedAt);
  if (!Number.isFinite(registryVerifiedMs) || registryVerifiedMs <= 0) {
    return { valid: false, reason: 'invalid_evidence_metadata' };
  }
  if (registryVerifiedMs > nowMs + TRUSTED_PRICING_FUTURE_SKEW_MS) {
    return { valid: false, reason: 'future_registry_timestamp' };
  }
  if (nowMs - registryVerifiedMs > TRUSTED_PRICING_MAX_AGE_MS) {
    return { valid: false, reason: 'stale_registry_evidence' };
  }

  // 6. Snapshot integrity verification against captured official snapshot catalog (when present)
  const catalogSnapshot = getOfficialPricingSnapshot(
    record.evidenceSnapshotRef,
  );
  if (catalogSnapshot) {
    if (
      catalogSnapshot.providerKey !== record.providerKey ||
      catalogSnapshot.modelIdentifier !== record.modelIdentifier ||
      catalogSnapshot.availabilityStatus !== record.availabilityStatus ||
      catalogSnapshot.snapshotSha256 !==
        computePricingSnapshotDigest(catalogSnapshot) ||
      catalogSnapshot.snapshotSha256 !== record.evidenceSnapshotSha256
    ) {
      return { valid: false, reason: 'snapshot_hash_mismatch' };
    }
  }

  // 7. Canonical structured evidence SHA-256 digest verification
  if (
    !SHA256_HEX_PATTERN.test(record.evidenceDigestSha256) ||
    record.evidenceDigestSha256 !== computePricingEvidenceDigest(record)
  ) {
    return { valid: false, reason: 'invalid_evidence_digest' };
  }

  // 8. Rate-card sanity
  if (record.pricingStatus === 'verified_free') {
    if (
      record.inputPricePerMUnits !== 0 ||
      record.outputPricePerMUnits !== 0 ||
      (record.reasoningPricePerMUnits !== null &&
        record.reasoningPricePerMUnits !== 0) ||
      (record.cachedInputPricePerMUnits !== null &&
        record.cachedInputPricePerMUnits !== 0) ||
      !record.freeTierTermsSummary?.trim()
    ) {
      return { valid: false, reason: 'invalid_evidence_metadata' };
    }
  } else if (
    record.inputPricePerMUnits <= 0 ||
    record.outputPricePerMUnits <= 0
  ) {
    return { valid: false, reason: 'invalid_evidence_metadata' };
  }

  return { valid: true };
}

/**
 * Parses optional `evidenceId@evidenceVersion` binding syntax in `pricing_source`.
 */
function parseStructuredEvidenceReference(source: string): {
  evidenceId: string;
  pinnedVersion: string | null;
} {
  const atIdx = source.indexOf('@');
  if (atIdx === -1) {
    return { evidenceId: source, pinnedVersion: null };
  }
  return {
    evidenceId: source.slice(0, atIdx).trim(),
    pinnedVersion: source.slice(atIdx + 1).trim() || null,
  };
}

/**
 * Strictly verifies a real provider model's pricing metadata against an immutable trusted pricing
 * registry (`P6R-F2`, `P6R2-F2A/B/C/D`).
 */
export function verifyModelAgainstTrustedPricingRegistry(
  model: {
    provider_key: string;
    model_identifier?: string | null;
    pricing_status: 'verified' | 'verified_free';
    pricing_source?: string | null;
    pricing_evidence_version?: string | null;
    pricing_evidence_digest_sha256?: string | null;
    input_price_per_m_units: number;
    output_price_per_m_units: number;
    reasoning_price_per_m_units?: number | null;
    cached_input_price_per_m_units?: number | null;
  },
  registry: TrustedPricingRegistry = DEFAULT_TRUSTED_PRICING_REGISTRY,
  options?: VerifyPricingEvidenceOptions,
): TrustedPricingVerificationResult {
  if (!isSupportedRealPricingProvider(model.provider_key)) {
    return { valid: false, reason: 'unsupported_provider' };
  }
  const modelIdentifier =
    typeof model.model_identifier === 'string'
      ? model.model_identifier.trim()
      : '';
  if (!modelIdentifier) {
    return { valid: false, reason: 'missing_model_identifier' };
  }
  if (
    typeof model.pricing_source !== 'string' ||
    !model.pricing_source.trim()
  ) {
    return { valid: false, reason: 'missing_pricing_source' };
  }
  const source = model.pricing_source.trim();

  let matchedRecord: TrustedPricingEvidenceRecord | undefined;
  let pinnedVersion: string | null =
    typeof model.pricing_evidence_version === 'string' &&
    model.pricing_evidence_version.trim()
      ? model.pricing_evidence_version.trim()
      : null;

  if (/^https?:\/\//i.test(source)) {
    if (!isApprovedProviderPricingUrl(source, model.provider_key)) {
      return { valid: false, reason: 'unapproved_provider_url' };
    }
    const normalizedUrl = normalizeCanonicalPricingUrl(source);
    if (!normalizedUrl) {
      return { valid: false, reason: 'unapproved_provider_url' };
    }
    const candidates = registry.findByProviderModelAndUrl(
      model.provider_key,
      modelIdentifier,
      model.pricing_status,
      normalizedUrl,
    );
    if (candidates.length === 0) {
      return { valid: false, reason: 'unregistered_model_or_source' };
    }
    // Prefer an active+approved exact rate match when multiple records (e.g. historical + active)
    // share the same provider/model/URL; otherwise inspect the first candidate so exact rejection
    // reason (retired, stale, revoked, rate mismatch) is surfaced deterministically.
    matchedRecord =
      candidates.find(
        (rec) =>
          rec.availabilityStatus === 'active' &&
          rec.approvalStatus === 'approved' &&
          ratesMatch(model.input_price_per_m_units, rec.inputPricePerMUnits) &&
          ratesMatch(model.output_price_per_m_units, rec.outputPricePerMUnits),
      ) ??
      candidates.find(
        (rec) =>
          ratesMatch(model.input_price_per_m_units, rec.inputPricePerMUnits) &&
          ratesMatch(model.output_price_per_m_units, rec.outputPricePerMUnits),
      ) ??
      candidates[0];
  } else {
    const parsedRef = parseStructuredEvidenceReference(source);
    if (parsedRef.pinnedVersion) {
      if (pinnedVersion && pinnedVersion !== parsedRef.pinnedVersion) {
        return { valid: false, reason: 'evidence_version_mismatch' };
      }
      pinnedVersion = parsedRef.pinnedVersion;
    }
    const byId = registry.getByEvidenceId(parsedRef.evidenceId);
    if (!byId) {
      return { valid: false, reason: 'unknown_registry_identifier' };
    }
    if (byId.providerKey !== model.provider_key) {
      return { valid: false, reason: 'cross_provider_evidence' };
    }
    if (byId.modelIdentifier !== modelIdentifier) {
      return { valid: false, reason: 'cross_model_evidence' };
    }
    if (byId.pricingStatus !== model.pricing_status) {
      return { valid: false, reason: 'pricing_status_mismatch' };
    }
    matchedRecord = byId;
  }

  // Evidence-version & digest binding check (`P6R2-F2B`)
  if (
    pinnedVersion !== null &&
    matchedRecord.evidenceVersion !== pinnedVersion
  ) {
    return { valid: false, reason: 'evidence_version_mismatch' };
  }
  if (
    typeof model.pricing_evidence_digest_sha256 === 'string' &&
    model.pricing_evidence_digest_sha256.trim() &&
    model.pricing_evidence_digest_sha256.trim() !==
      matchedRecord.evidenceDigestSha256
  ) {
    return { valid: false, reason: 'evidence_digest_mismatch' };
  }

  const integrity = verifyPricingEvidenceRecordIntegrity(
    matchedRecord,
    options,
  );
  if (!integrity.valid) {
    return integrity;
  }

  // Exact rate-card binding
  if (
    !ratesMatch(
      model.input_price_per_m_units,
      matchedRecord.inputPricePerMUnits,
    ) ||
    !ratesMatch(
      model.output_price_per_m_units,
      matchedRecord.outputPricePerMUnits,
    )
  ) {
    return { valid: false, reason: 'rate_card_mismatch' };
  }

  if (
    model.reasoning_price_per_m_units !== undefined &&
    model.reasoning_price_per_m_units !== null
  ) {
    const expectedReasoning =
      matchedRecord.pricingStatus === 'verified_free'
        ? 0
        : (matchedRecord.reasoningPricePerMUnits ??
          matchedRecord.outputPricePerMUnits);
    if (!ratesMatch(model.reasoning_price_per_m_units, expectedReasoning)) {
      return { valid: false, reason: 'rate_card_mismatch' };
    }
  }

  if (
    model.cached_input_price_per_m_units !== undefined &&
    model.cached_input_price_per_m_units !== null
  ) {
    const expectedCached =
      matchedRecord.pricingStatus === 'verified_free'
        ? 0
        : (matchedRecord.cachedInputPricePerMUnits ??
          matchedRecord.inputPricePerMUnits);
    if (!ratesMatch(model.cached_input_price_per_m_units, expectedCached)) {
      return { valid: false, reason: 'rate_card_mismatch' };
    }
  }

  return { valid: true, record: matchedRecord };
}

/**
 * Normalizes a candidate OpenAI-compatible base URL using the strict HTTPS canonical URL parser
 * (rejects HTTP, credentials, non-443 ports, query strings, fragments, and path traversal).
 */
export function normalizeOpenAiCompatBaseUrl(rawUrl: unknown): string | null {
  return normalizeCanonicalPricingUrl(rawUrl);
}

/**
 * Resolves an `(AI_OPENAI_COMPAT_BASE_URL, AI_OPENAI_COMPAT_MODEL)` pair against the
 * code-controlled `APPROVED_OPENAI_COMPAT_FREE_BINDINGS` allowlist AND verifies that the
 * bound pricing evidence record in `registry` is active, owner-approved, `verified_free` ($0),
 * cryptographically intact, and within the 180-day freshness window.
 *
 * Returns `null` (fail-closed) for any arbitrary HTTPS endpoint (e.g. `https://api.openai.com/v1`),
 * unapproved upstream model, mismatched endpoint/model pair, or stale/revoked evidence.
 */
export function resolveApprovedOpenAiCompatBinding(
  rawBaseUrl: unknown,
  rawUpstreamModelId: unknown,
  options?: {
    registry?: TrustedPricingRegistry;
    nowMs?: number;
    requireRealUserApproval?: boolean;
  },
): ApprovedOpenAiCompatBinding | null {
  const normalizedBaseUrl = normalizeOpenAiCompatBaseUrl(rawBaseUrl);
  if (!normalizedBaseUrl || typeof rawUpstreamModelId !== 'string') {
    return null;
  }
  const upstreamModelId = rawUpstreamModelId.trim();
  if (!upstreamModelId) {
    return null;
  }
  const binding = APPROVED_OPENAI_COMPAT_FREE_BINDINGS.find(
    (entry) =>
      entry.normalizedBaseUrl === normalizedBaseUrl &&
      entry.upstreamModelId === upstreamModelId,
  );
  if (!binding) {
    return null;
  }
  if (
    options?.requireRealUserApproval !== false &&
    binding.realUserDataApproved !== true
  ) {
    return null;
  }
  const registry = options?.registry ?? DEFAULT_TRUSTED_PRICING_REGISTRY;
  const record = registry.getByEvidenceId(binding.evidenceId);
  if (
    !record ||
    record.providerKey !== 'openai_compatible' ||
    record.modelIdentifier !== binding.upstreamModelId ||
    record.pricingStatus !== 'verified_free' ||
    record.evidenceSnapshotRef !== binding.evidenceSnapshotRef
  ) {
    return null;
  }
  const integrity = verifyPricingEvidenceRecordIntegrity(record, {
    nowMs: options?.nowMs,
  });
  if (!integrity.valid) {
    return null;
  }
  return binding;
}
