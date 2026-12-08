import { isEmail } from 'class-validator';
import { fail } from '../common/http.js';

/** C05's shared registration shape remains valid for both email and phone. */
export interface RegisterRequestDTO {
  email?: string | null;
  phone?: string | null;
  password: string;
  confirm_password: string;
  privacy_consent: true;
}

export interface ResendVerificationDTO {
  channel: 'email' | 'phone';
  contact: string;
}

export interface NormalizedContact {
  channel: 'email' | 'phone';
  identifier: string;
}

export interface LoginRequestDTO extends NormalizedContact {
  password: string;
}

function invalid(
  field: string,
  message: string,
  code = 'VALIDATION_FAILED',
): never {
  fail(422, 'VALIDATION_FAILED', 'Invalid request', [{ field, code, message }]);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('body', 'Expected an object');
  return value as Record<string, unknown>;
}

function keys(value: Record<string, unknown>, allowed: string[]): void {
  const extra = Object.keys(value).find((key) => !allowed.includes(key));
  if (extra) invalid(extra, 'Field is not allowed');
}

function invalidPhone(field: 'phone' | 'contact' | 'identifier'): never {
  fail(422, 'INVALID_PHONE_NUMBER', 'Enter a Bangladesh mobile number', [
    {
      field,
      code: 'INVALID_PHONE_NUMBER',
      message: 'Enter a Bangladesh mobile number',
    },
  ]);
}

export function normalizeContact(
  channel: 'email' | 'phone',
  value: unknown,
  field: 'email' | 'phone' | 'contact' | 'identifier' = 'contact',
): NormalizedContact {
  if (typeof value !== 'string') {
    if (channel === 'phone')
      invalidPhone(field as 'phone' | 'contact' | 'identifier');
    invalid(field, 'Enter a valid contact');
  }
  if (channel === 'email') {
    const identifier = value.trim().toLowerCase();
    if (identifier.length > 254 || !isEmail(identifier))
      invalid(field, 'Enter a valid email address');
    return { channel, identifier };
  }
  const compact = value.trim();
  const identifier = /^01[3-9][0-9]{8}$/.test(compact)
    ? `+88${compact}`
    : compact;
  if (!/^\+8801[3-9][0-9]{8}$/.test(identifier))
    invalidPhone(field as 'phone' | 'contact' | 'identifier');
  return { channel, identifier };
}

export function normalizeRegisterRequest(
  value: unknown,
  minimumPasswordLength = 8,
): RegisterRequestDTO & NormalizedContact {
  if (
    !Number.isSafeInteger(minimumPasswordLength) ||
    minimumPasswordLength < 8 ||
    minimumPasswordLength > 128
  )
    throw new Error('Invalid registration password minimum');
  const input = object(value);
  keys(input, [
    'email',
    'phone',
    'password',
    'confirm_password',
    'privacy_consent',
  ]);
  const hasEmail = input.email !== undefined && input.email !== null;
  const hasPhone = input.phone !== undefined && input.phone !== null;
  if (hasEmail === hasPhone)
    invalid('email', 'Provide exactly one of email or phone');
  const channel = hasEmail ? 'email' : 'phone';
  const contact = normalizeContact(channel, input[channel], channel);
  if (
    typeof input.password !== 'string' ||
    input.password.length < minimumPasswordLength ||
    input.password.length > 128 ||
    /^[0-9]+$/.test(input.password)
  )
    fail(422, 'PASSWORD_POLICY_FAILED', 'Password does not meet policy', [
      {
        field: 'password',
        code: 'PASSWORD_POLICY_FAILED',
        message: `Use ${minimumPasswordLength}–128 characters and a nonnumeric password`,
      },
    ]);
  if (input.confirm_password !== input.password)
    invalid('confirm_password', 'Passwords do not match', 'PASSWORD_MISMATCH');
  if (input.privacy_consent !== true)
    invalid('privacy_consent', 'Privacy consent is required');
  return {
    email: channel === 'email' ? contact.identifier : null,
    phone: channel === 'phone' ? contact.identifier : null,
    password: input.password,
    confirm_password: input.confirm_password as string,
    privacy_consent: true,
    ...contact,
  };
}

export function normalizeResendRequest(value: unknown): NormalizedContact {
  const input = object(value);
  keys(input, ['channel', 'contact']);
  if (input.channel !== 'email' && input.channel !== 'phone')
    invalid('channel', 'Choose email or phone', 'INVALID_ENUM_VALUE');
  return normalizeContact(input.channel, input.contact);
}

export function normalizeLoginRequest(value: unknown): LoginRequestDTO {
  const input = object(value);
  keys(input, ['identifier', 'password']);
  if (typeof input.identifier !== 'string')
    invalid('identifier', 'Enter an email address or Bangladesh mobile number');
  const channel = input.identifier.includes('@') ? 'email' : 'phone';
  const contact = normalizeContact(channel, input.identifier, 'contact');
  if (
    typeof input.password !== 'string' ||
    input.password.length < 1 ||
    input.password.length > 128
  )
    invalid('password', 'Enter a password');
  return { ...contact, password: input.password };
}

export interface VerifyEmailRequestDTO {
  email: string;
  code: string;
}

export function normalizeVerifyEmailRequest(
  value: unknown,
): VerifyEmailRequestDTO {
  const input = object(value);
  keys(input, ['email', 'code']);
  const contact = normalizeContact('email', input.email, 'email');
  if (typeof input.code !== 'string') {
    invalid('code', 'Verification code must contain six digits');
  }
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    invalid('code', 'Verification code must contain six digits');
  }
  return { email: contact.identifier, code };
}

/**
 * Request payload for phone verification (EP-A03).
 */
export interface VerifyPhoneRequestDTO {
  phone: string;
  code: string;
}

/**
 * Validates and normalizes phone verification request into E.164 phone and 6-digit code.
 */
export function normalizeVerifyPhoneRequest(
  value: unknown,
): VerifyPhoneRequestDTO {
  const input = object(value);
  keys(input, ['phone', 'code']);
  const contact = normalizeContact('phone', input.phone, 'phone');
  if (typeof input.code !== 'string') {
    invalid('code', 'Verification code must contain six digits');
  }
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    invalid('code', 'Verification code must contain six digits');
  }
  return { phone: contact.identifier, code };
}

export interface RefreshTokenRequestDTO {
  refresh_token: string;
}

export function normalizeRefreshTokenRequest(
  value: unknown,
): RefreshTokenRequestDTO {
  const input = object(value);
  keys(input, ['refresh_token']);
  if (
    typeof input.refresh_token !== 'string' ||
    input.refresh_token.trim().length === 0
  ) {
    invalid('refresh_token', 'refresh_token is required');
  }
  return { refresh_token: input.refresh_token.trim() };
}

export interface ForgotPasswordRequestDTO {
  identifier: string;
}

export function normalizeForgotPasswordRequest(
  value: unknown,
): NormalizedContact {
  const input = object(value);
  keys(input, ['identifier']);
  if (typeof input.identifier !== 'string') {
    invalid('identifier', 'Enter an email address or Bangladesh mobile number');
  }
  const channel = input.identifier.includes('@') ? 'email' : 'phone';
  return normalizeContact(channel, input.identifier, 'identifier');
}

export interface ResetPasswordRequestDTO extends NormalizedContact {
  code: string;
  new_password: string;
  confirm_new_password: string;
}

export function normalizeResetPasswordRequest(
  value: unknown,
  minimumPasswordLength = 8,
): ResetPasswordRequestDTO {
  if (
    !Number.isSafeInteger(minimumPasswordLength) ||
    minimumPasswordLength < 8 ||
    minimumPasswordLength > 128
  )
    throw new Error('Invalid reset password minimum');
  const input = object(value);
  keys(input, ['identifier', 'code', 'new_password', 'confirm_new_password']);
  if (typeof input.identifier !== 'string') {
    invalid('identifier', 'Enter an email address or Bangladesh mobile number');
  }
  const channel = input.identifier.includes('@') ? 'email' : 'phone';
  const contact = normalizeContact(channel, input.identifier, 'identifier');

  if (typeof input.code !== 'string') {
    invalid('code', 'Verification code must contain six digits');
  }
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    invalid('code', 'Verification code must contain six digits');
  }

  if (
    typeof input.new_password !== 'string' ||
    input.new_password.length < minimumPasswordLength ||
    input.new_password.length > 128 ||
    /^[0-9]+$/.test(input.new_password)
  )
    fail(422, 'PASSWORD_POLICY_FAILED', 'Password does not meet policy', [
      {
        field: 'new_password',
        code: 'PASSWORD_POLICY_FAILED',
        message: `Use ${minimumPasswordLength}–128 characters and a nonnumeric password`,
      },
    ]);

  if (input.confirm_new_password !== input.new_password)
    invalid(
      'confirm_new_password',
      'Passwords do not match',
      'PASSWORD_MISMATCH',
    );

  return {
    ...contact,
    code,
    new_password: input.new_password,
    confirm_new_password: input.confirm_new_password as string,
  };
}

/**
 * Request payload for linking a social OAuth identity (EP-A11).
 */
export interface LinkIdentityRequestDTO {
  provider: 'google' | 'facebook';
  provider_revocation_token?: string;
}

/**
 * Validates and normalizes social identity linking request (EP-A11).
 */
export function normalizeLinkIdentityRequest(
  value: unknown,
): LinkIdentityRequestDTO {
  const input = object(value);
  keys(input, ['provider', 'provider_revocation_token']);
  const provider =
    typeof input.provider === 'string'
      ? input.provider.trim().toLowerCase()
      : input.provider;
  if (provider !== 'google' && provider !== 'facebook') {
    invalid('provider', 'Choose google or facebook', 'INVALID_ENUM_VALUE');
  }
  let providerRevocationToken: string | undefined;
  if (input.provider_revocation_token !== undefined) {
    if (
      typeof input.provider_revocation_token !== 'string' ||
      input.provider_revocation_token.trim().length === 0 ||
      input.provider_revocation_token.trim().length > 4096
    ) {
      invalid(
        'provider_revocation_token',
        'Invalid provider revocation token',
        'INVALID_FORMAT',
      );
    }
    providerRevocationToken = input.provider_revocation_token.trim();
  }
  return providerRevocationToken
    ? { provider, provider_revocation_token: providerRevocationToken }
    : { provider };
}

/**
 * Request payload for adding a verified contact (EP-A12).
 */
export interface AddContactRequestDTO {
  channel: 'email' | 'phone';
  contact: string;
}

/**
 * Validates and normalizes add-contact request into channel and normalized contact (EP-A12).
 */
export function normalizeAddContactRequest(value: unknown): NormalizedContact {
  const input = object(value);
  keys(input, ['channel', 'contact']);
  const channel =
    typeof input.channel === 'string'
      ? input.channel.trim().toLowerCase()
      : input.channel;
  if (channel !== 'email' && channel !== 'phone') {
    invalid('channel', 'Choose email or phone', 'INVALID_ENUM_VALUE');
  }
  return normalizeContact(channel, input.contact, 'contact');
}
