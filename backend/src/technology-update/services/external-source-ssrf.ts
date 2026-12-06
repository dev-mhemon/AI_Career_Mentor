import { lookup as dnsLookup } from 'node:dns/promises';
import * as https from 'node:https';
import { isIP } from 'node:net';
import * as tls from 'node:tls';

export const MAX_EXTERNAL_SOURCE_REDIRECTS = 3;
export const DEFAULT_EXTERNAL_SOURCE_TIMEOUT_MS = 10_000;
export const DEFAULT_ALLOWED_EXTERNAL_SOURCE_PORTS: ReadonlySet<number> =
  new Set([443]);

export class ExternalSourceSsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExternalSourceSsrfError';
  }
}

export interface ResolvedHostAddress {
  address: string;
  family: 4 | 6;
}

export type ExternalSourceDnsResolver = (
  hostname: string,
) => Promise<ResolvedHostAddress[]>;

export interface SafeExternalFetchResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  bodyText: string;
  finalUrl: string;
  pinnedAddress: string;
}

export interface SafeExternalTransportParams {
  url: URL;
  pinnedAddress: string;
  family: 4 | 6;
  resolvedAddresses?: readonly ResolvedHostAddress[];
  headers: Record<string, string>;
  maxBytes: number;
  signal: AbortSignal;
}

export type SafeExternalTransport = (
  params: SafeExternalTransportParams,
) => Promise<{
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  bodyText: string;
}>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    if (part.length > 1 && part.startsWith('0')) {
      return null;
    }
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function inIpv4Cidr(ipNum: number, base: string, prefixLen: number): boolean {
  const baseNum = ipv4ToUint32(base);
  if (baseNum === null) {
    return false;
  }
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

const BLOCKED_IPV4_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], // Current network / unspecified
  ['10.0.0.0', 8], // RFC 1918 private
  ['100.64.0.0', 10], // CGNAT (RFC 6598)
  ['127.0.0.0', 8], // Loopback
  ['169.254.0.0', 16], // Link-local & cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // RFC 1918 private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // RFC 1918 private
  ['198.18.0.0', 15], // Benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // Multicast
  ['240.0.0.0', 4], // Reserved & broadcast (255.255.255.255)
];

function isBlockedIpv4(ip: string): boolean {
  const ipNum = ipv4ToUint32(ip);
  if (ipNum === null) {
    return true;
  }
  return BLOCKED_IPV4_CIDRS.some(([base, prefix]) =>
    inIpv4Cidr(ipNum, base, prefix),
  );
}

function expandIpv6Groups(rawIp: string): number[] | null {
  const withoutZone = rawIp.split('%')[0]?.trim().toLowerCase() ?? '';
  if (!withoutZone) {
    return null;
  }

  let working = withoutZone;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const v4Part = working.slice(lastColon + 1);
    const v4Num = ipv4ToUint32(v4Part);
    if (v4Num === null) {
      return null;
    }
    const hi = ((v4Num >>> 16) & 0xffff).toString(16);
    const lo = (v4Num & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(':')
      : [];

  let groupsStr: string[];
  if (doubleColonParts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
      return null;
    }
    groupsStr = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) {
      return null;
    }
    groupsStr = left;
  }

  const groups: number[] = [];
  for (const g of groupsStr) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) {
      return null;
    }
    groups.push(Number.parseInt(g, 16));
  }
  return groups.length === 8 ? groups : null;
}

function isBlockedIpv6(rawIp: string): boolean {
  const groups = expandIpv6Groups(rawIp);
  if (!groups) {
    return true;
  }

  const allZeroPrefix6 =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;

  // Unspecified :: or loopback ::1
  if (allZeroPrefix6 && groups[5] === 0 && groups[6] === 0 && groups[7] <= 1) {
    return true;
  }

  // IPv4-mapped IPv6 ::ffff:0:0/96 -> recursively validate embedded IPv4
  if (allZeroPrefix6 && groups[5] === 0xffff) {
    const v4 = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  // IPv4-compatible IPv6 ::/96
  if (allZeroPrefix6 && groups[5] === 0) {
    const v4 = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  // IPv4-translated IPv6 ::ffff:0:0:0/96 (RFC 2765 SIIT)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0xffff &&
    groups[5] === 0
  ) {
    return true;
  }

  // NAT64 well-known prefix 64:ff9b::/96 and local-use 64:ff9b:1::/48 (RFC 8215)
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    ((groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0) ||
      groups[2] === 0x0001)
  ) {
    return true;
  }

  // Discard-only prefix 100::/64 (RFC 6666)
  if (
    groups[0] === 0x0100 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0
  ) {
    return true;
  }

  // Unique local addresses fc00::/7 (fc00..fdff)
  if ((groups[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local unicast fe80::/10 (fe80..febf)
  if ((groups[0] & 0xffc0) === 0xfe80) {
    return true;
  }

  // Deprecated site-local fec0::/10
  if ((groups[0] & 0xffc0) === 0xfec0) {
    return true;
  }

  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) {
    return true;
  }

  // Documentation 2001:db8::/32 and Benchmarking 2001:2::/48 (RFC 5180)
  if (
    groups[0] === 0x2001 &&
    (groups[1] === 0x0db8 || (groups[1] === 0x0002 && groups[2] === 0x0000))
  ) {
    return true;
  }

  // Teredo 2001::/32 and 6to4 2002::/16 (can tunnel private IPv4)
  if ((groups[0] === 0x2001 && groups[1] === 0x0000) || groups[0] === 0x2002) {
    return true;
  }

  return false;
}

/**
 * Returns `true` when `rawIp` is invalid, loopback, private (RFC1918 / ULA), link-local,
 * cloud metadata, multicast, reserved, or IPv4-mapped private IPv6 (`R37-033`).
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const trimmed = rawIp.trim();
  if (!trimmed) {
    return true;
  }
  const normalized =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed;
  const cleanForCheck = normalized.split('%')[0] ?? normalized;
  const family = isIP(cleanForCheck);
  if (family === 4) {
    return isBlockedIpv4(cleanForCheck);
  }
  if (family === 6) {
    return isBlockedIpv6(normalized);
  }
  return true;
}

function isBlockedHostname(rawHostname: string): boolean {
  const hostname = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!hostname) {
    return true;
  }
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return true;
  }
  if (
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa') ||
    hostname.endsWith('.localdomain')
  ) {
    return true;
  }
  return false;
}

async function defaultDnsResolver(
  hostname: string,
): Promise<ResolvedHostAddress[]> {
  const records = await dnsLookup(hostname, { all: true, verbatim: true });
  return records
    .filter((rec) => rec.family === 4 || rec.family === 6)
    .map((rec) => ({
      address: rec.address,
      family: rec.family as 4 | 6,
    }));
}

function stripIpv6Brackets(rawHost: string): string {
  const trimmed = rawHost.trim();
  return trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed;
}

/**
 * Canonicalizes an IPv4 or IPv6 address (including IPv4-mapped IPv6 like `::ffff:1.2.3.4`)
 * so socket `remoteAddress` comparisons against pre-validated pinned addresses are exact.
 */
export function canonicalizeIpAddress(rawIp: string): string | null {
  const withoutBrackets = stripIpv6Brackets(rawIp);
  const withoutZone = withoutBrackets.split('%')[0]?.trim() ?? '';
  if (!withoutZone) {
    return null;
  }
  const family = isIP(withoutZone);
  if (family === 4) {
    const v4Num = ipv4ToUint32(withoutZone);
    if (v4Num === null) {
      return null;
    }
    return `${(v4Num >>> 24) & 0xff}.${(v4Num >>> 16) & 0xff}.${(v4Num >>> 8) & 0xff}.${v4Num & 0xff}`;
  }
  if (family === 6) {
    const groups = expandIpv6Groups(withoutZone);
    if (!groups) {
      return null;
    }
    const allZeroPrefix5 =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0;
    if (allZeroPrefix5 && groups[5] === 0xffff) {
      return `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
    }
    return groups.map((g) => g.toString(16).padStart(4, '0')).join(':');
  }
  return null;
}

export interface AssertSafeUrlOptions {
  allowedPorts?: ReadonlySet<number>;
}

/**
 * Validates an external technology source URL against SSRF (`R37-033`, `SEC-W4-001`):
 * - HTTPS only (rejects HTTP and non-HTTP schemes)
 * - Port restricted to 443 (or explicit allowlist)
 * - Rejects URL credentials (`user:pass@`)
 * - Rejects localhost/reserved hostnames
 * - Resolves DNS before connect and verifies EVERY resolved IP is a public routable address
 */
export async function assertSafeExternalSourceUrl(
  rawUrl: string,
  resolveDns: ExternalSourceDnsResolver = defaultDnsResolver,
  options?: AssertSafeUrlOptions,
): Promise<{
  url: URL;
  pinnedAddress: string;
  family: 4 | 6;
  resolvedAddresses: ResolvedHostAddress[];
}> {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed || /\s/.test(trimmed)) {
    throw new ExternalSourceSsrfError('Invalid external source URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ExternalSourceSsrfError('Malformed external source URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new ExternalSourceSsrfError(
      'External technology source URL must use https:',
    );
  }

  if (parsed.username || parsed.password) {
    throw new ExternalSourceSsrfError(
      'External technology source URL must not contain embedded credentials',
    );
  }

  const allowedPorts =
    options?.allowedPorts ?? DEFAULT_ALLOWED_EXTERNAL_SOURCE_PORTS;
  const effectivePort = parsed.port ? Number(parsed.port) : 443;
  if (
    !Number.isInteger(effectivePort) ||
    effectivePort < 1 ||
    effectivePort > 65535 ||
    !allowedPorts.has(effectivePort)
  ) {
    throw new ExternalSourceSsrfError(
      'External technology source port is not permitted',
    );
  }

  const hostNoBrackets = stripIpv6Brackets(parsed.hostname);

  if (isBlockedHostname(hostNoBrackets)) {
    throw new ExternalSourceSsrfError(
      'External technology source hostname is not permitted',
    );
  }

  const literalFamily = isIP(hostNoBrackets);
  if (literalFamily === 4 || literalFamily === 6) {
    if (isBlockedIpAddress(hostNoBrackets)) {
      throw new ExternalSourceSsrfError(
        'External technology source IP address is private or reserved',
      );
    }
    const literalRecord: ResolvedHostAddress = {
      address: hostNoBrackets,
      family: literalFamily,
    };
    return {
      url: parsed,
      pinnedAddress: hostNoBrackets,
      family: literalFamily,
      resolvedAddresses: [literalRecord],
    };
  }

  let resolved: ResolvedHostAddress[];
  try {
    resolved = await resolveDns(hostNoBrackets);
  } catch {
    throw new ExternalSourceSsrfError(
      'Failed to resolve external technology source hostname',
    );
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new ExternalSourceSsrfError(
      'External technology source hostname returned no DNS records',
    );
  }

  const validatedRecords: ResolvedHostAddress[] = [];
  for (const record of resolved) {
    const cleanAddr = stripIpv6Brackets(record.address);
    const detectedFamily = isIP(cleanAddr.split('%')[0] ?? cleanAddr);
    if (
      (detectedFamily !== 4 && detectedFamily !== 6) ||
      isBlockedIpAddress(cleanAddr)
    ) {
      throw new ExternalSourceSsrfError(
        'External technology source resolved to a private or reserved IP address',
      );
    }
    validatedRecords.push({
      address: cleanAddr,
      family: detectedFamily,
    });
  }

  const primary = validatedRecords[0]!;
  return {
    url: parsed,
    pinnedAddress: primary.address,
    family: primary.family,
    resolvedAddresses: validatedRecords,
  };
}

/**
 * Node 24-compatible custom `lookup` supporting both single-address callbacks
 * (`lookup(host, cb)` / `lookup(host, opts, cb)`) and `options.all === true`
 * (required by Node 20+/24 `autoSelectFamily: true` default behavior, `SEC-W4-001`).
 */
export function createPinnedDnsLookup(
  approvedAddresses: readonly ResolvedHostAddress[],
): NonNullable<https.RequestOptions['lookup']> {
  const lookupFn = (
    _hostname: string,
    optionsOrCallback: unknown,
    maybeCallback?: unknown,
  ): void => {
    let cb: ((...args: unknown[]) => void) | undefined;
    let opts: { all?: boolean; family?: number } = {};

    if (typeof optionsOrCallback === 'function') {
      cb = optionsOrCallback as (...args: unknown[]) => void;
    } else {
      cb =
        typeof maybeCallback === 'function'
          ? (maybeCallback as (...args: unknown[]) => void)
          : undefined;
      if (typeof optionsOrCallback === 'number') {
        opts = { family: optionsOrCallback };
      } else if (optionsOrCallback && typeof optionsOrCallback === 'object') {
        opts = optionsOrCallback as { all?: boolean; family?: number };
      }
    }

    if (!cb) {
      return;
    }

    const requestedFamily =
      opts.family === 4 || opts.family === 6 ? opts.family : 0;
    const candidates = requestedFamily
      ? approvedAddresses.filter((entry) => entry.family === requestedFamily)
      : approvedAddresses;

    if (candidates.length === 0) {
      cb(
        new ExternalSourceSsrfError(
          'No approved pinned IP address matches requested address family',
        ),
      );
      return;
    }

    if (opts.all) {
      cb(
        null,
        candidates.map((entry) => ({
          address: entry.address,
          family: entry.family,
        })),
      );
      return;
    }

    const primary = candidates[0]!;
    cb(null, primary.address, primary.family);
  };

  return lookupFn as unknown as NonNullable<https.RequestOptions['lookup']>;
}

function splitSubjectAltNames(altNames: string): string[] {
  const entries: string[] = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < altNames.length; i += 1) {
    const ch = altNames[i]!;
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuotes) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes && ch === ',' && altNames[i + 1] === ' ') {
      entries.push(current);
      current = '';
      i += 1;
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    entries.push(current);
  }

  return entries;
}

/**
 * Strict TLS server identity check compatible with Node 24.17+–24.19+
 * (`nodejs/node#64144` regression where `tls.checkServerIdentity` skips
 * IP-SAN matching for IPv6 literals and falls through to DNS-SAN matching).
 *
 * - For DNS hostnames and IPv4 literals: delegates strictly to Node's built-in
 *   `tls.checkServerIdentity`.
 * - For IPv6 literals: delegates first to `tls.checkServerIdentity`; if Node
 *   rejects it, accepts ONLY when an unquoted `IP Address:<ipv6>` SAN in
 *   `cert.subjectaltname` matches the expected 128-bit IPv6 address exactly.
 */
export function verifyPinnedServerIdentity(
  host: string,
  cert: tls.PeerCertificate,
): Error | undefined {
  const defaultResult = tls.checkServerIdentity(host, cert);
  if (!defaultResult) {
    return undefined;
  }

  const normalizedHost = stripIpv6Brackets(host);
  if (isIP(normalizedHost) !== 6) {
    return defaultResult;
  }

  const expectedGroups = expandIpv6Groups(normalizedHost);
  if (!expectedGroups || !cert.subjectaltname) {
    return defaultResult;
  }

  const entries = splitSubjectAltNames(cert.subjectaltname);
  for (const entry of entries) {
    if (!entry.startsWith('IP Address:')) {
      continue;
    }
    const rawSanIp = entry.slice('IP Address:'.length).trim();
    if (isIP(rawSanIp) !== 6) {
      continue;
    }
    const sanGroups = expandIpv6Groups(rawSanIp);
    if (
      sanGroups &&
      sanGroups.every((group, idx) => group === expectedGroups[idx])
    ) {
      return undefined;
    }
  }

  return defaultResult;
}

export interface PinnedHttpsTransportConfig {
  /** Optional trusted CA bundle (primarily for deterministic local TLS verification). */
  ca?: string | Buffer | Array<string | Buffer>;
  /** Address block predicate; defaults to strict `isBlockedIpAddress`. */
  isAddressBlocked?: (ip: string) => boolean;
}

/**
 * Factory for the pinned-IP HTTPS transport (`R37-033`, `SEC-W4-001`):
 * - Supports Node 24 `options.all === true` custom `lookup`
 * - Uses `agent: false` so keep-alive sockets are never reused across requests/redirects
 * - Preserves strict TLS verification (`rejectUnauthorized: true`) and RFC 6066 SNI
 *   (omits SNI for literal IPv4/IPv6 destinations and strips IPv6 brackets)
 * - Verifies `socket.remoteAddress` matches an approved pinned address on TCP `connect`
 *   BEFORE HTTP request data is transmitted
 */
export function createPinnedHttpsTransport(
  config?: PinnedHttpsTransportConfig,
): SafeExternalTransport {
  const isAddressBlocked = config?.isAddressBlocked ?? isBlockedIpAddress;

  return ({
    url,
    pinnedAddress,
    family,
    resolvedAddresses,
    headers,
    maxBytes,
    signal,
  }) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new ExternalSourceSsrfError('External source request aborted'));
        return;
      }

      const rawApproved: ResolvedHostAddress[] =
        resolvedAddresses && resolvedAddresses.length > 0
          ? [...resolvedAddresses]
          : [{ address: pinnedAddress, family }];

      const approvedCanonical = new Set<string>();
      const approvedList: ResolvedHostAddress[] = [];
      for (const entry of rawApproved) {
        const cleanAddr = stripIpv6Brackets(entry.address);
        const canonical = canonicalizeIpAddress(cleanAddr);
        if (!canonical || isAddressBlocked(cleanAddr)) {
          reject(
            new ExternalSourceSsrfError(
              'Pinned destination IP address is private or reserved',
            ),
          );
          return;
        }
        approvedCanonical.add(canonical);
        approvedList.push({ address: cleanAddr, family: entry.family });
      }

      let settled = false;
      const finish = (fn: () => void) => {
        if (!settled) {
          settled = true;
          signal.removeEventListener('abort', onAbort);
          fn();
        }
      };

      const hostNoBrackets = stripIpv6Brackets(url.hostname);
      const sniServername =
        isIP(hostNoBrackets) === 0 ? hostNoBrackets : undefined;

      const verifyRemoteAddress = (
        remoteAddr: string | undefined,
        onViolation: (err: ExternalSourceSsrfError) => void,
      ): boolean => {
        if (!remoteAddr) {
          return true;
        }
        const canonicalRemote = canonicalizeIpAddress(remoteAddr);
        if (
          !canonicalRemote ||
          isAddressBlocked(remoteAddr) ||
          !approvedCanonical.has(canonicalRemote)
        ) {
          onViolation(
            new ExternalSourceSsrfError(
              'Connected destination IP is not an approved pinned address',
            ),
          );
          return false;
        }
        return true;
      };

      const reqOptions: https.RequestOptions = {
        protocol: 'https:',
        hostname: hostNoBrackets,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        agent: false,
        rejectUnauthorized: true,
        checkServerIdentity: verifyPinnedServerIdentity,
        headers: {
          ...headers,
          Host: url.host,
        },
        ...(sniServername ? { servername: sniServername } : {}),
        ...(config?.ca ? { ca: config.ca } : {}),
        lookup: createPinnedDnsLookup(approvedList),
      };

      const req = https.request(reqOptions, (res) => {
        if (
          !verifyRemoteAddress(res.socket?.remoteAddress, (err) => {
            res.destroy(err);
            finish(() => reject(err));
          })
        ) {
          return;
        }

        const contentLengthRaw = res.headers['content-length'];
        const contentLength =
          typeof contentLengthRaw === 'string'
            ? Number.parseInt(contentLengthRaw, 10)
            : NaN;
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          res.destroy();
          finish(() =>
            reject(
              new ExternalSourceSsrfError(
                `External source response exceeded ${maxBytes} bytes`,
              ),
            ),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk, 'utf8');
          totalBytes += buf.byteLength;
          if (totalBytes > maxBytes) {
            res.destroy();
            finish(() =>
              reject(
                new ExternalSourceSsrfError(
                  `External source response stream exceeded ${maxBytes} bytes`,
                ),
              ),
            );
            return;
          }
          chunks.push(buf);
        });

        res.on('end', () => {
          finish(() =>
            resolve({
              statusCode: res.statusCode ?? 0,
              headers: res.headers,
              bodyText: Buffer.concat(chunks).toString('utf8'),
            }),
          );
        });

        res.on('error', (err) => {
          finish(() => reject(err));
        });
      });

      // Verify actual connected socket remoteAddress BEFORE TLS/HTTP payload transmission.
      req.on('socket', (socket) => {
        const enforcePeer = () => {
          verifyRemoteAddress(socket.remoteAddress, (err) => {
            socket.destroy(err);
            req.destroy(err);
            finish(() => reject(err));
          });
        };
        if (socket.remoteAddress) {
          enforcePeer();
        }
        socket.once('connect', enforcePeer);
        socket.once('secureConnect', enforcePeer);
      });

      const onAbort = () => {
        req.destroy(
          new ExternalSourceSsrfError('External source request aborted'),
        );
        finish(() =>
          reject(
            new ExternalSourceSsrfError('External source request aborted'),
          ),
        );
      };

      signal.addEventListener('abort', onAbort, { once: true });
      req.on('error', (err) => finish(() => reject(err)));
      req.end();
    });
}

/**
 * Production default pinned-IP HTTPS transport (`R37-033`, `SEC-W4-001`).
 */
export const defaultPinnedHttpsTransport: SafeExternalTransport =
  createPinnedHttpsTransport();

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Executes an SSRF-hardened HTTPS GET request with DNS pinning, bounded response size,
 * bounded timeout, and full redirect-hop revalidation (`R37-033`).
 */
export async function fetchSafeExternalSource(
  initialUrl: string,
  options: {
    signal?: AbortSignal;
    maxBytes: number;
    maxRedirects?: number;
    timeoutMs?: number;
    headers?: Record<string, string>;
    allowedPorts?: ReadonlySet<number>;
    resolveDns?: ExternalSourceDnsResolver;
    transport?: SafeExternalTransport;
  },
): Promise<SafeExternalFetchResponse> {
  const maxRedirects = options.maxRedirects ?? MAX_EXTERNAL_SOURCE_REDIRECTS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_EXTERNAL_SOURCE_TIMEOUT_MS;
  const resolveDns = options.resolveDns ?? defaultDnsResolver;
  const transport = options.transport ?? defaultPinnedHttpsTransport;
  const headers = options.headers ?? {};

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort(
      new ExternalSourceSsrfError('External source request timed out'),
    );
  }, timeoutMs);
  timeoutHandle.unref?.();

  const onParentAbort = () => {
    controller.abort(options.signal?.reason);
  };
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort(options.signal.reason);
    } else {
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  try {
    let currentUrl = initialUrl;
    for (
      let redirectCount = 0;
      redirectCount <= maxRedirects;
      redirectCount++
    ) {
      if (controller.signal.aborted) {
        throw new ExternalSourceSsrfError('External source request aborted');
      }

      const validated = await assertSafeExternalSourceUrl(
        currentUrl,
        resolveDns,
        { allowedPorts: options.allowedPorts },
      );
      const response = await transport({
        url: validated.url,
        pinnedAddress: validated.pinnedAddress,
        family: validated.family,
        resolvedAddresses: validated.resolvedAddresses,
        headers,
        maxBytes: options.maxBytes,
        signal: controller.signal,
      });

      if (REDIRECT_STATUSES.has(response.statusCode)) {
        if (redirectCount >= maxRedirects) {
          throw new ExternalSourceSsrfError(
            `External technology source exceeded ${maxRedirects} redirects`,
          );
        }
        const rawLocation = response.headers.location;
        const location = Array.isArray(rawLocation)
          ? rawLocation[0]
          : rawLocation;
        if (!location || !location.trim()) {
          throw new ExternalSourceSsrfError(
            'External technology source redirect missing Location header',
          );
        }
        let nextUrl: URL;
        try {
          nextUrl = new URL(location.trim(), validated.url);
        } catch {
          throw new ExternalSourceSsrfError(
            'External technology source redirect Location is malformed',
          );
        }
        if (nextUrl.protocol !== 'https:') {
          throw new ExternalSourceSsrfError(
            'HTTPS-to-HTTP redirect downgrade is forbidden',
          );
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      return {
        statusCode: response.statusCode,
        headers: response.headers,
        bodyText: response.bodyText,
        finalUrl: validated.url.toString(),
        pinnedAddress: validated.pinnedAddress,
      };
    }

    throw new ExternalSourceSsrfError(
      `External technology source exceeded ${maxRedirects} redirects`,
    );
  } finally {
    clearTimeout(timeoutHandle);
    options.signal?.removeEventListener('abort', onParentAbort);
  }
}
