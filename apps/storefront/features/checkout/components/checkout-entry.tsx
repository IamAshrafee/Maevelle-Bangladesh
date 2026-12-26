'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CheckoutSourceDto } from '@maevelle/contracts';
import { MotionCollapse } from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { useDelayedLoading } from '@/components/ui/delayed-loading';
import { Notice } from '@/components/ui/notice';
import { Spinner } from '@/components/ui/spinner';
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
      // Check availability BEFORE flushing deferred Undo removals so an unavailable
      // checkout never prematurely commits a shopper's removal.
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
      // Checkout Flush Barrier: immediately flush any debounced quantity edits,
      // in-flight adds, or deferred Undo removals so Checkout never initiates against a stale cart.
      let effectiveSource = source;
      if (source.kind === 'CART' && cartStore.hasPendingOptimistic()) {
        const flushed = await cartStore.flushOptimistic();
        if (!flushed.ok) {
          setNeedsBagReview(true);
          setMessage(flushed.issue.message);
          return;
        }
        const latest = cartStore.getSnapshot().confirmed;
        if (!latest || latest.lines.length === 0) {
          setNeedsBagReview(true);
          setMessage('Your bag is empty. Add an item before continuing to checkout.');
          return;
        }
        effectiveSource = {
          kind: 'CART',
          cartId: latest.id,
          cartRevision: latest.intentRevision,
        };
      }
      const { startReview } = await import('../foundation-runtime');
      const created = await startReview(effectiveSource, handles);
      if (!created) {
        onContinue?.();
        router.push('/checkout');
        return;
      }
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
        issue.code === 'CHECKOUT_BUSY'
          ? 'Another checkout is already opening. Wait a moment and try again.'
          : checkBag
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

type CheckoutFeedbackNotice = {
  readonly variant: 'warning' | 'danger';
  readonly text: string;
  readonly action?: 'retry' | 'review-bag';
};

function resolveCheckoutNotice({
  label,
  loading,
  availabilityError,
  available,
  message,
  needsBagReview,
}: {
  label: 'Buy now' | 'Checkout';
  loading: boolean;
  availabilityError: boolean;
  available: boolean;
  message: string;
  needsBagReview: boolean;
}): CheckoutFeedbackNotice | null {
  if (message) {
    return {
      variant: needsBagReview ? 'warning' : 'danger',
      text: message,
      ...(needsBagReview ? { action: 'review-bag' as const } : {}),
    };
  }
  if (loading) return null;
  if (availabilityError) {
    return {
      variant: 'warning',
      text: 'We could not check checkout availability.',
      action: 'retry',
    };
  }
  if (!available) {
    return {
      variant: 'warning',
      text:
        label === 'Checkout'
          ? 'Checkout is temporarily unavailable. Your bag is saved.'
          : 'Checkout is temporarily unavailable. You can still add this piece to your bag or save it.',
    };
  }
  return null;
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
  const checkingAvailability = loading && !busy && !availabilityError;
  const showDelayedChecking = useDelayedLoading(checkingAvailability);
  const showCheckingOnButton =
    showDelayedChecking && (label === 'Checkout' || Boolean(source));

  const activeNotice = compact
    ? null
    : resolveCheckoutNotice({
        label,
        loading,
        availabilityError,
        available,
        message,
        needsBagReview,
      });
  const activeDisabledReason = compact ? undefined : disabledReason;
  const hasFeedback = Boolean(activeNotice || activeDisabledReason);

  const lastFeedbackRef = useRef<{
    notice: CheckoutFeedbackNotice | null;
    disabledReason: string | undefined;
  }>({ notice: activeNotice, disabledReason: activeDisabledReason });
  if (hasFeedback) {
    lastFeedbackRef.current = {
      notice: activeNotice,
      disabledReason: activeDisabledReason,
    };
  }
  const displayFeedback = hasFeedback
    ? { notice: activeNotice, disabledReason: activeDisabledReason }
    : lastFeedbackRef.current;

  const buttonClassName = compact
    ? 'min-h-11 min-w-36 rounded-full px-6'
    : 'min-h-12 rounded-full';

  return (
    <div className="min-w-0">
      <Button
        aria-busy={busy || checkingAvailability || undefined}
        className={buttonClassName}
        variant={label === 'Checkout' ? 'primary' : 'outline'}
        fullWidth={!compact}
        disabled={disabled || !source || !available || loading}
        loading={busy}
        loadingLabel={label === 'Checkout' ? 'Opening checkout…' : 'Starting checkout…'}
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
        {showCheckingOnButton ? (
          <>
            <span aria-hidden="true" className="invisible">
              {label}
            </span>
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-body-sm">
              <Spinner label="Checking checkout availability…" size="xs" />
              <span aria-hidden="true">{compact ? 'Checking…' : 'Checking availability…'}</span>
            </span>
          </>
        ) : (
          label
        )}
      </Button>
      {!compact && (
        <MotionCollapse open={hasFeedback} innerClassName="flex flex-col gap-2 pt-2.5">
          {displayFeedback.notice && (
            <Notice
              variant={displayFeedback.notice.variant}
              action={
                displayFeedback.notice.action === 'retry' ? (
                  <Button
                    className="rounded-full"
                    size="sm"
                    variant="outline"
                    onClick={controller.retryAvailability}
                  >
                    Try again
                  </Button>
                ) : displayFeedback.notice.action === 'review-bag' ? (
                  <Button
                    className="rounded-full"
                    size="sm"
                    variant="outline"
                    onClick={() => controller.reviewBag(onContinue)}
                  >
                    Review bag
                  </Button>
                ) : undefined
              }
            >
              {displayFeedback.notice.text}
            </Notice>
          )}
          {displayFeedback.disabledReason && (
            <p role="status" className="m-0 text-caption text-on-surface-variant">
              {displayFeedback.disabledReason}
            </p>
          )}
        </MotionCollapse>
      )}
    </div>
  );
}
