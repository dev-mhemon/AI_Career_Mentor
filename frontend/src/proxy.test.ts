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
});
