import { describe, expect, it } from 'vitest';

import {
  catalogHref,
  categoryHref,
  clearCatalogFilters,
  hasCatalogFilters,
  parseCatalogSearchParams,
} from './search-params.js';
import { listingMetadata } from './listing-metadata.js';

describe('catalog search parameters', () => {
  it('keeps only bounded, supported public filters', () => {
    expect(
      parseCatalogSearchParams({
        q: '  dress  ',
        minimumPrice: '-2',
        maximumPrice: '2500.00',
        availability: 'IN_STOCK',
        sort: 'PRICE_ASC',
        page: '3',
        ignored: 'value',
      }),
    ).toEqual({
      query: 'dress',
      maximumPrice: '2500.00',
      availability: 'IN_STOCK',
      sort: 'PRICE_ASC',
      page: 3,
    });
  });

  it('builds stable URLs without marketing or unknown parameters', () => {
    expect(
      catalogHref('/search', { query: 'bag', sort: 'NEWEST', page: 4 }, { page: undefined }),
    ).toBe('/search?q=bag&sort=NEWEST');
  });

  it('omits page parameter on page 1 for canonical cleanliness', () => {
    expect(parseCatalogSearchParams({ page: '1' })).toEqual({});
    expect(catalogHref('/shop', { page: 1 })).toBe('/shop');
    expect(catalogHref('/shop', { page: 2 })).toBe('/shop?page=2');
  });

  it('preserves repeated facets and clips invalid URL state to the API contract', () => {
    const query = parseCatalogSearchParams({
      facet: ['option:size=m', 'attribute:material=কটন', 'option:size=m', 'hidden=yes'],
      minimumPrice: '200',
      maximumPrice: '100',
      page: '501',
      pageSize: '49',
      sort: 'RECOMMENDED',
    });
    const href = new URL(catalogHref('/shop', query), 'https://storefront.test');
    expect(query).toEqual({
      sort: 'RECOMMENDED',
      facet: ['attribute:material=কটন', 'option:size=m'],
    });
    expect(href.searchParams.getAll('facet')).toEqual(query.facet);
  });

  it('drops contradictory inverted price ranges to protect backend integrity', () => {
    expect(
      parseCatalogSearchParams({
        minimumPrice: '500.00',
        maximumPrice: '100.00',
      }),
    ).toEqual({});
  });

  it('clears active filters while preserving query, sort, and page size', () => {
    const query = parseCatalogSearchParams({
      q: 'scarf',
      sort: 'NEWEST',
      pageSize: '12',
      minimumPrice: '500',
      maximumPrice: '2000',
      availability: 'IN_STOCK',
      facet: ['option:size=m'],
      page: '3',
    });
    expect(hasCatalogFilters(query)).toBe(true);

    const cleared = clearCatalogFilters(query);
    expect(cleared).toEqual({
      query: 'scarf',
      sort: 'NEWEST',
      pageSize: 12,
    });
    expect(hasCatalogFilters(cleared)).toBe(false);
  });

  it('omits route default sort and pageSize for clean canonical URLs', () => {
    expect(catalogHref('/shop', { sort: 'RECOMMENDED', pageSize: 24, page: 1 })).toBe('/shop');
    expect(catalogHref('/categories/scarves', { sort: 'NEWEST', pageSize: 24 })).toBe(
      '/categories/scarves',
    );
    expect(catalogHref('/new-arrivals', { sort: 'NEWEST' })).toBe('/new-arrivals');
    expect(catalogHref('/search', { query: 'silk', sort: 'RELEVANCE' })).toBe('/search?q=silk');
    expect(catalogHref('/shop', { sort: 'PRICE_ASC', pageSize: 12 })).toBe(
      '/shop?sort=PRICE_ASC&pageSize=12',
    );
  });

  it('deduplicates and deterministically sorts facet selections', () => {
    expect(
      catalogHref('/shop', { facet: ['option:size=l', 'color=ivory', 'option:size=l'] }),
    ).toBe('/shop?facet=color%3Divory&facet=option%3Asize%3Dl');
  });

  it('correctly constructs encoded category hrefs', () => {
    expect(categoryHref('clothing/bottoms/skirts')).toBe('/categories/clothing/bottoms/skirts');
    expect(categoryHref('fine-jewelry/pearls & beads')).toBe(
      '/categories/fine-jewelry/pearls%20%26%20beads',
    );
  });

  it('uses distinct canonical pages and keeps filter combinations out of the index', () => {
    const metadata = (query: Parameters<typeof listingMetadata>[4]) =>
      listingMetadata('SHOP', '/shop', 'All Pieces', 'Browse products.', query);
    expect(metadata({ page: 3 })).toMatchObject({
      alternates: { canonical: '/shop?page=3' },
      robots: { index: true },
    });
    expect(metadata({ sort: 'PRICE_ASC', facet: ['color=pink'] })).toMatchObject({
      alternates: { canonical: '/shop' },
      robots: { index: false, follow: true },
    });
  });

  it('generates correct metadata for collection, new arrivals, and sale destinations', () => {
    const collectionMeta = listingMetadata(
      'COLLECTION',
      '/collections/pearl-jewelry',
      'Pearl Jewelry Collection',
      'Discover fine pearls.',
      { page: 2 },
    );
    expect(collectionMeta).toMatchObject({
      title: 'Pearl Jewelry Collection',
      alternates: { canonical: '/collections/pearl-jewelry?page=2' },
      robots: { index: true, follow: true },
    });

    const newArrivalsMeta = listingMetadata(
      'NEW_ARRIVALS',
      '/new-arrivals',
      'New Arrivals',
      'Verified new items.',
      { sort: 'NEWEST' },
    );
    expect(newArrivalsMeta).toMatchObject({
      alternates: { canonical: '/new-arrivals' },
      robots: { index: true, follow: true },
    });

    const saleFilteredMeta = listingMetadata('SALE', '/sale', 'Sale', 'Seasonal discounts.', {
      availability: 'IN_STOCK',
    });
    expect(saleFilteredMeta).toMatchObject({
      alternates: { canonical: '/sale' },
      robots: { index: false, follow: true },
    });
  });
});
