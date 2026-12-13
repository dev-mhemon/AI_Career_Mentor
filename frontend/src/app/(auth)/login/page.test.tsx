import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { redirect } from 'next/navigation';
import { UnauthorizedError } from '@/lib/api/client';
import LoginPage from './page';

const mockGetSession = vi.fn();
const mockGetCurrentUserState = vi.fn();
const mockCreateSupabaseServerClient = vi.fn();
const mockLoginForm = vi.fn();
const mockCookieGet = vi.fn();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: mockCookieGet,
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async (options?: { readOnly?: boolean }) => {
    mockCreateSupabaseServerClient(options);
    return {
      auth: {
        getSession: mockGetSession,
      },
    };
  },
}));

vi.mock('@/lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/client')>();
  return {
    ...actual,
    getCurrentUserState: (...args: unknown[]) => mockGetCurrentUserState(...args),
  };
});

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

vi.mock('@/components/auth/login-form', () => ({
  LoginForm: ({
    initialError,
    initialErrorKey,
    successMessage,
    toastMessage,
    initialRememberedLogin,
    initialOAuthHint,
    initialResetLogin,
    initialChannel,
    clearSavedLogin,
    nextPath,
  }: {
    initialError?: string;
    initialErrorKey?: string;
    successMessage?: string;
    toastMessage?: string;
    initialRememberedLogin?: unknown;
    initialOAuthHint?: unknown;
    initialResetLogin?: unknown;
    initialChannel?: string;
    clearSavedLogin?: boolean;
    nextPath?: string;
  }) => {
    mockLoginForm({
      initialError,
      ...(initialErrorKey !== undefined ? { initialErrorKey } : {}),
      successMessage,
      toastMessage,
      initialRememberedLogin,
      initialOAuthHint,
      initialResetLogin,
      initialChannel,
      clearSavedLogin,
      ...(nextPath !== undefined ? { nextPath } : {}),
    });
    return (
      <div data-testid="login-form">
        {initialError && <div data-testid="initial-error">{initialError}</div>}
        {successMessage && <div data-testid="success-message">{successMessage}</div>}
        {toastMessage && <div data-testid="toast-message">{toastMessage}</div>}
      </div>
    );
  },
}));

describe('LoginPage Server Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects authenticated users immediately to /dashboard before rendering form HTML', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'valid-token',
          refresh_token: 'valid-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'test@example.com',
        phone: null,
        role: 'USER',
        status: 'active',
        verified_contact: true,
        linked_providers: ['email'],
      },
      profile_complete: true,
      focus_roadmap_id: null,
      effective_access: {},
      can_delete_account: true,
    });

    await expect(LoginPage({})).rejects.toThrow('NEXT_REDIRECT:/dashboard');
    expect(mockCreateSupabaseServerClient).toHaveBeenCalledWith({ readOnly: true });
    expect(redirect).toHaveBeenCalledWith('/dashboard');
    expect(mockLoginForm).not.toHaveBeenCalled();
  });

  it('redirects already-authenticated active ADMIN users immediately to /admin (never /dashboard)', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'admin-token',
          refresh_token: 'admin-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockResolvedValue({
      user: {
        id: '99999999-9999-4999-8999-999999999999',
        email: 'admin@mentor.com',
        phone: null,
        role: 'ADMIN',
        status: 'active',
        verified_contact: true,
        linked_providers: ['email'],
      },
      profile_complete: false,
      focus_roadmap_id: null,
      effective_access: {},
      can_delete_account: true,
    });

    await expect(LoginPage({})).rejects.toThrow('NEXT_REDIRECT:/admin');
    expect(redirect).toHaveBeenCalledWith('/admin');
    expect(mockLoginForm).not.toHaveBeenCalled();
  });

  it('renders /login?error=sync_failed error message instead of redirecting even if a session exists', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'valid-token',
          refresh_token: 'valid-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'test@example.com',
        phone: null,
        role: 'USER',
        status: 'active',
        verified_contact: true,
        linked_providers: ['email'],
      },
      profile_complete: true,
      focus_roadmap_id: null,
      effective_access: {},
      can_delete_account: true,
    });

    const jsx = await LoginPage({
      searchParams: Promise.resolve({ error: 'sync_failed' }),
    });
    render(jsx);

    expect(redirect).not.toHaveBeenCalled();
    expect(mockGetCurrentUserState).not.toHaveBeenCalled();
    expect(screen.getByTestId('initial-error')).toHaveTextContent(
      'Account synchronization failed. Please contact support.',
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialErrorKey: 'auth.login.syncFailedError',
      }),
    );
  });

  it('renders login form when Supabase session exists but backend returns UnauthorizedError', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'stale-token',
          refresh_token: 'stale-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockRejectedValue(new UnauthorizedError('Unauthorized'));

    const jsx = await LoginPage({});
    render(jsx);

    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('login-form')).toBeInTheDocument();
  });

  it('renders login form without alerts when unauthenticated and no search params', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: null },
    });

    const jsx = await LoginPage({});
    render(jsx);

    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sign In');
    expect(screen.queryByTestId('initial-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('success-message')).not.toBeInTheDocument();
  });

  it('renders login form safely when Supabase getSession rejects', async () => {
    mockGetSession.mockRejectedValue(new Error('Network error'));

    const jsx = await LoginPage({});
    render(jsx);

    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('login-form')).toBeInTheDocument();
  });

  it('forwards deletion toastMessage without inline success banner when searchParams.deleted is true or notice=account_deleted', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    render(
      await LoginPage({
        searchParams: Promise.resolve({ deleted: 'true' }),
      }),
    );

    expect(screen.getByTestId('toast-message')).toHaveTextContent(
      'Your account has been permanently deleted.',
    );
    expect(screen.queryByTestId('success-message')).not.toBeInTheDocument();

    render(
      await LoginPage({
        searchParams: Promise.resolve({ notice: 'account_deleted' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        successMessage: undefined,
        toastMessage: 'Your account has been permanently deleted.',
        clearSavedLogin: true,
        initialRememberedLogin: null,
      }),
    );

    // Cookie-only fallback clears remembered login without re-triggering URL toast on refresh
    mockCookieGet.mockImplementation((name: string) =>
      name === 'account_deleted' ? { value: 'true' } : undefined,
    );
    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        successMessage: undefined,
        toastMessage: undefined,
        clearSavedLogin: true,
        initialRememberedLogin: null,
      }),
    );
  });

  it('renders password reset success message when searchParams.reset is success', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    const jsx = await LoginPage({
      searchParams: Promise.resolve({ reset: 'success' }),
    });
    render(jsx);

    const successEl = screen.getByTestId('success-message');
    expect(successEl).toHaveTextContent('Password reset successfully.');
  });

  it('forwards remembered phone/email login hint from mentor_login_hint cookie and clears on deleted=true', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockCookieGet.mockImplementation((name: string) =>
      name === 'mentor_login_hint'
        ? {
            value: JSON.stringify({
              channel: 'phone',
              identifier: '01629795421',
              rememberMe: true,
            }),
          }
        : undefined,
    );

    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialRememberedLogin: {
          channel: 'phone',
          identifier: '01629795421',
          rememberMe: true,
        },
        clearSavedLogin: false,
      }),
    );

    render(
      await LoginPage({
        searchParams: Promise.resolve({ deleted: '1' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialRememberedLogin: null,
        clearSavedLogin: true,
        toastMessage: 'Your account has been permanently deleted.',
        successMessage: undefined,
      }),
    );
  });

  it('passes initialRememberedLogin as undefined (never null) when cookie is absent or invalid and not deleted', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockCookieGet.mockReturnValue(undefined);

    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialRememberedLogin: undefined,
        clearSavedLogin: false,
      }),
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === 'mentor_login_hint' ? { value: '{broken-json' } : undefined,
    );
    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialRememberedLogin: undefined,
        initialOAuthHint: undefined,
        clearSavedLogin: false,
      }),
    );
  });

  it('forwards mentor_oauth_hint cookie to LoginForm and clears it to null when deleted=1', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const oauthHint = {
      provider: 'google',
      displayName: 'Mehedi',
      email: 'mehedi@example.com',
      avatarUrl: 'https://lh3.googleusercontent.com/avatar.png',
    };
    mockCookieGet.mockImplementation((name: string) =>
      name === 'mentor_oauth_hint'
        ? { value: JSON.stringify(oauthHint) }
        : undefined,
    );

    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialOAuthHint: oauthHint,
        clearSavedLogin: false,
      }),
    );

    render(
      await LoginPage({
        searchParams: Promise.resolve({ deleted: '1' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialOAuthHint: null,
        initialRememberedLogin: null,
        clearSavedLogin: true,
      }),
    );
  });

  it('forwards phone/email post-reset prefill and channel on reset=success while ignoring mismatched or non-reset cookies', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    // Phone password reset redirect
    mockCookieGet.mockImplementation((name: string) =>
      name === 'mentor_post_reset_login_hint'
        ? {
            value: JSON.stringify({
              channel: 'phone',
              identifier: '+8801712345678',
            }),
          }
        : undefined,
    );
    render(
      await LoginPage({
        searchParams: Promise.resolve({ reset: 'success', channel: 'phone' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialResetLogin: { channel: 'phone', identifier: '01712345678' },
        initialChannel: 'phone',
      }),
    );

    // Mismatched channel query param drops the cookie so phone never leaks to email
    render(
      await LoginPage({
        searchParams: Promise.resolve({ reset: 'success', channel: 'email' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialResetLogin: undefined,
        initialChannel: 'email',
      }),
    );

    // Direct /login navigation without reset=success ignores post-reset cookie
    render(await LoginPage({}));
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialResetLogin: undefined,
        initialChannel: undefined,
      }),
    );

    // Email password reset redirect
    mockCookieGet.mockImplementation((name: string) =>
      name === 'mentor_post_reset_login_hint'
        ? {
            value: JSON.stringify({
              channel: 'email',
              identifier: 'User@Example.com',
            }),
          }
        : undefined,
    );
    render(
      await LoginPage({
        searchParams: Promise.resolve({ reset: 'success', channel: 'email' }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialResetLogin: { channel: 'email', identifier: 'user@example.com' },
        initialChannel: 'email',
      }),
    );
  });

  it('forwards validated next return paths for job recovery, redirects authenticated learners there, and rejects unsafe or admin next paths', async () => {
    const clarifyNext = '/onboarding/clarify?goalId=goal-1&jobId=job-1';

    // Unauthenticated user gets safe nextPath passed into LoginForm
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    render(
      await LoginPage({
        searchParams: Promise.resolve({ next: clarifyNext }),
      }),
    );
    expect(mockLoginForm).toHaveBeenLastCalledWith(
      expect.objectContaining({ nextPath: clarifyNext }),
    );

    // Malicious/open-redirect next param is stripped
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    render(
      await LoginPage({
        searchParams: Promise.resolve({ next: 'https://evil.example/phish' }),
      }),
    );
    expect(mockLoginForm.mock.calls.at(-1)?.[0]).not.toHaveProperty('nextPath');

    // Already-authenticated learner redirects straight back to the validated job URL
    mockGetSession.mockResolvedValueOnce({
      data: {
        session: {
          access_token: 'valid-token',
          refresh_token: 'valid-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockResolvedValueOnce({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'test@example.com',
        phone: null,
        role: 'USER',
        status: 'active',
        verified_contact: true,
        linked_providers: ['email'],
      },
      profile_complete: true,
      focus_roadmap_id: null,
      effective_access: {},
      can_delete_account: true,
    });
    await expect(
      LoginPage({
        searchParams: Promise.resolve({ next: clarifyNext }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:${clarifyNext}`);

    // Already-authenticated admin still redirects strictly to /admin
    mockGetSession.mockResolvedValueOnce({
      data: {
        session: {
          access_token: 'admin-token',
          refresh_token: 'admin-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockResolvedValueOnce({
      user: {
        id: '99999999-9999-4999-8999-999999999999',
        email: 'admin@mentor.com',
        phone: null,
        role: 'ADMIN',
        status: 'active',
        verified_contact: true,
        linked_providers: ['email'],
      },
      profile_complete: false,
      focus_roadmap_id: null,
      effective_access: {},
      can_delete_account: true,
    });
    await expect(
      LoginPage({
        searchParams: Promise.resolve({ next: clarifyNext }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/admin');
  });
});
