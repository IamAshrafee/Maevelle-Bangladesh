'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cartStore } from '../browser-runtime';
import { useCartObservation } from '../use-cart-observation';
import type { CartCommand, CartSnapshot } from '../types';

const actionNames: Record<CartCommand['kind'], string> = {
  add: 'adding the item',
  set: 'changing the quantity',
  replace: 'changing the selection',
  remove: 'removing the item',
  clear: 'clearing the bag',
  'apply-coupon': 'applying the coupon',
  'remove-coupon': 'removing the coupon',
  merge: 'combining the bags',
  'wishlist-transfer': 'adding saved items',
};

export function CartRecoveryActions({
  state,
  acting,
  act,
  fallbackFocusId,
  trackRecovery,
}: {
  state: CartSnapshot;
  acting: boolean;
  act(task: () => Promise<unknown>): Promise<void>;
  fallbackFocusId: string;
  trackRecovery: boolean;
}) {
  const [confirmation, setConfirmation] = useState<'reset' | 'stop' | null>(null);
  const pending = Boolean(state.pending) && !['pending', 'resetting'].includes(state.sync);
  const canReset =
    state.owner === 'guest' &&
    state.mode === 'expired' &&
    !state.pending &&
    state.sync !== 'resetting';
  const retryAt = state.issue?.retryAt ?? 0;
  useCartObservation(state.owner, 'RECOVERY', trackRecovery && (pending || canReset));
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.max(0, Math.min(2147483647, retryAt - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [retryAt]);
  const waiting = acting || clock < retryAt;
  return (
    <>
      {pending ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm">
            {state.pending
              ? `We could not confirm ${actionNames[state.pending.command.kind]}. `
              : ''}
            {state.issue?.recovery === 'review'
              ? 'Review your bag before trying the change again.'
              : state.issue?.recovery === 'sign-in'
                ? 'Sign in to check this change, or stop checking and review your bag.'
                : 'It may already be saved. Checking safely retries the same change so it can finish without applying it twice.'}
          </p>
          {clock < retryAt && (
            <p className="text-sm" role="status">
              Please wait a moment before checking again.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={
                waiting || state.issue?.recovery === 'review' || state.issue?.recovery === 'sign-in'
              }
              onClick={() => void act(() => cartStore.retryPending())}
            >
              Check the result
            </Button>
            <Button variant="outline" disabled={acting} onClick={() => setConfirmation('stop')}>
              Stop checking and review
            </Button>
          </div>
        </div>
      ) : null}
      {canReset ? (
        <Button
          className="mt-3"
          variant="outline"
          disabled={waiting}
          onClick={() => setConfirmation('reset')}
        >
          Start a new bag on this browser
        </Button>
      ) : null}
      {state.sync === 'resetting' ? (
        <p className="mt-3">Waiting for earlier requests and checking this browser’s session…</p>
      ) : null}
      <ConfirmDialog
        open={confirmation !== null}
        onClose={() => setConfirmation(null)}
        title={
          confirmation === 'stop'
            ? 'Stop checking this change?'
            : 'Start a new bag on this browser?'
        }
        confirmLabel={
          confirmation === 'stop' ? 'Stop checking' : 'Forget this browser’s bag session'
        }
        fallbackFocusId={fallbackFocusId}
        onConfirm={() =>
          act(async () => {
            if (confirmation === 'stop') cartStore.stopRetrying();
            else await cartStore.forgetSession();
          })
        }
      >
        {confirmation === 'stop' ? (
          <p>
            This change may already be saved. Stopping the check does not undo it. Review your bag
            before trying again; repeating the change could apply it twice.
          </p>
        ) : (
          <p>
            This forgets this browser’s access to its bags. Stored bags are not deleted, and
            previously inaccessible contents may not return. Close other shopping tabs first. A new
            bag is created only when you next choose an item.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
