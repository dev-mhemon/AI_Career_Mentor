import { createSign, generateKeyPairSync } from 'node:crypto';
import * as https from 'node:https';
import type { AddressInfo } from 'node:net';
import type { PeerCertificate } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assertSafeExternalSourceUrl,
  canonicalizeIpAddress,
  createPinnedDnsLookup,
  createPinnedHttpsTransport,
  defaultPinnedHttpsTransport,
  ExternalSourceSsrfError,
  fetchSafeExternalSource,
  isBlockedIpAddress,
  verifyPinnedServerIdentity,
} from './services/external-source-ssrf.js';

// --- Minimal RFC 5280 ASN.1 DER X.509 v3 self-signed cert generator (zero external deps) ---
function derLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derSeq(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(value: number | Buffer): Buffer {
  let buf =
    typeof value === 'number'
      ? Buffer.from(
          value.toString(16).length % 2 === 1
            ? '0' + value.toString(16)
            : value.toString(16),
          'hex',
        )
      : value;
  if (buf[0]! & 0x80) {
    buf = Buffer.concat([Buffer.from([0x00]), buf]);
  }
  return derTag(0x02, buf);
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0]! * 40 + parts[1]!];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i]!;
    const encoded: number[] = [v & 0x7f];
    v >>>= 7;
    while (v > 0) {
      encoded.unshift((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derUtcTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = String(date.getUTCFullYear()).slice(-2);
  const str = `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(str, 'ascii'));
}

function toPem(label: string, der: Buffer): string {
  const b64 =
    der
      .toString('base64')
      .match(/.{1,64}/g)
      ?.join('\n') ?? '';
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function generateSelfSignedTlsFixture(params: {
  cn: string;
  dnsNames: string[];
  ipv4s?: number[][];
  ipv6s?: Buffer[];
}): { keyPem: string; certPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const keyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

  const sigAlg = derSeq(derOid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const name = derSeq(
    derSet(
      derSeq(derOid('2.5.4.3'), derTag(0x0c, Buffer.from(params.cn, 'utf8'))),
    ),
  );
  const now = new Date();
  const notBefore = new Date(now.getTime() - 60_000);
  const notAfter = new Date(now.getTime() + 86_400_000);

  const sanEntries: Buffer[] = [
    ...params.dnsNames.map((d) => derTag(0x82, Buffer.from(d, 'ascii'))),
    ...(params.ipv4s ?? []).map((octets) => derTag(0x87, Buffer.from(octets))),
    ...(params.ipv6s ?? []).map((ipBuf) => derTag(0x87, ipBuf)),
  ];

  // BasicConstraints CA:TRUE + SAN extension
  const basicConstraintsExt = derSeq(
    derOid('2.5.29.19'),
    derTag(0x01, Buffer.from([0xff])), // critical: true
    derTag(0x04, derSeq(derTag(0x01, Buffer.from([0xff])))), // cA: true
  );
  const sanExt = derSeq(
    derOid('2.5.29.17'),
    derTag(0x04, derSeq(...sanEntries)),
  );
  const extensions = derTag(0xa3, derSeq(basicConstraintsExt, sanExt));

  const tbs = derSeq(
    derTag(0xa0, derInt(2)), // v3
    derInt(Buffer.from([0x12, 0x34, 0x56, 0x78])),
    sigAlg,
    name,
    derSeq(derUtcTime(notBefore), derUtcTime(notAfter)),
    name,
    spkiDer,
    extensions,
  );

  const sig = createSign('SHA256').update(tbs).sign(privateKey);
  const certDer = derSeq(tbs, sigAlg, derBitString(sig));
  return { keyPem, certPem: toPem('CERTIFICATE', certDer) };
}

describe('SEC-W4-001 — Real Node 24 Pinned-IP HTTPS Transport & SSRF Hardening', () => {
  const ipv6LoopbackBytes = Buffer.from([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
  ]);
  const validFixture = generateSelfSignedTlsFixture({
    cn: 'safe-source.example.test',
    dnsNames: ['safe-source.example.test', 'redirect-target.example.test'],
    ipv4s: [[127, 0, 0, 1]],
    ipv6s: [ipv6LoopbackBytes],
  });
  const wrongHostFixture = generateSelfSignedTlsFixture({
    cn: 'other-host.example.test',
    dnsNames: ['other-host.example.test'],
  });
  const untrustedFixture = generateSelfSignedTlsFixture({
    cn: 'safe-source.example.test',
    dnsNames: ['safe-source.example.test'],
  });

  let v4Server: https.Server;
  let v4Port: number;
  let v4ReceivedRequests = 0;
  let v4LastHostHeader: string | undefined;

  let v6Server: https.Server | null = null;
  let v6Port: number | null = null;

  let wrongHostServer: https.Server;
  let wrongHostPort: number;

  let untrustedServer: https.Server;
  let untrustedPort: number;

  beforeAll(async () => {
    v4Server = https.createServer(
      { key: validFixture.keyPem, cert: validFixture.certPem },
      (req, res) => {
        v4ReceivedRequests += 1;
        v4LastHostHeader = req.headers.host;
        if (req.url === '/redirect-private') {
          res.writeHead(302, {
            Location: `https://127.0.0.1:${v4Port}/secret`,
          });
          res.end();
          return;
        }
        if (req.url === '/redirect-other-host') {
          res.writeHead(302, {
            Location: `https://redirect-target.example.test:${v4Port}/final`,
          });
          res.end();
          return;
        }
        if (req.url === '/final') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, hop: 'final' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
      },
    );
    await new Promise<void>((resolve) =>
      v4Server.listen(0, '127.0.0.1', resolve),
    );
    v4Port = (v4Server.address() as AddressInfo).port;

    // Spin up real IPv6 TLS listener on ::1 if supported by host
    try {
      const srv = https.createServer(
        { key: validFixture.keyPem, cert: validFixture.certPem },
        (req, res) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, family: 6, path: req.url }));
        },
      );
      await new Promise<void>((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(0, '::1', () => resolve());
      });
      v6Server = srv;
      v6Port = (srv.address() as AddressInfo).port;
    } catch {
      v6Server = null;
      v6Port = null;
    }

    wrongHostServer = https.createServer(
      { key: wrongHostFixture.keyPem, cert: wrongHostFixture.certPem },
      (_req, res) => {
        res.writeHead(200);
        res.end('wrong-host');
      },
    );
    await new Promise<void>((resolve) =>
      wrongHostServer.listen(0, '127.0.0.1', resolve),
    );
    wrongHostPort = (wrongHostServer.address() as AddressInfo).port;

    untrustedServer = https.createServer(
      { key: untrustedFixture.keyPem, cert: untrustedFixture.certPem },
      (_req, res) => {
        res.writeHead(200);
        res.end('untrusted');
      },
    );
    await new Promise<void>((resolve) =>
      untrustedServer.listen(0, '127.0.0.1', resolve),
    );
    untrustedPort = (untrustedServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    const closeSrv = (s: https.Server | null) =>
      s
        ? new Promise<void>((resolve) => s.close(() => resolve()))
        : Promise.resolve();
    await Promise.all([
      closeSrv(v4Server),
      closeSrv(v6Server),
      closeSrv(wrongHostServer),
      closeSrv(untrustedServer),
    ]);
  });

  it('supports both single-address and options.all === true custom DNS lookup contracts on Node 24', async () => {
    const lookup = createPinnedDnsLookup([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);

    const allResult = await new Promise<unknown>((resolve, reject) => {
      lookup('example.com', { all: true }, (err, res) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
    expect(allResult).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);

    const singleResult = await new Promise<{ address: string; family: number }>(
      (resolve, reject) => {
        lookup('example.com', { all: false }, (err, address, family) => {
          if (err) reject(err);
          else resolve({ address: String(address), family: Number(family) });
        });
      },
    );
    expect(singleResult).toEqual({ address: '93.184.216.34', family: 4 });

    const v6Only = await new Promise<unknown>((resolve, reject) => {
      lookup('example.com', { all: true, family: 6 }, (err, res) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
    expect(v6Only).toEqual([
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);
  });

  it('completes a real Node 24 HTTPS TLS request with pinned IPv4 address and strict CA/SNI validation', async () => {
    const transport = createPinnedHttpsTransport({
      ca: validFixture.certPem,
      isAddressBlocked: (ip) =>
        canonicalizeIpAddress(ip) !== '127.0.0.1' && isBlockedIpAddress(ip),
    });

    const controller = new AbortController();
    const res = await transport({
      url: new URL(`https://safe-source.example.test:${v4Port}/v4-feed`),
      pinnedAddress: '127.0.0.1',
      family: 4,
      resolvedAddresses: [{ address: '127.0.0.1', family: 4 }],
      headers: { Accept: 'application/json' },
      maxBytes: 10_000,
      signal: controller.signal,
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.bodyText)).toEqual({ ok: true, path: '/v4-feed' });
    expect(v4LastHostHeader).toBe(`safe-source.example.test:${v4Port}`);
  });

  it('completes a real Node 24 HTTPS TLS request with IPv6 literal URL and omits bracketed IP SNI cleanly', async () => {
    if (!v6Server || !v6Port) {
      return;
    }
    const transport = createPinnedHttpsTransport({
      ca: validFixture.certPem,
      isAddressBlocked: (ip) =>
        canonicalizeIpAddress(ip) !== canonicalizeIpAddress('::1') &&
        isBlockedIpAddress(ip),
    });

    const controller = new AbortController();
    const res = await transport({
      url: new URL(`https://[::1]:${v6Port}/v6-feed`),
      pinnedAddress: '::1',
      family: 6,
      resolvedAddresses: [{ address: '::1', family: 6 }],
      headers: {},
      maxBytes: 10_000,
      signal: controller.signal,
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.bodyText)).toEqual({
      ok: true,
      family: 6,
      path: '/v6-feed',
    });
  });

  it('handles multiple DNS answers with Node 24 options.all autoSelectFamily', async () => {
    const transport = createPinnedHttpsTransport({
      ca: validFixture.certPem,
      isAddressBlocked: (ip) => {
        const c = canonicalizeIpAddress(ip);
        return (
          c !== '127.0.0.1' &&
          c !== canonicalizeIpAddress('::1') &&
          isBlockedIpAddress(ip)
        );
      },
    });
    const controller = new AbortController();
    const res = await transport({
      url: new URL(`https://safe-source.example.test:${v4Port}/multi-answer`),
      pinnedAddress: '127.0.0.1',
      family: 4,
      resolvedAddresses: [
        { address: '127.0.0.1', family: 4 },
        ...(v6Port ? [{ address: '::1', family: 6 as const }] : []),
      ],
      headers: {},
      maxBytes: 10_000,
      signal: controller.signal,
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.bodyText)).toEqual({
      ok: true,
      path: '/multi-answer',
    });
  });

  it('production defaultPinnedHttpsTransport blocks loopback BEFORE transmitting any HTTP bytes', async () => {
    const beforeCount = v4ReceivedRequests;
    const controller = new AbortController();

    await expect(
      defaultPinnedHttpsTransport({
        url: new URL(`https://safe-source.example.test:${v4Port}/blocked`),
        pinnedAddress: '127.0.0.1',
        family: 4,
        headers: {},
        maxBytes: 10_000,
        signal: controller.signal,
      }),
    ).rejects.toThrow(ExternalSourceSsrfError);

    expect(v4ReceivedRequests).toBe(beforeCount);
  });

  it('validates TLS certificate trust and hostname verification strictly', async () => {
    const transport = createPinnedHttpsTransport({
      ca: validFixture.certPem,
      isAddressBlocked: (ip) =>
        canonicalizeIpAddress(ip) !== '127.0.0.1' && isBlockedIpAddress(ip),
    });

    // Wrong hostname SAN (cert signed by trusted CA? No, self-signed wrong host)
    await expect(
      transport({
        url: new URL(`https://safe-source.example.test:${wrongHostPort}/test`),
        pinnedAddress: '127.0.0.1',
        family: 4,
        headers: {},
        maxBytes: 10_000,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow();

    // Untrusted CA for matching hostname
    await expect(
      transport({
        url: new URL(`https://safe-source.example.test:${untrustedPort}/test`),
        pinnedAddress: '127.0.0.1',
        family: 4,
        headers: {},
        maxBytes: 10_000,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow();

    // Trusted CA for wrong hostname cert -> hostname mismatch failure
    const wrongHostCaTransport = createPinnedHttpsTransport({
      ca: wrongHostFixture.certPem,
      isAddressBlocked: (ip) =>
        canonicalizeIpAddress(ip) !== '127.0.0.1' && isBlockedIpAddress(ip),
    });
    await expect(
      wrongHostCaTransport({
        url: new URL(`https://safe-source.example.test:${wrongHostPort}/test`),
        pinnedAddress: '127.0.0.1',
        family: 4,
        headers: {},
        maxBytes: 10_000,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/Hostname|altnames|does not match/i);
  });

  it('verifyPinnedServerIdentity enforces strict 128-bit IPv6 IP-SAN matching and rejects spoofed or mismatched SANs', () => {
    const makeCert = (subjectaltname: string): PeerCertificate =>
      ({
        subject: { CN: 'safe-source.example.test' },
        subjectaltname,
      }) as unknown as PeerCertificate;

    const matchingV6Cert = makeCert(
      'DNS:safe-source.example.test, IP Address:127.0.0.1, IP Address:0:0:0:0:0:0:0:1',
    );
    expect(verifyPinnedServerIdentity('::1', matchingV6Cert)).toBeUndefined();
    // Bracketed IPv6 forces the fallback path on all Node 24 patch releases
    expect(verifyPinnedServerIdentity('[::1]', matchingV6Cert)).toBeUndefined();

    // Mismatched IPv6 SAN must be rejected
    const wrongV6Cert = makeCert(
      'DNS:safe-source.example.test, IP Address:0:0:0:0:0:0:0:2',
    );
    expect(verifyPinnedServerIdentity('::1', wrongV6Cert)).toBeInstanceOf(
      Error,
    );
    expect(verifyPinnedServerIdentity('[::1]', wrongV6Cert)).toBeInstanceOf(
      Error,
    );

    // Spoofed IPv6 inside a quoted URI SAN must be rejected
    const spoofedQuotedSanCert = makeCert(
      'DNS:evil.example.test, URI:"https://evil.example.test/?q=1, IP Address:0:0:0:0:0:0:0:1"',
    );
    expect(
      verifyPinnedServerIdentity('[::1]', spoofedQuotedSanCert),
    ).toBeInstanceOf(Error);

    // DNS SAN containing an IPv6 literal or IPv4-only SAN must be rejected
    const dnsOnlyV6Cert = makeCert('DNS:::1, IP Address:127.0.0.1');
    expect(verifyPinnedServerIdentity('[::1]', dnsOnlyV6Cert)).toBeInstanceOf(
      Error,
    );

    // Non-IPv6 hostname mismatch remains strictly rejected
    expect(
      verifyPinnedServerIdentity('other.example.test', matchingV6Cert),
    ).toBeInstanceOf(Error);
  });

  it('rejects non-443 ports, loopback, RFC1918, IPv6 ULA/link-local/reserved, IPv4-mapped IPv6, and mixed DNS answers', async () => {
    const publicDns = async () => [
      { address: '93.184.216.34', family: 4 as const },
    ];

    // Valid public IPv4 & IPv6 destinations succeed
    const okV4 = await assertSafeExternalSourceUrl(
      'https://93.184.216.34/feed',
      publicDns,
    );
    expect(okV4.pinnedAddress).toBe('93.184.216.34');
    expect(okV4.family).toBe(4);

    const okV6 = await assertSafeExternalSourceUrl(
      'https://[2606:2800:220:1:248:1893:25c8:1946]/feed',
      publicDns,
    );
    expect(okV6.pinnedAddress).toBe('2606:2800:220:1:248:1893:25c8:1946');
    expect(okV6.family).toBe(6);

    // Non-443 ports rejected
    await expect(
      assertSafeExternalSourceUrl('https://example.com:8443/feed', publicDns),
    ).rejects.toThrow(ExternalSourceSsrfError);
    await expect(
      assertSafeExternalSourceUrl('https://example.com:8080/feed', publicDns),
    ).rejects.toThrow(ExternalSourceSsrfError);

    // Prohibited IP addresses
    for (const blocked of [
      '127.0.0.1',
      '::1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.5',
      '::ffff:169.254.169.254',
      '::ffff:0:192.0.2.1',
      '64:ff9b:1::1',
      '100::1',
      '2001:2::1',
    ]) {
      expect(isBlockedIpAddress(blocked), `Expected ${blocked} blocked`).toBe(
        true,
      );
    }

    // Mixed public + private DNS answers rejected
    await expect(
      assertSafeExternalSourceUrl(
        'https://dual-dns.example.test/feed',
        async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ],
      ),
    ).rejects.toThrow(ExternalSourceSsrfError);
  });

  it('blocks DNS rebinding and redirects to private destinations while revalidating cross-host redirects', async () => {
    // 1. Redirect to private IP blocked
    const dnsCalls: string[] = [];
    const transport = createPinnedHttpsTransport({
      ca: validFixture.certPem,
      isAddressBlocked: (ip) =>
        canonicalizeIpAddress(ip) !== '127.0.0.1' && isBlockedIpAddress(ip),
    });

    await expect(
      fetchSafeExternalSource(
        `https://safe-source.example.test:${v4Port}/redirect-private`,
        {
          maxBytes: 10_000,
          allowedPorts: new Set([v4Port]),
          resolveDns: async (host) => {
            dnsCalls.push(host);
            return [{ address: '93.184.216.34', family: 4 }];
          },
          transport: async (params) =>
            transport({
              ...params,
              pinnedAddress: '127.0.0.1',
              resolvedAddresses: [{ address: '127.0.0.1', family: 4 }],
            }),
        },
      ),
    ).rejects.toThrow(ExternalSourceSsrfError);

    // 2. Redirect to different hostname re-resolves DNS and succeeds on public target
    const hopHosts: string[] = [];
    const crossHostRes = await fetchSafeExternalSource(
      `https://safe-source.example.test:${v4Port}/redirect-other-host`,
      {
        maxBytes: 10_000,
        allowedPorts: new Set([v4Port]),
        resolveDns: async (host) => {
          hopHosts.push(host);
          return [{ address: '93.184.216.34', family: 4 }];
        },
        transport: async (params) =>
          transport({
            ...params,
            pinnedAddress: '127.0.0.1',
            resolvedAddresses: [{ address: '127.0.0.1', family: 4 }],
          }),
      },
    );
    expect(crossHostRes.statusCode).toBe(200);
    expect(hopHosts).toEqual([
      'safe-source.example.test',
      'redirect-target.example.test',
    ]);
    expect(JSON.parse(crossHostRes.bodyText)).toEqual({
      ok: true,
      hop: 'final',
    });

    // 3. DNS rebinding simulation: first hop resolves public, second hop rebinds to metadata IP
    let lookupCount = 0;
    const rebindResolver = vi.fn(async () => {
      lookupCount += 1;
      if (lookupCount === 1) {
        return [{ address: '93.184.216.34', family: 4 as const }];
      }
      return [{ address: '169.254.169.254', family: 4 as const }];
    });
    await expect(
      fetchSafeExternalSource(
        `https://safe-source.example.test:${v4Port}/redirect-other-host`,
        {
          maxBytes: 10_000,
          allowedPorts: new Set([v4Port]),
          resolveDns: rebindResolver,
          transport: async (params) =>
            transport({
              ...params,
              pinnedAddress: '127.0.0.1',
              resolvedAddresses: [{ address: '127.0.0.1', family: 4 }],
            }),
        },
      ),
    ).rejects.toThrow(ExternalSourceSsrfError);
    expect(rebindResolver).toHaveBeenCalledTimes(2);
  });
});
