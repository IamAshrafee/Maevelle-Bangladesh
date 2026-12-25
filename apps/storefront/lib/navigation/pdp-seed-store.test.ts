import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPdpSeedsForTesting,
  extractProductHandle,
  readPdpSeed,
  seedPdpPreview,
} from './pdp-seed-store';

describe('pdp-seed-store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearPdpSeedsForTesting();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearPdpSeedsForTesting();
  });

  it('extracts decoded handles from product hrefs and ignores unrelated links', () => {
    expect(extractProductHandle('/products/jamdani-saree?variant=abc#top')).toBe('jamdani-saree');
    expect(extractProductHandle('/products/silk%20scarf')).toBe('silk scarf');
    expect(extractProductHandle('/categories/sarees')).toBeNull();
    expect(extractProductHandle('/products/a/b')).toBeNull();
    expect(extractProductHandle(null)).toBeNull();
  });

  it('stores and retrieves display-continuity seeds case-insensitively', () => {
    seedPdpPreview({
      handle: 'Jamdani-Saree',
      title: 'Handloom Jamdani Saree',
      imageUrl: '/api/media/public/m1?rendition=card',
      price: '4500.00',
      currency: 'BDT',
    });

    const seed = readPdpSeed('jamdani-saree');
    expect(seed?.title).toBe('Handloom Jamdani Saree');
    expect(seed?.imageUrl).toBe('/api/media/public/m1?rendition=card');
    expect(seed?.price).toBe('4500.00');
  });

  it('expires stale seeds after TTL', () => {
    seedPdpPreview({ handle: 'silk-stole', title: 'Silk Stole' });
    expect(readPdpSeed('silk-stole')).not.toBeNull();

    vi.advanceTimersByTime(5 * 60_000 + 1);
    expect(readPdpSeed('silk-stole')).toBeNull();
  });
});
