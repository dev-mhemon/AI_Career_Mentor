import type { NextConfig } from "next";
import {
  buildContentSecurityPolicy,
  buildFrontendSecurityHeaders,
  generateCspNonce,
  type CspBuildOptions,
  type SecurityHeaderEntry,
} from "./src/lib/security-headers";

export {
  buildContentSecurityPolicy,
  buildFrontendSecurityHeaders,
  generateCspNonce,
  type CspBuildOptions,
  type SecurityHeaderEntry,
};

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
