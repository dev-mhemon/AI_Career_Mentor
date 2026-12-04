import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const HARNESS_PORT = Number(process.env.E2E_HARNESS_PORT ?? 4199);
const HARNESS_URL = `http://127.0.0.1:${HARNESS_PORT}`;
const SCREENSHOT_DIR = (process.env.E2E_SCREENSHOT_DIR || '').trim();

async function maybeScreenshot(page: Page, filename: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename) });
}

async function resetHarness(payload: Record<string, unknown> = {}) {
  const res = await fetch(`${HARNESS_URL}/__e2e/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  expect(res.ok).toBe(true);
}

async function patchHarnessConfig(payload: Record<string, unknown> = {}) {
  const res = await fetch(`${HARNESS_URL}/__e2e/config`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  expect(res.ok).toBe(true);
}

async function getHarnessState(): Promise<{
  calls: {
    epT01: Array<unknown>;
    epM03: Array<{ conversation_id: string; client_message_id: string }>;
  };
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
    {
      name: 'acm_locale',
      value: locale,
      domain: baseURL.hostname,
      path: '/',
    },
    {
      name: 'acm_theme',
      value: theme,
      domain: baseURL.hostname,
      path: '/',
    },
  ]);
}

async function signIn(page: Page, locale: 'en' | 'bn' = 'en', theme: 'light' | 'dark' = 'light') {
  await page.context().clearCookies();
  await page.goto('/login');
  await setPreferences(page, { locale, theme });
  await page.reload();
  await page.locator('input[name="email"]').fill('learner@example.com');
  await page.locator('input[name="password"]').fill('StrongPass123!');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

function attachRuntimeWatchers(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  let allowExpectedErrors = false;

  page.on('console', (msg) => {
    if (msg.type() === 'error' && !allowExpectedErrors) {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    if (!allowExpectedErrors) {
      pageErrors.push(String(err));
    }
  });
  page.on('response', (res) => {
    if (!allowExpectedErrors && res.status() >= 500 && !res.url().includes('/__e2e/')) {
      failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  return {
    consoleErrors,
    pageErrors,
    failedRequests,
    setAllowExpectedErrors(value: boolean) {
      allowExpectedErrors = value;
    },
  };
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `[${label}] horizontal overflow: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function assertSkipLinkPresent(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const skip = document.querySelector('a[href="#main-content"]');
    const main = document.getElementById('main-content');
    const firstFocusable = document.querySelector(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    return {
      hasSkip: Boolean(skip),
      hasMain: Boolean(main),
      isFirstFocusable: skip !== null && skip === firstFocusable,
    };
  });
  expect(result.hasSkip, `[${label}] missing skip link`).toBe(true);
  expect(result.hasMain, `[${label}] missing #main-content target`).toBe(true);
  expect(result.isFirstFocusable, `[${label}] skip link must be first focusable control`).toBe(
    true,
  );
}

async function assertHeaderControlsFitAndDoNotOverlap(page: Page, label: string) {
  const headerAudit = await page.evaluate(() => {
    const header = document.querySelector('header');
    if (!header) return { missing: true, outOfBounds: [], overlaps: [] as string[] };
    const vw = window.innerWidth;
    const controls = Array.from(header.querySelectorAll('a, button, input')).filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });

    const boxes = controls.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        label:
          el.getAttribute('aria-label') ||
          (el.textContent || '').trim().slice(0, 24) ||
          el.tagName,
        left: Math.round(r.left * 10) / 10,
        right: Math.round(r.right * 10) / 10,
        top: Math.round(r.top * 10) / 10,
        bottom: Math.round(r.bottom * 10) / 10,
      };
    });

    const outOfBounds = boxes.filter((b) => b.left < -1 || b.right > vw + 1);
    const overlaps: string[] = [];
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 2 && yOverlap > 2) {
          overlaps.push(`${a.label} overlaps ${b.label}`);
        }
      }
    }
    return { missing: false, outOfBounds, overlaps };
  });

  expect(headerAudit.missing, `[${label}] missing <header>`).toBe(false);
  expect(
    headerAudit.outOfBounds,
    `[${label}] header controls clipped outside viewport`,
  ).toEqual([]);
  expect(headerAudit.overlaps, `[${label}] header controls overlap`).toEqual([]);
}

async function assertBottomNavNoClipping(page: Page, label: string) {
  const navAudit = await page.evaluate(() => {
    const nav = document.querySelector('nav.fixed.bottom-0');
    if (!nav) return { visible: false, outOfBounds: [] as string[], overlaps: [] as string[] };
    const style = window.getComputedStyle(nav);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return { visible: false, outOfBounds: [] as string[], overlaps: [] as string[] };
    }
    const vw = window.innerWidth;
    const items = Array.from(nav.querySelectorAll('a, span')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName,
        text: (el.textContent || '').trim(),
        left: r.left,
        right: r.right,
        width: r.width,
      };
    });
    const outOfBounds = items
      .filter((item) => item.width > 0 && (item.left < -1 || item.right > vw + 1))
      .map((item) => `${item.tag}(${item.text}) [${item.left.toFixed(1)}, ${item.right.toFixed(1)}]`);

    const links = Array.from(nav.querySelectorAll('a')).map((el) => {
      const r = el.getBoundingClientRect();
      return { text: (el.textContent || '').trim(), left: r.left, right: r.right };
    });
    const overlaps: string[] = [];
    for (let i = 0; i < links.length - 1; i += 1) {
      if (links[i].right - links[i + 1].left > 1) {
        overlaps.push(`${links[i].text} overlaps ${links[i + 1].text}`);
      }
    }
    return { visible: true, outOfBounds, overlaps };
  });

  expect(navAudit.visible, `[${label}] mobile BottomNavigation expected visible`).toBe(true);
  expect(navAudit.outOfBounds, `[${label}] BottomNavigation items clipped`).toEqual([]);
  expect(navAudit.overlaps, `[${label}] BottomNavigation links overlap`).toEqual([]);
}

async function gotoAndWaitForRouteReady(page: Page, route: string) {
  const isGetOk = (urlPart: string) => (res: { url(): string; request(): { method(): string }; status(): number }) =>
    res.request().method() === 'GET' && res.url().includes(urlPart) && res.status() < 500;

  if (route === '/today') {
    const todayRes = page.waitForResponse(isGetOk('/api/v1/learning/today'));
    const resourcesRes = page.waitForResponse(isGetOk('/api/v1/learning/resources'));
    await page.goto(route);
    await Promise.all([todayRes, resourcesRes]);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('#main-content h2').first()).toBeVisible();
    return;
  }

  if (route === '/progress') {
    const roadmapsRes = page.waitForResponse(isGetOk('/api/v1/roadmaps'));
    const progressRes = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.url().includes('/api/v1/progress') &&
        !res.url().includes('/api/v1/progress/history') &&
        res.status() < 500,
    );
    const historyRes = page.waitForResponse(isGetOk('/api/v1/progress/history'));
    await page.goto(route);
    await Promise.all([roadmapsRes, progressRes, historyRes]);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('#main-content h1')).toBeVisible();
    await expect(page.locator('#main-content article').first()).toBeVisible();
    return;
  }

  if (route === '/daily-plan') {
    const planRes = page.waitForResponse(isGetOk('/api/v1/learning/daily-plan'));
    await page.goto(route);
    await planRes;
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('#main-content h1')).toBeVisible();
    return;
  }

  await page.goto(route);
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.locator('#main-content h1')).toBeVisible();
}

test.describe('R32-APP-UX-AI — Browser Qualification Slice 01', () => {
  test('Public landing (EN/BN, light/dark), unauthenticated route protection, and registration/verify R16 & R18 safeguards', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({ user: { onboarding_complete: false } });
    await page.setViewportSize({ width: 360, height: 800 });

    // 1. Public Landing in EN Light & BN Dark at 360x800 (R32-UX-02, R32-UX-04, R32-UX-07)
    await page.goto('/');
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.reload();
    await assertNoHorizontalOverflow(page, 'landing-en-light-360');
    await assertSkipLinkPresent(page, 'landing-en-light-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'landing-en-light-360');

    const menuTrigger = page.getByRole('button', { name: /Open navigation menu/i });
    await expect(menuTrigger).toBeVisible();
    await menuTrigger.click();
    await expect(page.getByRole('navigation', { name: /Mobile navigation/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: /Mobile navigation/i })).toBeHidden();

    await setPreferences(page, { locale: 'bn', theme: 'dark' });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertNoHorizontalOverflow(page, 'landing-bn-dark-360');
    await assertSkipLinkPresent(page, 'landing-bn-dark-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'landing-bn-dark-360');

    // 2. Unauthenticated route protection
    for (const protectedRoute of ['/dashboard', '/today', '/mentor', '/progress', '/career-profile']) {
      await page.goto(protectedRoute);
      await expect(page).toHaveURL(/\/login/);
    }

    // 3. Registration validation preserves input (R16) and Verify keeps PII out of URL (R18)
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/register');
    await assertNoHorizontalOverflow(page, 'register-en-360');
    await page.locator('input[name="identifier"]').fill('new.learner@example.com');
    await page.locator('input[name="password"]').fill('StrongPass123!');
    await page.locator('input[name="confirmPassword"]').fill('MismatchPass123!');
    await page.locator('input[name="privacy_consent"]').check({ force: true });
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[name="identifier"]')).toHaveValue('new.learner@example.com');

    await page.locator('input[name="confirmPassword"]').fill('StrongPass123!');
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/verify\?channel=email/);
    expect(page.url()).not.toContain('new.learner@example.com');

    const sessionKeys = await page.evaluate(() => Object.keys(window.sessionStorage));
    expect(sessionKeys).toContain('mentor_verification_draft');
    for (const key of sessionKeys) {
      expect(['mentor_verification_draft', 'acm:telemetry:anonymous_session_id']).toContain(key);
    }

    for (let i = 0; i < 6; i += 1) {
      await page.locator(`[data-otp-cell="${i}"]`).fill(String(i + 1));
    }
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/onboarding/);

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });

  test('Onboarding, goal timeout input preservation (R16), roadmap draft lock, and mobile header/search regressions (R32-UX-01, R32-UX-08)', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({
      config: { jobMode: 'succeed', suggestedLevel: 'junior' },
      user: { onboarding_complete: false },
    });
    await page.setViewportSize({ width: 360, height: 800 });

    await signIn(page, 'en', 'light');
    await page.waitForURL(/\/onboarding/);
    await page.getByRole('heading', { name: /Complete Your Profile/i }).waitFor();
    await assertNoHorizontalOverflow(page, 'onboarding-step1-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'onboarding-step1-360');
    await assertSkipLinkPresent(page, 'onboarding-step1-360');

    // Step 1 -> Step 2 -> Step 3 -> Step 4
    await page.getByLabel(/full name/i).fill('Amina Rahman');
    await page.getByLabel(/current role \/ profession/i).fill('CS Graduate');
    await page.getByLabel(/experience level/i).selectOption('beginner');
    await page.getByRole('button', { name: /save & next/i }).click();

    await page.getByRole('heading', { name: 'Your Skills' }).waitFor();
    await page.getByRole('switch', { name: /no prior technical skills/i }).click();
    await page.getByRole('button', { name: /save & next/i }).click();

    await page.getByRole('heading', { name: /how do you like to learn/i }).waitFor();
    await page.getByRole('radio', { name: /^Hands-on/ }).click();
    await page.getByRole('button', { name: /save & next/i }).click();

    await page.getByRole('heading', { name: /what is your career goal/i }).waitFor();

    // First goal submit triggers simulated 504 -> entered goal text preserved (R16)
    watchers.setAllowExpectedErrors(true);
    await patchHarnessConfig({ goalFailOnce: 'timeout' });
    const goalInput = page.getByRole('combobox', { name: /career goal/i });
    const goalText = 'Backend developer with Node.js';
    await goalInput.fill(goalText);
    await page.getByLabel(/preferred daily hours/i).fill('2');
    await page.getByLabel(/target career level/i).selectOption('junior');
    await page.getByRole('button', { name: /analyze goal/i }).click();
    await page.locator('[role="alert"]').first().waitFor({ timeout: 10_000 });
    await expect(goalInput).toHaveValue(goalText);
    watchers.setAllowExpectedErrors(false);

    // Retry succeeds -> Step 5 -> Confirm -> Generate Roadmap -> /roadmaps/[id]/draft
    await page.getByRole('button', { name: /analyze goal/i }).click();
    await page.getByRole('heading', { name: /confirm your role/i }).waitFor();
    await page.getByRole('button', { name: /^confirm role$/i }).click();
    await page.getByRole('heading', { name: /goal confirmed/i }).waitFor();
    await page.getByRole('button', { name: /generate my roadmap now/i }).click();
    await page.waitForURL(/\/roadmaps\/[^/]+\/draft$/, { timeout: 30_000 });
    await page.getByRole('heading', { name: /Backend Development/i }).waitFor({ timeout: 20_000 });

    // R32-UX-01: zero horizontal overflow and zero overlapping header controls on roadmap draft at 360x800
    await assertNoHorizontalOverflow(page, 'roadmap-draft-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'roadmap-draft-360');
    await assertSkipLinkPresent(page, 'roadmap-draft-360');

    // R32-UX-08: mobile drawer trigger >= 44x44px
    const openSidebarBox = await page
      .getByRole('button', { name: 'Open sidebar' })
      .boundingBox();
    expect(openSidebarBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(openSidebarBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // R32-UX-01: Mobile Quick Search expands cleanly below header and Escape closes results then panel restoring focus
    const mobileSearchTrigger = page.getByRole('button', { name: 'Quick Search' });
    await expect(mobileSearchTrigger).toBeVisible();
    await mobileSearchTrigger.click();
    const searchInput = page.getByRole('searchbox', { name: 'Quick Search' });
    await expect(searchInput).toBeVisible();
    await searchInput.fill('plan');
    await expect(page.getByRole('region', { name: 'Quick search results' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: 'Quick search results' })).toBeHidden();
    await expect(searchInput).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(searchInput).toBeHidden();
    await expect(mobileSearchTrigger).toBeFocused();

    // Lock roadmap via HoursPromptModal -> lands on /today
    await page.getByRole('button', { name: /lock roadmap/i }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const todayAfterLockRes = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.url().includes('/api/v1/learning/today') &&
        res.status() < 500,
    );
    const resourcesAfterLockRes = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.url().includes('/api/v1/learning/resources') &&
        res.status() < 500,
    );
    await dialog.locator('button[type="submit"]').click();
    await page.waitForURL(/\/today/, { timeout: 20_000 });
    await Promise.all([todayAfterLockRes, resourcesAfterLockRes]);
    await expect(page.locator('#main-content h2').first()).toBeVisible();

    // Career Profile check
    await page.goto('/career-profile');
    await assertNoHorizontalOverflow(page, 'career-profile-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'career-profile-360');

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });

  test('Active workspace across Mobile (360), Tablet (768), Desktop (1440), EN/BN, Light/Dark, N01, BottomNavigation (R32-UX-03), Today (R32-UX-07), Offline & Slow Network', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({
      seedActiveWorkspace: true,
      user: {
        onboarding_complete: true,
        effective_access: { technology_update: false },
      },
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await signIn(page, 'bn', 'light');
    await page.waitForURL(/\/dashboard/);

    // N01: Zero calls to EP-T01 when technology_update is false
    const stateAfterDashboard = await getHarnessState();
    expect(stateAfterDashboard.calls.epT01).toHaveLength(0);
    const activeRoadmapId = stateAfterDashboard.roadmaps[0].id;

    const routes = [
      '/dashboard',
      '/roadmaps',
      `/roadmaps/${activeRoadmapId}`,
      '/daily-plan',
      '/today',
      '/progress',
    ];

    // Mobile 360x800 in Bangla Light (worst-case width for BottomNavigation & Header)
    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      await assertNoHorizontalOverflow(page, `mobile-bn-${route}`);
      await assertSkipLinkPresent(page, `mobile-bn-${route}`);
      await assertHeaderControlsFitAndDoNotOverlap(page, `mobile-bn-${route}`);
      await assertBottomNavNoClipping(page, `mobile-bn-${route}`);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText.toLowerCase()).not.toContain('job ready');
    }

    // Today specific checks: zero "Mark Complete" buttons and non-truncated topic heading (R32-UX-07)
    await setPreferences(page, { locale: 'en', theme: 'dark' });
    await gotoAndWaitForRouteReady(page, '/today');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertNoHorizontalOverflow(page, 'mobile-en-dark-today');
    await expect(page.getByRole('button', { name: /Mark Complete/i })).toHaveCount(0);

    const todayHeadingOverflow = await page.evaluate(() => {
      const heading = document.querySelector('#main-content h2');
      if (!heading) return null;
      const style = window.getComputedStyle(heading);
      return { textOverflow: style.textOverflow, whiteSpace: style.whiteSpace };
    });
    expect(todayHeadingOverflow?.textOverflow).not.toBe('ellipsis');

    // Tablet 768x1024 (EN Light) and Desktop 1440x900 (BN Dark)
    await page.setViewportSize({ width: 768, height: 1024 });
    await setPreferences(page, { locale: 'en', theme: 'light' });
    for (const route of ['/dashboard', '/today', '/progress']) {
      await gotoAndWaitForRouteReady(page, route);
      await assertNoHorizontalOverflow(page, `tablet-en-${route}`);
      await assertSkipLinkPresent(page, `tablet-en-${route}`);
      await assertHeaderControlsFitAndDoNotOverlap(page, `tablet-en-${route}`);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await setPreferences(page, { locale: 'bn', theme: 'dark' });
    for (const route of ['/dashboard', '/daily-plan', '/progress']) {
      await gotoAndWaitForRouteReady(page, route);
      await assertNoHorizontalOverflow(page, `desktop-bn-dark-${route}`);
      await assertSkipLinkPresent(page, `desktop-bn-dark-${route}`);
      await assertHeaderControlsFitAndDoNotOverlap(page, `desktop-bn-dark-${route}`);
    }

    // Offline & reconnected banners
    watchers.setAllowExpectedErrors(true);
    await page.context().setOffline(true);
    await expect(page.getByRole('status').first()).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByRole('status').first()).toBeVisible();
    watchers.setAllowExpectedErrors(false);

    // Slow-network check on /progress
    await patchHarnessConfig({ delayMs: 350 });
    await page.goto('/progress');
    await expect(page.locator('#main-content')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'slow-network-progress');
    await patchHarnessConfig({ delayMs: 0 });

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });

  test('Quiz autosave preservation, graded Retry button wrapping (R32-UX-06), and AI Mentor mobile composer & header layout (R32-UX-05, R16, R34)', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({
      seedActiveWorkspace: true,
      user: { onboarding_complete: true },
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await signIn(page, 'en', 'light');

    // 1. Start Quiz from /today
    await page.goto('/today');
    await page.getByRole('button', { name: /Start Practice Quiz/i }).click();
    await page.waitForURL(/\/quiz\//);
    await assertNoHorizontalOverflow(page, 'quiz-intro-360');

    await expect(page.locator('#quiz-start-heading')).toBeVisible();
    await page.getByRole('button', { name: /Start Practice Quiz|Start Quiz/i }).click();

    // Answer Q1 (MCQ)
    await page.getByText('201 Created').click();

    // Answer Q3 (Free Response) while autosave fails once with 503 -> text preserved (R16)
    watchers.setAllowExpectedErrors(true);
    await patchHarnessConfig({ quizAutosaveFailOnce: true });
    const frText =
      'PUT replaces the target resource idempotently while PATCH applies partial modifications to fields.';
    const frTextarea = page.locator('textarea').first();
    await frTextarea.fill(frText);
    await page.waitForTimeout(1400);
    await expect(frTextarea).toHaveValue(frText);
    watchers.setAllowExpectedErrors(false);

    // Submit Quiz (with Q2 unanswered -> Confirm Unanswered Modal -> Confirm)
    await page.getByRole('button', { name: /Submit Quiz/i }).first().click();
    const unansweredModal = page.getByRole('dialog');
    await expect(unansweredModal).toBeVisible();
    await unansweredModal.getByRole('button', { name: /Submit Anyway|Confirm/i }).click();

    // Graded results & R32-UX-06 Retry Quiz button stays within bounds + R34 zero star ratings
    await page.getByText(/AI Practice Review/i).first().waitFor({ timeout: 15_000 });
    const retryBtn = page.getByRole('button', { name: /Retry Quiz/i });
    await expect(retryBtn).toBeVisible();
    await assertNoHorizontalOverflow(page, 'quiz-result-360');
    const retryMetrics = await retryBtn.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        right: rect.right,
        vw: window.innerWidth,
      };
    });
    expect(retryMetrics.scrollWidth).toBeLessThanOrEqual(retryMetrics.clientWidth + 1);
    expect(retryMetrics.right).toBeLessThanOrEqual(retryMetrics.vw);
    await expect(
      page.locator('[role="radiogroup"][aria-label*="rate" i], [data-testid*="star-rating"]'),
    ).toHaveCount(0);

    // 2. AI Mentor at 360x800 in Bangla (R32-UX-05a empty-state wrap, R32-UX-05b composer above BottomNav)
    await setPreferences(page, { locale: 'bn', theme: 'light' });
    await page.goto('/mentor');
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, 'mentor-empty-bn-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'mentor-empty-bn-360');
    await assertBottomNavNoClipping(page, 'mentor-empty-bn-360');

    // R32-UX-05a: empty-state Conversations button and 90-day retention text do not overlap
    const emptyHeaderAudit = await page.evaluate(() => {
      const convBtn = Array.from(document.querySelectorAll('#main-content button')).find((b) =>
        (b.textContent || '').includes('কথোপকথন'),
      );
      const retention = Array.from(
        document.querySelectorAll('#main-content p, #main-content span'),
      ).find((el) => (el.textContent || '').includes('৯০ দিন'));
      if (!convBtn || !retention) return { found: false, overlaps: false };
      const a = convBtn.getBoundingClientRect();
      const b = retention.getBoundingClientRect();
      const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return { found: true, overlaps: xOverlap > 2 && yOverlap > 2 };
    });
    expect(emptyHeaderAudit.found).toBe(true);
    expect(emptyHeaderAudit.overlaps).toBe(false);

    // Open active mentor chat
    const startChatBtn = page
      .getByRole('button', {
        name: /ফোকাস রোডম্যাপ|Focus Roadmap|নতুন কথোপকথন|Start Conversation/i,
      })
      .first();
    await startChatBtn.click();
    const composer = page.locator('#main-content textarea').first();
    await expect(composer).toBeVisible();

    // R32-UX-05b: Send button sits fully above BottomNavigation
    const sendBtn = page.getByRole('button', { name: /বার্তা পাঠান|Send message/i });
    await expect(sendBtn).toBeVisible();
    const sendBox = await sendBtn.boundingBox();
    const navTop = await page.evaluate(() => {
      const nav = document.querySelector('nav.fixed.bottom-0');
      return nav ? Math.round(nav.getBoundingClientRect().top) : 0;
    });
    expect(navTop).toBeGreaterThan(0);
    expect(Math.round((sendBox?.y ?? 0) + (sendBox?.height ?? 0))).toBeLessThanOrEqual(navTop);

    // R16: Simulated 504 timeout preserves failed_retryable turn & retries with identical client_message_id
    watchers.setAllowExpectedErrors(true);
    await patchHarnessConfig({ mentorFailOnce: true });
    await composer.fill('আমি আজ HTTP পড়েছি — Idempotency-Key কেন দরকার?');
    await composer.press('Enter');
    const retrySendBtn = page
      .getByRole('button', { name: /আবার চেষ্টা করুন|retry/i })
      .first();
    await expect(retrySendBtn).toBeVisible();
    watchers.setAllowExpectedErrors(false);

    await retrySendBtn.click();
    await expect(page.getByText(/ডুপ্লিকেট ডেটা তৈরি হয় না/)).toBeVisible();

    const stateAfterMentor = await getHarnessState();
    expect(stateAfterMentor.calls.epM03.length).toBeGreaterThanOrEqual(2);
    expect(stateAfterMentor.calls.epM03[0].client_message_id).toBe(
      stateAfterMentor.calls.epM03[1].client_message_id,
    );

    // R34: zero rating or report controls on mentor chat
    await expect(
      page.locator('button[aria-label*="thumbs" i], button[aria-label*="report" i]'),
    ).toHaveCount(0);

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });

  test('R32-UX-09 tablet Sidebar (>=768px), R32-UX-08 44x44px mobile touch targets, and keyboard/focus/SkipLink accessibility verification', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({
      seedActiveWorkspace: true,
      user: { onboarding_complete: true },
    });

    const assertMinTouchTarget = async (
      locator: ReturnType<Page['locator']>,
      label: string,
      minW = 44,
      minH = 44,
    ) => {
      await expect(locator, `[${label}] expected visible`).toBeVisible();
      const box = await locator.boundingBox();
      expect(box, `[${label}] missing bounding box`).not.toBeNull();
      expect(
        Math.round((box?.width ?? 0) * 10) / 10,
        `[${label}] width=${box?.width} < ${minW}px`,
      ).toBeGreaterThanOrEqual(minW - 0.5);
      expect(
        Math.round((box?.height ?? 0) * 10) / 10,
        `[${label}] height=${box?.height} < ${minH}px`,
      ).toBeGreaterThanOrEqual(minH - 0.5);
    };

    // 1. Mobile 360x800 — R32-UX-08 on PublicHeader, Login password toggle, and Verify 6-cell OTP
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await setPreferences(page, { locale: 'bn', theme: 'light' });
    await page.reload();
    await assertNoHorizontalOverflow(page, 'remediation-landing-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'remediation-landing-360');
    await assertMinTouchTarget(page.getByTestId('theme-toggle'), 'public-theme-toggle');
    await assertMinTouchTarget(
      page.getByTestId('language-switcher').getByRole('button').nth(0),
      'public-lang-bn',
    );
    await assertMinTouchTarget(
      page.getByTestId('language-switcher').getByRole('button').nth(1),
      'public-lang-en',
    );
    await assertMinTouchTarget(
      page.locator('header button[aria-controls]').last(),
      'public-mobile-menu',
    );
    await maybeScreenshot(page, 'remediation-01-landing-mobile-360.png');

    // Login password visibility toggle >= 44x44px
    await setPreferences(page, { locale: 'en', theme: 'light' });
    await page.goto('/login');
    await assertNoHorizontalOverflow(page, 'remediation-login-360');
    await assertMinTouchTarget(
      page.locator('button[data-password-toggle="true"]'),
      'login-password-toggle',
    );
    await maybeScreenshot(page, 'remediation-02-login-mobile-360.png');

    // Register -> Verify 6-cell OTP each >= 44x44px on 360x800
    await resetHarness({ user: { onboarding_complete: false } });
    await page.goto('/register');
    await page.locator('input[name="identifier"]').fill('touch.target@example.com');
    await page.locator('input[name="password"]').fill('StrongPass123!');
    await page.locator('input[name="confirmPassword"]').fill('StrongPass123!');
    await page.locator('input[name="privacy_consent"]').check({ force: true });
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/verify\?channel=email/);
    await assertNoHorizontalOverflow(page, 'remediation-verify-360');
    for (let i = 0; i < 6; i += 1) {
      await assertMinTouchTarget(
        page.locator(`[data-otp-cell="${i}"]`),
        `verify-otp-cell-${i}`,
      );
    }
    await maybeScreenshot(page, 'remediation-03-verify-otp-mobile-360.png');

    // 2. Authenticated Mobile 360x800 — Header controls >= 44x44px, BottomNav visible, Sidebar drawer keyboard flow
    await resetHarness({
      seedActiveWorkspace: true,
      user: { onboarding_complete: true },
    });
    await signIn(page, 'en', 'light');
    await page.waitForURL(/\/dashboard/);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('#main-content h1')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'remediation-dashboard-360');
    await assertHeaderControlsFitAndDoNotOverlap(page, 'remediation-dashboard-360');
    await assertBottomNavNoClipping(page, 'remediation-dashboard-360');

    await assertMinTouchTarget(
      page.getByRole('button', { name: 'Open sidebar' }),
      'auth-open-sidebar',
    );
    await assertMinTouchTarget(
      page.getByRole('button', { name: 'Quick Search' }),
      'auth-mobile-search',
    );
    await assertMinTouchTarget(page.getByTestId('theme-toggle'), 'auth-theme-toggle');
    await assertMinTouchTarget(
      page.getByTestId('language-switcher').getByRole('button').nth(0),
      'auth-lang-bn',
    );
    await assertMinTouchTarget(
      page.getByTestId('language-switcher').getByRole('button').nth(1),
      'auth-lang-en',
    );
    await assertMinTouchTarget(
      page.getByRole('button', { name: 'Notifications' }),
      'auth-notifications',
    );
    await assertMinTouchTarget(
      page.locator('header button[aria-haspopup="menu"]'),
      'auth-user-menu',
    );

    const mobileNavLinks = page.locator('nav.fixed.bottom-0 a');
    await expect(mobileNavLinks).toHaveCount(5);
    for (let i = 0; i < 5; i += 1) {
      await assertMinTouchTarget(mobileNavLinks.nth(i), `bottom-nav-tab-${i}`);
    }
    await maybeScreenshot(page, 'remediation-04-dashboard-mobile-360.png');

    // Keyboard drawer open -> Escape closes & restores focus on mobile
    const openSidebarBtn = page.getByRole('button', { name: 'Open sidebar' });
    await openSidebarBtn.focus();
    await page.keyboard.press('Enter');
    await expect(openSidebarBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Close sidebar' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(openSidebarBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(openSidebarBtn).toBeFocused();

    // 3. Tablet 768x1024 — R32-UX-09 persistent Sidebar visible (md:flex/translate-x-0) & BottomNav hidden (md:hidden)
    await page.setViewportSize({ width: 768, height: 1024 });
    for (const route of ['/dashboard', '/today', '/mentor']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      await assertNoHorizontalOverflow(page, `remediation-tablet-768-${route}`);
      await assertHeaderControlsFitAndDoNotOverlap(page, `remediation-tablet-768-${route}`);

      const sidebar = page.getByRole('complementary', { name: 'Primary sidebar' });
      await expect(sidebar).toBeVisible();
      const sidebarBox = await sidebar.boundingBox();
      expect(sidebarBox?.x ?? -1).toBe(0);
      expect(sidebarBox?.width ?? 0).toBeGreaterThanOrEqual(240);

      // Mobile hamburger hidden & BottomNavigation hidden at >= 768px
      await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeHidden();
      await expect(page.locator('nav.fixed.bottom-0')).toBeHidden();
    }

    // Capture tablet screenshots (/dashboard and /mentor)
    await page.goto('/mentor');
    await page.waitForLoadState('networkidle');
    await maybeScreenshot(page, 'remediation-06-mentor-tablet-768.png');

    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
    await maybeScreenshot(page, 'remediation-05-dashboard-tablet-768.png');

    // Collapse & expand sidebar on tablet 768px
    const toggleSidebarBtn = page.getByRole('button', { name: 'Toggle sidebar' });
    await expect(toggleSidebarBtn).toBeVisible();
    await assertMinTouchTarget(toggleSidebarBtn, 'tablet-toggle-sidebar');
    await toggleSidebarBtn.click();
    await expect(toggleSidebarBtn).toHaveAttribute('aria-expanded', 'false');
    await expect
      .poll(async () => {
        const box = await page
          .getByRole('complementary', { name: 'Primary sidebar' })
          .boundingBox();
        return Math.round(box?.width ?? 0);
      })
      .toBe(72);
    await toggleSidebarBtn.click();
    await expect(toggleSidebarBtn).toHaveAttribute('aria-expanded', 'true');

    // 4. Keyboard-only Navigation, SkipLink Activation, Tab Order & Visible Focus Indicators
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');

    // First Tab lands on SkipLink and reveals it visibly with focus ring
    await page.keyboard.press('Tab');
    const skipLinkInfo = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return null;
      const rect = active.getBoundingClientRect();
      const style = window.getComputedStyle(active);
      return {
        tag: active.tagName,
        href: active.getAttribute('href'),
        width: rect.width,
        height: rect.height,
        hasVisibleFocus:
          (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
          style.boxShadow !== 'none',
      };
    });
    expect(skipLinkInfo?.tag).toBe('A');
    expect(skipLinkInfo?.href).toBe('#main-content');
    expect(skipLinkInfo?.width ?? 0).toBeGreaterThan(40);
    expect(skipLinkInfo?.height ?? 0).toBeGreaterThan(20);
    expect(skipLinkInfo?.hasVisibleFocus).toBe(true);
    await maybeScreenshot(page, 'remediation-07-skiplink-focus-tablet-768.png');

    // Activating SkipLink via Enter moves focus/location to #main-content
    await page.keyboard.press('Enter');
    expect(page.url()).toContain('#main-content');
    const focusedMainId = await page.evaluate(() => document.activeElement?.id ?? '');
    expect(focusedMainId).toBe('main-content');

    // Verify sequential Tab traversal reaches interactive controls with visible focus rings
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
    const tabSequence: Array<{ label: string; hasVisibleFocus: boolean }> = [];
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = window.getComputedStyle(el);
        const parentStyle =
          el.tagName === 'INPUT' && el.parentElement
            ? window.getComputedStyle(el.parentElement)
            : null;
        return {
          label:
            el.getAttribute('aria-label') ||
            (el.textContent || '').trim().slice(0, 32) ||
            el.tagName,
          hasVisibleFocus:
            (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== 'none' ||
            Boolean(
              parentStyle &&
                parentStyle.outlineStyle !== 'none' &&
                parseFloat(parentStyle.outlineWidth) > 0,
            ),
        };
      });
      if (focused) tabSequence.push(focused);
    }
    expect(tabSequence.length).toBe(8);
    expect(tabSequence[0].label).toMatch(/Skip to main content/i);
    for (const item of tabSequence) {
      expect(item.hasVisibleFocus, `Missing visible focus ring on "${item.label}"`).toBe(true);
    }

    // Keyboard user menu interaction (ArrowDown opens, ArrowDown navigates, Escape restores focus)
    const userMenuBtn = page.locator('header button[aria-haspopup="menu"]');
    await userMenuBtn.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(userMenuBtn).toBeFocused();

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });

  test('R32-UX-08-FIX collapsed Sidebar toggle measures >=44x44px inside 72px rail without overlap at tablet (768x1024) and desktop (1440x900)', async ({
    page,
  }) => {
    const watchers = attachRuntimeWatchers(page);
    await resetHarness({
      seedActiveWorkspace: true,
      user: { onboarding_complete: true },
    });

    await signIn(page, 'en', 'light');
    await page.waitForURL(/\/dashboard/);

    const viewports = [
      { label: 'tablet-768x1024', width: 768, height: 1024 },
      { label: 'desktop-1440x900', width: 1440, height: 900 },
    ] as const;

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/dashboard');
      await page.waitForLoadState('networkidle');

      const sidebar = page.getByRole('complementary', { name: 'Primary sidebar' });
      const toggleBtn = page.getByRole('button', { name: 'Toggle sidebar' });
      const brandLink = sidebar.getByRole('link', { name: /AI Career Mentor/i });

      await expect(sidebar).toBeVisible();
      await expect(toggleBtn).toBeVisible();
      await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

      // Expanded width = 256px
      await expect
        .poll(async () => Math.round((await sidebar.boundingBox())?.width ?? 0))
        .toBe(256);

      // 1. Collapse Sidebar and verify collapsed width = 72px
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
      await expect
        .poll(async () => Math.round((await sidebar.boundingBox())?.width ?? 0))
        .toBe(72);

      // 2-5. Measure actual interactive toggle button boundingBox() inside 72px rail & verify no overlap with brand icon
      const sidebarBox = await sidebar.boundingBox();
      const toggleBox = await toggleBtn.boundingBox();
      const brandBox = await brandLink.boundingBox();

      expect(sidebarBox, `[${vp.label}] missing sidebar boundingBox`).not.toBeNull();
      expect(toggleBox, `[${vp.label}] missing toggle boundingBox`).not.toBeNull();
      expect(brandBox, `[${vp.label}] missing brand boundingBox`).not.toBeNull();

      console.log(
        `[R32-UX-08-FIX][${vp.label}] sidebar=${Math.round(sidebarBox!.width)}px toggle=${toggleBox!.width.toFixed(1)}x${toggleBox!.height.toFixed(1)}px rect=(${toggleBox!.x.toFixed(1)},${toggleBox!.y.toFixed(1)}..${(toggleBox!.x + toggleBox!.width).toFixed(1)},${(toggleBox!.y + toggleBox!.height).toFixed(1)}) brand=(${brandBox!.x.toFixed(1)},${brandBox!.y.toFixed(1)}..${(brandBox!.x + brandBox!.width).toFixed(1)},${(brandBox!.y + brandBox!.height).toFixed(1)})`,
      );

      expect(
        toggleBox!.width,
        `[${vp.label}] collapsed toggle width=${toggleBox!.width}px < 44px`,
      ).toBeGreaterThanOrEqual(44);
      expect(
        toggleBox!.height,
        `[${vp.label}] collapsed toggle height=${toggleBox!.height}px < 44px`,
      ).toBeGreaterThanOrEqual(44);

      // Strictly inside the 72px collapsed sidebar
      expect(toggleBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x);
      expect(toggleBox!.x + toggleBox!.width).toBeLessThanOrEqual(
        sidebarBox!.x + sidebarBox!.width,
      );

      // No overlap between brand icon/link and toggle button
      const xOverlap =
        Math.min(brandBox!.x + brandBox!.width, toggleBox!.x + toggleBox!.width) -
        Math.max(brandBox!.x, toggleBox!.x);
      const yOverlap =
        Math.min(brandBox!.y + brandBox!.height, toggleBox!.y + toggleBox!.height) -
        Math.max(brandBox!.y, toggleBox!.y);
      expect(
        xOverlap > 0 && yOverlap > 0,
        `[${vp.label}] brand link overlaps collapsed toggle button`,
      ).toBe(false);

      // 7. No horizontal overflow when collapsed
      await assertNoHorizontalOverflow(page, `collapsed-sidebar-${vp.label}`);

      // 6. Click toggle to expand Sidebar back to 256px
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(async () => Math.round((await sidebar.boundingBox())?.width ?? 0))
        .toBe(256);
      await assertNoHorizontalOverflow(page, `expanded-sidebar-${vp.label}`);
    }

    expect(watchers.consoleErrors).toEqual([]);
    expect(watchers.pageErrors).toEqual([]);
    expect(watchers.failedRequests).toEqual([]);
  });
});
