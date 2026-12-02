import { describe, expect, it } from 'vitest';
import { sanitizeLoginNextPath } from './next-path';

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
