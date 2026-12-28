import { headers } from 'next/headers';
import { after } from 'next/server';
import { securityIngress } from './ingress';

let windowEnds = 0;
let reports = 0;

export async function reportMissingPage() {
  const ingress = securityIngress();
  if (!ingress) return;
  const request = await headers();
  const path = request.get('x-maevelle-page-path');
  if (!path || request.has('next-router-prefetch') || request.get('purpose') === 'prefetch') return;
  const now = Date.now();
  if (now > windowEnds) {
    windowEnds = now + 60_000;
    reports = 0;
  }
  if (++reports > 280) return;
  const ip = request.get('x-maevelle-client-ip')?.slice(0, 64);
  const referrer = request.get('referer')?.slice(0, 2048);
  after(async () => {
    await fetch(ingress.origin + '/internal/security/missing', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(1200),
      headers: { authorization: ingress.authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ path, ip, referrer }),
    }).catch(() => undefined);
  });
}
