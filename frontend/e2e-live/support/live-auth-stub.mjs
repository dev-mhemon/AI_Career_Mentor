/**
 * Minimal loopback-only Supabase GoTrue + ES256 JWKS auth stub for R37-028 live-stack Playwright tests.
 *
 * IMPORTANT: Implements ONLY `/auth/v1/*` Supabase Auth endpoints (JWKS, token, user, logout).
 * Implements ZERO `/api/v1/*` application endpoints — all application requests go directly to the
 * real local NestJS backend connected to the real disposable PostgreSQL 17 database.
 */
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.LIVE_AUTH_STUB_PORT ?? 4299);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ISSUER = `${BASE_URL}/auth/v1`;
const KID = 'r37-w4-live-es256-key-1';

const USER_A_ID =
  process.env.LIVE_USER_A_ID ?? '11111111-1111-4111-8111-111111111111';
const USER_A_EMAIL =
  process.env.LIVE_USER_A_EMAIL ?? 'user-a@r37-e2e.invalid';
const USER_A_PASSWORD =
  process.env.LIVE_USER_A_PASSWORD ?? 'StrongPass123!';

// Pre-seeded session IDs in disposable PostgreSQL auth.sessions so each browser run
// (Chromium, Firefox, WebKit) obtains a real independent session row that gets approved
// on POST /api/v1/auth/login and revoked on POST /api/v1/auth/logout.
const SESSION_IDS = (
  process.env.LIVE_SESSION_IDS ??
  [
    '99999999-1111-4111-8111-111111111101',
    '99999999-1111-4111-8111-111111111102',
    '99999999-1111-4111-8111-111111111103',
    '99999999-1111-4111-8111-111111111104',
    '99999999-1111-4111-8111-111111111105',
    '99999999-1111-4111-8111-111111111106',
    '99999999-1111-4111-8111-111111111107',
    '99999999-1111-4111-8111-111111111108',
    '99999999-1111-4111-8111-111111111109',
    '99999999-1111-4111-8111-111111111110',
    '99999999-1111-4111-8111-111111111111',
    '99999999-1111-4111-8111-111111111112',
  ].join(',')
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

let nextSessionIndex = 0;

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});

const PUBLIC_JWK = {
  ...publicKey.export({ format: 'jwk' }),
  kid: KID,
  use: 'sig',
  alg: 'ES256',
};

const activeRefreshTokens = new Map(); // refresh_token -> { userId, email, sessionId }
const revokedSessionIds = new Set();

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signEs256Jwt(userId, email, sessionId, expiresInSec = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: KID }));
  const payload = b64url(
    JSON.stringify({
      sub: userId,
      session_id: sessionId,
      email,
      aud: 'authenticated',
      iss: ISSUER,
      role: 'authenticated',
      iat: now,
      exp: now + expiresInSec,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { full_name: 'Live Smoke Learner' },
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('SHA256');
  signer.update(signingInput);
  signer.end();
  const sig = signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${signingInput}.${b64url(sig)}`;
}

function decodeJwtPayload(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function buildSupabaseUser(userId, email) {
  const now = new Date().toISOString();
  return {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: now,
    phone: '',
    confirmed_at: now,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: 'Live Smoke Learner' },
    identities: [],
    created_at: now,
    updated_at: now,
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', BASE_URL);
  const { pathname } = url;
  const method = req.method ?? 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    });
    res.end();
    return;
  }

  if (method === 'GET' && pathname === '/auth/v1/health') {
    sendJson(res, 200, { status: 'ok', kind: 'live-auth-stub-only' });
    return;
  }

  if (method === 'GET' && pathname === '/auth/v1/.well-known/jwks.json') {
    sendJson(res, 200, { keys: [PUBLIC_JWK] });
    return;
  }

  if (method === 'POST' && pathname === '/auth/v1/token') {
    const grantType = url.searchParams.get('grant_type') ?? 'password';
    const body = await readJsonBody(req);

    if (grantType === 'password') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      if (email !== USER_A_EMAIL.toLowerCase() || password !== USER_A_PASSWORD) {
        sendJson(res, 400, {
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
        });
        return;
      }

      const sessionId =
        SESSION_IDS[nextSessionIndex % SESSION_IDS.length];
      nextSessionIndex += 1;
      revokedSessionIds.delete(sessionId);

      const accessToken = signEs256Jwt(USER_A_ID, USER_A_EMAIL, sessionId, 3600);
      const refreshToken = `r37-live-rt-${crypto.randomBytes(16).toString('hex')}`;
      activeRefreshTokens.set(refreshToken, {
        userId: USER_A_ID,
        email: USER_A_EMAIL,
        sessionId,
      });

      sendJson(res, 200, {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: refreshToken,
        user: buildSupabaseUser(USER_A_ID, USER_A_EMAIL),
      });
      return;
    }

    if (grantType === 'refresh_token') {
      const rt = String(body.refresh_token ?? '').trim();
      const record = activeRefreshTokens.get(rt);
      if (!record || revokedSessionIds.has(record.sessionId)) {
        sendJson(res, 400, {
          error: 'invalid_grant',
          error_description: 'Invalid Refresh Token',
        });
        return;
      }

      const accessToken = signEs256Jwt(
        record.userId,
        record.email,
        record.sessionId,
        3600,
      );
      const nextRefreshToken = `r37-live-rt-${crypto.randomBytes(16).toString('hex')}`;
      activeRefreshTokens.delete(rt);
      activeRefreshTokens.set(nextRefreshToken, record);

      sendJson(res, 200, {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: nextRefreshToken,
        user: buildSupabaseUser(record.userId, record.email),
      });
      return;
    }

    sendJson(res, 400, { error: 'unsupported_grant_type' });
    return;
  }

  if (method === 'GET' && pathname === '/auth/v1/user') {
    const authHeader = String(req.headers.authorization ?? '');
    if (!authHeader.startsWith('Bearer ')) {
      sendJson(res, 401, { message: 'Auth session missing!' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = decodeJwtPayload(token);
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.session_id !== 'string' ||
      revokedSessionIds.has(payload.session_id)
    ) {
      sendJson(res, 401, { message: 'Invalid or revoked JWT' });
      return;
    }
    sendJson(
      res,
      200,
      buildSupabaseUser(payload.sub, payload.email ?? USER_A_EMAIL),
    );
    return;
  }

  if (method === 'POST' && pathname === '/auth/v1/logout') {
    const authHeader = String(req.headers.authorization ?? '');
    if (authHeader.startsWith('Bearer ')) {
      const payload = decodeJwtPayload(authHeader.slice('Bearer '.length).trim());
      if (payload?.session_id) {
        revokedSessionIds.add(payload.session_id);
      }
    }
    res.writeHead(204);
    res.end();
    return;
  }

  // Strictly reject any non-Auth route so this stub can NEVER mock /api/v1/*.
  sendJson(res, 404, { error: 'not_found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`LIVE_AUTH_STUB_READY ${BASE_URL}`);
});
