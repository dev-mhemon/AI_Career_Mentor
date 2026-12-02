const ALLOWED_LOGIN_NEXT_PREFIXES = [
  '/onboarding/clarify',
  '/roadmaps',
  '/career-profile',
  '/dashboard',
  '/today',
  '/daily-plan',
  '/progress',
  '/mentor',
  '/tech-updates',
] as const;

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const MAX_NEXT_PATH_LENGTH = 512;

/**
 * Validates and normalizes an optional post-login `next` return path to prevent open redirects.
 * Accepts only same-origin relative paths targeting allowlisted learner routes (such as
 * `/onboarding/clarify?goalId=...&jobId=...` for R17 job polling recovery after 401).
 */
export function sanitizeLoginNextPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_NEXT_PATH_LENGTH ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\')
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return null;
    }
    const { pathname, search } = parsed;
    const isAllowed = ALLOWED_LOGIN_NEXT_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (!isAllowed) {
      return null;
    }
    return `${pathname}${search}`;
  } catch {
    return null;
  }
}

/**
 * Validates a `/login` redirect target, preserving an optional `?next=` query parameter
 * only when `next` passes `sanitizeLoginNextPath`. Falls back to `'/login'`.
 */
export function sanitizeLoginRedirectUrl(raw: unknown): string {
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) {
    return '/login';
  }
  const trimmed = raw.trim();
  if (trimmed === '/login') {
    return '/login';
  }
  if (!trimmed.startsWith('/login?') || trimmed.includes('\\')) {
    return '/login';
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost' || parsed.pathname !== '/login') {
      return '/login';
    }
    const safeNext = sanitizeLoginNextPath(parsed.searchParams.get('next'));
    return safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login';
  } catch {
    return '/login';
  }
}
