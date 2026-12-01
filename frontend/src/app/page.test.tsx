import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { UnauthorizedError } from '@/lib/api/client';
import { I18nProvider } from '@/lib/i18n';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import LandingPage from './page';

const mockGetSession = vi.fn();
const mockGetCurrentUserState = vi.fn();
const mockCreateSupabaseServerClient = vi.fn();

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

describe('LandingPage Server Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Sign In and Get Started Free in header pointing to /login and /register when unauthenticated', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: null },
    });

    const jsx = await LandingPage();
    render(jsx);

    expect(mockCreateSupabaseServerClient).toHaveBeenCalledWith({ readOnly: true });
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(
      within(header).getByRole('link', { name: 'Get Started Free' }),
    ).toHaveAttribute('href', '/register');
    expect(
      within(header).queryByRole('link', { name: 'Dashboard' }),
    ).not.toBeInTheDocument();
  });

  it('keeps Sign In and Get Started Free visible when authenticated and routes directly to /dashboard', async () => {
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
        email: 'user@example.com',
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

    const jsx = await LandingPage();
    render(jsx);

    expect(mockCreateSupabaseServerClient).toHaveBeenCalledWith({ readOnly: true });
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(
      within(header).getByRole('link', { name: 'Get Started Free' }),
    ).toHaveAttribute('href', '/dashboard');
    expect(
      within(header).queryByRole('link', { name: 'Dashboard' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Sign In to Workspace' }),
    ).toHaveAttribute('href', '/dashboard');
  });

  it('routes Sign In to /login when Supabase session is rejected by backend with UnauthorizedError', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'stale-token',
          refresh_token: 'stale-refresh',
        },
      },
    });
    mockGetCurrentUserState.mockRejectedValue(new UnauthorizedError('Unauthorized'));

    const jsx = await LandingPage();
    render(jsx);

    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(
      within(header).getByRole('link', { name: 'Get Started Free' }),
    ).toHaveAttribute('href', '/register');
  });

  it('fails safely to /login and /register header links when auth lookup throws', async () => {
    mockGetSession.mockRejectedValue(new Error('Supabase unavailable'));

    const jsx = await LandingPage();
    render(jsx);

    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(
      within(header).getByRole('link', { name: 'Get Started Free' }),
    ).toHaveAttribute('href', '/register');
  });

  it('updates landing page copy immediately when LanguageSwitcher calls setLocale() without awaiting a Server Component re-render', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: null },
    });

    const jsx = await LandingPage();
    render(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        {jsx}
      </I18nProvider>,
    );

    const header = screen.getByRole('banner');
    expect(screen.getByText(bn.landing.hero.badge)).toBeInTheDocument();
    expect(
      within(header).getByRole('link', { name: bn.landing.nav.getStartedFree }),
    ).toHaveAttribute('href', '/register');
    expect(
      screen.getByText(bn.landing.footer.copyrightAllRights),
    ).toBeInTheDocument();

    // Switch to English via LanguageSwitcher (synchronously from cached catalog — no re-calling LandingPage)
    fireEvent.click(within(header).getByRole('button', { name: 'EN' }));

    expect(screen.getByText(en.landing.hero.badge)).toBeInTheDocument();
    expect(
      within(header).getByRole('link', { name: en.landing.nav.getStartedFree }),
    ).toHaveAttribute('href', '/register');
    expect(
      screen.getByText(en.landing.footer.copyrightAllRights),
    ).toBeInTheDocument();
    expect(screen.queryByText(bn.landing.hero.badge)).not.toBeInTheDocument();

    // Switch back to Bangla immediately
    fireEvent.click(within(header).getByRole('button', { name: 'বাংলা' }));

    expect(screen.getByText(bn.landing.hero.badge)).toBeInTheDocument();
    expect(
      within(header).getByRole('link', { name: bn.landing.nav.getStartedFree }),
    ).toHaveAttribute('href', '/register');
    expect(mockCreateSupabaseServerClient).toHaveBeenCalledTimes(1);
  });
});
