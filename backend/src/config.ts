import { readFileSync } from 'node:fs';
import {
  resolveApprovedOpenAiCompatBinding,
  type ApprovedOpenAiCompatBinding,
} from './ai/services/trusted-pricing-registry.js';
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
  options?: {
    requireTlsForNonLoopback?: boolean;
    requireAuthForNonLoopback?: boolean;
  },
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
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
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
  const nonLoopback = !isLoopbackHostname(parsed.hostname);
  if (
    options?.requireTlsForNonLoopback &&
    parsed.protocol !== 'rediss:' &&
    nonLoopback
  ) {
    throw new Error(
      `Invalid ${keyName}: production non-loopback Redis requires rediss: TLS protocol`,
    );
  }
  if (options?.requireAuthForNonLoopback && nonLoopback && !parsed.password) {
    throw new Error(
      `Invalid ${keyName}: production non-loopback Redis requires authentication credentials`,
    );
  }
}

export function validateOptionalRedisClusterNodes(
  rawNodes: unknown,
  keyName: string,
  options?: {
    requireTlsForNonLoopback?: boolean;
    requireAuthForNonLoopback?: boolean;
  },
): void {
  if (
    rawNodes === undefined ||
    rawNodes === null ||
    (typeof rawNodes === 'string' && rawNodes.trim() === '')
  ) {
    return;
  }
  if (typeof rawNodes !== 'string') {
    throw new Error(`Invalid ${keyName}`);
  }
  const nodes = rawNodes
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (nodes.length === 0) {
    throw new Error(`Invalid ${keyName}`);
  }
  for (const node of nodes) {
    validateOptionalRedisUrl(node, keyName, options);
  }
}

export function validateProviderCleanupEncryptionKey(
  rawKey: unknown,
  requiredInProduction: boolean,
): void {
  const trimmed =
    typeof rawKey === 'string'
      ? rawKey.trim()
      : rawKey === undefined || rawKey === null
        ? ''
        : null;
  if (trimmed === null) {
    throw new Error('Invalid PROVIDER_CLEANUP_ENCRYPTION_KEY');
  }
  if (!trimmed) {
    if (requiredInProduction) {
      throw new Error(
        'PROVIDER_CLEANUP_ENCRYPTION_KEY is required in production',
      );
    }
    return;
  }
  if (trimmed.startsWith('replace_')) {
    throw new Error(
      'Invalid PROVIDER_CLEANUP_ENCRYPTION_KEY: placeholder values are forbidden',
    );
  }
  if (trimmed.length === 64 && /^[0-9a-f]+$/i.test(trimmed)) {
    return;
  }
  if (Buffer.byteLength(trimmed, 'utf8') >= 32) {
    return;
  }
  throw new Error(
    'Invalid PROVIDER_CLEANUP_ENCRYPTION_KEY: requires 64 hex chars or at least 32 secret bytes',
  );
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
  concurrency: number;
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
  const concurrency = readBoundedPositiveInteger(
    getConfigValue(source, 'JOB_WORKER_CONCURRENCY'),
    'JOB_WORKER_CONCURRENCY',
    2,
    1,
    10,
  );

  return {
    leaseSeconds,
    heartbeatSeconds,
    maxAttempts,
    maxAgeSeconds,
    reaperIntervalSeconds,
    pollIntervalMs,
    retryAfterSeconds,
    concurrency,
  };
}

export type DatabaseSslOption =
  | false
  | {
      rejectUnauthorized: boolean;
      ca?: string;
    };

export interface DatabaseRuntimeConfiguration {
  ssl: DatabaseSslOption;
  poolMax: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  statementTimeoutMs: number;
  idleInTransactionSessionTimeoutMs: number;
}

export interface MaintenanceSchedulerConfiguration {
  enabled: boolean;
  retentionPurgeIntervalMs: number;
  providerCleanupIntervalMs: number;
  retentionBatchSize: number;
  providerCleanupBatchSize: number;
}

export interface TypeOrmPostgresRuntimeOptions {
  type: 'postgres';
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  ssl: DatabaseSslOption;
  entities: [];
  migrations: [];
  migrationsRun: false;
  synchronize: false;
  extra: {
    max: number;
    idleTimeoutMillis: number;
    connectionTimeoutMillis: number;
    statement_timeout: number;
    idle_in_transaction_session_timeout: number;
  };
}

/**
 * Returns `true` when any recognized deployment environment variable (`NODE_ENV`, `APP_ENV`,
 * `VERCEL_ENV`, `DEPLOY_ENV`, `ENVIRONMENT`) declares a production alias (`prod`, `production`, `live`).
 */
export function isProductionEnvironment(source: ConfigLookup): boolean {
  for (const key of PRODUCTION_ENV_KEYS) {
    const raw = getConfigValue(source, key);
    if (
      typeof raw === 'string' &&
      PRODUCTION_ENV_ALIAS_PATTERN.test(raw.trim())
    ) {
      return true;
    }
  }
  return false;
}

function validatePemCertificate(pem: string, keyName: string): string {
  const normalized = pem.replace(/\\n/g, '\n').trim();
  if (
    !normalized.includes('-----BEGIN CERTIFICATE-----') ||
    !normalized.includes('-----END CERTIFICATE-----')
  ) {
    throw new Error(`Invalid ${keyName}: must contain a valid PEM certificate`);
  }
  return normalized;
}

/**
 * Reads and validates PostgreSQL TLS, CA verification, connection pool bounds, and
 * connection/statement timeout settings (`R34`).
 *
 * - Enforces SSL/TLS with `rejectUnauthorized: true` in production and by default for
 *   non-loopback database hosts.
 * - Rejects `DB_SSL=false`/`disable` and `DB_SSL_REJECT_UNAUTHORIZED=false` in production.
 * - Preserves loopback (`127.0.0.1`, `localhost`, `::1`) non-TLS development/test defaults.
 */
export function readDatabaseRuntimeConfiguration(
  source: ConfigLookup,
): DatabaseRuntimeConfiguration {
  const isProd = isProductionEnvironment(source);
  const dbHost = getConfigValue(source, 'DB_HOST');
  const isLoopback = isLoopbackHostname(dbHost);

  const rawSsl = getConfigValue(source, 'DB_SSL');
  let sslEnabled: boolean;
  if (rawSsl === undefined || rawSsl === null) {
    sslEnabled = isProd || !isLoopback;
  } else if (typeof rawSsl === 'boolean') {
    sslEnabled = rawSsl;
  } else if (typeof rawSsl === 'string') {
    const normalized = rawSsl.trim().toLowerCase();
    if (normalized === '') {
      sslEnabled = isProd || !isLoopback;
    } else if (
      normalized === 'true' ||
      normalized === 'require' ||
      normalized === 'verify-full' ||
      normalized === 'verify-ca'
    ) {
      sslEnabled = true;
    } else if (normalized === 'false' || normalized === 'disable') {
      sslEnabled = false;
    } else {
      throw new Error('Invalid DB_SSL');
    }
  } else {
    throw new Error('Invalid DB_SSL');
  }

  if (isProd && !sslEnabled) {
    throw new Error('DB_SSL cannot be disabled in production');
  }

  const rejectUnauthorized =
    readOptionalBooleanFlag(
      getConfigValue(source, 'DB_SSL_REJECT_UNAUTHORIZED'),
      'DB_SSL_REJECT_UNAUTHORIZED',
    ) ?? true;
  if (isProd && !rejectUnauthorized) {
    throw new Error(
      'DB_SSL_REJECT_UNAUTHORIZED=false is forbidden in production',
    );
  }

  const rawCa = getConfigValue(source, 'DB_SSL_CA');
  const rawCaPath = getConfigValue(source, 'DB_SSL_CA_PATH');
  if (rawCa !== undefined && rawCa !== null && typeof rawCa !== 'string') {
    throw new Error('Invalid DB_SSL_CA: must contain a valid PEM certificate');
  }
  if (
    rawCaPath !== undefined &&
    rawCaPath !== null &&
    typeof rawCaPath !== 'string'
  ) {
    throw new Error(
      'Invalid DB_SSL_CA_PATH: unable to read CA certificate file',
    );
  }
  const inlineCa = typeof rawCa === 'string' ? rawCa.trim() : '';
  const caPath = typeof rawCaPath === 'string' ? rawCaPath.trim() : '';
  if (inlineCa && caPath) {
    throw new Error('Specify either DB_SSL_CA or DB_SSL_CA_PATH, not both');
  }

  let ca: string | undefined;
  if (inlineCa) {
    ca = validatePemCertificate(inlineCa, 'DB_SSL_CA');
  } else if (caPath) {
    let fileContent: string;
    try {
      fileContent = readFileSync(caPath, 'utf8');
    } catch {
      throw new Error(
        'Invalid DB_SSL_CA_PATH: unable to read CA certificate file',
      );
    }
    ca = validatePemCertificate(fileContent, 'DB_SSL_CA_PATH');
  }

  const poolMax = readBoundedPositiveInteger(
    getConfigValue(source, 'DB_POOL_MAX'),
    'DB_POOL_MAX',
    15,
    1,
    100,
  );
  const idleTimeoutMillis = readBoundedPositiveInteger(
    getConfigValue(source, 'DB_POOL_IDLE_TIMEOUT_MS'),
    'DB_POOL_IDLE_TIMEOUT_MS',
    30_000,
    1_000,
    300_000,
  );
  const connectionTimeoutMillis = readBoundedPositiveInteger(
    getConfigValue(source, 'DB_CONNECTION_TIMEOUT_MS'),
    'DB_CONNECTION_TIMEOUT_MS',
    5_000,
    1_000,
    60_000,
  );
  const statementTimeoutMs = readBoundedPositiveInteger(
    getConfigValue(source, 'DB_STATEMENT_TIMEOUT_MS'),
    'DB_STATEMENT_TIMEOUT_MS',
    15_000,
    1_000,
    120_000,
  );
  const idleInTransactionSessionTimeoutMs = readBoundedPositiveInteger(
    getConfigValue(source, 'DB_IDLE_IN_TX_TIMEOUT_MS'),
    'DB_IDLE_IN_TX_TIMEOUT_MS',
    60_000,
    1_000,
    300_000,
  );

  const ssl: DatabaseSslOption = sslEnabled
    ? {
        rejectUnauthorized,
        ...(ca ? { ca } : {}),
      }
    : false;

  return {
    ssl,
    poolMax,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    statementTimeoutMs,
    idleInTransactionSessionTimeoutMs,
  };
}

/**
 * Builds the hardened TypeORM PostgreSQL runtime options (`synchronize: false`,
 * `migrationsRun: false`, production TLS, bounded pool, and timeouts).
 */
export function buildTypeOrmPostgresOptions(
  source: ConfigLookup,
): TypeOrmPostgresRuntimeOptions {
  const host = String(getConfigValue(source, 'DB_HOST') ?? '').trim();
  const port = Number(getConfigValue(source, 'DB_PORT'));
  const username = String(getConfigValue(source, 'DB_USER') ?? '');
  const password = String(getConfigValue(source, 'DB_PASSWORD') ?? '');
  const database = String(getConfigValue(source, 'DB_NAME') ?? '');
  if (!host || !username || !password || !database) {
    throw new Error('Missing required database connection configuration');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid DB_PORT');
  }
  const dbRuntime = readDatabaseRuntimeConfiguration(source);
  return {
    type: 'postgres',
    host,
    port,
    username,
    password,
    database,
    ssl: dbRuntime.ssl,
    entities: [],
    migrations: [],
    migrationsRun: false,
    synchronize: false,
    extra: {
      max: dbRuntime.poolMax,
      idleTimeoutMillis: dbRuntime.idleTimeoutMillis,
      connectionTimeoutMillis: dbRuntime.connectionTimeoutMillis,
      statement_timeout: dbRuntime.statementTimeoutMs,
      idle_in_transaction_session_timeout:
        dbRuntime.idleInTransactionSessionTimeoutMs,
    },
  };
}

/**
 * Reads and validates automated maintenance scheduler configuration (`R08`, `R09`, `R35`, `R34`).
 *
 * - Defaults to `true` in production and fails closed if explicitly disabled (`false`).
 * - Defaults to `false` in non-production (`development`, `test`, `staging`) so local/test runs
 *   never execute destructive retention purges or provider cleanup operations automatically.
 */
export function readMaintenanceSchedulerConfiguration(
  source: ConfigLookup,
): MaintenanceSchedulerConfiguration {
  const isProd = isProductionEnvironment(source);
  const explicitEnabled = readOptionalBooleanFlag(
    getConfigValue(source, 'MAINTENANCE_SCHEDULER_ENABLED'),
    'MAINTENANCE_SCHEDULER_ENABLED',
  );
  if (isProd && explicitEnabled === false) {
    throw new Error(
      'MAINTENANCE_SCHEDULER_ENABLED cannot be disabled in production',
    );
  }
  const enabled = explicitEnabled ?? isProd;
  const retentionPurgeIntervalMs = readBoundedPositiveInteger(
    getConfigValue(source, 'RETENTION_PURGE_INTERVAL_MS'),
    'RETENTION_PURGE_INTERVAL_MS',
    21_600_000,
    60_000,
    86_400_000,
  );
  const providerCleanupIntervalMs = readBoundedPositiveInteger(
    getConfigValue(source, 'PROVIDER_CLEANUP_INTERVAL_MS'),
    'PROVIDER_CLEANUP_INTERVAL_MS',
    300_000,
    30_000,
    3_600_000,
  );
  const retentionBatchSize = readBoundedPositiveInteger(
    getConfigValue(source, 'MAINTENANCE_RETENTION_BATCH_SIZE'),
    'MAINTENANCE_RETENTION_BATCH_SIZE',
    500,
    1,
    1_000,
  );
  const providerCleanupBatchSize = readBoundedPositiveInteger(
    getConfigValue(source, 'MAINTENANCE_PROVIDER_CLEANUP_BATCH_SIZE'),
    'MAINTENANCE_PROVIDER_CLEANUP_BATCH_SIZE',
    25,
    1,
    100,
  );

  return {
    enabled,
    retentionPurgeIntervalMs,
    providerCleanupIntervalMs,
    retentionBatchSize,
    providerCleanupBatchSize,
  };
}

/**
 * Resolves and validates the CORS `origin` allowlist (`R34`).
 *
 * - In production, fails closed unless `CORS_ALLOWED_ORIGINS` specifies at least one valid `https:`
 *   origin (never falls back to reflecting arbitrary origins via `origin: true`).
 * - In non-production (`development`, `test`, `staging`), falls back to `true` when unset or blank.
 */
export function resolveCorsAllowedOrigins(
  rawOrigins: string | readonly string[] | undefined = process.env
    .CORS_ALLOWED_ORIGINS,
  envSource: ConfigLookup = process.env,
): string[] | true {
  const entries = Array.isArray(rawOrigins)
    ? rawOrigins
    : typeof rawOrigins === 'string'
      ? rawOrigins.split(',')
      : [];

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== 'string') {
      continue;
    }
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(
        `Invalid CORS_ALLOWED_ORIGINS entry: "${trimmed}" must be a valid http(s) origin`,
      );
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin === 'null' ||
      (parsed.pathname !== '/' && parsed.pathname !== '') ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error(
        `Invalid CORS_ALLOWED_ORIGINS entry: "${trimmed}" must be a valid http(s) origin`,
      );
    }
    if (!seen.has(parsed.origin)) {
      seen.add(parsed.origin);
      normalized.push(parsed.origin);
    }
  }

  const isProd = isProductionEnvironment(envSource);
  if (isProd) {
    if (normalized.length === 0) {
      throw new Error(
        'CORS_ALLOWED_ORIGINS must be explicitly configured in production',
      );
    }
    for (const origin of normalized) {
      if (!origin.startsWith('https://')) {
        throw new Error(
          `Invalid CORS_ALLOWED_ORIGINS entry: "${origin}" requires https: protocol in production`,
        );
      }
    }
  }

  return normalized.length > 0 ? normalized : true;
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
  if (isProductionEnvironment(source)) {
    throw new Error(
      'AI_EXECUTION_MODE=synthetic_live is forbidden in production',
    );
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

  if (executionMode === 'synthetic' && isProductionEnvironment(source)) {
    throw new Error('AI_EXECUTION_MODE=synthetic is forbidden in production');
  }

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
  keyName: string,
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
 * Reads and validates OpenAI provider configuration for Vercel AI SDK (`C08` §1.3/§18.2, `R37-018`).
 * Reads `OPENAI_API_KEY` exclusively from server-side environment variables.
 */
export interface OpenAiProviderConfiguration {
  apiKey?: string;
}

export function readOpenAiProviderConfiguration(
  source: ConfigLookup,
): OpenAiProviderConfiguration {
  const apiKey = readOptionalApiKey(source, 'OPENAI_API_KEY');
  return apiKey ? { apiKey } : {};
}

/**
 * Reads and validates Anthropic provider configuration for Vercel AI SDK (`C08` §1.3/§18.2, `R37-018`).
 * Reads `ANTHROPIC_API_KEY` exclusively from server-side environment variables.
 */
export interface AnthropicProviderConfiguration {
  apiKey?: string;
}

export function readAnthropicProviderConfiguration(
  source: ConfigLookup,
): AnthropicProviderConfiguration {
  const apiKey = readOptionalApiKey(source, 'ANTHROPIC_API_KEY');
  return apiKey ? { apiKey } : {};
}

/**
 * Reads and validates optional OpenAI-compatible free-tier fallback provider configuration
 * exclusively from server-side environment variables.
 *
 * Security invariant: `configured` is `true` ONLY when `AI_OPENAI_COMPAT_API_KEY` is non-empty
 * AND `(AI_OPENAI_COMPAT_BASE_URL, AI_OPENAI_COMPAT_MODEL)` matches an exact code-allowlisted
 * free-tier recipient & verified `$0/1M` pricing binding in `APPROVED_OPENAI_COMPAT_FREE_BINDINGS`.
 * Arbitrary HTTPS endpoints (e.g. paid `https://api.openai.com/v1` + `gpt-4o-mini`) never qualify.
 */
export interface OpenAiCompatibleProviderConfiguration {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  approvedBinding?: ApprovedOpenAiCompatBinding;
  configured: boolean;
}

export function readOpenAiCompatibleProviderConfiguration(
  source: ConfigLookup,
): OpenAiCompatibleProviderConfiguration {
  const apiKey = readOptionalApiKey(source, 'AI_OPENAI_COMPAT_API_KEY');
  const rawBaseUrl = getConfigValue(source, 'AI_OPENAI_COMPAT_BASE_URL');
  let baseUrl: string | undefined;
  if (rawBaseUrl !== undefined && rawBaseUrl !== null) {
    if (typeof rawBaseUrl !== 'string') {
      throw new Error('Invalid AI_OPENAI_COMPAT_BASE_URL');
    }
    const trimmed = rawBaseUrl.trim();
    if (trimmed !== '' && !trimmed.startsWith('replace_')) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error('Invalid AI_OPENAI_COMPAT_BASE_URL: malformed URL');
      }
      if (parsed.protocol === 'https:') {
        baseUrl = trimmed;
      } else if (
        parsed.protocol === 'http:' &&
        !isProductionEnvironment(source) &&
        isLoopbackHostname(parsed.hostname)
      ) {
        baseUrl = trimmed;
      } else {
        throw new Error(
          'Invalid AI_OPENAI_COMPAT_BASE_URL: requires https: protocol (or loopback http: in non-production)',
        );
      }
    }
  }

  const rawModel = getConfigValue(source, 'AI_OPENAI_COMPAT_MODEL');
  let model: string | undefined;
  if (rawModel !== undefined && rawModel !== null) {
    if (typeof rawModel !== 'string') {
      throw new Error('Invalid AI_OPENAI_COMPAT_MODEL');
    }
    const trimmed = rawModel.trim();
    if (trimmed !== '' && !trimmed.startsWith('replace_')) {
      model = trimmed;
    }
  }

  const approvedBinding =
    baseUrl && model
      ? (resolveApprovedOpenAiCompatBinding(baseUrl, model, {
          requireRealUserApproval: true,
        }) ?? undefined)
      : undefined;

  const configured = Boolean(apiKey && approvedBinding);
  return {
    ...(apiKey ? { apiKey } : {}),
    ...(approvedBinding
      ? {
          baseUrl: approvedBinding.normalizedBaseUrl,
          model: approvedBinding.upstreamModelId,
          approvedBinding,
        }
      : {
          ...(baseUrl ? { baseUrl } : {}),
          ...(model ? { model } : {}),
        }),
    configured,
  };
}

/**
 * Reads the explicit opt-in boolean flag `AI_ALLOW_AMBIGUOUS_FALLBACK` (default `false`).
 * When `false` (default), preserves strict P5/P6 fail-closed billing protection on ambiguous
 * provider outcomes (`503`, timeout, post-dispatch errors). When `true` (e.g. non-profit
 * free-tier deployments without paid double-billing exposure), allows `AiGatewayService` to
 * release the pending reservation and continue falling back to the next ranked candidate.
 */
export function readAiAllowAmbiguousFallback(source: ConfigLookup): boolean {
  return (
    readOptionalBooleanFlag(
      getConfigValue(source, 'AI_ALLOW_AMBIGUOUS_FALLBACK'),
      'AI_ALLOW_AMBIGUOUS_FALLBACK',
    ) ?? false
  );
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
  validateOptionalRedisClusterNodes(
    raw.REDIS_CLUSTER_NODES,
    'REDIS_CLUSTER_NODES',
  );
  if (
    raw.DELETION_RECEIPT_SECRET !== undefined &&
    raw.DELETION_RECEIPT_SECRET !== ''
  ) {
    if (
      typeof raw.DELETION_RECEIPT_SECRET !== 'string' ||
      !raw.DELETION_RECEIPT_SECRET.trim() ||
      Buffer.byteLength(raw.DELETION_RECEIPT_SECRET) < 32 ||
      raw.DELETION_RECEIPT_SECRET.startsWith('replace_')
    ) {
      throw new Error(
        'DELETION_RECEIPT_SECRET requires at least 32 secret bytes',
      );
    }
  }
  if (
    raw.HTTP_REQUEST_TIMEOUT_MS !== undefined &&
    raw.HTTP_REQUEST_TIMEOUT_MS !== ''
  ) {
    const reqTimeout = readOptionalPositiveInteger(
      raw.HTTP_REQUEST_TIMEOUT_MS,
      'HTTP_REQUEST_TIMEOUT_MS',
    );
    if (
      reqTimeout === undefined ||
      reqTimeout < 5_000 ||
      reqTimeout > 120_000
    ) {
      throw new Error(
        'Invalid HTTP_REQUEST_TIMEOUT_MS: must be an integer between 5000 and 120000',
      );
    }
  }
  if (raw.HTTP_BODY_LIMIT !== undefined && raw.HTTP_BODY_LIMIT !== '') {
    if (
      typeof raw.HTTP_BODY_LIMIT !== 'string' ||
      !/^[1-9][0-9]{0,5}(?:b|kb|mb)$/i.test(raw.HTTP_BODY_LIMIT.trim())
    ) {
      throw new Error(
        'Invalid HTTP_BODY_LIMIT: must match positive integer with b, kb, or mb unit (e.g. 100kb)',
      );
    }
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
  readAiAllowAmbiguousFallback(raw);
  readAiModelCooldownConfiguration(raw);
  const googleAiCfg = readGoogleAiProviderConfiguration(raw);
  readOpenAiCompatibleProviderConfiguration(raw);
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
  const isProd = isProductionEnvironment(raw);
  validateProviderCleanupEncryptionKey(
    raw.PROVIDER_CLEANUP_ENCRYPTION_KEY,
    isProd,
  );
  if (isProd) {
    if (url.protocol !== 'https:') {
      throw new Error(
        'Invalid SUPABASE_URL: production requires https: protocol',
      );
    }
    if (raw.SUPABASE_JWKS_URL) {
      const jwksUrl = new URL(String(raw.SUPABASE_JWKS_URL));
      if (jwksUrl.protocol !== 'https:') {
        throw new Error(
          'Invalid SUPABASE_JWKS_URL: production requires https: protocol',
        );
      }
    }
    if (
      raw.MAILPIT_URL !== undefined &&
      raw.MAILPIT_URL !== null &&
      String(raw.MAILPIT_URL).trim() !== ''
    ) {
      throw new Error('MAILPIT_URL is forbidden in production');
    }
    if (!hasAuthRedisUrl) {
      throw new Error('AUTH_REDIS_URL is required in production');
    }
    validateOptionalRedisUrl(raw.AUTH_REDIS_URL, 'AUTH_REDIS_URL', {
      requireTlsForNonLoopback: true,
      requireAuthForNonLoopback: true,
    });
    if (
      typeof raw.AUTH_HMAC_SECRET !== 'string' ||
      !raw.AUTH_HMAC_SECRET.trim() ||
      Buffer.byteLength(raw.AUTH_HMAC_SECRET) < 32 ||
      raw.AUTH_HMAC_SECRET.startsWith('replace_')
    ) {
      throw new Error(
        'AUTH_HMAC_SECRET is required in production and must be at least 32 secret bytes',
      );
    }
    if (
      typeof raw.AUTH_OTP_HMAC_SECRET !== 'string' ||
      !raw.AUTH_OTP_HMAC_SECRET.trim() ||
      Buffer.byteLength(raw.AUTH_OTP_HMAC_SECRET) < 32 ||
      raw.AUTH_OTP_HMAC_SECRET.startsWith('replace_')
    ) {
      throw new Error(
        'AUTH_OTP_HMAC_SECRET is required in production and must be at least 32 secret bytes',
      );
    }
    if (
      typeof raw.DELETION_RECEIPT_SECRET !== 'string' ||
      !raw.DELETION_RECEIPT_SECRET.trim() ||
      Buffer.byteLength(raw.DELETION_RECEIPT_SECRET) < 32 ||
      raw.DELETION_RECEIPT_SECRET.startsWith('replace_')
    ) {
      throw new Error(
        'DELETION_RECEIPT_SECRET is required in production and must be at least 32 secret bytes',
      );
    }
    if (!hasIdempotencyUrl) {
      throw new Error('IDEMPOTENCY_REDIS_URL is required in production');
    }
    validateOptionalRedisUrl(
      raw.IDEMPOTENCY_REDIS_URL,
      'IDEMPOTENCY_REDIS_URL',
      { requireTlsForNonLoopback: true, requireAuthForNonLoopback: true },
    );
    if (typeof raw.REDIS_URL === 'string' && raw.REDIS_URL.trim().length > 0) {
      validateOptionalRedisUrl(raw.REDIS_URL, 'REDIS_URL', {
        requireTlsForNonLoopback: true,
        requireAuthForNonLoopback: true,
      });
    }
    validateOptionalRedisClusterNodes(
      raw.REDIS_CLUSTER_NODES,
      'REDIS_CLUSTER_NODES',
      { requireTlsForNonLoopback: true, requireAuthForNonLoopback: true },
    );
    const metricsTokenRaw =
      typeof raw.METRICS_TOKEN === 'string' && raw.METRICS_TOKEN.trim()
        ? raw.METRICS_TOKEN.trim()
        : typeof raw.METRICS_AUTH_TOKEN === 'string'
          ? raw.METRICS_AUTH_TOKEN.trim()
          : '';
    if (
      !metricsTokenRaw ||
      Buffer.byteLength(metricsTokenRaw) < 16 ||
      metricsTokenRaw.startsWith('replace_')
    ) {
      throw new Error(
        'METRICS_TOKEN (or METRICS_AUTH_TOKEN) is required in production and must be at least 16 secret bytes',
      );
    }
  }
  resolveCorsAllowedOrigins(
    raw.CORS_ALLOWED_ORIGINS as string | readonly string[] | undefined,
    raw,
  );
  readDatabaseRuntimeConfiguration(raw);
  readMaintenanceSchedulerConfiguration(raw);
  trustedProxyCidrs(raw.AUTH_TRUSTED_PROXY_CIDRS);
  return raw;
}
