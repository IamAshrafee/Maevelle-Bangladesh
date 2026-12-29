'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ShopperAccountOverview } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { PrivacyChoices } from '@/components/layout/privacy-choices';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import {
  AlertCircleIcon,
  ChevronRightIcon,
  HeartIcon,
  LogOutIcon,
  MailIcon,
  MapPinIcon,
  PersonIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SupportAgentIcon,
} from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Notice } from '@/components/ui/notice';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { cartStore } from '@/features/cart/browser-runtime';
import { useCartCount } from '@/features/cart/use-cart-count';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { openStorefrontChat } from '@/features/chat/page-context';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { AccountOverviewSkeleton } from './account-loading';
import { accountReadCache } from './account-read-cache';
import { addressesPath, orderDetailHref, ordersPath, profilePath } from './account-routes';
import { formatOrderDate, isOrderSessionError } from './orders/order-api';
import { deliveryLabels, orderStatusBadgeVariant } from './orders/order-labels';
import { fetchAccountOverview, shopperMonogram } from './use-account-summary';
import { PendingReviewsCard } from './reviews/pending-reviews-card';

const card =
  'min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6';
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
    // Tier D safety invariant: never display a cached paymentAction before fresh verification.
    return saved
      ? { kind: 'ready', overview: { ...saved, paymentAction: null } }
      : { kind: 'loading' };
  });
  const [refreshing, setRefreshing] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setRefreshing(true);
    void fetchAccountOverview(partition, abort.signal)
      .then((overview) => {
        if (!abort.signal.aborted) {
          setSummary({ kind: 'ready', overview });
        }
      })
      .catch((cause: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) recheck();
        else
          setSummary((current) => (current.kind === 'ready' ? current : { kind: 'unavailable' }));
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

  const overview = summary.kind === 'ready' ? summary.overview : null;
  const cartCount = useCartCount();
  const cartState = useSyncExternalStore(
    cartStore.subscribe,
    cartStore.getSnapshot,
    cartStore.getServerSnapshot,
  );
  const cartNeedsReview =
    cartState.contexts.length > 1 || cartState.issue?.recovery === 'review';
  const firstName = overview?.shopper.displayName?.trim().split(/\s+/u)[0];
  const monogram = shopperMonogram(overview?.shopper.displayName);
  const wishlistCount =
    wishlist.ownerPartition === partition && wishlist.items ? wishlist.items.length : null;

  return (
    <>
      <TopProgressActivity active={refreshing} activeLabel="Checking your account overview…" />

      {/* Personalized Editorial Greeting */}
      <header className="mb-6 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-subtle font-serif text-headline-md font-semibold text-primary lg:hidden"
          >
            {monogram ?? <PersonIcon size={20} />}
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
              {firstName ? (
                <>Welcome back, {firstName}</>
              ) : overview ? (
                'Your account'
              ) : (
                <>
                  Welcome back
                  <span className="sr-only"> — loading your profile</span>
                </>
              )}
            </h1>
            <p className="truncate text-body-sm text-on-surface-variant lg:hidden">
              {overview?.shopper.email ? (
                overview.shopper.email
              ) : summary.kind === 'loading' ? (
                <InlineTokenSkeleton preset="label" widthClassName="w-[18ch]" />
              ) : null}
            </p>
            <p className="hidden text-body-sm text-on-surface-variant lg:block">
              Orders, saved delivery addresses, and account security in one calm place.
            </p>
          </div>
        </div>
      </header>

      {returnTo && returnTo !== '/account' && (
        <div className="mb-4">
          <IntentPrefetchLink
            className="inline-flex min-h-11 items-center gap-1 text-body-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 press-link focus-visible:outline-2 focus-visible:outline-focus"
            href={returnTo}
          >
            Continue to requested page
            <ChevronRightIcon size={15} />
          </IntentPrefetchLink>
        </div>
      )}

      {message && (
        <Notice className="mb-4" variant="info">
          {message}
        </Notice>
      )}
      {error && (
        <Notice className="mb-4" variant="danger">
          {error}
        </Notice>
      )}

      {cartNeedsReview && (
        <Notice
          className="mb-4"
          variant="brand"
          action={
            <IntentPrefetchLink
              className="inline-flex min-h-9 items-center rounded-full border border-border-subtle bg-surface-container-lowest px-3.5 text-caption font-semibold text-on-surface press-link hover:border-border"
              href="/cart"
            >
              Review bag
            </IntentPrefetchLink>
          }
        >
          You have saved items in your shopping bag ready to review.
        </Notice>
      )}

      {summary.kind === 'loading' && (
        <AccountOverviewSkeleton label="Loading your account overview…" />
      )}

      {summary.kind === 'unavailable' && (
        <div className={card}>
          <p className="mb-3 text-body-md text-on-surface" role="alert">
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
          <OverviewContent
            overview={summary.overview}
            action={action}
            wishlistCount={wishlistCount}
            cartCount={cartCount}
            wishlistNotice={
              wishlist.ownerPartition === partition && wishlist.message
                ? {
                    text: wishlist.message,
                    alert: wishlist.sync === 'error' || wishlist.sync === 'conflicted',
                  }
                : null
            }
            signOut={signOut}
            busy={busy}
          />
          <PendingReviewsCard partition={partition} recheck={recheck} />
        </>
      )}

      {/* Desktop understated Privacy section */}
      <section
        aria-labelledby="account-privacy-title"
        className="mt-8 hidden border-t border-border-subtle pt-5 lg:block"
      >
        <h2
          id="account-privacy-title"
          className="mb-2 text-label-md font-semibold uppercase tracking-wide text-on-surface-variant"
        >
          Privacy preferences
        </h2>
        <PrivacyChoices />
      </section>
    </>
  );
}

function OverviewContent({
  overview,
  action,
  wishlistCount,
  cartCount,
  wishlistNotice,
  signOut,
  busy,
}: {
  overview: ShopperAccountOverview;
  action: PaymentAction | null;
  wishlistCount: number | null;
  cartCount: number | null;
  wishlistNotice: { text: string; alert: boolean } | null;
  signOut: () => void;
  busy: boolean;
}) {
  const { latestOrder, addresses, ordersCount, activeOrdersCount, addressesCount } = overview;
  const latestNeedsPayment = Boolean(action && latestOrder?.id === action.orderId);

  return (
    <div className="grid gap-5">
      {/* Desktop 3-Stat Concierge Strip */}
      <div className="hidden gap-3 lg:grid lg:grid-cols-3">
        <IntentPrefetchLink
          href={ordersPath}
          className="rounded-2xl border border-border-subtle bg-surface-container-lowest px-5 py-4 transition-colors duration-150 press-row hover:border-border focus-visible:outline-2 focus-visible:outline-focus"
        >
          <p className="text-caption font-medium text-on-surface-variant">Total orders</p>
          <p className="mt-1 text-headline-md font-semibold tabular-nums text-on-surface">
            {ordersCount}
          </p>
        </IntentPrefetchLink>
        <IntentPrefetchLink
          href={ordersPath}
          className="rounded-2xl border border-border-subtle bg-surface-container-lowest px-5 py-4 transition-colors duration-150 press-row hover:border-border focus-visible:outline-2 focus-visible:outline-focus"
        >
          <p className="text-caption font-medium text-on-surface-variant">Active orders</p>
          <p
            className={cx(
              'mt-1 text-headline-md font-semibold tabular-nums',
              activeOrdersCount > 0 ? 'text-primary' : 'text-on-surface',
            )}
          >
            {activeOrdersCount}
          </p>
        </IntentPrefetchLink>
        <IntentPrefetchLink
          href={addressesPath}
          className="rounded-2xl border border-border-subtle bg-surface-container-lowest px-5 py-4 transition-colors duration-150 press-row hover:border-border focus-visible:outline-2 focus-visible:outline-focus"
        >
          <p className="text-caption font-medium text-on-surface-variant">Saved addresses</p>
          <p className="mt-1 text-headline-md font-semibold tabular-nums text-on-surface">
            {addressesCount}
          </p>
        </IntentPrefetchLink>
      </div>

      {/* Urgent Payment Needed Spotlight */}
      {action && !latestNeedsPayment && (
        <section
          className="min-w-0 rounded-2xl border border-primary/30 bg-primary-subtle p-5"
          aria-labelledby="account-payment-due"
        >
          <div className="flex items-start gap-3">
            <AlertCircleIcon size={20} className="mt-0.5 text-primary" />
            <div className="min-w-0 flex-1">
              <h2
                id="account-payment-due"
                className="font-serif text-headline-md font-semibold text-on-surface"
              >
                Payment needed
              </h2>
              <p className="mt-0.5 break-words text-body-sm text-on-surface-variant">
                Order{' '}
                <span className="font-semibold tabular-nums text-on-surface">
                  {action.orderNumber}
                </span>
              </p>
              <PaymentReminder action={action} />
            </div>
          </div>
        </section>
      )}

      {/* Latest / Active Order Spotlight Card */}
      <section className={card} aria-labelledby="account-latest-order">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="account-latest-order"
            className="font-serif text-headline-md font-semibold text-on-surface"
          >
            Latest order
          </h2>
          {latestOrder && (
            <Money
              amount={latestOrder.total}
              currency={latestOrder.currency}
              className="text-body-md font-semibold tabular-nums text-on-surface"
            />
          )}
        </div>
        {latestOrder ? (
          <>
            <div className="mt-4 flex items-start gap-3.5">
              {latestOrder.previewItems && latestOrder.previewItems.length > 0 && (
                <div className="flex shrink-0 -space-x-2.5" aria-hidden="true">
                  {latestOrder.previewItems.slice(0, 3).map((item, idx) => (
                    <div
                      key={`${latestOrder.id}-${idx}`}
                      className="size-12 overflow-hidden rounded-xl border-2 border-surface-container-lowest bg-surface-container-low"
                    >
                      {item.thumbnailUrl ? (
                        <StorefrontImage
                          alt={item.title}
                          className="size-full object-cover"
                          height={48}
                          src={item.thumbnailUrl}
                          width={48}
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-on-surface-variant/60">
                          <ShoppingBagIcon size={16} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="break-words text-body-md font-semibold tabular-nums text-on-surface">
                  Order {latestOrder.displayReference ?? latestOrder.number}
                </p>
                <p className="mt-0.5 text-body-sm text-on-surface-variant tabular-nums">
                  <time dateTime={latestOrder.placedAt}>
                    {formatOrderDate(latestOrder.placedAt)}
                  </time>
                  {' · '}
                  {latestOrder.itemCount} {latestOrder.itemCount === 1 ? 'item' : 'items'}
                </p>
                <ul className="mt-2 flex flex-wrap items-center gap-1.5">
                  <li>
                    <Badge variant={orderStatusBadgeVariant[latestOrder.status]}>
                      {orderStatusLabel[latestOrder.status]}
                    </Badge>
                  </li>
                  {latestOrder.status !== 'CANCELLED' && (
                    <li>
                      <Badge variant="neutral">{deliveryLabels[latestOrder.deliveryStatus]}</Badge>
                    </li>
                  )}
                  {!latestNeedsPayment && latestOrder.paymentStatus !== 'UNPAID' && (
                    <li>
                      <Badge variant="neutral">
                        {paymentStatusLabel(latestOrder.paymentStatus)}
                      </Badge>
                    </li>
                  )}
                </ul>
              </div>
            </div>
            {latestNeedsPayment && action ? (
              <div className="mt-3">
                <p className="text-body-sm font-semibold text-primary">Payment needed</p>
                <PaymentReminder action={action} />
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-subtle pt-3">
                <IntentPrefetchLink
                  className="inline-flex min-h-10 items-center gap-1 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
                  href={orderDetailHref(latestOrder.id)}
                >
                  View order
                  <ChevronRightIcon size={15} />
                </IntentPrefetchLink>
                <IntentPrefetchLink
                  className="inline-flex min-h-10 items-center text-body-sm font-medium text-on-surface-variant hover:text-on-surface press-link focus-visible:outline-2 focus-visible:outline-focus"
                  href={ordersPath}
                >
                  All orders ({ordersCount})
                </IntentPrefetchLink>
              </div>
            )}
          </>
        ) : (
          <div className="mt-3">
            <p className="text-body-sm text-on-surface-variant">
              Orders you place with this account will appear here with live delivery updates.
            </p>
            <IntentPrefetchLink
              href="/shop"
              className="mt-3 inline-flex min-h-10 items-center gap-1 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
            >
              Explore the collection
              <ChevronRightIcon size={15} />
            </IntentPrefetchLink>
          </div>
        )}
      </section>

      {/* Mobile Native iOS Hub Navigation List */}
      <nav aria-label="Account sections" className="grid gap-4 lg:hidden">
        <div className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest">
          <HubRow
            href={ordersPath}
            Icon={ReceiptIcon}
            label="My Orders"
            meta={
              activeOrdersCount > 0
                ? `${activeOrdersCount} active`
                : ordersCount > 0
                  ? `${ordersCount}`
                  : undefined
            }
            metaHighlight={activeOrdersCount > 0}
          />
          <HubRow
            href={addressesPath}
            Icon={MapPinIcon}
            label="Saved Addresses"
            meta={
              addresses.defaultAddress?.label
                ? addresses.defaultAddress.label
                : addressesCount > 0
                  ? `${addressesCount}`
                  : 'Add'
            }
          />
          <HubRow
            href={profilePath}
            Icon={ShieldCheckIcon}
            label="Profile & Security"
            description="Details, password & active sessions"
          />
        </div>

        <div className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest">
          <HubRow
            href="/wishlist"
            Icon={HeartIcon}
            label="Wishlist"
            meta={wishlistCount !== null && wishlistCount > 0 ? `${wishlistCount}` : undefined}
          />
          <HubRow
            href="/cart"
            Icon={ShoppingBagIcon}
            label="Shopping Bag"
            meta={cartCount !== null && cartCount > 0 ? `${cartCount}` : undefined}
          />
        </div>

        {wishlistNotice && (
          <Notice variant={wishlistNotice.alert ? 'danger' : 'info'}>{wishlistNotice.text}</Notice>
        )}

        <div className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest">
          <button
            type="button"
            onClick={() => openStorefrontChat()}
            className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left press-row focus-visible:outline-2 focus-visible:outline-focus"
          >
            <span className="flex items-center gap-3">
              <SupportAgentIcon size={19} className="text-on-surface-variant" />
              <span className="text-body-md font-medium text-on-surface">Need help?</span>
            </span>
            <ChevronRightIcon size={16} className="text-on-surface-variant/70" />
          </button>
          <IntentPrefetchLink
            href="/contact"
            className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left press-row focus-visible:outline-2 focus-visible:outline-focus"
          >
            <span className="flex items-center gap-3">
              <MailIcon size={19} className="text-on-surface-variant" />
              <span className="text-body-md font-medium text-on-surface">Contact Us</span>
            </span>
            <ChevronRightIcon size={16} className="text-on-surface-variant/70" />
          </IntentPrefetchLink>
          <div className="px-4 py-3">
            <PrivacyChoices />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={signOut}
            className="flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left text-danger press-row disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <LogOutIcon size={19} />
            <span className="text-body-md font-medium">{busy ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </nav>

      {/* Desktop Secondary Concierge Cards */}
      <div className="hidden gap-4 lg:grid lg:grid-cols-2">
        <section className={card} aria-labelledby="account-saved-addresses">
          <h2
            id="account-saved-addresses"
            className="font-serif text-headline-md font-semibold text-on-surface"
          >
            Saved addresses
          </h2>
          {addresses.defaultAddress ? (
            <p className="mt-2 break-words text-body-sm text-on-surface-variant">
              {addresses.defaultAddress.label ? (
                <>
                  Default ·{' '}
                  <span className="font-medium text-on-surface">
                    {addresses.defaultAddress.label}
                  </span>
                </>
              ) : (
                'You have a default delivery address.'
              )}
            </p>
          ) : (
            <p className="mt-2 text-body-sm text-on-surface-variant">
              {addresses.hasAddresses
                ? 'No default address selected.'
                : 'Add a delivery address for faster checkout.'}
            </p>
          )}
          <IntentPrefetchLink
            className="mt-3 inline-flex min-h-10 items-center gap-1 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
            href={addresses.hasAddresses ? addressesPath : `${addressesPath}?view=add`}
          >
            {addresses.hasAddresses ? 'Manage addresses' : 'Add an address'}
            <ChevronRightIcon size={15} />
          </IntentPrefetchLink>
        </section>

        <section className={card} aria-labelledby="account-shopping-desktop">
          <h2
            id="account-shopping-desktop"
            className="font-serif text-headline-md font-semibold text-on-surface"
          >
            Shopping
          </h2>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            <IntentPrefetchLink
              href="/wishlist"
              className="inline-flex min-h-10 items-center gap-1.5 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
            >
              <HeartIcon size={15} />
              Wishlist{wishlistCount !== null && wishlistCount > 0 ? ` (${wishlistCount})` : ''}
            </IntentPrefetchLink>
            <IntentPrefetchLink
              href="/cart"
              className="inline-flex min-h-10 items-center gap-1.5 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
            >
              <ShoppingBagIcon size={15} />
              Shopping bag{cartCount !== null && cartCount > 0 ? ` (${cartCount})` : ''}
            </IntentPrefetchLink>
          </div>
          {wishlistNotice && (
            <p
              className={cx(
                'mt-2 text-caption',
                wishlistNotice.alert ? 'text-danger' : 'text-on-surface-variant',
              )}
              role={wishlistNotice.alert ? 'alert' : 'status'}
            >
              {wishlistNotice.text}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function HubRow({
  href,
  Icon,
  label,
  description,
  meta,
  metaHighlight,
}: {
  href: string;
  Icon: typeof ReceiptIcon;
  label: string;
  description?: string | undefined;
  meta?: string | undefined;
  metaHighlight?: boolean | undefined;
}) {
  return (
    <IntentPrefetchLink
      href={href}
      className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 press-row hover:bg-surface-container-low/60 focus-visible:outline-2 focus-visible:outline-focus"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon size={19} className="shrink-0 text-on-surface-variant" />
        <span className="min-w-0">
          <span className="block truncate text-body-md font-medium text-on-surface">{label}</span>
          {description && (
            <span className="block truncate text-caption text-on-surface-variant">
              {description}
            </span>
          )}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {meta && (
          <span
            className={cx(
              'text-caption font-semibold tabular-nums',
              metaHighlight
                ? 'rounded-full bg-primary px-2 py-0.5 text-on-primary'
                : 'text-on-surface-variant',
            )}
          >
            {meta}
          </span>
        )}
        <ChevronRightIcon size={16} className="text-on-surface-variant/70" />
      </span>
    </IntentPrefetchLink>
  );
}

function PaymentReminder({ action }: { action: PaymentAction }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const remainingMs = Math.max(0, Date.parse(action.deadline) - now);
  const totalMinutes = Math.floor(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const countdown =
    remainingMs <= 0
      ? 'Closing shortly'
      : hours >= 24
        ? `${Math.floor(hours / 24)}d ${hours % 24}h left`
        : hours > 0
          ? `${hours}h ${minutes}m left`
          : `${Math.max(1, minutes)}m left`;

  return (
    <div className="mt-2.5 border-t border-primary/15 pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-on-surface">
          <Money
            amount={action.outstanding}
            currency={action.currency}
            className="font-semibold tabular-nums"
          />{' '}
          due by{' '}
          <time className="tabular-nums" dateTime={action.deadline}>
            {deadlineFormat.format(new Date(action.deadline))}
          </time>
        </p>
        <Badge variant="warning" className="tabular-nums">
          {countdown}
        </Badge>
      </div>
      <IntentPrefetchLink
        className="mt-2 inline-flex min-h-10 items-center gap-1 rounded-full bg-primary px-4 text-body-sm font-semibold text-on-primary press-cta focus-visible:outline-2 focus-visible:outline-focus"
        href={orderDetailHref(action.orderId, { payment: true })}
      >
        Review payment
        <ChevronRightIcon size={15} />
      </IntentPrefetchLink>
    </div>
  );
}
