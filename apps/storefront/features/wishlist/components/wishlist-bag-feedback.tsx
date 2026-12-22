'use client';

import Link from 'next/link';
import { isTransientCartIssue } from '@/features/cart/errors';
import { useCartSnapshot } from '@/features/cart/use-cart';

export function WishlistBagFeedback({
  id,
  engaged,
  message,
  onNavigate,
}: {
  id: string;
  engaged: boolean;
  message: string | null;
  onNavigate?: (() => void) | undefined;
}) {
  const cart = useCartSnapshot();
  const relevant = engaged || cart.pending?.command.kind === 'wishlist-transfer';
  const hasCritical = Boolean(
    message ||
      (relevant &&
        ((cart.issue && !isTransientCartIssue(cart.issue)) ||
          (cart.pending && !cart.recoveryPersisted))),
  );
  const text = message ?? (relevant ? (cart.issue?.message ?? cart.notice) : null);
  return (
    <div
      id={id}
      tabIndex={-1}
      className={hasCritical ? 'mx-auto max-w-7xl px-4 sm:px-6' : 'sr-only'}
    >
      <p
        role={cart.issue || message ? 'alert' : 'status'}
        className={
          hasCritical
            ? 'mt-4 rounded-xl border border-border bg-surface-container-low p-3 text-sm'
            : 'sr-only'
        }
      >
        {hasCritical ? (
          <>
            {text}
            {relevant && cart.pending && !cart.recoveryPersisted && (
              <span> Please keep this tab open until your update finishes.</span>
            )}
            {text && (
              <Link
                className="ml-2 inline-flex min-h-11 items-center font-semibold underline"
                href="/cart"
                onClick={() => onNavigate?.()}
              >
                {cart.pending ? 'Recover in your bag' : 'View bag'}
              </Link>
            )}
          </>
        ) : (
          text
        )}
      </p>
    </div>
  );
}
