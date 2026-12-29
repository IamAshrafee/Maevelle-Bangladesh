'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  ShopperOrderDetail,
  ShopperOrderLineDto,
  ShopperOrderLineReviewStateDto,
  ShopperReturnEligibilityDto,
} from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cx } from '@/components/ui/classnames';
import {
  ArrowLeftIcon,
  CopyIcon,
  DownloadIcon,
  ShoppingBagIcon,
  StarIcon,
  TruckIcon,
} from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { StorefrontImage } from '@/components/ui/storefront-image';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
  tryOpenBagDrawer,
} from '@/components/ui/storefront-toast';
import { cartStore } from '@/features/cart/browser-runtime';
import {
  orderStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/features/checkout/placement-labels';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { copyTextToClipboard } from '@/lib/browser/clipboard';
import { useAccountMobileHeader } from '../account-layout';
import { OrderDetailSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { orderDetailHref } from '../account-routes';
import { AccountSupportButton } from '../account-support-button';
import { ShopperAccountAccess } from '../shopper-account-access';
import { formatOrderDate, isOrderSessionError, ordersApi, readShopperOrders } from './order-api';
import {
  buildReviewSubmitHref,
  getOrderReviewState,
  requestShopperReviewAccess,
  reviewModerationLabel,
} from '../reviews/shopper-review-api';
import {
  cancelShopperReturnRequest,
  formatResolutionLabel,
  getShopperReturnEligibility,
} from '../returns/shopper-return-api';
import { ReturnRequestDialog } from '../returns/return-request-dialog';
import { OrderInvoicePrint } from './order-invoice-print';
import {
  deliveryLabels,
  deliveryStatusBadgeVariant,
  orderStatusBadgeVariant,
  paymentStatusBadgeVariant,
  shipmentLabels,
} from './order-labels';
import { OrderMilestoneStepper } from './order-milestone-stepper';
import { OrderPaymentActions } from './order-payment-actions';

const hasAmount = (amount: string) => !/^0(?:\.0+)?$/.test(amount);
const words = (value: string) => value.toLowerCase().replaceAll('_', ' ');
const quantity = (value: string) =>
  value.replace(/\.(\d*?[1-9])?0+$/, (_, digits: string | undefined) =>
    digits ? `.${digits}` : '',
  );

export function OrderDetail({
  id,
  history,
  showPayment,
}: {
  id: string;
  history: string;
  showPayment: boolean;
}) {
  return (
    <ShopperAccountAccess
      title="Order details"
      purpose="see your orders"
      path={orderDetailHref(id, { history, payment: showPayment })}
      section="orders"
      checkingVariant="order-detail"
      mobileBackHref={history}
      mobileBackLabel="My Orders"
    >
      {(partition, recheck) => (
        <Details key={id} {...{ id, partition, recheck, history, showPayment }} />
      )}
    </ShopperAccountAccess>
  );
}

function Details({
  id,
  partition,
  recheck,
  history,
  showPayment,
}: {
  id: string;
  history: string;
  showPayment: boolean;
  partition: string;
  recheck: () => void;
}) {
  const cacheKey = `order:${id}`;
  const [order, setOrder] = useState<ShopperOrderDetail | undefined>(() =>
    accountReadCache().read<ShopperOrderDetail>(partition, cacheKey),
  );
  const [refreshing, setRefreshing] = useState(true);
  const [issue, setIssue] = useState<'missing' | 'retry'>();
  const [attempt, setAttempt] = useState(0);
  const recheckRef = useRef(recheck);
  useAccountMobileHeader({
    mobileTitle: 'Order details',
    mobileBackHref: history,
    mobileBackLabel: 'My Orders',
  });
  useEffect(() => {
    recheckRef.current = recheck;
  }, [recheck]);
  useEffect(() => {
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    setRefreshing(true);
    void readShopperOrders<ShopperOrderDetail>(`${ordersApi}/${id}`, partition, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) {
          accountReadCache().write(partition, cacheKey, data, ticket);
          setOrder(data);
        }
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(error)) recheckRef.current();
        else
          setIssue(
            error instanceof StorefrontClientApiError && error.status === 404 ? 'missing' : 'retry',
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setRefreshing(false);
      });
    return () => abort.abort();
  }, [id, partition, attempt, cacheKey]);

  useEffect(() => {
    if (order && showPayment) document.getElementById('order-payment')?.focus();
  }, [order, showPayment]);

  return (
    <>
      <TopProgressActivity
        active={refreshing && Boolean(order)}
        activeLabel="Checking order updates…"
      />
      <Link
        href={history}
        className="mb-3 hidden min-h-10 items-center gap-1.5 text-body-sm font-semibold text-primary press-link lg:inline-flex"
      >
        <ArrowLeftIcon size={16} />
        Back to My Orders
      </Link>
      {!order ? (
        issue ? (
          <>
            <h1 className="mt-2 font-serif text-headline-lg-mobile font-semibold sm:mt-3 sm:text-headline-lg">
              Order details
            </h1>
            <Notice
              className="mt-5"
              variant={issue === 'missing' ? 'info' : 'danger'}
              action={
                issue === 'retry' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIssue(undefined);
                      setAttempt((v) => v + 1);
                    }}
                  >
                    Try again
                  </Button>
                ) : undefined
              }
            >
              {issue === 'missing'
                ? 'This order could not be found.'
                : 'Order details could not be loaded.'}
            </Notice>
          </>
        ) : (
          <div className="mt-2">
            <OrderDetailSkeleton label="Loading order details…" />
          </div>
        )
      ) : (
        <>
          <div className="print:hidden">
            <OrderContent
              order={order}
              partition={partition}
              recheck={recheck}
              onRefreshOrder={() => setAttempt((value) => value + 1)}
            />
          </div>
          <OrderInvoicePrint order={order} />
        </>
      )}
    </>
  );
}

function Section({
  title,
  children,
  id,
  action,
}: {
  title: string;
  children: ReactNode;
  id?: string;
  action?: ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label={id ? title : undefined}
      className="min-w-0 scroll-mt-36 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-headline-md font-semibold text-on-surface">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function OrderContent({
  order,
  partition,
  recheck,
  onRefreshOrder,
}: {
  order: ShopperOrderDetail;
  partition: string;
  recheck: () => void;
  onRefreshOrder: () => void;
}) {
  const router = useRouter();
  const currency = order.currency;
  const pay = order.payment;
  const cancelled = order.status === 'CANCELLED';
  const lineById = new Map(order.lines.map((line) => [line.id, line.title]));
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [reviewingLineId, setReviewingLineId] = useState<string | null>(null);
  const [returnEligibility, setReturnEligibility] = useState<ShopperReturnEligibilityDto | null>(
    null,
  );
  const [returnDialogOpen, setReturnDialogOpen] = useState(false);
  const [cancellingReturn, setCancellingReturn] = useState<{
    id: string;
    number: string;
    version: number;
  } | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [returnRefreshSeq, setReturnRefreshSeq] = useState(0);
  const reviewCacheKey = `order-review:${order.id}`;
  const [reviewStates, setReviewStates] = useState<
    ReadonlyMap<string, ShopperOrderLineReviewStateDto>
  >(() => {
    const cached = accountReadCache().read<readonly ShopperOrderLineReviewStateDto[]>(
      partition,
      reviewCacheKey,
    );
    return new Map((cached ?? []).map((entry) => [entry.orderLineId, entry]));
  });

  useEffect(() => {
    if (cancelled) {
      setReviewStates(new Map());
      return;
    }
    const cache = accountReadCache();
    cache.authorize(partition);
    const cached = cache.read<readonly ShopperOrderLineReviewStateDto[]>(partition, reviewCacheKey);
    if (cached) {
      setReviewStates(new Map(cached.map((entry) => [entry.orderLineId, entry])));
    }
    const abort = new AbortController();
    const ticket = cache.ticket();
    void getOrderReviewState(partition, order.id, abort.signal)
      .then((lines) => {
        if (abort.signal.aborted) return;
        cache.write(partition, reviewCacheKey, lines, ticket);
        setReviewStates(new Map(lines.map((entry) => [entry.orderLineId, entry])));
      })
      .catch((cause) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) recheck();
      });
    return () => abort.abort();
  }, [cancelled, order.id, partition, recheck, reviewCacheKey]);

  useEffect(() => {
    if (cancelled || order.deliveryStatus === 'PREPARING' || order.deliveryStatus === 'SHIPPING') {
      setReturnEligibility(null);
      return;
    }
    const abort = new AbortController();
    void getShopperReturnEligibility(partition, order.id, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) setReturnEligibility(data);
      })
      .catch((cause) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) recheck();
      });
    return () => abort.abort();
  }, [cancelled, order.deliveryStatus, order.id, partition, recheck, returnRefreshSeq]);

  async function confirmCancelReturn() {
    if (!cancellingReturn || cancelBusy) return;
    setCancelBusy(true);
    try {
      await cancelShopperReturnRequest(partition, cancellingReturn.id, cancellingReturn.version);
      showStorefrontToast({
        message: `Return request ${cancellingReturn.number} cancelled.`,
        icon: 'check',
      });
      accountReadCache().invalidateKey(`order:${order.id}`);
      accountReadCache().invalidatePrefix('orders:');
      setCancellingReturn(null);
      setReturnRefreshSeq((s) => s + 1);
      onRefreshOrder();
    } catch (cause) {
      showStorefrontToast({
        message:
          cause instanceof Error && cause.message
            ? cause.message
            : 'Could not cancel this return request right now.',
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    } finally {
      setCancelBusy(false);
    }
  }

  async function openReviewForLine(orderLineId: string) {
    if (reviewingLineId) return;
    setReviewingLineId(orderLineId);
    try {
      const access = await requestShopperReviewAccess(partition, orderLineId);
      router.push(buildReviewSubmitHref(access));
    } catch (cause) {
      setReviewingLineId(null);
      if (isOrderSessionError(cause)) {
        recheck();
        return;
      }
      showStorefrontToast({
        message:
          cause instanceof Error && cause.message
            ? cause.message
            : 'Could not open the review form right now.',
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    }
  }

  const reorderableLines = order.lines.filter(
    (line) => !line.cancelledAt && line.canReorder && line.variantId,
  );

  async function addLineToBag(line: ShopperOrderLineDto) {
    if (!line.variantId || addingKey) return;
    setAddingKey(line.id);
    try {
      const requested = Math.max(
        1,
        Math.min(Math.floor(Number(line.quantity)) || 1, line.availableQuantity || 1),
      );
      await cartStore.addItemOptimistic(line.variantId, requested);
      showStorefrontToast({
        message: `${line.title} added to bag.`,
        icon: 'bag',
        durationMs: ACTION_TOAST_DURATION_MS,
        action: {
          label: 'View bag',
          onClick: () => {
            if (!tryOpenBagDrawer()) window.location.assign('/cart');
          },
        },
      });
    } catch (cause) {
      showStorefrontToast({
        message: cause instanceof Error ? cause.message : 'Could not add this item to your bag.',
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    } finally {
      setAddingKey(null);
    }
  }

  async function buyAgainAll() {
    if (!reorderableLines.length || addingKey) return;
    setAddingKey('all');
    let added = 0;
    let skipped = order.lines.length - reorderableLines.length;
    try {
      for (const line of reorderableLines) {
        if (!line.variantId) continue;
        const requested = Math.max(
          1,
          Math.min(Math.floor(Number(line.quantity)) || 1, line.availableQuantity || 1),
        );
        try {
          await cartStore.addItemOptimistic(line.variantId, requested);
          added += 1;
        } catch {
          skipped += 1;
        }
      }
      if (added > 0) {
        showStorefrontToast({
          message:
            skipped > 0
              ? `Added ${added} available ${added === 1 ? 'piece' : 'pieces'}. ${skipped} unavailable.`
              : `Added ${added} ${added === 1 ? 'piece' : 'pieces'} to your bag.`,
          icon: 'bag',
          durationMs: ACTION_TOAST_DURATION_MS,
          action: {
            label: 'View bag',
            onClick: () => {
              if (!tryOpenBagDrawer()) window.location.assign('/cart');
            },
          },
        });
      } else {
        showStorefrontToast({
          message: 'These pieces are currently unavailable to reorder.',
          icon: 'alert',
          tone: 'danger',
          durationMs: ACTION_TOAST_DURATION_MS,
        });
      }
    } finally {
      setAddingKey(null);
    }
  }

  async function copyTracking(trackingNumber: string) {
    const ok = await copyTextToClipboard(trackingNumber);
    showStorefrontToast({
      message: ok ? `Tracking number ${trackingNumber} copied.` : 'Could not copy tracking number.',
      icon: ok ? 'check' : 'alert',
      tone: ok ? 'neutral' : 'danger',
    });
  }

  const steps = [
    { label: 'Order placed', time: order.placedAt },
    { label: 'Order confirmed', time: order.confirmedAt },
    { label: 'Order completed', time: order.completedAt },
    { label: 'Order cancelled', time: order.cancelledAt },
  ].filter((entry) => entry.time);

  return (
    <>
      <header className="mb-5 border-b border-border-subtle pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="break-words font-serif text-headline-lg-mobile font-semibold tabular-nums text-on-surface sm:text-headline-lg">
              Order {order.displayReference ?? order.number}
            </h1>
            <p className="mt-1 text-body-sm tabular-nums text-on-surface-variant">
              Placed <time dateTime={order.placedAt}>{formatOrderDate(order.placedAt)}</time>
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Badge variant={orderStatusBadgeVariant[order.status]}>
                {orderStatusLabel[order.status]}
              </Badge>
              {!cancelled && (
                <Badge variant={deliveryStatusBadgeVariant[order.deliveryStatus]}>
                  {deliveryLabels[order.deliveryStatus]}
                </Badge>
              )}
              <Badge variant={paymentStatusBadgeVariant(order.paymentStatus)}>
                {paymentStatusLabel(order.paymentStatus)}
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => window.print()}
            >
              <DownloadIcon size={15} />
              Print / Invoice
            </Button>
            {returnEligibility?.eligible && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => setReturnDialogOpen(true)}
              >
                Request return / exchange
              </Button>
            )}
            {returnEligibility?.reason === 'WINDOW_EXPIRED' &&
              order.deliveryStatus === 'DELIVERED' &&
              returnEligibility.windowEndsAt && (
                <span className="text-caption text-on-surface-variant">
                  {returnEligibility.windowDays}-day return window ended{' '}
                  {formatOrderDate(returnEligibility.windowEndsAt)}
                </span>
              )}
            {reorderableLines.length > 0 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="rounded-full"
                loading={addingKey === 'all'}
                disabled={Boolean(addingKey)}
                onClick={() => void buyAgainAll()}
              >
                <ShoppingBagIcon size={15} />
                Buy again
              </Button>
            )}
          </div>
        </div>

        {/* Visual Order & Delivery Milestone Stepper */}
        <div className="mt-6">
          <OrderMilestoneStepper order={order} />
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <AccountSupportButton orderId={order.id} />
        {order.supportEmail && (
          <Link
            className="inline-flex min-h-10 items-center text-body-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 press-link"
            href={`mailto:${order.supportEmail}?subject=${encodeURIComponent(`Help with order ${order.displayReference ?? order.number}`)}`}
          >
            Email concierge
          </Link>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid gap-4">
          <Section
            title="Items"
            action={
              <span className="text-caption font-medium tabular-nums text-on-surface-variant">
                {order.itemCount} {order.itemCount === 1 ? 'piece' : 'pieces'}
              </span>
            }
          >
            <ul className="divide-y divide-border-subtle">
              {order.lines.map((line) => {
                const isUnavailable = !line.canReorder && !line.cancelledAt;
                const reviewState = reviewStates.get(line.id);
                return (
                  <li key={line.id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="size-15 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-surface-container-low">
                          {line.thumbnailUrl ? (
                            <StorefrontImage
                              alt={line.title}
                              className="size-full object-cover"
                              height={60}
                              src={line.thumbnailUrl}
                              width={60}
                            />
                          ) : (
                            <div className="flex size-full items-center justify-center text-on-surface-variant/60">
                              <ShoppingBagIcon size={18} />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          {line.productHandle ? (
                            <IntentPrefetchLink
                              href={`/products/${encodeURIComponent(line.productHandle)}`}
                              className="break-words text-body-md font-medium text-on-surface hover:text-primary hover:underline press-link"
                            >
                              {line.title}
                            </IntentPrefetchLink>
                          ) : (
                            <p className="break-words text-body-md font-medium text-on-surface">
                              {line.title}
                            </p>
                          )}
                          {line.variant && (
                            <p className="text-caption text-on-surface-variant">{line.variant}</p>
                          )}
                          <p className="mt-0.5 text-caption tabular-nums text-on-surface-variant">
                            {quantity(line.quantity)} ×{' '}
                            <Money amount={line.unitPrice} currency={currency} />
                          </p>
                          {line.cancelledAt && (
                            <Badge variant="danger" className="mt-1.5">
                              Cancelled {formatOrderDate(line.cancelledAt)}
                            </Badge>
                          )}
                          {isUnavailable && (
                            <p className="mt-1 text-caption text-on-surface-variant">
                              {line.availabilityStatus === 'OUT_OF_STOCK'
                                ? 'Currently sold out'
                                : 'No longer available'}
                            </p>
                          )}
                          {reviewState?.reviewSubmitted && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant={
                                  reviewState.reviewStatus === 'APPROVED'
                                    ? 'success'
                                    : reviewState.reviewStatus === 'REJECTED'
                                      ? 'neutral'
                                      : 'info'
                                }
                              >
                                <StarIcon aria-hidden="true" size={11} />
                                {reviewState.reviewRating ? ` ${reviewState.reviewRating}/5 · ` : ' '}
                                {reviewModerationLabel(reviewState.reviewStatus)}
                              </Badge>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <Money
                          amount={line.total}
                          currency={currency}
                          className="text-body-md font-semibold tabular-nums text-on-surface"
                        />
                        {reviewState?.isEligible && !line.cancelledAt && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-full px-3 text-caption"
                            loading={reviewingLineId === line.id}
                            disabled={Boolean(reviewingLineId)}
                            onClick={() => void openReviewForLine(line.id)}
                          >
                            <StarIcon aria-hidden="true" size={12} />
                            Write a review
                          </Button>
                        )}
                        {line.canReorder && line.variantId && !line.cancelledAt && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-full px-3 text-caption"
                            loading={addingKey === line.id}
                            disabled={Boolean(addingKey)}
                            onClick={() => void addLineToBag(line)}
                          >
                            Buy again
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section
            title={order.isGift ? 'Delivering to (Gift recipient)' : 'Delivery'}
            action={
              order.isGift ? (
                <Badge variant="brand">
                  {order.hidePricesOnParcel ? 'Gift · Prices hidden on parcel' : 'Gift order'}
                </Badge>
              ) : undefined
            }
          >
            {order.deliveryAddress && (
              <address className="not-italic text-body-sm text-on-surface-variant">
                <p className="font-semibold text-on-surface">{order.deliveryAddress.recipient}</p>
                {order.deliveryAddress.phone && (
                  <p className="tabular-nums">{order.deliveryAddress.phone}</p>
                )}
                <p>{order.deliveryAddress.line1}</p>
                {order.deliveryAddress.line2 && <p>{order.deliveryAddress.line2}</p>}
                <p>
                  {[
                    order.deliveryAddress.area,
                    order.deliveryAddress.city,
                    order.deliveryAddress.district,
                    order.deliveryAddress.postalCode,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              </address>
            )}
            {order.giftMessage && (
              <div className="mt-3 rounded-xl border border-primary/20 bg-primary-subtle/50 p-3.5 text-body-sm">
                <p className="text-caption font-semibold uppercase tracking-wide text-on-surface-variant">
                  Gift message
                </p>
                <p className="mt-1 whitespace-pre-wrap text-on-surface">{order.giftMessage}</p>
              </div>
            )}
            {order.billingAddress && (
              <div className="mt-4 border-t border-border-subtle pt-3 text-body-sm text-on-surface-variant">
                <p className="mb-1 text-caption font-semibold uppercase tracking-wide text-on-surface-variant">
                  Billing address
                </p>
                <address className="not-italic">
                  <p className="font-semibold text-on-surface">{order.billingAddress.recipient}</p>
                  {order.billingAddress.phone && (
                    <p className="tabular-nums">{order.billingAddress.phone}</p>
                  )}
                  <p>{order.billingAddress.line1}</p>
                  {order.billingAddress.line2 && <p>{order.billingAddress.line2}</p>}
                  <p>
                    {[
                      order.billingAddress.area,
                      order.billingAddress.city,
                      order.billingAddress.district,
                      order.billingAddress.postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </address>
              </div>
            )}
            {order.shipments.length > 0 ? (
              <ol className="mt-4 grid gap-3">
                {order.shipments.map((shipment, index) => (
                  <li
                    key={shipment.id}
                    className="rounded-xl border border-border-subtle bg-surface-container-low/50 p-3.5 text-body-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-semibold text-on-surface">
                        <TruckIcon size={16} className="text-on-surface-variant" />
                        Shipment {index + 1}
                        {shipment.carrier ? ` · ${shipment.carrier}` : ''}
                      </span>
                      <Badge variant={shipment.status === 'DELIVERED' ? 'success' : 'info'}>
                        {shipmentLabels[shipment.status] ?? 'Status pending'}
                      </Badge>
                    </div>
                    {shipment.deliveredAt ? (
                      <p className="mt-1 text-caption tabular-nums text-on-surface-variant">
                        Delivered {formatOrderDate(shipment.deliveredAt)}
                      </p>
                    ) : (
                      shipment.handedOverAt && (
                        <p className="mt-1 text-caption tabular-nums text-on-surface-variant">
                          Shipped {formatOrderDate(shipment.handedOverAt)}
                        </p>
                      )
                    )}
                    {shipment.trackingNumber && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface-container-lowest px-3 py-2">
                        <span className="min-w-0 flex-1 break-all font-mono text-caption font-medium tabular-nums text-on-surface">
                          {shipment.trackingNumber}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 rounded-full px-2.5 text-caption"
                          aria-label={`Copy tracking number ${shipment.trackingNumber}`}
                          onClick={() => void copyTracking(shipment.trackingNumber!)}
                        >
                          <CopyIcon size={14} />
                          Copy
                        </Button>
                      </div>
                    )}
                    {shipment.trackingUrl && (
                      <a
                        className="mt-2 inline-flex min-h-10 items-center text-body-sm font-semibold text-primary underline press-link"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={shipment.trackingUrl}
                      >
                        Track with courier (new tab)
                      </a>
                    )}
                    <ul className="mt-2 space-y-1 text-caption text-on-surface-variant">
                      {shipment.items.map((item, i) => (
                        <li key={`${item.lineId}-${i}`} className="tabular-nums">
                          {lineById.get(item.lineId) ?? 'Order item'} × {quantity(item.quantity)}
                          {hasAmount(item.deliveredQuantity) &&
                            ` · ${quantity(item.deliveredQuantity)} delivered`}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-body-sm text-on-surface-variant">
                {cancelled
                  ? 'The order was cancelled before shipping.'
                  : 'Tracking details will appear once your parcel is handed to the courier.'}
              </p>
            )}
          </Section>

          {(order.returns.length > 0 || order.refunds.length > 0) && (
            <Section title="Returns and refunds">
              <ul className="grid gap-2.5 text-body-sm">
                {order.returns.map((entry) => (
                  <li key={entry.id} className="space-y-1.5 rounded-xl border border-border-subtle p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums">Return {entry.number}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entry.preferredResolution && (
                          <Badge variant="neutral">
                            {formatResolutionLabel(entry.preferredResolution)}
                          </Badge>
                        )}
                        <Badge
                          variant={
                            entry.status === 'CANCELLED'
                              ? 'neutral'
                              : entry.authorization === 'REJECTED'
                                ? 'danger'
                                : entry.authorization === 'APPROVED' ||
                                    entry.authorization === 'PARTIALLY_APPROVED'
                                  ? 'success'
                                  : 'info'
                          }
                        >
                          {entry.status === 'CANCELLED'
                            ? 'Cancelled'
                            : entry.authorization === 'PENDING'
                              ? 'Awaiting review'
                              : words(entry.authorization)}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-caption text-on-surface-variant">
                      Requested {formatOrderDate(entry.placedAt)}
                      {entry.resolution !== 'PENDING' && ` · ${words(entry.resolution)}`}
                    </p>
                    {entry.rejectionReason && (
                      <p className="text-caption text-danger">Reason: {entry.rejectionReason}</p>
                    )}
                    {entry.canCancel && entry.version && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="mt-1 h-8 rounded-full px-3 text-caption text-danger hover:bg-error-container/50"
                        onClick={() =>
                          setCancellingReturn({
                            id: entry.id,
                            number: entry.number,
                            version: Number(entry.version),
                          })
                        }
                      >
                        Cancel request
                      </Button>
                    )}
                  </li>
                ))}
                {order.refunds.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-xl border border-border-subtle p-3 tabular-nums"
                  >
                    <Money amount={entry.amount} currency={currency} className="font-semibold" /> ·{' '}
                    {entry.status === 'UNKNOWN_EXTERNAL_OUTCOME'
                      ? 'Under review'
                      : words(entry.status)}{' '}
                    · {formatOrderDate(entry.requestedAt)}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="grid gap-4">
          <Section
            title="Payment summary"
            id="order-payment"
            action={
              <Badge variant={paymentStatusBadgeVariant(order.paymentStatus)}>
                {paymentStatusLabel(order.paymentStatus)}
              </Badge>
            }
          >
            <p className="mb-3 text-body-sm text-on-surface-variant">
              {paymentMethodLabel[pay.method]}
            </p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-body-sm">
              {[
                { label: 'Subtotal', amount: order.subtotal, emphasis: false },
                { label: 'Discount', amount: order.discount, emphasis: false },
                { label: 'Delivery', amount: order.deliveryCharge, emphasis: false },
                ...(hasAmount(order.tax)
                  ? [{ label: 'Tax', amount: order.tax, emphasis: false }]
                  : []),
                ...(hasAmount(order.paymentFee)
                  ? [{ label: 'Payment fee', amount: order.paymentFee, emphasis: false }]
                  : []),
                ...(hasAmount(order.roundingAdjustment)
                  ? [
                      {
                        label: 'Rounding adjustment',
                        amount: order.roundingAdjustment,
                        emphasis: false,
                      },
                    ]
                  : []),
                ...(order.originalTotal !== order.total
                  ? [
                      {
                        label: 'Original order total',
                        amount: order.originalTotal,
                        emphasis: false,
                      },
                    ]
                  : []),
                { label: 'Order total', amount: order.total, emphasis: true },
                { label: 'Amount received', amount: pay.allocated, emphasis: false },
                ...(pay.authorizedWaiver && hasAmount(pay.authorizedWaiver)
                  ? [
                      {
                        label: 'Authorized cash adjustment',
                        amount: pay.authorizedWaiver,
                        emphasis: false,
                      },
                    ]
                  : []),
                ...(hasAmount(pay.refundedFromAllocation)
                  ? [
                      {
                        label: 'Refunded from payment',
                        amount: pay.refundedFromAllocation,
                        emphasis: false,
                      },
                    ]
                  : []),
                ...(!cancelled
                  ? [{ label: 'Outstanding balance', amount: pay.outstanding, emphasis: true }]
                  : []),
              ].map(({ label, amount, emphasis }) => (
                <div key={label} className="contents">
                  <dt
                    className={cx(
                      emphasis
                        ? 'border-t border-border-subtle pt-2 font-semibold text-on-surface'
                        : 'text-on-surface-variant',
                    )}
                  >
                    {label}
                  </dt>
                  <dd
                    className={cx(
                      'text-right tabular-nums',
                      emphasis
                        ? 'border-t border-border-subtle pt-2 font-semibold text-on-surface'
                        : 'text-on-surface',
                    )}
                  >
                    <Money amount={amount} currency={currency} />
                  </dd>
                </div>
              ))}
            </dl>
            {pay.settlementStatus === 'SETTLED_WITH_ADJUSTMENT' && (
              <p className="mt-2.5 text-caption text-on-surface-variant">Settled with adjustment</p>
            )}
            {pay.method !== 'COD' && !cancelled && (
              <OrderPaymentActions
                checkoutId={order.checkoutId}
                partition={partition}
                onSessionChange={recheck}
              />
            )}
          </Section>

          <Section title="Order updates">
            <ol className="grid gap-2 text-body-sm">
              {steps.map(
                (entry) =>
                  entry.time && (
                    <li key={entry.label} className="flex flex-wrap justify-between gap-2">
                      <span className="text-on-surface">{entry.label}</span>
                      <time className="tabular-nums text-on-surface-variant" dateTime={entry.time}>
                        {formatOrderDate(entry.time)}
                      </time>
                    </li>
                  ),
              )}
            </ol>
          </Section>
        </div>
      </div>

      {returnEligibility && (
        <ReturnRequestDialog
          open={returnDialogOpen}
          orderId={order.id}
          orderLabel={order.displayReference ?? order.number}
          partition={partition}
          eligibility={returnEligibility}
          isGift={Boolean(order.isGift)}
          onClose={() => setReturnDialogOpen(false)}
          onConflict={() => {
            setReturnRefreshSeq((s) => s + 1);
            onRefreshOrder();
          }}
          onSubmitted={(returnNumber) => {
            setReturnDialogOpen(false);
            showStorefrontToast({
              message: `Return request ${returnNumber} submitted.`,
              icon: 'check',
            });
            accountReadCache().invalidateKey(`order:${order.id}`);
            accountReadCache().invalidatePrefix('orders:');
            setReturnRefreshSeq((s) => s + 1);
            onRefreshOrder();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(cancellingReturn)}
        title="Cancel return request?"
        confirmLabel="Cancel request"
        variant="danger"
        confirmDisabled={cancelBusy}
        onClose={() => setCancellingReturn(null)}
        onConfirm={() => confirmCancelReturn()}
      >
        <p className="text-body-sm text-on-surface-variant">
          {cancellingReturn
            ? `This will cancel pending request ${cancellingReturn.number}. You can submit a new request while your ${returnEligibility?.windowDays ?? 7}-day return window is open.`
            : ''}
        </p>
      </ConfirmDialog>
    </>
  );
}
