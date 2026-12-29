'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  ChatCheckIcon,
  CheckIcon,
  ClockIcon,
  PackageCheckIcon,
  RefreshCwIcon,
  TruckIcon,
} from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Money } from '@/components/commerce/price';
import { openStorefrontChat } from '@/features/chat/page-context';
import { CopyOrderButton } from '@/features/orders/components/copy-order-button';
import { accountReadCache } from '@/features/account/account-read-cache';
import { reviewActions } from '../foundation-runtime';
import type { ReviewSnapshot } from '../foundation-types';
import { orderStatusLabel, paymentStatusLabel } from '../placement-labels';
import { placementBusy } from '../placement-types';
import { FinalTermsSummary } from './final-terms-summary';
import { OrderPaymentPanel } from './order-payment-panel';
import { PostCheckoutAccountCard } from './post-checkout-account-card';

function OrderCompletionRail({
  isWalletMethod,
  paymentDone,
}: {
  readonly isWalletMethod: boolean;
  readonly paymentDone: boolean;
}) {
  const items = isWalletMethod
    ? [
        { label: 'Account', done: true, active: false },
        { label: 'Delivery', done: true, active: false },
        { label: 'Order placed', done: true, active: false },
        { label: 'Payment', done: paymentDone, active: !paymentDone },
      ]
    : [
        { label: 'Account', done: true, active: false },
        { label: 'Delivery', done: true, active: false },
        { label: 'Payment', done: true, active: false },
        { label: 'Confirmed', done: true, active: false },
      ];
  const progress = isWalletMethod && !paymentDone ? 88 : 100;

  return (
    <nav aria-label="Order completion progress" className="space-y-3">
      <div className="flex items-center justify-between text-caption sm:hidden">
        <span className="font-semibold text-on-surface">
          {isWalletMethod && !paymentDone ? 'Final step · Complete payment' : 'Order complete'}
        </span>
        <span className="tabular-nums text-on-surface-variant">{progress}%</span>
      </div>

      <ol className="hidden grid-cols-4 gap-2 sm:grid">
        {items.map((step, index) => (
          <li key={step.label} className="flex items-center gap-2 px-1 py-1">
            <span
              aria-hidden="true"
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                step.active ? 'bg-primary text-white' : 'bg-primary-fixed text-primary'
              }`}
            >
              {step.done ? (
                <CheckIcon size={12} strokeWidth="2.75" className="checkout-check-pop" />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={`truncate text-body-sm ${
                step.active
                  ? 'font-semibold text-on-surface'
                  : 'font-medium text-on-surface-variant'
              }`}
            >
              {step.label}
            </span>
          </li>
        ))}
      </ol>

      <div
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-surface-container"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>
    </nav>
  );
}

export function PlacementConfirmation({
  review,
  clock,
}: {
  review: ReviewSnapshot;
  clock: number;
}) {
  const p = review.placement;
  const heading = useRef<HTMLHeadingElement>(null);
  const orderId = p.receipt?.orderId;
  const invalidatedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!orderId || invalidatedForRef.current === orderId) return;
    invalidatedForRef.current = orderId;
    // Invalidate account caches so header badge, orders, overview, and PDP purchase
    // badge reflect the newly placed order immediately (#4).
    const cache = accountReadCache();
    cache.invalidateKey('overview');
    cache.invalidatePrefix('orders:');
    cache.invalidateKey('orders:recent');
    cache.invalidatePrefix('pdp-purchase:');
  }, [orderId]);
  useEffect(() => {
    heading.current?.focus();
  }, [orderId]);
  const actions = reviewActions.placement();
  const busy = placementBusy(p);
  const shouldRestore =
    !review.suspended &&
    review.phase === 'ready' &&
    p.phase === 'idle' &&
    !p.pending &&
    (review.draft?.status === 'COMMITTED' || p.committedConflict);
  useEffect(() => {
    if (shouldRestore) void actions.status().catch(() => undefined);
  }, [shouldRestore, actions]);

  const cooldown = clock < (p.issue?.retryAt ?? 0);
  const cooldownSeconds = Math.max(0, Math.ceil(((p.issue?.retryAt ?? 0) - clock) / 1000));
  const status = p.status;
  const receipt = p.receipt;
  const isAccountOrder = review.draft?.ownerKind === 'ACCOUNT';
  const isCancelled = status?.status === 'CANCELLED';
  const isWalletMethod = Boolean(receipt && receipt.terms.method !== 'COD');
  const walletPayment = isWalletMethod ? review.orderPayment.data : null;
  const walletProvider = receipt?.terms.method === 'NAGAD_MANUAL' ? 'Nagad' : 'bKash';

  const loadingWalletPayment = Boolean(
    isWalletMethod && !isCancelled && !walletPayment && review.orderPayment.phase !== 'error',
  );
  const awaitingWalletPayment = Boolean(
    isWalletMethod && !isCancelled && walletPayment?.transferAvailability === 'AVAILABLE',
  );
  const walletUnderReview = Boolean(
    isWalletMethod && !isCancelled && walletPayment?.transferAvailability === 'CLAIM_UNDER_REVIEW',
  );
  const walletSettled = Boolean(
    isWalletMethod &&
    !isCancelled &&
    walletPayment?.transferAvailability === 'PAYMENT_ALREADY_SETTLED',
  );
  const codDue =
    status?.receipt.terms.method === 'COD' &&
    status.status !== 'CANCELLED' &&
    (status.payment.status === 'UNPAID' || status.payment.status === 'PARTIALLY_PAID') &&
    status.payment.outstanding !== '0.0000';

  const headingText = !receipt
    ? 'Check your order'
    : isCancelled
      ? 'Order cancelled'
      : loadingWalletPayment
        ? `Order placed — complete your ${walletProvider} payment`
        : awaitingWalletPayment
          ? `Order placed — complete your ${walletProvider} payment`
          : walletUnderReview
            ? 'Payment submitted — verifying now'
            : walletSettled
              ? 'Payment verified — order confirmed'
              : 'Order placed & confirmed';

  const subtitleText =
    awaitingWalletPayment || loadingWalletPayment
      ? `Your order is placed and reserved. Now send your exact total via ${walletProvider} below to confirm dispatch.`
      : walletUnderReview
        ? 'We received your transfer details. Do not send money again — you will see updates in My Orders or Track order.'
        : walletSettled
          ? 'Thank you — your payment has been verified and your order is being prepared.'
          : 'Thank you! Your order is confirmed and being prepared for delivery.';

  // Fallback recovery layout when receipt isn't available yet.
  if (!receipt) {
    return (
      <section
        aria-labelledby="checkout-order-heading"
        className="mx-auto grid w-full max-w-xl gap-5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-6 text-center sm:p-8"
      >
        <span
          aria-hidden="true"
          className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary-fixed/40 text-primary"
        >
          <ClockIcon size={24} />
        </span>
        <div className="space-y-1.5">
          <h2
            id="checkout-order-heading"
            ref={heading}
            tabIndex={-1}
            className="scroll-mt-28 font-serif text-headline-lg-mobile font-semibold text-on-surface outline-none sm:text-headline-lg"
          >
            {headingText}
          </h2>
          {p.pending && p.phase !== 'placing' && (
            <Notice variant="warning" className="mt-3 text-left">
              Your order may already have been placed. Keep this tab open to retry the original
              request. Do not place a duplicate order while its status is uncertain.
            </Notice>
          )}
          {!p.pending && p.committedConflict && (
            <p className="text-body-sm text-on-surface-variant">
              This tab cannot resend the original request. You can check for your order with your
              current session.
            </p>
          )}
          {(p.phase === 'placing' || p.phase === 'status' || p.issue?.message) && (
            <p role="status" aria-live="polite" className="text-body-sm text-on-surface-variant">
              {p.phase === 'placing'
                ? 'Placing your order…'
                : p.phase === 'status'
                  ? 'Checking order status…'
                  : p.issue?.message}
            </p>
          )}
        </div>
        <div className="flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center">
          {p.pending && (
            <Button
              className="min-h-11 rounded-full px-6"
              size="lg"
              disabled={busy || cooldown}
              onClick={() => void actions.retry().catch(() => undefined)}
            >
              {cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s to retry` : 'Retry original request'}
            </Button>
          )}
          <Button
            className="min-h-11 rounded-full px-6"
            size="lg"
            variant="outline"
            disabled={busy || cooldown}
            onClick={() => void actions.status().catch(() => undefined)}
          >
            <RefreshCwIcon aria-hidden="true" className={busy ? 'animate-spin' : ''} size={14} />
            <span>{cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Check order status'}</span>
          </Button>
        </div>
      </section>
    );
  }

  // Shared right-column Order summary card — 100% consistent across COD and bKash/Nagad.
  const orderSnapshotCard = (
    <aside className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-low/80 p-5 sm:p-6">
      <div className="hidden items-center justify-between gap-2.5 border-b border-border-subtle pb-3.5 lg:flex">
        <div className="space-y-0.5">
          <p className="text-caption font-medium text-on-surface-variant">Order number</p>
          <CopyOrderButton orderNumber={receipt.displayReference ?? receipt.orderNumber} />
        </div>
      </div>

      {status ? (
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <span className="inline-flex items-center rounded-full border border-border-subtle bg-surface-container-lowest px-2.5 py-1 text-caption font-medium text-on-surface">
            {orderStatusLabel[status.status]}
          </span>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-caption font-semibold ${
              status.payment.status === 'PAID'
                ? 'bg-success-subtle text-success'
                : 'bg-warning-subtle text-warning-foreground'
            }`}
          >
            {paymentStatusLabel(status.payment.status)}
          </span>
        </div>
      ) : (
        <div
          role="status"
          aria-busy="true"
          className="flex min-h-[1.75rem] flex-wrap items-center gap-2"
        >
          <p className="sr-only">Checking order status…</p>
          <span className="inline-flex min-h-[1.75rem] items-center rounded-full border border-border-subtle bg-surface-container-lowest px-2.5 py-1 text-caption font-medium">
            <InlineTokenSkeleton preset="label" widthClassName="w-[8ch]" />
          </span>
          <span className="inline-flex min-h-[1.75rem] items-center rounded-full bg-surface-container-low px-2.5 py-1 text-caption font-semibold">
            <InlineTokenSkeleton preset="price-sm" widthClassName="w-[7ch]" />
          </span>
        </div>
      )}

      <FinalTermsSummary terms={receipt.terms} committed />

      {!walletPayment &&
        status &&
        (codDue || isCancelled || status.payment.outstanding !== receipt.terms.payable) && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-container-lowest px-3.5 py-2.5 text-caption">
            <span className="text-on-surface-variant">
              {codDue ? 'Due on delivery' : 'Amount due'}
            </span>
            <Money amount={status.payment.outstanding} className="font-semibold text-on-surface" />
          </div>
        )}

      {/* Show extra payment ledger lines ONLY when there is a real partial/adjustment/refund/exception */}
      {walletPayment &&
        (walletPayment.allocated !== '0.0000' ||
          walletPayment.refundedFromAllocation !== '0.0000' ||
          walletPayment.unallocatedAtVerification !== '0.0000' ||
          (walletPayment.authorizedWaiver !== undefined &&
            walletPayment.authorizedWaiver !== '0.0000') ||
          walletPayment.hasLateReceipt ||
          walletPayment.hasReceiptReversal ||
          walletPayment.refundStates.length > 0) && (
          <div className="space-y-2.5 border-t border-border-subtle pt-3.5 text-caption">
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5">
              {walletPayment.allocated !== '0.0000' && (
                <>
                  <dt className="text-on-surface-variant">Paid &amp; verified</dt>
                  <dd className="text-right font-semibold tabular-nums text-success">
                    <Money amount={walletPayment.allocated} currency={walletPayment.currency} />
                  </dd>
                </>
              )}
              {walletPayment.authorizedWaiver !== undefined &&
                walletPayment.authorizedWaiver !== '0.0000' && (
                  <>
                    <dt className="text-on-surface-variant">Adjustment</dt>
                    <dd className="text-right font-medium tabular-nums text-on-surface">
                      <Money
                        amount={walletPayment.authorizedWaiver}
                        currency={walletPayment.currency}
                      />
                    </dd>
                  </>
                )}
              {walletPayment.refundedFromAllocation !== '0.0000' && (
                <>
                  <dt className="text-on-surface-variant">Refunded</dt>
                  <dd className="text-right font-medium tabular-nums text-warning">
                    <Money
                      amount={walletPayment.refundedFromAllocation}
                      currency={walletPayment.currency}
                    />
                  </dd>
                </>
              )}
              {walletPayment.unallocatedAtVerification !== '0.0000' && (
                <>
                  <dt className="text-on-surface-variant">Unallocated</dt>
                  <dd className="text-right font-medium tabular-nums text-on-surface-variant">
                    <Money
                      amount={walletPayment.unallocatedAtVerification}
                      currency={walletPayment.currency}
                    />
                  </dd>
                </>
              )}
              {!isCancelled &&
                walletPayment.outstanding !== '0.0000' &&
                walletPayment.allocated !== '0.0000' && (
                  <>
                    <dt className="font-semibold text-on-surface">Remaining due</dt>
                    <dd className="text-right font-semibold tabular-nums text-primary">
                      <Money amount={walletPayment.outstanding} currency={walletPayment.currency} />
                    </dd>
                  </>
                )}
            </dl>
            {walletPayment.hasLateReceipt && (
              <Notice variant="warning">
                A late transfer was recorded and is being reviewed by our team.
              </Notice>
            )}
            {walletPayment.hasReceiptReversal && (
              <Notice variant="warning">
                A previously recorded receipt was reversed. Check your remaining balance.
              </Notice>
            )}
          </div>
        )}

      {!isCancelled && (
        <div className="flex items-start gap-2.5 border-t border-border-subtle pt-3.5 text-caption text-on-surface-variant">
          <TruckIcon aria-hidden="true" size={15} className="mt-0.5 shrink-0 text-primary" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-on-surface">Estimated delivery:</strong> Inside
            Dhaka 1–2 days · Outside Dhaka 2–3 days.
          </p>
        </div>
      )}

      <div className="grid gap-2 pt-1">
        {isAccountOrder ? (
          <Link
            href={`/account/orders/${receipt.orderId}`}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            View in My Orders
          </Link>
        ) : (
          <Link
            href={`/orders/track?orderNumber=${encodeURIComponent(receipt.displayReference ?? receipt.orderNumber)}`}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Track order
          </Link>
        )}
        <Link
          href="/shop"
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-border-strong bg-surface-container-lowest px-5 text-label-md font-semibold text-on-surface transition-colors duration-150 hover:border-primary hover:bg-primary-subtle hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          Continue shopping
        </Link>
        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            className="min-h-9 rounded-full px-2.5 text-caption text-on-surface-variant"
            size="sm"
            variant="ghost"
            disabled={busy || cooldown}
            onClick={() => void actions.status().catch(() => undefined)}
          >
            <RefreshCwIcon aria-hidden="true" className={busy ? 'animate-spin' : ''} size={13} />
            <span>{cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Refresh status'}</span>
          </Button>
          <button
            type="button"
            onClick={() => openStorefrontChat()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-caption font-medium text-on-surface-variant transition-colors hover:text-primary"
          >
            <ChatCheckIcon aria-hidden="true" size={13} className="text-primary" />
            <span>Need help?</span>
          </button>
        </div>
      </div>
    </aside>
  );

  // Unified 2-column layout shared by BOTH COD ("Place order") and Manual MFS ("Place order & pay").
  return (
    <div className="space-y-5">
      <OrderCompletionRail
        isWalletMethod={isWalletMethod}
        paymentDone={walletUnderReview || walletSettled}
      />

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-12 lg:gap-8">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <header className="space-y-3.5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-6">
            <div className="flex items-start gap-3.5">
              <span
                aria-hidden="true"
                className={`checkout-check-pop mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full sm:size-11 ${
                  !isCancelled && (!isWalletMethod || walletSettled)
                    ? 'bg-success-subtle text-success'
                    : 'bg-primary-fixed/45 text-primary'
                }`}
              >
                {isCancelled ? <ClockIcon size={20} /> : <CheckIcon size={20} strokeWidth="2.5" />}
              </span>
              <div className="min-w-0 space-y-1">
                <h2
                  id="checkout-order-heading"
                  ref={heading}
                  tabIndex={-1}
                  className="scroll-mt-28 font-serif text-[1.4375rem] leading-[1.2] font-semibold tracking-[-0.015em] text-on-surface outline-none sm:text-[1.75rem]"
                >
                  {headingText}
                </h2>
                <p className="text-body-sm leading-relaxed text-on-surface-variant">
                  {subtitleText}
                </p>
              </div>
            </div>

            {/* On mobile, show the copyable order number immediately at the top without scrolling */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 lg:hidden">
              <span className="text-caption font-medium text-on-surface-variant">Order number</span>
              <CopyOrderButton orderNumber={receipt.displayReference ?? receipt.orderNumber} />
            </div>

            {!isCancelled && (!isWalletMethod || walletUnderReview || walletSettled) && (
              <div className="grid gap-3 rounded-xl bg-surface-container-low/65 p-3.5 sm:grid-cols-2 sm:p-4">
                <div className="flex items-start gap-2.5">
                  <PackageCheckIcon size={17} className="mt-0.5 shrink-0 text-primary" />
                  <div className="space-y-0.5">
                    <p className="text-body-sm font-semibold text-on-surface">
                      {walletUnderReview ? 'Quick verification' : 'Careful preparation'}
                    </p>
                    <p className="text-caption leading-relaxed text-on-surface-variant">
                      {walletUnderReview
                        ? 'We match your transfer against incoming statements.'
                        : 'Every piece is inspected before dispatch.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <TruckIcon size={17} className="mt-0.5 shrink-0 text-primary" />
                  <div className="space-y-0.5">
                    <p className="text-body-sm font-semibold text-on-surface">
                      {!isWalletMethod
                        ? 'Pay cash on arrival'
                        : walletUnderReview
                          ? 'Dispatch after confirmation'
                          : 'On the way soon'}
                    </p>
                    <p className="text-caption leading-relaxed text-on-surface-variant">
                      {!isWalletMethod
                        ? 'Keep the exact amount ready for the courier.'
                        : walletUnderReview
                          ? 'Your parcel ships right after payment is confirmed.'
                          : 'Dhaka 1–2 days · Outside Dhaka 2–3 days.'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </header>

          {p.issue?.message && <Notice variant="warning">{p.issue.message}</Notice>}

          <OrderPaymentPanel review={review} clock={clock} variant="workspace" hideSummary />

          {!isAccountOrder && !isCancelled && (
            <PostCheckoutAccountCard
              defaultEmail={review.delivery.confirmed?.delivery?.email ?? undefined}
              defaultName={review.delivery.confirmed?.delivery?.recipientName ?? undefined}
            />
          )}
        </div>

        <div className="min-w-0 lg:col-span-5 lg:sticky lg:top-24">{orderSnapshotCard}</div>
      </div>
    </div>
  );
}
