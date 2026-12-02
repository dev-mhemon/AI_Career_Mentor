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
    epC05: Array<{ id: string; body: { canonical_role_id: string; target_level: string } }>;
    epR01: Array<{
      body: { career_goal_id: string; target_level: string; level_confirmed: boolean };
      idempotencyKey: string;
    }>;
    epJ01: Array<{ jobId: string; at: number }>;
  };
  goals: Array<{ id: string; status: string; target_level: string | null; roadmap_id: string | null }>;
  roadmaps: Array<{ id: string; target_level: string; status: string }>;
}> {
  const res = await fetch(`${HARNESS_URL}/__e2e/state`);
  expect(res.ok).toBe(true);
  return res.json();
}

async function releaseJob(jobId: string) {
  const res = await fetch(`${HARNESS_URL}/__e2e/jobs/${encodeURIComponent(jobId)}/release`, {
    method: 'POST',
  });
  expect(res.ok).toBe(true);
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

test.describe('P0-01 Seamless Onboarding -> Roadmap Generation Handoff', () => {
  test('Scenario 1 (EN & BN) — Complete beginner: register, onboarding with no prior skills, confirm Junior, generate roadmap, land on draft', async ({
    page,
  }) => {
    await resetHarness({
      config: { suggestedLevel: 'junior', jobMode: 'succeed' },
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/register');
    await setLocaleCookie(page, 'en');
    await page.reload();

    // Register with approved test account
    await page.locator('input[name="identifier"]').fill('beginner.e2e@example.com');
    await page.locator('input[name="password"]').fill('StrongPass123!');
    await page.locator('input[name="confirmPassword"]').fill('StrongPass123!');
    const consentCheckbox = page.locator('input[name="privacy_consent"]');
    await consentCheckbox.check({ force: true });
    await expect(consentCheckbox).toBeChecked();
    await page.locator('button[type="submit"]').click();

    // Verify OTP -> routes to /onboarding
    await page.waitForURL(/\/verify\?channel=email/);
    for (let i = 0; i < 6; i += 1) {
      await page.locator(`[data-otp-cell="${i}"]`).fill(String(i + 1));
    }
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/onboarding/);

    // Step 1: Profile Setup (Beginner)
    await expect(
      page.getByRole('heading', { name: 'Complete Your Profile' }),
    ).toBeVisible();
    await page.getByLabel(/full name/i).fill('Amina Rahman');
    await page.getByLabel(/current role \/ profession/i).fill('CS Student');
    await page.getByLabel(/experience level/i).selectOption('beginner');
    await page.getByRole('button', { name: /save & next/i }).click();

    // Step 2: Skills — explicit beginner None
    await expect(
      page.getByRole('heading', { name: 'Your Skills' }),
    ).toBeVisible();
    await page
      .getByRole('switch', { name: 'No prior technical skills' })
      .click();
    await page.getByRole('button', { name: /save & next/i }).click();

    // Step 3: Preferences
    await expect(
      page.getByRole('heading', { name: 'How do you like to learn?' }),
    ).toBeVisible();
    await page.getByRole('radio', { name: /^Hands-on/ }).click();
    await page.getByRole('button', { name: /save & next/i }).click();

    // Step 4: Career Goal
    await expect(
      page.getByRole('heading', { name: 'What is your career goal?' }),
    ).toBeVisible();
    await page
      .getByRole('combobox', { name: /career goal/i })
      .fill('Backend developer');
    await page.getByLabel(/preferred daily hours/i).fill('2');
    await page.getByLabel(/target career level/i).selectOption('junior');
    await page.getByRole('button', { name: /analyze goal/i }).click();

    // Step 5: Review AI interpretation & target career level selector
    await expect(
      page.getByRole('heading', { name: 'Confirm your role' }),
    ).toBeVisible();
    await expect(page.getByTestId('ai-suggested-level-badge')).toContainText(
      'AI suggested: Junior',
    );
    const levelSelect = page.getByLabel(/target career level/i);
    await expect(levelSelect).toHaveValue('junior');
    await maybeScreenshot(page, '01-en-desktop-level-confirm.png');

    // Confirm role & level -> MUST stay on handoff (NOT redirect to /dashboard)
    await page.getByRole('button', { name: /^confirm role$/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Goal confirmed' }),
    ).toBeVisible();
    expect(page.url()).toContain('/onboarding/clarify?goalId=');
    expect(page.url()).not.toContain('/dashboard');

    const generateBtn = page.getByRole('button', {
      name: 'Generate My Roadmap Now',
    });
    const dashboardLinks = page.getByRole('link', { name: 'Go to Dashboard' });
    await expect(generateBtn).toBeVisible();
    // Strictly ONE Go to Dashboard secondary action (no redundant header-level Dashboard button)
    await expect(dashboardLinks).toHaveCount(1);
    await expect(dashboardLinks.first()).toHaveAttribute('href', '/dashboard');
    await maybeScreenshot(page, '02-en-desktop-roadmap-handoff.png');

    // Generate roadmap -> 202 + AILoadingState -> navigates to /roadmaps/<id>/draft
    await generateBtn.click();
    await expect(page).toHaveURL(/\/roadmaps\/[^/]+\/draft$/, {
      timeout: 45_000,
    });
    await expect(
      page.getByRole('heading', { name: /Backend Development/i }),
    ).toBeVisible({ timeout: 30_000 });
    await maybeScreenshot(page, '03-en-desktop-roadmap-draft.png');

    const harnessState = await getHarnessState();
    expect(harnessState.calls.epC05).toHaveLength(1);
    expect(harnessState.calls.epC05[0].body.target_level).toBe('junior');
    expect(harnessState.calls.epR01).toHaveLength(1);
    expect(harnessState.calls.epR01[0].body).toMatchObject({
      target_level: 'junior',
      level_confirmed: true,
    });
    expect(harnessState.calls.epR01[0].idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  test('Scenario 2 — Existing learner with skills receives suggested level, changes level on Step 5, confirms and generates with overridden target level', async ({
    page,
  }) => {
    await resetHarness({
      config: { suggestedLevel: 'junior', jobMode: 'succeed' },
      userMetadata: { full_name: 'Tariq Hasan' },
      profile: {
        current_role: 'Junior Engineer',
        experience_level: 'junior',
        existing_skills: [],
        existing_skills_none: false,
        learning_preference: null,
        preferred_daily_hours: 3,
      },
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await signInViaLogin(page, 'en');
    await page.goto('/onboarding');

    // Step 2: Add existing skills
    await expect(
      page.getByRole('heading', { name: 'Your Skills' }),
    ).toBeVisible();
    const skillInput = page.getByRole('combobox', { name: /add a skill/i });
    await skillInput.fill('React');
    await skillInput.press('Enter');
    await skillInput.fill('SQL');
    await skillInput.press('Enter');
    await page.getByRole('button', { name: /save & next/i }).click();

    // Step 3: Preferences
    await page.getByRole('radio', { name: /^Mixed/ }).click();
    await page.getByRole('button', { name: /save & next/i }).click();

    // Step 4: Goal (start with junior)
    await page
      .getByRole('combobox', { name: /career goal/i })
      .fill('Backend developer');
    await page.getByLabel(/preferred daily hours/i).fill('3');
    await page.getByLabel(/target career level/i).selectOption('junior');
    await page.getByRole('button', { name: /analyze goal/i }).click();

    // Step 5: Override level from Junior -> Senior before confirming!
    await expect(
      page.getByRole('heading', { name: 'Confirm your role' }),
    ).toBeVisible();
    await expect(page.getByTestId('ai-suggested-level-badge')).toContainText(
      'AI suggested: Junior',
    );
    const levelSelect = page.getByLabel(/target career level/i);
    await levelSelect.selectOption('senior');
    await expect(levelSelect).toHaveValue('senior');

    await page.getByRole('button', { name: /^confirm role$/i }).click();
    await expect(
      page.getByTestId('confirmed-target-level-badge'),
    ).toContainText('Senior');

    await page
      .getByRole('button', { name: 'Generate My Roadmap Now' })
      .click();
    await expect(page).toHaveURL(/\/roadmaps\/[^/]+\/draft$/, {
      timeout: 45_000,
    });

    const harnessState = await getHarnessState();
    expect(harnessState.calls.epC05[0].body.target_level).toBe('senior');
    expect(harnessState.calls.epR01[0].body.target_level).toBe('senior');
    expect(harnessState.roadmaps[0].target_level).toBe('senior');
  });

  test('Scenario 3 — Roadmaps hub empty state with multiple confirmed unlinked goals requires explicit selection and generates draft', async ({
    page,
  }) => {
    const goal1Id = '33333333-3333-4333-8333-333333333331';
    const goal2Id = '33333333-3333-4333-8333-333333333332';

    await resetHarness({
      config: { jobMode: 'succeed' },
      userMetadata: { full_name: 'Nadia Karim' },
      profile: {
        current_role: 'Backend Engineer',
        experience_level: 'mid',
        existing_skills_none: true,
        learning_preference: 'mixed',
        preferred_daily_hours: 2,
      },
      goals: [
        {
          id: goal1Id,
          goal_text: 'Backend developer',
          status: 'confirmed',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000001',
            name: 'Backend Development',
          },
          alternative_roles: [],
          suggested_level: 'junior',
          target_level: 'junior',
          roadmap_id: null,
          created_at: new Date().toISOString(),
        },
        {
          id: goal2Id,
          goal_text: 'Data engineering specialist',
          status: 'confirmed',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000004',
            name: 'Data Engineering',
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
    await page.goto('/roadmaps');

    await expect(
      page.getByTestId('hub-confirmed-goals-empty-state'),
    ).toBeVisible();
    const generateBtn = page.getByRole('button', {
      name: 'Generate My Roadmap Now',
    });
    // Multiple goals -> MUST NOT silently select the first goal
    await expect(generateBtn).toBeDisabled();
    await maybeScreenshot(page, '04-en-desktop-roadmaps-hub-empty.png');

    // Select the second goal (Data Engineering)
    await page.getByRole('radio', { name: /Data Engineering/i }).click();
    await expect(generateBtn).toBeEnabled();

    await generateBtn.click();
    await expect(page).toHaveURL(/\/roadmaps\/[^/]+\/draft$/, {
      timeout: 45_000,
    });
    await expect(
      page.getByRole('heading', { name: /Data Engineering/i }),
    ).toBeVisible({ timeout: 30_000 });

    const harnessState = await getHarnessState();
    expect(harnessState.calls.epR01).toHaveLength(1);
    expect(harnessState.calls.epR01[0].body).toEqual({
      career_goal_id: goal2Id,
      target_level: 'mid',
      level_confirmed: true,
    });
  });

  test('Scenario 4 — Generation recovery: page reload resumes existing EP-J01 job without issuing a duplicate EP-R01 request', async ({
    page,
  }) => {
    const goalId = '44444444-4444-4444-8444-444444444441';
    await resetHarness({
      config: { jobMode: 'hold_preparing' },
      userMetadata: { full_name: 'Rafiq Islam' },
      profile: {
        current_role: 'Student',
        experience_level: 'beginner',
        existing_skills_none: true,
        learning_preference: 'hands_on',
        preferred_daily_hours: 2,
      },
      goals: [
        {
          id: goalId,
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
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await signInViaLogin(page, 'en');
    await page.goto(`/onboarding/clarify?goalId=${goalId}`);

    await page
      .getByRole('button', { name: 'Generate My Roadmap Now' })
      .click();

    // URL must contain strictly goalId and jobId
    await page.waitForURL(
      new RegExp(`/onboarding/clarify\\?goalId=${goalId}&jobId=[0-9a-f-]+$`),
    );
    await expect(
      page.getByText('Generating your roadmap draft'),
    ).toBeVisible();

    const acceptedUrl = new URL(page.url());
    const jobId = acceptedUrl.searchParams.get('jobId')!;
    expect(Array.from(acceptedUrl.searchParams.keys()).sort()).toEqual([
      'goalId',
      'jobId',
    ]);

    const beforeReload = await getHarnessState();
    expect(beforeReload.calls.epR01).toHaveLength(1);

    // Reload browser while job is preparing!
    await page.reload();
    await expect(
      page.getByText('Generating your roadmap draft'),
    ).toBeVisible();
    await expect(page.getByTestId('confirmed-target-level-badge')).toContainText(
      'Mid',
    );

    // Record the post-reload baseline EP-J01 count before awaiting the next browser poll
    const afterReload = await getHarnessState();
    const epJ01Baseline = afterReload.calls.epJ01.filter(
      (c) => c.jobId === jobId,
    ).length;

    // Wait strictly for the NEXT browser-initiated Server Action poll for this exact jobId
    const nextPollRequest = page.waitForRequest(
      (req) => {
        if (req.method() !== 'POST' || !req.headers()['next-action']) {
          return false;
        }
        try {
          const parsed = new URL(req.url());
          return (
            parsed.pathname === '/onboarding/clarify' &&
            parsed.searchParams.get('jobId') === jobId
          );
        } catch {
          return false;
        }
      },
      { timeout: 15_000 },
    );

    const pollReq = await nextPollRequest;
    await pollReq.response();

    const afterBrowserPoll = await getHarnessState();
    expect(
      afterBrowserPoll.calls.epJ01.filter((c) => c.jobId === jobId).length,
    ).toBeGreaterThan(epJ01Baseline);
    expect(afterBrowserPoll.calls.epR01).toHaveLength(1);

    // Release job -> transitions cleanly to draft roadmap
    await releaseJob(jobId);
    await expect(page).toHaveURL(/\/roadmaps\/[^/]+\/draft$/);
    const finalState = await getHarnessState();
    expect(finalState.calls.epR01).toHaveLength(1);
  });

  test('Scenario 5 — Failure handling: retryable job failure preserves confirmed goal, shows actionable Retry, and retries with a fresh Idempotency-Key', async ({
    page,
  }) => {
    const goalId = '55555555-5555-4555-8555-555555555551';
    await resetHarness({
      config: { jobMode: 'fail_retryable_once' },
      userMetadata: { full_name: 'Farhana Akter' },
      profile: {
        current_role: 'Student',
        experience_level: 'beginner',
        existing_skills_none: true,
        learning_preference: 'reading',
        preferred_daily_hours: 2,
      },
      goals: [
        {
          id: goalId,
          goal_text: 'Backend developer',
          status: 'confirmed',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000001',
            name: 'Backend Development',
          },
          alternative_roles: [],
          suggested_level: 'junior',
          target_level: 'junior',
          roadmap_id: null,
          created_at: new Date().toISOString(),
        },
      ],
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await signInViaLogin(page, 'en');
    await page.goto(`/onboarding/clarify?goalId=${goalId}`);

    await page
      .getByRole('button', { name: 'Generate My Roadmap Now' })
      .click();

    // Job fails with retryable: true -> confirmed goal remains intact & Retry button appears
    const retryBtn = page.getByRole('button', { name: 'Retry' });
    await expect(retryBtn).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Goal confirmed' })).toBeVisible();
    await expect(page.url()).toContain(`/onboarding/clarify?goalId=${goalId}`);
    await maybeScreenshot(page, '05-en-desktop-retryable-failure.png');

    // Click Retry -> issues fresh EP-R01 with new UUID key and navigates to draft
    await retryBtn.click();
    await expect(page).toHaveURL(/\/roadmaps\/[^/]+\/draft$/);

    const finalState = await getHarnessState();
    expect(finalState.calls.epR01).toHaveLength(2);
    expect(finalState.calls.epR01[1].idempotencyKey).not.toBe(
      finalState.calls.epR01[0].idempotencyKey,
    );
  });

  test('Bangla (bn) & Responsive Viewport Verification across 360x800, 768x1024, 1280x800, 1440x900 (zero overflow & 44px touch targets)', async ({
    page,
  }) => {
    const awaitingGoalId = '66666666-6666-4666-8666-666666666661';
    const confirmedGoalId = '66666666-6666-4666-8666-666666666662';

    await resetHarness({
      config: { suggestedLevel: 'mid', jobMode: 'succeed' },
      userMetadata: { full_name: 'মেহেদী হাসান' },
      profile: {
        current_role: 'Software Developer',
        experience_level: 'junior',
        existing_skills_none: true,
        learning_preference: 'hands_on',
        preferred_daily_hours: 2,
      },
      goals: [
        {
          id: awaitingGoalId,
          goal_text: 'Backend developer',
          status: 'awaiting_confirmation',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000001',
            name: 'Backend Development',
          },
          alternative_roles: [
            {
              canonical_role_id: '10000000-0000-4000-8000-000000000002',
              name: 'Full-Stack Development',
              rationale: null,
            },
          ],
          suggested_level: 'mid',
          target_level: null,
          roadmap_id: null,
          created_at: new Date().toISOString(),
        },
        {
          id: confirmedGoalId,
          goal_text: 'Data engineering',
          status: 'confirmed',
          clarification_round: 0,
          clarification_question: null,
          proposed_role: {
            canonical_role_id: '10000000-0000-4000-8000-000000000004',
            name: 'Data Engineering',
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

    await signInViaLogin(page, 'bn');

    const viewports = [
      { width: 360, height: 800, label: 'mobile-360' },
      { width: 768, height: 1024, label: 'tablet-768' },
      { width: 1280, height: 800, label: 'desktop-1280' },
      { width: 1440, height: 900, label: 'desktop-1440' },
    ];

    // Check Bangla Screen 11 awaiting confirmation across all 4 viewports
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/onboarding/clarify?goalId=${awaitingGoalId}`);
      await expect(
        page.getByRole('heading', { name: 'আপনার পদবি নিশ্চিত করুন' }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page);

      const confirmBox = await page
        .getByRole('button', { name: 'পদবি নিশ্চিত করুন' })
        .boundingBox();
      expect(confirmBox?.height ?? 0).toBeGreaterThanOrEqual(44);

      if (vp.label === 'mobile-360') {
        await maybeScreenshot(page, '06-bn-mobile-360-level-confirm.png');
      } else if (vp.label === 'desktop-1280') {
        await maybeScreenshot(page, '07-bn-desktop-1280-level-confirm.png');
      }
    }

    // Check Bangla confirmed handoff & Roadmaps Hub empty state on mobile (360) and desktop (1280)
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/onboarding/clarify?goalId=${confirmedGoalId}`);
      const genBtn = page.getByRole('button', {
        name: 'এখনই আমার রোডম্যাপ তৈরি করুন',
      });
      await expect(genBtn).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'ড্যাশবোর্ডে যান' }),
      ).toHaveCount(1);
      await assertNoHorizontalOverflow(page);
      const genBox = await genBtn.boundingBox();
      expect(genBox?.height ?? 0).toBeGreaterThanOrEqual(44);

      if (vp.label === 'mobile-360') {
        await maybeScreenshot(page, '08-bn-mobile-360-roadmap-handoff.png');
      } else if (vp.label === 'desktop-1280') {
        await maybeScreenshot(page, '09-bn-desktop-1280-roadmap-handoff.png');
      }

      await page.goto('/roadmaps');
      await expect(
        page.getByTestId('hub-confirmed-goals-empty-state'),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page);
      if (vp.label === 'mobile-360') {
        await maybeScreenshot(page, '10-bn-mobile-360-roadmaps-hub-empty.png');
      } else if (vp.label === 'desktop-1280') {
        await maybeScreenshot(page, '11-bn-desktop-1280-roadmaps-hub-empty.png');
      }
    }
  });
});
