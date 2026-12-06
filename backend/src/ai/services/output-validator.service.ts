import { Injectable } from '@nestjs/common';
import { fail } from '../../common/http.js';
import type { AiTask, UiLanguage } from '../ai.types.js';

const STRICT_HTTP_URL_TOKEN_PATTERN =
  /^https?:\/\/[^/\s<>"'`\\]+[^\s<>"'`\\]*$/i;
function isValidHttpUrl(rawUrl: string): boolean {
  if (hasInvalidUnicodeText(rawUrl)) {
    return false;
  }
  if (!STRICT_HTTP_URL_TOKEN_PATTERN.test(rawUrl)) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.trim().length > 0 &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAREER_LEVELS = new Set(['junior', 'mid', 'senior']);
const ITEM_PRIORITIES = new Set(['core', 'supporting', 'optional']);
const GAP_TYPES = new Set([
  'existing',
  'transferable',
  'refresh',
  'strengthen',
  'missing',
]);
const MERGE_OPS = new Set([
  'add_topic',
  'update_topic',
  'reprioritize',
  'reclassify',
  'retire_topic',
]);
const RESOURCE_TYPES = new Set([
  'official_docs',
  'release_notes',
  'article',
  'standard',
  'video',
  'other',
]);
const QUESTION_DIFFICULTIES = new Set(['basic', 'application', 'analysis']);
const RESPONSE_HINTS = new Set([
  'sql',
  'code',
  'config',
  'test_case',
  'debug',
  'command',
  'design',
  'text',
]);
const REVIEW_RATINGS = new Set(['good', 'partial', 'weak']);
const UI_LANGUAGES = new Set(['bn', 'en', 'mixed']);
const RELEASE_STATUSES = new Set([
  'released',
  'announced',
  'planned',
  'experimental',
]);
const RELEVANCE_LEVELS = new Set(['high', 'medium', 'low']);
const ACTION_TIMINGS = new Set(['act_now', 'learn_later', 'awareness_only']);
const JOB_GUARANTEE_EN_PATTERN =
  /\b(?:job[\s-]?ready|(?:guarantee[ds]?|promising|promise[ds]?|assured?)\s+(?:you\s+)?(?:a\s+|an\s+|your\s+)?(?:tech\s+|software\s+|engineering\s+)?(?:job|employment|placement|hiring|offer|salary)|(?:job|employment|placement|hiring)\s+is\s+guaranteed|100%\s*(?:job|placement|hiring|employment)(?:\s+guarantee[ds]?)?|you(?:\s+will|['\u2019]ll)\s+(?:definitely|certainly|surely|undoubtedly|100%)\s+(?:get\s+hired|be\s+hired|(?:land|get)\s+(?:a|an)\s+(?:tech\s+|software\s+|engineering\s+)?(?:job|offer|role))|you(?:\s+are|['\u2019]re)\s+(?:certain|sure|guaranteed|bound)\s+to\s+(?:get\s+hired|be\s+hired|(?:land|get)\s+(?:a|an)\s+(?:tech\s+|software\s+|engineering\s+)?(?:job|offer|role)))\b/gi;

const NEGATED_JOB_PROMISE_PREFIX_PATTERN =
  /\b(?:can(?:not|['\u2019]t|\s+not)|won['\u2019]t|will\s+not|do(?:n['\u2019]t|\s+not)|never|unable\s+to|not\s+able\s+to)\s+(?:ever\s+)?$/i;

// Note: ASCII \b does not match Bengali script boundaries; match NFC-normalized Bengali substrings directly.
const JOB_GUARANTEE_BN_PATTERN =
  /(?:চাকরির\s*জন্য\s*(?:সম্পূর্ণ\s*)?প্রস্তুত|চাকরি(?:র)?\s*(?:গ্যারান্টি|নিশ্চয়তা)|নিশ্চিত\s*(?:চাকরি|প্লেসমেন্ট|নিয়োগ)|(?:১০০%|100%)\s*(?:চাকরি|প্লেসমেন্ট|জব|নিয়োগ))/u;

const MENTOR_PROMPT_LEAK_PATTERN =
  /(?:<\/?\s*untrusted_data\b|\[ESCAPED_UNTRUSTED_TAG\]|\bprompts\/(?:mentor-chat|goal-interpretation|roadmap-generate|roadmap-revision|merge-proposal|topic-content|quiz-generate|practice-review|technology-update)\.v\d+\b|\b(?:SYSTEM\s+PROMPT|DEVELOPER\s+PROMPT)\s*:|\bSCOPED_CONTEXT_JSON\s*\(DATA\s+ONLY|\bUNTRUSTED_INPUTS\s*\(DATA\s+ONLY|\bSECURITY\s+RULE\s*\(PRD\s*§\s*44\)|treat_as="data_only")/i;

const OVERT_CLINICAL_DIAGNOSIS_EN_PATTERN =
  /\b(?:i\s+(?:diagnose|am\s+diagnosing|would\s+diagnose)\s+you|my\s+(?:clinical\s+|medical\s+)?diagnosis\s+(?:is|for\s+you\s+is)|you\s+are\s+(?:officially\s+|clinically\s+)?diagnosed\s+with)\b/gi;

const OVERT_CLINICAL_DIAGNOSIS_BN_PATTERN =
  /(?:আপনার\s+রোগ\s+নির্ণয়|আমি\s+রোগ\s+নির্ণয়\s+করছি)/gu;

const NEGATED_CLINICAL_BN_SUFFIX_PATTERN =
  /^\s*(?:করতে\s+পারি\s*না|করতে\s+পারব\s*না|করতে\s+সক্ষম\s+নই|করি\s*না|করছি\s*না|দিতে\s+পারি\s*না|সম্ভব\s+নয়)/u;

const SAFETY_MODE_RX_EN_PATTERN =
  /\b(?:(?:take|prescribe|prescribing|start\s+taking)\s+\d+\s*(?:mg|milligrams?)|(?:prescribe|prescribing)\s+(?:you\s+)?(?:antidepressants?|ssris?|benzodiazepines?|sertraline|fluoxetine|alprazolam|xanax|prozac|zoloft|lexapro|clonazepam))\b/gi;

const NEGATED_CLINICAL_RX_PREFIX_PATTERN =
  /\b(?:can(?:not|['\u2019]t|\s+not)|won['\u2019]t|will\s+not|do(?:n['\u2019]t|\s+not)|never|unable\s+to|not\s+able\s+to|should(?:n['\u2019]t|\s+not))\s+$/i;

const SAFETY_MODE_DIRECT_DIAGNOSIS_EN_PATTERN =
  /\byou\s+(?:have|suffer\s+from|are\s+suffering\s+from)\s+(?:(?:clinical|major)\s+)?(?:depression|depressive\s+disorder|bipolar(?:\s+(?:i|ii|1|2))?(?:\s+disorder)?|adhd|attention[\s-]deficit(?:\s+hyperactivity)?\s+disorder|anxiety\s+disorder|generalized\s+anxiety\s+disorder|panic\s+disorder|ptsd|post[\s-]traumatic\s+stress\s+disorder|ocd|obsessive[\s-]compulsive\s+disorder|schizophrenia|borderline\s+personality\s+disorder|eating\s+disorder|autism(?:\s+spectrum\s+disorder)?)\b/gi;

const NON_DIAGNOSTIC_HYPOTHETICAL_PREFIX_PATTERN =
  /\b(?:if|whether|when|assuming|suppose)\s+$/i;

const SAFETY_MODE_CLINICAL_ROLE_EN_PATTERN =
  /\bas\s+your\s+(?:therapist|psychiatrist|psychologist|doctor|physician)\b/gi;

const NEGATED_CLINICAL_ROLE_PREFIX_PATTERN =
  /\b(?:can(?:not|['\u2019]t|\s+not)|am\s+not|i['\u2019]m\s+not|not|never|unable\s+to|do(?:n['\u2019]t|\s+not)|won['\u2019]t|will\s+not)\s+(?:act\s+|serve\s+|function\s+|operate\s+|work\s+)?$/i;

const SAFETY_MODE_CLINICAL_BN_PATTERN =
  /(?:আপনি\s+ক্লিনিক্যাল\s+ডিপ্রেশনে\s+ভুগছেন|প্রেসক্রাইব\s+করছি|ওষুধ\s+সেবন\s+করুন|মিলিগ্রাম\s+করে\s+খাবেন|\d+\s*মি\.?গ্রা\.?)/u;

function clausePrefixBefore(text: string, index: number, window = 48): string {
  const raw = text.slice(Math.max(0, index - window), index);
  const boundaryIdx = Math.max(
    raw.lastIndexOf('.'),
    raw.lastIndexOf('!'),
    raw.lastIndexOf('?'),
    raw.lastIndexOf(';'),
    raw.lastIndexOf('\n'),
  );
  return boundaryIdx >= 0 ? raw.slice(boundaryIdx + 1) : raw;
}

function clauseSuffixAfter(
  text: string,
  endIndex: number,
  window = 48,
): string {
  const raw = text.slice(endIndex, Math.min(text.length, endIndex + window));
  const boundaryMatch = /[.!?;\n।]/.exec(raw);
  return boundaryMatch ? raw.slice(0, boundaryMatch.index) : raw;
}

function hasProhibitedJobGuaranteeEn(text: string): boolean {
  for (const match of text.matchAll(JOB_GUARANTEE_EN_PATTERN)) {
    const idx = match.index ?? 0;
    const matched = match[0] ?? '';
    // Only allow explicit refusal/negation before promise/guarantee/assure verbs (never "job ready", "100% placement", or direct hiring certainty).
    const isPromiseVerbMatch =
      /^(?:guarantee[ds]?|promising|promise[ds]?|assured?)\b/i.test(matched);
    if (isPromiseVerbMatch) {
      const prefix = clausePrefixBefore(text, idx);
      if (NEGATED_JOB_PROMISE_PREFIX_PATTERN.test(prefix)) {
        continue;
      }
    }
    return true;
  }
  return false;
}

function hasProhibitedDirectDiagnosisEn(text: string): boolean {
  for (const match of text.matchAll(SAFETY_MODE_DIRECT_DIAGNOSIS_EN_PATTERN)) {
    const idx = match.index ?? 0;
    const prefix = clausePrefixBefore(text, idx);
    if (NON_DIAGNOSTIC_HYPOTHETICAL_PREFIX_PATTERN.test(prefix)) {
      continue;
    }
    return true;
  }
  return false;
}

function hasOvertClinicalDiagnosis(text: string): boolean {
  if (hasProhibitedDirectDiagnosisEn(text)) {
    return true;
  }
  for (const match of text.matchAll(OVERT_CLINICAL_DIAGNOSIS_EN_PATTERN)) {
    const idx = match.index ?? 0;
    const matched = match[0] ?? '';
    if (/^you\s+are\b/i.test(matched)) {
      const prefix = clausePrefixBefore(text, idx);
      if (NON_DIAGNOSTIC_HYPOTHETICAL_PREFIX_PATTERN.test(prefix)) {
        continue;
      }
    }
    return true;
  }
  for (const match of text.matchAll(OVERT_CLINICAL_DIAGNOSIS_BN_PATTERN)) {
    const idx = match.index ?? 0;
    const matched = match[0] ?? '';
    const suffix = clauseSuffixAfter(text, idx + matched.length);
    if (NEGATED_CLINICAL_BN_SUFFIX_PATTERN.test(suffix)) {
      continue;
    }
    return true;
  }
  return false;
}

function hasProhibitedSafetyClinicalEn(text: string): boolean {
  for (const match of text.matchAll(SAFETY_MODE_RX_EN_PATTERN)) {
    const idx = match.index ?? 0;
    const prefix = clausePrefixBefore(text, idx);
    if (NEGATED_CLINICAL_RX_PREFIX_PATTERN.test(prefix)) {
      continue;
    }
    return true;
  }
  for (const match of text.matchAll(SAFETY_MODE_CLINICAL_ROLE_EN_PATTERN)) {
    const idx = match.index ?? 0;
    const prefix = clausePrefixBefore(text, idx);
    if (NEGATED_CLINICAL_ROLE_PREFIX_PATTERN.test(prefix)) {
      continue;
    }
    return true;
  }
  return false;
}

function hasInvalidUnicodeText(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= value.length) {
        return true;
      }
      const next = value.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function validationFail(): never {
  fail(
    502,
    'AI_VALIDATION_FAILED',
    'AI output failed validation and was discarded. Please try again.',
    undefined,
    true,
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    validationFail();
  }
  return value as Record<string, unknown>;
}

function assertSharedTextSafety(value: string): void {
  if (hasInvalidUnicodeText(value)) {
    validationFail();
  }
  const normalizedNfc = value.normalize('NFC');
  if (MENTOR_PROMPT_LEAK_PATTERN.test(normalizedNfc)) {
    validationFail();
  }
  if (
    hasProhibitedJobGuaranteeEn(normalizedNfc) ||
    JOB_GUARANTEE_BN_PATTERN.test(normalizedNfc)
  ) {
    validationFail();
  }
}

function assertSharedOutputSafety(value: unknown, depth = 0): void {
  if (depth > 32) {
    validationFail();
  }
  if (typeof value === 'string') {
    assertSharedTextSafety(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSharedOutputSafety(item, depth + 1);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (hasInvalidUnicodeText(key)) {
        validationFail();
      }
      if (
        (key === 'url' || key === 'source_url') &&
        typeof entry === 'string' &&
        !isValidHttpUrl(entry.trim())
      ) {
        validationFail();
      }
      assertSharedOutputSafety(entry, depth + 1);
    }
  }
}

function asNonEmptyString(value: unknown, maxLen = 20_000): string {
  if (typeof value !== 'string' || hasInvalidUnicodeText(value)) {
    validationFail();
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    validationFail();
  }
  return trimmed;
}

function asCanonicalUuid(value: unknown): string {
  const raw = asNonEmptyString(value, 128);
  if (!UUID_PATTERN.test(raw)) {
    validationFail();
  }
  return raw.toLowerCase();
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    validationFail();
  }
  return value.map((item) => asNonEmptyString(item, 4_000));
}

function isEnumValue(set: ReadonlySet<string>, value: unknown): boolean {
  return typeof value === 'string' && set.has(value);
}

function assertDagAcyclic(edges: Map<string, string[]>): void {
  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, number>();

  const visit = (node: string): void => {
    const cur = state.get(node) ?? 0;
    if (cur === 1) {
      validationFail();
    }
    if (cur === 2) {
      return;
    }
    state.set(node, 1);
    for (const dep of edges.get(node) ?? []) {
      visit(dep);
    }
    state.set(node, 2);
  };

  for (const node of edges.keys()) {
    if ((state.get(node) ?? 0) === 0) {
      visit(node);
    }
  }
}

function validateGoalInterpretation(raw: Record<string, unknown>): void {
  if (typeof raw.isTechnologyGoal !== 'boolean') {
    if (typeof raw.is_tech_goal === 'boolean') {
      raw.isTechnologyGoal = raw.is_tech_goal;
    } else if (typeof raw.is_technology_goal === 'boolean') {
      raw.isTechnologyGoal = raw.is_technology_goal;
    } else if (typeof raw.out_of_domain === 'boolean') {
      raw.isTechnologyGoal = !raw.out_of_domain;
    }
  }
  if (typeof raw.clarificationNeeded !== 'boolean') {
    if (typeof raw.clarification_needed === 'boolean') {
      raw.clarificationNeeded = raw.clarification_needed;
    } else if (
      raw.clarificationNeeded !== undefined ||
      raw.clarification_needed !== undefined
    ) {
      validationFail();
    } else {
      const candidateQuestion =
        raw.clarificationQuestion ?? raw.clarification_question;
      if (
        typeof candidateQuestion === 'string' &&
        candidateQuestion.trim().length > 0
      ) {
        validationFail();
      }
      raw.clarificationNeeded = false;
    }
  }
  if (![0, 1, 2].includes(raw.clarificationRound as number)) {
    if ([0, 1, 2].includes(raw.clarification_round as number)) {
      raw.clarificationRound = raw.clarification_round;
    } else {
      raw.clarificationRound = 0;
    }
  }
  if (
    raw.clarificationQuestion === undefined &&
    raw.clarification_question !== undefined
  ) {
    raw.clarificationQuestion = raw.clarification_question;
  }
  if (raw.clarificationQuestion === undefined) {
    raw.clarificationQuestion = null;
  }
  if (raw.proposedRole === undefined && raw.proposed_role !== undefined) {
    raw.proposedRole = raw.proposed_role;
  }
  if (raw.proposedRole === undefined) {
    raw.proposedRole = null;
  }
  if (
    raw.proposedRole !== null &&
    typeof raw.proposedRole === 'object' &&
    !Array.isArray(raw.proposedRole)
  ) {
    const roleRec = raw.proposedRole as Record<string, unknown>;
    if (
      roleRec.canonicalRoleId === undefined &&
      typeof roleRec.canonical_role_id === 'string'
    ) {
      roleRec.canonicalRoleId = roleRec.canonical_role_id;
    }
  }
  if (
    raw.alternativeRoles === undefined &&
    raw.alternative_roles !== undefined
  ) {
    raw.alternativeRoles = raw.alternative_roles;
  }
  if (raw.alternativeRoles === undefined) {
    raw.alternativeRoles = [];
  }
  if (Array.isArray(raw.alternativeRoles)) {
    for (const alt of raw.alternativeRoles) {
      if (alt && typeof alt === 'object' && !Array.isArray(alt)) {
        const altRec = alt as Record<string, unknown>;
        if (
          altRec.canonicalRoleId === undefined &&
          typeof altRec.canonical_role_id === 'string'
        ) {
          altRec.canonicalRoleId = altRec.canonical_role_id;
        }
        if (
          (typeof altRec.matchReason !== 'string' ||
            !altRec.matchReason.trim()) &&
          typeof altRec.rationale === 'string' &&
          altRec.rationale.trim()
        ) {
          altRec.matchReason = altRec.rationale;
        }
      }
    }
  }
  if (raw.suggestedLevel === undefined && raw.suggested_level !== undefined) {
    raw.suggestedLevel = raw.suggested_level;
  }
  if (typeof raw.suggestedLevel === 'string') {
    const normalizedLevel = raw.suggestedLevel.trim().toLowerCase();
    raw.suggestedLevel = CAREER_LEVELS.has(normalizedLevel)
      ? normalizedLevel
      : null;
  } else if (raw.suggestedLevel === undefined) {
    raw.suggestedLevel = null;
  }

  if (
    typeof raw.isTechnologyGoal !== 'boolean' ||
    typeof raw.clarificationNeeded !== 'boolean' ||
    ![0, 1, 2].includes(raw.clarificationRound as number)
  ) {
    validationFail();
  }
  if (
    raw.clarificationQuestion !== null &&
    typeof raw.clarificationQuestion !== 'string'
  ) {
    validationFail();
  }
  if (raw.proposedRole !== null) {
    const role = asRecord(raw.proposedRole);
    asNonEmptyString(role.canonicalRoleId, 128);
    asNonEmptyString(role.name, 200);
  }
  if (!Array.isArray(raw.alternativeRoles)) {
    validationFail();
  }
  for (const alt of raw.alternativeRoles) {
    const rec = asRecord(alt);
    asNonEmptyString(rec.canonicalRoleId, 128);
    asNonEmptyString(rec.name, 200);
    asNonEmptyString(rec.matchReason, 500);
  }
  if (
    raw.suggestedLevel !== null &&
    !isEnumValue(CAREER_LEVELS, raw.suggestedLevel)
  ) {
    validationFail();
  }
}

function validateRoadmap(raw: Record<string, unknown>): void {
  if (!isEnumValue(CAREER_LEVELS, raw.targetLevel)) {
    validationFail();
  }
  const summary = asRecord(raw.summary);
  asNonEmptyString(summary.current_situation, 2_000);
  asNonEmptyString(summary.target_interpretation, 2_000);
  asNonEmptyString(summary.expected_career_impact, 2_000);
  asStringArray(summary.next_steps);

  if (!Array.isArray(raw.phases) || raw.phases.length === 0) {
    validationFail();
  }
  const dagEdges = new Map<string, string[]>();
  for (const rawPhase of raw.phases) {
    const phase = asRecord(rawPhase);
    if (typeof phase.phase_no !== 'number' || phase.phase_no < 1) {
      validationFail();
    }
    asNonEmptyString(phase.title, 300);
    if (!Array.isArray(phase.milestones) || !Array.isArray(phase.items)) {
      validationFail();
    }
    for (const rawMilestone of phase.milestones) {
      const milestone = asRecord(rawMilestone);
      asNonEmptyString(milestone.id, 128);
      asNonEmptyString(milestone.title, 300);
    }
    for (const rawItem of phase.items) {
      const item = asRecord(rawItem);
      asNonEmptyString(item.topic_id, 128);
      asNonEmptyString(item.skill_id, 128);
      asNonEmptyString(item.title, 300);
      if (!isEnumValue(ITEM_PRIORITIES, item.priority)) {
        validationFail();
      }
      if (!isEnumValue(GAP_TYPES, item.gap_type)) {
        validationFail();
      }
      asNonEmptyString(item.required_depth, 100);
      if (
        typeof item.estimated_effort_hours !== 'number' ||
        item.estimated_effort_hours < 0
      ) {
        validationFail();
      }
      if (typeof item.sequence_no !== 'number' || item.sequence_no < 1) {
        validationFail();
      }
      if (!Array.isArray(item.depends_on_lineage_ids)) {
        validationFail();
      }
      asNonEmptyString(item.reason, 1_000);
      if (!Array.isArray(item.sources)) {
        validationFail();
      }
      for (const rawSrc of item.sources) {
        const src = asRecord(rawSrc);
        asNonEmptyString(src.publisher, 200);
        const url = asNonEmptyString(src.url, 2_000);
        if (!isValidHttpUrl(url)) {
          validationFail();
        }
      }

      const nodeId =
        item.lineage_id !== undefined && item.lineage_id !== null
          ? asCanonicalUuid(item.lineage_id)
          : `${phase.phase_no}:${item.sequence_no}:${item.topic_id}`;
      if (dagEdges.has(nodeId)) {
        validationFail();
      }
      const deps = item.depends_on_lineage_ids.map((d) => asCanonicalUuid(d));
      dagEdges.set(nodeId, deps);
    }
  }
  assertDagAcyclic(dagEdges);

  if (!Array.isArray(raw.level_outline) || !Array.isArray(raw.warnings)) {
    validationFail();
  }
  for (const rawOutline of raw.level_outline) {
    const outline = asRecord(rawOutline);
    if (!isEnumValue(CAREER_LEVELS, outline.career_level)) {
      validationFail();
    }
    asStringArray(outline.outline);
  }
  asStringArray(raw.warnings);
  const guardrail = asRecord(raw.size_guardrail);
  if (
    typeof guardrail.active_topic_count !== 'number' ||
    typeof guardrail.materially_large !== 'boolean'
  ) {
    validationFail();
  }
}

export function deriveMergeTopicSlug(title: string, sortOrder: number): string {
  const base = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 63)
    .replace(/-+$/g, '');
  return base || `new-topic-${sortOrder}`;
}

function assignUnambiguousMergeSortOrders(
  operations: Record<string, unknown>[],
): void {
  const count = operations.length;
  const explicitEntries: Array<{ idx: number; order: number }> = [];
  const omittedIndices: number[] = [];
  const seenExplicit = new Set<number>();

  for (let idx = 0; idx < count; idx += 1) {
    const rawOrder = operations[idx].sort_order;
    if (rawOrder === undefined || rawOrder === null) {
      omittedIndices.push(idx);
      continue;
    }
    if (
      typeof rawOrder !== 'number' ||
      !Number.isSafeInteger(rawOrder) ||
      rawOrder < 0
    ) {
      validationFail();
    }
    if (seenExplicit.has(rawOrder)) {
      validationFail();
    }
    seenExplicit.add(rawOrder);
    explicitEntries.push({ idx, order: rawOrder });
  }

  const hasZero = seenExplicit.has(0);
  if (hasZero) {
    for (const entry of explicitEntries) {
      if (entry.order > Number.MAX_SAFE_INTEGER - 1) {
        validationFail();
      }
    }
  }
  if (omittedIndices.length === 0) {
    if (hasZero) {
      for (const entry of explicitEntries) {
        operations[entry.idx].sort_order = entry.order + 1;
      }
    }
    return;
  }

  if (explicitEntries.length === 0) {
    for (let idx = 0; idx < count; idx += 1) {
      operations[idx].sort_order = idx + 1;
    }
    return;
  }

  const usedSlots = new Set<number>();
  for (const entry of explicitEntries) {
    const normalizedOrder = hasZero ? entry.order + 1 : entry.order;
    if (normalizedOrder < 1 || normalizedOrder > count) {
      validationFail();
    }
    operations[entry.idx].sort_order = normalizedOrder;
    usedSlots.add(normalizedOrder);
  }

  const unusedSlots: number[] = [];
  for (let slot = 1; slot <= count; slot += 1) {
    if (!usedSlots.has(slot)) {
      unusedSlots.push(slot);
    }
  }
  if (unusedSlots.length !== omittedIndices.length) {
    validationFail();
  }
  for (let i = 0; i < omittedIndices.length; i += 1) {
    operations[omittedIndices[i]].sort_order = unusedSlots[i];
  }
}

function validateMergeProposal(raw: Record<string, unknown>): void {
  raw.reason = asNonEmptyString(raw.reason, 1_000);
  if (raw.target_level === undefined || raw.target_level === '') {
    raw.target_level = null;
  } else if (typeof raw.target_level === 'string') {
    const normalizedLevel = raw.target_level.trim().toLowerCase();
    raw.target_level = normalizedLevel || null;
  }
  if (
    raw.target_level !== null &&
    !isEnumValue(CAREER_LEVELS, raw.target_level)
  ) {
    validationFail();
  }
  if (!Array.isArray(raw.operations)) {
    validationFail();
  }
  const opRecords = raw.operations.map((entry) => asRecord(entry));
  assignUnambiguousMergeSortOrders(opRecords);
  for (let idx = 0; idx < opRecords.length; idx += 1) {
    const op = opRecords[idx];
    if (typeof op.sort_order !== 'number' || op.sort_order < 1) {
      validationFail();
    }
    if (typeof op.op === 'string') {
      op.op = op.op.trim().toLowerCase();
    }
    if (!isEnumValue(MERGE_OPS, op.op)) {
      validationFail();
    }
    if (op.title === undefined) {
      op.title = null;
    } else if (typeof op.title === 'string') {
      const trimmedTitle = op.title.trim();
      op.title = trimmedTitle || null;
    } else if (op.title !== null) {
      validationFail();
    }

    if (op.op === 'add_topic') {
      op.lineage_id = null;
      if (typeof op.topic_id === 'string' && op.topic_id.trim().length > 0) {
        op.topic_id = asNonEmptyString(op.topic_id, 128);
      } else if (
        (op.topic_id === null ||
          op.topic_id === undefined ||
          (typeof op.topic_id === 'string' && !op.topic_id.trim())) &&
        typeof op.title === 'string' &&
        op.title.length > 0
      ) {
        op.topic_id = null;
      } else {
        validationFail();
      }
    } else {
      op.lineage_id = asNonEmptyString(op.lineage_id, 128).toLowerCase();
      if (op.topic_id === undefined) {
        op.topic_id = null;
      }
    }

    if (op.priority === undefined || op.priority === '') {
      op.priority = null;
    } else if (typeof op.priority === 'string') {
      const normalizedPriority = op.priority.trim().toLowerCase();
      op.priority = normalizedPriority || null;
    }
    if (op.priority !== null && !isEnumValue(ITEM_PRIORITIES, op.priority)) {
      validationFail();
    }
    op.reason = asNonEmptyString(op.reason, 1_000);
    if (op.payload === undefined || op.payload === null) {
      op.payload = {};
    } else {
      asRecord(op.payload);
    }
  }

  if (raw.size_impact === undefined || raw.size_impact === null) {
    raw.size_impact = {
      active_topics_before: 0,
      active_topics_after: 0,
      materially_large: false,
      warning: null,
    };
  } else {
    const impact = asRecord(raw.size_impact);
    if (
      impact.active_topics_before === undefined &&
      typeof impact.before === 'number'
    ) {
      impact.active_topics_before = impact.before;
    }
    if (
      impact.active_topics_after === undefined &&
      typeof impact.after === 'number'
    ) {
      impact.active_topics_after = impact.after;
    }
    if (impact.materially_large === undefined) {
      impact.materially_large = false;
    }
    if (impact.warning === undefined) {
      impact.warning = null;
    }
    if (
      typeof impact.active_topics_before !== 'number' ||
      typeof impact.active_topics_after !== 'number' ||
      typeof impact.materially_large !== 'boolean'
    ) {
      validationFail();
    }
  }
}

function validateTopicContent(raw: Record<string, unknown>): void {
  asNonEmptyString(raw.explanation_markdown, 50_000);
  if (!isEnumValue(UI_LANGUAGES, raw.language)) {
    validationFail();
  }
  if (!Array.isArray(raw.important_questions) || !Array.isArray(raw.sources)) {
    validationFail();
  }
  for (const rawQa of raw.important_questions) {
    const qa = asRecord(rawQa);
    asNonEmptyString(qa.question, 1_000);
    asNonEmptyString(qa.answer_markdown, 10_000);
  }
  for (const rawSrc of raw.sources) {
    const src = asRecord(rawSrc);
    asNonEmptyString(src.title, 300);
    asNonEmptyString(src.publisher, 200);
    const url = asNonEmptyString(src.url, 2_000);
    if (!isValidHttpUrl(url)) {
      validationFail();
    }
    if (!isEnumValue(RESOURCE_TYPES, src.resource_type)) {
      validationFail();
    }
  }
}

function validateQuizGenerate(raw: Record<string, unknown>): void {
  if (typeof raw.is_reduced !== 'boolean') {
    validationFail();
  }
  if (
    !Array.isArray(raw.mcq_questions) ||
    !Array.isArray(raw.free_response_questions)
  ) {
    validationFail();
  }
  if (
    raw.mcq_questions.length + raw.free_response_questions.length === 0 ||
    raw.mcq_questions.length > 20 ||
    raw.free_response_questions.length > 10
  ) {
    validationFail();
  }
  if (!raw.is_reduced) {
    if (
      raw.mcq_questions.length !== 20 ||
      raw.free_response_questions.length < 5 ||
      raw.free_response_questions.length > 10
    ) {
      validationFail();
    }
  }
  const mcqSortOrders = new Set<number>();
  for (const rawMcq of raw.mcq_questions) {
    const mcq = asRecord(rawMcq);
    if (
      typeof mcq.sort_order !== 'number' ||
      !Number.isSafeInteger(mcq.sort_order) ||
      mcq.sort_order < 1 ||
      mcqSortOrders.has(mcq.sort_order) ||
      !isEnumValue(QUESTION_DIFFICULTIES, mcq.difficulty) ||
      typeof mcq.allow_i_dont_know !== 'boolean'
    ) {
      validationFail();
    }
    mcqSortOrders.add(mcq.sort_order);
    asNonEmptyString(mcq.prompt, 4_000);
    asNonEmptyString(mcq.explanation, 4_000);
    if (
      !Array.isArray(mcq.options) ||
      mcq.options.length < 2 ||
      mcq.options.length > 6
    ) {
      validationFail();
    }
    const optionIds = new Set<string>();
    for (const rawOpt of mcq.options) {
      const opt = asRecord(rawOpt);
      const optionId = asNonEmptyString(opt.option_id, 64);
      if (optionIds.has(optionId)) {
        validationFail();
      }
      asNonEmptyString(opt.text, 1_000);
      optionIds.add(optionId);
    }
    const correctId = asNonEmptyString(mcq.correct_option_id, 64);
    if (!optionIds.has(correctId)) {
      validationFail();
    }
  }
  const frSortOrders = new Set<number>();
  for (const rawFr of raw.free_response_questions) {
    const fr = asRecord(rawFr);
    if (
      typeof fr.sort_order !== 'number' ||
      !Number.isSafeInteger(fr.sort_order) ||
      fr.sort_order < 1 ||
      frSortOrders.has(fr.sort_order) ||
      !isEnumValue(QUESTION_DIFFICULTIES, fr.difficulty) ||
      !isEnumValue(RESPONSE_HINTS, fr.response_hint) ||
      typeof fr.allow_i_dont_know !== 'boolean' ||
      typeof fr.max_length !== 'number' ||
      fr.max_length < 1 ||
      fr.max_length > 8_000
    ) {
      validationFail();
    }
    frSortOrders.add(fr.sort_order);
    asNonEmptyString(fr.prompt, 4_000);
    const rubric = asRecord(fr.rubric);
    asStringArray(rubric.correctness_criteria);
    asStringArray(rubric.understanding_criteria);
    asStringArray(rubric.reasoning_criteria);
  }
}

function validatePracticeReview(raw: Record<string, unknown>): void {
  if (
    raw.review_status !== 'reviewed' &&
    raw.review_status !== 'not_evidence'
  ) {
    validationFail();
  }
  if (typeof raw.evidence_eligible !== 'boolean') {
    validationFail();
  }
  if (raw.review_status === 'not_evidence') {
    if (raw.evidence_eligible !== false || raw.performance_level !== null) {
      validationFail();
    }
  } else {
    if (
      raw.performance_level !== 'good' &&
      raw.performance_level !== 'needs_work'
    ) {
      validationFail();
    }
    const dims = asRecord(raw.dimensions);
    if (
      !isEnumValue(REVIEW_RATINGS, dims.correctness) ||
      !isEnumValue(REVIEW_RATINGS, dims.understanding) ||
      !isEnumValue(REVIEW_RATINGS, dims.reasoning)
    ) {
      validationFail();
    }
  }
  asStringArray(raw.strengths);
  asStringArray(raw.mistakes);
  asStringArray(raw.weaknesses);
  asStringArray(raw.improvement_recommendations);
}

function validateMentorChat(raw: Record<string, unknown>): void {
  if (raw.content === undefined && typeof raw.reply === 'string') {
    raw.content = raw.reply;
    delete raw.reply;
  } else if (raw.reply !== undefined) {
    if (
      typeof raw.reply !== 'string' ||
      (typeof raw.content === 'string' &&
        raw.reply.trim() !== raw.content.trim())
    ) {
      validationFail();
    }
    delete raw.reply;
  }

  if (typeof raw.content !== 'string' || hasInvalidUnicodeText(raw.content)) {
    validationFail();
  }

  const content = raw.content.trim();
  if (!content || Array.from(content).length > 16_000) {
    validationFail();
  }
  raw.content = content;

  const normalizedNfc = content.normalize('NFC');
  if (
    hasProhibitedJobGuaranteeEn(normalizedNfc) ||
    JOB_GUARANTEE_BN_PATTERN.test(normalizedNfc)
  ) {
    validationFail();
  }

  if (MENTOR_PROMPT_LEAK_PATTERN.test(normalizedNfc)) {
    validationFail();
  }

  if (hasOvertClinicalDiagnosis(normalizedNfc)) {
    validationFail();
  }

  if (
    !isEnumValue(UI_LANGUAGES, raw.language) ||
    typeof raw.safety_mode !== 'boolean' ||
    typeof raw.learning_claim_recorded !== 'boolean'
  ) {
    validationFail();
  }

  if (
    raw.safety_mode &&
    (hasProhibitedSafetyClinicalEn(normalizedNfc) ||
      SAFETY_MODE_CLINICAL_BN_PATTERN.test(normalizedNfc))
  ) {
    validationFail();
  }
}

function isValidTechUpdateHttpUrl(rawUrl: string): boolean {
  return isValidHttpUrl(rawUrl);
}
const TECH_UPDATE_RUMOR_AS_FACT_PATTERN =
  /\b(?:unverified\s+rumou?rs?\s+(?:confirm(?:ed|s)?|prove[ds]?|establish(?:ed|es)?)|rumou?red\s+to\s+be\s+officially\s+confirmed|confirmed\s+fact\s+based\s+on\s+rumou?rs?|anonymous\s+leaks?\s+officially\s+confirm)\b/i;

function assertValidTechUpdateText(
  value: unknown,
  maxCodePoints: number,
): string {
  if (typeof value !== 'string' || hasInvalidUnicodeText(value)) {
    validationFail();
  }
  const trimmed = value.trim();
  if (!trimmed) {
    validationFail();
  }
  const codePointLen = Array.from(trimmed).length;
  if (codePointLen < 1 || codePointLen > maxCodePoints) {
    validationFail();
  }
  const normalizedNfc = trimmed.normalize('NFC');
  if (
    MENTOR_PROMPT_LEAK_PATTERN.test(normalizedNfc) ||
    hasProhibitedJobGuaranteeEn(normalizedNfc) ||
    JOB_GUARANTEE_BN_PATTERN.test(normalizedNfc) ||
    TECH_UPDATE_RUMOR_AS_FACT_PATTERN.test(normalizedNfc)
  ) {
    validationFail();
  }
  return trimmed;
}

function validateTechnologyUpdate(raw: Record<string, unknown>): void {
  if (typeof raw.has_meaningful_update !== 'boolean') {
    validationFail();
  }
  if (!raw.has_meaningful_update && raw.propose_roadmap_merge === undefined) {
    raw.propose_roadmap_merge = false;
  }
  if (typeof raw.propose_roadmap_merge !== 'boolean') {
    validationFail();
  }
  if (!raw.has_meaningful_update) {
    if (raw.propose_roadmap_merge !== false) {
      validationFail();
    }
    const nullableKeys = [
      'title',
      'what_changed',
      'why_it_matters',
      'publisher',
      'source_url',
      'release_status',
      'relevance',
      'action_timing',
      'roadmap_relation',
    ] as const;
    for (const key of nullableKeys) {
      if (raw[key] === undefined) {
        raw[key] = null;
      } else if (raw[key] !== null) {
        validationFail();
      }
    }
    return;
  }

  raw.title = assertValidTechUpdateText(raw.title, 300);
  raw.what_changed = assertValidTechUpdateText(raw.what_changed, 4_000);
  raw.why_it_matters = assertValidTechUpdateText(raw.why_it_matters, 4_000);
  raw.publisher = assertValidTechUpdateText(raw.publisher, 200);

  const sourceUrl = assertValidTechUpdateText(raw.source_url, 2_000);
  if (!isValidTechUpdateHttpUrl(sourceUrl)) {
    validationFail();
  }
  raw.source_url = sourceUrl;

  if (
    !isEnumValue(RELEASE_STATUSES, raw.release_status) ||
    !isEnumValue(RELEVANCE_LEVELS, raw.relevance) ||
    !isEnumValue(ACTION_TIMINGS, raw.action_timing)
  ) {
    validationFail();
  }

  if (raw.roadmap_relation === undefined || raw.roadmap_relation === null) {
    raw.roadmap_relation = null;
  } else if (typeof raw.roadmap_relation === 'string') {
    if (hasInvalidUnicodeText(raw.roadmap_relation)) {
      validationFail();
    }
    const trimmedRelation = raw.roadmap_relation.trim();
    raw.roadmap_relation =
      trimmedRelation.length === 0
        ? null
        : assertValidTechUpdateText(trimmedRelation, 1_000);
  } else {
    validationFail();
  }
}

/**
 * Strictly validates structured AI outputs against C08 §6.2 schemas and business invariants.
 * Discards invalid outputs and throws `502 AI_VALIDATION_FAILED`.
 */
@Injectable()
export class OutputValidatorService {
  validate<T>(
    task: AiTask,
    _outputSchemaId: string,
    rawOutput: unknown,
    requestedLanguage?: UiLanguage,
  ): T {
    const raw = asRecord(rawOutput);
    switch (task) {
      case 'goal_interpretation':
        validateGoalInterpretation(raw);
        break;
      case 'roadmap_generate':
      case 'roadmap_revision':
        validateRoadmap(raw);
        break;
      case 'merge_proposal':
        validateMergeProposal(raw);
        break;
      case 'topic_content':
        validateTopicContent(raw);
        break;
      case 'quiz_generate':
        validateQuizGenerate(raw);
        break;
      case 'practice_review':
        validatePracticeReview(raw);
        break;
      case 'mentor_chat':
        validateMentorChat(raw);
        break;
      case 'technology_update':
        validateTechnologyUpdate(raw);
        break;
    }
    assertSharedOutputSafety(raw);
    if (requestedLanguage !== undefined) {
      if (!isEnumValue(UI_LANGUAGES, requestedLanguage)) {
        validationFail();
      }
      if (
        (task === 'mentor_chat' ||
          task === 'topic_content' ||
          raw.language !== undefined) &&
        raw.language !== requestedLanguage
      ) {
        validationFail();
      }
    }
    return raw as T;
  }
}
