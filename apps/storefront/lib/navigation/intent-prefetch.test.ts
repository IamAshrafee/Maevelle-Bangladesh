import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  prefetchRouteOnIntent,
  resetPrefetchCacheForTesting,
} from './intent-prefetch';

describe('intent-prefetch', () => {
  afterEach(() => {
    resetPrefetchCacheForTesting();
  });

  it('deduplicates repeated prefetches for the same internal route', () => {
    const prefetch = vi.fn();
    expect(prefetchRouteOnIntent({ prefetch }, '/products/jamdani-saree')).toBe(true);
    expect(prefetchRouteOnIntent({ prefetch }, '/products/jamdani-saree')).toBe(false);
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith('/products/jamdani-saree');
  });

  it('skips external URLs and fragment-only links', () => {
    const prefetch = vi.fn();
    expect(prefetchRouteOnIntent({ prefetch }, 'https://example.com')).toBe(false);
    expect(prefetchRouteOnIntent({ prefetch }, '#reviews')).toBe(false);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('opts out when Data Saver or 2g / slow-2g is active', () => {
    const prefetch = vi.fn();
    expect(
      prefetchRouteOnIntent({ prefetch }, '/shop', {
        navigatorOverride: { connection: { saveData: true } },
      }),
    ).toBe(false);
    expect(
      prefetchRouteOnIntent({ prefetch }, '/shop', {
        navigatorOverride: { connection: { effectiveType: '2g' } },
      }),
    ).toBe(false);
    expect(
      prefetchRouteOnIntent({ prefetch }, '/shop', {
        navigatorOverride: { connection: { effectiveType: 'slow-2g' } },
      }),
    ).toBe(false);
    expect(prefetch).not.toHaveBeenCalled();
  });
});
