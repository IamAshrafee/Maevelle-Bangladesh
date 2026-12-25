'use client';

import {
  AnimatePresence,
  MAEVELLE_EXIT_EASE,
  MAEVELLE_SPRING,
  m,
} from '@/components/motion/storefront-motion';
import { Money } from '@/components/commerce/price';
import { Button } from '@/components/ui/button';
import { HeartIcon } from '@/components/ui/icons';
import type { PriceDisplay } from './pdp-commercial-header';

export interface PdpStickyBarProps {
  readonly visible: boolean;
  readonly price: PriceDisplay | null;
  readonly selectedSummary?: string | null;
  readonly onAddToCart: (sourceEl?: HTMLElement | null) => void;
  readonly busy: boolean;
  readonly justAdded: boolean;
  readonly isSoldOut: boolean;
  readonly available: boolean;
  readonly unselectedAxisName?: string | null;
  readonly wishlisted?: boolean | null;
  readonly wishlistPending?: boolean;
  readonly onWishlistToggle?: (() => void) | undefined;
}

/**
 * Mobile / tablet sticky purchase bar (`< lg`).
 * Appears smoothly via `AnimatePresence` + `MAEVELLE_SPRING` only after the inline
 * CTA zone scrolls out of view, unmounts when hidden so focus never traps off-screen,
 * stays below BottomSheet (`z-50`) and toasts (`z-[60]`), and respects
 * `env(safe-area-inset-bottom)`.
 */
export function PdpStickyBar({
  visible,
  price,
  selectedSummary,
  onAddToCart,
  busy,
  justAdded,
  isSoldOut,
  available,
  unselectedAxisName,
  wishlisted = false,
  wishlistPending = false,
  onWishlistToggle,
}: PdpStickyBarProps) {
  const needsOption = Boolean(unselectedAxisName);
  const label = isSoldOut
    ? 'Sold out'
    : needsOption
      ? `Select ${unselectedAxisName}`
      : !available
        ? 'Unavailable'
        : 'Add to Bag';

  return (
    <AnimatePresence initial={false}>
      {visible ? (
        <m.div
          key="pdp-sticky-bar"
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1, transition: MAEVELLE_SPRING }}
          exit={{
            y: '100%',
            opacity: 0,
            transition: { duration: 0.2, ease: MAEVELLE_EXIT_EASE },
          }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface-container-lowest/92 pt-2.5 pr-[max(1rem,env(safe-area-inset-right,0px))] pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] shadow-floating backdrop-blur-md lg:hidden"
          data-storefront-bottom-controls
        >
          <div className="mx-auto flex max-w-lg items-center gap-3">
            <div className="flex min-w-0 shrink flex-col leading-tight">
              {price?.type === 'exact' ? (
                <Money
                  amount={price.amount}
                  currency={price.currency}
                  className="text-price-md font-bold text-primary"
                />
              ) : (
                <span className="text-body-sm font-semibold text-on-surface-variant">
                  Price unavailable
                </span>
              )}
              <span className="truncate text-label-sm text-foreground-subtle">
                {isSoldOut
                  ? 'Out of stock'
                  : selectedSummary
                    ? selectedSummary
                    : needsOption
                      ? `Choose ${unselectedAxisName?.toLowerCase()}`
                      : 'Ready to add'}
              </span>
            </div>

            {isSoldOut && onWishlistToggle ? (
              <Button
                className="min-w-0 flex-1 rounded-full"
                aria-busy={wishlistPending || undefined}
                aria-pressed={wishlisted === null ? undefined : wishlisted}
                disabled={wishlisted === null}
                onClick={onWishlistToggle}
                variant={wishlisted ? 'tonal' : 'primary'}
              >
                <HeartIcon aria-hidden="true" filled={wishlisted === true} size={17} />
                <span>{wishlisted ? 'Saved' : 'Save for later'}</span>
              </Button>
            ) : (
              <Button
                className="min-w-0 flex-1 rounded-full"
                confirmed={justAdded}
                confirmedLabel="Added"
                disabled={isSoldOut || (!needsOption && !available)}
                id="pdp-add-to-bag"
                loading={busy}
                loadingLabel="Adding to bag…"
                onClick={(e) => onAddToCart(e.currentTarget)}
                variant="primary-cta"
              >
                {label}
              </Button>
            )}
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}
