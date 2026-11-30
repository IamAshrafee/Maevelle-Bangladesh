import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storefrontDiscoveryLimits, type PublicCollectionDto } from '@maevelle/contracts';

vi.mock('server-only', () => ({}));
const { searchPublicCatalog } = vi.hoisted(() => ({ searchPublicCatalog: vi.fn() }));

vi.mock('@/lib/api/server/catalog', () => ({
  loadPublicCategories: vi.fn().mockResolvedValue([{ path: 'jewelry' }]),
  searchPublicCatalog,
}));

vi.mock('@/lib/api/server/merchandising', () => ({
  listPublicCollections: vi.fn(),
}));

import sitemap from '@/app/sitemap';
import { listPublicCollections } from '@/lib/api/server/merchandising';

const pageSize = storefrontDiscoveryLimits.pageSize;
const listCollections = vi.mocked(listPublicCollections);
const collections: PublicCollectionDto[] = Array.from({ length: 101 }, (_, index) => ({
  id: String(index),
  handle: `published-${index}`,
  name: `Collection ${index}`,
  description: null,
  position: index,
  publication: { version: 1, publishedAt: '2026-09-01T00:00:00Z' },
}));

function publicPage(page: number) {
  return {
    items: collections.slice((page - 1) * pageSize, page * pageSize),
    pagination: {
      page,
      pageSize,
      totalItems: collections.length,
      totalPages: Math.ceil(collections.length / pageSize),
    },
  };
}

function catalog(...handles: string[]) {
  searchPublicCatalog.mockImplementation(async ({ page, pageSize }) => ({
    page,
    pageSize,
    total: handles.length,
    pagination: { totalPages: Math.ceil(handles.length / pageSize) },
    items: handles.slice((page - 1) * pageSize, page * pageSize).map((handle) => ({
      id: handle,
      handle,
    })),
  }));
}

beforeEach(() => {
  listCollections.mockReset();
  searchPublicCatalog.mockReset();
  catalog();
});

describe('Storefront sitemap generation', () => {
  it('reads every public page within API limits and retains existing destinations', async () => {
    listCollections.mockImplementation(async (page = 1) => publicPage(page));
    const paths = (await sitemap()).map(({ url }) => new URL(url).pathname);

    expect(paths).not.toContain('/');
    expect(listCollections.mock.calls).toEqual([
      [1, pageSize],
      [2, pageSize],
      [3, pageSize],
    ]);
    expect(paths.filter((path) => path.startsWith('/collections/'))).toEqual(
      collections.map(({ handle }) => `/collections/${handle}`),
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        '/shop',
        '/collections',
        '/new-arrivals',
        '/sale',
        '/categories/jewelry',
      ]),
    );
  });

  it('fails generation when a later public page fails instead of publishing partial XML', async () => {
    const upstreamError = new Error('Collections upstream unavailable');
    listCollections.mockResolvedValueOnce(publicPage(1)).mockRejectedValueOnce(upstreamError);

    await expect(sitemap()).rejects.toBe(upstreamError);
    expect(listCollections.mock.calls).toEqual([
      [1, pageSize],
      [2, pageSize],
    ]);
  });
});
describe('PDP sitemap entries', () => {
  beforeEach(() => listCollections.mockImplementation(async (page = 1) => publicPage(page)));
  it('enumerates canonical PDPs across discovery pages and preserves merchandising routes', async () => {
    const handles = Array.from({ length: 49 }, (_, index) => `product-${index}`);
    catalog(...handles);
    const paths = (await sitemap()).map(({ url }) => new URL(url).pathname);
    expect(paths.filter((path) => path.startsWith('/products/'))).toEqual(
      handles.map((handle) => `/products/${handle}`),
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        '/collections/published-0',
        '/categories/jewelry',
        '/shop',
        '/new-arrivals',
        '/sale',
      ]),
    );
    expect(searchPublicCatalog.mock.calls).toEqual([
      [{ sort: 'NEWEST', page: 1, pageSize: 48 }],
      [{ sort: 'NEWEST', page: 2, pageSize: 48 }],
    ]);
  });

  it('re-reads public membership after withdrawal, including an empty catalog', async () => {
    catalog('withdrawn-next');
    expect((await sitemap()).some(({ url }) => url.endsWith('/products/withdrawn-next'))).toBe(
      true,
    );
    catalog();
    expect((await sitemap()).some(({ url }) => url.includes('/products/'))).toBe(false);
  });

  it('fails generation when the upstream product page is unavailable', async () => {
    searchPublicCatalog.mockRejectedValue(new Error('discovery unavailable'));
    await expect(sitemap()).rejects.toThrow('discovery unavailable');
  });

  it('rejects traversal beyond the API limit and visibly shifted pages', async () => {
    searchPublicCatalog.mockResolvedValueOnce({
      total: 24_001,
      pagination: { totalPages: 501 },
    });
    await expect(sitemap()).rejects.toThrow('exceeds the supported sitemap pagination range');
    const handles = Array.from({ length: 48 }, (_, index) => `product-${index}`);
    catalog(...handles, handles[0]!);
    await expect(sitemap()).rejects.toThrow('repeated an ID or canonical handle');
  });
});
