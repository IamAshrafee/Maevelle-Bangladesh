'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { ShopperAccountOverview } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { AccountSupportButton } from './account-support-button';
import { AccountLoading } from './account-loading';
import { accountReadCache } from './account-read-cache';
import { PrivacyChoices } from '@/components/layout/privacy-choices';
import { Button } from '@/components/ui/button';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { deliveryLabels } from './orders/order-labels';
import { formatOrderDate, isOrderSessionError } from './orders/order-api';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { addressesPath, orderDetailHref, ordersPath, profilePath } from './account-routes';

const card = 'min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6';
const link =
  'inline-flex min-h-11 items-center font-semibold text-primary underline decoration-primary/40 underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus';
const deadlineFormat = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

type PaymentAction = NonNullable<ShopperAccountOverview['paymentAction']>;
type Summary =
  { kind: 'loading' | 'unavailable' } | { kind: 'ready'; overview: ShopperAccountOverview };

export function AccountOverview({
  partition,
  recheck,
  returnTo,
  signOut,
  busy,
  message,
  error,
}: {
  partition: string;
  recheck: () => void;
  returnTo?: string | undefined;
  signOut: () => void;
  busy: boolean;
  message: string;
  error: string;
}) {
  const wishlist = useSyncExternalStore(
    wishlistStore.subscribe,
    wishlistStore.getSnapshot,
    wishlistStore.getServerSnapshot,
  );
  const [summary, setSummary] = useState<Summary>(() => {
    const saved = accountReadCache().read<ShopperAccountOverview>(partition, 'overview');
    return saved
      ? { kind: 'ready', overview: { ...saved, paymentAction: null } }
      : { kind: 'loading' };
  });
  const [refreshing, setRefreshing] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    void requestWithDeadline<ShopperAccountOverview>('/api/storefront/v1/account/overview', {
      cache: 'no-store',
      headers: { 'x-shopper-partition': partition },
      signal: abort.signal,
    })
      .then((overview) => {
        if (!abort.signal.aborted) {
          accountReadCache().write(partition, 'overview', overview, ticket);
          setSummary({ kind: 'ready', overview });
        }
      })
      .catch((cause: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) recheck();
        else setSummary({ kind: 'unavailable' });
      })
      .finally(() => {
        if (!abort.signal.aborted) setRefreshing(false);
      });
    return () => abort.abort();
  }, [attempt, partition, recheck]);

  const action = summary.kind === 'ready' ? summary.overview.paymentAction : null;
  const deadline = action?.deadline;
  useEffect(() => {
    if (!deadline) return;
    const delay = Math.max(0, Date.parse(deadline) - Date.now());
    const timer = window.setTimeout(
      () =>
        setSummary((current) =>
          current.kind === 'ready' && current.overview.paymentAction?.deadline === deadline
            ? { kind: 'ready', overview: { ...current.overview, paymentAction: null } }
            : current,
        ),
      Math.min(delay, 2_147_483_647),
    );
    return () => window.clearTimeout(timer);
  }, [deadline]);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-4xl font-semibold text-on-surface sm:text-5xl">
          Your account
        </h1>
        <Button variant="outline" loading={busy} onClick={signOut}>
          Sign out
        </Button>
      </header>
      {returnTo && returnTo !== '/account' && (
        <Link className={link} href={returnTo}>
          Continue to requested page
        </Link>
      )}
      {message && (
        <p className="mb-4 rounded-xl bg-primary-subtle p-3 text-sm" role="status">
          {message}
        </p>
      )}
      {error && (
        <p
          className="mb-4 rounded-xl bg-error-container p-3 text-sm text-on-error-container"
          role="alert"
        >
          {error}
        </p>
      )}
      {summary.kind === 'loading' && <AccountLoading label="Loading your account overview…" />}
      {summary.kind === 'unavailable' && (
        <div className={card}>
          <p className="mb-3" role="alert">
            Your order and address summary could not be loaded.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setSummary({ kind: 'loading' });
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {summary.kind === 'ready' && (
        <>
          {refreshing && (
            <p role="status" className="mb-4 text-sm">
              Checking your account overview…
            </p>
          )}
          <OverviewSummary overview={summary.overview} action={action} />
        </>
      )}
      <section aria-labelledby="account-shopping" className="mt-7 border-t border-border pt-5">
        <h2 id="account-shopping" className="font-serif text-2xl font-semibold">
          Shopping
        </h2>
        <div className="flex flex-wrap gap-x-6">
          <Link href="/wishlist" className={link}>
            View wishlist
          </Link>
          <Link href="/cart" className={link}>
            View your bag
          </Link>
        </div>
        {wishlist.ownerPartition === partition && wishlist.message && (
          <p
            className="text-sm"
            role={wishlist.sync === 'error' || wishlist.sync === 'conflicted' ? 'alert' : 'status'}
          >
            {wishlist.message}
          </p>
        )}
      </section>
      <div className="mt-5">
        <AccountSupportButton />
      </div>
      <section aria-labelledby="account-privacy-title" className="mt-5 border-t border-border pt-5">
        <h2 id="account-privacy-title" className="mb-2 font-serif text-2xl font-semibold">
          Privacy
        </h2>
        <PrivacyChoices />
      </section>
    </>
  );
}

function OverviewSummary({
  overview,
  action,
}: {
  overview: ShopperAccountOverview;
  action: PaymentAction | null;
}) {
  const { latestOrder, addresses } = overview;
  const latestNeedsPayment = Boolean(action && latestOrder?.id === action.orderId);
  return (
    <div className="grid gap-4">
      {action && !latestNeedsPayment && (
        <section
          className={`${card} border-primary/35 bg-primary-subtle`}
          aria-labelledby="account-payment-due"
        >
          <h2 id="account-payment-due" className="font-serif text-2xl font-semibold">
            Payment needed
          </h2>
          <p className="mt-1 break-words">Order {action.orderNumber}</p>
          <PaymentReminder action={action} />
        </section>
      )}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className={card} aria-labelledby="account-latest-order">
          <h2 id="account-latest-order" className="font-serif text-2xl font-semibold">
            Latest order
          </h2>
          {latestOrder ? (
            <>
              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0 break-words font-semibold">Order {latestOrder.number}</p>
                <Money
                  amount={latestOrder.total}
                  currency={latestOrder.currency}
                  className="font-semibold"
                />
              </div>
              <p className="mt-1 text-sm text-on-surface-variant">
                <time dateTime={latestOrder.placedAt}>{formatOrderDate(latestOrder.placedAt)}</time>
              </p>
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-on-surface-variant">
                <li>{orderStatusLabel[latestOrder.status]}</li>
                {latestOrder.status !== 'CANCELLED' && (
                  <li>{deliveryLabels[latestOrder.deliveryStatus]}</li>
                )}
                {!latestNeedsPayment && latestOrder.paymentStatus !== 'UNPAID' && (
                  <li>{paymentStatusLabel(latestOrder.paymentStatus)}</li>
                )}
              </ul>
              {latestNeedsPayment && action ? (
                <div>
                  <p className="mt-4 text-sm font-semibold">Payment needed</p>
                  <PaymentReminder action={action} />
                </div>
              ) : (
                <Link className={`${link} mt-2`} href={orderDetailHref(latestOrder.id)}>
                  View order
                </Link>
              )}
              <div>
                <Link className={link} href={ordersPath}>
                  View all orders
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="mt-3 text-on-surface-variant">
                Orders you place with this account will appear here.
              </p>
              <Link href="/shop" className={link}>
                Continue shopping
              </Link>
            </>
          )}
        </section>
        <section className={card} aria-labelledby="account-saved-addresses">
          <h2 id="account-saved-addresses" className="font-serif text-2xl font-semibold">
            Saved addresses
          </h2>
          {addresses.defaultAddress ? (
            <p className="mt-3 break-words text-on-surface-variant">
              {addresses.defaultAddress.label ? (
                <>Default address · {addresses.defaultAddress.label}</>
              ) : (
                'You have a default address.'
              )}
            </p>
          ) : (
            <p className="mt-3 text-on-surface-variant">
              {addresses.hasAddresses
                ? 'No default address selected.'
                : 'You have no saved addresses.'}
            </p>
          )}
          <Link
            className={link}
            href={addresses.hasAddresses ? addressesPath : `${addressesPath}?view=add`}
          >
            {addresses.hasAddresses ? 'Manage addresses' : 'Add an address'}
          </Link>
        </section>
      </div>
      <section className={card} aria-labelledby="account-profile-security">
        <h2 id="account-profile-security" className="font-serif text-2xl font-semibold">
          Profile &amp; Security
        </h2>
        <p className="mt-3 text-on-surface-variant">
          Update your contact details, sign-in email and password, or manage active sessions.
        </p>
        <Link className={link} href={profilePath}>
          Manage profile and security
        </Link>
      </section>
    </div>
  );
}

function PaymentReminder({ action }: { action: PaymentAction }) {
  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-sm">
        <Money amount={action.outstanding} currency={action.currency} className="font-semibold" />{' '}
        due by{' '}
        <time dateTime={action.deadline}>{deadlineFormat.format(new Date(action.deadline))}</time>
      </p>
      <Link className={link} href={orderDetailHref(action.orderId, { payment: true })}>
        Review payment
      </Link>
    </div>
  );
}
