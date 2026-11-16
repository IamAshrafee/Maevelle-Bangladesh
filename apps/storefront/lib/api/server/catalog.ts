import 'server-only';

import { cache } from 'react';

import type {
  ProductRatingSummaryDto,
  PublicReviewDto,
  PublicSizeGuideDto,
  StorefrontCategoryDto,
  StorefrontContextDto,
  StorefrontProductDto,
  StorefrontCategoryResolutionDto,
  StorefrontDiscoveryResultDto,
} from '@maevelle/contracts';

import { catalogParameters, type CatalogQuery } from '@/features/catalog/search-params';
import { requestStorefrontApi, StorefrontApiError } from '@/lib/api/server/http';

export const loadPublicStorefrontContext = cache(() =>
  requestStorefrontApi<StorefrontContextDto>('/storefront/v1/context', { cache: 'no-store' }),
);

export const loadPublicCategories = cache(() =>
  requestStorefrontApi<readonly StorefrontCategoryDto[]>('/storefront/v1/categories', {
    cache: 'no-store',
  }),
);

export const resolvePublicCategory = cache(async (path: string) => {
  const parameters = new URLSearchParams({ path });
  try {
    return await requestStorefrontApi<StorefrontCategoryResolutionDto>(
      `/storefront/v1/categories/resolve?${parameters}`,
      { cache: 'no-store' },
    );
  } catch (error) {
    if (error instanceof StorefrontApiError && error.status === 404) return null;
    throw error;
  }
});

export async function searchPublicCatalog(
  query: CatalogQuery,
  scope?: { categoryPath: string },
): Promise<StorefrontDiscoveryResultDto> {
  const parameters = catalogParameters(query);
  if (scope) parameters.set('categoryPath', scope.categoryPath);
  return requestStorefrontApi<StorefrontDiscoveryResultDto>(
    `/storefront/v1/search?${parameters}`,
    { cache: 'no-store' },
  );
}

export const loadPublicProduct = cache(
  async (handle: string): Promise<StorefrontProductDto | undefined> => {
    const context = await loadPublicStorefrontContext();
    try {
      return await requestStorefrontApi<StorefrontProductDto>(
        `/storefront/v1/products/${encodeURIComponent(handle)}?organizationId=${encodeURIComponent(context.organizationId)}&currency=${encodeURIComponent(context.currency)}`,
        { cache: 'no-store' },
      );
    } catch (error) {
      if (error instanceof StorefrontApiError && error.status === 404) return undefined;
      throw error;
    }
  },
);

export const loadPublicSizeGuide = cache(
  async (handle: string, organizationId: string): Promise<PublicSizeGuideDto | null> => {
    try {
      return await requestStorefrontApi<PublicSizeGuideDto | null>(
        `/storefront/v1/products/${encodeURIComponent(handle)}/size-guide?organizationId=${encodeURIComponent(organizationId)}`,
        {
          cache: 'force-cache',
          next: { revalidate: 300, tags: [`storefront:catalog:${organizationId}`] },
        },
      );
    } catch {
      // Fit guidance is important but optional; the purchasable product remains usable without it.
      return null;
    }
  },
);

export const loadPublicProductReviews = cache(
  async (
    productId: string,
    organizationId: string,
    pageSize = 5,
  ): Promise<
    { reviews: readonly PublicReviewDto[]; summary?: ProductRatingSummaryDto } | undefined
  > => {
    try {
      return await requestStorefrontApi<{
        reviews: readonly PublicReviewDto[];
        summary?: ProductRatingSummaryDto;
      }>(
        `/products/${encodeURIComponent(productId)}/reviews?organizationId=${encodeURIComponent(organizationId)}&pageSize=${pageSize}&sort=NEWEST`,
        { cache: 'no-store' },
      );
    } catch {
      // Reviews are an optional enhancement and must not make the product route unavailable.
      return undefined;
    }
  },
);
