import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PublicProductReviewsResponseDto } from '@maevelle/contracts';

import { ProductReviews } from '@/components/product-reviews';
import { StorefrontQueryProvider } from '@/lib/query/provider';
import {
  defaultPublicReviewFilters,
  publicReviewPageSize,
  publicReviewsPath,
} from './public-reviews';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

const initialReviewPage: PublicProductReviewsResponseDto = {
  reviews: Array.from({ length: publicReviewPageSize }, (_, index) => ({
    id: String(index),
    rating: 5,
    title: null,
    body: null,
    publicDisplayName: 'Fixture shopper',
    verifiedPurchase: true,
    media: [],
    merchantResponse: null,
    submittedAt: '2026-11-01T08:00:00Z',
  })),
  summary: undefined,
  pagination: { page: 1, pageSize: publicReviewPageSize, totalItems: 9, totalPages: 2 },
};

describe('public product review seed', () => {
  it('renders server-provided pagination without waiting for hydration', () => {
    const html = renderToStaticMarkup(
      <StorefrontQueryProvider>
        <ProductReviews
          productId="product"
          organizationId="store"
          seed={{ page: initialReviewPage, updatedAt: Date.now() }}
        />
      </StorefrontQueryProvider>,
    );

    expect(html).toContain('Load more reviews');
    expect(html.match(/id="reviews"/g)).toHaveLength(1);
  });

  it('uses one page size for the first and later pages and includes the active filters', () => {
    const initial = new URL(
      publicReviewsPath('store', 'product', defaultPublicReviewFilters, 1),
      'https://example.test',
    );
    const next = new URL(
      publicReviewsPath('store', 'product', { ...defaultPublicReviewFilters, rating: 4 }, 2),
      'https://example.test',
    );

    expect(next.searchParams.get('pageSize')).toBe(initial.searchParams.get('pageSize'));
    expect(next.searchParams.get('page')).toBe('2');
    expect(next.searchParams.get('rating')).toBe('4');
    expect(initial.searchParams.has('rating')).toBe(false);
  });
});
