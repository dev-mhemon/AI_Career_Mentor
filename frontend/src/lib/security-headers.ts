export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

export interface CspBuildOptions {
  nonce?: string;
}

const VALID_NONCE_PATTERN = /^[A-Za-z0-9+/=_-]{16,128}$/;

/**
 * Generates a cryptographically secure per-request 128-bit base64 nonce (`R37-030`).
 * Uses Web Crypto API so it executes identically in Next.js Edge Runtime, Node.js, and Vitest.
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function addApprovedOrigin(
  target: Set<string>,
  rawUrl: string | undefined,
  isProd: boolean,
): void {
  if (!rawUrl) {
    return;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("*")) {
    return;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" ||
      (!isProd && parsed.protocol === "http:")
    ) {
      target.add(parsed.origin);
    }
  } catch {
    // Ignore malformed optional public URL when constructing CSP connect-src
  }
}

function resolveValidatedCspReportUri(
  env: Record<string, string | undefined>,
  isProd: boolean,
): string | undefined {
  const raw = (
    env.CSP_REPORT_URI ??
    env.NEXT_PUBLIC_CSP_REPORT_URI ??
    ""
  ).trim();
  if (!raw || /[\s;"'<>\\]/.test(raw)) {
    return undefined;
  }
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "https:" ||
      (!isProd && parsed.protocol === "http:")
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Constructs Content-Security-Policy with per-request nonce in production (`R37-030`, `R38-SEC-004`):
 * - Production `script-src`: `'self'` + `'nonce-<nonce>'` (NO `'unsafe-inline'`, NO `'unsafe-eval'`).
 * - Production `connect-src`: `'self'` + explicit configured `https:` origins only (NO bare `https:` or wildcards).
 * - Optional `CSP_REPORT_URI` / `NEXT_PUBLIC_CSP_REPORT_URI` appends `report-uri` + `report-to csp-endpoint`
 *   when explicitly configured (never invents an unconfigured reporting endpoint).
 * - Development preserves HMR compatibility (`'unsafe-inline' 'unsafe-eval'` + loopback endpoints).
 */
export function buildContentSecurityPolicy(
  env: Record<string, string | undefined> = process.env,
  options?: CspBuildOptions,
): string {
  const isProd = env.NODE_ENV === "production";
  const connectSources = new Set<string>(["'self'"]);

  if (!isProd) {
    connectSources.add("http://127.0.0.1:*");
    connectSources.add("http://localhost:*");
    connectSources.add("ws://127.0.0.1:*");
    connectSources.add("ws://localhost:*");
  }

  for (const rawUrl of [
    env.NEXT_PUBLIC_API_BASE_URL,
    env.NEXT_PUBLIC_API_URL,
    env.NEXT_PUBLIC_SUPABASE_URL,
  ]) {
    addApprovedOrigin(connectSources, rawUrl, isProd);
  }

  if (env.NEXT_PUBLIC_ADDITIONAL_CONNECT_ORIGINS) {
    for (const part of env.NEXT_PUBLIC_ADDITIONAL_CONNECT_ORIGINS.split(",")) {
      addApprovedOrigin(connectSources, part, isProd);
    }
  }

  const rawNonce = options?.nonce?.trim();
  const safeNonce =
    rawNonce && VALID_NONCE_PATTERN.test(rawNonce) ? rawNonce : undefined;

  const scriptSrc = isProd
    ? safeNonce
      ? `script-src 'self' 'nonce-${safeNonce}'`
      : "script-src 'self'"
    : safeNonce
      ? `script-src 'self' 'nonce-${safeNonce}' 'unsafe-inline' 'unsafe-eval'`
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const directives = [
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
  ];

  const reportUri = resolveValidatedCspReportUri(env, isProd);
  if (reportUri) {
    directives.push(`report-uri ${reportUri}`);
    directives.push("report-to csp-endpoint");
  }

  return directives.join("; ");
}

export function buildFrontendSecurityHeaders(
  env: Record<string, string | undefined> = process.env,
  options?: CspBuildOptions,
): SecurityHeaderEntry[] {
  const isProd = env.NODE_ENV === "production";
  const contentSecurityPolicy = buildContentSecurityPolicy(env, options);
  const reportUri = resolveValidatedCspReportUri(env, isProd);

  const headers: SecurityHeaderEntry[] = [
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

  if (reportUri) {
    headers.push({
      key: "Reporting-Endpoints",
      value: `csp-endpoint="${reportUri}"`,
    });
  }

  return headers;
}
