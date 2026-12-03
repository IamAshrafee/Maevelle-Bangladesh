'use client';

import { CheckoutEntry } from '@/features/checkout/components/checkout-entry';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { CartLine } from '@/features/cart/components/cart-line';
import { CartFeedback } from '@/features/cart/components/cart-feedback';
import { cartStore } from '@/features/cart/browser-runtime';
import { cartIsBusy, confirmedCartCount, type CartView } from '@/features/cart/types';
import { useCartObservation } from '@/features/cart/use-cart-observation';
import { useCartSnapshot } from '@/features/cart/use-cart';
import { formatMoney } from '@/lib/format/money';

export function CartDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [retained, setRetained] = useState(isOpen);
  useEffect(() => {
    if (isOpen) {
      setRetained(true);
      return;
    }
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150;
    const timer = window.setTimeout(() => setRetained(false), duration);
    return () => window.clearTimeout(timer);
  }, [isOpen]);
  return isOpen || retained ? <BagDrawerView isOpen={isOpen} onClose={onClose} /> : null;
}

function BagDrawerView({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const title = useId();
  const snapshot = useCartSnapshot();
  const cart = snapshot.confirmed;
  const count = confirmedCartCount(snapshot);
  const busy = cartIsBusy(snapshot);
  useCartObservation(snapshot.owner, 'DRAWER', isOpen);
  useEffect(() => {
    if (isOpen) void cartStore.refresh().catch(() => undefined);
  }, [isOpen]);
  return (
    <ModalDialog
      open={isOpen}
      title="Shopping bag"
      headingId={title}
      placement="responsive-sheet"
      onClose={onClose}
      fallbackFocusSelector="[data-shopping-bag-trigger]"
      description={count === null ? null : <p>Items in bag · {count}</p>}
      footer={<BagDrawerFooter cart={cart} busy={busy} onClose={onClose} />}
    >
      <CartFeedback surface="drawer" onNavigate={onClose} />
      {cart?.lines.length ? (
        <div className="divide-y divide-border-subtle" key={cart.ownerContext}>
          {cart.lines.map((line) => (
            <CartLine
              busy={busy}
              cart={cart}
              key={line.id}
              line={line}
              fallbackFocusId={title}
              onNavigate={onClose}
              surface="drawer"
            />
          ))}
        </div>
      ) : (
        (cart || snapshot.mode === 'empty') && (
          <div className="space-y-3 py-6 text-center">
            <p className="text-sm text-on-surface-variant">There are no items in your bag.</p>
            <Link
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border-subtle px-4 text-sm font-semibold text-primary transition-[background-color,transform] duration-150 hover:bg-surface-container active:scale-98"
              href="/categories"
              onClick={onClose}
            >
              Continue shopping
            </Link>
          </div>
        )
      )}
    </ModalDialog>
  );
}

function BagDrawerFooter({
  cart,
  busy,
  onClose,
}: {
  cart: CartView | null;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <footer className="shrink-0 space-y-2 border-t border-border-subtle px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
      {cart && (
        <p className="flex flex-wrap justify-between gap-x-3 text-sm font-semibold tabular-nums">
          <span>Merchandise total</span>
          <span>{formatMoney(cart.merchandiseNet, cart.currency)}</span>
        </p>
      )}
      <Link
        className="flex min-h-12 items-center justify-center rounded-xl border border-border px-4 font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container-low"
        href="/cart"
        onClick={onClose}
      >
        View bag
      </Link>
      {cart && cart.lines.length > 0 && (
        <CheckoutEntry
          disabled={busy || !cart.commerceReview?.merchandiseReady}
          handles={Object.fromEntries(
            cart.lines
              .filter((line) => line.productHandle)
              .map((line) => [line.variantId, line.productHandle]),
          )}
          label="Checkout"
          onContinue={onClose}
          source={{ kind: 'CART', cartId: cart.id, cartRevision: cart.intentRevision }}
        />
      )}
    </footer>
  );
}
