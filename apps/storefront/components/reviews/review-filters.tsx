'use client';

import { CategoryPill } from '@/components/ui/chip';
import { CheckIcon, ImageIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';

export interface ReviewFiltersProps {
  readonly selectedRating?: number | null;
  readonly onSelectRating: (rating: number | null) => void;
  readonly withMedia: boolean;
  readonly onToggleWithMedia: (withMedia: boolean) => void;
  readonly verifiedOnly: boolean;
  readonly onToggleVerifiedOnly: (verifiedOnly: boolean) => void;
  readonly sort: 'NEWEST' | 'RATING_DESC' | 'RATING_ASC' | 'WITH_PHOTOS';
  readonly onSelectSort: (sort: 'NEWEST' | 'RATING_DESC' | 'RATING_ASC' | 'WITH_PHOTOS') => void;
  readonly totalMatching?: number;
  readonly onResetFilters: () => void;
}

export function ReviewFilters({
  selectedRating,
  onSelectRating,
  withMedia,
  onToggleWithMedia,
  verifiedOnly,
  onToggleVerifiedOnly,
  sort,
  onSelectSort,
  totalMatching,
  onResetFilters,
}: ReviewFiltersProps) {
  const hasActiveFilters = Boolean(selectedRating || withMedia || verifiedOnly);

  return (
    <div
      aria-label="Review filters and sorting"
      className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface-container-low/45 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-3.5"
    >
      {/* Horizontal filter pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        <CategoryPill active={!hasActiveFilters} onClick={onResetFilters} variant="tonal">
          All Reviews
        </CategoryPill>

        {[5, 4, 3, 2, 1].map((rating) => {
          const isActive = selectedRating === rating;
          return (
            <CategoryPill
              active={isActive}
              key={rating}
              onClick={() => onSelectRating(isActive ? null : rating)}
              variant="tonal"
            >
              {rating}★
            </CategoryPill>
          );
        })}

        <CategoryPill
          active={withMedia}
          onClick={() => onToggleWithMedia(!withMedia)}
          variant="tonal"
        >
          <ImageIcon aria-hidden="true" size={13} />
          <span>With Photos</span>
        </CategoryPill>

        <CategoryPill
          active={verifiedOnly}
          onClick={() => onToggleVerifiedOnly(!verifiedOnly)}
          variant="tonal"
        >
          <CheckIcon aria-hidden="true" size={13} strokeWidth="2.5" />
          <span>Verified</span>
        </CategoryPill>

        {hasActiveFilters ? (
          <button
            aria-label="Clear all applied review filters"
            className="shrink-0 cursor-pointer px-2.5 text-caption font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover"
            onClick={onResetFilters}
            type="button"
          >
            Clear
          </button>
        ) : null}
      </div>

      {/* Sort Selector & Count */}
      <div className="flex shrink-0 items-center justify-between gap-2.5 sm:justify-end">
        {totalMatching !== undefined ? (
          <span className="text-caption font-medium tabular-nums text-on-surface-variant">
            {totalMatching} {totalMatching === 1 ? 'review' : 'reviews'}
          </span>
        ) : null}

        <label className="sr-only" htmlFor="review-sort-select">
          Sort reviews by
        </label>
        <div className="min-w-44">
          <Select
            className="rounded-full"
            id="review-sort-select"
            onChange={(e) =>
              onSelectSort(
                e.target.value as 'NEWEST' | 'RATING_DESC' | 'RATING_ASC' | 'WITH_PHOTOS',
              )
            }
            sizeVariant="sm"
            value={sort}
          >
            <option value="NEWEST">Sort: Newest first</option>
            <option value="RATING_DESC">Sort: Highest rating</option>
            <option value="RATING_ASC">Sort: Lowest rating</option>
            <option value="WITH_PHOTOS">Sort: Customer photos</option>
          </Select>
        </div>
      </div>
    </div>
  );
}
