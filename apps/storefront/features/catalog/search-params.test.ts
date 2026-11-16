import { describe, expect, it } from 'vitest';

import { catalogHref, parseCatalogSearchParams } from './search-params.js';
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

  it('uses distinct canonical pages and keeps filter combinations out of the index', () => {
    const metadata = (query: Parameters<typeof listingMetadata>[4]) =>
      listingMetadata('SHOP', '/shop', 'Shop All', 'Browse products.', query);
    expect(metadata({ page: 3 })).toMatchObject({
      alternates: { canonical: '/shop?page=3' },
      robots: { index: true },
    });
    expect(metadata({ sort: 'PRICE_ASC', facet: ['color=pink'] })).toMatchObject({
      alternates: { canonical: '/shop' },
      robots: { index: false, follow: true },
    });
  });
});
