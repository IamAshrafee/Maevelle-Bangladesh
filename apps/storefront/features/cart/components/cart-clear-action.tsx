'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cartStore } from '../browser-runtime';
import { useCartSnapshot } from '../use-cart';
import { cartIsBusy, type CartView } from '../types';

export function CartClearAction() {
  const [observed, setObserved] = useState<Pick<CartView, 'ownerContext' | 'version'> | null>(null);
  const state = useCartSnapshot();
  const cart = state.confirmed;
  const changed =
    observed !== null &&
    (cart?.ownerContext !== observed.ownerContext || cart.version !== observed.version);
  return (
    <>
      <Button
        className="rounded-full text-on-surface-variant hover:text-danger"
        size="sm"
        variant="ghost"
        disabled={!cart || cartIsBusy(state)}
        onClick={() => {
          if (cart) setObserved({ ownerContext: cart.ownerContext, version: cart.version });
        }}
      >
        Clear bag
      </Button>
      <ConfirmDialog
        open={observed !== null}
        onClose={() => setObserved(null)}
        title="Clear your bag?"
        confirmLabel="Clear items and coupons"
        placement="bottom-sheet"
        fallbackFocusId="cart-heading"
        confirmDisabled={changed || cartIsBusy(state)}
        onConfirm={async () => {
          if (observed) await cartStore.clearCart(observed);
        }}
      >
        {changed ? (
          <p role="status">
            Your bag changed. Close this confirmation and review your bag before clearing it.
          </p>
        ) : (
          <p>This removes all items and selected coupons from your bag.</p>
        )}
      </ConfirmDialog>
    </>
  );
}
