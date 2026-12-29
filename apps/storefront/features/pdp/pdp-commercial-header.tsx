'use client';

import { RollingNumber } from '@/components/motion/storefront-motion';
import { presentMoney, type ProductRatingSummaryDto } from '@maevelle/contracts';
import { StarIcon } from '@/components/ui/icons';

function savingsPercent(price: string, compareAt: string): number {
  const p = Number(price);
  const c = Number(compareAt);
  if (!Number.isFinite(p) || !Number.isFinite(c) || c <= p) return 0;
  return Math.round(((c - p) / c) * 100);
}

export interface PriceDisplay {
  readonly type: 'exact';
  readonly amount: string;
  readonly compareAtAmount: string | null;
  readonly currency: string;
  /** True when showing a minimum starting price across multiple unselected variants. */
  readonly isStartingFrom?: boolean;
}

export type AvailabilityTone = 'in-stock' | 'out-of-stock' | 'sold-out' | 'pending';

export interface PdpCommercialHeaderProps {
  readonly title: string;
  readonly price: PriceDisplay | null;
  readonly ratingSummary?: ProductRatingSummaryDto | null;
  readonly availabilityState: AvailabilityTone;
  readonly selectedSku?: string | null;
  readonly className?: string;
}

export function PdpCommercialHeader({
  title,
  price,
  ratingSummary,
  availabilityState,
  selectedSku,
  className = '',
}: PdpCommercialHeaderProps) {
  const avg = Number(
    ratingSummary?.formattedAverage ?? ratingSummary?.averageRating ?? 0,
  ).toFixed(1);
  const count = ratingSummary?.ratingCount ?? 0;
  const hasSavings =
    price?.type === 'exact' &&
    Boolean(price.compareAtAmount) &&
    Number(price.compareAtAmount) > Number(price.amount);
  const savings = hasSavings ? savingsPercent(price!.amount, price!.compareAtAmount!) : 0;

  return (
    <header className={`flex flex-col gap-2.5 lg:gap-3 ${className}`}>
      {/* Rating pill + reserved availability slot (zero vertical shift when variant resolves) */}
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        {count > 0 ? (
          <a
            href="#reviews"
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 text-caption text-on-surface whitespace-nowrap no-underline press-chip hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            aria-label={`Rated ${avg} out of 5, ${count} ${count === 1 ? 'review' : 'reviews'}`}
          >
            <StarIcon aria-hidden="true" size={13} className="fill-current text-primary-container" />
            <span className="font-bold tabular-nums text-on-surface">{avg}</span>
            <span className="tabular-nums text-on-surface-variant">
              ({count} {count === 1 ? 'review' : 'reviews'})
            </span>
          </a>
        ) : (
          <a
            href="#reviews"
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 text-caption font-medium text-primary whitespace-nowrap no-underline press-chip hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <StarIcon aria-hidden="true" size={13} className="text-primary-container" />
            <span>Be the first to review</span>
          </a>
        )}

        <div className="inline-flex min-h-6 min-w-[5.25rem] shrink-0 items-center">
          {availabilityState === 'in-stock' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-subtle px-2.5 py-1 text-label-sm font-semibold whitespace-nowrap text-success-foreground">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
              In stock
            </span>
          ) : availabilityState === 'out-of-stock' || availabilityState === 'sold-out' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-high px-2.5 py-1 text-label-sm font-semibold whitespace-nowrap text-on-surface-variant">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-outline" />
              {availabilityState === 'sold-out' ? 'Sold out' : 'Unavailable'}
            </span>
          ) : null}
        </div>
      </div>

      {/* Product title — single semantic H1 shared across mobile and desktop */}
      <h1 className="m-0 font-serif text-[23px] leading-snug font-semibold tracking-tight text-on-surface sm:text-[26px] lg:text-[28px] lg:leading-tight xl:text-[32px]">
        {title}
      </h1>

      {/* Price hierarchy — locked min-height prevents button shift across variant price changes */}
      <div className="min-h-[2.25rem] pt-0.5 lg:min-h-[2.5rem]">
        {price?.type === 'exact' ? (
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 tabular-nums">
            {price.isStartingFrom ? (
              <span className="text-body-sm font-medium text-on-surface-variant">From</span>
            ) : null}
            <span
              className="text-[22px] leading-tight font-bold tracking-tight text-primary lg:text-[26px]"
              translate="no"
            >
              <RollingNumber
                align="left"
                numerals="proportional"
                numericValue={Number(price.amount)}
                value={presentMoney(price.amount, { currency: price.currency, mode: 'RETAIL' }).text}
              />
            </span>
            {hasSavings && price.compareAtAmount ? (
              <span
                className="text-[16px] font-medium text-foreground-subtle lg:text-[17px]"
                translate="no"
              >
                <RollingNumber
                  align="left"
                  numerals="proportional"
                  numericValue={Number(price.compareAtAmount)}
                  strikethrough
                  value={presentMoney(price.compareAtAmount, {
                    currency: price.currency,
                    mode: 'RETAIL',
                  }).text}
                />
              </span>
            ) : null}
            {savings > 0 ? (
              <span className="rounded-full bg-secondary-fixed px-2.5 py-0.5 text-label-sm font-bold whitespace-nowrap tabular-nums text-on-secondary-fixed">
                Save <RollingNumber numerals="proportional" numericValue={savings} value={savings} />%
              </span>
            ) : null}
          </div>
        ) : (
          <p className="m-0 text-body-sm font-medium text-on-surface-variant">
            Price unavailable for this selection.
          </p>
        )}
      </div>

      {/* Reserved SKU slot — always occupies one line so variant selectors and CTAs never jump */}
      <div className="min-h-[1.25rem] leading-[1.25rem]">
        {selectedSku ? (
          <p className="m-0 font-label-sm text-caption leading-[1.25rem] tracking-wide text-foreground-subtle tabular-nums">
            SKU: <span className="select-text text-on-surface-variant">{selectedSku}</span>
          </p>
        ) : null}
      </div>
    </header>
  );
}
