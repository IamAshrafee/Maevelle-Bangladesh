import type {
  MerchandisingPreviewDto,
  ShopRankingComparisonDto,
  StorefrontDiscoveryResultDto,
} from '@maevelle/contracts';
import { CatalogDomainError } from '../catalog.js';
import { searchStorefront } from '../storefront-discovery.js';
import { getMerchandisingCollection } from './collections.js';
import { getHomepageMerchandising, homepageSectionIssues } from './homepage.js';
import { searchHomepageSource } from './public.js';
import { getFeaturedRanking } from './rankings.js';
import { merchandisingRead, productIssues, type MerchandisingDb } from './shared.js';

type PreviewPage = { page?: number; pageSize?: number };

export function previewCollection(
  db: MerchandisingDb,
  organizationId: string,
  id: string,
  page: PreviewPage,
) {
  return merchandisingRead(db, async (tx): Promise<MerchandisingPreviewDto> => {
    const { version, publication, items, membershipPagination } = await getMerchandisingCollection(
      tx,
      organizationId,
      id,
    );
    if (membershipPagination.totalPages > 1) {
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'Trim the collection to the product limit before previewing.',
        {
          field: 'productIds',
          limit: membershipPagination.pageSize,
        },
      );
    }
    const ids = items.map(({ productId }) => productId);
    return {
      version,
      publication,
      issues: await productIssues(tx, organizationId, ids),
      products: await searchStorefront(tx, { organizationId, orderedProductIds: ids, ...page }),
    };
  });
}

function shopPreviewItems({ items }: StorefrontDiscoveryResultDto) {
  return items.map(({ id, title, primaryMediaAssetId, pricing, available }) => ({
    id,
    title,
    primaryMediaAssetId,
    pricing,
    available,
  }));
}

export function compareShopRanking(
  db: MerchandisingDb,
  organizationId: string,
): Promise<ShopRankingComparisonDto> {
  return merchandisingRead(db, async (tx) => {
    const { version, publication, productIds } = await getFeaturedRanking(tx, {
      organizationId,
      categoryId: null,
    });
    const live = await searchStorefront(tx, { organizationId, sort: 'RECOMMENDED' });
    const draft = await searchStorefront(tx, {
      organizationId,
      sort: 'RECOMMENDED',
      featuredProductIds: productIds,
    });
    return {
      version,
      publication,
      issues: await productIssues(tx, organizationId, productIds),
      live: shopPreviewItems(live),
      draft: shopPreviewItems(draft),
    };
  });
}

export function previewRanking(
  db: MerchandisingDb,
  organizationId: string,
  categoryId: string | null,
  page: PreviewPage,
) {
  return merchandisingRead(db, async (tx): Promise<MerchandisingPreviewDto> => {
    const { version, publication, productIds } = await getFeaturedRanking(tx, {
      organizationId,
      categoryId,
    });
    return {
      version,
      publication,
      issues: await productIssues(tx, organizationId, productIds, categoryId),
      products: await searchStorefront(tx, {
        organizationId,
        orderedProductIds: productIds,
        ...(categoryId ? { categoryId } : {}),
        ...page,
      }),
    };
  });
}

export function previewHomepageSection(
  db: MerchandisingDb,
  organizationId: string,
  sectionId: string,
) {
  return merchandisingRead(db, async (tx): Promise<MerchandisingPreviewDto> => {
    const { version, publication, sections } = await getHomepageMerchandising(tx, organizationId);
    const section = sections.find(({ id }) => id === sectionId);
    if (!section) throw new CatalogDomainError('NOT_FOUND', 'Homepage section was not found.');
    return {
      version,
      publication,
      sectionId,
      issues: await homepageSectionIssues(tx, organizationId, [section]),
      products: await searchHomepageSource(tx, organizationId, section),
    };
  });
}
