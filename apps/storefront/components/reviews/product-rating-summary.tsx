'use client';

import type { ProductRatingSummaryDto } from '@maevelle/contracts';
import { cx } from '@/components/ui/classnames';
import { CheckIcon, StarIcon } from '@/components/ui/icons';
import { StarRating } from './star-rating';

export interface ProductRatingSummaryProps {
  readonly summary?: ProductRatingSummaryDto | null | undefined;
  readonly selectedRating?: number | null | undefined;
  readonly onSelectRating?: ((rating: number | null) => void) | undefined;
}

export function ProductRatingSummary({
  summary,
  selectedRating,
  onSelectRating,
}: ProductRatingSummaryProps) {
  if (!summary || summary.ratingCount === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border border-border-subtle bg-surface-container-low/60 px-6 py-8 text-center">
        <StarRating size="md" value={0} />
        <p className="m-0 mt-3 font-serif text-headline-sm font-semibold text-on-surface">
          No reviews yet
        </p>
        <p className="m-0 mt-1 max-w-sm text-body-sm text-on-surface-variant">
          Be the first verified buyer to share your feedback about this product.
        </p>
      </div>
    );
  }

  const average = Number(summary.formattedAverage ?? summary.averageRating ?? 0);
  const total = summary.ratingCount;
  const verifiedCount = summary.verifiedReviewCount ?? 0;

  const starTiers: readonly {
    tier: number;
    count: number;
    percentage: number;
  }[] = [
    {
      tier: 5,
      count: summary.rating5Count,
      percentage:
        summary.distributionPercentages?.star5 ?? Math.round((summary.rating5Count / total) * 100),
    },
    {
      tier: 4,
      count: summary.rating4Count,
      percentage:
        summary.distributionPercentages?.star4 ?? Math.round((summary.rating4Count / total) * 100),
    },
    {
      tier: 3,
      count: summary.rating3Count,
      percentage:
        summary.distributionPercentages?.star3 ?? Math.round((summary.rating3Count / total) * 100),
    },
    {
      tier: 2,
      count: summary.rating2Count,
      percentage:
        summary.distributionPercentages?.star2 ?? Math.round((summary.rating2Count / total) * 100),
    },
    {
      tier: 1,
      count: summary.rating1Count,
      percentage:
        summary.distributionPercentages?.star1 ?? Math.round((summary.rating1Count / total) * 100),
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-5 rounded-3xl border border-border-subtle bg-surface-container-low/65 p-5 sm:p-6 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-8">
      {/* Primary Score Column */}
      <div className="flex flex-col items-center justify-center border-b border-border-subtle pb-5 text-center md:items-start md:border-r md:border-b-0 md:pr-6 md:pb-0 md:text-left">
        <div
          aria-label={`Average rating ${average.toFixed(1)} out of 5 stars`}
          className="flex items-baseline gap-1.5"
        >
          <span className="font-serif text-4xl font-semibold leading-none tabular-nums text-on-surface">
            {average.toFixed(1)}
          </span>
          <span className="text-body-md font-medium text-on-surface-variant">/ 5</span>
        </div>

        <div className="mt-2.5">
          <StarRating size="lg" value={average} />
        </div>

        <p className="m-0 mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-caption text-on-surface-variant md:justify-start">
          <span>
            Based on <strong className="font-semibold text-on-surface">{total}</strong>{' '}
            {total === 1 ? 'review' : 'reviews'}
          </span>
          {verifiedCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 text-[11px] font-semibold text-success-foreground">
              <CheckIcon aria-hidden="true" size={11} strokeWidth="2.5" />
              {verifiedCount} verified
            </span>
          ) : null}
        </p>

        {summary.mediaReviewCount > 0 ? (
          <p className="m-0 mt-1 text-caption text-on-surface-variant">
            Includes{' '}
            <strong className="font-semibold text-on-surface">{summary.mediaReviewCount}</strong>{' '}
            with customer photos
          </p>
        ) : null}
      </div>

      {/* Star Distribution Breakdown Column */}
      <div aria-label="Rating distribution breakdown" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-body-sm font-semibold text-on-surface">Rating distribution</span>
          {selectedRating ? (
            <button
              className="cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover"
              onClick={() => onSelectRating?.(null)}
              type="button"
            >
              Clear filter ({selectedRating}★)
            </button>
          ) : (
            <span className="text-caption text-on-surface-variant">
              Click a bar to filter reviews
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          {starTiers.map(({ tier, count, percentage }) => {
            const isSelected = selectedRating === tier;
            const isSelectable = Boolean(onSelectRating && count > 0);

            return (
              <button
                aria-label={`Filter by ${tier} stars: ${count} reviews (${percentage}%)`}
                aria-pressed={isSelected}
                className={cx(
                  'flex min-h-8 w-full items-center gap-3 rounded-xl px-2 py-1 text-left transition-colors duration-150',
                  isSelectable ? 'cursor-pointer hover:bg-surface-container-lowest/80' : 'cursor-default opacity-60',
                  isSelected && 'bg-primary-fixed/35 ring-1 ring-inset ring-primary/30',
                )}
                disabled={!isSelectable}
                key={tier}
                onClick={() => onSelectRating?.(isSelected ? null : tier)}
                type="button"
              >
                <span className="inline-flex w-9 shrink-0 items-center gap-1 text-caption font-semibold tabular-nums text-on-surface">
                  <span>{tier}</span>
                  <StarIcon aria-hidden="true" className="fill-warning text-warning" size={12} />
                </span>

                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-container-highest">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{ width: `${percentage}%` }}
                  />
                </div>

                <span className="w-16 shrink-0 text-right text-caption font-medium tabular-nums text-on-surface-variant">
                  {count} <span className="text-on-surface-variant/75">({percentage}%)</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
