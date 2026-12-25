import { beforeEach, describe, expect, it } from 'vitest';
import {
  appendZoomRendition,
  getAdjacentIndices,
  preloadImageUrls,
  resetPreloadCacheForTesting,
  shouldAllowSpeculativePreload,
} from './preload';

describe('media preload helpers', () => {
  beforeEach(() => {
    resetPreloadCacheForTesting();
  });

  it('respects saveData and constrained 2g/slow-2g connections', () => {
    expect(shouldAllowSpeculativePreload({ connection: { saveData: true, effectiveType: '4g' } })).toBe(
      false,
    );
    expect(shouldAllowSpeculativePreload({ connection: { effectiveType: 'slow-2g' } })).toBe(false);
    expect(shouldAllowSpeculativePreload({ connection: { effectiveType: '2g' } })).toBe(false);
    expect(shouldAllowSpeculativePreload({ connection: { effectiveType: '3g' } })).toBe(true);
    expect(shouldAllowSpeculativePreload({ connection: { effectiveType: '4g' } })).toBe(true);
    expect(shouldAllowSpeculativePreload({})).toBe(true);
  });

  it('computes clamped adjacent indices without duplicates', () => {
    expect(getAdjacentIndices(0, 1)).toEqual([]);
    expect(getAdjacentIndices(0, 4)).toEqual([1]);
    expect(getAdjacentIndices(2, 4)).toEqual([1, 3]);
    expect(getAdjacentIndices(3, 4)).toEqual([2]);
  });

  it('skips preloading under saveData and deduplicates repeated URLs', () => {
    const created: Array<{ decoding: string; src: string }> = [];
    const factory = () => {
      const img = { decoding: '', src: '' };
      created.push(img);
      return img;
    };

    expect(
      preloadImageUrls(['/api/media/public/a?rendition=pdp'], {
        navigatorOverride: { connection: { saveData: true } },
        createImage: factory,
      }),
    ).toEqual([]);
    expect(created).toHaveLength(0);

    const firstPass = preloadImageUrls(
      ['/api/media/public/a?rendition=pdp', '/api/media/public/b?rendition=pdp', '', null],
      {
        navigatorOverride: { connection: { effectiveType: '4g' } },
        createImage: factory,
      },
    );
    expect(firstPass).toEqual([
      '/api/media/public/a?rendition=pdp',
      '/api/media/public/b?rendition=pdp',
    ]);
    expect(created).toEqual([
      { decoding: 'async', src: '/api/media/public/a?rendition=pdp' },
      { decoding: 'async', src: '/api/media/public/b?rendition=pdp' },
    ]);

    // Second pass skips cached URLs
    const secondPass = preloadImageUrls(['/api/media/public/a?rendition=pdp'], {
      navigatorOverride: { connection: { effectiveType: '4g' } },
      createImage: factory,
    });
    expect(secondPass).toEqual([]);
    expect(created).toHaveLength(2);
  });

  it('safely appends or upgrades rendition=zoom only for public media URLs', () => {
    expect(appendZoomRendition('/api/media/public/abc')).toBe(
      '/api/media/public/abc?rendition=zoom',
    );
    expect(appendZoomRendition('/api/media/public/abc?v=deadbeef')).toBe(
      '/api/media/public/abc?v=deadbeef&rendition=zoom',
    );
    expect(appendZoomRendition('/api/media/public/abc?rendition=pdp&v=deadbeef')).toBe(
      '/api/media/public/abc?rendition=zoom&v=deadbeef',
    );
    expect(appendZoomRendition('https://cdn.example.com/photo.jpg')).toBe(
      'https://cdn.example.com/photo.jpg',
    );
    expect(appendZoomRendition('blob:http://localhost/123')).toBe('blob:http://localhost/123');
  });
});
