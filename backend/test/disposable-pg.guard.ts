/**
 * Disposable PostgreSQL safety guard for R37-028 real-AppModule E2E tests.
 *
 * Refuses to run against any non-loopback, production, staging, cloud-hosted,
 * or non-disposable database before any connection or SQL statement executes.
 */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const DISPOSABLE_DB_NAME_PATTERN = /^r37_w4_e2e_[a-z0-9_]{4,48}$/;
const PRODUCTION_ENV_ALIAS = /^(?:prod|production|live)$/i;
const FORBIDDEN_HOST_SUBSTRINGS = [
  'supabase.co',
  'supabase.com',
  'supabase.net',
  'rds.amazonaws.com',
  'neon.tech',
  'render.com',
  'railway.app',
  'fly.dev',
];

export interface DisposablePgConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export function assertDisposablePostgresConfig(
  env: Record<string, string | undefined> = process.env,
): DisposablePgConfig {
  if (env.DISPOSABLE_PG_E2E !== 'yes') {
    throw new Error(
      'Disposable PostgreSQL E2E safety guard refused execution: DISPOSABLE_PG_E2E=yes is required.',
    );
  }

  for (const key of [
    'NODE_ENV',
    'APP_ENV',
    'VERCEL_ENV',
    'DEPLOY_ENV',
    'ENVIRONMENT',
  ]) {
    const val = (env[key] ?? '').trim();
    if (val && PRODUCTION_ENV_ALIAS.test(val)) {
      throw new Error(
        `Disposable PostgreSQL E2E safety guard refused execution: ${key}=${val} indicates a production environment.`,
      );
    }
  }

  const host = (env.DB_HOST ?? '').trim().toLowerCase();
  if (!host || !LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Disposable PostgreSQL E2E safety guard refused non-loopback DB_HOST="${host || '<empty>'}".`,
    );
  }
  for (const forbidden of FORBIDDEN_HOST_SUBSTRINGS) {
    if (host.includes(forbidden)) {
      throw new Error(
        `Disposable PostgreSQL E2E safety guard refused hosted database host "${host}".`,
      );
    }
  }

  const database = (env.DB_NAME ?? '').trim();
  if (!DISPOSABLE_DB_NAME_PATTERN.test(database)) {
    throw new Error(
      `Disposable PostgreSQL E2E safety guard refused DB_NAME="${database || '<empty>'}" (must match ${DISPOSABLE_DB_NAME_PATTERN.source}).`,
    );
  }

  const port = Number(env.DB_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(
      `Disposable PostgreSQL E2E safety guard refused DB_PORT="${env.DB_PORT ?? ''}".`,
    );
  }

  const user = (env.DB_USER ?? '').trim();
  const password = env.DB_PASSWORD ?? '';
  if (!user || !password) {
    throw new Error(
      'Disposable PostgreSQL E2E safety guard requires explicit disposable DB_USER and DB_PASSWORD.',
    );
  }

  for (const urlKey of ['DATABASE_URL', 'DIRECT_DATABASE_URL']) {
    const rawUrl = (env[urlKey] ?? '').trim();
    if (!rawUrl) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error(
        `Disposable PostgreSQL E2E safety guard refused malformed ${urlKey}.`,
      );
    }
    const urlHost = parsed.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(urlHost)) {
      throw new Error(
        `Disposable PostgreSQL E2E safety guard refused non-loopback ${urlKey} host "${urlHost}".`,
      );
    }
    const urlDb = parsed.pathname.replace(/^\//, '');
    if (urlDb && !DISPOSABLE_DB_NAME_PATTERN.test(urlDb)) {
      throw new Error(
        `Disposable PostgreSQL E2E safety guard refused non-disposable ${urlKey} database "${urlDb}".`,
      );
    }
  }

  return { host, port, database, user, password };
}

export async function assertDisposablePostgresConnection(
  queryFn: (
    sql: string,
  ) => Promise<Array<{ db: string; server_addr: string | null }>>,
): Promise<{ db: string; serverAddr: string | null }> {
  const rows = await queryFn(
    'SELECT current_database() AS db, inet_server_addr()::text AS server_addr',
  );
  const row = rows[0];
  if (!row || !DISPOSABLE_DB_NAME_PATTERN.test(row.db)) {
    throw new Error(
      `Disposable PostgreSQL E2E safety guard refused live database "${row?.db ?? '<unknown>'}".`,
    );
  }
  const serverAddr = row.server_addr;
  const isPrivateDockerBridge =
    serverAddr !== null && /^172\.(1[6-9]|2\d|3[01])\./.test(serverAddr);
  if (
    serverAddr !== null &&
    !serverAddr.startsWith('127.') &&
    !isPrivateDockerBridge &&
    !serverAddr.startsWith('::1')
  ) {
    // Containerized Postgres on Docker Desktop bridges traffic on loopback/private Docker bridge
    // while host-mapped strictly to 127.0.0.1:<port>. Refuse any public/remote address.
    throw new Error(
      `Disposable PostgreSQL E2E safety guard refused non-local server_addr "${serverAddr}".`,
    );
  }
  return { db: row.db, serverAddr };
}
