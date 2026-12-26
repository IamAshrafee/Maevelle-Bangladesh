'use client';

import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';
import {
  AnimatePresence,
  AnimatedListRow,
  RollingNumber,
  useResolvedFromSkeleton,
} from '@/components/motion/storefront-motion';
import { Container } from '@/components/layout/container';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { ArrowLeftIcon, HeartIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import {
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
  formatPieceCount,
} from '@/features/catalog/components/listing-layout';
import { formatMoney } from '@/lib/format/money';
import { cartStore } from '../browser-runtime';
import { firstProblemLineIndex } from '../checkout-readiness';
import { isTransientCartIssue } from '../errors';
import {
  cartDiscountPending,
  cartHasOptimisticPending,
  cartIsBusy,
  cartSessionLocked,
  confirmedCartCount,
  displayCart,
} from '../types';
import { useCartSnapshot } from '../use-cart';
import { useCartCouponAnchor } from '../use-cart-coupon-anchor';
import { useCartObservation } from '../use-cart-observation';
import { CartCheckout, CartCheckoutMobileNotice, CartCheckoutScope } from './cart-checkout';
import { CartClearAction } from './cart-clear-action';
import { CartFeedback } from './cart-feedback';
import { CartLine } from './cart-line';
import { CartLoading } from './cart-loading';
import { CartSummary } from './cart-summary';

export function CartPageView() {
  const snapshot = useCartSnapshot();
  const { count: wishlistCount, mode: wishlistMode } = useWishlistSummary();
  const showWishlistBridge =
    wishlistCount > 0 && wishlistMode !== 'resolving' && wishlistMode !== 'expired';
  const itemPrefix = useId();
  const mainRef = useRef<HTMLElement>(null);
  const mobileBarRef = useRef<HTMLDivElement>(null);
  useCartObservation(snapshot.owner, 'PAGE', true);
  useEffect(() => {
    void cartStore.refresh().catch(() => undefined);
  }, []);

  const cart = displayCart(snapshot);
  const cartContext = cart?.ownerContext;
  useCartCouponAnchor(cartContext);
  const busy = cartIsBusy(snapshot);
  const sessionLocked = cartSessionLocked(snapshot);
  const optimisticPending = cartHasOptimisticPending(snapshot);
  const discountPending = cartDiscountPending(snapshot);
  const resolvedTotal = useResolvedFromSkeleton(discountPending);
  const isChecking =
    snapshot.sync === 'refreshing' ||
    snapshot.sync === 'pending' ||
    snapshot.sync === 'resetting';
  const hasCriticalIssue = Boolean(snapshot.issue && !isTransientCartIssue(snapshot.issue));
  const loading = snapshot.mode === 'loading' || snapshot.mode === 'idle';
  const empty = !cart?.lines.length && !cart?.appliedCoupons.length && !optimisticPending;
  const itemCount = confirmedCartCount(snapshot);
  const hasLines = Boolean(cart && cart.lines.length > 0);
  const firstIssueIndex = firstProblemLineIndex(cart);
  const firstIssueId = firstIssueIndex >= 0 ? `${itemPrefix}-line-${firstIssueIndex}` : undefined;
  const reviewMessage = () => document.getElementById('cart-feedback')?.focus();

  // Keep bottom clearance synchronized with the actual mobile sticky bar height.
  useEffect(() => {
    const main = mainRef.current;
    const bar = mobileBarRef.current;
    if (!main || !bar || !hasLines) {
      main?.style.removeProperty('--cart-bar-height');
      return;
    }
    const sync = () => {
      main.style.setProperty('--cart-bar-height', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      main.style.removeProperty('--cart-bar-height');
    };
  }, [hasLines]);

  const content = (
    <>
      <Container
        className={
          hasLines
            ? 'py-5 pb-[calc(var(--cart-bar-height,5.5rem)+1.5rem)] sm:py-8 md:py-10 lg:pb-10'
            : 'py-5 sm:py-8 md:py-10'
        }
      >
        <header className="relative mb-5 border-b border-border-subtle pb-4 sm:mb-7 sm:pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h1
                id="cart-heading"
                tabIndex={-1}
                className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface outline-none sm:text-[2.25rem]"
              >
                {snapshot.owner === 'account' ? 'Your account bag' : 'Your shopping bag'}
              </h1>
              {cart && itemCount !== null ? (
                <p className="inline-flex items-baseline gap-1 text-body-sm tabular-nums text-on-surface-variant">
                  <RollingNumber numericValue={itemCount} value={itemCount} />
                  <span>{itemCount === 1 ? 'piece in bag' : 'pieces in bag'}</span>
                </p>
              ) : loading ? (
                <p className="text-body-sm tabular-nums text-on-surface-variant">
                  <InlineTokenSkeleton preset="count-phrase" srLabel="Loading item count" /> in bag
                </p>
              ) : null}
            </div>
            {snapshot.owner === 'account' && (
              <Link
                href="/cart/merge"
                className="inline-flex min-h-10 shrink-0 items-center rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface press-chip hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Review guest bags
              </Link>
            )}
          </div>
          {snapshot.owner === 'account' && (
            <p className="mt-1.5 text-caption text-on-surface-variant">
              Your selections are saved to this account.
            </p>
          )}
          <TopProgressActivity
            active={Boolean(cart && isChecking)}
            activeLabel="Checking latest prices and stock…"
            doneLabel="Bag prices and stock are up to date."
          />
        </header>

        <CartFeedback surface="page" />

        {loading && !cart ? (
          <CartLoading />
        ) : hasCriticalIssue && !cart ? null : empty ? (
          <section className="mx-auto flex max-w-md flex-col items-center space-y-4 rounded-3xl bg-surface-container-low/80 px-6 py-12 text-center sm:px-10 sm:py-14">
            <span
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised"
            >
              <ShoppingBagIcon size={26} />
            </span>
            <div className="space-y-1.5">
              <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
                {loading
                  ? 'Opening your bag'
                  : hasCriticalIssue
                    ? 'Bag temporarily unavailable'
                    : cart || snapshot.mode === 'empty'
                      ? 'Your bag is empty'
                      : 'Check your bag'}
              </h2>
              <p
                className="text-body-sm leading-relaxed text-on-surface-variant"
                role={loading ? 'status' : undefined}
              >
                {loading
                  ? 'Loading your bag…'
                  : hasCriticalIssue
                    ? "Couldn't load your bag right now. Please check the message above."
                    : cart || snapshot.mode === 'empty'
                      ? 'Your bag is empty. Explore the collection to add pieces you love.'
                      : "Your bag isn't available right now."}
              </p>
            </div>
            {!loading && !hasCriticalIssue && (cart || snapshot.mode === 'empty') && (
              <div className="flex flex-col items-center gap-2.5 pt-1">
                <Link className={catalogPrimaryPillLinkStyle} href="/shop">
                  Explore all pieces
                </Link>
                {showWishlistBridge ? (
                  <Link
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-surface-container-lowest px-5 text-label-md font-semibold text-on-surface press-chip hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href="/wishlist"
                  >
                    <HeartIcon aria-hidden="true" className="text-primary" size={14} />
                    <span className="tabular-nums">
                      View {wishlistCount} saved in Wishlist
                    </span>
                  </Link>
                ) : null}
                <Link className={catalogQuietLinkStyle} href="/categories">
                  Browse categories
                </Link>
              </div>
            )}
            {!loading && hasCriticalIssue && (
              <button
                type="button"
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                onClick={reviewMessage}
              >
                Review bag message
              </button>
            )}
            {!loading && !hasCriticalIssue && !cart && snapshot.mode !== 'empty' && (
              <button
                type="button"
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                onClick={() => void cartStore.reconcile().catch(() => undefined)}
              >
                Check bag again
              </button>
            )}
          </section>
        ) : (
          cart && (
            <div
              className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8"
              key={cart.ownerContext}
            >
              <div className="min-w-0 space-y-3 lg:col-span-8">
                <section
                  aria-label="Bag items"
                  className="min-w-0 divide-y divide-border-subtle rounded-3xl border border-border-subtle bg-surface-container-lowest px-4 sm:px-6"
                >
                  <header className="flex items-baseline justify-between gap-4 py-3.5 sm:py-4 lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_7.5rem]">
                    <h2 className="font-serif text-xl font-semibold text-on-surface lg:font-sans lg:text-label-sm lg:font-semibold lg:tracking-[0.12em] lg:text-on-surface-variant lg:uppercase">
                      Bag items
                    </h2>
                    <span
                      aria-hidden="true"
                      className="hidden text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase lg:block"
                    >
                      Quantity
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden text-end text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase lg:block"
                    >
                      Total
                    </span>
                    {itemCount !== null && (
                      <span className="text-caption tabular-nums text-on-surface-variant lg:hidden">
                        {formatPieceCount(itemCount)}
                      </span>
                    )}
                  </header>
                  {cart.lines.length ? (
                    <AnimatePresence initial={false}>
                      {cart.lines.map((line, index) => (
                        <AnimatedListRow key={line.id}>
                          <CartLine
                            cart={cart}
                            line={line}
                            busy={sessionLocked}
                            eagerImage={index < 2}
                            fallbackFocusId="cart-heading"
                            focusId={`${itemPrefix}-line-${index}`}
                            confirmationPlacement="bottom-sheet"
                            layout="page"
                            hasCartIssue={hasCriticalIssue}
                            onReviewIssue={reviewMessage}
                          />
                        </AnimatedListRow>
                      ))}
                    </AnimatePresence>
                  ) : (
                    <p className="py-6 text-body-sm text-on-surface-variant">
                      {cart.appliedCoupons?.length
                        ? 'Your bag has coupons but no items.'
                        : 'Your bag is empty.'}
                    </p>
                  )}
                </section>

                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <Link
                    className="inline-flex min-h-9 items-center gap-1.5 text-label-md font-semibold text-primary transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href="/shop"
                  >
                    <ArrowLeftIcon aria-hidden="true" size={15} />
                    <span>Continue shopping</span>
                  </Link>
                  <CartClearAction />
                </div>
              </div>

              <CartSummary
                cart={cart}
                busy={busy}
                optimisticOnly={optimisticPending}
                discountPending={discountPending}
                refreshing={snapshot.sync === 'refreshing'}
                hasIssue={hasCriticalIssue}
                hideCheckoutOnMobile={hasLines}
                onReviewIssue={reviewMessage}
                firstIssueId={firstIssueId}
              />
            </div>
          )
        )}
      </Container>

      {hasLines && cart && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-surface/95 pt-2.5 pr-[max(0.75rem,env(safe-area-inset-right,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] shadow-floating backdrop-blur-md sm:px-gutter-desktop lg:hidden"
          data-storefront-bottom-controls
          ref={mobileBarRef}
        >
          <div className="mx-auto max-w-storefront space-y-1.5">
            <CartCheckoutMobileNotice onReviewIssue={reviewMessage} />
            <div className="flex items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-caption text-on-surface-variant">
                    {hasCriticalIssue ? 'Last confirmed merchandise total' : 'Merchandise total'}
                  </span>
                  <a
                    href="#bag-summary"
                    className="shrink-0 text-caption font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    Details
                  </a>
                </div>
                <p
                  className={
                    discountPending
                      ? 'text-price-md font-semibold leading-tight tabular-nums text-on-surface opacity-70 transition-opacity duration-150'
                      : 'text-price-md font-semibold leading-tight tabular-nums text-on-surface transition-opacity duration-150'
                  }
                >
                  <RollingNumber
                    align="left"
                    fromSkeleton={resolvedTotal}
                    minWidthClassName="min-w-[8ch]"
                    numericValue={Number(cart.merchandiseNet)}
                    value={formatMoney(cart.merchandiseNet, cart.currency)}
                  />
                </p>
              </div>
              <CartCheckout
                cart={cart}
                busy={busy}
                optimisticOnly={optimisticPending}
                compact
                refreshing={snapshot.sync === 'refreshing'}
                hasIssue={hasCriticalIssue}
                onReviewIssue={reviewMessage}
                firstIssueId={firstIssueId}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );

  return (
    <main className="min-h-[60svh] bg-surface" ref={mainRef}>
      {hasLines ? <CartCheckoutScope>{content}</CartCheckoutScope> : content}
    </main>
  );
}
