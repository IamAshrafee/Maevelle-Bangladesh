import type { MetadataRoute } from 'next';
import { storefrontDiscoveryLimits } from '@maevelle/contracts';

import { loadPublicCategories, searchPublicCatalog } from '@/lib/api/server/catalog';
import { listPublicCollections } from '@/lib/api/server/merchandising';
import { absoluteStorefrontUrl } from '@/lib/seo/url';

export const dynamic = 'force-dynamic';

type SitemapResource = { readonly id: string; readonly handle: string };
type SitemapPage = {
  readonly items: readonly SitemapResource[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
};

async function loadCanonicalHandles(
  resource: 'collection' | 'product',
  readPage: (page: number, pageSize: number) => Promise<SitemapPage>,
): Promise<Set<string>> {
  const { pageSize, page: maxPage } = storefrontDiscoveryLimits;
  const handles = new Set<string>();
  const ids = new Set<string>();
  let totalItems = 0;
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page += 1) {
    const result = await readPage(page, pageSize);
    if (page === 1) {
      totalItems = result.totalItems;
      totalPages = Math.ceil(totalItems / pageSize);
      if (!Number.isSafeInteger(totalItems) || totalItems < 0 || totalPages > maxPage) {
        throw new Error(`Public ${resource} count exceeds the supported sitemap pagination range.`);
      }
    }

    // Each page has its own API snapshot. Reject a visibly shifted traversal.
    const expectedItems = Math.min(pageSize, totalItems - (page - 1) * pageSize);
    if (
      result.page !== page ||
      result.pageSize !== pageSize ||
      result.totalItems !== totalItems ||
      result.totalPages !== totalPages ||
      result.items.length !== expectedItems
    ) {
      throw new Error(`Public ${resource} pagination changed during sitemap generation.`);
    }

    for (const { id, handle } of result.items) {
      if (ids.has(id) || handles.has(handle)) {
        throw new Error(`Public ${resource} pagination repeated an ID or canonical handle.`);
      }
      ids.add(id);
      handles.add(handle);
    }
  }
  return handles;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = [
    '/shop',
    '/categories',
    '/collections',
    '/new-arrivals',
    '/sale',
    '/contact',
    '/policies/shipping',
    '/policies/returns',
    '/policies/privacy',
    '/policies/terms',
  ].map((path) => ({
    url: absoluteStorefrontUrl(path),
    changeFrequency: 'weekly',
    priority: path === '/shop' ? 1 : 0.4,
  }));

  const [categories, collectionHandles, productHandles] = await Promise.all([
    loadPublicCategories().catch(() => []),
    loadCanonicalHandles('collection', async (page, pageSize) => {
      const { items, pagination } = await listPublicCollections(page, pageSize);
      return { items, ...pagination };
    }),
    loadCanonicalHandles('product', async (page, pageSize) => {
      // Unfiltered discovery shares the PDP publication predicate. NEWEST avoids ranking
      // by stock and pricing, and the backend breaks ties by the product UUID.
      const result = await searchPublicCatalog({ sort: 'NEWEST', page, pageSize });
      return {
        items: result.items,
        page: result.page,
        pageSize: result.pageSize,
        totalItems: result.total,
        totalPages: result.pagination.totalPages,
      };
    }),
  ]);

  const categoryEntries: MetadataRoute.Sitemap = categories.map((category) => ({
    url: absoluteStorefrontUrl(`/categories/${category.path}`),
    changeFrequency: 'weekly',
    priority: 0.6,
  }));

  const collectionEntries = Array.from(collectionHandles, (handle) => ({
    url: absoluteStorefrontUrl(`/collections/${encodeURIComponent(handle)}`),
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));
  const productEntries = Array.from(productHandles, (handle) => ({
    url: absoluteStorefrontUrl(`/products/${encodeURIComponent(handle)}`),
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));

  const entries = [...staticEntries, ...categoryEntries, ...collectionEntries, ...productEntries];
  if (entries.length > 50_000) throw new Error('Storefront sitemap requires partitioning.');
  return entries;
}
