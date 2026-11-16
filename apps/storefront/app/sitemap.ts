import type { MetadataRoute } from 'next';
import { storefrontDiscoveryLimits } from '@maevelle/contracts';

import { loadPublicCategories } from '@/lib/api/server/catalog';
import { listPublicCollections } from '@/lib/api/server/merchandising';
import { absoluteStorefrontUrl } from '@/lib/seo/url';

export const dynamic = 'force-dynamic';

async function loadCollectionEntries(): Promise<MetadataRoute.Sitemap> {
  const { pageSize, page: maxPage } = storefrontDiscoveryLimits;
  const handles = new Set<string>();
  const ids = new Set<string>();
  let totalItems = 0;
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page += 1) {
    const { items, pagination } = await listPublicCollections(page, pageSize);
    if (page === 1) {
      totalItems = pagination.totalItems;
      totalPages = Math.ceil(totalItems / pageSize);
      if (!Number.isSafeInteger(totalItems) || totalItems < 0 || totalPages > maxPage) {
        throw new Error('Public collection count exceeds the supported sitemap pagination range.');
      }
    }

    // Each page has its own API snapshot. Reject a visibly shifted traversal.
    const expectedItems = Math.min(pageSize, totalItems - (page - 1) * pageSize);
    if (
      pagination.page !== page ||
      pagination.pageSize !== pageSize ||
      pagination.totalItems !== totalItems ||
      pagination.totalPages !== totalPages ||
      items.length !== expectedItems
    ) {
      throw new Error('Public collection pagination changed during sitemap generation.');
    }

    for (const { id, handle } of items) {
      if (ids.has(id) || handles.has(handle)) {
        throw new Error('Public collection pagination repeated a collection or canonical handle.');
      }
      ids.add(id);
      handles.add(handle);
    }
  }

  return Array.from(handles, (handle) => ({
    url: absoluteStorefrontUrl(`/collections/${handle}`),
    changeFrequency: 'weekly',
    priority: 0.6,
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = [
    '',
    '/shop',
    '/categories',
    '/collections',
    '/new-arrivals',
    '/sale',
    '/policies/shipping',
    '/policies/returns',
    '/policies/privacy',
    '/policies/terms',
  ].map((path) => ({
    url: absoluteStorefrontUrl(path || '/'),
    changeFrequency: 'weekly',
    priority: path ? 0.4 : 1,
  }));

  const [categories, collectionEntries] = await Promise.all([
    loadPublicCategories().catch(() => []),
    loadCollectionEntries(),
  ]);

  const categoryEntries: MetadataRoute.Sitemap = categories.map((category) => ({
    url: absoluteStorefrontUrl(`/categories/${category.path}`),
    changeFrequency: 'weekly',
    priority: 0.6,
  }));

  return [...staticEntries, ...categoryEntries, ...collectionEntries];
}
