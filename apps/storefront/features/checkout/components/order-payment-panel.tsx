'use client';

import { useEffect, useState } from 'react';
import type { MfsGuideLanguage } from '@maevelle/contracts';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { RefreshCwIcon } from '@/components/ui/icons';
import { reviewActions } from '../foundation-runtime';
import type { ReviewSnapshot } from '../foundation-types';
import { placementBusy } from '../placement-types';
import { orderPaymentBusy } from '../order-payment-types';
import { CodPaymentSummary } from './cod-payment-summary';
import { OrderPaymentSummary } from './order-payment-summary';
import { WalletInstructionsCard } from './wallet-instructions-card';
import { ManualClaimForm } from './manual-claim-form';
import { ClaimReviewTracker } from './claim-review-tracker';
import { MfsLanguageToggle } from './mfs-language-toggle';

export function OrderPaymentPanel({
  review,
  clock,
  variant = 'embedded',
  hideSummary = false,
}: {
  review: ReviewSnapshot;
  clock: number;
  variant?: 'embedded' | 'workspace';
  hideSummary?: boolean;
}) {
  const [lang, setLang] = useState<MfsGuideLanguage>('en');
  const op = review.orderPayment;
  const p = review.placement;
  const committed =
    review.draft?.status === 'COMMITTED' ||
    Boolean(p.receipt) ||
    Boolean(p.status) ||
    p.committedConflict;

  const shouldFetch =
    !review.suspended &&
    review.phase === 'ready' &&
    !placementBusy(p) &&
    op.phase === 'idle' &&
    !op.data &&
    committed;

  useEffect(() => {
    if (shouldFetch) {
      void reviewActions
        .orderPayment()
        .read()
        .catch(() => undefined);
    }
  }, [shouldFetch]);

  const busy = orderPaymentBusy(op);
  const payment = op.data;
  const issue = op.issue;
  const cooldown = clock < (issue?.retryAt ?? 0);
  const isWorkspace = variant === 'workspace';
  const showTrackerFirst = Boolean(
    payment &&
      payment.method !== 'COD' &&
      (payment.transferAvailability === 'CLAIM_UNDER_REVIEW' ||
        payment.transferAvailability === 'PAYMENT_ALREADY_SETTLED'),
  );

  function handleRefresh() {
    void reviewActions
      .orderPayment()
      .read()
      .catch(() => undefined);
  }

  return (
    <section
      lang={payment && payment.method !== 'COD' ? lang : undefined}
      aria-labelledby="checkout-payment-details-heading"
      className={
        isWorkspace
          ? 'relative space-y-4'
          : 'relative space-y-4 overflow-hidden rounded-2xl bg-surface-container-low/70 p-4 sm:p-5'
      }
    >
      <TopProgressActivity
        active={busy}
        activeLabel="Checking payment details…"
        doneLabel="Payment details updated."
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id="checkout-payment-details-heading"
          className="font-serif text-headline-md font-semibold text-on-surface"
        >
          {payment?.method === 'COD'
            ? 'Payment details'
            : payment?.transferAvailability === 'CLAIM_UNDER_REVIEW'
              ? lang === 'bn'
                ? 'যাচাইয়ের আপডেট'
                : 'Payment verification'
              : payment?.transferAvailability === 'PAYMENT_ALREADY_SETTLED'
                ? lang === 'bn'
                  ? 'পেমেন্ট নিশ্চিত হয়েছে'
                  : 'Payment confirmed'
                : lang === 'bn'
                  ? 'পেমেন্ট নির্দেশনা'
                  : 'Payment instructions'}
        </h3>
        <div className="flex items-center gap-2">
          {payment && payment.method !== 'COD' && (
            <MfsLanguageToggle value={lang} onChange={setLang} />
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || cooldown}
            onClick={handleRefresh}
            className="min-h-9 rounded-full px-3 text-caption text-on-surface-variant"
          >
            <RefreshCwIcon className={busy ? 'animate-spin' : ''} size={13} />
            <span>
              {busy
                ? lang === 'bn'
                  ? 'যাচাই হচ্ছে…'
                  : 'Checking…'
                : lang === 'bn'
                  ? 'রিফ্রেশ'
                  : 'Refresh'}
            </span>
          </Button>
        </div>
      </div>

      {issue && op.phase === 'error' && (
        <Notice
          variant={issue.code === 'ORDER_GRANT_EXPIRED' ? 'neutral' : 'warning'}
          title="Payment notice"
        >
          {issue.message}
          {issue.retryable && (
            <div className="mt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || cooldown}
                onClick={handleRefresh}
              >
                Try again
              </Button>
            </div>
          )}
        </Notice>
      )}

      {!payment && (op.phase === 'loading' || op.phase === 'idle') && !issue && (
        <div
          role="status"
          aria-busy="true"
          className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
        >
          <p className="sr-only">Loading payment details…</p>
          <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
            <p className="text-body-sm font-semibold text-on-surface">
              <InlineTokenSkeleton preset="label" widthClassName="w-[16ch]" />
            </p>
            <span className="inline-flex min-h-6 items-center rounded-full bg-surface-container-low px-2.5 text-caption font-medium">
              <InlineTokenSkeleton preset="price-sm" />
            </span>
          </div>
          <div aria-hidden="true" className="grid gap-2.5 sm:grid-cols-2">
            <div className="space-y-1 rounded-xl bg-surface-container-low/65 p-3">
              <p className="text-caption text-on-surface-variant">Amount payable</p>
              <p className="text-body-md font-semibold tabular-nums text-on-surface">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
              </p>
            </div>
            <div className="space-y-1 rounded-xl bg-surface-container-low/65 p-3">
              <p className="text-caption text-on-surface-variant">Status</p>
              <p className="text-body-md font-semibold text-on-surface">
                <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" />
              </p>
            </div>
            <div className="space-y-1 rounded-xl bg-surface-container-low/65 p-3 sm:col-span-2">
              <p className="text-caption text-on-surface-variant">Payment instructions</p>
              <p className="text-body-sm text-on-surface">
                <InlineTokenSkeleton preset="title" widthClassName="w-[26ch]" />
              </p>
            </div>
          </div>
        </div>
      )}

      {payment && payment.method === 'COD' && (
        <CodPaymentSummary payment={payment} hideSummary={hideSummary} />
      )}

      {payment && payment.method !== 'COD' && (
        <div className="space-y-4">
          {!hideSummary && <OrderPaymentSummary payment={payment} />}
          {showTrackerFirst && (
            <ClaimReviewTracker payment={payment} lang={lang} hideStepNumber={isWorkspace} />
          )}
          {!(isWorkspace && showTrackerFirst) && (
            <WalletInstructionsCard
              payment={payment}
              lang={lang}
              compactGuide={isWorkspace}
            />
          )}
          {payment.claimAvailability === 'AVAILABLE' && (
            <ManualClaimForm payment={payment} projection={op} lang={lang} />
          )}
          {!showTrackerFirst && <ClaimReviewTracker payment={payment} lang={lang} />}
        </div>
      )}
    </section>
  );
}
