'use client';

import type { PublicReviewDto } from '@maevelle/contracts';
import { CheckIcon } from '@/components/ui/icons';
import { MediaLightbox, type MediaLightboxItem } from '@/components/ui/media-lightbox';
import { appendZoomRendition } from '@/lib/media/preload';
import { StarRating } from './star-rating';

export interface ReviewMediaLightboxProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly activeIndex: number;
  readonly onIndexChange: (newIndex: number) => void;
  readonly review: PublicReviewDto | null;
}

/**
 * Customer review media viewer built on the unified iOS Photos-style `MediaLightbox`.
 * Replaces legacy raw CSS modal styles with semantic porcelain/Berry tokens while
 * gaining pinch-to-zoom, focal double-tap/click zoom, swipe navigation, vertical
 * drag-to-dismiss, ScrollMemory-safe scroll locking, focus trapping, and `popstate` safety.
 */
export function ReviewMediaLightbox({
  isOpen,
  onClose,
  activeIndex,
  onIndexChange,
  review,
}: ReviewMediaLightboxProps) {
  const mediaList = review?.media ?? [];
  const items: MediaLightboxItem[] = mediaList.map((item, idx) => {
    const isVideo = item.mediaType === 'VIDEO';
    return {
      id: item.assetId,
      type: isVideo ? 'VIDEO' : 'IMAGE',
      src: isVideo ? item.url : appendZoomRendition(item.url),
      thumbnailSrc: item.thumbnailUrl ?? item.url,
      posterSrc: item.thumbnailUrl,
      alt:
        item.altText ??
        `Customer review ${isVideo ? 'video' : 'photo'} ${idx + 1} of ${mediaList.length}`,
      width: item.width ?? undefined,
      height: item.height ?? undefined,
    };
  });

  if (!review || items.length === 0) return null;

  return (
    <MediaLightbox
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Customer review media lightbox"
      items={items}
      activeIndex={activeIndex}
      onIndexChange={onIndexChange}
      aside={
        <div className="flex flex-col gap-3 p-4 sm:p-5 lg:p-6">
          <div className="flex items-center justify-between gap-2">
            <StarRating value={review.rating} size="sm" />
            {review.verifiedPurchase ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2.5 py-0.5 font-label-sm text-[11px] font-semibold text-success-foreground">
                <CheckIcon size={11} strokeWidth="3" />
                Verified
              </span>
            ) : null}
          </div>

          {review.title ? (
            <h4 className="font-headline-sm text-base font-semibold text-on-surface">
              {review.title}
            </h4>
          ) : null}

          {review.purchasedVariant?.label ? (
            <p className="text-caption text-on-surface-variant">
              Purchased:{' '}
              <strong className="font-semibold text-on-surface">
                {review.purchasedVariant.label}
              </strong>
            </p>
          ) : null}

          {review.body ? (
            <p className="whitespace-pre-line text-body-sm leading-relaxed text-on-surface">
              {review.body}
            </p>
          ) : null}

          <div className="flex items-center gap-1.5 border-t border-border-subtle pt-3 text-caption text-on-surface-variant">
            <span className="font-medium text-on-surface">{review.publicDisplayName}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={review.submittedAt}>
              {new Intl.DateTimeFormat('en-BD', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              }).format(new Date(review.submittedAt))}
            </time>
          </div>
        </div>
      }
    />
  );
}
