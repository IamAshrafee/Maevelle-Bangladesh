'use client';

import Link from 'next/link';
import { ShoppingBagIcon } from '@/components/ui/icons';
import { CartClearAction } from './cart-clear-action';
import { CartLine } from './cart-line';
import { CartLoading } from './cart-loading';
import { CartSummary } from './cart-summary';
import { cartIsBusy, confirmedCartCount } from '../types';
import { useEffect, useId } from 'react';
import { cartStore } from '../browser-runtime';
import { isTransientCartIssue } from '../errors';
import { useCartObservation } from '../use-cart-observation';
import { useCartSnapshot } from '../use-cart';
import { formatMoney } from '@/lib/format/money';
import { useCartCouponAnchor } from '../use-cart-coupon-anchor';
import { firstProblemLineIndex } from '../checkout-readiness';

export function CartPageView() {
  const snapshot = useCartSnapshot();
  const itemPrefix = useId();
  useCartObservation(snapshot.owner, 'PAGE', true);
  useEffect(() => {
    void cartStore.refresh().catch(() => undefined);
  }, []);
  const cart = snapshot.confirmed;
  const cartContext = cart?.ownerContext;
  useCartCouponAnchor(cartContext);
  const busy = cartIsBusy(snapshot);
  const hasCriticalIssue = Boolean(snapshot.issue && !isTransientCartIssue(snapshot.issue));
  const loading = snapshot.mode === 'loading' || snapshot.mode === 'idle';
  const empty = !cart?.lines.length && !cart?.appliedCoupons.length;
  const firstIssueIndex = firstProblemLineIndex(cart);
  const firstIssueId = firstIssueIndex >= 0 ? `${itemPrefix}-line-${firstIssueIndex}` : undefined;
  const reviewMessage = () => document.getElementById('cart-feedback')?.focus();

  return (
    <main className="mx-auto min-h-[60vh] max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
        <div>
          <h1
            id="cart-heading"
            tabIndex={-1}
            className="font-serif text-3xl font-semibold text-on-surface"
          >
            {snapshot.owner === 'account' ? 'Your account bag' : 'Your shopping bag'}
          </h1>
          {cart && (
            <p className="mt-1 text-sm text-on-surface-variant">
              Items in bag · {confirmedCartCount(snapshot)}
            </p>
          )}
        </div>
      </header>

      {cart && snapshot.sync === 'refreshing' && (
        <p role="status" className="mb-4 text-sm text-on-surface-variant">
          Checking latest prices and stock…
        </p>
      )}

      {hasCriticalIssue && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-container-low px-4 py-2 text-sm">
          <span>
            {cart
              ? 'Showing your last saved bag. Prices or stock may have changed.'
              : 'Please check the bag message before continuing.'}
          </span>
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={reviewMessage}
          >
            Review bag message
          </button>
        </div>
      )}

      {snapshot.owner === 'account' && (
        <aside className="mb-6 flex flex-wrap items-center justify-between gap-x-4 rounded-2xl border border-border-subtle px-4 py-2 sm:px-6">
          <p className="text-sm text-on-surface-variant">
            Your selections are saved to this account.
          </p>
          <Link
            href="/cart/merge"
            className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-4"
          >
            Review guest bags
          </Link>
        </aside>
      )}

      {cart && cart.lines.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border-subtle bg-surface-container-lowest px-4 py-3 lg:hidden">
          <div className="text-sm">
            <p className="text-on-surface-variant">
              {hasCriticalIssue ? 'Last confirmed merchandise total' : 'Merchandise total'}
            </p>
            <p className="font-semibold tabular-nums">
              {formatMoney(cart.merchandiseNet, cart.currency)}
            </p>
          </div>
          <a
            href="#bag-summary"
            className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Review total &amp; checkout
          </a>
        </div>
      )}

      {loading && !cart ? (
        <CartLoading />
      ) : empty ? (
        <section className="mx-auto max-w-lg space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-6 text-center sm:p-10">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary-subtle text-primary">
            <ShoppingBagIcon size={26} />
          </span>
          <p className="text-on-surface-variant" role={loading ? 'status' : undefined}>
            {loading
              ? 'Loading your bag…'
              : hasCriticalIssue
                ? "Couldn't load your bag right now. Please check the message above."
                : cart || snapshot.mode === 'empty'
                  ? 'Your bag is empty.'
                  : "Your bag isn't available right now."}
          </p>
          {!loading && !hasCriticalIssue && (cart || snapshot.mode === 'empty') && (
            <Link
              className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-4"
              href="/shop"
            >
              Continue shopping
            </Link>
          )}
          {!loading && hasCriticalIssue && (
            <button
              type="button"
              className="min-h-12 font-semibold text-primary underline underline-offset-4"
              onClick={reviewMessage}
            >
              Review bag message
            </button>
          )}
          {!loading && !hasCriticalIssue && !cart && snapshot.mode !== 'empty' && (
            <button
              type="button"
              className="min-h-12 font-semibold text-primary underline underline-offset-4"
              onClick={() => void cartStore.reconcile().catch(() => undefined)}
            >
              Check bag again
            </button>
          )}
        </section>
      ) : (
        cart && (
          <div
            className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
            key={cart.ownerContext}
          >
            <section
              aria-label="Bag items"
              className="min-w-0 divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-container-lowest px-4 sm:px-6"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 py-2">
                <h2 className="font-serif text-xl font-semibold">Bag items</h2>
                <CartClearAction />
              </header>
              {cart.lines.length ? (
                cart.lines.map((line, index) => (
                  <CartLine
                    key={line.id}
                    cart={cart}
                    line={line}
                    busy={busy}
                    fallbackFocusId="cart-heading"
                    focusId={`${itemPrefix}-line-${index}`}
                    confirmationPlacement="bottom-sheet"
                    layout="page"
                    hasCartIssue={hasCriticalIssue}
                    onReviewIssue={reviewMessage}
                  />
                ))
              ) : (
                <p className="py-4 text-sm text-on-surface-variant">
                  Your bag has coupons but no items.
                </p>
              )}
            </section>
            <CartSummary
              cart={cart}
              busy={busy}
              refreshing={snapshot.sync === 'refreshing'}
              hasIssue={hasCriticalIssue}
              onReviewIssue={reviewMessage}
              firstIssueId={firstIssueId}
            />
          </div>
        )
      )}
    </main>
  );
}
