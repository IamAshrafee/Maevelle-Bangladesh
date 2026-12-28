import { BlockList, isIP, SocketAddress } from 'node:net';

export function canonicalIp(value: string | undefined): string | undefined {
  if (!value || value.includes('%')) return undefined;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return undefined;
  return new SocketAddress({ address: value, family: 'ipv6' }).address.replace(
    /^::ffff:(?=\d+\.)/,
    '',
  );
}

export function clientIp(peerValue: string, gatewayValue: string | undefined, forwarded: unknown) {
  const peer = canonicalIp(peerValue);
  if (!peer || peer !== canonicalIp(gatewayValue)) return peer;
  return typeof forwarded === 'string' ? canonicalIp(forwarded) : undefined;
}

export function parseNetwork(value: string) {
  const [raw, prefix, extra] = value.trim().split('/');
  const address = canonicalIp(raw);
  if (!address || extra !== undefined || (prefix !== undefined && !/^\d{1,3}$/.test(prefix)))
    return;
  const family = isIP(address) === 4 ? 'ipv4' : 'ipv6';
  const width = family === 'ipv4' ? 32 : 128;
  const bits = prefix === undefined ? width : Number(prefix);
  if (bits > width || bits < (family === 'ipv4' ? 24 : 48)) return;
  const list = new BlockList();
  list.addSubnet(address, bits, family);
  return {
    address,
    bits,
    family,
    includes(ip: string) {
      return isIP(ip) === (family === 'ipv4' ? 4 : 6) && list.check(ip, family);
    },
  };
}

const protectedNetworks = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const;

const protectedRanges = protectedNetworks.map(([address, bits]) => {
  const family: 'ipv4' | 'ipv6' = isIP(address) === 4 ? 'ipv4' : 'ipv6';
  const list = new BlockList();
  list.addSubnet(address, bits, family);
  return { address, family, list };
});

export function protectedNetwork(network: ReturnType<typeof parseNetwork>, protectedIps: string[]) {
  if (!network || protectedIps.some((ip) => network.includes(ip))) return true;
  return protectedRanges.some(
    ({ address, family, list }) =>
      family === network.family &&
      (list.check(network.address, family) || network.includes(address)),
  );
}

export class TokenBuckets {
  readonly #entries = new Map<string, { tokens: number; updated: number }>();
  constructor(
    private readonly capacity = 20_000,
    private readonly clock = Date.now,
  ) {}

  consume(key: string, maximum: number, seconds: number): number {
    const now = this.clock();
    const previous = this.#entries.get(key);
    const tokens = Math.min(
      maximum,
      previous
        ? previous.tokens + (Math.max(0, now - previous.updated) * maximum) / (seconds * 1000)
        : maximum,
    );
    this.#entries.delete(key);
    if (this.#entries.size >= this.capacity) {
      const oldest = this.#entries.keys().next().value;
      if (oldest !== undefined) this.#entries.delete(oldest);
    }
    this.#entries.set(key, { tokens: tokens - (tokens >= 1 ? 1 : 0), updated: now });
    return tokens >= 1 ? 0 : Math.max(1, Math.ceil(((1 - tokens) * seconds) / maximum));
  }
}

const trapPaths = new Set([
  '/.env',
  '/.git/config',
  '/wp-login.php',
  '/wp-admin',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/phpinfo.php',
  '/backup.zip',
  '/database.sql',
  '/config.php',
]);
const probePattern =
  /(?:^|\/)(?:\.git|cgi-bin|wp-[^/]*|\.\.|\.env(?:\.[^/]*)?)(?:\/|$)|\.(?:php|sql|bak)(?:\/|$)/iu;

function decodedPath(url: string): string {
  const value = (url.split(/[?#]/u, 1)[0] ?? '/').slice(0, 512);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isTrap(url: string) {
  return trapPaths.has(decodedPath(url).toLowerCase().replace(/\/$/u, ''));
}

/** Unknown opaque segments and credential-bearing namespaces are redacted before aggregation. */
export function securityPath(url: string) {
  const segments = decodedPath(url).split('/').slice(0, 12);
  const sensitive =
    /(?:^|\/)(?:account|auth|shopper-auth|invitations|orders|checkout|checkouts|carts|shares|reviews|security|webhooks)(?:\/|$)/iu;
  const normalized = segments
    .map((part) =>
      part &&
      (!/^[a-z0-9_.~-]{1,48}$/iu.test(part) ||
        /^[\da-f-]{12,}$/iu.test(part) ||
        /\d{7,}/u.test(part) ||
        /^[\w-]{24,}$/u.test(part))
        ? ':value'
        : part.toLowerCase(),
    )
    .join('/');
  const match = normalized.match(sensitive);
  const redacted = match
    ? normalized.slice(0, match.index) + match[0].replace(/\/$/u, '') + '/:redacted'
    : normalized;
  return redacted.slice(0, 240) || '/';
}

export function classifyMissing(url: string, referer: unknown, origin: string) {
  if (isTrap(url)) return { classification: 'honeypot_trip' as const };
  if (probePattern.test(decodedPath(url)))
    return { classification: 'vulnerability_probe' as const };
  if (typeof referer === 'string' && referer.length <= 2048) {
    try {
      const ref = new URL(referer);
      if (ref.origin === origin && ref.pathname !== decodedPath(url))
        return { classification: 'broken_link' as const, referrer: securityPath(ref.pathname) };
    } catch {
      /* Invalid referrers carry no diagnostic value. */
    }
  }
  return { classification: 'general_404' as const };
}
