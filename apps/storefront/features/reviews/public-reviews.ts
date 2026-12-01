import type { PublicProductReviewsResponseDto } from '@maevelle/contracts';

export interface PublicReviewFilters {
  readonly rating: number | null;
  readonly withMedia: boolean;
  readonly verifiedOnly: boolean;
  readonly sort: 'NEWEST' | 'RATING_DESC' | 'RATING_ASC' | 'WITH_PHOTOS';
}

export const defaultPublicReviewFilters: PublicReviewFilters = {
  rating: null,
  withMedia: false,
  verifiedOnly: false,
  sort: 'NEWEST',
};

export const publicReviewPageSize = 5;

export interface PublicReviewSeed {
  readonly page: PublicProductReviewsResponseDto;
  readonly updatedAt: number;
}

export function isDefaultPublicReviewFilter(filters: PublicReviewFilters) {
  return (
    filters.rating === null &&
    !filters.withMedia &&
    !filters.verifiedOnly &&
    filters.sort === 'NEWEST'
  );
}

export function publicReviewsPath(
  organizationId: string,
  productId: string,
  filters: PublicReviewFilters,
  page: number,
) {
  const query = new URLSearchParams({
    organizationId,
    page: String(page),
    pageSize: String(publicReviewPageSize),
    sort: filters.sort,
  });
  if (filters.rating !== null) query.set('rating', String(filters.rating));
  if (filters.withMedia) query.set('withMedia', 'true');
  if (filters.verifiedOnly) query.set('verifiedOnly', 'true');
  return `/products/${encodeURIComponent(productId)}/reviews?${query}`;
}
