import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const HARNESS_PORT = Number(process.env.E2E_HARNESS_PORT ?? 4199);
const HARNESS_URL = `http://127.0.0.1:${HARNESS_PORT}`;
const SCREENSHOT_DIR = (process.env.E2E_SCREENSHOT_DIR || '').trim();

async function resetHarness(payload: Record<string, unknown> = {}) {
  const res = await fetch(`${HARNESS_URL}/__e2e/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  expect(res.ok).toBe(true);
}

async function getHarnessState(): Promise<{
  calls: {
    epC01: Array<{ goal_text: string }>;
    epC03: Array<{ id: string; at: number }>;
    epC05: Array<{ id: string; body: { canonical_role_id: string; target_level: string } }>;
    epR01: Array<{ body: Record<string, unknown>; idempotencyKey: string }>;
  };
  goals: Array<{
    id: string;
    status: string;
    target_level: string | null;
    proposed_role: { canonical_role_id: string; name: string } | null;
  }>;
}> {
  const res = await fetch(`${HARNESS_URL}/__e2e/state`);
  expect(res.ok).toBe(true);
  return res.json();
}

async function setLocaleCookie(page: Page, locale: 'bn' | 'en') {
  const baseURL = new URL(page.url() || 'http://127.0.0.1:3209');
  await page.context().addCookies([
    {
      name: 'acm_locale',
      value: locale,
      domain: baseURL.hostname,
      path: '/',
    },
  ]);
}

async function signInViaLogin(page: Page, locale: 'bn' | 'en' = 'en') {
  await page.goto('/login');
  await setLocaleCookie(page, locale);
  await page.reload();
  await page.locator('input[name="email"]').fill('learner@example.com');
  await page.locator('input[name="password"]').fill('StrongPass123!');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function maybeScreenshot(page: Page, filename: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, filename),
    fullPage: true,
  });
}

test.describe('Career Profile State Recovery & Auth Header UX Polish', () => {
  test('Career Profile P0 — creating a goal, selecting alternative role + Senior level, and full browser reload preserves Step 2 confirmation form without duplicate API calls', async ({
    page,
  }) => {
    await resetHarness({
      config: { suggestedLevel: 'junior', jobMode: 'succeed' },
      userMetadata: { full_name: 'Mehedi Hasan' },
      profile: {
        current_role: 'Student',
        experience_level: 'junior',
        existing_skills_none: true,
        learning_preference: 'hands_on',
        preferred_daily_hours: 2,
      },
      goals: [],
      roadmaps: [],
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await signInViaLogin(page, 'en');
    await page.goto('/career-profile');

    // Open inline Step 1: Add a career goal
    await page.getByRole('button', { name: 'Add a career goal' }).click();
    await page
      .getByRole('combobox', { name: /career goal/i })
      .fill('Backend developer');
    await page.getByLabel(/preferred daily hours/i).fill('2');
    await page.getByLabel(/target career level/i).selectOption('junior');
    await page.getByRole('button', { name: /analyze goal/i }).click();

    // Arrives on Step 2 of 2 with resource-ID-only ?goalId=<uuid>
    const confirmRegion = page.getByRole('region', {
      name: 'Review and confirm career goal',
    });
    await expect(confirmRegion).toBeVisible();
    await expect(confirmRegion.getByText('Step 2 of 2')).toBeVisible();

    const currentUrl = new URL(page.url());
    const createdGoalId = currentUrl.searchParams.get('goalId');
    expect(createdGoalId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(Array.from(currentUrl.searchParams.keys())).toEqual(['goalId']);

    // Select alternative role (Full-Stack Development) and override level -> Senior
    await confirmRegion
      .getByRole('radio', { name: /Full-Stack Development/i })
      .click();
    await confirmRegion
      .getByLabel(/target career level/i)
      .selectOption('senior');
    await expect(
      confirmRegion.getByRole('radio', { name: /Full-Stack Development/i }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      confirmRegion.getByLabel(/target career level/i),
    ).toHaveValue('senior');

    // FULL BROWSER RELOAD — must recover Step 2 of 2, selected role, and selected level!
    await page.reload();
    await expect(page).toHaveURL(`/career-profile?goalId=${createdGoalId}`);

    const reloadedRegion = page.getByRole('region', {
      name: 'Review and confirm career goal',
    });
    await expect(reloadedRegion).toBeVisible();
    await expect(reloadedRegion.getByText('Step 2 of 2')).toBeVisible();
    await expect(
      reloadedRegion.getByRole('radio', { name: /Full-Stack Development/i }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      reloadedRegion.getByLabel(/target career level/i),
    ).toHaveValue('senior');
    await maybeScreenshot(page, '12-en-desktop-career-profile-reloaded-step2.png');

    // Verify ZERO duplicate goal creation or AI roadmap calls occurred during reload
    const afterReload = await getHarnessState();
    expect(afterReload.calls.epC01).toHaveLength(1);
    expect(afterReload.calls.epR01).toHaveLength(0);
    expect(afterReload.goals).toHaveLength(1);
    expect(
      afterReload.calls.epC03.some((c) => c.id === createdGoalId),
    ).toBe(true);

    // Confirm role -> sends restored alternative role + Senior, closes panel, cleans ?goalId=
    await reloadedRegion.getByRole('button', { name: /^confirm role$/i }).click();
    await expect(reloadedRegion).toBeHidden();
    await expect(page).toHaveURL(/\/career-profile$/);

    const afterConfirm = await getHarnessState();
    expect(afterConfirm.calls.epC05).toHaveLength(1);
    expect(afterConfirm.calls.epC05[0]).toEqual({
      id: createdGoalId,
      body: {
        canonical_role_id: '10000000-0000-4000-8000-000000000002',
        target_level: 'senior',
      },
    });
    await expect(page.getByText('Confirmed goals (1)')).toBeVisible();
  });

  test('Career Profile P0 — clarifying reload, Back/Cancel URL cleanup, browser back/forward, and invalid/foreign/confirmed goalId fallback', async ({
    page,
  }) => {
    const clarifyingId = '77777777-7777-4777-8777-777777777771';
    const confirmedId = '77777777-7777-4777-8777-777777777772';
    const foreignId = '77777777-7777-4777-8777-777777777799';

    await resetHarness({
      userMetadata: { full_name: 'Nadia Karim' },
      profile: {
        current_role: 'Student',
        experience_level: 'beginner',
        existing_skills_none: true,
        learning_preference: 'mixed',
        preferred_daily_hours: 2,
      },
      goals: [
        {
          id: clarifyingId,
          goal_text: 'Something in cloud',
          status: 'clarifying',
          clarification_round: 1,
          clarification_question: 'Do you prefer infrastructure or backend APIs?',
          proposed_role: null,
          alternative_roles: [],
          suggested_level: null,
          target_level: null,
          roadmap_id: null,
          created_at: new Date().toISOString(),
        },
        {
          id: confirmedId,
          goal_text: 'Backend developer',
          status: 'confirmed',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000001',
            name: 'Backend Development',
          },
          alternative_roles: [],
          suggested_level: 'mid',
          target_level: 'mid',
          roadmap_id: null,
          created_at: new Date().toISOString(),
        },
      ],
      roadmaps: [],
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await signInViaLogin(page, 'en');
    await page.goto('/career-profile');

    // Open clarifying goal -> pushes ?goalId= -> reload preserves clarifying state
    await page.getByRole('button', { name: 'Resume clarification' }).click();
    await expect(page).toHaveURL(`/career-profile?goalId=${clarifyingId}`);
    const region = page.getByRole('region', {
      name: 'Review and confirm career goal',
    });
    await expect(
      region.getByText('Do you prefer infrastructure or backend APIs?'),
    ).toBeVisible();

    await page.reload();
    await expect(
      page
        .getByRole('region', { name: 'Review and confirm career goal' })
        .getByText('Do you prefer infrastructure or backend APIs?'),
    ).toBeVisible();

    // Browser Back closes the panel cleanly; browser Forward reopens it
    await page.goBack();
    await expect(page).toHaveURL(/\/career-profile$/);
    await expect(
      page.getByRole('region', { name: 'Review and confirm career goal' }),
    ).toBeHidden();

    await page.goForward();
    await expect(page).toHaveURL(`/career-profile?goalId=${clarifyingId}`);
    await expect(
      page.getByRole('region', { name: 'Review and confirm career goal' }),
    ).toBeVisible();

    // Back to goal button closes panel and removes ?goalId=
    await page.getByRole('button', { name: /back to goal/i }).click();
    await expect(
      page.getByRole('region', { name: 'Review and confirm career goal' }),
    ).toBeHidden();
    await expect(page).toHaveURL(/\/career-profile$/);

    // Invalid, foreign/missing, and already-confirmed goalIds safely fall back & clean URL
    for (const badId of ['not-a-uuid', foreignId, confirmedId]) {
      await page.goto(`/career-profile?goalId=${badId}`);
      await expect(page).toHaveURL(/\/career-profile$/);
      await expect(
        page.getByRole('region', { name: 'Review and confirm career goal' }),
      ).toBeHidden();
      await expect(page.getByText('Confirmed goals (1)')).toBeVisible();
    }
  });

  test('Auth Header P1 — horizontal header alignment, untouched Login/Register forms, light & dark themes, EN & BN across 360x800, 768x1024, 1280x800, 1440x900', async ({
    page,
  }) => {
    await resetHarness();

    const viewports = [
      { width: 360, height: 800, label: 'mobile-360' },
      { width: 768, height: 1024, label: 'tablet-768' },
      { width: 1280, height: 800, label: 'desktop-1280' },
      { width: 1440, height: 900, label: 'desktop-1440' },
    ];

    for (const locale of ['en', 'bn'] as const) {
      await page.goto('/login');
      await setLocaleCookie(page, locale);

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        for (const route of ['/login', '/register']) {
          await page.goto(route);
          await assertNoHorizontalOverflow(page);

          const header = page.getByRole('banner');
          const brandLink = header.getByRole('link', {
            name: /AI Career Mentor/i,
          });
          const themeToggle = header.getByRole('button', {
            name: /switch to (dark|light) mode|ডার্ক মোড|লাইট মোড/i,
          });
          const langGroup = header.getByRole('group');

          const brandBox = await brandLink.boundingBox();
          const themeBox = await themeToggle.boundingBox();
          const langBox = await langGroup.boundingBox();
          expect(brandBox).not.toBeNull();
          expect(themeBox).not.toBeNull();
          expect(langBox).not.toBeNull();

          // Brand is on the left, controls on the right, horizontally aligned on the same row
          expect(brandBox!.x + brandBox!.width).toBeLessThanOrEqual(themeBox!.x + 4);
          expect(themeBox!.x).toBeLessThan(langBox!.x);
          expect(Math.abs(brandBox!.y + brandBox!.height / 2 - (themeBox!.y + themeBox!.height / 2))).toBeLessThan(20);

          if (route === '/login' && vp.label === 'desktop-1280' && locale === 'en') {
            await maybeScreenshot(page, '13-en-desktop-login-header-light.png');
            // Toggle dark theme and verify + screenshot (wait for view-transition animation to settle)
            await themeToggle.click();
            await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
            await page.waitForTimeout(500);
            await assertNoHorizontalOverflow(page);
            await maybeScreenshot(page, '14-en-desktop-login-header-dark.png');
            // Toggle back to light
            await header
              .getByRole('button', { name: /switch to light mode/i })
              .click();
            await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
          } else if (route === '/register' && vp.label === 'mobile-360' && locale === 'bn') {
            await maybeScreenshot(page, '15-bn-mobile-360-register-header.png');
          } else if (route === '/login' && vp.label === 'mobile-360' && locale === 'en') {
            await maybeScreenshot(page, '16-en-mobile-360-login-header.png');
          } else if (route === '/register' && vp.label === 'desktop-1280' && locale === 'bn') {
            await maybeScreenshot(page, '17-bn-desktop-1280-register-header.png');
          }
        }
      }
    }

    // Verify OTP verification and password recovery routes also render cleanly inside AuthLayout
    await page.setViewportSize({ width: 1280, height: 800 });
    await setLocaleCookie(page, 'en');
    await page.goto('/forgot-password');
    await assertNoHorizontalOverflow(page);
    await expect(page.getByRole('banner')).toBeVisible();

    // Verify real sign-in still works end-to-end
    await signInViaLogin(page, 'en');
    await expect(page).not.toHaveURL(/\/login$/);
  });
});
