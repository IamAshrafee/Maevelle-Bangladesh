import { BlockList, isIP } from 'node:net';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { documentNonceHeader, documentScriptPolicy } from '@maevelle/contracts';
import { securityIngress } from '@/lib/security/ingress';

let rules: { list: BlockList; expires: number }[] = [];
let nextRefresh = 0;
let blockedWindow = 0;
let blockedReports = 0;

async function refreshRules(ingress: NonNullable<ReturnType<typeof securityIngress>>) {
  try {
    const response = await fetch(ingress.origin + '/internal/security/blocks', {
      headers: { authorization: ingress.authorization },
      cache: 'no-store',
      signal: AbortSignal.timeout(900),
      redirect: 'error',
    });
    if (!response.ok) return;
    const blocks = (await response.json()) as {
      address: string;
      bits: number;
      expiresAt: string | null;
    }[];
    rules = blocks.slice(0, 2000).map((block) => {
      const list = new BlockList();
      list.addSubnet(block.address, block.bits, isIP(block.address) === 4 ? 'ipv4' : 'ipv6');
      return { list, expires: block.expiresAt ? Date.parse(block.expiresAt) : Infinity };
    });
  } catch {
    // Preserve usable cached limits while the internal reader recovers.
  }
}

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const ingress = securityIngress();
  const now = Date.now();
  if (ingress && now >= nextRefresh) {
    nextRefresh = now + 5000;
    event.waitUntil(refreshRules(ingress));
  }
  // The private listener is reachable only through Caddy, which overwrites this header.
  const ip = request.headers.get('x-maevelle-client-ip') ?? '';
  const version = isIP(ip);
  const rule = version
    ? rules.find(
        ({ list, expires }) => expires > now && list.check(ip, version === 4 ? 'ipv4' : 'ipv6'),
      )
    : undefined;
  if (ingress && rule) {
    if (now >= blockedWindow) {
      blockedWindow = now + 60_000;
      blockedReports = 0;
    }
    if (++blockedReports <= 120)
      event.waitUntil(
        fetch(ingress.origin + '/internal/security/blocked', {
          method: 'POST',
          signal: AbortSignal.timeout(900),
          redirect: 'error',
          headers: { authorization: ingress.authorization, 'content-type': 'application/json' },
          body: JSON.stringify({ ip }),
        }).then(
          () => undefined,
          () => undefined,
        ),
      );
    const headers = new Headers({
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    });
    if (Number.isFinite(rule.expires))
      headers.set('retry-after', String(Math.ceil((rule.expires - now) / 1000)));
    return new NextResponse('This request is restricted.', {
      status: 403,
      headers,
    });
  }
  const headers = new Headers(request.headers);
  headers.set('x-maevelle-page-path', request.nextUrl.pathname.slice(0, 512));
  headers.delete(documentNonceHeader);
  headers.delete('content-security-policy');
  if (process.env.NODE_ENV !== 'production') return NextResponse.next({ request: { headers } });
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const scriptPolicy = documentScriptPolicy(nonce, true);
  headers.set(documentNonceHeader, nonce);
  headers.set('content-security-policy', scriptPolicy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(
    process.env.MAEVELLE_ENFORCE_SCRIPT_CSP === 'true'
      ? 'Content-Security-Policy'
      : 'Content-Security-Policy-Report-Only',
    scriptPolicy,
  );
  return response;
}

export const config = {
  matcher: ['/((?!api/|admin/|_next/|favicon.ico|robots.txt|sitemap.xml).*)'],
};
