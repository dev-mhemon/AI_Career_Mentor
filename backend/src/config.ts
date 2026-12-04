import { readAbuseConfiguration } from './auth/abuse-control/config.js';
import { trustedProxyCidrs } from './auth/client-ip.js';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Validates an email webhook or transport URL.
 * Requires https: for remote hosts; http: is accepted only for explicit loopback addresses.
 * Throws an Error if the URL is malformed, uses an unsupported protocol, or uses http: on a non-loopback host.
 */
export function validateEmailWebhookUrl(
  rawUrl: unknown,
  keyName = 'email transport URL',
): URL {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error(`Invalid ${keyName}: URL must be a non-empty string`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid ${keyName}: malformed URL`);
  }
  if (parsed.protocol === 'https:') {
    return parsed;
  }
  if (parsed.protocol === 'http:') {
    const hostname = parsed.hostname.toLowerCase();
    if (LOOPBACK_HOSTNAMES.has(hostname)) {
      return parsed;
    }
    throw new Error(
      `Invalid ${keyName}: non-loopback transport requires https: protocol`,
    );
  }
  throw new Error(
    `Invalid ${keyName}: protocol must be https: (or http: for loopback hosts)`,
  );
}

const EMAIL_LOCAL_PART =
  "[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*";
const EMAIL_DOMAIN_PART =
  '[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+';

/**
 * Matches a bare email address (e.g. user@example.com) or Resend-supported named sender
 * format (e.g. "Career Mentor <mentor@example.com>"), strictly validating local and domain parts.
 */
export const AUTH_EMAIL_FROM_PATTERN = new RegExp(
  `^(?:[^\\r\\n<>]*<${EMAIL_LOCAL_PART}@${EMAIL_DOMAIN_PART}>|${EMAIL_LOCAL_PART}@${EMAIL_DOMAIN_PART})$`,
);

/**
 * Validates AUTH_EMAIL_FROM sender address format for Resend.
 * Accepts bare email addresses and named sender addresses (Name <email@domain>).
 */
export function validateAuthEmailFrom(fromAddress: string): void {
  if (!AUTH_EMAIL_FROM_PATTERN.test(fromAddress)) {
    throw new Error(
      'AUTH_EMAIL_FROM must be an email address on a verified sender domain',
    );
  }
}

/**
 * Returns the first non-blank trimmed string across the given candidate keys, or `undefined`.
 */
export function resolveFirstNonBlankValue(
  lookup: (key: string) => unknown,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const raw = lookup(key);
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return undefined;
}

/**
 * Validates an optional Redis connection URL (`redis:` or `rediss:`), verifying percent-encoded
 * username/password credentials can be decoded cleanly to match `node-redis` startup behavior.
 */
export function validateOptionalRedisUrl(
  rawUrl: unknown,
  keyName: string,
): void {
  if (
    rawUrl === undefined ||
    rawUrl === null ||
    (typeof rawUrl === 'string' && rawUrl.trim() === '')
  ) {
    return;
  }
  if (typeof rawUrl !== 'string') {
    throw new Error(`Invalid ${keyName}`);
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      !['redis:', 'rediss:'].includes(parsed.protocol) ||
      !parsed.hostname ||
      !/^\/(0|[1-9][0-9]*)?$|^$/.test(parsed.pathname) ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error();
    }
    if (parsed.username) {
      decodeURIComponent(parsed.username);
    }
    if (parsed.password) {
      decodeURIComponent(parsed.password);
    }
  } catch {
    throw new Error(`Invalid ${keyName}`);
  }
}

/**
 * Parses and validates an optional positive integer environment override (1..2147483647).
 * Whitespace-only values (`"   "`) return `undefined` so callers fall back to defaults cleanly;
 * non-blank invalid strings throw `Invalid ${keyName}`.
 */
export function readOptionalPositiveInteger(
  rawValue: unknown,
  keyName: string,
): number | undefined {
  if (rawValue === undefined || rawValue === null) {
    return undefined;
  }
  if (typeof rawValue !== 'string' && typeof rawValue !== 'number') {
    throw new Error(`Invalid ${keyName}`);
  }
  const str = String(rawValue).trim();
  if (str === '') {
    return undefined;
  }
  const num = Number(str);
  if (
    !/^[1-9][0-9]*$/.test(str) ||
    !Number.isSafeInteger(num) ||
    num > 2_147_483_647
  ) {
    throw new Error(`Invalid ${keyName}`);
  }
  return num;
}

function validateOptionalEpoch(rawEpoch: unknown, keyName: string): void {
  if (rawEpoch === undefined) {
    return;
  }
  if (
    typeof rawEpoch !== 'string' ||
    !rawEpoch.trim() ||
    rawEpoch.trim().startsWith('replace_')
  ) {
    throw new Error(`Invalid ${keyName}`);
  }
}

export interface JobWorkerConfiguration {
  leaseSeconds: number;
  heartbeatSeconds: number;
  maxAttempts: number;
  maxAgeSeconds: number;
  reaperIntervalSeconds: number;
  pollIntervalMs: number;
  retryAfterSeconds: number;
}

export type AiExecutionModeConfig =
  'real_user' | 'synthetic' | 'synthetic_live';

export const DEFAULT_SYNTHETIC_LIVE_EMAIL_DOMAINS: readonly string[] = [
  'synthetic.local',
  'synthetic.invalid',
];

const RESERVED_SYNTHETIC_DOMAIN_SUFFIXES = [
  '.local',
  '.invalid',
  '.test',
  '.example',
] as const;

const DISALLOWED_PLACEHOLDER_IDENTITY_DOMAINS: ReadonlySet<string> = new Set([
  'phone.invalid',
  'synthetic.mentor',
]);

const ALLOWED_SYNTHETIC_LIVE_NODE_ENVS: ReadonlySet<string> = new Set([
  'development',
  'test',
  'staging',
]);

const PRODUCTION_ENV_ALIAS_PATTERN = /^(?:prod|production|live)$/i;

const PRODUCTION_ENV_KEYS = [
  'NODE_ENV',
  'APP_ENV',
  'VERCEL_ENV',
  'DEPLOY_ENV',
  'ENVIRONMENT',
] as const;

const SYNTHETIC_DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

const SYNTHETIC_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AiGatewayConfiguration {
  quotaCacheTtlMs: number;
  executionMode: AiExecutionModeConfig;
  syntheticLiveApproved: boolean;
  syntheticLiveAllowedEmailDomains: readonly string[];
  syntheticLiveAllowedUserIds: readonly string[];
}

export interface AiModelCooldownConfiguration {
  baseMs: number;
  maxMs: number;
}

export type GoogleAiApiKeySource =
  'GOOGLE_GENERATIVE_AI_API_KEY' | 'GEMINI_API_KEY';

export interface GoogleAiProviderConfiguration {
  apiKey?: string;
  apiKeySource?: GoogleAiApiKeySource;
  timeoutMs: number;
}

/** @deprecated Prefer `GoogleAiProviderConfiguration`. */
export type GeminiProviderConfiguration = GoogleAiProviderConfiguration;

export type TechnologyUpdateSourceMode = 'synthetic' | 'live';

export interface TechnologyUpdateConfiguration {
  schedulerEnabled: boolean;
  concurrency: number;
  externalTimeoutMs: number;
  sourceMode: TechnologyUpdateSourceMode;
  directDatabaseUrl?: string;
}

/**
 * Validates an optional PostgreSQL direct/session connection URL (`postgres:` or `postgresql:`),
 * verifying percent-encoded username/password credentials and non-empty hostname (`R25`).
 */
export function validateOptionalPostgresUrl(
  rawUrl: unknown,
  keyName: string,
): string | undefined {
  if (
    rawUrl === undefined ||
    rawUrl === null ||
    (typeof rawUrl === 'string' && rawUrl.trim() === '')
  ) {
    return undefined;
  }
  if (typeof rawUrl !== 'string') {
    throw new Error(`Invalid ${keyName}`);
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('replace_')) {
    throw new Error(`Invalid ${keyName}`);
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
      !parsed.hostname
    ) {
      throw new Error();
    }
    if (parsed.username) {
      decodeURIComponent(parsed.username);
    }
    if (parsed.password) {
      decodeURIComponent(parsed.password);
    }
  } catch {
    throw new Error(`Invalid ${keyName}`);
  }
  return trimmed;
}

function isPooledOrProductionDatabaseConfig(
  raw: Record<string, unknown>,
): boolean {
  const nodeEnv =
    typeof raw.NODE_ENV === 'string' ? raw.NODE_ENV.trim().toLowerCase() : '';
  if (nodeEnv === 'production') {
    return true;
  }
  const poolMode =
    typeof raw.DB_POOL_MODE === 'string'
      ? raw.DB_POOL_MODE.trim().toLowerCase()
      : '';
  if (poolMode === 'transaction') {
    return true;
  }
  if (Number(raw.DB_PORT) === 6543) {
    return true;
  }
  const dbHost =
    typeof raw.DB_HOST === 'string' ? raw.DB_HOST.trim().toLowerCase() : '';
  return /pooler|pgbouncer/i.test(dbHost);
}

type ConfigLookup =
  | Record<string, unknown>
  | { get<T = unknown>(propertyPath: string): T | undefined };

function getConfigValue(source: ConfigLookup, key: string): unknown {
  if (typeof (source as { get?: unknown }).get === 'function') {
    return (source as { get<T = unknown>(k: string): T | undefined }).get(key);
  }
  return (source as Record<string, unknown>)[key];
}

function readBoundedPositiveInteger(
  rawValue: unknown,
  keyName: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
): number {
  const parsed = readOptionalPositiveInteger(rawValue, keyName);
  if (parsed === undefined) {
    return defaultValue;
  }
  if (parsed < minValue || parsed > maxValue) {
    throw new Error(`Invalid ${keyName}`);
  }
  return parsed;
}

/**
 * Reads and validates server-only durable job queue, heartbeat, and reaper operating defaults (`R26`, `R13`).
 */
export function readJobWorkerConfiguration(
  source: ConfigLookup,
): JobWorkerConfiguration {
  const leaseSeconds =
    readOptionalPositiveInteger(
      getConfigValue(source, 'JOB_WORKER_LEASE_SECONDS'),
      'JOB_WORKER_LEASE_SECONDS',
    ) ?? 120;
  const heartbeatSeconds =
    readOptionalPositiveInteger(
      getConfigValue(source, 'JOB_WORKER_HEARTBEAT_SECONDS'),
      'JOB_WORKER_HEARTBEAT_SECONDS',
    ) ?? 30;
  if (heartbeatSeconds >= leaseSeconds) {
    throw new Error(
      'JOB_WORKER_HEARTBEAT_SECONDS must be less than JOB_WORKER_LEASE_SECONDS',
    );
  }
  const maxAttempts = readBoundedPositiveInteger(
    getConfigValue(source, 'JOB_WORKER_MAX_ATTEMPTS'),
    'JOB_WORKER_MAX_ATTEMPTS',
    5,
    1,
    5,
  );
  const maxAgeSeconds = readBoundedPositiveInteger(
    getConfigValue(source, 'JOB_WORKER_MAX_AGE_SECONDS'),
    'JOB_WORKER_MAX_AGE_SECONDS',
    3_600,
    1,
    3_600,
  );
  const reaperIntervalSeconds = readBoundedPositiveInteger(
    getConfigValue(source, 'JOB_REAPER_INTERVAL_SECONDS'),
    'JOB_REAPER_INTERVAL_SECONDS',
    30,
    1,
    30,
  );
  const pollIntervalMs =
    readOptionalPositiveInteger(
      getConfigValue(source, 'JOB_POLL_INTERVAL_MS'),
      'JOB_POLL_INTERVAL_MS',
    ) ?? 1_000;
  const retryAfterSeconds =
    readOptionalPositiveInteger(
      getConfigValue(source, 'JOB_RETRY_AFTER_SECONDS'),
      'JOB_RETRY_AFTER_SECONDS',
    ) ?? 3;

  return {
    leaseSeconds,
    heartbeatSeconds,
    maxAttempts,
    maxAgeSeconds,
    reaperIntervalSeconds,
    pollIntervalMs,
    retryAfterSeconds,
  };
}

/**
 * Fail-closed environment guard for `AI_EXECUTION_MODE=synthetic_live` (`SEC-01`).
 *
 * - Rejects production aliases (`prod`, `production`, `live`) across `NODE_ENV`, `APP_ENV`,
 *   `VERCEL_ENV`, `DEPLOY_ENV`, and `ENVIRONMENT`.
 * - Requires `NODE_ENV` to be explicitly set to `development`, `test`, or `staging`
 *   (missing, blank, or unknown values fail closed).
 */
export function assertNonProductionEnvironmentForSyntheticLive(
  source: ConfigLookup,
): void {
  for (const key of PRODUCTION_ENV_KEYS) {
    const raw = getConfigValue(source, key);
    if (
      typeof raw === 'string' &&
      PRODUCTION_ENV_ALIAS_PATTERN.test(raw.trim())
    ) {
      throw new Error(
        'AI_EXECUTION_MODE=synthetic_live is forbidden in production',
      );
    }
  }
  const rawNodeEnv = getConfigValue(source, 'NODE_ENV');
  const normalizedNodeEnv =
    typeof rawNodeEnv === 'string' ? rawNodeEnv.trim().toLowerCase() : '';
  if (!ALLOWED_SYNTHETIC_LIVE_NODE_ENVS.has(normalizedNodeEnv)) {
    throw new Error(
      'AI_EXECUTION_MODE=synthetic_live requires NODE_ENV to be explicitly set to development, test, or staging',
    );
  }
}

function isLoopbackHostname(rawHost: unknown): boolean {
  if (typeof rawHost !== 'string') {
    return false;
  }
  return LOOPBACK_HOSTNAMES.has(rawHost.trim().toLowerCase());
}

function readOptionalBooleanFlag(
  rawValue: unknown,
  keyName: string,
): boolean | undefined {
  if (rawValue === undefined || rawValue === null) {
    return undefined;
  }
  if (typeof rawValue === 'boolean') {
    return rawValue;
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim().toLowerCase();
    if (trimmed === '') {
      return undefined;
    }
    if (trimmed === 'true') {
      return true;
    }
    if (trimmed === 'false') {
      return false;
    }
  }
  throw new Error(`Invalid ${keyName}`);
}

/**
 * Returns true if the given email domain is a valid reserved non-routable synthetic domain
 * (`.local`, `.invalid`, `.test`, or `.example` per RFC 2606 / RFC 6761) and does not collide
 * with real-user phone-auth placeholder domains (`phone.invalid`, `synthetic.mentor`).
 */
export function isReservedSyntheticEmailDomain(domain: string): boolean {
  const normalized = domain.trim().toLowerCase();
  if (!SYNTHETIC_DOMAIN_PATTERN.test(normalized)) {
    return false;
  }
  if (
    DISALLOWED_PLACEHOLDER_IDENTITY_DOMAINS.has(normalized) ||
    normalized.endsWith('.phone.invalid') ||
    normalized.endsWith('.synthetic.mentor')
  ) {
    return false;
  }
  return RESERVED_SYNTHETIC_DOMAIN_SUFFIXES.some((suffix) =>
    normalized.endsWith(suffix),
  );
}

function readSyntheticLiveAllowedDomains(source: ConfigLookup): string[] {
  const raw = getConfigValue(source, 'AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS');
  if (raw === undefined || raw === null) {
    return [...DEFAULT_SYNTHETIC_LIVE_EMAIL_DOMAINS];
  }
  if (typeof raw !== 'string') {
    throw new Error('Invalid AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS');
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return [...DEFAULT_SYNTHETIC_LIVE_EMAIL_DOMAINS];
  }
  const domains = trimmed
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (domains.length === 0) {
    return [...DEFAULT_SYNTHETIC_LIVE_EMAIL_DOMAINS];
  }
  for (const domain of domains) {
    if (!isReservedSyntheticEmailDomain(domain)) {
      throw new Error(
        'Invalid AI_SYNTHETIC_LIVE_ALLOWED_EMAIL_DOMAINS: must use reserved non-routable domains (.local, .invalid, .test, .example)',
      );
    }
  }
  return Array.from(new Set(domains));
}

function readSyntheticLiveAllowedUserIds(source: ConfigLookup): string[] {
  const raw = getConfigValue(source, 'AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS');
  if (raw === undefined || raw === null) {
    return [];
  }
  if (typeof raw !== 'string') {
    throw new Error('Invalid AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS');
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return [];
  }
  const ids = trimmed
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  for (const id of ids) {
    if (!SYNTHETIC_UUID_PATTERN.test(id)) {
      throw new Error('Invalid AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS');
    }
  }
  return Array.from(new Set(ids));
}

/**
 * Reads and validates internal AI Gateway operating defaults (`R26`, `ADR-008`, `C08` §18.1).
 *
 * Fail-closed security invariants for `AI_EXECUTION_MODE=synthetic_live`:
 * - Forbidden in production (`NODE_ENV`, `APP_ENV`, `VERCEL_ENV`, or `DEPLOY_ENV` = `production`).
 * - Requires explicit `AI_SYNTHETIC_LIVE_APPROVED=true`.
 * - Enforces reserved non-routable synthetic email domains and optional server UUID allowlist.
 */
export function readAiGatewayConfiguration(
  source: ConfigLookup,
): AiGatewayConfiguration {
  const quotaCacheTtlMs = readBoundedPositiveInteger(
    getConfigValue(source, 'AI_QUOTA_CACHE_TTL_MS'),
    'AI_QUOTA_CACHE_TTL_MS',
    5_000,
    1,
    5_000,
  );
  const rawMode = getConfigValue(source, 'AI_EXECUTION_MODE');
  let executionMode: AiExecutionModeConfig = 'real_user';
  if (rawMode !== undefined && rawMode !== null) {
    if (typeof rawMode !== 'string') {
      throw new Error('Invalid AI_EXECUTION_MODE');
    }
    const trimmed = rawMode.trim();
    if (trimmed !== '') {
      if (
        trimmed !== 'real_user' &&
        trimmed !== 'synthetic' &&
        trimmed !== 'synthetic_live'
      ) {
        throw new Error('Invalid AI_EXECUTION_MODE');
      }
      executionMode = trimmed;
    }
  }

  const syntheticLiveApproved =
    readOptionalBooleanFlag(
      getConfigValue(source, 'AI_SYNTHETIC_LIVE_APPROVED'),
      'AI_SYNTHETIC_LIVE_APPROVED',
    ) ?? false;
  const syntheticLiveAllowedEmailDomains =
    readSyntheticLiveAllowedDomains(source);
  const syntheticLiveAllowedUserIds = readSyntheticLiveAllowedUserIds(source);

  if (executionMode === 'synthetic_live') {
    assertNonProductionEnvironmentForSyntheticLive(source);
    if (!syntheticLiveApproved) {
      throw new Error(
        'AI_SYNTHETIC_LIVE_APPROVED=true is required when AI_EXECUTION_MODE=synthetic_live',
      );
    }
  }

  return {
    quotaCacheTtlMs,
    executionMode,
    syntheticLiveApproved,
    syntheticLiveAllowedEmailDomains,
    syntheticLiveAllowedUserIds,
  };
}

/**
 * Reads and validates per-model transient failure cooldown defaults (`R32` Finding #1).
 * Defaults: `baseMs = 15_000` (`1s..60s`), `maxMs = 120_000` (`5s..600s`, `>= baseMs`).
 */
export function readAiModelCooldownConfiguration(
  source: ConfigLookup,
): AiModelCooldownConfiguration {
  const baseMs = readBoundedPositiveInteger(
    getConfigValue(source, 'AI_MODEL_COOLDOWN_BASE_MS'),
    'AI_MODEL_COOLDOWN_BASE_MS',
    15_000,
    1_000,
    60_000,
  );
  const maxMs = readBoundedPositiveInteger(
    getConfigValue(source, 'AI_MODEL_COOLDOWN_MAX_MS'),
    'AI_MODEL_COOLDOWN_MAX_MS',
    120_000,
    5_000,
    600_000,
  );
  if (maxMs < baseMs) {
    throw new Error(
      'AI_MODEL_COOLDOWN_MAX_MS must be greater than or equal to AI_MODEL_COOLDOWN_BASE_MS',
    );
  }
  return { baseMs, maxMs };
}

function readOptionalApiKey(
  source: ConfigLookup,
  keyName: GoogleAiApiKeySource,
): string | undefined {
  const rawApiKey = getConfigValue(source, keyName);
  if (rawApiKey === undefined || rawApiKey === null) {
    return undefined;
  }
  if (typeof rawApiKey !== 'string') {
    throw new Error(`Invalid ${keyName}`);
  }
  const trimmed = rawApiKey.trim();
  if (trimmed === '' || trimmed.startsWith('replace_')) {
    return undefined;
  }
  return trimmed;
}

/**
 * Reads and validates Google Gemini provider configuration for Vercel AI SDK (`C08` §18.2).
 * Uses `GOOGLE_GENERATIVE_AI_API_KEY` as the canonical key and falls back to deprecated
 * `GEMINI_API_KEY` for backward compatibility. Never echoes credentials in errors or logs.
 */
export function readGoogleAiProviderConfiguration(
  source: ConfigLookup,
): GoogleAiProviderConfiguration {
  const canonicalKey = readOptionalApiKey(
    source,
    'GOOGLE_GENERATIVE_AI_API_KEY',
  );
  const fallbackKey = readOptionalApiKey(source, 'GEMINI_API_KEY');
  const apiKey = canonicalKey ?? fallbackKey;
  const apiKeySource: GoogleAiApiKeySource | undefined = canonicalKey
    ? 'GOOGLE_GENERATIVE_AI_API_KEY'
    : fallbackKey
      ? 'GEMINI_API_KEY'
      : undefined;
  const timeoutMs = readBoundedPositiveInteger(
    getConfigValue(source, 'GEMINI_TIMEOUT_MS'),
    'GEMINI_TIMEOUT_MS',
    30_000,
    1_000,
    120_000,
  );
  return {
    ...(apiKey ? { apiKey, apiKeySource } : {}),
    timeoutMs,
  };
}

/**
 * @deprecated Prefer `readGoogleAiProviderConfiguration`.
 */
export function readGeminiProviderConfiguration(
  source: ConfigLookup,
): GeminiProviderConfiguration {
  return readGoogleAiProviderConfiguration(source);
}

/**
 * Reads and validates Technology Update hourly scheduler operating defaults (`R25`).
 * Defaults: `schedulerEnabled = false`, `concurrency = 2` (`1..2` max pinned connections per instance),
 * `externalTimeoutMs = 60_000` (`60s` external deadline), `sourceMode = 'synthetic'`.
 */
export function readTechnologyUpdateConfiguration(
  source: ConfigLookup,
): TechnologyUpdateConfiguration {
  const rawEnabled = getConfigValue(source, 'TECH_UPDATE_SCHEDULER_ENABLED');
  let schedulerEnabled = false;
  if (rawEnabled !== undefined && rawEnabled !== null) {
    if (typeof rawEnabled === 'boolean') {
      schedulerEnabled = rawEnabled;
    } else if (typeof rawEnabled === 'string') {
      const trimmed = rawEnabled.trim().toLowerCase();
      if (trimmed !== '') {
        if (trimmed === 'true') {
          schedulerEnabled = true;
        } else if (trimmed === 'false') {
          schedulerEnabled = false;
        } else {
          throw new Error('Invalid TECH_UPDATE_SCHEDULER_ENABLED');
        }
      }
    } else {
      throw new Error('Invalid TECH_UPDATE_SCHEDULER_ENABLED');
    }
  }

  const concurrency = readBoundedPositiveInteger(
    getConfigValue(source, 'TECH_UPDATE_CONCURRENCY'),
    'TECH_UPDATE_CONCURRENCY',
    2,
    1,
    2,
  );

  const externalTimeoutMs = readBoundedPositiveInteger(
    getConfigValue(source, 'TECH_UPDATE_EXTERNAL_TIMEOUT_MS'),
    'TECH_UPDATE_EXTERNAL_TIMEOUT_MS',
    60_000,
    1_000,
    120_000,
  );

  const rawSourceMode = getConfigValue(source, 'TECH_UPDATE_SOURCE_MODE');
  let sourceMode: TechnologyUpdateSourceMode = 'synthetic';
  if (rawSourceMode !== undefined && rawSourceMode !== null) {
    if (typeof rawSourceMode !== 'string') {
      throw new Error('Invalid TECH_UPDATE_SOURCE_MODE');
    }
    const trimmed = rawSourceMode.trim();
    if (trimmed !== '') {
      if (trimmed !== 'synthetic' && trimmed !== 'live') {
        throw new Error('Invalid TECH_UPDATE_SOURCE_MODE');
      }
      sourceMode = trimmed;
    }
  }

  const explicitDirectUrl = validateOptionalPostgresUrl(
    getConfigValue(source, 'TECH_UPDATE_DIRECT_DATABASE_URL'),
    'TECH_UPDATE_DIRECT_DATABASE_URL',
  );
  const fallbackDirectUrl = validateOptionalPostgresUrl(
    getConfigValue(source, 'DATABASE_DIRECT_URL'),
    'DATABASE_DIRECT_URL',
  );
  const directDatabaseUrl = explicitDirectUrl ?? fallbackDirectUrl;

  return {
    schedulerEnabled,
    concurrency,
    externalTimeoutMs,
    sourceMode,
    ...(directDatabaseUrl ? { directDatabaseUrl } : {}),
  };
}

/** Startup validation for the current foundation configuration; no secret is echoed. */
export function validateConfiguration(raw: Record<string, unknown>) {
  const required = [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'DB_HOST',
    'DB_PORT',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
  ];
  for (const key of required)
    if (typeof raw[key] !== 'string' || !raw[key])
      throw new Error(`Missing required configuration: ${key}`);
  const url = new URL(String(raw.SUPABASE_URL));
  if (!['https:', 'http:'].includes(url.protocol))
    throw new Error('Invalid SUPABASE_URL');
  const key = String(raw.SUPABASE_ANON_KEY);
  let publicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (key.split('.').length === 3) {
    try {
      publicKey =
        JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString())
          .role === 'anon';
    } catch {
      publicKey = false;
    }
  }
  if (!publicKey)
    throw new Error(
      'SUPABASE_ANON_KEY must be a public anon JWT or sb_publishable_ key',
    );
  const port = Number(raw.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid DB_PORT');
  if (raw.SUPABASE_JWKS_URL) new URL(String(raw.SUPABASE_JWKS_URL));
  const emailWebhookKeys = [
    'AUTH_EMAIL_WEBHOOK_URL',
    'AUTH_EMAIL_TRANSPORT_URL',
    'EMAIL_TRANSPORT_URL',
    'MAILPIT_URL',
    'TEXTBEE_BASE_URL',
  ] as const;
  for (const emailKey of emailWebhookKeys) {
    if (
      raw[emailKey] !== undefined &&
      raw[emailKey] !== null &&
      raw[emailKey] !== ''
    ) {
      validateEmailWebhookUrl(raw[emailKey], emailKey);
    }
  }
  if (
    raw.TEXTBEE_TIMEOUT_MS !== undefined &&
    raw.TEXTBEE_TIMEOUT_MS !== null &&
    raw.TEXTBEE_TIMEOUT_MS !== ''
  ) {
    const timeout = Number(raw.TEXTBEE_TIMEOUT_MS);
    if (!Number.isInteger(timeout) || timeout <= 0) {
      throw new Error('Invalid TEXTBEE_TIMEOUT_MS');
    }
  }
  if (raw.RESEND_API_KEY) {
    const fromAddress =
      typeof raw.AUTH_EMAIL_FROM === 'string' ? raw.AUTH_EMAIL_FROM.trim() : '';
    if (!fromAddress) {
      throw new Error('AUTH_EMAIL_FROM is required when RESEND_API_KEY is set');
    }
    validateAuthEmailFrom(fromAddress);
  }
  if (raw.AUTH_PASSWORD_MIN_LENGTH !== undefined) {
    const minimum = String(raw.AUTH_PASSWORD_MIN_LENGTH);
    if (
      !/^[1-9][0-9]*$/.test(minimum) ||
      Number(minimum) < 8 ||
      Number(minimum) > 128
    )
      throw new Error('Invalid AUTH_PASSWORD_MIN_LENGTH');
  }
  if (raw.AUTH_OTP_HMAC_SECRET !== undefined) {
    if (
      typeof raw.AUTH_OTP_HMAC_SECRET !== 'string' ||
      !raw.AUTH_OTP_HMAC_SECRET.trim() ||
      Buffer.byteLength(raw.AUTH_OTP_HMAC_SECRET) < 32 ||
      raw.AUTH_OTP_HMAC_SECRET.startsWith('replace_')
    )
      throw new Error('AUTH_OTP_HMAC_SECRET requires at least 32 secret bytes');
  }
  validateOptionalRedisUrl(raw.IDEMPOTENCY_REDIS_URL, 'IDEMPOTENCY_REDIS_URL');
  const hasIdempotencyUrl =
    typeof raw.IDEMPOTENCY_REDIS_URL === 'string' &&
    raw.IDEMPOTENCY_REDIS_URL.trim().length > 0;
  const hasAuthRedisUrl =
    typeof raw.AUTH_REDIS_URL === 'string' &&
    raw.AUTH_REDIS_URL.trim().length > 0;
  if (!hasIdempotencyUrl && !hasAuthRedisUrl) {
    validateOptionalRedisUrl(raw.REDIS_URL, 'REDIS_URL');
  }
  validateOptionalEpoch(raw.IDEMPOTENCY_REDIS_EPOCH, 'IDEMPOTENCY_REDIS_EPOCH');
  const idempotencyTtlSeconds =
    readOptionalPositiveInteger(
      raw.IDEMPOTENCY_TTL_SECONDS,
      'IDEMPOTENCY_TTL_SECONDS',
    ) ?? 86_400;
  const idempotencyTimeoutMs = readOptionalPositiveInteger(
    raw.IDEMPOTENCY_REDIS_TIMEOUT_MS,
    'IDEMPOTENCY_REDIS_TIMEOUT_MS',
  );
  readOptionalPositiveInteger(
    raw.IDEMPOTENCY_REDIS_RETRY_SECONDS,
    'IDEMPOTENCY_REDIS_RETRY_SECONDS',
  );
  if (hasAuthRedisUrl) {
    validateOptionalRedisUrl(raw.AUTH_REDIS_URL, 'AUTH_REDIS_URL');
  }
  readAbuseConfiguration(raw);
  const effectiveIdempotencyTimeoutMs =
    idempotencyTimeoutMs ??
    readOptionalPositiveInteger(
      raw.AUTH_REDIS_TIMEOUT_MS,
      'AUTH_REDIS_TIMEOUT_MS',
    ) ??
    1_000;
  if (idempotencyTtlSeconds * 1_000 <= effectiveIdempotencyTimeoutMs) {
    throw new Error(
      'IDEMPOTENCY_TTL_SECONDS * 1000 must be greater than IDEMPOTENCY_REDIS_TIMEOUT_MS',
    );
  }
  readJobWorkerConfiguration(raw);
  const aiCfg = readAiGatewayConfiguration(raw);
  readAiModelCooldownConfiguration(raw);
  const googleAiCfg = readGoogleAiProviderConfiguration(raw);
  if (aiCfg.executionMode === 'synthetic_live') {
    if (!googleAiCfg.apiKey) {
      throw new Error(
        'GOOGLE_GENERATIVE_AI_API_KEY (or deprecated GEMINI_API_KEY) is required when AI_EXECUTION_MODE=synthetic_live',
      );
    }
    if (
      (!isLoopbackHostname(raw.DB_HOST) || !isLoopbackHostname(url.hostname)) &&
      aiCfg.syntheticLiveAllowedUserIds.length === 0
    ) {
      throw new Error(
        'AI_SYNTHETIC_LIVE_ALLOWED_USER_IDS is required when AI_EXECUTION_MODE=synthetic_live targets a non-loopback database or Supabase host',
      );
    }
  }
  const techCfg = readTechnologyUpdateConfiguration(raw);
  if (techCfg.schedulerEnabled && aiCfg.executionMode === 'synthetic_live') {
    throw new Error(
      'TECH_UPDATE_SCHEDULER_ENABLED=true is forbidden when AI_EXECUTION_MODE=synthetic_live',
    );
  }
  if (
    techCfg.schedulerEnabled &&
    aiCfg.executionMode === 'real_user' &&
    techCfg.sourceMode !== 'live'
  ) {
    throw new Error(
      'TECH_UPDATE_SOURCE_MODE must be live when TECH_UPDATE_SCHEDULER_ENABLED=true and AI_EXECUTION_MODE=real_user',
    );
  }
  if (
    techCfg.schedulerEnabled &&
    !techCfg.directDatabaseUrl &&
    isPooledOrProductionDatabaseConfig(raw)
  ) {
    throw new Error(
      'TECH_UPDATE_DIRECT_DATABASE_URL (or DATABASE_DIRECT_URL) is required when TECH_UPDATE_SCHEDULER_ENABLED=true in pooled or production environments (R25)',
    );
  }
  trustedProxyCidrs(raw.AUTH_TRUSTED_PROXY_CIDRS);
  return raw;
}
