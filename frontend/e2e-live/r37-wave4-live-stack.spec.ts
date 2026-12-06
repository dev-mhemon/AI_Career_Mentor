import { test, expect } from '@playwright/test';
import { attachPersistentCspCollector } from './support/csp-collector';

/**
 * R37-028 & R37-030 — Live-Stack Browser Smoke Test.
 *
 * Runs against:
 *  - Real local Next.js production build (`next start` with real per-request nonce CSP)
 *  - Real local NestJS backend (`node dist/main.js` with real Guards, DTOs & DatabaseService)
 *  - Real disposable PostgreSQL 17 (migrations 000–029 applied)
 *  - Minimal local GoTrue/JWKS auth stub (ONLY `/auth/v1/*`, ZERO `/api/v1/*` mocking)
 */

const LIVE_APP_URL = process.env.LIVE_APP_URL || 'http://127.0.0.1:3219';
const LIVE_BACKEND_URL =
  process.env.LIVE_BACKEND_URL || 'http://127.0.0.1:3220';
const LIVE_USER_A_EMAIL =
  process.env.LIVE_USER_A_EMAIL || 'user-a@r37-e2e.invalid';
const LIVE_USER_A_PASSWORD =
  process.env.LIVE_USER_A_PASSWORD || 'StrongPass123!';

function extractScriptNonce(cspHeader: string | null): string | null {
  if (!cspHeader) return null;
  const match = cspHeader.match(/script-src[^;]*'nonce-([A-Za-z0-9+/=_-]+)'/);
  return match ? match[1] : null;
}

test.describe('R37-028 / R37-030 — Live Stack Security, Nonce CSP & Session Smoke', () => {
  test('verifies per-request production nonce CSP, real login, authenticated navigation, profile isolation, session refresh, and logout cleanup', async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const server5xx: string[] = [];

    // SEC-W4-004: Register Playwright-side persistent CSP violation collector
    // BEFORE first navigation so events persist across every navigation & reload.
    const cspCollector = await attachPersistentCspCollector(page);

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 500) {
        server5xx.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      }
    });

    // 1. Verify live Next.js production server issues distinct per-request nonces with hardened CSP
    const doc1 = await request.get(`${LIVE_APP_URL}/login`);
    const doc2 = await request.get(`${LIVE_APP_URL}/login`);
    expect(doc1.status()).toBe(200);
    expect(doc2.status()).toBe(200);

    const csp1 = doc1.headers()['content-security-policy'] ?? null;
    const csp2 = doc2.headers()['content-security-policy'] ?? null;
    expect(csp1).toBeTruthy();
    expect(csp2).toBeTruthy();

    const nonce1 = extractScriptNonce(csp1);
    const nonce2 = extractScriptNonce(csp2);
    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);

    // Production script-src MUST NOT allow 'unsafe-inline' or 'unsafe-eval'
    const scriptSrc =
      csp1!.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");

    // connect-src MUST NOT contain bare 'https:' or wildcard '*'
    const connectSrc =
      csp1!.split(';').find((d) => d.trim().startsWith('connect-src')) ?? '';
    expect(connectSrc).not.toMatch(/(?:^|\s)https:(?:\s|$)/);
    expect(connectSrc).not.toContain('*');

    // Verify real NestJS backend health endpoint is live against disposable PG
    const backendHealth = await request.get(`${LIVE_BACKEND_URL}/health`);
    expect(backendHealth.status()).toBe(200);
    const healthJson = await backendHealth.json();
    expect(healthJson.status).toBe('ok');
    expect(healthJson.checks?.database).toBe('ok');

    // 2. Real Login flow through Next.js UI -> real NestJS POST /api/v1/auth/login -> real PostgreSQL
    await page.context().clearCookies();
    await page.goto('/login');
    await page.context().addCookies([
      {
        name: 'acm_locale',
        value: 'en',
        domain: new URL(LIVE_APP_URL).hostname,
        path: '/',
      },
    ]);
    await page.reload();

    await page.locator('input[name="email"]').fill(LIVE_USER_A_EMAIL);
    await page.locator('input[name="password"]').fill(LIVE_USER_A_PASSWORD);
    await page.locator('button[type="submit"]').click();

    await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
      timeout: 30_000,
    });

    // Confirm real session cookies were established
    const cookiesAfterLogin = await page.context().cookies();
    const authCookies = cookiesAfterLogin.filter((c) =>
      c.name.includes('auth-token'),
    );
    expect(authCookies.length).toBeGreaterThan(0);

    // 3. Authenticated navigation & real PostgreSQL profile data rendering (zero cross-user leakage)
    await page.goto('/profile');
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname).toBe('/profile');

    const profileBodyText = await page.locator('body').innerText();
    expect(profileBodyText).toContain('User A');
    expect(profileBodyText).not.toContain('User B Private Role');
    expect(profileBodyText).not.toContain('User B Secret Goal');
    expect(
      cspCollector.violations,
      'Expected zero CSP violations after /profile navigation',
    ).toEqual([]);

    // Also navigate to /dashboard and verify authenticated render succeeds cleanly
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname).toBe('/dashboard');
    const dashboardText = await page.locator('body').innerText();
    expect(dashboardText).not.toContain('User B Private Role');
    expect(
      cspCollector.violations,
      'Expected zero CSP violations after /dashboard navigation',
    ).toEqual([]);

    // 4. Verify real session refresh endpoint against real NestJS + real PostgreSQL
    const loginApiRes = await request.post(`${LIVE_BACKEND_URL}/api/v1/auth/login`, {
      data: {
        identifier: LIVE_USER_A_EMAIL,
        password: LIVE_USER_A_PASSWORD,
      },
    });
    expect(loginApiRes.status()).toBe(200);
    const loginPayload = await loginApiRes.json();
    const refreshToken = loginPayload.data?.refresh_token as string;
    expect(refreshToken).toBeTruthy();

    const refreshRes = await request.post(
      `${LIVE_BACKEND_URL}/api/v1/auth/refresh`,
      {
        data: { refresh_token: refreshToken },
      },
    );
    expect(refreshRes.status()).toBe(200);
    const refreshPayload = await refreshRes.json();
    const refreshedAccessToken = refreshPayload.data?.access_token as string;
    expect(refreshedAccessToken).toBeTruthy();

    // Verify refreshed token works against real PostgreSQL /api/v1/profile
    const refreshedProfileRes = await request.get(
      `${LIVE_BACKEND_URL}/api/v1/profile`,
      {
        headers: { Authorization: `Bearer ${refreshedAccessToken}` },
      },
    );
    expect(refreshedProfileRes.status()).toBe(200);
    const refreshedProfileJson = await refreshedProfileRes.json();
    expect(refreshedProfileJson.data?.current_role).toContain('User A');

    // 5. Real Logout & cookie cleanup via UI User Menu -> Sign Out control
    const userMenuButton = page
      .getByRole('button', { name: /user menu/i })
      .first();
    await expect(userMenuButton).toBeVisible();
    await userMenuButton.click();

    const signOutControl = page
      .getByRole('menuitem', { name: /sign out/i })
      .or(page.getByRole('button', { name: /sign out/i }))
      .first();
    await expect(signOutControl).toBeVisible();
    await signOutControl.click();

    await page.waitForURL((url) => url.pathname.startsWith('/login'), {
      timeout: 30_000,
    });

    // Confirm auth cookies cleared and protected /profile redirects back to /login
    const cookiesAfterLogout = await page.context().cookies();
    const remainingAuthCookies = cookiesAfterLogout.filter(
      (c) => c.name.includes('auth-token') && c.value.length > 0,
    );
    expect(remainingAuthCookies).toHaveLength(0);

    await page.goto('/profile');
    await page.waitForURL((url) => url.pathname.startsWith('/login'), {
      timeout: 30_000,
    });

    // 6. Verify ZERO CSP violations across ALL navigations, ZERO unexpected console/page errors, ZERO 5xx responses
    expect(
      cspCollector.violations,
      'Expected zero CSP violations across entire live-stack session',
    ).toEqual([]);
    expect(pageErrors, 'Expected zero uncaught page errors').toEqual([]);
    expect(server5xx, 'Expected zero 5xx responses from live stack').toEqual([]);
    expect(consoleErrors, 'Expected zero unexpected browser console errors').toEqual(
      [],
    );
  });

  test('SEC-W4-004: persistent CSP collector retains deliberately injected violations across initial page, /profile, /dashboard, and reloads with URL and directive', async ({
    page,
  }) => {
    const cspCollector = await attachPersistentCspCollector(page);

    const injectBlockedInlineScript = async (marker: string) => {
      await page.evaluate((tag) => {
        const s = document.createElement('script');
        s.textContent = `window.__shouldNeverRun_${tag} = true;`;
        document.head.appendChild(s);
      }, marker);
    };

    // 1. Violation on initial /login page
    await page.context().clearCookies();
    await page.goto('/login');
    await page.context().addCookies([
      {
        name: 'acm_locale',
        value: 'en',
        domain: new URL(LIVE_APP_URL).hostname,
        path: '/',
      },
    ]);
    await page.reload();
    await injectBlockedInlineScript('login_initial');
    await expect
      .poll(() => cspCollector.violations.length, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(1);
    const loginCount = cspCollector.violations.length;

    // 2. Log in and trigger violation on /profile
    await page.locator('input[name="email"]').fill(LIVE_USER_A_EMAIL);
    await page.locator('input[name="password"]').fill(LIVE_USER_A_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
      timeout: 30_000,
    });

    await page.goto('/profile');
    await page.waitForLoadState('networkidle');
    await injectBlockedInlineScript('profile_nav');
    await expect
      .poll(() => cspCollector.violations.length, { timeout: 5_000 })
      .toBeGreaterThan(loginCount);
    const profileCount = cspCollector.violations.length;

    // 3. Navigate to /dashboard and trigger another violation + reload violation
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
    await injectBlockedInlineScript('dashboard_nav');
    await expect
      .poll(() => cspCollector.violations.length, { timeout: 5_000 })
      .toBeGreaterThan(profileCount);
    const dashboardCount = cspCollector.violations.length;

    await page.reload();
    await page.waitForLoadState('networkidle');
    await injectBlockedInlineScript('dashboard_reload');
    await expect
      .poll(() => cspCollector.violations.length, { timeout: 5_000 })
      .toBeGreaterThan(dashboardCount);

    // 4. Navigate away to /privacy-policy (full document navigation) and confirm ALL prior violations persist!
    await page.goto('/privacy-policy');
    await page.waitForLoadState('networkidle');

    const urls = cspCollector.violations.map((v) => v.documentURI);
    const directives = cspCollector.violations.map((v) => v.violatedDirective);
    expect(urls.some((u) => u.includes('/login'))).toBe(true);
    expect(urls.some((u) => u.includes('/profile'))).toBe(true);
    expect(urls.some((u) => u.includes('/dashboard'))).toBe(true);
    expect(directives.every((d) => d.includes('script-src'))).toBe(true);
    expect(cspCollector.violations.length).toBeGreaterThanOrEqual(4);

    // Verify CSP actually blocked execution of every injected inline script
    const executed = await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      return Boolean(
        w.__shouldNeverRun_login_initial ||
          w.__shouldNeverRun_profile_nav ||
          w.__shouldNeverRun_dashboard_nav ||
          w.__shouldNeverRun_dashboard_reload,
      );
    });
    expect(executed).toBe(false);
  });
});
