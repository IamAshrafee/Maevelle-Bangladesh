'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ShoppingBagIcon } from '@/components/ui/icons';
import { CartLine } from '@/features/cart/components/cart-line';
import { CartFeedback } from '@/features/cart/components/cart-feedback';
import { CartDrawerSummary } from '@/features/cart/components/cart-drawer-summary';
import { CartCheckout } from '@/features/cart/components/cart-checkout';
import { firstProblemLineIndex } from '@/features/cart/checkout-readiness';
import { cartStore } from '@/features/cart/browser-runtime';
import { isTransientCartIssue } from '@/features/cart/errors';
import { cartIsBusy, confirmedCartCount, type CartView } from '@/features/cart/types';
import { useCartObservation } from '@/features/cart/use-cart-observation';
import { useCartSnapshot } from '@/features/cart/use-cart';

export function CartDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [retained, setRetained] = useState(isOpen);
  const [checkoutPending, setCheckoutPending] = useState(false);
  useEffect(() => {
    if (isOpen) {
      setRetained(true);
      return;
    }
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150;
    const timer = window.setTimeout(() => setRetained(false), duration);
    return () => window.clearTimeout(timer);
  }, [isOpen]);
  return isOpen || retained || checkoutPending ? (
    <BagDrawerView
      isOpen={isOpen}
      onClose={onClose}
      checkoutPending={checkoutPending}
      onCheckoutPendingChange={setCheckoutPending}
    />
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
  const title = useId();
  const feedbackId = useId();
  const navigationGeneration = useRef(0);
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
  const cart = snapshot.confirmed;
  const count = confirmedCartCount(snapshot);
  const busy = cartIsBusy(snapshot);
  const hasCriticalIssue = Boolean(snapshot.issue && !isTransientCartIssue(snapshot.issue));
  const issueIndex = firstProblemLineIndex(cart);
  const issueFocusId = issueIndex >= 0 ? `${title}-line-${issueIndex}` : undefined;
  useCartObservation(snapshot.owner, 'DRAWER', isOpen);
  useEffect(() => {
    if (!isOpen) return;
    const releaseSurface = cartStore.acquireActiveSurface();
    void cartStore.refresh().catch(() => undefined);
    return releaseSurface;
  }, [isOpen]);
  return (
    <ModalDialog
      open={isOpen}
      title="Shopping bag"
      headingId={title}
      placement="responsive-sheet"
      swipeToClose
      onClose={close}
      fallbackFocusSelector="[data-shopping-bag-trigger]"
      description={count === null ? null : <p>Items in bag · {count}</p>}
      footer={
        <BagDrawerFooter
          cart={cart}
          busy={busy}
          refreshing={snapshot.sync === 'refreshing'}
          hasIssue={hasCriticalIssue}
          empty={
            snapshot.mode === 'empty' ||
            Boolean(cart && !cart.lines.length && !cart.appliedCoupons.length)
          }
          onClose={close}
          checkoutPending={checkoutPending}
          onCheckoutPendingChange={onCheckoutPendingChange}
          getContinuationGuard={getContinuationGuard}
          issueFocusId={issueFocusId}
          feedbackId={feedbackId}
        />
      }
    >
      {snapshot.sync === 'refreshing' && snapshot.confirmed && !hasCriticalIssue && (
        <div
          aria-hidden="true"
          className="pointer-events-none sticky top-0 z-10 -mb-0.5 h-0.5 w-full overflow-hidden bg-primary/15"
        >
          <div className="h-full w-full origin-left bg-primary/60 animate-pulse" />
        </div>
      )}
      {hasCriticalIssue && (
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border-subtle bg-surface-container-lowest py-2 text-sm">
          <span>Please check your bag message.</span>
          <button
            type="button"
            className="min-h-11 shrink-0 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => document.getElementById(feedbackId)?.focus()}
          >
            Review message
          </button>
        </div>
      )}
      <CartFeedback surface="drawer" onNavigate={close} feedbackId={feedbackId} />
      {cart?.lines.length ? (
        <div key={cart.ownerContext}>
          <div className="divide-y divide-border-subtle">
            {cart.lines.map((line, index) => (
              <CartLine
                busy={busy}
                cart={cart}
                key={line.id}
                line={line}
                fallbackFocusId={title}
                onNavigate={close}
                focusId={`${title}-line-${index}`}
                confirmationPlacement="bottom-sheet"
              />
            ))}
          </div>
        </div>
      ) : (
        (cart || snapshot.mode === 'empty') && (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <span
              aria-hidden="true"
              className="grid size-14 place-items-center rounded-full bg-primary-subtle text-primary"
            >
              <ShoppingBagIcon size={26} />
            </span>
            <h3 className="font-serif text-xl font-semibold">
              {hasCriticalIssue ? 'Check your bag' : 'Your bag is empty'}
            </h3>
            <p className="max-w-xs text-sm text-on-surface-variant">
              {hasCriticalIssue
                ? 'Please read the message above to continue.'
                : 'Explore the collection and add something you love.'}
            </p>
            {hasCriticalIssue ? (
              <button
                type="button"
                className="min-h-12 font-semibold text-primary underline underline-offset-4"
                onClick={() => document.getElementById(feedbackId)?.focus()}
              >
                Review bag message
              </button>
            ) : (
              <Link
                className="mt-1 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href="/shop"
                onNavigate={close}
              >
                Continue shopping
              </Link>
            )}
          </div>
        )
      )}
    </ModalDialog>
  );
}

function BagDrawerFooter({
  cart,
  busy,
  refreshing,
  hasIssue,
  empty,
  onClose,
  issueFocusId,
  checkoutPending,
  onCheckoutPendingChange,
  getContinuationGuard,
  feedbackId,
}: {
  cart: CartView | null;
  busy: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  empty: boolean;
  onClose: () => void;
  issueFocusId?: string | undefined;
  checkoutPending: boolean;
  onCheckoutPendingChange: (pending: boolean) => void;
  getContinuationGuard: () => () => boolean;
  feedbackId: string;
}) {
  if (empty) return null;
  return (
    <footer
      aria-label="Bag checkout actions"
      className="max-h-[min(40dvh,20rem)] shrink-0 space-y-2 overflow-y-auto overscroll-contain border-t border-border-subtle py-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] [@media(max-height:36rem)]:max-h-none [@media(max-height:36rem)]:overflow-visible"
    >
      {cart && (
        <CartDrawerSummary
          key={cart.ownerContext}
          cart={cart}
          busy={busy || checkoutPending}
          onReviewIssue={() => document.getElementById(feedbackId)?.focus()}
        />
      )}
      {cart && cart.lines.length > 0 && (
        <CartCheckout
          cart={cart}
          busy={busy}
          refreshing={refreshing}
          hasIssue={hasIssue}
          onReviewIssue={() => document.getElementById(feedbackId)?.focus()}
          firstIssueId={issueFocusId}
          checkoutPending={checkoutPending}
          onPendingChange={onCheckoutPendingChange}
          getContinuationGuard={getContinuationGuard}
          onContinue={onClose}
        />
      )}
      <Link
        className="flex min-h-12 items-center justify-center rounded-xl border border-border px-4 font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href="/cart"
        onNavigate={onClose}
      >
        View bag
      </Link>
    </footer>
  );
}
