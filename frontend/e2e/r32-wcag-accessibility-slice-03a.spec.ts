import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const AXE_SOURCE_PATH = path.resolve(process.cwd(), 'node_modules/axe-core/axe.min.js');

const HARNESS_PORT = Number(process.env.E2E_HARNESS_PORT ?? 4199);
const HARNESS_URL = `http://127.0.0.1:${HARNESS_PORT}`;
const AUDIT_ONLY = process.env.WCAG_AUDIT_ONLY === '1';
const AUDIT_REPORT_PATH = (process.env.WCAG_AUDIT_REPORT || '').trim();

interface AxeNodeFinding {
  target: string[];
  html: string;
  failureSummary?: string;
  contrastData?: {
    fgColor?: string;
    bgColor?: string;
    contrastRatio?: number;
    expectedContrastRatio?: string;
    fontSize?: string;
    fontWeight?: string;
  };
}

interface AxeViolationRecord {
  id: string;
  impact: string;
  tags: string[];
  description: string;
  help: string;
  nodes: AxeNodeFinding[];
}

interface TouchTargetFinding {
  tag: string;
  label: string;
  width: number;
  height: number;
}

interface ScanRecord {
  label: string;
  route: string;
  state: string;
  viewport: string;
  locale: 'en' | 'bn';
  theme: 'light' | 'dark';
  violations: AxeViolationRecord[];
  h1Count: number;
  headingLevels: number[];
  skippedHeadingLevels: string[];
  landmarks: string[];
  hasHorizontalOverflow: boolean;
  smallTouchTargets: TouchTargetFinding[];
}

const collectedScans: ScanRecord[] = [];

async function resetHarness(payload: Record<string, unknown> = {}) {
  const res = await fetch(`${HARNESS_URL}/__e2e/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  expect(res.ok).toBe(true);
}

async function getHarnessState(): Promise<{
  roadmaps: Array<{ id: string; status: string }>;
}> {
  const res = await fetch(`${HARNESS_URL}/__e2e/state`);
  expect(res.ok).toBe(true);
  return res.json();
}

async function setPreferences(
  page: Page,
  { locale, theme }: { locale: 'en' | 'bn'; theme: 'light' | 'dark' },
) {
  const baseURL = new URL(page.url() || 'http://127.0.0.1:3209');
  await page.context().addCookies([
    { name: 'acm_locale', value: locale, domain: baseURL.hostname, path: '/' },
    { name: 'acm_theme', value: theme, domain: baseURL.hostname, path: '/' },
  ]);
}

async function signIn(
  page: Page,
  {
    locale = 'en',
    theme = 'light',
    email = 'learner@example.com',
  }: { locale?: 'en' | 'bn'; theme?: 'light' | 'dark'; email?: string } = {},
) {
  await page.context().clearCookies();
  await page.goto('/login');
  await setPreferences(page, { locale, theme });
  await page.reload();
  await expect(page.locator('input[name="email"]')).toBeVisible();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('StrongPass123!');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
    timeout: 20_000,
  });
}

async function waitForAppReady(page: Page, route: string) {
  const isGetOk =
    (urlPart: string) =>
    (res: { url(): string; request(): { method(): string }; status(): number }) =>
      res.request().method() === 'GET' && res.url().includes(urlPart) && res.status() < 500;

  if (route === '/today') {
    const todayRes = page.waitForResponse(isGetOk('/api/v1/learning/today'));
    const resRes = page.waitForResponse(isGetOk('/api/v1/learning/resources'));
    await page.goto(route);
    await Promise.all([todayRes, resRes]);
    await expect(page.locator('#main-content h2').first()).toBeVisible();
    return;
  }
  if (route === '/progress') {
    const rmRes = page.waitForResponse(isGetOk('/api/v1/roadmaps'));
    const progRes = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.url().includes('/api/v1/progress') &&
        !res.url().includes('/api/v1/progress/history') &&
        res.status() < 500,
    );
    const histRes = page.waitForResponse(isGetOk('/api/v1/progress/history'));
    await page.goto(route);
    await Promise.all([rmRes, progRes, histRes]);
    await expect(page.locator('#main-content article').first()).toBeVisible();
    return;
  }
  if (route === '/daily-plan') {
    const planRes = page.waitForResponse(isGetOk('/api/v1/learning/daily-plan'));
    await page.goto(route);
    await planRes;
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }
  if (route === '/admin') {
    const usageRes = page.waitForResponse(isGetOk('/api/v1/admin/usage'));
    await page.goto(route);
    await usageRes;
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }
  if (route === '/admin/users') {
    const usersRes = page.waitForResponse(isGetOk('/api/v1/admin/users'));
    await page.goto(route);
    await usersRes;
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }
  if (route === '/admin/features') {
    const featRes = page.waitForResponse(isGetOk('/api/v1/admin/features'));
    await page.goto(route);
    await featRes;
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }
  if (route === '/admin/audit-logs') {
    const logsRes = page.waitForResponse(isGetOk('/api/v1/admin/audit-logs'));
    await page.goto(route);
    await logsRes;
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }

  await page.goto(route);
  await expect(page.locator('#main-content')).toBeVisible();
}

async function runAxeAudit(
  page: Page,
  meta: {
    label: string;
    route: string;
    state: string;
    locale: 'en' | 'bn';
    theme: 'light' | 'dark';
  },
): Promise<ScanRecord> {
  const hasAxe = await page.evaluate(
    () => typeof (window as unknown as { axe?: unknown }).axe !== 'undefined',
  );
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_SOURCE_PATH });
  }

  const vp = page.viewportSize() ?? { width: 1280, height: 720 };

  const result = await page.evaluate(async () => {
    const axe = (window as unknown as {
      axe: {
        run: (
          context: unknown,
          options: unknown,
        ) => Promise<{
          violations: Array<{
            id: string;
            impact?: string;
            tags: string[];
            description: string;
            help: string;
            nodes: Array<{
              target: string[];
              html: string;
              failureSummary?: string;
              any?: Array<{ data?: Record<string, unknown> }>;
            }>;
          }>;
        }>;
      };
    }).axe;

    const axeRes = await axe.run(
      { exclude: [['nextjs-portal'], ['[data-nextjs-dialog-overlay]'], ['[data-next-badge-root]']] },
      {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        },
        resultTypes: ['violations'],
      },
    );

    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((el) => {
        const s = window.getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden';
      })
      .map((el) => Number(el.tagName.slice(1)));

    const skipped: string[] = [];
    for (let i = 1; i < headings.length; i += 1) {
      if (headings[i] - headings[i - 1] > 1) {
        skipped.push(`h${headings[i - 1]}->h${headings[i]}`);
      }
    }

    const landmarkSelectors = [
      ['banner', 'header, [role="banner"]'],
      ['main', 'main, [role="main"]'],
      ['navigation', 'nav, [role="navigation"]'],
      ['complementary', 'aside, [role="complementary"]'],
      ['contentinfo', 'footer, [role="contentinfo"]'],
    ] as const;
    const landmarks: string[] = [];
    for (const [name, sel] of landmarkSelectors) {
      if (document.querySelector(sel)) {
        landmarks.push(name);
      }
    }

    const smallTouchTargets: Array<{ tag: string; label: string; width: number; height: number }> = [];
    if (window.innerWidth <= 768) {
      const interactive = document.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], select:not([disabled]), [role="button"], [role="tab"], [role="switch"], [role="radio"]',
      );
      for (const el of interactive) {
        if (el.closest('nextjs-portal, [data-nextjs-dialog-overlay], [data-next-badge-root]')) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        if (style.display === 'inline') continue; // inline prose links exempt per WCAG 2.5.5 / C09
        if (el.classList.contains('sr-only')) continue; // visually hidden until focused (e.g. SkipLink)
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right < 0 || rect.left > window.innerWidth) continue;
        // Account for ::after / ::before 44px touch-target expanders used by Button/IconButton
        const after = window.getComputedStyle(el, '::after');
        const before = window.getComputedStyle(el, '::before');
        const parsePx = (v: string) => (v && v.endsWith('px') ? parseFloat(v) : 0);
        const effW = Math.max(rect.width, parsePx(after.width), parsePx(before.width));
        const effH = Math.max(rect.height, parsePx(after.height), parsePx(before.height));
        if (effW < 43.5 || effH < 43.5) {
          const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48);
          smallTouchTargets.push({
            tag: el.tagName.toLowerCase(),
            label: text,
            width: Math.round(effW * 10) / 10,
            height: Math.round(effH * 10) / 10,
          });
        }
      }
    }

    return {
      violations: axeRes.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? 'unknown',
        tags: v.tags,
        description: v.description,
        help: v.help,
        nodes: v.nodes.map((n) => {
          const contrastAny = n.any?.find((a) => a.data && 'contrastRatio' in a.data);
          return {
            target: n.target,
            html: n.html.slice(0, 220),
            failureSummary: n.failureSummary,
            ...(contrastAny?.data ? { contrastData: contrastAny.data } : {}),
          };
        }),
      })),
      h1Count: headings.filter((h) => h === 1).length,
      headingLevels: headings,
      skippedHeadingLevels: skipped,
      landmarks,
      hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      smallTouchTargets,
    };
  });

  const record: ScanRecord = {
    label: meta.label,
    route: meta.route,
    state: meta.state,
    viewport: `${vp.width}x${vp.height}`,
    locale: meta.locale,
    theme: meta.theme,
    violations: result.violations,
    h1Count: result.h1Count,
    headingLevels: result.headingLevels,
    skippedHeadingLevels: result.skippedHeadingLevels,
    landmarks: result.landmarks,
    hasHorizontalOverflow: result.hasHorizontalOverflow,
    smallTouchTargets: result.smallTouchTargets,
  };

  collectedScans.push(record);

  if (!AUDIT_ONLY) {
    const summary = result.violations
      .map(
        (v) =>
          `${v.id} (${v.impact}, ${v.nodes.length} nodes): ${v.nodes
            .slice(0, 3)
            .map((n) => `${n.target.join(' ')} ${n.contrastData ? JSON.stringify(n.contrastData) : ''}`)
            .join('; ')}`,
      )
      .join('\n');
    expect(
      result.violations,
      `[${meta.label}] axe-core WCAG 2.1 AA violations:\n${summary}`,
    ).toEqual([]);
    expect(result.hasHorizontalOverflow, `[${meta.label}] horizontal overflow`).toBe(false);
    expect(result.landmarks, `[${meta.label}] missing main landmark`).toContain('main');
    expect(
      result.skippedHeadingLevels,
      `[${meta.label}] skipped heading levels (${result.headingLevels.join(',')})`,
    ).toEqual([]);
  }

  return record;
}

test.describe('R32-APP-UX-AI — Slice 03A: WCAG 2.1 AA Accessibility Qualification', () => {
  test.beforeEach(async ({ page, browserName }) => {
    // Work around Mozilla Bug 2090055 / Playwright #43967 & #44135:
    // In Firefox 159, reading ARIA Element Reflection properties (ariaLabelledByElements, etc.)
    // across Playwright's utility world (getByRole/getByLabel) and main-world axe-core triggers a
    // Gecko content-process null-pointer crash (Signal 11). Removing only the JS reflection getters
    // in the Firefox test harness causes axe-core to evaluate standard aria-* IDREF attributes
    // directly with full WCAG 2.1 AA rule coverage and zero app-code impact.
    if (browserName === 'firefox') {
      await page.addInitScript(() => {
        const reflectionProps = [
          'ariaLabelledByElements',
          'ariaDescribedByElements',
          'ariaControlsElements',
          'ariaOwnsElements',
          'ariaActiveDescendantElement',
          'ariaDetailsElements',
          'ariaErrorMessageElements',
          'ariaFlowToElements',
        ] as const;
        for (const prop of reflectionProps) {
          try {
            delete (Element.prototype as unknown as Record<string, unknown>)[prop];
          } catch {
            // Ignore non-configurable properties
          }
        }
      });
    }
  });

  test.afterAll(() => {
    if (AUDIT_REPORT_PATH) {
      fs.mkdirSync(path.dirname(AUDIT_REPORT_PATH), { recursive: true });
      fs.writeFileSync(AUDIT_REPORT_PATH, JSON.stringify(collectedScans, null, 2), 'utf8');
    }
  });

  test('Public & Auth routes (Screens 01–06 + /privacy-policy): axe-core WCAG 2.1 AA across Light/Dark, EN/BN, validation errors, and Tabs keyboard', async ({
    page,
  }) => {
    await resetHarness({ user: { onboarding_complete: false } });

    // Screen 01: Landing (Mobile 360 BN Light & Desktop 1440 EN Dark)
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await setPreferences(page, { locale: 'bn', theme: 'light' });
    await page.reload();
    await runAxeAudit(page, {
      label: 'landing-mobile-bn-light',
      route: '/',
      state: 'initial',
      locale: 'bn',
      theme: 'light',
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.reload();
    // Phase D Checks 1 & 3: SkipLink reachable via Tab, visibly focused, and moves focus to #main-content
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: /skip to main content/i });
    await expect(skipLink).toBeFocused();
    const hasVisibleFocus = await skipLink.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return s.outlineStyle !== 'none' || s.boxShadow !== 'none';
    });
    expect(hasVisibleFocus).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
    await runAxeAudit(page, {
      label: 'landing-desktop-en-dark',
      route: '/',
      state: 'initial',
      locale: 'en',
      theme: 'dark',
    });

    // Supporting Public Route: /privacy-policy
    await page.goto('/privacy-policy');
    await runAxeAudit(page, {
      label: 'privacy-policy-desktop-en-dark',
      route: '/privacy-policy',
      state: 'initial',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 02: Login (Light initial + validation error focus state)
    await page.setViewportSize({ width: 360, height: 800 });
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/login');
    await runAxeAudit(page, {
      label: 'login-mobile-en-light',
      route: '/login',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
    // Phase D Check 11: validation error links aria-describedby and moves focus to first invalid field
    await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
    await runAxeAudit(page, {
      label: 'login-mobile-en-light-validation-error',
      route: '/login',
      state: 'validation_error',
      locale: 'en',
      theme: 'light',
    });

    // Screen 03: Register (Dark + Tabs ArrowRight keyboard switch + validation error)
    await setPreferences(page, { locale: 'bn', theme: 'dark' });
    await page.goto('/register');
    await runAxeAudit(page, {
      label: 'register-mobile-bn-dark',
      route: '/register',
      state: 'initial',
      locale: 'bn',
      theme: 'dark',
    });
    const emailTab = page.getByRole('tab').nth(0);
    const phoneTab = page.getByRole('tab').nth(1);
    await emailTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(phoneTab).toHaveAttribute('aria-selected', 'true');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
    // Phase D Check 11: validation error links aria-describedby and moves focus to first invalid field
    await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
    await runAxeAudit(page, {
      label: 'register-mobile-bn-dark-phone-error',
      route: '/register',
      state: 'validation_error_phone_tab',
      locale: 'bn',
      theme: 'dark',
    });

    // Screen 04: Verify
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/verify?channel=email');
    await runAxeAudit(page, {
      label: 'verify-mobile-en-light',
      route: '/verify?channel=email',
      state: 'missing_draft_reentry',
      locale: 'en',
      theme: 'light',
    });

    // Screen 05: Forgot Password (Light & Dark)
    await page.goto('/forgot-password');
    await runAxeAudit(page, {
      label: 'forgot-password-mobile-en-light',
      route: '/forgot-password',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });

    // Screen 06: Reset Password (Dark)
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.goto('/reset-password');
    await runAxeAudit(page, {
      label: 'reset-password-mobile-en-dark',
      route: '/reset-password',
      state: 'initial',
      locale: 'en',
      theme: 'dark',
    });
  });

  test('Onboarding & Roadmap Draft routes (Screens 07–12): axe-core WCAG 2.1 AA, RadioCard/Switch/Modal keyboard focus trap & restore', async ({
    page,
  }) => {
    await resetHarness({
      config: { jobMode: 'succeed', suggestedLevel: 'junior' },
      user: { onboarding_complete: false },
    });
    await page.setViewportSize({ width: 768, height: 1024 });
    await signIn(page, { locale: 'en', theme: 'light' });
    await page.waitForURL(/\/onboarding/);

    // Screen 07: Profile Setup
    await page.getByRole('heading', { name: /Complete Your Profile/i }).waitFor();
    await runAxeAudit(page, {
      label: 'onboarding-profile-tablet-en-light',
      route: '/onboarding/profile',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    await page.getByLabel(/full name/i).fill('Amina Rahman');
    await page.getByLabel(/current role \/ profession/i).fill('CS Graduate');
    await page.getByLabel(/experience level/i).selectOption('beginner');
    await page.getByRole('button', { name: /save & next/i }).click();

    // Screen 08: Skills Setup (Dark theme + ToggleSwitch None)
    await page.getByRole('heading', { name: 'Your Skills' }).waitFor();
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.reload();
    await page.getByRole('heading', { name: 'Your Skills' }).waitFor();
    await page.getByRole('switch', { name: /no prior technical skills/i }).click();
    await runAxeAudit(page, {
      label: 'onboarding-skills-tablet-en-dark',
      route: '/onboarding/skills',
      state: 'beginner_none_selected',
      locale: 'en',
      theme: 'dark',
    });
    await page.getByRole('button', { name: /save & next/i }).click();

    // Screen 09: Learning Preferences (RadioCard selected)
    await page.getByRole('heading', { name: /how do you like to learn/i }).waitFor();
    // Phase D Check 12: Submit button is disabled before selection
    const prefSaveBtn = page.getByRole('button', { name: /save & next/i });
    await expect(prefSaveBtn).toBeDisabled();
    await page.getByRole('radio', { name: /^Hands-on/ }).click();
    await expect(prefSaveBtn).toBeEnabled();
    // Wait for button CSS color transition from disabled -> enabled to finish before contrast scan
    await expect
      .poll(async () =>
        prefSaveBtn.evaluate((el) => el.getAnimations().length),
      )
      .toBe(0);
    await runAxeAudit(page, {
      label: 'onboarding-preferences-tablet-en-dark',
      route: '/onboarding/preferences',
      state: 'selected_radiocard',
      locale: 'en',
      theme: 'dark',
    });
    await prefSaveBtn.click();

    // Screen 10: Goal Setup (Light theme)
    await page.getByRole('heading', { name: /what is your career goal/i }).waitFor();
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.reload();
    await page.getByRole('heading', { name: /what is your career goal/i }).waitFor();
    await runAxeAudit(page, {
      label: 'onboarding-goal-tablet-en-light',
      route: '/onboarding/goal',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    // Phase D Check 8: Combobox arrow-key navigation & Escape dismissal
    const goalCombobox = page.getByRole('combobox', { name: /career goal/i });
    await goalCombobox.click();
    await page.keyboard.press('ArrowDown');
    await expect(goalCombobox).toHaveAttribute('aria-expanded', 'true');
    await expect(goalCombobox).toHaveAttribute('aria-activedescendant', /.+/);
    await page.keyboard.press('Escape');
    await expect(goalCombobox).toHaveAttribute('aria-expanded', 'false');
    await goalCombobox.fill('Backend developer with Node.js');
    await page.getByLabel(/preferred daily hours/i).fill('2');
    await page.getByLabel(/target career level/i).selectOption('junior');
    await page.getByRole('button', { name: /analyze goal/i }).click();

    // Screen 11: Goal Clarification & Confirmation
    await page.getByRole('heading', { name: /confirm your role/i }).waitFor();
    await runAxeAudit(page, {
      label: 'onboarding-clarify-tablet-en-light',
      route: '/onboarding/clarify',
      state: 'awaiting_confirmation',
      locale: 'en',
      theme: 'light',
    });
    await page.getByRole('button', { name: /^confirm role$/i }).click();
    await page.getByRole('heading', { name: /goal confirmed/i }).waitFor();
    await page.getByRole('button', { name: /generate my roadmap now/i }).click();

    // Screen 12: Roadmap Draft + HoursPromptModal open/Escape focus restore
    await page.waitForURL(/\/roadmaps\/[^/]+\/draft$/, { timeout: 30_000 });
    await page.getByRole('heading', { name: /Backend Development/i }).waitFor({ timeout: 20_000 });
    await runAxeAudit(page, {
      label: 'roadmap-draft-tablet-en-light',
      route: '/roadmaps/[id]/draft',
      state: 'draft_ready',
      locale: 'en',
      theme: 'light',
    });

    const reportBtn = page.getByRole('button', { name: /report issue/i }).first();
    await reportBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await runAxeAudit(page, {
      label: 'roadmap-draft-report-modal-open',
      route: '/roadmaps/[id]/draft',
      state: 'modal_open',
      locale: 'en',
      theme: 'light',
    });
    // Verify keyboard Tab and Shift+Tab trapping stays inside dialog
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      expect(inside, `Tab step ${step + 1} escaped modal dialog`).toBe(true);
    }
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('Shift+Tab');
      const inside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      expect(inside, `Shift+Tab step ${step + 1} escaped modal dialog`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(reportBtn).toBeFocused();
  });

  test('Active learner workspace (Screens 13–22 + /profile): axe-core WCAG 2.1 AA across Light/Dark, EN/BN, Quiz, Mentor, Tech Updates, Settings Modal, and Reduced Motion', async ({
    page,
  }) => {
    await resetHarness({
      seedActiveWorkspace: true,
      user: {
        onboarding_complete: true,
        effective_access: { technology_update: false },
      },
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, { locale: 'en', theme: 'light' });
    await page.waitForURL(/\/dashboard/);
    const state = await getHarnessState();
    const roadmapId = state.roadmaps[0].id;

    // Screen 13: Dashboard (EN Light & BN Dark)
    await expect(page.locator('#main-content h1')).toBeVisible();
    // Phase D Check 10 (Desktop): Sidebar navigation links are keyboard-focusable with aria-current="page"
    const activeSidebarLink = page
      .getByRole('complementary', { name: /primary sidebar/i })
      .locator('a[aria-current="page"]');
    await activeSidebarLink.focus();
    await expect(activeSidebarLink).toBeFocused();
    await runAxeAudit(page, {
      label: 'dashboard-desktop-en-light',
      route: '/dashboard',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'bn', theme: 'dark' });
    await page.reload();
    await expect(page.locator('#main-content h1')).toBeVisible();
    await runAxeAudit(page, {
      label: 'dashboard-desktop-bn-dark',
      route: '/dashboard',
      state: 'initial',
      locale: 'bn',
      theme: 'dark',
    });

    // Screen 14: Career Profile (Dark)
    await waitForAppReady(page, '/career-profile');
    await runAxeAudit(page, {
      label: 'career-profile-desktop-bn-dark',
      route: '/career-profile',
      state: 'initial',
      locale: 'bn',
      theme: 'dark',
    });

    // Supporting Learner Route: /profile (Light)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await waitForAppReady(page, '/profile');
    await runAxeAudit(page, {
      label: 'profile-desktop-en-light',
      route: '/profile',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });

    // Screen 15: Roadmaps list & detail (Light & Dark)
    await waitForAppReady(page, '/roadmaps');
    await runAxeAudit(page, {
      label: 'roadmaps-desktop-en-light',
      route: '/roadmaps',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await waitForAppReady(page, `/roadmaps/${roadmapId}`);
    await runAxeAudit(page, {
      label: 'roadmap-detail-desktop-en-dark',
      route: '/roadmaps/[id]',
      state: 'locked_detail',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 16: Daily Plan (Light)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await waitForAppReady(page, '/daily-plan');
    await runAxeAudit(page, {
      label: 'daily-plan-desktop-en-light',
      route: '/daily-plan',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });

    // Screen 17: Today (Dark)
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await waitForAppReady(page, '/today');
    await runAxeAudit(page, {
      label: 'today-desktop-en-dark',
      route: '/today',
      state: 'ready',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 18: Quiz (Intro + Active + Graded Review in Light)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await waitForAppReady(page, '/today');
    await page.getByRole('button', { name: /Start Practice Quiz/i }).click();
    await page.waitForURL(/\/quiz\//);
    await expect(page.locator('#quiz-start-heading')).toBeVisible();
    await runAxeAudit(page, {
      label: 'quiz-intro-desktop-en-light',
      route: '/quiz/[attemptId]',
      state: 'intro',
      locale: 'en',
      theme: 'light',
    });
    await page.getByRole('button', { name: /Start Practice Quiz|Start Quiz/i }).click();
    await expect(page.getByText('201 Created')).toBeVisible();
    await runAxeAudit(page, {
      label: 'quiz-active-desktop-en-light',
      route: '/quiz/[attemptId]',
      state: 'in_progress',
      locale: 'en',
      theme: 'light',
    });
    await page.getByText('201 Created').click();
    await page.getByRole('button', { name: /Submit Quiz/i }).first().click();
    const confirmModal = page.getByRole('dialog');
    await expect(confirmModal).toBeVisible();
    await confirmModal.getByRole('button', { name: /Submit Anyway|Confirm/i }).click();
    await page.getByText(/AI Practice Review/i).first().waitFor({ timeout: 15_000 });
    await runAxeAudit(page, {
      label: 'quiz-graded-desktop-en-light',
      route: '/quiz/[attemptId]',
      state: 'graded_review',
      locale: 'en',
      theme: 'light',
    });

    // Screen 19: Progress (Overview Light + Skill Evidence Drawer + Dark)
    await waitForAppReady(page, '/progress');
    await runAxeAudit(page, {
      label: 'progress-desktop-en-light',
      route: '/progress',
      state: 'overview',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await waitForAppReady(page, '/progress');
    await runAxeAudit(page, {
      label: 'progress-desktop-en-dark',
      route: '/progress',
      state: 'overview',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 20: AI Mentor (Empty state BN Light + Active conversation EN Dark)
    await page.setViewportSize({ width: 360, height: 800 });
    await setPreferences(page, { locale: 'bn', theme: 'light' });
    await page.goto('/mentor');
    await expect(page.locator('#main-content')).toBeVisible();
    await page.waitForTimeout(300);
    // Phase D Check 10 (Mobile): BottomNavigation is keyboard-focusable with active aria-current="page"
    const activeBottomNav = page.locator('nav[role="navigation"] a[aria-current="page"]').last();
    await activeBottomNav.focus();
    await expect(activeBottomNav).toBeFocused();
    await runAxeAudit(page, {
      label: 'mentor-empty-mobile-bn-light',
      route: '/mentor',
      state: 'empty',
      locale: 'bn',
      theme: 'light',
    });

    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.goto('/mentor');
    await page
      .getByRole('button', { name: /Focus Roadmap|Start Conversation/i })
      .first()
      .click();
    await expect(page.locator('#main-content textarea').first()).toBeVisible();
    await runAxeAudit(page, {
      label: 'mentor-active-mobile-en-dark',
      route: '/mentor',
      state: 'active_chat',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 21: Tech Updates (Feature-OFF locked state Light & Dark)
    await page.setViewportSize({ width: 1440, height: 900 });
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/tech-updates');
    await expect(page.locator('#main-content h1')).toBeVisible();
    await runAxeAudit(page, {
      label: 'tech-updates-locked-desktop-en-light',
      route: '/tech-updates',
      state: 'feature_disabled',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.reload();
    await expect(page.locator('#main-content h1')).toBeVisible();
    await runAxeAudit(page, {
      label: 'tech-updates-locked-desktop-en-dark',
      route: '/tech-updates',
      state: 'feature_disabled',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 22: Account Settings (Light + Dark + Destructive Deletion Modal open/Escape restore)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/settings');
    await expect(page.locator('#main-content h1')).toBeVisible();
    await runAxeAudit(page, {
      label: 'settings-desktop-en-light',
      route: '/settings',
      state: 'initial',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await page.reload();
    await expect(page.locator('#main-content h1')).toBeVisible();
    await runAxeAudit(page, {
      label: 'settings-desktop-en-dark',
      route: '/settings',
      state: 'initial',
      locale: 'en',
      theme: 'dark',
    });

    // Verify prefers-reduced-motion: reduce suppresses CSS animation & transition durations
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const motionDurations = await page.evaluate(() => {
      const btn = document.querySelector('button');
      if (!btn) return null;
      const s = window.getComputedStyle(btn);
      return {
        transitionDuration: s.transitionDuration,
        animationDuration: s.animationDuration,
      };
    });
    expect(motionDurations).not.toBeNull();
    expect(parseFloat(motionDurations!.transitionDuration)).toBeLessThanOrEqual(0.01);
  });

  test('Admin Console routes (Screens 23–25 + /admin/audit-logs): axe-core WCAG 2.1 AA across Light/Dark and User Detail Drawer focus management', async ({
    page,
  }) => {
    await resetHarness({
      seedActiveWorkspace: true,
      user: {
        role: 'ADMIN',
        email: 'admin@example.com',
        onboarding_complete: true,
      },
      userMetadata: { full_name: 'Platform Admin' },
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, { locale: 'en', theme: 'light', email: 'admin@example.com' });
    await page.waitForURL(/\/admin/, { timeout: 20_000 });

    // Screen 23: Admin Usage Dashboard (Light & Dark)
    await waitForAppReady(page, '/admin');
    await runAxeAudit(page, {
      label: 'admin-usage-desktop-en-light',
      route: '/admin',
      state: 'loaded',
      locale: 'en',
      theme: 'light',
    });
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await waitForAppReady(page, '/admin');
    await runAxeAudit(page, {
      label: 'admin-usage-desktop-en-dark',
      route: '/admin',
      state: 'loaded',
      locale: 'en',
      theme: 'dark',
    });

    // Screen 24: Admin Users (Light + Detail Drawer open/Escape restore)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await waitForAppReady(page, '/admin/users');
    await runAxeAudit(page, {
      label: 'admin-users-desktop-en-light',
      route: '/admin/users',
      state: 'loaded',
      locale: 'en',
      theme: 'light',
    });
    const inspectBtn = page.getByRole('button', { name: /Inspect/i }).first();
    await expect(inspectBtn).toBeVisible();
    await inspectBtn.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await runAxeAudit(page, {
      label: 'admin-users-drawer-open-en-light',
      route: '/admin/users',
      state: 'drawer_open',
      locale: 'en',
      theme: 'light',
    });
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(inspectBtn).toBeFocused();

    // Screen 25: Admin Feature Controls (Dark)
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await waitForAppReady(page, '/admin/features');
    await runAxeAudit(page, {
      label: 'admin-features-desktop-en-dark',
      route: '/admin/features',
      state: 'loaded',
      locale: 'en',
      theme: 'dark',
    });

    // Supporting Admin Route: /admin/audit-logs (Light)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await waitForAppReady(page, '/admin/audit-logs');
    await runAxeAudit(page, {
      label: 'admin-audit-logs-desktop-en-light',
      route: '/admin/audit-logs',
      state: 'loaded',
      locale: 'en',
      theme: 'light',
    });
  });
});
