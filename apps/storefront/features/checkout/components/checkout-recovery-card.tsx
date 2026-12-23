'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ClockIcon, RefreshCwIcon, ShoppingBagIcon } from '@/components/ui/icons';
import type { ReviewIssue } from '../foundation-types';

export function CheckoutRecoveryCard({
  pending,
  suspended,
  issue,
  busy,
  cooldownSeconds,
  canDiscard,
  onRetry,
  onStartFresh,
}: {
  readonly pending: boolean;
  readonly suspended: boolean;
  readonly issue: ReviewIssue | null;
  readonly busy: boolean;
  readonly cooldownSeconds: number;
  readonly canDiscard: boolean;
  readonly onRetry: () => void;
  readonly onStartFresh: () => void;
}) {
  const isRateLimited = cooldownSeconds > 0;
  const retryBlocked = Boolean(!suspended && issue && !issue.retryable);
  const backIsPrimary = retryBlocked && !canDiscard;

  const title = suspended
    ? 'Check your checkout session'
    : retryBlocked
      ? 'Could not open this checkout'
      : pending
        ? 'Your previous checkout was interrupted'
        : isRateLimited
          ? 'Please wait a moment'
          : 'Checkout needs a quick refresh';

  const description = suspended
    ? 'Your session needs to be checked before continuing. Your bag is completely safe.'
    : issue?.message
      ? issue.message
      : pending
        ? 'A previous checkout request did not finish loading. No order was placed and your shopping bag is safe.'
        : 'We could not load your checkout right now. Your shopping bag has not been changed.';

  return (
    <section
      aria-labelledby="checkout-recovery-heading"
      role="status"
      aria-live="polite"
      className="mx-auto max-w-xl rounded-2xl border border-border-subtle bg-surface-container-lowest p-6 text-center sm:p-8 md:p-10"
    >
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary-fixed/35 text-primary sm:size-16">
        {isRateLimited ? (
          <ClockIcon aria-hidden="true" size={26} />
        ) : (
          <RefreshCwIcon aria-hidden="true" size={24} className={busy ? 'animate-spin' : ''} />
        )}
      </div>

      <h2
        id="checkout-recovery-heading"
        className="mt-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg"
      >
        {title}
      </h2>

      <p className="mx-auto mt-2.5 max-w-md text-body-sm leading-relaxed text-on-surface-variant">
        {description}
      </p>

      {pending && !retryBlocked && (
        <p className="mx-auto mt-2 max-w-md text-caption text-on-surface-variant">
          You can safely retry the previous request, or start fresh from your shopping bag.
        </p>
      )}

      <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap sm:gap-3">
        {!retryBlocked && (
          <Button
            className="min-h-11 w-full rounded-full px-6 sm:w-auto"
            disabled={busy || isRateLimited}
            loading={busy}
            loadingLabel="Checking…"
            onClick={onRetry}
          >
            {isRateLimited
              ? `Wait ${cooldownSeconds}s to retry`
              : suspended
                ? 'Check session'
                : 'Try again'}
          </Button>
        )}

        {canDiscard && (
          <Button
            className="min-h-11 w-full rounded-full px-6 sm:w-auto"
            variant={retryBlocked ? 'primary' : 'outline'}
            disabled={busy}
            onClick={onStartFresh}
          >
            Start fresh from bag
          </Button>
        )}

        <Link
          href="/cart"
          className={
            backIsPrimary
              ? 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-label-md font-semibold text-on-primary transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto'
              : 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-label-md font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto'
          }
        >
          <ShoppingBagIcon aria-hidden="true" size={16} />
          <span>Back to bag</span>
        </Link>
      </div>
    </section>
  );
}
