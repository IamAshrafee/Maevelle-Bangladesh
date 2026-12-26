'use client';

import { useState } from 'react';
import type { ProductRatingSummaryDto, PublicReviewDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { Notice } from '@/components/ui/notice';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/state-panel';
import {
  defaultPublicReviewFilters,
  type PublicReviewFilters,
  type PublicReviewSeed,
} from '@/features/reviews/public-reviews';
import { usePublicReviews } from '@/features/reviews/use-public-reviews';
import { ProductRatingSummary } from './reviews/product-rating-summary';
import { ReviewCard } from './reviews/review-card';
import { ReviewEligibilityCta } from './reviews/review-eligibility-cta';
import { ReviewFilters } from './reviews/review-filters';
import { ReviewMediaLightbox } from './reviews/review-media-lightbox';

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
        aria-labelledby="product-reviews-heading"
        className="scroll-mt-32 bg-surface px-4 pt-8 pb-32 sm:px-6 lg:pt-16 lg:pb-16"
        id="reviews"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-4 lg:gap-6 lg:border-t lg:border-border-subtle lg:pt-12">
          <h2
            className="font-serif text-headline-md font-semibold text-on-surface lg:text-center lg:text-headline-lg"
            id="product-reviews-heading"
          >
            Customer Reviews
          </h2>

          <ReviewEligibilityCta organizationId={organizationId} productId={productId} />

          {(!loading && !unavailable && !query.isLoadingError) || summary ? (
            <ProductRatingSummary
              onSelectRating={(rating) => updateFilters({ rating })}
              selectedRating={filters.rating}
              summary={summary}
            />
          ) : null}

          {summary && summary.ratingCount > 0 ? (
            <ReviewFilters
              onResetFilters={() => setFilters(defaultPublicReviewFilters)}
              onSelectRating={(rating) => updateFilters({ rating })}
              onSelectSort={(sort) => updateFilters({ sort })}
              onToggleVerifiedOnly={(verifiedOnly) => updateFilters({ verifiedOnly })}
              onToggleWithMedia={(withMedia) => updateFilters({ withMedia })}
              selectedRating={filters.rating}
              sort={filters.sort}
              {...(lastPage ? { totalMatching: lastPage.pagination.totalItems } : {})}
              verifiedOnly={filters.verifiedOnly}
              withMedia={filters.withMedia}
            />
          ) : null}

          {query.isLoadingError || query.isRefetchError || unavailable ? (
            <Notice
              action={
                <Button
                  disabled={query.isFetching || unavailable}
                  onClick={() => void query.refetch()}
                  shape="pill"
                  size="sm"
                  variant="outline"
                >
                  Try again
                </Button>
              }
              variant="danger"
            >
              {unavailable
                ? 'Connect to the internet to load reviews.'
                : 'Reviews could not be loaded.'}
            </Notice>
          ) : null}

          {loading ? (
            <DelayedFallback placeholderClassName="min-h-[12rem]">
              <div aria-label="Loading reviews" className="grid gap-3" role="status">
                {[1, 2, 3].map((n) => (
                  <div
                    aria-hidden="true"
                    className="space-y-3 rounded-3xl border border-border-subtle bg-surface-container-low/60 p-5"
                    key={n}
                  >
                    <Skeleton className="h-4 w-28" variant="rounded" />
                    <Skeleton className="h-5 w-48" variant="rounded" />
                    <Skeleton className="h-4 w-full" variant="rounded" />
                    <Skeleton className="h-3 w-36" variant="rounded" />
                  </div>
                ))}
              </div>
            </DelayedFallback>
          ) : null}

          {reviews.length > 0 ? (
            <div className="grid gap-3 sm:gap-4">
              {reviews.map((review) => (
                <ReviewCard
                  key={review.id}
                  onOpenMedia={(index, selected) => setLightbox({ index, review: selected })}
                  review={review}
                />
              ))}
            </div>
          ) : null}

          {lastPage && reviews.length === 0 && hasActiveFilters ? (
            <EmptyState
              action={
                <Button
                  onClick={() => setFilters(defaultPublicReviewFilters)}
                  shape="pill"
                  size="sm"
                  variant="outline"
                >
                  Clear all filters
                </Button>
              }
              compact
              description="Try removing a star rating or media filter to see more customer feedback."
              title="No reviews match these filters"
              tone="neutral"
            />
          ) : null}

          {query.hasNextPage ? (
            <div className="flex flex-col items-center gap-2.5 pt-2">
              {query.isFetchNextPageError ? (
                <p className="m-0 text-caption font-medium text-error" role="alert">
                  More reviews could not be loaded.
                </p>
              ) : null}
              <Button
                disabled={query.isFetching || query.fetchStatus === 'paused'}
                loading={query.isFetchingNextPage}
                loadingText="Loading more reviews…"
                onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
                shape="pill"
                size="md"
                variant="outline"
              >
                {query.isFetchNextPageError ? 'Retry loading more reviews' : 'Load more reviews'}
              </Button>
            </div>
          ) : null}

          <ReviewMediaLightbox
            activeIndex={lightbox?.index ?? 0}
            isOpen={Boolean(lightbox)}
            onClose={() => setLightbox(null)}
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
