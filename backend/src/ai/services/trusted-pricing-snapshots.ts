import { createHash } from 'node:crypto';

export type ModelAvailabilityStatus =
  'active' | 'deprecated' | 'retired' | 'limited' | 'unknown';

export type SnapshotProviderKey =
  | 'google'
  | 'google_synthetic_live'
  | 'openai'
  | 'anthropic'
  | 'openai_compatible';

export interface OfficialPricingEvidenceSnapshotPayload {
  readonly snapshotRef: string;
  readonly officialSourceUrl: string;
  readonly sourceTitle: string;
  readonly pricingSectionRef: string;
  readonly retrievalDate: string;
  readonly providerKey: SnapshotProviderKey;
  readonly modelIdentifier: string;
  readonly effectiveDate: string;
  readonly availabilityStatus: ModelAvailabilityStatus;
  readonly pricingFacts: string;
  readonly lifecycleSummary: string;
}

export interface OfficialPricingEvidenceSnapshot extends OfficialPricingEvidenceSnapshotPayload {
  readonly snapshotSha256: string;
}

/**
 * Computes deterministic SHA-256 over canonical serialized factual pricing snapshot metadata (`P6R2-F2D`).
 * Note: SHA-256 establishes integrity between snapshot facts and registry entries; trust originates
 * from owner review of official provider documentation, never from self-asserted runtime hashes.
 */
export function computePricingSnapshotDigest(
  payload: OfficialPricingEvidenceSnapshotPayload,
): string {
  const canonical = JSON.stringify({
    snapshotRef: payload.snapshotRef,
    officialSourceUrl: payload.officialSourceUrl,
    sourceTitle: payload.sourceTitle,
    pricingSectionRef: payload.pricingSectionRef,
    retrievalDate: payload.retrievalDate,
    providerKey: payload.providerKey,
    modelIdentifier: payload.modelIdentifier,
    effectiveDate: payload.effectiveDate,
    availabilityStatus: payload.availabilityStatus,
    pricingFacts: payload.pricingFacts,
    lifecycleSummary: payload.lifecycleSummary,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function createOfficialPricingSnapshot(
  input: OfficialPricingEvidenceSnapshotPayload & { snapshotSha256?: string },
): OfficialPricingEvidenceSnapshot {
  const payload: OfficialPricingEvidenceSnapshotPayload = {
    snapshotRef: input.snapshotRef,
    officialSourceUrl: input.officialSourceUrl,
    sourceTitle: input.sourceTitle,
    pricingSectionRef: input.pricingSectionRef,
    retrievalDate: input.retrievalDate,
    providerKey: input.providerKey,
    modelIdentifier: input.modelIdentifier,
    effectiveDate: input.effectiveDate,
    availabilityStatus: input.availabilityStatus,
    pricingFacts: input.pricingFacts,
    lifecycleSummary: input.lifecycleSummary,
  };
  return Object.freeze({
    ...payload,
    snapshotSha256:
      input.snapshotSha256 ?? computePricingSnapshotDigest(payload),
  });
}

/**
 * Concise, factual, code-controlled official pricing & lifecycle evidence snapshots verified
 * on `2026-12-08` against official Google AI, OpenAI, and Anthropic documentation (`P6R2-F2C`, `P6R2-F2D`).
 *
 * Historical snapshots for retired/deprecated/limited models are preserved strictly for auditability;
 * their corresponding registry records remain revoked and ineligible for dispatch.
 */
const OFFICIAL_SNAPSHOTS_LIST: readonly OfficialPricingEvidenceSnapshot[] =
  Object.freeze([
    // --- Google Gemini API (Active) ---
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-3.8-flash:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef:
        'Gemini 3.8 Flash — Standard Paid Tier (Promotional through 2026-12-31)',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-3.8-flash',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.75/1M tokens, Output (incl. thinking) $3.75/1M tokens, Context cache read $0.075/1M tokens (promotional through 2026-12-31; scheduled standard $1.50/$7.50 effective 2027-01-01).',
      lifecycleSummary:
        'Active flagship workhorse model on direct Gemini API; not deprecated.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-3.5-flash-lite:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef: 'Gemini 3.5 Flash-Lite — Standard Paid Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-3.5-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.30/1M tokens, Output $2.50/1M tokens, Context cache read $0.03/1M tokens.',
      lifecycleSummary:
        'Active low-latency model on direct Gemini API; official successor to 2.5/3.1 Flash-Lite.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-3.1-flash-lite:paid:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef: 'Gemini 3.1 Flash-Lite — Standard Paid Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-3.1-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input (text/image/video) $0.25/1M tokens, Output (incl. thinking) $1.50/1M tokens, Context cache read $0.025/1M tokens.',
      lifecycleSummary:
        'Active on direct Gemini API; scheduled future deprecation 2027-05-07 (successor: gemini-3.5-flash-lite).',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-3.1-flash-lite:free-tier:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef: 'Gemini 3.1 Flash-Lite — Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-3.1-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens (rate-limited Free Tier; prompts may be used to improve Google products — non-real-user-data / synthetic-live only per C08).',
      lifecycleSummary:
        'Active Free Tier on direct Gemini API; scheduled future deprecation 2027-05-07.',
    }),
    // --- Google Synthetic-Live alias (Active) ---
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google_synthetic_live:gemini-3.8-flash:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef:
        'Gemini 3.8 Flash — Standard Paid Tier (Synthetic-Live Alias)',
      retrievalDate: '2026-12-08',
      providerKey: 'google_synthetic_live',
      modelIdentifier: 'gemini-3.8-flash',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.75/1M tokens, Output $3.75/1M tokens, Context cache read $0.075/1M tokens (synthetic_live real_user_data_approved=false isolation).',
      lifecycleSummary:
        'Active on direct Gemini API (promotional rate through 2026-12-31).',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-3.1-flash-lite:paid:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef:
        'Gemini 3.1 Flash-Lite — Standard Paid Tier (Synthetic-Live Alias)',
      retrievalDate: '2026-12-08',
      providerKey: 'google_synthetic_live',
      modelIdentifier: 'gemini-3.1-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.25/1M tokens, Output $1.50/1M tokens, Context cache read $0.025/1M tokens (synthetic_live alias).',
      lifecycleSummary:
        'Active on direct Gemini API; scheduled future deprecation 2027-05-07.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-3.1-flash-lite:free-tier:2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Pricing — Google AI for Developers',
      pricingSectionRef:
        'Gemini 3.1 Flash-Lite — Free Tier (Synthetic-Live Alias)',
      retrievalDate: '2026-12-08',
      providerKey: 'google_synthetic_live',
      modelIdentifier: 'gemini-3.1-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M, Output $0/1M, Reasoning $0/1M, Cached input $0/1M (Free Tier dedicated to synthetic_live real_user_data_approved=false).',
      lifecycleSummary:
        'Active Free Tier on direct Gemini API; scheduled future deprecation 2027-05-07.',
    }),
    // --- OpenAI API (Active) ---
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:openai:gpt-4o-mini:2026-12-08',
      officialSourceUrl: 'https://openai.com/api/pricing',
      sourceTitle: 'OpenAI API Pricing — Standard Text Models',
      pricingSectionRef: 'GPT-4o mini — Standard Tier (128K Context)',
      retrievalDate: '2026-12-08',
      providerKey: 'openai',
      modelIdentifier: 'gpt-4o-mini',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.15/1M tokens, Cached input $0.075/1M tokens, Output $0.60/1M tokens.',
      lifecycleSummary:
        'Active generally available model on direct OpenAI API.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:openai:gpt-4.1-mini:2026-12-08',
      officialSourceUrl: 'https://openai.com/api/pricing',
      sourceTitle: 'OpenAI API Pricing — Standard Text Models',
      pricingSectionRef: 'GPT-4.1 mini — Standard Tier (1M Context)',
      retrievalDate: '2026-12-08',
      providerKey: 'openai',
      modelIdentifier: 'gpt-4.1-mini',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0.40/1M tokens, Cached input $0.10/1M tokens, Output $1.60/1M tokens.',
      lifecycleSummary:
        'Active generally available model on direct OpenAI API.',
    }),
    // --- Anthropic Claude API (Active) ---
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:anthropic:claude-sonnet-4-6:2026-12-08',
      officialSourceUrl:
        'https://docs.anthropic.com/en/docs/about-claude/pricing',
      sourceTitle: 'Anthropic Claude API Pricing & Model Lifecycle',
      pricingSectionRef:
        'Claude Sonnet 4.6 — Standard API Pricing & Prompt Caching',
      retrievalDate: '2026-12-08',
      providerKey: 'anthropic',
      modelIdentifier: 'claude-sonnet-4-6',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $3.00/1M tokens, Output $15.00/1M tokens, Prompt cache read $0.30/1M tokens.',
      lifecycleSummary:
        'Active on direct Anthropic API; guaranteed active not sooner than 2027-02-17.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:anthropic:claude-haiku-4-5:2026-12-08',
      officialSourceUrl:
        'https://docs.anthropic.com/en/docs/about-claude/pricing',
      sourceTitle: 'Anthropic Claude API Pricing & Model Lifecycle',
      pricingSectionRef:
        'Claude Haiku 4.5 — Standard API Pricing & Prompt Caching',
      retrievalDate: '2026-12-08',
      providerKey: 'anthropic',
      modelIdentifier: 'claude-haiku-4-5',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $1.00/1M tokens, Output $5.00/1M tokens, Prompt cache read $0.10/1M tokens.',
      lifecycleSummary:
        'Active on direct Anthropic API (replaces retired claude-3-5-haiku).',
    }),
    // --- OpenAI-Compatible Free-Tier Fallback (Active, Explicit Endpoint+Model Allowlist) ---
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:openai-compat-free-fallback:free-tier:2026-12-08',
      officialSourceUrl: 'https://inference-docs.cerebras.ai/support/pricing',
      sourceTitle:
        'OpenAI-Compatible Free-Tier Inference Pricing (Allowlisted Cerebras / Groq Bindings)',
      pricingSectionRef:
        'OpenAI-Compatible Free-Tier Fallback Slot (openai-compat-free-fallback) — Allowlisted $0/1M Free Tier Only',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'openai-compat-free-fallback',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens — strictly restricted to code-allowlisted (baseURL, upstreamModelId) Cerebras and Groq free-tier bindings.',
      lifecycleSummary:
        'Active logical catalog slot; runtime routing and dispatch fail closed unless (AI_OPENAI_COMPAT_BASE_URL, AI_OPENAI_COMPAT_MODEL) matches an approved free-tier recipient binding.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:cerebras:llama3.1-8b:free-tier:2026-12-08',
      officialSourceUrl: 'https://inference-docs.cerebras.ai/support/pricing',
      sourceTitle: 'Cerebras Inference API Pricing — Free Tier',
      pricingSectionRef:
        'Cerebras API (https://api.cerebras.ai/v1) — llama3.1-8b Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'llama3.1-8b',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on Cerebras Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Cerebras free-tier fallback model bound to https://api.cerebras.ai/v1.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:cerebras:llama-3.3-70b:free-tier:2026-12-08',
      officialSourceUrl: 'https://inference-docs.cerebras.ai/support/pricing',
      sourceTitle: 'Cerebras Inference API Pricing — Free Tier',
      pricingSectionRef:
        'Cerebras API (https://api.cerebras.ai/v1) — llama-3.3-70b Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'llama-3.3-70b',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on Cerebras Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Cerebras free-tier fallback model bound to https://api.cerebras.ai/v1.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:cerebras:qwen-3-32b:free-tier:2026-12-08',
      officialSourceUrl: 'https://inference-docs.cerebras.ai/support/pricing',
      sourceTitle: 'Cerebras Inference API Pricing — Free Tier',
      pricingSectionRef:
        'Cerebras API (https://api.cerebras.ai/v1) — qwen-3-32b Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'qwen-3-32b',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on Cerebras Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Cerebras free-tier fallback model bound to https://api.cerebras.ai/v1.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:groq:llama-3.3-70b-versatile:free-tier:2026-12-08',
      officialSourceUrl: 'https://groq.com/pricing',
      sourceTitle: 'GroqCloud API Pricing — Free Tier',
      pricingSectionRef:
        'GroqCloud API (https://api.groq.com/openai/v1) — llama-3.3-70b-versatile Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'llama-3.3-70b-versatile',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on GroqCloud Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Groq free-tier fallback model bound to https://api.groq.com/openai/v1.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:groq:llama-3.1-8b-instant:free-tier:2026-12-08',
      officialSourceUrl: 'https://groq.com/pricing',
      sourceTitle: 'GroqCloud API Pricing — Free Tier',
      pricingSectionRef:
        'GroqCloud API (https://api.groq.com/openai/v1) — llama-3.1-8b-instant Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'llama-3.1-8b-instant',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on GroqCloud Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Groq free-tier fallback model bound to https://api.groq.com/openai/v1.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:openai_compatible:groq:qwen-qwen3-32b:free-tier:2026-12-08',
      officialSourceUrl: 'https://groq.com/pricing',
      sourceTitle: 'GroqCloud API Pricing — Free Tier',
      pricingSectionRef:
        'GroqCloud API (https://api.groq.com/openai/v1) — qwen/qwen3-32b Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'openai_compatible',
      modelIdentifier: 'qwen/qwen3-32b',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'active',
      pricingFacts:
        'Input $0/1M tokens, Output $0/1M tokens, Reasoning $0/1M tokens, Cached input $0/1M tokens on GroqCloud Free Tier (rate-limited; no paid billing attached).',
      lifecycleSummary:
        'Active allowlisted Groq free-tier fallback model bound to https://api.groq.com/openai/v1.',
    }),
    // --- Historical Preserved Snapshots (Retired / Deprecated / Limited — Dispatch Revoked) ---
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:anthropic:claude-3-5-haiku:retired-2026-02-19',
      officialSourceUrl:
        'https://docs.anthropic.com/en/docs/about-claude/pricing',
      sourceTitle: 'Anthropic Claude API Deprecations & Historical Pricing',
      pricingSectionRef:
        'Retired Models — Claude 3.5 Haiku (claude-3-5-haiku-20241022)',
      retrievalDate: '2026-12-08',
      providerKey: 'anthropic',
      modelIdentifier: 'claude-3-5-haiku',
      effectiveDate: '2026-02-19',
      availabilityStatus: 'retired',
      pricingFacts:
        'Historical pre-retirement rates: Input $0.80/1M tokens, Output $4.00/1M tokens, Cached input $0.08/1M tokens.',
      lifecycleSummary:
        'RETIRED on direct Anthropic API on 2026-02-19 (deprecation notice 2025-12-19). Direct dispatch revoked; historical record preserved for audit.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:anthropic:claude-3-7-sonnet:retired-2026-02-19',
      officialSourceUrl:
        'https://docs.anthropic.com/en/docs/about-claude/pricing',
      sourceTitle: 'Anthropic Claude API Deprecations & Historical Pricing',
      pricingSectionRef:
        'Retired Models — Claude 3.7 Sonnet (claude-3-7-sonnet-20250219)',
      retrievalDate: '2026-12-08',
      providerKey: 'anthropic',
      modelIdentifier: 'claude-3-7-sonnet',
      effectiveDate: '2026-02-19',
      availabilityStatus: 'retired',
      pricingFacts:
        'Historical pre-retirement rates: Input $3.00/1M tokens, Output $15.00/1M tokens, Cached input $0.30/1M tokens.',
      lifecycleSummary:
        'RETIRED on direct Anthropic API on 2026-02-19 (deprecation notice 2025-10-28). Direct dispatch revoked; historical record preserved for audit.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-2.5-flash:deprecated-2026-12-01',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle:
        'Gemini API Deprecations & Pricing — Google AI for Developers',
      pricingSectionRef:
        'Deprecated Models — Gemini 2.5 Flash (Auto-Rerouted 2026-12-01)',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-2.5-flash',
      effectiveDate: '2026-12-01',
      availabilityStatus: 'deprecated',
      pricingFacts:
        'Historical rates $0.30/$2.50 per 1M tokens; API requests automatically rerouted to gemini-3.5-flash-lite since 2026-12-01.',
      lifecycleSummary:
        'DEPRECATED on direct Gemini API; closed to new projects and auto-rerouted. Direct dispatch revoked; target gemini-3.5-flash-lite explicitly.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef: 'snapshot:google:gemini-2.5-flash-lite:limited-2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Models & Pricing — Google AI for Developers',
      pricingSectionRef:
        'Legacy Restricted Access — Gemini 2.5 Flash-Lite Free Tier',
      retrievalDate: '2026-12-08',
      providerKey: 'google',
      modelIdentifier: 'gemini-2.5-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'limited',
      pricingFacts:
        'Legacy Free Tier ($0/$0) restricted to projects with prior 2.5-generation usage; paid tier $0.10/$0.40 per 1M tokens.',
      lifecycleSummary:
        'LIMITED legacy availability (restricted to existing 2.5 projects; closed to new projects). General dispatch revoked; use active gemini-3.1-flash-lite free tier.',
    }),
    createOfficialPricingSnapshot({
      snapshotRef:
        'snapshot:google_synthetic_live:gemini-2.5-flash-lite:limited-2026-12-08',
      officialSourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
      sourceTitle: 'Gemini API Models & Pricing — Google AI for Developers',
      pricingSectionRef:
        'Legacy Restricted Access — Gemini 2.5 Flash-Lite Free Tier (Synthetic-Live Alias)',
      retrievalDate: '2026-12-08',
      providerKey: 'google_synthetic_live',
      modelIdentifier: 'gemini-2.5-flash-lite',
      effectiveDate: '2026-12-08',
      availabilityStatus: 'limited',
      pricingFacts:
        'Legacy Free Tier ($0/$0) restricted to projects with prior 2.5-generation usage.',
      lifecycleSummary:
        'LIMITED legacy availability; revoked for general synthetic_live dispatch in favor of active gemini-3.1-flash-lite free tier.',
    }),
  ]);

const INTERNAL_SNAPSHOT_MAP = new Map<string, OfficialPricingEvidenceSnapshot>(
  OFFICIAL_SNAPSHOTS_LIST.map((s) => [s.snapshotRef, s]),
);

/** Returns a deeply frozen official pricing snapshot by reference (private internal lookup). */
export function getOfficialPricingSnapshot(
  snapshotRef: string,
): OfficialPricingEvidenceSnapshot | null {
  return INTERNAL_SNAPSHOT_MAP.get(snapshotRef) ?? null;
}

/** Returns a fresh frozen array of all deeply frozen official pricing snapshots. */
export function listOfficialPricingSnapshots(): readonly OfficialPricingEvidenceSnapshot[] {
  return Object.freeze([...OFFICIAL_SNAPSHOTS_LIST]);
}
