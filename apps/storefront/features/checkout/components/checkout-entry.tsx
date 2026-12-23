'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CheckoutSourceDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { cartStore } from '@/features/cart/browser-runtime';
import { readCheckoutAvailability, useCheckoutAvailability } from '../use-checkout-availability';
import { availableCheckoutMethods } from '../availability';
import { reviewIssue } from '../foundation-errors';

export type CheckoutEntryController = {
  readonly available: boolean;
  readonly availabilityError: boolean;
  readonly busy: boolean;
  readonly loading: boolean;
  readonly message: string;
  readonly needsBagReview: boolean;
  readonly begin: (args: {
    source: CheckoutSourceDto | null;
    handles?: Readonly<Record<string, string>>;
    disabled?: boolean;
    onPendingChange?: (pending: boolean) => void;
    onContinue?: () => void;
    getContinuationGuard?: () => () => boolean;
  }) => Promise<void>;
  readonly retryAvailability: () => void;
  readonly reviewBag: (onContinue?: () => void) => void;
};

/** Single authoritative controller shared across responsive Checkout triggers on one page. */
export function useCheckoutEntryController(): CheckoutEntryController {
  const router = useRouter();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [needsBagReview, setNeedsBagReview] = useState(false);
  const { methods, loading, error: availabilityError, refresh } = useCheckoutAvailability();
  const available = methods.length > 0;

  async function begin({
    source,
    handles = {},
    disabled = false,
    onPendingChange,
    onContinue,
    getContinuationGuard,
  }: {
    source: CheckoutSourceDto | null;
    handles?: Readonly<Record<string, string>>;
    disabled?: boolean;
    onPendingChange?: (pending: boolean) => void;
    onContinue?: () => void;
    getContinuationGuard?: () => () => boolean;
  }) {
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

  function retryAvailability() {
    setMessage('');
    refresh();
  }

  function reviewBag(onContinue?: () => void) {
    void cartStore.refresh().catch(() => undefined);
    setNeedsBagReview(false);
    setMessage('');
    onContinue?.();
    router.push('/cart');
  }

  return {
    available,
    availabilityError,
    busy,
    loading,
    message,
    needsBagReview,
    begin,
    retryAvailability,
    reviewBag,
  };
}

export function CheckoutEntry({
  source,
  handles = {},
  label,
  disabled = false,
  disabledReason,
  onPendingChange,
  onContinue,
  getContinuationGuard,
  controller: externalController,
  compact = false,
}: {
  source: CheckoutSourceDto | null;
  handles?: Readonly<Record<string, string>>;
  label: 'Buy now' | 'Checkout';
  disabled?: boolean;
  disabledReason?: string | undefined;
  onPendingChange?: (pending: boolean) => void;
  onContinue?: () => void;
  getContinuationGuard?: () => () => boolean;
  controller?: CheckoutEntryController | null;
  compact?: boolean;
}) {
  if (externalController) {
    return (
      <CheckoutEntryView
        compact={compact}
        controller={externalController}
        disabled={disabled}
        disabledReason={disabledReason}
        getContinuationGuard={getContinuationGuard}
        handles={handles}
        label={label}
        onContinue={onContinue}
        onPendingChange={onPendingChange}
        source={source}
      />
    );
  }
  return (
    <StandaloneCheckoutEntry
      compact={compact}
      disabled={disabled}
      disabledReason={disabledReason}
      getContinuationGuard={getContinuationGuard}
      handles={handles}
      label={label}
      onContinue={onContinue}
      onPendingChange={onPendingChange}
      source={source}
    />
  );
}

function StandaloneCheckoutEntry(props: {
  source: CheckoutSourceDto | null;
  handles: Readonly<Record<string, string>>;
  label: 'Buy now' | 'Checkout';
  disabled: boolean;
  disabledReason: string | undefined;
  onPendingChange: ((pending: boolean) => void) | undefined;
  onContinue: (() => void) | undefined;
  getContinuationGuard: (() => () => boolean) | undefined;
  compact: boolean;
}) {
  const controller = useCheckoutEntryController();
  return <CheckoutEntryView {...props} controller={controller} />;
}

function CheckoutEntryView({
  source,
  handles,
  label,
  disabled,
  disabledReason,
  onPendingChange,
  onContinue,
  getContinuationGuard,
  controller,
  compact,
}: {
  source: CheckoutSourceDto | null;
  handles: Readonly<Record<string, string>>;
  label: 'Buy now' | 'Checkout';
  disabled: boolean;
  disabledReason: string | undefined;
  onPendingChange: ((pending: boolean) => void) | undefined;
  onContinue: (() => void) | undefined;
  getContinuationGuard: (() => () => boolean) | undefined;
  controller: CheckoutEntryController;
  compact: boolean;
}) {
  const { available, availabilityError, busy, loading, message, needsBagReview } = controller;
  const statusText = loading
    ? 'Checking checkout availability…'
    : availabilityError
      ? 'We could not check checkout availability.'
      : !available
        ? label === 'Checkout'
          ? 'Checkout is temporarily unavailable. Your bag is saved.'
          : 'Checkout is temporarily unavailable.'
        : null;

  return (
    <div className={compact ? 'min-w-0' : 'min-w-0 space-y-2'}>
      <Button
        className={
          label === 'Checkout'
            ? compact
              ? 'min-h-11 min-w-36 rounded-full px-6'
              : 'min-h-12 rounded-full'
            : undefined
        }
        variant={label === 'Checkout' ? 'primary' : 'outline'}
        fullWidth={!compact}
        disabled={disabled || !source || !available || loading}
        loading={busy}
        onClick={() =>
          void controller.begin({
            source,
            handles,
            disabled,
            ...(onPendingChange ? { onPendingChange } : {}),
            ...(onContinue ? { onContinue } : {}),
            ...(getContinuationGuard ? { getContinuationGuard } : {}),
          })
        }
      >
        {label}
      </Button>
      {!compact && statusText && (
        <p role="status" aria-live="polite" className="text-caption text-on-surface-variant">
          {statusText}
        </p>
      )}
      {!compact && disabledReason && (
        <p role="status" className="text-caption text-on-surface-variant">
          {disabledReason}
        </p>
      )}
      {!compact && availabilityError && (
        <Button className="rounded-full" size="sm" variant="ghost" onClick={controller.retryAvailability}>
          Try checking again
        </Button>
      )}
      {!compact && message && (
        <p role="status" className="text-caption text-on-surface-variant">
          {message}
        </p>
      )}
      {!compact && needsBagReview && (
        <Button
          className="rounded-full"
          size="sm"
          variant="ghost"
          onClick={() => controller.reviewBag(onContinue)}
        >
          Review bag
        </Button>
      )}
    </div>
  );
}
