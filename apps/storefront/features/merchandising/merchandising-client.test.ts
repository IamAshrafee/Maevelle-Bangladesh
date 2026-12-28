import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import type {
  PublicCollectionResolutionDto,
  PublicHomepageMerchandisingDto,
  PublicHomepageProductsDto,
} from '@maevelle/contracts';

import {
  listPublicCollections,
  loadPublicHomepageLayout,
  loadPublicHomepageSectionProducts,
  loadReconciledHomepage,
  resolvePublicCollection,
  searchAutomaticSource,
  searchPublicCollection,
} from '@/lib/api/server/merchandising';

describe('Merchandising server API adapter', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('lists public collections with pagination parameters', async () => {
    const mockData = {
      items: [
        {
          id: 'col-1',
          handle: 'summer-edits',
          name: 'Summer Edits',
          description: 'Curated summer capsule',
          position: 1,
          publication: { version: 2, publishedAt: '2026-06-01T00:00:00Z' },
        },
      ],
      pagination: { page: 2, pageSize: 12, totalItems: 13, totalPages: 2 },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: mockData }),
    } as Response);

    const result = await listPublicCollections(2, 12);
    expect(result).toEqual(mockData);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/storefront/v1/collections?page=2&pageSize=12'),
      expect.objectContaining({
        cache: 'force-cache',
        next: { revalidate: 60, tags: ['storefront:merchandising'] },
      }),
    );
  });

  it('resolves public collection and handles 404 cleanly as null', async () => {
    const resolution: PublicCollectionResolutionDto = {
      collection: {
        id: 'col-1',
        handle: 'curated-favorites',
        name: 'Curated Favorites',
        description: 'Handpicked favorites',
        position: 1,
        publication: { version: 1, publishedAt: '2026-01-01T00:00:00Z' },
      },
      redirectedFrom: 'old-favorites',
    };

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ data: resolution }),
    } as Response);

    const resolved = await resolvePublicCollection('old-favorites');
    expect(resolved).toEqual(resolution);

    // 404 returns null
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'NOT_FOUND', message: 'Not found' } }),
    } as Response);

    const missing = await resolvePublicCollection('withdrawn-collection');
    expect(missing).toBeNull();
  });

  it('searches public collection and handles 404 cleanly as null', async () => {
    const discoveryResult = {
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
      filters: {
        minimumPrice: null,
        maximumPrice: null,
        availability: [],
        availabilityCounts: { IN_STOCK: 0, OUT_OF_STOCK: 0 },
      },
      category: null,
      pagination: { totalPages: 0, nextPage: null, previousPage: null, outOfRange: false },
      applied: { query: null, sort: 'RECOMMENDED' as const },
      facets: [],
      collection: {
        collection: {
          id: 'col-1',
          handle: 'capsule',
          name: 'Capsule',
          description: null,
          position: 1,
          publication: { version: 1, publishedAt: '2026-01-01T00:00:00Z' },
        },
        redirectedFrom: null,
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ data: discoveryResult }),
    } as Response);

    const found = await searchPublicCollection('capsule', { sort: 'RECOMMENDED' });
    expect(found).toEqual(discoveryResult);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/storefront/v1/collections/capsule/products?sort=RECOMMENDED'),
      expect.anything(),
    );

    // 404 returns null
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'NOT_FOUND', message: 'Not found' } }),
    } as Response);

    const notFound = await searchPublicCollection('archived', {});
    expect(notFound).toBeNull();
  });

  it('searches automatic sources new-arrivals and sale', async () => {
    const discoveryResult = {
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
      filters: {
        minimumPrice: null,
        maximumPrice: null,
        availability: [],
        availabilityCounts: { IN_STOCK: 0, OUT_OF_STOCK: 0 },
      },
      category: null,
      pagination: { totalPages: 0, nextPage: null, previousPage: null, outOfRange: false },
      applied: { query: null, sort: 'NEWEST' as const },
      facets: [],
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: discoveryResult }),
    } as Response);

    const newArrivals = await searchAutomaticSource('new-arrivals', { sort: 'NEWEST' });
    expect(newArrivals).toEqual(discoveryResult);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/storefront/v1/merchandising/sources/new-arrivals?sort=NEWEST'),
      expect.anything(),
    );

    await searchAutomaticSource('sale', { availability: 'IN_STOCK' });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/storefront/v1/merchandising/sources/sale?availability=IN_STOCK'),
      expect.anything(),
    );
  });

  it('loads public homepage layout and section products', async () => {
    const layout: PublicHomepageMerchandisingDto = {
      fallback: false,
      publication: { version: 5, publishedAt: '2026-05-01T00:00:00Z' },
      sections: [
        {
          id: 'sec-1',
          title: 'Featured Edit',
          description: 'Special pick',
          productLimit: 8,
          source: { type: 'FEATURED' },
        },
      ],
    };

    const sectionProducts: PublicHomepageProductsDto = {
      sectionId: 'sec-1',
      publication: { version: 5, publishedAt: '2026-05-01T00:00:00Z' },
      items: [],
    };

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: layout }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: sectionProducts }),
      } as Response);

    const layoutResult = await loadPublicHomepageLayout();
    expect(layoutResult).toEqual(layout);

    const sectionResult = await loadPublicHomepageSectionProducts('sec-1');
    expect(sectionResult).toEqual(sectionProducts);

    // 404 on section returns null
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'NOT_FOUND', message: 'Not found' } }),
    } as Response);

    const withdrawn = await loadPublicHomepageSectionProducts('withdrawn-sec');
    expect(withdrawn).toBeNull();
  });

  describe('loadReconciledHomepage', () => {
    it('keeps section reads within the concurrency budget and preserves configured order', async () => {
      const publication = { version: 1, publishedAt: '2026-05-01T00:00:00Z' };
      const sections = Array.from({ length: 12 }, (_, index) => ({
        id: `sec-${index}`,
        title: `Section ${index}`,
        description: null,
        productLimit: 24,
        source: { type: 'FEATURED' as const },
      }));
      let active = 0;
      let peak = 0;
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const sectionId = /\/sections\/([^/]+)\/products$/.exec(String(input))?.[1];
        if (!sectionId) {
          return Response.json({ data: { fallback: false, publication, sections } });
        }

        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, sectionId === 'sec-0' ? 10 : 0));
        active -= 1;
        return Response.json({ data: { sectionId, publication, items: [] } });
      });

      const result = await loadReconciledHomepage();
      expect(peak).toBe(3);
      expect(result.sections.map(({ section }) => section)).toEqual(sections);
      expect(globalThis.fetch).toHaveBeenCalledTimes(13);
    });

    it('handles explicit fallback layout', async () => {
      const fallbackLayout: PublicHomepageMerchandisingDto = {
        fallback: true,
        publication: null,
        sections: [
          {
            id: 'fallback-sec',
            title: 'New Arrivals',
            description: null,
            productLimit: 8,
            source: { type: 'AUTOMATIC', source: 'NEW_ARRIVALS' },
          },
        ],
      };

      const fallbackProducts: PublicHomepageProductsDto = {
        sectionId: 'fallback-sec',
        publication: null,
        items: [
          {
            id: 'prod-1',
            handle: 'silk-scarf',
            title: 'Silk Scarf',
            description: 'Pure silk',
            minimumPrice: '1500.00',
            currency: 'BDT',
            available: true,
            rank: 1,
            primaryMediaAssetId: null,
            secondaryMediaAssetId: null,
            averageRating: null,
            reviewCount: 0,
            representative: { variantId: 'v-1', optionValueIds: [] },
            pricing: {
              amount: '1500.00',
              compareAtAmount: null,
              rangeMinimum: '1500.00',
              rangeMaximum: '1500.00',
              currency: 'BDT',
              onSale: false,
            },
          },
        ],
      };

      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: fallbackLayout }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: fallbackProducts }),
        } as Response);

      const reconciled = await loadReconciledHomepage();
      expect(reconciled.fallback).toBe(true);
      expect(reconciled.sections).toHaveLength(1);
      expect(reconciled.sections[0]?.section.id).toBe('fallback-sec');
      expect(reconciled.sections[0]?.products).toEqual(fallbackProducts.items);
    });

    it('handles published empty layout without returning fallback', async () => {
      const emptyLayout: PublicHomepageMerchandisingDto = {
        fallback: false,
        publication: { version: 3, publishedAt: '2026-03-01T00:00:00Z' },
        sections: [],
      };

      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: emptyLayout }),
      } as Response);

      const reconciled = await loadReconciledHomepage();
      expect(reconciled.fallback).toBe(false);
      expect(reconciled.publication?.version).toBe(3);
      expect(reconciled.sections).toEqual([]);
    });

    it('safely omits withdrawn sections (HTTP 404) without failing the whole layout', async () => {
      const layout: PublicHomepageMerchandisingDto = {
        fallback: false,
        publication: { version: 4, publishedAt: '2026-04-01T00:00:00Z' },
        sections: [
          {
            id: 'sec-live',
            title: 'Live Section',
            description: null,
            productLimit: 4,
            source: { type: 'FEATURED' },
          },
          {
            id: 'sec-withdrawn',
            title: 'Withdrawn Section',
            description: null,
            productLimit: 4,
            source: { type: 'COLLECTION', collectionId: 'withdrawn-col' },
          },
        ],
      };

      const liveProducts: PublicHomepageProductsDto = {
        sectionId: 'sec-live',
        publication: { version: 4, publishedAt: '2026-04-01T00:00:00Z' },
        items: [],
      };

      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: layout }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: liveProducts }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          json: async () => ({ error: { code: 'NOT_FOUND', message: 'Withdrawn' } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: { ...layout, sections: [layout.sections[0]] } }),
        } as Response);

      const reconciled = await loadReconciledHomepage();
      expect(reconciled.fallback).toBe(false);
      expect(reconciled.sections).toHaveLength(1);
      expect(reconciled.sections[0]?.section.id).toBe('sec-live');
    });

    it('reconciles when publication revision mismatch occurs concurrently', async () => {
      // First attempt: layout version is 10, but section returns version 11
      const layoutV10: PublicHomepageMerchandisingDto = {
        fallback: false,
        publication: { version: 10, publishedAt: '2026-10-01T00:00:00Z' },
        sections: [
          {
            id: 'sec-1',
            title: 'Section 1',
            description: null,
            productLimit: 4,
            source: { type: 'FEATURED' },
          },
        ],
      };

      const sectionV11: PublicHomepageProductsDto = {
        sectionId: 'sec-1',
        publication: { version: 11, publishedAt: '2026-10-01T01:00:00Z' },
        items: [],
      };

      // Second attempt: the fresh layout matches the section response already fetched.
      const layoutV11: PublicHomepageMerchandisingDto = {
        fallback: false,
        publication: { version: 11, publishedAt: '2026-10-01T01:00:00Z' },
        sections: [
          {
            id: 'sec-1',
            title: 'Section 1 Updated',
            description: null,
            productLimit: 4,
            source: { type: 'FEATURED' },
          },
        ],
      };

      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: layoutV10 }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: sectionV11 }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: layoutV11 }),
        } as Response);

      const reconciled = await loadReconciledHomepage();
      expect(reconciled.fallback).toBe(false);
      expect(reconciled.publication?.version).toBe(11);
      expect(reconciled.sections[0]?.section.title).toBe('Section 1 Updated');
      expect(globalThis.fetch).toHaveBeenCalledTimes(3);

      const sectionV13 = {
        ...sectionV11,
        publication: { version: 13, publishedAt: '2026-10-01T03:00:00Z' },
      };
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ data: layoutV10 }))
        .mockResolvedValueOnce(Response.json({ data: sectionV11 }))
        .mockResolvedValueOnce(
          Response.json({
            data: { ...layoutV11, publication: { ...sectionV11.publication, version: 12 } },
          }),
        )
        .mockResolvedValueOnce(Response.json({ data: sectionV13 }));

      await expect(loadReconciledHomepage()).rejects.toThrow('Homepage publication changed');
      expect(globalThis.fetch).toHaveBeenCalledTimes(4);
    });
  });
});
