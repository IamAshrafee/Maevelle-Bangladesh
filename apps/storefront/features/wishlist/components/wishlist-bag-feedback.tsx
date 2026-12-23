'use client';

import Link from 'next/link';
import { Container } from '@/components/layout/container';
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
    <div id={id} tabIndex={-1} className={hasCritical ? 'pt-4' : 'sr-only'}>
      {hasCritical ? (
        <Container>
          <p
            className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-subtle px-4 py-3 text-body-sm text-warning-foreground"
            role={cart.issue || message ? 'alert' : 'status'}
          >
            <span className="flex-1">
              {text}
              {relevant && cart.pending && !cart.recoveryPersisted && (
                <span> Please keep this tab open until your update finishes.</span>
              )}
            </span>
            {text && (
              <Link
                className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-surface-container-lowest px-4 text-label-sm font-semibold text-primary transition-colors hover:bg-surface-container"
                href="/cart"
                onClick={() => onNavigate?.()}
              >
                {cart.pending ? 'Recover in bag' : 'View bag'}
              </Link>
            )}
          </p>
        </Container>
      ) : (
        <p className="sr-only" role={cart.issue || message ? 'alert' : 'status'}>
          {text}
        </p>
      )}
    </div>
  );
}
