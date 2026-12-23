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
        <div className="space-y-2.5">
          <p className="text-body-sm text-on-surface-variant">
            {state.pending
              ? `We couldn't confirm ${actionNames[state.pending.command.kind]}. `
              : ''}
            {state.issue?.recovery === 'review'
              ? 'Check your bag before trying again.'
              : state.issue?.recovery === 'sign-in'
                ? 'Sign in to check this change, or stop checking and open your bag.'
                : 'It may already be saved. Checking now won’t add it twice.'}
          </p>
          {clock < retryAt && (
            <p className="text-caption text-on-surface-variant" role="status">
              Please wait a moment before trying again.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="rounded-full"
              disabled={
                waiting || state.issue?.recovery === 'review' || state.issue?.recovery === 'sign-in'
              }
              onClick={() => void act(() => cartStore.retryPending())}
            >
              Check the result
            </Button>
            <Button
              size="sm"
              className="rounded-full"
              variant="outline"
              disabled={acting}
              onClick={() => setConfirmation('stop')}
            >
              Stop checking
            </Button>
          </div>
        </div>
      ) : null}
      {canReset ? (
        <Button
          size="sm"
          className="rounded-full"
          variant="outline"
          disabled={waiting}
          onClick={() => setConfirmation('reset')}
        >
          Start a fresh bag
        </Button>
      ) : null}
      {state.sync === 'resetting' ? (
        <p className="mt-3">Getting your fresh bag ready…</p>
      ) : null}
      <ConfirmDialog
        open={confirmation !== null}
        onClose={() => setConfirmation(null)}
        title={
          confirmation === 'stop' ? 'Stop checking this update?' : 'Start a fresh bag?'
        }
        confirmLabel={confirmation === 'stop' ? 'Stop checking' : 'Start fresh'}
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
            This update may already be saved. Check your bag first before trying again so nothing
            gets added twice.
          </p>
        ) : (
          <p>
            This disconnects your old bag from this browser and starts fresh next time you add an
            item. Please close other tabs first.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
