import type { FastifyRequest } from 'fastify';
import { hmacSha256, TokenBuckets } from '@maevelle/security';

const buckets = new TokenBuckets();
const sensitiveBuckets = new TokenBuckets(8_000);

export class FixedTrafficWindows {
  private readonly entries = new Map<string, { count: number; until: number }>();
  constructor(private readonly capacity = 10_000) {}

  consume(key: string, maximum: number, seconds: number) {
    const now = Date.now();
    const previous = this.entries.get(key);
    const window =
      previous && previous.until > now ? previous : { count: 0, until: now + seconds * 1000 };
    if (window.count >= maximum) return Math.ceil((window.until - now) / 1000);
    this.entries.delete(key);
    if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, { count: window.count + 1, until: window.until });
    return 0;
  }
}

const deliverySearchWindows = new FixedTrafficWindows();
const cartCreationWindows = new FixedTrafficWindows();

export function cartCreationQuota(organization: string, ip: string) {
  return cartCreationWindows.consume(organization + ':' + ip, 20, 60) ? 60 : 0;
}

export function checkoutDeliverySearchQuota(organization: string, ip: string) {
  return deliverySearchWindows.consume(organization + ':' + ip, 120, 60) ? 60 : 0;
}

export function trafficQuota(key: string, maximum: number, seconds = 60) {
  return buckets.consume(key, maximum, seconds);
}

export function accountQuota(
  secret: string,
  path: string,
  account: string,
  maximum: number,
  seconds: number,
) {
  return sensitiveBuckets.consume(hmacSha256(secret, path + ':' + account), maximum, seconds);
}

export function formTrap(body: Record<string, unknown>): boolean {
  const value = body.maevelleFax;
  delete body.maevelleFax;
  return typeof value === 'string' && Boolean(value.trim());
}

export function requestBodyRecord(request: FastifyRequest): Record<string, unknown> | undefined {
  const body = request.body;
  return body && typeof body === 'object' && !Array.isArray(body) && !Buffer.isBuffer(body)
    ? (body as Record<string, unknown>)
    : undefined;
}
