'use client';

import type { PublicProductReviewsResponseDto } from '@maevelle/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';

import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import {
  isDefaultPublicReviewFilter,
  publicReviewPageSize,
  publicReviewsPath,
  type PublicReviewFilters,
  type PublicReviewSeed,
} from './public-reviews';

export function usePublicReviews(
  organizationId: string,
  productId: string,
  filters: PublicReviewFilters,
  seed: PublicReviewSeed | undefined,
) {
  const initial = isDefaultPublicReviewFilter(filters) ? seed : undefined;

  return useInfiniteQuery({
    queryKey: [
      'storefront',
      'public',
      organizationId,
      'reviews',
      productId,
      publicReviewPageSize,
      filters,
    ],
    initialPageParam: 1,
    ...(initial
      ? {
          initialData: { pages: [initial.page], pageParams: [1] },
          initialDataUpdatedAt: initial.updatedAt,
        }
      : {}),
    queryFn: ({ pageParam, signal }) =>
      requestWithDeadline<PublicProductReviewsResponseDto>(
        `/api${publicReviewsPath(organizationId, productId, filters, pageParam)}`,
        { signal, credentials: 'omit', cache: 'no-store' },
      ),
    getNextPageParam: ({ pagination }) =>
      pagination.page < pagination.totalPages ? pagination.page + 1 : undefined,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: (attempt, error) =>
      attempt === 0 &&
      (error instanceof TypeError ||
        (error instanceof StorefrontClientApiError && [502, 503, 504].includes(error.status))),
  });
}
