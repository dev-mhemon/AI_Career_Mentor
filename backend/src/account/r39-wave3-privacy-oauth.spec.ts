import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../auth/services/database.service.js';
import {
  redactLogPayload,
  redactSensitiveString,
  sanitizeErrorForLog,
} from '../common/redact.js';
import {
  PrivacyRetentionService,
  RETENTION_AI_OPERATIONAL_CONFIG_KEY,
  RETENTION_MENTOR_MESSAGE_CONFIG_KEY,
  RETENTION_RAW_RESPONSE_CONFIG_KEY,
} from './services/privacy-retention.service.js';
import { ProviderCleanupService } from './services/provider-cleanup.service.js';

const ENC_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('R39 Wave 3 — Privacy Retention Config, OAuth Deletion Adapters & Centralized Redaction', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('R38-PRIV-002: External OAuth revocation adapters (mocked, zero live calls)', () => {
    it('revokes Facebook permissions via Graph API DELETE only when provider confirms { success: true } and never leaks app credentials', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const service = new ProviderCleanupService(
        new ConfigService({
          PROVIDER_CLEANUP_ENCRYPTION_KEY: ENC_KEY,
          FACEBOOK_CLIENT_ID: 'fb-app-id-test',
          FACEBOOK_CLIENT_SECRET: 'fb-app-secret-test',
          FACEBOOK_GRAPH_BASE_URL: 'https://graph.facebook.test/v21.0',
        }),
        { query: vi.fn() } as unknown as DatabaseService,
      );

      const ok = await service.dispatchProviderDeletion(
        'facebook',
        '1029384756',
      );
      expect(ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://graph.facebook.test/v21.0/1029384756/permissions',
        expect.objectContaining({
          method: 'DELETE',
          headers: expect.objectContaining({
            Authorization: 'Bearer fb-app-id-test|fb-app-secret-test',
          }),
        }),
      );

      // Missing confirmation `{ success: false }` must NOT falsely report revoked
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: false }),
      });
      expect(
        await service.dispatchProviderDeletion('facebook', '1029384756'),
      ).toBe(false);

      // Missing Facebook credentials fails closed without calling fetch
      const unconfigured = new ProviderCleanupService(
        new ConfigService({ PROVIDER_CLEANUP_ENCRYPTION_KEY: ENC_KEY }),
        { query: vi.fn() } as unknown as DatabaseService,
      );
      fetchMock.mockClear();
      expect(
        await unconfigured.dispatchProviderDeletion('facebook', '1029384756'),
      ).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('revokes Google OAuth token when encrypted token payload is present, and fails closed without falsely claiming revocation when only OIDC sub exists', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
      });
      vi.stubGlobal('fetch', fetchMock);

      const service = new ProviderCleanupService(
        new ConfigService({
          PROVIDER_CLEANUP_ENCRYPTION_KEY: ENC_KEY,
          GOOGLE_OAUTH_REVOKE_URL: 'https://oauth2.googleapis.test/revoke',
        }),
        { query: vi.fn() } as unknown as DatabaseService,
      );

      // OIDC sub only (standard Supabase GoTrue storage) -> MUST NOT claim revoked
      expect(
        await service.dispatchProviderDeletion('google', 'google-oidc-sub-123'),
      ).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();

      // Encrypted OAuth token payload -> invokes POST /revoke and checks 200
      const ok = await service.dispatchProviderDeletion(
        'google',
        JSON.stringify({ token: 'ya29.mock-revocable-token' }),
      );
      expect(ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://oauth2.googleapis.test/revoke',
        expect.objectContaining({
          method: 'POST',
          body: 'token=ya29.mock-revocable-token',
        }),
      );

      // Non-200 response -> returns false (never falsely marks revoked)
      fetchMock.mockResolvedValueOnce({ ok: false, status: 400 });
      expect(
        await service.dispatchProviderDeletion(
          'google',
          JSON.stringify({ token: 'ya29.bad-token' }),
        ),
      ).toBe(false);
    });
  });

  describe('R38-PRIV-003: PrivacyRetentionService uses system_configurations + AI lag + centralized redaction', () => {
    it('reads retention windows from public.system_configurations clamped to C06 bounds and computes lag including ai_requests', async () => {
      const queries: Array<{ sql: string; params?: unknown[] }> = [];
      const now = new Date('2026-12-07T12:00:00.000Z');
      const oldAiDate = new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000); // 20d old (> 14d DB config -> 6d lag!)

      const query = vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('FROM public.system_configurations')) {
          return [
            { config_key: RETENTION_RAW_RESPONSE_CONFIG_KEY, config_value: 45 },
            {
              config_key: RETENTION_MENTOR_MESSAGE_CONFIG_KEY,
              config_value: 150, // exceeds 90d ceiling -> clamped to 90
            },
            {
              config_key: RETENTION_AI_OPERATIONAL_CONFIG_KEY,
              config_value: 14, // shortened from 30d to 14d
            },
          ];
        }
        if (sql.includes('oldest_ai')) {
          return [
            {
              oldest: null,
              oldest_raw: null,
              oldest_msg: null,
              oldest_ai: oldAiDate.toISOString(),
            },
          ];
        }
        return [{ count: 0 }];
      });

      const db = {
        query,
        serviceRoleTransaction: vi.fn(async (op) => op({ query })),
      } as unknown as DatabaseService;

      const retention = new PrivacyRetentionService(
        new ConfigService({
          RETENTION_RAW_RESPONSE_DAYS: '90',
          RETENTION_MENTOR_MESSAGE_DAYS: '90',
          RETENTION_AI_OPERATIONAL_DAYS: '30',
        }),
        db,
      );

      const resolved = await retention.resolveEffectiveRetentionDays();
      expect(resolved).toEqual({
        rawDays: 45,
        messageDays: 90,
        aiDays: 14,
        source: 'system_configurations',
      });

      const result = await retention.purgeExpiredData({ now, batchSize: 100 });
      // 20d old AI row vs 14d configured window => 6d lag (> 24h alert threshold)
      expect(result.purgeLagMs).toBe(6 * 24 * 60 * 60 * 1000);
      // Verify Step 4 ai_context_records enforces 30d/aiCutoff ceiling too
      const ctxQuery = queries.find((q) =>
        q.sql.includes('FROM public.ai_context_records'),
      );
      expect(ctxQuery?.sql).toContain('OR created_at <= $2');
    });

    it('sanitizes connection strings, secrets, and PII in centralized redaction helpers', () => {
      const raw =
        'Connection failed for postgres://admin:supersecret@db.internal:5432/app token=abc123 user=alice@example.com phone=01712345678';
      const redacted = redactSensitiveString(raw);
      expect(redacted).not.toContain('supersecret');
      expect(redacted).not.toContain('abc123');
      expect(redacted).not.toContain('alice@example.com');
      expect(redacted).not.toContain('01712345678');

      const sanitizedErr = sanitizeErrorForLog(new Error(raw));
      expect(sanitizedErr.message).not.toContain('supersecret');

      const payload = redactLogPayload({
        password: 'plain-password',
        authorization: 'Bearer secret-jwt',
        safe: 'ok',
      }) as Record<string, unknown>;
      expect(payload).toEqual({
        password: '[REDACTED]',
        authorization: '[REDACTED]',
        safe: 'ok',
      });
    });
  });
});
