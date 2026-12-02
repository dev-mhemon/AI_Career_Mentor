import { describe, expect, it } from 'vitest';
import { sanitizeLoginNextPath, sanitizeLoginRedirectUrl } from './next-path';

describe('sanitizeLoginNextPath', () => {
  it('accepts allowlisted same-origin learner routes and preserves safe query strings', () => {
    expect(
      sanitizeLoginNextPath('/onboarding/clarify?goalId=goal-1&jobId=job-1'),
    ).toBe('/onboarding/clarify?goalId=goal-1&jobId=job-1');
    expect(sanitizeLoginNextPath('/roadmaps')).toBe('/roadmaps');
    expect(sanitizeLoginNextPath('/roadmaps/rm-1/draft')).toBe(
      '/roadmaps/rm-1/draft',
    );
    expect(sanitizeLoginNextPath('  /career-profile  ')).toBe(
      '/career-profile',
    );
  });

  it('rejects external URLs, protocol-relative URLs, path traversal, auth/admin routes, and control chars', () => {
    expect(sanitizeLoginNextPath(null)).toBeNull();
    expect(sanitizeLoginNextPath(undefined)).toBeNull();
    expect(sanitizeLoginNextPath('')).toBeNull();
    expect(sanitizeLoginNextPath('https://evil.example/roadmaps')).toBeNull();
    expect(sanitizeLoginNextPath('//evil.example/roadmaps')).toBeNull();
    expect(sanitizeLoginNextPath('/\\evil.example')).toBeNull();
    expect(sanitizeLoginNextPath('/onboarding/clarify/../../admin')).toBeNull();
    expect(sanitizeLoginNextPath('/admin')).toBeNull();
    expect(sanitizeLoginNextPath('/login')).toBeNull();
    expect(sanitizeLoginNextPath('/register')).toBeNull();
    expect(sanitizeLoginNextPath('javascript:alert(1)')).toBeNull();
    expect(
      sanitizeLoginNextPath('/onboarding/clarify?goalId=1\r\nSet-Cookie:a=1'),
    ).toBeNull();
  });
});

describe('sanitizeLoginRedirectUrl', () => {
  it('preserves validated /login?next=... destinations and falls back to /login for unsafe URLs', () => {
    const clarifyNext = '/onboarding/clarify?goalId=goal-1&jobId=job-1';
    expect(sanitizeLoginRedirectUrl('/login')).toBe('/login');
    expect(
      sanitizeLoginRedirectUrl(`/login?next=${encodeURIComponent(clarifyNext)}`),
    ).toBe(`/login?next=${encodeURIComponent(clarifyNext)}`);
    expect(sanitizeLoginRedirectUrl(undefined)).toBe('/login');
    expect(sanitizeLoginRedirectUrl('https://evil.example/login')).toBe('/login');
    expect(sanitizeLoginRedirectUrl('/dashboard')).toBe('/login');
    expect(
      sanitizeLoginRedirectUrl('/login?next=https%3A%2F%2Fevil.example%2Fsteal'),
    ).toBe('/login');
    expect(sanitizeLoginRedirectUrl('/login?next=%2Fadmin')).toBe('/login');
    expect(sanitizeLoginRedirectUrl('/login?next=%2Froadmaps\r\n')).toBe(
      '/login',
    );
    expect(
      sanitizeLoginRedirectUrl(
        '/login?next=%2Froadmaps%0D%0ASet-Cookie%3Aa%3D1',
      ),
    ).toBe('/login');
  });
});
