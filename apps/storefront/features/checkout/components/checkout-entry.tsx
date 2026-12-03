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
  onPendingChange,
  onContinue,
}: {
  source: CheckoutSourceDto | null;
  handles?: Readonly<Record<string, string>>;
  label: 'Buy now' | 'Checkout';
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onContinue?: () => void;
}) {
  const router = useRouter(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [needsBagReview, setNeedsBagReview] = useState(false);
  const { methods, loading } = useCheckoutAvailability();
  const available = methods.length > 0;
  async function begin() {
    if (lock.current || !source || disabled || !available) return;
    lock.current = true;
    setBusy(true);
    onPendingChange?.(true);
    setMessage('');
    setNeedsBagReview(false);
    try {
      const currentAvailability = await readCheckoutAvailability().catch(() => null);
      if (!availableCheckoutMethods(currentAvailability?.methods).length) {
        setMessage('Checkout is temporarily unavailable. Your bag is saved.');
        return;
      }
      const { startReview } = await import('../foundation-runtime');
      await startReview(source, handles);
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
  if (!available && !message)
    return !loading && label === 'Checkout' ? (
      <p role="status" className="text-sm text-on-surface-variant">
        Checkout is temporarily unavailable. Your bag is saved.
      </p>
    ) : null;
  return (
    <div className="min-w-0 space-y-2">
      {available && (
        <Button
          variant={label === 'Checkout' ? 'primary' : 'outline'}
          fullWidth
          disabled={disabled || !source}
          loading={busy}
          onClick={() => void begin()}
        >
          {label}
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
