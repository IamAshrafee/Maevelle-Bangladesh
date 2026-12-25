'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import {
  AnimatePresence,
  AnimatedListRow,
  RollingNumber,
  useResolvedFromSkeleton,
} from '@/components/motion/storefront-motion';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import {
  SHEET_EXIT_DURATION_MS,
  SHEET_REDUCED_MOTION_EXIT_MS,
} from '@/components/ui/sheet-physics';
import { HeartIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import { cartStore } from '@/features/cart/browser-runtime';
import { cartCheckoutBlocker, firstProblemLineIndex } from '@/features/cart/checkout-readiness';
import {
  CartCheckout,
  CartCheckoutMobileNotice,
  CartCheckoutScope,
} from '@/features/cart/components/cart-checkout';
import { CartDrawerSummary } from '@/features/cart/components/cart-drawer-summary';
import { CartFeedback } from '@/features/cart/components/cart-feedback';
import { CartLine } from '@/features/cart/components/cart-line';
import { CartLineSkeleton } from '@/features/cart/components/cart-loading';
import { isTransientCartIssue } from '@/features/cart/errors';
import {
  cartDiscountPending,
  cartHasOptimisticPending,
  cartIsBusy,
  cartSessionLocked,
  confirmedCartCount,
  displayCart,
  type CartView,
} from '@/features/cart/types';
import { useCartSnapshot } from '@/features/cart/use-cart';
import { useCartObservation } from '@/features/cart/use-cart-observation';
import { catalogQuietLinkStyle } from '@/features/catalog/components/listing-layout';
import { formatMoney } from '@/lib/format/money';

/**
 * Responsive Shopping Bag sheet reusing the canonical BottomSheet primitive:
 * - Mobile/tablet (< lg): tactile bottom sheet with drag handle and compact pinned footer.
 * - Desktop (lg+): full-height right-side drawer matching CatalogFilterSheet.
 */
export function CartDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [retained, setRetained] = useState(isOpen);
  const [checkoutPending, setCheckoutPending] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRetained(true);
      return;
    }
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? SHEET_REDUCED_MOTION_EXIT_MS + 30
      : SHEET_EXIT_DURATION_MS + 60;
    const timer = window.setTimeout(() => setRetained(false), duration);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  return isOpen || retained || checkoutPending ? (
    <CartCheckoutScope>
      <BagDrawerView
        isOpen={isOpen}
        onClose={onClose}
        checkoutPending={checkoutPending}
        onCheckoutPendingChange={setCheckoutPending}
      />
    </CartCheckoutScope>
  ) : null;
}

function BagDrawerView({
  isOpen,
  onClose,
  checkoutPending,
  onCheckoutPendingChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  checkoutPending: boolean;
  onCheckoutPendingChange: (pending: boolean) => void;
}) {
  const linePrefix = useId();
  const feedbackId = useId();
  const navigationGeneration = useRef(0);
  const pendingBagArrivals = usePendingFlightCount('bag');

  useEffect(() => {
    if (!isOpen) return;
    return () => {
      navigationGeneration.current++;
    };
  }, [isOpen]);

  const close = () => {
    navigationGeneration.current++;
    onClose();
  };

  const getContinuationGuard = () => {
    const generation = navigationGeneration.current;
    return () => generation === navigationGeneration.current;
  };

  const snapshot = useCartSnapshot();
  const { count: wishlistCount, mode: wishlistMode } = useWishlistSummary();
  const showWishlistBridge =
    wishlistCount > 0 && wishlistMode !== 'resolving' && wishlistMode !== 'expired';
  const cart = displayCart(snapshot);
  const rawCount = confirmedCartCount(snapshot);
  const count = rawCount === null ? null : Math.max(0, rawCount - pendingBagArrivals);
  const busy = cartIsBusy(snapshot);
  const sessionLocked = cartSessionLocked(snapshot);
  const optimisticPending = cartHasOptimisticPending(snapshot);
  const discountPending = cartDiscountPending(snapshot);
  const hasCriticalIssue = Boolean(snapshot.issue && !isTransientCartIssue(snapshot.issue));
  const empty =
    snapshot.mode === 'empty' ||
    Boolean(cart && !cart.lines.length && !cart.appliedCoupons.length && !optimisticPending);
  const issueIndex = firstProblemLineIndex(cart);
  const issueFocusId = issueIndex >= 0 ? `${linePrefix}-line-${issueIndex}` : undefined;

  useCartObservation(snapshot.owner, 'DRAWER', isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const releaseSurface = cartStore.acquireActiveSurface();
    void cartStore.refresh().catch(() => undefined);
    return releaseSurface;
  }, [isOpen]);

  const subtitle =
    count === null ? (
      snapshot.mode === 'loading' || snapshot.mode === 'idle' ? (
        <span className="tabular-nums">
          <InlineTokenSkeleton preset="count-phrase" srLabel="Loading item count" /> in bag
        </span>
      ) : undefined
    ) : (
      <span className="inline-flex items-baseline gap-1 tabular-nums">
        <RollingNumber numericValue={count} value={count} />
        <span>{count === 1 ? 'piece in bag' : 'pieces in bag'}</span>
      </span>
    );

  return (
    <BottomSheet
      className="sm:max-w-lg lg:max-w-md"
      contentClassName="touch-pan-y overscroll-y-contain"
      desktopVariant="side"
      footer={
        empty ? undefined : (
          <BagDrawerFooter
            busy={busy}
            optimisticOnly={optimisticPending}
            discountPending={discountPending}
            cart={cart}
            checkoutPending={checkoutPending}
            feedbackId={feedbackId}
            getContinuationGuard={getContinuationGuard}
            hasIssue={hasCriticalIssue}
            issueFocusId={issueFocusId}
            onCheckoutPendingChange={onCheckoutPendingChange}
            onClose={close}
            refreshing={snapshot.sync === 'refreshing'}
          />
        )
      }
      isOpen={isOpen}
      onClose={close}
      subtitle={subtitle}
      title="Shopping bag"
    >
      <TopProgressActivity
        active={Boolean(
          snapshot.confirmed &&
            !hasCriticalIssue &&
            (snapshot.sync === 'refreshing' ||
              snapshot.sync === 'pending' ||
              snapshot.sync === 'resetting'),
        )}
        activeLabel="Checking latest prices and stock…"
        doneLabel="Bag prices and stock are up to date."
      />

      {hasCriticalIssue && (
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-warning-subtle px-4 py-2.5 text-caption font-medium text-warning-foreground sm:px-6">
          <span>Please check your bag message.</span>
          <button
            type="button"
            className="min-h-8 shrink-0 cursor-pointer rounded-full bg-surface-container-lowest px-3 text-caption font-semibold text-primary press-chip hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => document.getElementById(feedbackId)?.focus()}
          >
            Review
          </button>
        </div>
      )}

      <div className="px-4 sm:px-6">
        <CartFeedback surface="drawer" onNavigate={close} feedbackId={feedbackId} />

        {cart?.lines.length ? (
          <div className="space-y-3 pb-4" key={cart.ownerContext}>
            <div className="divide-y divide-border-subtle">
              <AnimatePresence initial={false}>
                {cart.lines.map((line, index) => (
                  <AnimatedListRow key={line.id}>
                    <CartLine
                      busy={sessionLocked}
                      cart={cart}
                      confirmationPlacement="bottom-sheet"
                      eagerImage={index < 2}
                      fallbackFocusId={feedbackId}
                      focusId={`${linePrefix}-line-${index}`}
                      layout="sheet"
                      line={line}
                      onNavigate={close}
                    />
                  </AnimatedListRow>
                ))}
              </AnimatePresence>
            </div>

            <CartDrawerSummary
              cart={cart}
              busy={busy || checkoutPending}
              discountPending={discountPending}
              onReviewIssue={() => document.getElementById(feedbackId)?.focus()}
            />
          </div>
        ) : cart || snapshot.mode === 'empty' ? (
          <div className="flex flex-col items-center space-y-4 py-10 text-center">
            <span
              aria-hidden="true"
              className="flex size-13 items-center justify-center rounded-full bg-surface-container-low text-primary shadow-raised"
            >
              <ShoppingBagIcon size={24} />
            </span>
            <div className="space-y-1">
              <h3 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
                {hasCriticalIssue ? 'Check your bag' : 'Your bag is empty'}
              </h3>
              <p className="mx-auto max-w-xs text-body-sm leading-relaxed text-on-surface-variant">
                {hasCriticalIssue
                  ? 'Please read the message above to continue.'
                  : 'Explore the collection and add pieces you love.'}
              </p>
            </div>
            {hasCriticalIssue ? (
              <button
                type="button"
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-primary px-6 text-label-md font-semibold text-white press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                onClick={() => document.getElementById(feedbackId)?.focus()}
              >
                Review bag message
              </button>
            ) : (
              <div className="flex flex-col items-center gap-2.5 pt-1">
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-label-md font-semibold text-white press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  href="/shop"
                  onNavigate={close}
                >
                  Explore all pieces
                </Link>
                {showWishlistBridge ? (
                  <Link
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface press-chip hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href="/wishlist"
                    onNavigate={close}
                  >
                    <HeartIcon aria-hidden="true" className="text-primary" size={14} />
                    <span className="tabular-nums">
                      View {wishlistCount} saved in Wishlist
                    </span>
                  </Link>
                ) : null}
                <Link className={catalogQuietLinkStyle} href="/categories" onNavigate={close}>
                  Browse categories
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div aria-busy="true" className="divide-y divide-border-subtle py-1" role="status">
            <p className="sr-only">Loading your bag…</p>
            <CartLineSkeleton layout="sheet" />
            <CartLineSkeleton layout="sheet" />
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

function BagDrawerFooter({
  cart,
  busy,
  optimisticOnly = false,
  discountPending = false,
  refreshing,
  hasIssue,
  onClose,
  issueFocusId,
  checkoutPending,
  onCheckoutPendingChange,
  getContinuationGuard,
  feedbackId,
}: {
  cart: CartView | null;
  busy: boolean;
  optimisticOnly?: boolean;
  discountPending?: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  onClose: () => void;
  issueFocusId?: string | undefined;
  checkoutPending: boolean;
  onCheckoutPendingChange: (pending: boolean) => void;
  getContinuationGuard: () => () => boolean;
  feedbackId: string;
}) {
  const blockerReason =
    cart && cart.lines.length > 0
      ? cartCheckoutBlocker({
          cart,
          busy,
          optimisticOnly,
          refreshing,
          hasIssue,
          checkoutPending,
        })
      : undefined;
  const hasDiscount = Boolean(cart && Number(cart.discountTotal) > 0);
  const resolvedTotal = useResolvedFromSkeleton(!cart);
  const resolvedDiscount = useResolvedFromSkeleton(discountPending);

  return (
    <div aria-label="Bag checkout actions" className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-caption text-on-surface-variant">
            {hasIssue ? 'Last confirmed total' : 'Merchandise total'}
          </span>
          {hasDiscount && cart && (
            <span
              className={
                discountPending
                  ? 'shrink-0 rounded-full bg-primary-fixed/50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-primary opacity-70 transition-opacity duration-150'
                  : 'shrink-0 rounded-full bg-primary-fixed/50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-primary transition-opacity duration-150'
              }
            >
              <RollingNumber
                fromSkeleton={resolvedDiscount}
                numericValue={Number(cart.discountTotal)}
                value={`−${formatMoney(cart.discountTotal, cart.currency)}`}
              />
            </span>
          )}
        </div>
        <span className="shrink-0 text-price-lg font-semibold tabular-nums text-on-surface">
          {cart ? (
            <RollingNumber
              align="right"
              fromSkeleton={resolvedTotal}
              minWidthClassName="min-w-[8ch]"
              numericValue={Number(cart.merchandiseNet)}
              value={formatMoney(cart.merchandiseNet, cart.currency)}
            />
          ) : (
            <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
          )}
        </span>
      </div>

      <CartCheckoutMobileNotice onReviewIssue={() => document.getElementById(feedbackId)?.focus()} />

      {blockerReason && (
        <p className="text-caption text-warning-foreground" role="status">
          {blockerReason}
        </p>
      )}

      <div className="flex items-center gap-2.5">
        <Link
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-surface-container-low px-5 text-label-md font-semibold text-on-surface press-chip hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/cart"
          onNavigate={onClose}
        >
          View bag
        </Link>
        {cart && cart.lines.length > 0 ? (
          <div className="min-w-0 flex-1 [&_button]:w-full">
            <CartCheckout
              cart={cart}
              busy={busy}
              optimisticOnly={optimisticOnly}
              compact
              refreshing={refreshing}
              hasIssue={hasIssue}
              onReviewIssue={() => document.getElementById(feedbackId)?.focus()}
              firstIssueId={issueFocusId}
              checkoutPending={checkoutPending}
              onPendingChange={onCheckoutPendingChange}
              getContinuationGuard={getContinuationGuard}
              onContinue={onClose}
            />
          </div>
        ) : (
          <Button
            type="button"
            disabled
            aria-busy="true"
            variant="primary-cta"
            className="min-h-11 min-w-0 flex-1 rounded-full"
          >
            Checkout
          </Button>
        )}
      </div>
    </div>
  );
}
