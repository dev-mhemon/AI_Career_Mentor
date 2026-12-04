import type { NextConfig } from "next";

export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

export function buildFrontendSecurityHeaders(
  env: Record<string, string | undefined> = process.env,
): SecurityHeaderEntry[] {
  const isProd = env.NODE_ENV === "production";
  const connectSources = new Set<string>(["'self'", "https:"]);
  if (!isProd) {
    connectSources.add("http://127.0.0.1:*");
    connectSources.add("http://localhost:*");
    connectSources.add("ws://127.0.0.1:*");
    connectSources.add("ws://localhost:*");
  }
  for (const rawUrl of [
    env.NEXT_PUBLIC_API_BASE_URL,
    env.NEXT_PUBLIC_SUPABASE_URL,
  ]) {
    if (!rawUrl) {
      continue;
    }
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol === "https:" || (!isProd && parsed.protocol === "http:")) {
        connectSources.add(parsed.origin);
      }
    } catch {
      // Ignore malformed optional public URL when constructing CSP connect-src
    }
  }

  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const contentSecurityPolicy = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${Array.from(connectSources).join(" ")}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  return [
    {
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    },
    {
      key: "Content-Security-Policy",
      value: contentSecurityPolicy,
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: buildFrontendSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;
