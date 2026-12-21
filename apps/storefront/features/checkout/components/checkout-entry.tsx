'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CheckoutSourceDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { cartStore } from '@/features/cart/browser-runtime';
import { readCheckoutAvailability, useCheckoutAvailability } from '../use-checkout-availability';
import { availableCheckoutMethods } from '../availability';
import { reviewIssue } from '../foundation-errors';

export function CheckoutEntry({
  source,
  handles = {},
  label,
  disabled = false,
  disabledReason,
  onPendingChange,
  onContinue,
  getContinuationGuard,
}: {
  source: CheckoutSourceDto | null;
  handles?: Readonly<Record<string, string>>;
  label: 'Buy now' | 'Checkout';
  disabled?: boolean;
  disabledReason?: string | undefined;
  onPendingChange?: (pending: boolean) => void;
  onContinue?: () => void;
  getContinuationGuard?: () => () => boolean;
}) {
  const router = useRouter(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [needsBagReview, setNeedsBagReview] = useState(false);
  const { methods, loading, error: availabilityError, refresh } = useCheckoutAvailability();
  const available = methods.length > 0;
  async function begin() {
    if (lock.current || !source || disabled || !available) return;
    const canContinue = getContinuationGuard?.();
    lock.current = true;
    setBusy(true);
    onPendingChange?.(true);
    setMessage('');
    setNeedsBagReview(false);
    try {
      const currentAvailability = await readCheckoutAvailability().catch(() => null);
      if (!currentAvailability) {
        setMessage('We could not check checkout availability. Try again.');
        return;
      }
      if (!availableCheckoutMethods(currentAvailability?.methods).length) {
        setMessage(
          source.kind === 'CART'
            ? 'Checkout is temporarily unavailable. Your bag is saved.'
            : 'Checkout is temporarily unavailable.',
        );
        return;
      }
      const { startReview } = await import('../foundation-runtime');
      await startReview(source, handles);
      if (canContinue && !canContinue()) {
        setMessage('Your bag is ready for checkout. Select Checkout to continue.');
        return;
      }
      onContinue?.();
      router.push('/checkout');
    } catch (error) {
      const issue = reviewIssue(error);
      const checkBag =
        source.kind === 'CART' && ['SOURCE_CHANGED', 'SOURCE_INELIGIBLE'].includes(issue.code);
      setNeedsBagReview(checkBag);
      setMessage(
        checkBag
          ? 'Your bag needs review. Check the current items before continuing.'
          : issue.message,
      );
    } finally {
      lock.current = false;
      setBusy(false);
      onPendingChange?.(false);
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      <Button
        variant={label === 'Checkout' ? 'primary' : 'outline'}
        fullWidth
        disabled={disabled || !source || !available || loading}
        loading={busy}
        onClick={() => void begin()}
      >
        {label}
      </Button>
      <div role="status" aria-live="polite" className="text-sm text-on-surface-variant">
        {loading
          ? 'Checking checkout availability…'
          : availabilityError
            ? 'We could not check checkout availability.'
            : !available
              ? label === 'Checkout'
                ? 'Checkout is temporarily unavailable. Your bag is saved.'
                : 'Checkout is temporarily unavailable.'
              : null}
      </div>
      {disabledReason && (
        <p role="status" className="text-sm text-on-surface-variant">
          {disabledReason}
        </p>
      )}
      {availabilityError && (
        <Button
          variant="ghost"
          onClick={() => {
            setMessage('');
            refresh();
          }}
        >
          Try checking again
        </Button>
      )}
      {message && (
        <p role="status" className="text-sm text-on-surface-variant">
          {message}
        </p>
      )}
      {needsBagReview && (
        <Button
          variant="ghost"
          onClick={() => {
            void cartStore.refresh().catch(() => undefined);
            setNeedsBagReview(false);
            setMessage('');
            onContinue?.();
            router.push('/cart');
          }}
        >
          Review bag
        </Button>
      )}
    </div>
  );
}
