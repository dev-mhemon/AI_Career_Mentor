import { describe, expect, it } from "vitest";
import nextConfig, {
  buildContentSecurityPolicy,
  buildFrontendSecurityHeaders,
  generateCspNonce,
} from "../../next.config";

describe("R34 / R37-030 Frontend Next.js Security Headers & Nonce CSP", () => {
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

  it("enforces per-request nonce script-src without unsafe-inline/unsafe-eval and explicit connect-src origins in production", () => {
    const nonceA = generateCspNonce();
    const nonceB = generateCspNonce();
    expect(nonceA).not.toBe(nonceB);

    const prodHeaders = buildFrontendSecurityHeaders(
      {
        NODE_ENV: "production",
        NEXT_PUBLIC_API_BASE_URL: "https://api.example.com/api/v1",
        NEXT_PUBLIC_API_URL: "https://api2.example.com/api/v1",
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_ADDITIONAL_CONNECT_ORIGINS: "https://*.wildcard.invalid,https://events.example.com",
      },
      { nonce: nonceA },
    );
    const csp =
      prodHeaders.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

    const scriptDirective = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src "));
    const connectDirective = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("connect-src "));

    expect(scriptDirective).toBe(`script-src 'self' 'nonce-${nonceA}'`);
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(scriptDirective).not.toContain("'unsafe-eval'");

    expect(connectDirective).toBe(
      "connect-src 'self' https://api.example.com https://api2.example.com https://project.supabase.co https://events.example.com",
    );
    expect(connectDirective).not.toMatch(/\bhttps:(?:\s|$)/);
    expect(connectDirective).not.toContain("*");
    expect(connectDirective).not.toContain("http://127.0.0.1");
  });

  it("keeps development CSP distinct with HMR support while production static fallback omits unsafe-inline", () => {
    const devCsp = buildContentSecurityPolicy(
      {
        NODE_ENV: "development",
        NEXT_PUBLIC_API_URL: "http://127.0.0.1:3200/api/v1",
      },
      { nonce: "devNonce1234567890" },
    );
    expect(devCsp).toContain("'unsafe-eval'");
    expect(devCsp).toContain("http://127.0.0.1:3200");

    const prodStaticCsp = buildContentSecurityPolicy({
      NODE_ENV: "production",
      NEXT_PUBLIC_API_URL: "https://api.example.com/api/v1",
    });
    const prodScript = prodStaticCsp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src "));
    expect(prodScript).toBe("script-src 'self'");
    expect(prodScript).not.toContain("'unsafe-inline'");
    expect(prodScript).not.toContain("'unsafe-eval'");
  });

  it("emits CSP report-uri, report-to, and Reporting-Endpoints only when CSP_REPORT_URI is explicitly configured (R38-SEC-004)", () => {
    const withoutReport = buildFrontendSecurityHeaders({
      NODE_ENV: "production",
      NEXT_PUBLIC_API_URL: "https://api.example.com/api/v1",
    });
    expect(
      withoutReport.find((h) => h.key === "Reporting-Endpoints"),
    ).toBeUndefined();
    expect(
      withoutReport.find((h) => h.key === "Content-Security-Policy")?.value,
    ).not.toContain("report-uri");

    const withReport = buildFrontendSecurityHeaders({
      NODE_ENV: "production",
      NEXT_PUBLIC_API_URL: "https://api.example.com/api/v1",
      CSP_REPORT_URI: "https://csp.example.com/report",
    });
    const csp =
      withReport.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(csp).toContain("report-uri https://csp.example.com/report");
    expect(csp).toContain("report-to csp-endpoint");
    expect(
      withReport.find((h) => h.key === "Reporting-Endpoints")?.value,
    ).toBe('csp-endpoint="https://csp.example.com/report"');

    // Rejects insecure http: reporting URI in production
    const insecureProd = buildFrontendSecurityHeaders({
      NODE_ENV: "production",
      CSP_REPORT_URI: "http://insecure.example.com/report",
    });
    expect(
      insecureProd.find((h) => h.key === "Reporting-Endpoints"),
    ).toBeUndefined();
  });
});
