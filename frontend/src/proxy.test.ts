import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  createProxySupabaseFetch,
  extractSupabaseSessionFromCookies,
  proxy,
} from "./proxy";

const mockGetUser = vi.fn();
const mockGetClaims = vi.fn();
const mockSetSession = vi.fn();
const mockCreateServerClient = vi.fn();
const mockRefreshSession = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => mockCreateServerClient(...args),
}));

vi.mock("@/lib/api/client", () => ({
  refreshSession: (...args: unknown[]) => mockRefreshSession(...args),
}));

function encodeSessionCookie(payload: {
  access_token: string;
  refresh_token?: string;
}): string {
  return `base64-${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}`;
}

describe("proxy public, protected, and R37-027 local getClaims / EP-A07 refresh handling", () => {
  let capturedSetAll:
    | ((
        cookies: Array<{
          name: string;
          value: string;
          options?: Record<string, unknown>;
        }>,
      ) => void)
    | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    capturedSetAll = undefined;
    mockCreateServerClient.mockImplementation(
      (
        _url: string,
        _key: string,
        options: {
          cookies?: {
            setAll?: (
              cookies: Array<{
                name: string;
                value: string;
                options?: Record<string, unknown>;
              }>,
            ) => void;
          };
        },
      ) => {
        capturedSetAll = options?.cookies?.setAll;
        return {
          auth: {
            getUser: mockGetUser,
            getClaims: mockGetClaims,
            setSession: mockSetSession,
          },
        };
      },
    );
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  });

  it("allows unauthenticated requests to /privacy-policy without Supabase calls or /login redirect", async () => {
    const request = new NextRequest("https://aicareermentor.app/privacy-policy", {
      headers: {
        "user-agent":
          "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(mockCreateServerClient).not.toHaveBeenCalled();
    expect(mockGetClaims).not.toHaveBeenCalled();
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("validates local JWT claims via getClaims(jwt) without calling getUser() or refreshSession()", async () => {
    mockGetClaims.mockResolvedValue({
      data: { claims: { sub: "11111111-1111-4111-8111-111111111111" } },
      error: null,
    });
    const cookieVal = encodeSessionCookie({
      access_token: "valid-local-jwt",
      refresh_token: "valid-refresh-token",
    });
    const request = new NextRequest("https://aicareermentor.app/dashboard", {
      headers: {
        cookie: `sb-demo-auth-token=${cookieVal}`,
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(mockGetClaims).toHaveBeenCalledTimes(1);
    expect(mockGetClaims).toHaveBeenCalledWith("valid-local-jwt");
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("redirects unauthenticated requests for protected routes like /dashboard to /login without calling getUser()", async () => {
    mockGetClaims.mockResolvedValue({ data: null, error: null });
    const request = new NextRequest("https://aicareermentor.app/dashboard");

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://aicareermentor.app/login",
    );
    expect(mockCreateServerClient).toHaveBeenCalledTimes(1);
    expect(mockGetClaims).toHaveBeenCalledTimes(1);
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("redirects invalid claims without refresh token away from protected routes", async () => {
    mockGetClaims.mockResolvedValue({
      data: null,
      error: new Error("JWT signature invalid"),
    });
    const cookieVal = encodeSessionCookie({
      access_token: "tampered-jwt",
    });
    const request = new NextRequest("https://aicareermentor.app/profile", {
      headers: {
        cookie: `sb-demo-auth-token=${cookieVal}`,
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://aicareermentor.app/login",
    );
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("performs a single canonical EP-A07 refresh when access claims are expired, verifies new claims, and propagates cookies", async () => {
    mockGetClaims
      .mockResolvedValueOnce({
        data: null,
        error: new Error("JWT expired"),
      })
      .mockResolvedValueOnce({
        data: { claims: { sub: "11111111-1111-4111-8111-111111111111" } },
        error: null,
      });
    mockRefreshSession.mockResolvedValue({
      access_token: "fresh-access-jwt",
      refresh_token: "fresh-refresh-token",
    });
    mockSetSession.mockImplementation(async () => {
      capturedSetAll?.([
        {
          name: "sb-demo-auth-token",
          value: encodeSessionCookie({
            access_token: "fresh-access-jwt",
            refresh_token: "fresh-refresh-token",
          }),
          options: { path: "/", maxAge: 3600 },
        },
      ]);
      return { data: { session: null }, error: null };
    });

    const cookieVal = encodeSessionCookie({
      access_token: "expired-jwt",
      refresh_token: "old-refresh-token",
    });
    const request = new NextRequest("https://aicareermentor.app/roadmaps", {
      headers: {
        cookie: `sb-demo-auth-token=${cookieVal}; acm_remember_me=1`,
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockRefreshSession).toHaveBeenCalledWith("old-refresh-token");
    expect(mockGetClaims).toHaveBeenNthCalledWith(1, "expired-jwt");
    expect(mockGetClaims).toHaveBeenNthCalledWith(2, "fresh-access-jwt");
    expect(mockSetSession).toHaveBeenCalledTimes(1);
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: "fresh-access-jwt",
      refresh_token: "fresh-refresh-token",
    });
    expect(response.cookies.get("sb-demo-auth-token")?.value).toBeTruthy();
  });

  it("redirects protected routes to /login without duplicate refresh when canonical EP-A07 refresh fails", async () => {
    mockGetClaims.mockResolvedValue({
      data: null,
      error: new Error("JWT expired"),
    });
    mockRefreshSession.mockRejectedValue(new Error("Refresh token revoked"));

    const cookieVal = encodeSessionCookie({
      access_token: "expired-jwt",
      refresh_token: "revoked-refresh-token",
    });
    const request = new NextRequest("https://aicareermentor.app/dashboard", {
      headers: {
        cookie: `sb-demo-auth-token=${cookieVal}`,
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://aicareermentor.app/login",
    );
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("extracts chunked base64 Supabase session cookies and blocks direct GoTrue /auth/v1/token fetches", async () => {
    const encoded = encodeSessionCookie({
      access_token: "chunked-jwt-token",
      refresh_token: "chunked-refresh-token",
    });
    const mid = Math.floor(encoded.length / 2);
    const extracted = extractSupabaseSessionFromCookies([
      { name: "sb-proj-auth-token.1", value: encoded.slice(mid) },
      { name: "sb-proj-auth-token.0", value: encoded.slice(0, mid) },
    ]);
    expect(extracted).toEqual({
      accessToken: "chunked-jwt-token",
      refreshToken: "chunked-refresh-token",
    });

    const baseFetch = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    const guardedFetch = createProxySupabaseFetch(baseFetch as unknown as typeof fetch);

    const blocked = await guardedFetch(
      "https://example.supabase.co/auth/v1/token?grant_type=refresh_token",
    );
    expect(blocked.status).toBe(400);
    expect(baseFetch).not.toHaveBeenCalled();

    const jwksRes = await guardedFetch(
      "https://example.supabase.co/auth/v1/.well-known/jwks.json",
    );
    expect(jwksRes.status).toBe(200);
    expect(baseFetch).toHaveBeenCalledTimes(1);
  });

  it("emits unique per-request nonces and strict production CSP (no unsafe-inline scripts, explicit connect-src) on every request (R37-030)", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevApiUrl = process.env.NEXT_PUBLIC_API_URL;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV =
        "production";
      process.env.NEXT_PUBLIC_API_URL = "https://api.aicareermentor.app/api/v1";

      const req1 = new NextRequest("https://aicareermentor.app/privacy-policy");
      const req2 = new NextRequest("https://aicareermentor.app/privacy-policy");

      const res1 = await proxy(req1);
      const res2 = await proxy(req2);

      const csp1 = res1.headers.get("content-security-policy") ?? "";
      const csp2 = res2.headers.get("content-security-policy") ?? "";

      const nonceMatch1 = /script-src 'self' 'nonce-([^']+)'/.exec(csp1);
      const nonceMatch2 = /script-src 'self' 'nonce-([^']+)'/.exec(csp2);
      expect(nonceMatch1?.[1]).toBeTruthy();
      expect(nonceMatch2?.[1]).toBeTruthy();
      expect(nonceMatch1?.[1]).not.toBe(nonceMatch2?.[1]);

      const scriptDir1 = csp1
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("script-src "));
      const connectDir1 = csp1
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("connect-src "));

      expect(scriptDir1).not.toContain("'unsafe-inline'");
      expect(scriptDir1).not.toContain("'unsafe-eval'");
      expect(connectDir1).toContain("https://api.aicareermentor.app");
      expect(connectDir1).toContain("https://example.supabase.co");
      expect(connectDir1).not.toMatch(/\bhttps:(?:\s|$)/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV =
        prevNodeEnv;
      process.env.NEXT_PUBLIC_API_URL = prevApiUrl;
    }
  });

  it("SEC-W4-003: enforces Secure/SameSite=Lax/Path=/ on proxy refresh & renewed remember cookies behind TLS-terminating HTTP reverse proxies even with untrusted X-Forwarded-Proto: http and sets CSP on 307 redirects", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    const prevSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV =
        "production";
      process.env.NEXT_PUBLIC_SITE_URL = "https://aicareermentor.app";
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";

      // 1. Unauthenticated redirect on protected route MUST carry nonce CSP header
      mockGetClaims.mockResolvedValue({
        data: null,
        error: new Error("no session"),
      });
      const unauthReq = new NextRequest("http://10.0.0.8:3000/dashboard", {
        headers: { "x-forwarded-proto": "http" },
      });
      const redirectRes = await proxy(unauthReq);
      expect(redirectRes.status).toBe(307);
      const redirectCsp = redirectRes.headers.get("content-security-policy") ?? "";
      expect(redirectCsp).toMatch(/script-src 'self' 'nonce-[^']+'/);

      // 2. Refresh cookie write behind HTTP reverse proxy with spoofed X-Forwarded-Proto: http
      //    and explicit unsafe { secure: false } MUST still emit Secure; SameSite=Lax; Path=/
      mockGetClaims
        .mockResolvedValueOnce({ data: null, error: new Error("expired") })
        .mockResolvedValueOnce({
          data: { claims: { sub: "user-1" } },
          error: null,
        });
      mockRefreshSession.mockResolvedValue({
        access_token: "fresh-access",
        refresh_token: "fresh-refresh",
      });
      mockSetSession.mockImplementation(async () => {
        capturedSetAll?.([
          {
            name: "sb-example-auth-token",
            value: "rotated-session",
            options: { secure: false, httpOnly: false },
          },
        ]);
        return { data: { session: null }, error: null };
      });

      const cookieValue = encodeSessionCookie({
        access_token: "expired-jwt",
        refresh_token: "valid-refresh-token",
      });
      const refreshReq = new NextRequest("http://10.0.0.8:3000/dashboard", {
        headers: {
          "x-forwarded-proto": "http",
          cookie: `sb-example-auth-token=${cookieValue}; mentor_remember_me=1`,
        },
      });
      const refreshRes = await proxy(refreshReq);
      expect(refreshRes.status).toBe(200);

      const authCookie = refreshRes.cookies.get("sb-example-auth-token");
      const rememberCookie = refreshRes.cookies.get("mentor_remember_me");
      expect(authCookie).toMatchObject({
        value: "rotated-session",
        secure: true,
        sameSite: "lax",
        path: "/",
      });
      expect(rememberCookie).toMatchObject({
        value: "1",
        secure: true,
        sameSite: "lax",
        path: "/",
      });

      // x-nonce forwarded into Next.js middleware override request headers
      const overrideNonce = refreshRes.headers.get(
        "x-middleware-request-x-nonce",
      );
      expect(overrideNonce).toBeTruthy();
      expect(refreshRes.headers.get("content-security-policy")).toContain(
        `'nonce-${overrideNonce}'`,
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV =
        prevNodeEnv;
      process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl;
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupabaseUrl;
    }
  });
});
