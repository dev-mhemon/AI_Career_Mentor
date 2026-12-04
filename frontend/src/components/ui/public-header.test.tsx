import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicHeader } from './header';
import { ThemeProvider } from '@/lib/theme';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { renderWithLocale } from '@/lib/i18n/test-utils';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

describe('PublicHeader', () => {
  const originalMatchMedia = window.matchMedia;
  const sectionLinks = [
    { href: '#features', label: 'Features' },
    { href: '#preview', label: 'Interface Preview' },
    { href: '#how-it-works', label: 'How It Works' },
    { href: '#tracks', label: 'Career Tracks' },
  ];

  afterEach(() => {
    if (originalMatchMedia === undefined) {
      delete (window as unknown as Record<string, unknown>).matchMedia;
    } else {
      window.matchMedia = originalMatchMedia;
    }
    vi.restoreAllMocks();
  });

  it('renders spacious 3-section layout with brand, uncrowded nav links, ThemeToggle, LanguageSwitcher, and auth CTAs', () => {
    render(
      <ThemeProvider initialTheme="light">
        <PublicHeader
          nav={sectionLinks}
          navAriaLabel="Landing navigation"
          signInHref="/login"
          signInLabel="Sign In"
          primaryCtaHref="/register"
          primaryCtaLabel="Get Started Free"
        />
      </ThemeProvider>,
    );

    const header = screen.getByRole('banner');
    expect(header.innerHTML).toContain('max-w-7xl');
    expect(header.innerHTML).toContain('h-[68px]');
    expect(header.innerHTML).toContain('xl:grid-cols-[1fr_auto_1fr]');

    const brandLink = within(header).getByRole('link', {
      name: 'AI Career Mentor',
    });
    expect(brandLink).toHaveAttribute('href', '/');
    expect(brandLink.className).toContain('xl:justify-self-start');

    const nav = within(header).getByRole('navigation', {
      name: 'Landing navigation',
    });
    expect(nav.className).toContain('gap-6');
    expect(nav.className).toContain('xl:justify-self-center');
    for (const item of sectionLinks) {
      const link = within(nav).getByRole('link', { name: item.label });
      expect(link).toHaveAttribute('href', item.href);
      expect(link.className).toContain('whitespace-nowrap');
    }

    const themeToggle = within(header).getByTestId('theme-toggle');
    expect(themeToggle).toHaveAttribute(
      'aria-label',
      en.common.themeToggle.switchToDark,
    );
    expect(themeToggle.parentElement?.className).toContain('xl:justify-self-end');

    const languageSwitcher = within(header).getByTestId('language-switcher');
    expect(languageSwitcher).toHaveAttribute('role', 'group');
    expect(languageSwitcher).toHaveAttribute(
      'aria-label',
      en.common.languageSwitcher.groupLabel,
    );
    expect(languageSwitcher.querySelector('svg')).toBeNull();
    expect(
      within(languageSwitcher).getByRole('button', { name: 'বাংলা' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(languageSwitcher).getByRole('button', { name: 'EN' }),
    ).toHaveAttribute('aria-pressed', 'true');

    const signInLink = within(header).getByRole('link', { name: 'Sign In' });
    expect(signInLink).toHaveAttribute('href', '/login');
    expect(signInLink.className).toContain('whitespace-nowrap');

    const ctaLink = within(header).getByRole('link', {
      name: 'Get Started Free',
    });
    expect(ctaLink).toHaveAttribute('href', '/register');
    expect(ctaLink.className).toContain('whitespace-nowrap');
  });

  it('opens and closes responsive mobile/tablet navigation dropdown with Bangla labels and Escape focus restoration', () => {
    const bnLinks = [
      { href: '#features', label: bn.landing.nav.features },
      { href: '#preview', label: bn.landing.nav.preview },
      { href: '#how-it-works', label: bn.landing.nav.howItWorks },
      { href: '#tracks', label: bn.landing.nav.tracks },
    ];

    renderWithLocale(
      <ThemeProvider initialTheme="light">
        <PublicHeader
          nav={bnLinks}
          navAriaLabel={bn.landing.nav.primaryAria}
          signInHref="/login"
          signInLabel={bn.landing.nav.signIn}
          primaryCtaHref="/register"
          primaryCtaLabel={bn.landing.nav.getStartedFree}
        />
      </ThemeProvider>,
      { locale: 'bn' },
    );

    const menuTrigger = screen.getByRole('button', {
      name: bn.header.publicMenu.openMenu,
    });
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');

    menuTrigger.focus();
    fireEvent.click(menuTrigger);
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
    const mobileNav = screen.getByRole('navigation', {
      name: bn.header.publicMenu.mobileNavAria,
    });
    const firstLink = within(mobileNav).getByRole('link', {
      name: bn.landing.nav.features,
    });
    expect(firstLink).toHaveAttribute('href', '#features');
    expect(
      within(mobileNav).getByRole('link', { name: bn.landing.nav.tracks }),
    ).toHaveAttribute('href', '#tracks');

    firstLink.focus();
    fireEvent.keyDown(firstLink, { key: 'Escape' });
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(menuTrigger);
    expect(
      screen.queryByRole('navigation', {
        name: bn.header.publicMenu.mobileNavAria,
      }),
    ).not.toBeInTheDocument();
  });

  it('keeps explicit Sign In and CTA reachable inline below sm when nav={[]}', () => {
    render(
      <ThemeProvider initialTheme="light">
        <PublicHeader
          nav={[]}
          signInHref="/login"
          signInLabel="Sign In"
          primaryCtaHref="/register"
          primaryCtaLabel="Get Started Free"
        />
      </ThemeProvider>,
    );

    const header = screen.getByRole('banner');
    const signInLink = within(header).getByRole('link', { name: 'Sign In' });
    const ctaLink = within(header).getByRole('link', {
      name: 'Get Started Free',
    });

    expect(signInLink).toHaveAttribute('href', '/login');
    expect(signInLink.className).toContain('inline-flex');
    expect(signInLink.className).not.toContain('hidden');

    expect(ctaLink).toHaveAttribute('href', '/register');
    expect(ctaLink.className).toContain('inline-flex');
    expect(ctaLink.className).not.toContain('hidden');

    expect(
      within(header).queryByRole('button', {
        name: en.header.publicMenu.openMenu,
      }),
    ).not.toBeInTheDocument();
  });

  it('resets open mobile menu when entering xl (>= 1280px) breakpoint and removes matchMedia listener on unmount', () => {
    const changeListeners = new Set<(event: MediaQueryListEvent) => void>();
    const addEventListener = vi.fn(
      (type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (type === 'change') changeListeners.add(listener);
      },
    );
    const removeEventListener = vi.fn(
      (type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (type === 'change') changeListeners.delete(listener);
      },
    );

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener,
      removeEventListener,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { unmount } = render(
      <ThemeProvider initialTheme="light">
        <PublicHeader
          nav={sectionLinks}
          signInHref="/login"
          signInLabel="Sign In"
          primaryCtaHref="/register"
          primaryCtaLabel="Get Started Free"
        />
      </ThemeProvider>,
    );

    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 1280px)');
    const menuTrigger = screen.getByRole('button', {
      name: en.header.publicMenu.openMenu,
    });

    fireEvent.click(menuTrigger);
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('navigation', {
        name: en.header.publicMenu.mobileNavAria,
      }),
    ).toBeInTheDocument();

    act(() => {
      for (const listener of changeListeners) {
        listener({ matches: true } as MediaQueryListEvent);
      }
    });

    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('navigation', {
        name: en.header.publicMenu.mobileNavAria,
      }),
    ).not.toBeInTheDocument();

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    );
    expect(changeListeners.size).toBe(0);
  });

  it('does not steal focus on Escape when focus is outside the disclosure and closes cleanly when focus leaves header', () => {
    render(
      <ThemeProvider initialTheme="light">
        <div>
          <PublicHeader
            nav={sectionLinks}
            signInHref="/login"
            signInLabel="Sign In"
            primaryCtaHref="/register"
            primaryCtaLabel="Get Started Free"
          />
          <main>
            <button type="button">Outside Page Button</button>
          </main>
        </div>
      </ThemeProvider>,
    );

    const menuTrigger = screen.getByRole('button', {
      name: en.header.publicMenu.openMenu,
    });
    const outsideButton = screen.getByRole('button', {
      name: 'Outside Page Button',
    });

    // Open menu while activeElement stays on document.body (outside disclosure):
    // pressing Escape must NOT hijack focus back to menuTrigger
    fireEvent.click(menuTrigger);
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).not.toBe(menuTrigger);

    fireEvent.keyDown(outsideButton, { key: 'Escape' });
    expect(document.activeElement).not.toBe(menuTrigger);

    // Moving focus onto outside page content closes disclosure cleanly without stealing focus
    fireEvent.focusIn(outsideButton);
    outsideButton.focus();
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(outsideButton);

    // Pressing Escape on outside content stays on outsideButton
    fireEvent.keyDown(outsideButton, { key: 'Escape' });
    expect(document.activeElement).toBe(outsideButton);
  });

  it('closes responsive mobile menu on Escape when focus stays on document.body after button click (WebKit/Safari R32-WK-01)', () => {
    render(
      <ThemeProvider initialTheme="light">
        <PublicHeader
          nav={sectionLinks}
          signInHref="/login"
          signInLabel="Sign In"
          primaryCtaHref="/register"
          primaryCtaLabel="Get Started Free"
        />
      </ThemeProvider>,
    );

    const menuTrigger = screen.getByRole('button', {
      name: en.header.publicMenu.openMenu,
    });

    // Simulate WebKit/Safari click on <button> where document.activeElement remains document.body
    fireEvent.click(menuTrigger);
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(document.body);
    expect(
      screen.getByRole('navigation', {
        name: en.header.publicMenu.mobileNavAria,
      }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('navigation', {
        name: en.header.publicMenu.mobileNavAria,
      }),
    ).not.toBeInTheDocument();
  });
});
