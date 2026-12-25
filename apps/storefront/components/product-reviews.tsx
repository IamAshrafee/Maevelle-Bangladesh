'use client';

import { useState } from 'react';
import type { ProductRatingSummaryDto, PublicReviewDto } from '@maevelle/contracts';

import { DelayedFallback } from '@/components/ui/delayed-loading';
import {
  defaultPublicReviewFilters,
  type PublicReviewFilters,
  type PublicReviewSeed,
} from '@/features/reviews/public-reviews';
import { usePublicReviews } from '@/features/reviews/use-public-reviews';
import { ProductRatingSummary } from './reviews/product-rating-summary';
import { ReviewFilters } from './reviews/review-filters';
import { ReviewCard } from './reviews/review-card';
import { ReviewMediaLightbox } from './reviews/review-media-lightbox';
import { ReviewEligibilityCta } from './reviews/review-eligibility-cta';

interface ProductReviewsProps {
  readonly productId: string;
  readonly organizationId: string;
  readonly seed?: PublicReviewSeed | undefined;
  readonly fallbackSummary?: ProductRatingSummaryDto | null | undefined;
}

export function ProductReviews({
  productId,
  organizationId,
  seed,
  fallbackSummary,
}: ProductReviewsProps) {
  const [filters, setFilters] = useState(defaultPublicReviewFilters);
  const [lightbox, setLightbox] = useState<{ index: number; review: PublicReviewDto } | null>(null);
  const query = usePublicReviews(organizationId, productId, filters, seed);
  const lastPage = query.data?.pages.at(-1);
  // Numbered pages can overlap when a review is published while a shopper is paging.
  const reviews = Array.from(
    new Map(
      query.data?.pages.flatMap((page) => page.reviews.map((review) => [review.id, review])),
    ).values(),
  );
  const summary = lastPage ? lastPage.summary : (seed?.page.summary ?? fallbackSummary);
  const hasActiveFilters = filters.rating !== null || filters.withMedia || filters.verifiedOnly;
  const loading = query.isPending && query.fetchStatus !== 'paused';
  const unavailable = !query.data && query.fetchStatus === 'paused';

  function updateFilters(change: Partial<PublicReviewFilters>) {
    setFilters((current) => ({ ...current, ...change }));
  }

  return (
    <>
      {/* Retain links to the former mobile review section. */}
      <span id="reviews-mobile" aria-hidden="true" />
      <section
        id="reviews"
        className="scroll-mt-32 bg-surface px-4 pt-8 pb-32 sm:px-6 lg:pt-16 lg:pb-16"
        aria-labelledby="product-reviews-heading"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-3 lg:gap-8 lg:border-t lg:border-border lg:pt-12">
          <h2
            id="product-reviews-heading"
            className="text-headline-md font-semibold lg:text-center lg:text-headline-lg"
          >
            Customer Reviews
          </h2>
          <ReviewEligibilityCta productId={productId} organizationId={organizationId} />

          {(!loading && !unavailable && !query.isLoadingError) || summary ? (
            <ProductRatingSummary
              summary={summary}
              selectedRating={filters.rating}
              onSelectRating={(rating) => updateFilters({ rating })}
            />
          ) : null}

          {summary && summary.ratingCount > 0 ? (
            <ReviewFilters
              selectedRating={filters.rating}
              onSelectRating={(rating) => updateFilters({ rating })}
              withMedia={filters.withMedia}
              onToggleWithMedia={(withMedia) => updateFilters({ withMedia })}
              verifiedOnly={filters.verifiedOnly}
              onToggleVerifiedOnly={(verifiedOnly) => updateFilters({ verifiedOnly })}
              sort={filters.sort}
              onSelectSort={(sort) => updateFilters({ sort })}
              {...(lastPage ? { totalMatching: lastPage.pagination.totalItems } : {})}
              onResetFilters={() => setFilters(defaultPublicReviewFilters)}
            />
          ) : null}

          {query.isLoadingError || query.isRefetchError || unavailable ? (
            <div className="reviews-error-notice" role="alert">
              <p>
                {unavailable
                  ? 'Connect to the internet to load reviews.'
                  : 'Reviews could not be loaded.'}
              </p>
              <button
                type="button"
                className="reviews-retry-btn"
                disabled={query.isFetching || unavailable}
                onClick={() => void query.refetch()}
              >
                Try again
              </button>
            </div>
          ) : null}

          {loading ? (
            <DelayedFallback placeholderClassName="min-h-[12rem]">
              <div className="reviews-skeleton-list" aria-label="Loading reviews" role="status">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="review-card-skeleton" aria-hidden="true">
                    <div className="skeleton-line skeleton-stars" />
                    <div className="skeleton-line skeleton-title" />
                    <div className="skeleton-line skeleton-body" />
                    <div className="skeleton-line skeleton-meta" />
                  </div>
                ))}
              </div>
            </DelayedFallback>
          ) : null}

          {reviews.length > 0 ? (
            <div className="reviews-cards-stream">
              {reviews.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  onOpenMedia={(index, selected) => setLightbox({ index, review: selected })}
                />
              ))}
            </div>
          ) : null}

          {lastPage && reviews.length === 0 && hasActiveFilters ? (
            <div className="reviews-filtered-empty">
              <p className="filtered-empty-message">No reviews match the selected filters.</p>
              <button
                type="button"
                className="clear-filters-action-btn"
                onClick={() => setFilters(defaultPublicReviewFilters)}
              >
                Clear all filters
              </button>
            </div>
          ) : null}

          {query.hasNextPage ? (
            <div className="reviews-pagination-footer">
              {query.isFetchNextPageError ? (
                <p role="alert">More reviews could not be loaded.</p>
              ) : null}
              <button
                type="button"
                disabled={query.isFetching || query.fetchStatus === 'paused'}
                className="load-more-reviews-btn"
                onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
              >
                {query.isFetchingNextPage
                  ? 'Loading more reviews…'
                  : query.isFetchNextPageError
                    ? 'Retry loading more reviews'
                    : 'Load more reviews'}
              </button>
            </div>
          ) : null}

          <ReviewMediaLightbox
            isOpen={Boolean(lightbox)}
            onClose={() => setLightbox(null)}
            activeIndex={lightbox?.index ?? 0}
            onIndexChange={(index) =>
              setLightbox((current) => (current ? { ...current, index } : null))
            }
            review={lightbox?.review ?? null}
          />
        </div>
      </section>
    </>
  );
}
