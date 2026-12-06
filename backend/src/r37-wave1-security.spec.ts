import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ReauthVerificationService } from './account/services/reauth-verification.service.js';
import type { DatabaseService } from './auth/services/database.service.js';
import { AuthService } from './auth/services/auth.service.js';
import { AuthAbuseControl } from './auth/abuse-control/abuse-control.service.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
});
const PUBLIC_KEY_PEM = publicKey
  .export({ type: 'spki', format: 'pem' })
  .toString();

function signEs256Jwt(
  payload: Record<string, unknown>,
  headerOverrides: Record<string, unknown> = {},
): string {
  const header = {
    alg: 'ES256',
    typ: 'JWT',
    kid: 'test-kid-1',
    ...headerOverrides,
  };
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = cryptoSign('sha256', Buffer.from(`${h}.${p}`), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${h}.${p}.${sig}`;
}

class TestableReauthVerificationService extends ReauthVerificationService {
  protected override async getSigningPublicKey(): Promise<string> {
    return PUBLIC_KEY_PEM;
  }
}

describe('R37 Wave 1 Security Remediation', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const sessionId = '22222222-2222-4222-8222-222222222222';
  const supabaseUrl = 'http://127.0.0.1:56321';

  const makeConfig = (): ConfigService =>
    ({
      get: (key: string) => {
        if (key === 'SUPABASE_URL') return supabaseUrl;
        if (key === 'SUPABASE_ANON_KEY') return 'test-anon-key';
        return undefined;
      },
    }) as unknown as ConfigService;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('R37-002 — ReauthVerificationService cryptographic & freshness enforcement', () => {
    it('accepts a fresh ES256-signed OAuth reauth_token for an OAuth-only account distinct from ambient token', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = signEs256Jwt({
        sub: userId,
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 30,
        exp: now + 3600,
        amr: [{ method: 'oauth', timestamp: now - 30 }],
      });
      const db = {
        query: vi
          .fn()
          .mockResolvedValueOnce([{ has_password: false }])
          .mockResolvedValueOnce([{ provider: 'google' }]),
      } as unknown as DatabaseService;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ id: userId }), { status: 200 }),
      );

      const service = new TestableReauthVerificationService(makeConfig(), db);
      await expect(
        service.verifyReauthentication(userId, {
          reauth_token: token,
          ambient_access_token: 'different-ambient-token',
        }),
      ).resolves.toBeUndefined();
    });

    it('rejects reusing the ambient Bearer access token as reauth_token', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = signEs256Jwt({
        sub: userId,
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 10,
        exp: now + 3600,
        amr: [{ method: 'oauth', timestamp: now - 10 }],
      });
      const db = { query: vi.fn() } as unknown as DatabaseService;
      const service = new TestableReauthVerificationService(makeConfig(), db);

      await expect(
        service.verifyReauthentication(userId, {
          reauth_token: token,
          ambient_access_token: token,
        }),
      ).rejects.toMatchObject({
        status: 401,
        response: { code: 'REAUTH_REQUIRED' },
      });
      expect(db.query).not.toHaveBeenCalled();
    });

    it('rejects reauth_token for password-equipped accounts', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = signEs256Jwt({
        sub: userId,
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 10,
        exp: now + 3600,
        amr: [{ method: 'oauth', timestamp: now - 10 }],
      });
      const db = {
        query: vi
          .fn()
          .mockResolvedValueOnce([{ has_password: true }])
          .mockResolvedValueOnce([
            { provider: 'email' },
            { provider: 'google' },
          ]),
      } as unknown as DatabaseService;

      const service = new TestableReauthVerificationService(makeConfig(), db);
      await expect(
        service.verifyReauthentication(userId, { reauth_token: token }),
      ).rejects.toMatchObject({
        status: 401,
        response: { code: 'REAUTH_REQUIRED' },
      });
    });

    it('rejects stale reauth_token older than 5 minutes', async () => {
      const now = Math.floor(Date.now() / 1000);
      const staleToken = signEs256Jwt({
        sub: userId,
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 600,
        exp: now + 3000,
        amr: [{ method: 'oauth', timestamp: now - 600 }],
      });
      const db = {
        query: vi
          .fn()
          .mockResolvedValueOnce([{ has_password: false }])
          .mockResolvedValueOnce([{ provider: 'google' }]),
      } as unknown as DatabaseService;

      const service = new TestableReauthVerificationService(makeConfig(), db);
      await expect(
        service.verifyReauthentication(userId, { reauth_token: staleToken }),
      ).rejects.toMatchObject({
        status: 401,
        response: { code: 'REAUTH_REQUIRED' },
      });
    });

    it('rejects non-OAuth amr, wrong user sub, or tampered signature', async () => {
      const now = Math.floor(Date.now() / 1000);
      const passwordAmrToken = signEs256Jwt({
        sub: userId,
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 10,
        exp: now + 3600,
        amr: [{ method: 'password', timestamp: now - 10 }],
      });
      const wrongUserToken = signEs256Jwt({
        sub: '99999999-9999-4999-8999-999999999999',
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        session_id: sessionId,
        iat: now - 10,
        exp: now + 3600,
        amr: [{ method: 'oauth', timestamp: now - 10 }],
      });
      const tampered = `${passwordAmrToken.slice(0, -4)}AAAA`;

      for (const badToken of [passwordAmrToken, wrongUserToken, tampered]) {
        const db = {
          query: vi
            .fn()
            .mockResolvedValueOnce([{ has_password: false }])
            .mockResolvedValueOnce([{ provider: 'google' }]),
        } as unknown as DatabaseService;
        const service = new TestableReauthVerificationService(makeConfig(), db);
        await expect(
          service.verifyReauthentication(userId, { reauth_token: badToken }),
        ).rejects.toMatchObject({
          status: 401,
          response: { code: 'REAUTH_REQUIRED' },
        });
      }
    });
  });

  describe('R37-029 — No plaintext password leakage in database error logs', () => {
    it('logs sanitized error metadata without plaintext password when phone DB fallback fails', async () => {
      const secretPassword = 'SuperSecretPassword!98765';
      const queryFailedError = Object.assign(new Error('pg query failed'), {
        name: 'QueryFailedError',
        code: '57014',
        parameters: [userId, secretPassword],
      });
      const db = {
        query: vi
          .fn()
          .mockResolvedValueOnce([{ email: null, phone: '+8801712345678' }])
          .mockRejectedValueOnce(queryFailedError),
      } as unknown as DatabaseService;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error_code: 'phone_provider_disabled' }),
          {
            status: 400,
          },
        ),
      );
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});

      const service = new TestableReauthVerificationService(makeConfig(), db);
      await expect(
        service.verifyReauthentication(userId, { password: secretPassword }),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const loggedPayload = JSON.stringify(errorSpy.mock.calls);
      expect(loggedPayload).not.toContain(secretPassword);
      expect(loggedPayload).toContain('QueryFailedError');
      expect(loggedPayload).toContain('57014');
    });
  });

  describe('R37-014 — Pre-DB / pre-GoTrue IP quotas on refresh, verify, and reset-password', () => {
    it('enforces IP quota on refresh before contacting GoTrue and fails closed when Redis is unavailable', async () => {
      const abuse = new AuthAbuseControl(undefined);
      const db = { query: vi.fn() } as unknown as DatabaseService;
      const authService = new AuthService(db, makeConfig(), abuse, {} as any);
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      await expect(
        authService.refresh({ refresh_token: 'rt-123' }, {
          ip: '198.51.100.10',
        } as any),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });
      expect(fetchSpy).not.toHaveBeenCalled();

      await expect(
        authService.verifyEmail({ email: 'user@example.com', code: '123456' }, {
          ip: '198.51.100.10',
        } as any),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });
      expect(db.query).not.toHaveBeenCalled();

      await expect(
        authService.verifyPhone({ phone: '+8801712345678', code: '123456' }, {
          ip: '198.51.100.10',
        } as any),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });
      expect(db.query).not.toHaveBeenCalled();

      await expect(
        authService.resetPassword(
          {
            identifier: 'user@example.com',
            code: '123456',
            new_password: 'NewStrongPassword!123',
            confirm_new_password: 'NewStrongPassword!123',
          },
          {
            ip: '198.51.100.10',
            socket: { remoteAddress: '198.51.100.10' },
          } as any,
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SERVICE_UNAVAILABLE' },
      });
      expect(db.query).not.toHaveBeenCalled();
    });
  });

  describe('R37-015 — Admin bootstrap seed fails closed without strong password', () => {
    it('contains zero hardcoded admin1234 fallback and enforces >= 16-character app.admin_bootstrap_password', () => {
      const seedPath = resolve(
        process.cwd(),
        '..',
        'supabase',
        'seeds',
        'admin_bootstrap.sql',
      );
      const sql = readFileSync(seedPath, 'utf8');
      expect(sql).not.toContain('admin1234');
      expect(sql).toMatch(
        /IF v_initial_password IS NULL THEN\s+RAISE EXCEPTION/i,
      );
      expect(sql).toMatch(/char_length\(v_initial_password\)\s*<\s*16/i);
      expect(sql).not.toMatch(
        /RAISE\s+(NOTICE|EXCEPTION)[^\n]*v_initial_password/i,
      );
    });
  });
});
