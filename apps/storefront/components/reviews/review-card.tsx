'use client';

import { useState } from 'react';
import type { PublicReviewDto, ReviewMediaItemDto } from '@maevelle/contracts';
import { Badge } from '@/components/ui/badge';
import { CheckIcon } from '@/components/ui/icons';
import { StarRating } from './star-rating';

export interface ReviewCardProps {
  readonly review: PublicReviewDto;
  readonly onOpenMedia?: (mediaIndex: number, review: PublicReviewDto) => void;
}

export function ReviewCard({ review, onOpenMedia }: ReviewCardProps) {
  const [expanded, setExpanded] = useState(false);
  const bodyText = review.body ?? '';
  const isLong = bodyText.length > 280;
  const displayText = isLong && !expanded ? `${bodyText.slice(0, 280)}…` : bodyText;

  const formattedDate = new Intl.DateTimeFormat('en-BD', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(review.submittedAt));

  return (
    <article
      aria-label={`Review by ${review.publicDisplayName}`}
      className="space-y-3 rounded-3xl border border-border-subtle bg-surface-container-low/55 p-5 sm:p-6"
    >
      {/* Header: Rating & Verified Purchase */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StarRating size="sm" value={review.rating} />
          <span className="text-caption font-medium tabular-nums text-on-surface-variant">
            {review.rating} out of 5
          </span>
        </div>

        {review.verifiedPurchase ? (
          <Badge variant="success">
            <CheckIcon aria-hidden="true" size={11} strokeWidth="2.5" />
            <span>Verified Purchase</span>
          </Badge>
        ) : null}
      </div>

      {/* Review Title */}
      {review.title ? (
        <h3 className="m-0 font-headline-sm text-base font-semibold leading-snug text-on-surface">
          {review.title}
        </h3>
      ) : null}

      {/* Purchased Variant Context */}
      {review.purchasedVariant?.label ? (
        <p className="m-0 text-caption text-on-surface-variant">
          Purchased:{' '}
          <strong className="font-semibold text-on-surface">{review.purchasedVariant.label}</strong>
        </p>
      ) : null}

      {/* Written Feedback */}
      {bodyText ? (
        <div className="space-y-1.5">
          <p className="m-0 whitespace-pre-line text-body-sm leading-relaxed text-on-surface/90">
            {displayText}
          </p>
          {isLong ? (
            <button
              className="cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover"
              onClick={() => setExpanded(!expanded)}
              type="button"
            >
              {expanded ? 'Show less' : 'Read more'}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Attached Customer Photos & Videos */}
      {review.media && review.media.length > 0 ? (
        <div
          aria-label="Customer attached photos and videos"
          className="flex flex-wrap items-center gap-2 pt-1"
        >
          {review.media.map((mediaItem: ReviewMediaItemDto, index: number) => {
            const isVideo = mediaItem.mediaType === 'VIDEO';
            return (
              <button
                aria-label={`View customer ${isVideo ? 'video' : 'photo'} ${index + 1} of ${review.media.length}`}
                className="group relative size-20 shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                key={mediaItem.assetId}
                onClick={() => onOpenMedia?.(index, review)}
                type="button"
              >
                <img
                  alt="Customer review media thumbnail"
                  className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                  height="80"
                  loading="lazy"
                  src={mediaItem.thumbnailUrl ?? mediaItem.url}
                  width="80"
                />
                {isVideo ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center bg-inverse-surface/35 text-white"
                  >
                    <svg fill="currentColor" height="16" viewBox="0 0 24 24" width="16">
                      <polygon points="5 3 19 12 5 21 5 3" />
                    </svg>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Author and Date Meta */}
      <footer className="flex flex-wrap items-center gap-1.5 pt-1 text-caption text-on-surface-variant">
        <span className="font-medium text-on-surface">{review.publicDisplayName}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={review.submittedAt}>{formattedDate}</time>
      </footer>

      {/* Distinct Maevelle Merchant Response */}
      {review.merchantResponse && review.merchantResponse.status === 'VISIBLE' ? (
        <aside
          aria-label="Response from Maevelle"
          className="mt-2 space-y-1.5 rounded-2xl border border-primary/15 bg-surface-container-lowest p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption font-semibold text-primary">Response from Maevelle</span>
            {review.merchantResponse.createdAt ? (
              <time className="text-caption text-on-surface-variant">
                {new Intl.DateTimeFormat('en-BD', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                }).format(new Date(review.merchantResponse.createdAt))}
              </time>
            ) : null}
          </div>
          <p className="m-0 text-body-sm leading-relaxed text-on-surface-variant">
            {review.merchantResponse.body}
          </p>
        </aside>
      ) : null}
    </article>
  );
}
