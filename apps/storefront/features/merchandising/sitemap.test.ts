import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storefrontDiscoveryLimits, type PublicCollectionDto } from '@maevelle/contracts';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/api/server/catalog', () => ({
  loadPublicCategories: vi.fn().mockResolvedValue([{ path: 'jewelry' }]),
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

describe('Storefront sitemap generation', () => {
  beforeEach(() => listCollections.mockReset());

  it('reads every public page within API limits and retains existing destinations', async () => {
    listCollections.mockImplementation(async (page = 1) => publicPage(page));
    const paths = (await sitemap()).map(({ url }) => new URL(url).pathname);

    expect(listCollections.mock.calls).toEqual([[1, pageSize], [2, pageSize], [3, pageSize]]);
    expect(paths.filter((path) => path.startsWith('/collections/'))).toEqual(
      collections.map(({ handle }) => `/collections/${handle}`),
    );
    expect(paths).toEqual(
      expect.arrayContaining(['/shop', '/collections', '/new-arrivals', '/sale', '/categories/jewelry']),
    );
  });

  it('fails generation when a later public page fails instead of publishing partial XML', async () => {
    const upstreamError = new Error('Collections upstream unavailable');
    listCollections.mockResolvedValueOnce(publicPage(1)).mockRejectedValueOnce(upstreamError);

    await expect(sitemap()).rejects.toBe(upstreamError);
    expect(listCollections.mock.calls).toEqual([[1, pageSize], [2, pageSize]]);
  });
});
