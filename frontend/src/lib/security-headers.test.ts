import { describe, expect, it } from "vitest";
import nextConfig, { buildFrontendSecurityHeaders } from "../../next.config";

describe("R34 Frontend Next.js Security Headers", () => {
  it("disables X-Powered-By and configures all required security headers on /(.*)", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");

    const rules = await nextConfig.headers!();
    expect(rules).toHaveLength(1);
    expect(rules[0].source).toBe("/(.*)");

    const headerMap = new Map(
      rules[0].headers.map((entry) => [entry.key, entry.value]),
    );

    expect(headerMap.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headerMap.get("Permissions-Policy")).toContain("camera=()");
    expect(headerMap.get("Permissions-Policy")).toContain("microphone=()");
    expect(headerMap.get("Permissions-Policy")).toContain("geolocation=()");

    const csp = headerMap.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it("omits unsafe-eval and loopback http connect-src in production while allowing explicit https origins", () => {
    const prodHeaders = buildFrontendSecurityHeaders({
      NODE_ENV: "production",
      NEXT_PUBLIC_API_BASE_URL: "https://api.example.com/api/v1",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    });
    const csp =
      prodHeaders.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("http://127.0.0.1");
    expect(csp).toContain("https://api.example.com");
    expect(csp).toContain("https://project.supabase.co");
  });
});
