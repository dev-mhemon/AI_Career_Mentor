import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { LearningSettingsForm } from '@/components/settings/learning-settings-form';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { renderWithLocale } from '@/lib/i18n/test-utils';
import {
  DEFAULT_THEME,
  parseThemeFromCookieHeader,
  resolveTheme,
  THEME_COOKIE_NAME,
  ThemeProvider,
  useTheme,
} from './index';
import { getServerTheme } from './server';

const mockRouterRefresh = vi.fn();
let mockServerThemeCookie: string | undefined = undefined;
let mockCookiesThrows = false;

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => {
    if (mockCookiesThrows) {
      throw new Error('Outside Next.js request context');
    }
    return {
      get: (name: string) =>
        name === THEME_COOKIE_NAME && mockServerThemeCookie !== undefined
          ? { name, value: mockServerThemeCookie }
          : undefined,
    };
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRouterRefresh,
    push: vi.fn(),
  }),
}));

vi.mock('@/lib/profile/actions', () => ({
  updateLearningSettingsAction: vi.fn(async () => ({ success: true })),
}));

type ViewTransitionStub = {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
};

function ThemeProbe() {
  const { theme, setTheme, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="current-theme">{theme}</span>
      <button type="button" onClick={toggleTheme}>
        Toggle Direct
      </button>
      <button type="button" onClick={() => setTheme('dark')}>
        Set Dark
      </button>
      <button type="button" onClick={() => setTheme('light')}>
        Set Light
      </button>
    </div>
  );
}

describe('ThemeProvider, ThemeToggle, and Circular Reveal View Transition', () => {
  let originalStartViewTransition: unknown;
  let originalAnimate: unknown;
  let originalMatchMedia: typeof window.matchMedia | undefined;

  beforeEach(() => {
    mockServerThemeCookie = undefined;
    mockCookiesThrows = false;
    originalStartViewTransition = (
      document as unknown as Record<string, unknown>
    ).startViewTransition;
    originalAnimate = document.documentElement.animate;
    originalMatchMedia = window.matchMedia;
  });

  afterEach(() => {
    if (originalStartViewTransition === undefined) {
      delete (document as unknown as Record<string, unknown>)
        .startViewTransition;
    } else {
      (document as unknown as Record<string, unknown>).startViewTransition =
        originalStartViewTransition;
    }

    if (originalAnimate === undefined) {
      delete (document.documentElement as unknown as Record<string, unknown>)
        .animate;
    } else {
      (document.documentElement as unknown as Record<string, unknown>).animate =
        originalAnimate;
    }

    if (originalMatchMedia === undefined) {
      delete (window as unknown as Record<string, unknown>).matchMedia;
    } else {
      window.matchMedia = originalMatchMedia;
    }
    vi.restoreAllMocks();
  });

  it('defaults strictly to light mode (never system), persists acm_theme cookie, and toggles .dark + data-theme on <html>', () => {
    expect(DEFAULT_THEME).toBe('light');
    expect(resolveTheme(undefined)).toBe('light');
    expect(resolveTheme('system')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('LIGHT')).toBe('light');

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('current-theme')).toHaveTextContent('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Direct' }));
    expect(screen.getByTestId('current-theme')).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(parseThemeFromCookieHeader(document.cookie)).toBe('dark');
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=dark`);

    fireEvent.click(screen.getByRole('button', { name: 'Set Light' }));
    expect(screen.getByTestId('current-theme')).toHaveTextContent('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(parseThemeFromCookieHeader(document.cookie)).toBe('light');
  });

  it('invokes startViewTransition circular grow (to-dark) and circular shrink (to-light) with exact clipPath pseudo-elements and cleans up data-theme-transition', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1000,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 800,
    });
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const animateMock = vi.fn();
    (document.documentElement as unknown as Record<string, unknown>).animate =
      animateMock;

    mockRouterRefresh.mockClear();
    let resolveFinished!: () => void;
    let observedTransitionAttrAtStart: string | undefined;
    const startViewTransitionMock = vi.fn(
      (callback: () => void): ViewTransitionStub => {
        observedTransitionAttrAtStart =
          document.documentElement.dataset.themeTransition;
        callback();
        const ready = Promise.resolve();
        const finished = new Promise<void>((resolve) => {
          resolveFinished = resolve;
        });
        return { ready, finished, skipTransition: vi.fn() };
      },
    );
    (document as unknown as Record<string, unknown>).startViewTransition =
      startViewTransitionMock;

    render(
      <ThemeProvider initialTheme="light">
        <ThemeToggle />
      </ThemeProvider>,
    );

    const toggleBtn = screen.getByTestId('theme-toggle');
    expect(toggleBtn).toHaveAttribute(
      'aria-label',
      en.common.themeToggle.switchToDark,
    );
    expect(toggleBtn).not.toHaveAttribute('aria-pressed');

    vi.spyOn(toggleBtn, 'getBoundingClientRect').mockReturnValue({
      x: 940,
      y: 16,
      left: 940,
      top: 16,
      width: 36,
      height: 36,
      right: 976,
      bottom: 52,
      toJSON: () => ({}),
    });

    const expectedX = 958;
    const expectedY = 34;
    const expectedRadius = Math.hypot(
      Math.max(expectedX, 1000 - expectedX),
      Math.max(expectedY, 800 - expectedY),
    );

    // 1. Light -> Dark (data-theme-transition set BEFORE startViewTransition; circle expands outward with fill: 'forwards')
    fireEvent.click(toggleBtn);

    expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
    expect(observedTransitionAttrAtStart).toBe('to-dark');
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(parseThemeFromCookieHeader(document.cookie)).toBe('dark');
    expect(mockRouterRefresh).not.toHaveBeenCalled();
    expect(toggleBtn).toHaveAttribute(
      'aria-label',
      en.common.themeToggle.switchToLight,
    );
    expect(toggleBtn).not.toHaveAttribute('aria-pressed');

    await waitFor(() => {
      expect(animateMock).toHaveBeenCalledTimes(1);
    });
    expect(animateMock).toHaveBeenLastCalledWith(
      {
        clipPath: [
          `circle(0px at ${expectedX}px ${expectedY}px)`,
          `circle(${expectedRadius}px at ${expectedX}px ${expectedY}px)`,
        ],
      },
      expect.objectContaining({
        duration: 500,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
        pseudoElement: '::view-transition-new(root)',
      }),
    );

    await act(async () => {
      resolveFinished();
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();

    // 2. Dark -> Light (dark circle shrinks back into button with fill: 'forwards' on ::view-transition-old(root))
    fireEvent.click(toggleBtn);

    expect(startViewTransitionMock).toHaveBeenCalledTimes(2);
    expect(observedTransitionAttrAtStart).toBe('to-light');
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(parseThemeFromCookieHeader(document.cookie)).toBe('light');
    expect(mockRouterRefresh).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(animateMock).toHaveBeenCalledTimes(2);
    });
    expect(animateMock).toHaveBeenLastCalledWith(
      {
        clipPath: [
          `circle(${expectedRadius}px at ${expectedX}px ${expectedY}px)`,
          `circle(0px at ${expectedX}px ${expectedY}px)`,
        ],
      },
      expect.objectContaining({
        duration: 480,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
        pseudoElement: '::view-transition-old(root)',
      }),
    );

    await act(async () => {
      resolveFinished();
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('skips an in-flight transition cleanly on rapid double-click and enforces flicker-free CSS freeze & layering rules in globals.css', async () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    (document.documentElement as unknown as Record<string, unknown>).animate =
      vi.fn();

    const resolvers: Array<() => void> = [];
    const skipFns: Array<ReturnType<typeof vi.fn>> = [];
    const startViewTransitionMock = vi.fn(
      (callback: () => void): ViewTransitionStub => {
        callback();
        const skipTransition = vi.fn();
        skipFns.push(skipTransition);
        const finished = new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        return { ready: Promise.resolve(), finished, skipTransition };
      },
    );
    (document as unknown as Record<string, unknown>).startViewTransition =
      startViewTransitionMock;

    render(
      <ThemeProvider initialTheme="light">
        <ThemeToggle />
      </ThemeProvider>,
    );

    const toggleBtn = screen.getByTestId('theme-toggle');
    fireEvent.click(toggleBtn); // Light -> Dark (in flight)
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');

    fireEvent.click(toggleBtn); // Rapid click -> Dark -> Light skips first transition
    expect(skipFns[0]).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');

    // Resolving the stale first transition must NOT strip the active second transition's attribute
    await act(async () => {
      resolvers[0]?.();
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');

    // Resolving the active second transition cleans up cleanly
    await act(async () => {
      resolvers[1]?.();
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();

    const globalsCss = readFileSync(
      path.resolve(process.cwd(), 'src', 'app', 'globals.css'),
      'utf8',
    );
    expect(globalsCss).toContain(
      '@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));',
    );
    expect(globalsCss).not.toContain('.dark input:-webkit-autofill');
    expect(globalsCss).toContain('html[data-theme-transition]');
    expect(globalsCss).toContain('transition: none !important;');
    expect(globalsCss).toContain('::view-transition-image-pair(root)');
    expect(globalsCss).toContain('isolation: auto;');
    expect(globalsCss).toContain('html[data-theme-transition="to-light"]::view-transition-old(root)');
    expect(globalsCss).toContain('html[data-theme-transition="to-dark"]::view-transition-new(root)');
  });

  it('reads getServerTheme strictly from Next.js cookies() without falling back to document.cookie', async () => {
    document.cookie = `${THEME_COOKIE_NAME}=dark; path=/`;

    // Absent server cookie strictly returns DEFAULT_THEME ('light'), ignoring document.cookie
    mockServerThemeCookie = undefined;
    await expect(getServerTheme()).resolves.toBe('light');

    // Valid 'dark' server cookie returns 'dark'
    mockServerThemeCookie = 'dark';
    await expect(getServerTheme()).resolves.toBe('dark');

    // Invalid value like 'system' falls back strictly to 'light'
    mockServerThemeCookie = 'system';
    await expect(getServerTheme()).resolves.toBe('light');

    // Outside Next.js request context (cookies() throws) returns DEFAULT_THEME ('light')
    mockCookiesThrows = true;
    await expect(getServerTheme()).resolves.toBe('light');
  });

  it('switches immediately without error when startViewTransition is unavailable or prefers-reduced-motion is enabled', () => {
    delete (document as unknown as Record<string, unknown>).startViewTransition;

    const { unmount } = render(
      <ThemeProvider initialTheme="light">
        <ThemeToggle />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    unmount();

    // Now provide startViewTransition, but enable prefers-reduced-motion: reduce
    const startViewTransitionMock = vi.fn();
    (document as unknown as Record<string, unknown>).startViewTransition =
      startViewTransitionMock;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    render(
      <ThemeProvider initialTheme="dark">
        <ThemeToggle />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(startViewTransitionMock).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('renders natural Bangla aria-labels on ThemeToggle and keeps Settings Light/Dark preference outside EP-P04 form', () => {
    renderWithLocale(
      <ThemeProvider initialTheme="light">
        <ThemeToggle />
        <LearningSettingsForm isSuspended={false} />
      </ThemeProvider>,
      { locale: 'bn' },
    );

    const toggleBtn = screen.getByTestId('theme-toggle');
    expect(toggleBtn).toHaveAttribute(
      'aria-label',
      bn.common.themeToggle.switchToDark,
    );
    expect(toggleBtn).toHaveAttribute(
      'title',
      bn.common.themeToggle.switchToDark,
    );

    const settingsThemeSelector = screen.getByTestId('settings-theme-selector');
    expect(settingsThemeSelector.closest('form')).toBeNull();

    const darkBtn = within(settingsThemeSelector).getByRole('button', {
      name: bn.settings.learning.appearance.darkLabel,
    });
    fireEvent.click(darkBtn);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(parseThemeFromCookieHeader(document.cookie)).toBe('dark');
    expect(toggleBtn).toHaveAttribute(
      'aria-label',
      bn.common.themeToggle.switchToLight,
    );
  });
});
