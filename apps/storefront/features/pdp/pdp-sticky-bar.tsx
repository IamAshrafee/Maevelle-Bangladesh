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
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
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
 * Mobile / tablet floating Liquid Glass purchase island (`< lg`).
 * Appears smoothly via `AnimatePresence` + `MAEVELLE_SPRING` only after the inline
 * CTA zone scrolls out of view, unmounts when hidden so focus never traps off-screen,
 * and stays cleanly below BottomSheet (`z-50`) and toasts (`z-[60]`).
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
        ? 'Out of stock'
        : 'Add to Bag';

  return (
    <AnimatePresence initial={false}>
      {visible ? (
        <m.div
          animate={{ y: 0, opacity: 1, transition: MAEVELLE_SPRING }}
          className="fixed inset-x-0 bottom-0 z-40 lg:hidden"
          exit={{
            y: '115%',
            opacity: 0,
            transition: { duration: 0.2, ease: MAEVELLE_EXIT_EASE },
          }}
          initial={{ y: '115%', opacity: 0 }}
          key="pdp-sticky-bar"
        >
          <StickyActionBar className="static" zIndexClassName="z-40">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 shrink flex-col pl-1 leading-tight">
                {price?.type === 'exact' ? (
                  <Money
                    amount={price.amount}
                    className="text-price-md font-bold text-primary"
                    currency={price.currency}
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
                  aria-busy={wishlistPending || undefined}
                  aria-pressed={wishlisted === null ? undefined : wishlisted}
                  className="min-w-0 flex-1"
                  disabled={wishlisted === null}
                  onClick={onWishlistToggle}
                  shape="pill"
                  variant={wishlisted ? 'tonal' : 'primary'}
                >
                  <HeartIcon aria-hidden="true" filled={wishlisted === true} size={17} />
                  <span>{wishlisted ? 'Saved' : 'Save for later'}</span>
                </Button>
              ) : (
                <Button
                  className="min-w-0 flex-1"
                  confirmed={justAdded}
                  confirmedLabel="Added"
                  disabled={isSoldOut || (!needsOption && !available)}
                  id="pdp-add-to-bag"
                  loading={busy}
                  loadingLabel="Adding to bag…"
                  onClick={(e) => onAddToCart(e.currentTarget)}
                  shape="pill"
                  variant="primary-cta"
                >
                  {label}
                </Button>
              )}
            </div>
          </StickyActionBar>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}
