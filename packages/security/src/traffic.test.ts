import { describe, expect, it } from 'vitest';
import {
  classifyMissing,
  clientIp,
  isTrap,
  parseNetwork,
  protectedNetwork,
  securityPath,
  TokenBuckets,
} from './traffic.js';

describe('traffic policy', () => {
  it('accepts exactly one valid address only from the configured gateway', () => {
    expect(clientIp('192.0.2.2', '192.0.2.1', '203.0.113.8')).toBe('192.0.2.2');
    expect(clientIp('192.0.2.1', '192.0.2.1', '::ffff:cb00:7108')).toBe('203.0.113.8');
    expect(clientIp('192.0.2.1', '192.0.2.1', '203.0.113.8,192.0.2.2')).toBeUndefined();
    expect(clientIp('192.0.2.1', '192.0.2.1', ['203.0.113.8'])).toBeUndefined();
  });

  it('protects the current operator, mapped loopback and configured health addresses inside CIDRs', () => {
    expect(protectedNetwork(parseNetwork('203.0.113.1/24'), ['203.0.113.200'])).toBe(true);
    expect(protectedNetwork(parseNetwork('::ffff:127.0.0.1'), [])).toBe(true);
    expect(protectedNetwork(parseNetwork('2001:db8:12::/48'), ['2001:db8:12::7'])).toBe(true);
    expect(protectedNetwork(parseNetwork('203.0.113.0/24'), ['198.51.100.2'])).toBe(false);
    expect(parseNetwork('203.0.113.0/8')).toBeUndefined();
  });

  it('removes query churn and classifies trustworthy-looking referrers without trusting them as identity', () => {
    expect(securityPath('/account/reset/secret?marker=A')).toBe('/account/:redacted');
    expect(securityPath('/shop/missing?marker=B')).toBe('/shop/missing');
    expect(securityPath('/shop/missing?marker=C')).toBe('/shop/missing');
    expect(isTrap('/%2eenv?ignored=yes')).toBe(true);
    expect(isTrap('/admin')).toBe(false);
    expect(
      classifyMissing('/unknown.php', 'https://shop.test/products', 'https://shop.test')
        .classification,
    ).toBe('vulnerability_probe');
    expect(
      classifyMissing('/missing', 'https://external.test/shop', 'https://shop.test').classification,
    ).toBe('general_404');
    expect(
      classifyMissing('/missing', 'https://shop.test/shop?secret=1', 'https://shop.test'),
    ).toEqual({ classification: 'broken_link', referrer: '/shop' });
  });

  it('isolates principals, computes refill retry time and bounds the number of keys', () => {
    let now = 0;
    const buckets = new TokenBuckets(2, () => now);
    expect(buckets.consume('a', 2, 60)).toBe(0);
    expect(buckets.consume('a', 2, 60)).toBe(0);
    expect(buckets.consume('a', 2, 60)).toBe(30);
    expect(buckets.consume('b', 2, 60)).toBe(0);
    now = 30_000;
    expect(buckets.consume('a', 2, 60)).toBe(0);
    expect(buckets.consume('c', 2, 60)).toBe(0);
    expect(buckets.consume('b', 2, 60)).toBe(0);
  });
});
