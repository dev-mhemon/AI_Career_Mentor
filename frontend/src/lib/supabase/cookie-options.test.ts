import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hardenCookieOptions,
  shouldEnforceSecureCookies,
} from "./cookie-options";
import { serializeBrowserCookie } from "./browser";
import {
  applyRememberPreference,
  buildRememberMeCookie,
  REMEMBER_ME_COOKIE,
  REMEMBER_ME_MAX_AGE,
} from "./remember";

const originalNodeEnv = process.env.NODE_ENV;
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

afterEach(() => {
  (process.env as Record<string, string | undefined>).NODE_ENV =
    originalNodeEnv;
  if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  if (originalSupabaseUrl === undefined)
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
});

describe("SEC-W4-003 — Production Cookie Security Policy & Hardening", () => {
  it("always enforces Secure in production behind TLS-terminating reverse proxies (even when requestProtocol is http: and regardless of untrusted X-Forwarded-Proto)", () => {
    const prodEnv = {
      NODE_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "https://aicareermentor.app",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    };

    // Internal reverse-proxy HTTP request MUST still enforce Secure
    expect(
      shouldEnforceSecureCookies(prodEnv, { requestProtocol: "http:" }),
    ).toBe(true);
    expect(
      shouldEnforceSecureCookies(prodEnv, { requestProtocol: "https:" }),
    ).toBe(true);
    // Even if URLs are unset in production, fails SECURE
    expect(
      shouldEnforceSecureCookies(
        { NODE_ENV: "production" },
        { requestProtocol: "http:" },
      ),
    ).toBe(true);
  });

  it("permits local HTTP development and explicit loopback-only local production smoke stacks", () => {
    expect(
      shouldEnforceSecureCookies(
        { NODE_ENV: "development" },
        { requestProtocol: "http:" },
      ),
    ).toBe(false);
    expect(
      shouldEnforceSecureCookies(
        { NODE_ENV: "development" },
        { requestProtocol: "https:" },
      ),
    ).toBe(true);
    expect(
      shouldEnforceSecureCookies(
        {
          NODE_ENV: "production",
          NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3219",
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        },
        { requestProtocol: "http:" },
      ),
    ).toBe(false);
    // Mixed (one loopback, one public) MUST fail SECURE
    expect(
      shouldEnforceSecureCookies(
        {
          NODE_ENV: "production",
          NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3219",
          NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        },
        { requestProtocol: "http:" },
      ),
    ).toBe(true);
  });

  it("overrides explicit unsafe secure: false in production and applies Path=/ and SameSite=Lax without forcing HttpOnly (ES-03)", () => {
    const hardened = hardenCookieOptions(
      {
        httpOnly: false,
        secure: false,
        maxAge: 3600,
      },
      { enforceSecure: true },
    );

    expect(hardened).toEqual({
      httpOnly: false,
      secure: true,
      maxAge: 3600,
      path: "/",
      sameSite: "lax",
    });

    // Preserves explicit expiration and logout Max-Age=0 clearing
    const cleared = hardenCookieOptions(
      { maxAge: 0, secure: false, httpOnly: false },
      { enforceSecure: true },
    );
    expect(cleared.maxAge).toBe(0);
    expect(cleared.secure).toBe(true);
    expect(cleared.sameSite).toBe("lax");
    expect(cleared.path).toBe("/");

    // SameSite=None always enforces Secure even outside production
    const crossSite = hardenCookieOptions(
      { sameSite: "none", secure: false },
      { enforceSecure: false },
    );
    expect(crossSite.secure).toBe(true);

    // POST-REM-003: sameSite: false is coerced to "lax" (never omitting SameSite)
    const coercedSameSite = hardenCookieOptions(
      { sameSite: false, secure: false },
      { enforceSecure: true },
    );
    expect(coercedSameSite.sameSite).toBe("lax");
    expect(coercedSameSite.secure).toBe(true);
    expect(crossSite.secure).toBe(true);
  });

  it("hardens login, refresh, remember-me, renewed remember-me, and logout cookies in createSupabaseServerClient under NODE_ENV=production", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NEXT_PUBLIC_SITE_URL = "https://aicareermentor.app";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    const setCalls: Array<{
      name: string;
      value: string;
      options: Record<string, unknown> | undefined;
    }> = [];
    let capturedSetAll:
      | ((
          cookies: Array<{
            name: string;
            value: string;
            options?: Record<string, unknown>;
          }>,
        ) => void)
      | undefined;

    vi.resetModules();
    vi.doMock("next/headers", () => ({
      cookies: vi.fn().mockResolvedValue({
        getAll: () => [{ name: REMEMBER_ME_COOKIE, value: "1" }],
        get: (name: string) =>
          name === REMEMBER_ME_COOKIE ? { value: "1" } : undefined,
        set: (
          name: string,
          value: string,
          options?: Record<string, unknown>,
        ) => {
          setCalls.push({ name, value, options });
        },
      }),
    }));
    vi.doMock("@supabase/ssr", () => ({
      createServerClient: vi.fn((_u, _k, opts) => {
        capturedSetAll = opts.cookies.setAll;
        return { auth: {} };
      }),
    }));

    const { createSupabaseServerClient } = await import("./server");
    await createSupabaseServerClient({ rememberMe: true });
    expect(capturedSetAll).toBeDefined();

    // 1. Login / Refresh with explicit insecure override { secure: false } -> MUST be overridden to secure: true
    //    AND renewed remember cookie MUST also receive secure: true, sameSite: "lax", path: "/"
    capturedSetAll!([
      {
        name: "sb-project-auth-token",
        value: "eyJ-session-token",
        options: { secure: false, httpOnly: false },
      },
    ]);

    const authWrite = setCalls.find((c) => c.name === "sb-project-auth-token");
    const rememberWrite = setCalls.find((c) => c.name === REMEMBER_ME_COOKIE);
    expect(authWrite?.options).toMatchObject({
      secure: true,
      sameSite: "lax",
      path: "/",
      httpOnly: false, // ES-03: browser SDK compatibility preserved
      maxAge: REMEMBER_ME_MAX_AGE,
    });
    expect(rememberWrite?.options).toMatchObject({
      secure: true,
      sameSite: "lax",
      path: "/",
      httpOnly: false,
      maxAge: REMEMBER_ME_MAX_AGE,
    });

    // 2. Logout clearing cookie (empty value, maxAge: 0) still receives Secure/SameSite=Lax/Path=/
    setCalls.length = 0;
    capturedSetAll!([
      {
        name: "sb-project-auth-token",
        value: "",
        options: { maxAge: 0, secure: false, httpOnly: false },
      },
    ]);
    expect(setCalls[0]?.options).toMatchObject({
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    vi.doUnmock("next/headers");
    vi.doUnmock("@supabase/ssr");
  });

  it("hardens browser-serialized cookies with SameSite=Lax, Path=/, and Secure in production while preserving SDK access (ES-03)", () => {
    const serialized = serializeBrowserCookie(
      "sb-project-auth-token",
      "token-value",
      { secure: false, maxAge: 600 },
      { enforceSecure: true },
    );
    expect(serialized).toContain("Path=/");
    expect(serialized).toContain("SameSite=Lax");
    expect(serialized).toContain("Secure");
    expect(serialized).toContain("Max-Age=600");
    expect(serialized).not.toContain("HttpOnly");

    // Renewed remember cookie helper with session-only preference
    const sessionOpts = applyRememberPreference(
      "tok",
      { maxAge: 3600, expires: new Date(Date.now() + 3600_000) },
      false,
    );
    expect(sessionOpts?.maxAge).toBeUndefined();
    expect(sessionOpts?.expires).toBeUndefined();

    const renewed = buildRememberMeCookie(true, [
      { name: "sb-project-auth-token", value: "tok", options: { secure: false } },
    ]);
    expect(renewed).not.toBeNull();
    const hardenedRenewed = hardenCookieOptions(renewed!.options, {
      enforceSecure: true,
    });
    expect(hardenedRenewed.secure).toBe(true);
    expect(hardenedRenewed.sameSite).toBe("lax");
    expect(hardenedRenewed.path).toBe("/");
  });
});
