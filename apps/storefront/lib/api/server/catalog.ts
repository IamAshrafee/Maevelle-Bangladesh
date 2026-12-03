import 'server-only';

import { cache } from 'react';

import type {
  PublicProductReviewsResponseDto,
  PublicSizeGuideDto,
  StorefrontCategoryDto,
  StorefrontContextDto,
  StorefrontProductDto,
  StorefrontCategoryResolutionDto,
  StorefrontDiscoveryResultDto,
} from '@maevelle/contracts';

import { catalogParameters, type CatalogQuery } from '@/features/catalog/search-params';
import {
  defaultPublicReviewFilters,
  publicReviewsPath,
  type PublicReviewSeed,
} from '@/features/reviews/public-reviews';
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
  return requestStorefrontApi<StorefrontDiscoveryResultDto>(`/storefront/v1/search?${parameters}`, {
    cache: 'no-store',
  });
}

export const loadPublicProduct = cache(
  async (handle: string, cartCurrency?: string): Promise<StorefrontProductDto | undefined> => {
    const context = await loadPublicStorefrontContext();
    const params = new URLSearchParams({
      organizationId: context.organizationId,
      currency: cartCurrency ?? context.currency,
    });
    if (cartCurrency) params.set('includeCartQuantity', '1');
    try {
      return await requestStorefrontApi<StorefrontProductDto>(
        `/storefront/v1/products/${encodeURIComponent(handle)}?${params}`,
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
  async (productId: string, organizationId: string): Promise<PublicReviewSeed | undefined> => {
    try {
      const page = await requestStorefrontApi<PublicProductReviewsResponseDto>(
        publicReviewsPath(organizationId, productId, defaultPublicReviewFilters, 1),
        { cache: 'no-store' },
      );
      return { page, updatedAt: Date.now() };
    } catch {
      // A review outage leaves the product available and the panel can retry independently.
      return undefined;
    }
  },
);
