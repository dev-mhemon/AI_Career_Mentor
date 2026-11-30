import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import LandingPage from '@/app/page';
import PrivacyPolicyPage from '@/app/privacy-policy/page';
import GlobalError from '@/app/global-error';
import { Alert } from '@/components/ui/alert';
import { AppShell } from '@/components/ui/app-shell';
import { BottomNavigation } from '@/components/ui/bottom-navigation';
import { DatePicker } from '@/components/ui/date-picker';
import { Header } from '@/components/ui/header';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { Modal } from '@/components/ui/modal';
import { SkillBadge } from '@/components/ui/skill-badge';
import { ApiError, NetworkError } from '@/lib/api/client';
import { mapActionResult, mapApiError } from '@/lib/api/error-mapper';
import { resolveShellUserDisplay } from '@/lib/auth/user-display';
import {
  bn,
  createTranslator,
  DEFAULT_LOCALE,
  en,
  formatDate,
  formatNumber,
  LOCALE_COOKIE_NAME,
  parseLocaleFromCookieHeader,
  resolveLocale,
  type MessageKey,
} from '@/lib/i18n';
import { getServerLocale, getServerTranslations } from '@/lib/i18n/server';
import { renderWithLocale, withLocale } from '@/lib/i18n/test-utils';
import {
  passwordStrength,
  validateBdPhone,
  validateBdPhoneLive,
  validateEmail,
  validateGoal,
  validateIdentifier,
  validateOtp,
  validatePassword,
  validatePasswordMatch,
} from '@/lib/validation/auth-schemas';
import {
  validateCurrentRole,
  validateDailyHours,
  validateEducation,
  validateExperienceLevel,
  validateFullName,
  validateIanaTimezone,
} from '@/lib/validation/profile-schemas';
import { formatGreeting } from '@/utils/greeting';

const mockRefresh = vi.fn();
let mockCookieValue: string | undefined = undefined;

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === LOCALE_COOKIE_NAME && mockCookieValue !== undefined
        ? { name, value: mockCookieValue }
        : undefined,
  })),
}));

vi.mock('@/lib/auth/actions', () => ({
  logoutAction: vi.fn(),
}));

const BANGLA_SCRIPT_RE = /[\u0980-\u09ff]/;
const PROHIBITED_GUARANTEE_RE =
  /job[\s-]?ready|চাকরির\s*জন্য\s*প্রস্তুত|চাকরির\s*গ্যারান্টি|নিশ্চিত\s*চাকরি/i;

/**
 * Keys in `bn.ts` that intentionally hold language-neutral brand or code literals.
 */
const NEUTRAL_BN_LEAF_KEYS = new Set<string>([
  'common.brandName',
  'common.languageSwitcher.enLabel',
  'auth.common.phonePlaceholder',
  'onboarding.profile.phonePlaceholder',
]);

function collectLeafEntries(
  obj: Record<string, unknown>,
  prefix = '',
): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      entries.push({ key: path, value: v });
    } else if (v !== null && typeof v === 'object') {
      entries.push(
        ...collectLeafEntries(v as Record<string, unknown>, path),
      );
    }
  }
  return entries;
}

function extractPlaceholders(template: string): string[] {
  const matches = Array.from(template.matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map(
    (m) => m[1],
  );
  return [...new Set(matches)].sort();
}

describe('Phase 1 Bilingual i18n Architecture (bn primary/default, en secondary)', () => {
  beforeEach(() => {
    mockRefresh.mockReset();
    mockCookieValue = undefined;
  });

  describe('1. Locale Resolution & Server Cookie Default (`bn`)', () => {
    it('strictly defaults resolveLocale(undefined) to "bn" (Bangla primary)', () => {
      expect(DEFAULT_LOCALE).toBe('bn');
      expect(resolveLocale(undefined)).toBe('bn');
      expect(resolveLocale(null)).toBe('bn');
      expect(resolveLocale('')).toBe('bn');
      expect(resolveLocale('fr')).toBe('bn');
      expect(resolveLocale('bn')).toBe('bn');
      expect(resolveLocale('bn-BD')).toBe('bn');
      expect(resolveLocale('en')).toBe('en');
      expect(resolveLocale('en-US')).toBe('en');
    });

    it('resolves getServerLocale() to "bn" when acm_locale cookie is absent and "en" when acm_locale=en', async () => {
      const g = globalThis as { __ACM_DEFAULT_LOCALE__?: unknown };
      const previousDefault = g.__ACM_DEFAULT_LOCALE__;
      g.__ACM_DEFAULT_LOCALE__ = undefined;
      try {
        mockCookieValue = undefined;
        await expect(getServerLocale()).resolves.toBe('bn');

        const bnTranslations = await getServerTranslations();
        expect(bnTranslations.locale).toBe('bn');
        expect(bnTranslations.messages.nav.dashboard).toBe('ড্যাশবোর্ড');

        mockCookieValue = 'en';
        await expect(getServerLocale()).resolves.toBe('en');

        const enTranslations = await getServerTranslations();
        expect(enTranslations.locale).toBe('en');
        expect(enTranslations.messages.nav.dashboard).toBe('Dashboard');
      } finally {
        g.__ACM_DEFAULT_LOCALE__ = previousDefault;
      }
    });

    it('parses acm_locale from Cookie header strings and formats numbers/dates by locale', () => {
      expect(
        parseLocaleFromCookieHeader('foo=bar; acm_locale=bn; theme=light'),
      ).toBe('bn');
      expect(parseLocaleFromCookieHeader('acm_locale=en')).toBe('en');
      expect(parseLocaleFromCookieHeader('acm_locale=invalid')).toBeNull();
      expect(parseLocaleFromCookieHeader('')).toBeNull();

      expect(formatNumber(4000, 'en')).toBe('4,000');
      expect(formatNumber(4000, 'bn')).toMatch(/^(?:৪,০০০|4,000)$/);
      expect(formatDate('2026-03-15T00:00:00.000Z', 'en')).toContain('2026');
      expect(formatDate('2026-03-15T00:00:00.000Z', 'bn')).toBeTruthy();
    });

    it('restores a pre-existing acm_locale cookie after withLocale completes and unwinds nested withLocale scopes cleanly', async () => {
      document.cookie = `${LOCALE_COOKIE_NAME}=en; path=/`;
      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');

      withLocale('bn', () => {
        expect(parseLocaleFromCookieHeader(document.cookie)).toBe('bn');
        expect(document.documentElement.lang).toBe('bn');

        withLocale('en', () => {
          expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');
          expect(document.documentElement.lang).toBe('en');
        });

        expect(parseLocaleFromCookieHeader(document.cookie)).toBe('bn');
        expect(document.documentElement.lang).toBe('bn');
      });

      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');

      // Also verify async callback restoration of pre-existing cookie
      await withLocale('bn', async () => {
        await Promise.resolve();
        expect(parseLocaleFromCookieHeader(document.cookie)).toBe('bn');
      });
      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');
    });
  });

  describe('2. Message Catalog Parity & Natural Bangla Script Quality (Zero Banglish)', () => {
    it('enforces 1-to-1 deep key parity and matching {param} placeholders between bn.ts and en.ts', () => {
      const enLeaves = collectLeafEntries(
        en as unknown as Record<string, unknown>,
      );
      const bnLeaves = collectLeafEntries(
        bn as unknown as Record<string, unknown>,
      );

      expect(bnLeaves.map((e) => e.key)).toEqual(enLeaves.map((e) => e.key));

      const bnByKey = new Map(bnLeaves.map((e) => [e.key, e.value]));
      for (const { key, value: enText } of enLeaves) {
        const bnText = bnByKey.get(key);
        expect(bnText, `Missing bn translation for ${key}`).toBeDefined();
        expect(bnText!.trim().length, `Empty bn translation for ${key}`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(bnText!),
          `Placeholder mismatch on key ${key}`,
        ).toEqual(extractPlaceholders(enText));
      }
    });

    it('verifies every non-neutral bn.ts string uses genuine Bengali Unicode script and zero prohibited guarantee phrases', () => {
      const bnLeaves = collectLeafEntries(
        bn as unknown as Record<string, unknown>,
      );

      for (const { key, value } of bnLeaves) {
        expect(
          PROHIBITED_GUARANTEE_RE.test(value),
          `Prohibited job-guarantee phrase found in bn.${key}`,
        ).toBe(false);

        if (!NEUTRAL_BN_LEAF_KEYS.has(key)) {
          expect(
            BANGLA_SCRIPT_RE.test(value),
            `Expected Bengali Unicode script in bn.${key}, got: "${value}"`,
          ).toBe(true);
        }
      }
    });

    it('interpolates parameters cleanly via createTranslator', () => {
      const tBn = createTranslator('bn');
      const tEn = createTranslator('en');

      expect(tBn('common.greeting.withName', { name: 'মেহেদী' })).toBe(
        'স্বাগতম, মেহেদী!',
      );
      expect(tEn('common.greeting.withName', { name: 'Mehedi' })).toBe(
        'Hello, Mehedi!',
      );
      expect(
        tBn('errors.serverErrorWithRef', { requestId: 'req-42' }),
      ).toContain('রেফারেন্স: req-42');
      expect(tBn('unknown.key' as MessageKey)).toBe('unknown.key');
    });
  });

  describe('3. Interactive LanguageSwitcher & Shell Localization (Header, Sidebar, BottomNavigation)', () => {
    it('renders Bangla shell navigation by default when locale is "bn" and switches to "en" on click', () => {
      renderWithLocale(
        <AppShell
          variant="learner"
          todayReadyDot={true}
          user={{ fullName: 'মেহেদী হাসান' }}
        >
          <main id="main-content">মূল বিষয়বস্তু</main>
        </AppShell>,
        { locale: 'bn' },
      );

      expect(document.documentElement.lang).toBe('bn');

      // Sidebar sections & links in Bangla matching the locked glossary
      const sidebar = screen.getByRole('complementary', {
        name: 'প্রধান সাইডবার',
      });
      expect(within(sidebar).getByText('মূল মেনু')).toBeInTheDocument();
      expect(
        within(sidebar).getByText('অ্যাকাউন্ট ও ওয়ার্কস্পেস'),
      ).toBeInTheDocument();
      expect(
        within(sidebar).getByRole('link', { name: 'ড্যাশবোর্ড' }),
      ).toHaveAttribute('href', '/dashboard');
      expect(
        within(sidebar).getByRole('link', { name: 'দৈনিক পরিকল্পনা' }),
      ).toHaveAttribute('href', '/daily-plan');
      expect(
        within(sidebar).getByRole('link', { name: 'অগ্রগতি' }),
      ).toHaveAttribute('href', '/progress');
      expect(
        within(sidebar).getByRole('link', { name: 'রোডম্যাপ' }),
      ).toHaveAttribute('href', '/roadmaps');
      expect(
        within(sidebar).getByRole('link', { name: 'এআই মেন্টর' }),
      ).toHaveAttribute('href', '/mentor');
      expect(
        within(sidebar).getByRole('link', { name: 'প্রযুক্তি আপডেট' }),
      ).toHaveAttribute('href', '/tech-updates');
      expect(
        within(sidebar).getByRole('link', { name: 'প্রোফাইল' }),
      ).toHaveAttribute('href', '/profile');
      expect(
        within(sidebar).getByRole('link', { name: 'ক্যারিয়ার লক্ষ্য' }),
      ).toHaveAttribute('href', '/career-profile');
      expect(
        within(sidebar).getByRole('link', { name: 'সেটিংস' }),
      ).toHaveAttribute('href', '/settings');

      // Mobile BottomNavigation in Bangla
      const mobileNav = screen.getByRole('navigation', {
        name: 'প্রধান মোবাইল নেভিগেশন',
      });
      expect(
        within(mobileNav).getByRole('link', {
          name: 'আজকের পড়াশোনা (প্রস্তুত)',
        }),
      ).toHaveAttribute('href', '/today');

      // Interactive LanguageSwitcher in Header
      const switcher = screen.getByRole('group', { name: 'ভাষা নির্বাচন' });
      const bnBtn = within(switcher).getByRole('button', { name: 'বাংলা' });
      const enBtn = within(switcher).getByRole('button', { name: 'EN' });
      expect(bnBtn).toHaveAttribute('aria-pressed', 'true');
      expect(enBtn).toHaveAttribute('aria-pressed', 'false');

      // Toggle to English ('en')
      fireEvent.click(enBtn);

      expect(document.documentElement.lang).toBe('en');
      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(enBtn).toHaveAttribute('aria-pressed', 'true');
      expect(bnBtn).toHaveAttribute('aria-pressed', 'false');

      // Verify immediate client re-render to English
      const enSidebar = screen.getByRole('complementary', {
        name: 'Primary sidebar',
      });
      expect(within(enSidebar).getByText('MAIN')).toBeInTheDocument();
      expect(
        within(enSidebar).getByRole('link', { name: 'Dashboard' }),
      ).toBeInTheDocument();

      // Toggle back to Bangla ('bn')
      fireEvent.click(bnBtn);
      expect(document.documentElement.lang).toBe('bn');
      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('bn');
      expect(
        screen.getByRole('complementary', { name: 'প্রধান সাইডবার' }),
      ).toBeInTheDocument();
    });

    it('renders PublicHeader with LanguageSwitcher and localized Bangla navigation links', () => {
      renderWithLocale(<Header variant="public" />, { locale: 'bn' });

      expect(screen.getByRole('link', { name: 'হোম' })).toHaveAttribute(
        'href',
        '/',
      );
      expect(screen.getByRole('link', { name: 'লগইন' })).toHaveAttribute(
        'href',
        '/login',
      );
      expect(
        screen.getByRole('link', { name: 'অ্যাকাউন্ট তৈরি করুন' }),
      ).toHaveAttribute('href', '/register');
      expect(
        screen.getByRole('group', { name: 'ভাষা নির্বাচন' }),
      ).toBeInTheDocument();
    });

    it('renders BottomNavigation and standalone LanguageSwitcher in Bangla', () => {
      renderWithLocale(
        <div>
          <LanguageSwitcher />
          <BottomNavigation
            pathname="/today"
            todayReadyDot={true}
            effectiveAccess={{ ai_mentor: false }}
          />
        </div>,
        { locale: 'bn' },
      );

      const nav = screen.getByRole('navigation', {
        name: 'প্রধান মোবাইল নেভিগেশন',
      });
      expect(
        within(nav).getByRole('link', { name: 'আজকের পড়াশোনা (প্রস্তুত)' }),
      ).toHaveAttribute('aria-current', 'page');
      expect(
        within(nav).getByRole('link', {
          name: 'এআই মেন্টর (ফিচার সীমাবদ্ধ)',
        }),
      ).toBeInTheDocument();
    });

    it('localizes greeting and user-display fallbacks in Bangla', () => {
      expect(formatGreeting('', 'bn')).toBe('স্বাগতম, অতিথি!');
      expect(formatGreeting('মেহেদী', 'bn')).toBe('স্বাগতম, মেহেদী!');

      const fallbackDisplay = resolveShellUserDisplay(null, 'bn');
      expect(fallbackDisplay).toEqual({
        displayName: 'অ্যাকাউন্ট',
        initials: 'U',
        roleLabel: 'শিক্ষার্থী',
      });
    });
  });

  describe('4. Locale-Aware Error Mapper & Validation Schemas', () => {
    it('maps domain and HTTP errors to natural Bangla strings when locale is "bn"', () => {
      withLocale('bn', () => {
        expect(mapApiError(new NetworkError()).message).toBe(bn.errors.network);
        expect(mapApiError('unknown').message).toBe(bn.errors.generic);
        expect(
          mapApiError(new ApiError(504, 'raw timeout', 'AI_TIMEOUT')).message,
        ).toBe(bn.errors.safeCodes.AI_TIMEOUT);
        expect(
          mapApiError(
            new ApiError(422, 'raw goal', 'OUT_OF_SCOPE_GOAL'),
          ).message,
        ).toBe(bn.errors.m05Codes.OUT_OF_SCOPE_GOAL);
        expect(
          mapApiError(
            new ApiError(403, 'disabled', 'FEATURE_DISABLED'),
            { feature: 'mentor' },
          ).message,
        ).toBe(bn.errors.featureOverrides.mentorDisabled);
        expect(
          mapApiError(
            new ApiError(409, 'Contact already registered', 'CONTACT_ALREADY_REGISTERED'),
            { channel: 'phone' },
          ).message,
        ).toBe(bn.errors.phoneAlreadyRegistered);
        expect(
          mapApiError(new ApiError(503, 'err', undefined, 'req-bn-1')).message,
        ).toContain('রেফারেন্স: req-bn-1');
        expect(
          mapActionResult({
            error: 'Service temporarily unavailable. Please try again.',
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
          })?.message,
        ).toBe(bn.errors.serverError);
        const consumedResetMsg =
          'Password was updated, but account setup is still finishing. Do not resubmit the reset code; wait a moment or contact support.';
        expect(
          mapActionResult({
            error: consumedResetMsg,
            status: 503,
            otpConsumed: true,
          })?.message,
        ).toBe(consumedResetMsg);
      });
    });

    it('returns natural Bangla validation errors across auth-schemas and profile-schemas', () => {
      withLocale('bn', () => {
        expect(validateEmail('')).toEqual({
          ok: false,
          error: bn.validation.emailRequired,
        });
        expect(validateEmail('bad-email')).toEqual({
          ok: false,
          error: bn.validation.emailInvalid,
        });
        expect(validateBdPhone('')).toEqual({
          ok: false,
          error: bn.validation.phoneRequired,
        });
        expect(validateBdPhone('12345')).toEqual({
          ok: false,
          error: bn.validation.phoneInvalid,
        });
        expect(validateBdPhoneLive('01234567890')).toEqual({
          ok: false,
          error: bn.validation.phonePrefix013To019,
        });
        expect(validateIdentifier('???')).toEqual({
          ok: false,
          error: bn.validation.identifierInvalid,
        });
        expect(validatePassword('short')).toEqual({
          ok: false,
          error: 'পাসওয়ার্ড কমপক্ষে 8 অক্ষরের হতে হবে।',
        });
        expect(passwordStrength('short').label).toBe('খুব ছোট');
        expect(passwordStrength('Abcdefgh12!x').label).toBe('শক্তিশালী');
        expect(validatePasswordMatch('abcdefgh', 'different')).toEqual({
          ok: false,
          error: bn.validation.passwordMismatch,
        });
        expect(validateOtp('12')).toEqual({
          ok: false,
          error: bn.validation.otpInvalid,
        });
        expect(validateGoal('ab')).toEqual({
          ok: false,
          error: 'ক্যারিয়ার লক্ষ্য কমপক্ষে 3 অক্ষরের হতে হবে।',
        });
        expect(validateFullName('')).toEqual({
          ok: false,
          error: bn.validation.fullNameRequired,
        });
        expect(validateCurrentRole('')).toEqual({
          ok: false,
          error: bn.validation.currentRoleRequired,
        });
        expect(validateEducation('x'.repeat(201))).toEqual({
          ok: false,
          error: 'শিক্ষাগত তথ্য সর্বোচ্চ 200 অক্ষরের হতে পারবে।',
        });
        expect(validateExperienceLevel('')).toEqual({
          ok: false,
          error: bn.validation.experienceLevelRequired,
        });
        expect(validateIanaTimezone('Invalid/Zone')).toEqual({
          ok: false,
          error: bn.validation.timezoneInvalid,
        });
        expect(validateDailyHours('15')).toEqual({
          ok: false,
          error: bn.validation.dailyHoursInvalid,
        });
      });
    });
  });

  describe('5. Phase 2A Bilingual Surfaces & Shared UI Primitives', () => {
    it('renders LandingPage and PrivacyPolicyPage in Bangla and English using per-request server locale', async () => {
      mockCookieValue = 'bn';
      const landingBn = await LandingPage();
      const { unmount } = renderWithLocale(landingBn, { locale: 'bn' });
      expect(
        screen.getByText(bn.landing.hero.badge),
      ).toBeInTheDocument();
      const primaryCtas = screen.getAllByRole('link', {
        name: bn.landing.hero.primaryCta,
      });
      expect(primaryCtas.length).toBeGreaterThan(0);
      expect(primaryCtas[0]).toHaveAttribute('href', '/register');
      expect(
        screen.getByRole('group', { name: bn.common.languageSwitcher.groupAria }),
      ).toBeInTheDocument();
      unmount();

      mockCookieValue = 'en';
      const landingEn = await LandingPage();
      const { unmount: unmountEn } = renderWithLocale(landingEn, { locale: 'en' });
      expect(screen.getByText(en.landing.hero.badge)).toBeInTheDocument();
      unmountEn();

      mockCookieValue = 'bn';
      const privacyBn = await PrivacyPolicyPage();
      renderWithLocale(privacyBn, { locale: 'bn' });
      expect(
        screen.getByRole('heading', { level: 1, name: bn.privacy.title }),
      ).toBeInTheDocument();
      expect(document.getElementById('data-deletion')).toBeInTheDocument();
    });

    it('renders GlobalError standalone without I18nProvider using client locale cookie', () => {
      const reset = vi.fn();
      withLocale('bn', () => {
        render(
          <GlobalError
            error={Object.assign(new Error('Boom'), { digest: 'err-99' })}
            reset={reset}
          />,
        );
        expect(
          screen.getByRole('heading', { name: bn.ui.errorPages.title }),
        ).toBeInTheDocument();
        expect(screen.getByText('রেফারেন্স: err-99')).toBeInTheDocument();
        fireEvent.click(
          screen.getByRole('button', { name: bn.ui.errorPages.tryAgain }),
        );
        expect(reset).toHaveBeenCalledTimes(1);
      });
    });

    it('localizes DatePicker display and calendar labels in Bangla while emitting ISO YYYY-MM-DD values', () => {
      const onChange = vi.fn();
      renderWithLocale(
        <DatePicker
          id="target-date"
          label="লক্ষ্যের তারিখ"
          value="2026-03-15"
          onChange={onChange}
        />,
        { locale: 'bn' },
      );

      const trigger = screen.getByRole('button', { name: 'লক্ষ্যের তারিখ' });
      expect(trigger).toHaveTextContent('মার্চ 15, 2026');
      fireEvent.click(trigger);

      expect(screen.getByText('মার্চ 2026')).toBeInTheDocument();
      expect(screen.getByText('রবি')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: bn.ui.datePicker.todayUtc }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: bn.ui.datePicker.clear }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '2026-03-20' }));
      expect(onChange).toHaveBeenCalledWith('2026-03-20');
    });

    it('localizes Modal, Alert, and SkillBadge in Bangla and English', () => {
      const onRetry = vi.fn();
      const onConfirm = vi.fn();
      const onClose = vi.fn();

      const { unmount } = renderWithLocale(
        <div>
          <Alert variant="error_retryable" onRetry={onRetry}>
            ত্রুটি হয়েছে
          </Alert>
          <SkillBadge label="TypeScript" status="mastered" />
          <SkillBadge label="jQuery" status="core" retired={true} />
          <Modal
            open={true}
            onClose={onClose}
            variant="confirm"
            title="নিশ্চিত করুন"
            description="বিস্তারিত"
            onConfirm={onConfirm}
          />
        </div>,
        { locale: 'bn' },
      );

      expect(
        screen.getByRole('button', { name: bn.ui.alert.retry }),
      ).toBeInTheDocument();
      expect(screen.getByText(`· ${bn.ui.skillBadge.mastered}`)).toBeInTheDocument();
      expect(screen.getByText(`· ${bn.ui.skillBadge.retired}`)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: bn.ui.modal.cancel }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: bn.ui.modal.confirm }),
      ).toBeInTheDocument();
      unmount();

      renderWithLocale(
        <SkillBadge label="TypeScript" status="mastered" />,
        { locale: 'en' },
      );
      expect(screen.getByText(`· ${en.ui.skillBadge.mastered}`)).toBeInTheDocument();
    });
  });
});
