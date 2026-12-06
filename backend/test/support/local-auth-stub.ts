/**
 * Ephemeral loopback-only ES256 JWKS + minimal Supabase Auth test server for R37-028.
 *
 * Allows real `SupabaseAuthGuard` / `SupabaseStrategy` to verify genuine asymmetric ES256
 * JWT signatures via HTTP JWKS and allows `AuthService.logout` to hit `/auth/v1/logout`
 * without contacting any external service.
 */
import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';

export interface SignedSessionTokenOptions {
  sub: string;
  sessionId: string;
  email?: string;
  expiresInSeconds?: number;
  issuerOverride?: string;
  audienceOverride?: string;
  kidOverride?: string;
}

export interface LocalAuthStubHandle {
  baseUrl: string;
  jwksUrl: string;
  issuer: string;
  kid: string;
  logoutCalls: Array<{
    authorization: string | undefined;
    scope: string | null;
  }>;
  signToken: (opts: SignedSessionTokenOptions) => string;
  close: () => Promise<void>;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signEs256Jwt(
  privateKey: KeyObject,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): string {
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signer = createSign('SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign({
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export async function startLocalAuthStub(): Promise<LocalAuthStubHandle> {
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const kid = 'r37-w4-e2e-es256-key-1';
  const publicJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid,
    use: 'sig',
    alg: 'ES256',
  };

  const logoutCalls: Array<{
    authorization: string | undefined;
    scope: string | null;
  }> = [];

  const server: Server = createServer(
    (req: IncomingMessage, res: ServerResponse) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (
        req.method === 'GET' &&
        reqUrl.pathname === '/auth/v1/.well-known/jwks.json'
      ) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/auth/v1/logout') {
        logoutCalls.push({
          authorization: req.headers.authorization,
          scope: reqUrl.searchParams.get('scope'),
        });
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/auth/v1/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found' }));
    },
  );

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind local auth stub server');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const issuer = `${baseUrl}/auth/v1`;
  const jwksUrl = `${issuer}/.well-known/jwks.json`;

  return {
    baseUrl,
    jwksUrl,
    issuer,
    kid,
    logoutCalls,
    signToken(opts: SignedSessionTokenOptions): string {
      const now = Math.floor(Date.now() / 1000);
      const exp = now + (opts.expiresInSeconds ?? 3600);
      return signEs256Jwt(
        privateKey,
        {
          alg: 'ES256',
          typ: 'JWT',
          kid: opts.kidOverride ?? kid,
        },
        {
          sub: opts.sub,
          session_id: opts.sessionId,
          email: opts.email ?? 'learner@example.com',
          aud: opts.audienceOverride ?? 'authenticated',
          iss: opts.issuerOverride ?? issuer,
          role: 'authenticated',
          iat: now,
          exp,
        },
      );
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
