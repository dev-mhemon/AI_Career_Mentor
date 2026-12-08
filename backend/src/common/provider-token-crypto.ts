import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { fail } from './http.js';
import { isProductionEnvironment } from '../config.js';

const TEST_FALLBACK_ENCRYPTION_KEY = Buffer.from(
  '01234567890123456789012345678901',
  'utf8',
);

export const AEAD_CIPHERTEXT_PATTERN =
  /^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;

/**
 * Resolves the 32-byte AES-256-GCM encryption key for OAuth provider cleanup
 * references and ephemeral provider revocation tokens (`R35`, `R39-REV-003`).
 * Fails closed outside explicit `test` / `development` environments.
 */
export function resolveProviderCleanupEncryptionKey(
  config?: Pick<ConfigService, 'get'>,
): Buffer {
  const rawKey =
    config?.get<string>('PROVIDER_CLEANUP_ENCRYPTION_KEY') ??
    process.env.PROVIDER_CLEANUP_ENCRYPTION_KEY;

  const envSource = config ?? process.env;
  const isProd = isProductionEnvironment(envSource);
  const nodeEnv = (
    config?.get<string>('NODE_ENV') ?? process.env.NODE_ENV
  )?.trim();

  if (
    rawKey !== undefined &&
    rawKey !== null &&
    String(rawKey).trim().length > 0
  ) {
    const keyStr = String(rawKey).trim();
    if (isProd && keyStr.startsWith('replace_')) {
      fail(
        503,
        'SERVICE_UNAVAILABLE',
        'Provider cleanup encryption key must not use placeholder values',
      );
    }
    if (keyStr.length === 64 && /^[0-9a-f]+$/i.test(keyStr)) {
      return Buffer.from(keyStr, 'hex');
    }
    const keyBuffer = Buffer.from(keyStr, 'utf8');
    if (keyBuffer.byteLength >= 32) {
      return keyBuffer.subarray(0, 32);
    }
    fail(
      503,
      'SERVICE_UNAVAILABLE',
      'Provider cleanup encryption key must be at least 32 bytes',
    );
  }

  if (isProd || (nodeEnv !== 'test' && nodeEnv !== 'development')) {
    fail(
      503,
      'SERVICE_UNAVAILABLE',
      'Provider cleanup encryption key is not configured',
    );
  }

  return TEST_FALLBACK_ENCRYPTION_KEY;
}

/**
 * Encrypts a sensitive provider token or reference with AES-256-GCM bound to AAD context.
 */
export function encryptProviderPayload(
  aadContext: string,
  plaintext: string,
  config?: Pick<ConfigService, 'get'>,
): string {
  if (!plaintext || typeof plaintext !== 'string') {
    fail(400, 'INVALID_FORMAT', 'Provider payload must be a non-empty string');
  }
  const key = resolveProviderCleanupEncryptionKey(config);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aadContext, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM ciphertext previously produced by `encryptProviderPayload`.
 */
export function decryptProviderPayload(
  aadContext: string,
  formattedCiphertext: string,
  config?: Pick<ConfigService, 'get'>,
): string {
  if (!AEAD_CIPHERTEXT_PATTERN.test(formattedCiphertext)) {
    fail(
      400,
      'INVALID_FORMAT',
      'Malformed AEAD ciphertext for provider payload',
    );
  }
  const [, ivHex, tagHex, cipherHex] = formattedCiphertext.split(':');
  const key = resolveProviderCleanupEncryptionKey(config);
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAAD(Buffer.from(aadContext, 'utf8'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    fail(
      400,
      'INVALID_FORMAT',
      'Failed to authenticate encrypted provider payload',
    );
  }
}
