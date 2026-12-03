'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { ShopperOrderDetail } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { Button } from '@/components/ui/button';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { orderDetailHref } from '../account-routes';
import { AccountSupportButton } from '../account-support-button';
import { ShopperAccountAccess } from '../shopper-account-access';
import { formatOrderDate, isOrderSessionError, ordersApi, readShopperOrders } from './order-api';
import { deliveryLabels, shipmentLabels } from './order-labels';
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
  const [order, setOrder] = useState<ShopperOrderDetail>();
  const [issue, setIssue] = useState<'missing' | 'retry'>();
  const [attempt, setAttempt] = useState(0);
  const recheckRef = useRef(recheck);
  useEffect(() => {
    recheckRef.current = recheck;
  }, [recheck]);
  useEffect(() => {
    const abort = new AbortController();
    void readShopperOrders<ShopperOrderDetail>(`${ordersApi}/${id}`, partition, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) setOrder(data);
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(error)) recheckRef.current();
        else
          setIssue(
            error instanceof StorefrontClientApiError && error.status === 404 ? 'missing' : 'retry',
          );
      });
    return () => abort.abort();
  }, [id, partition, attempt]);

  useEffect(() => {
    if (order && showPayment) document.getElementById('order-payment')?.focus();
  }, [order, showPayment]);

  return (
    <>
      <Link href={history} className="inline-flex min-h-12 items-center text-primary underline">
        Back to My Orders
      </Link>
      {!order ? (
        <>
          <h1 className="mt-4 font-serif text-3xl font-semibold">Order details</h1>
          {issue ? (
            <div role="alert" className="mt-5 space-y-3">
              <p>
                {issue === 'missing'
                  ? 'This order could not be found.'
                  : 'Order details could not be loaded.'}
              </p>
              {issue === 'retry' && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setIssue(undefined);
                    setAttempt((v) => v + 1);
                  }}
                >
                  Try again
                </Button>
              )}
            </div>
          ) : (
            <p role="status" className="mt-5">
              Loading order details…
            </p>
          )}
        </>
      ) : (
        <OrderContent order={order} partition={partition} recheck={recheck} />
      )}
    </>
  );
}

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label={id ? title : undefined}
      className="min-w-0 scroll-mt-36 rounded-xl border border-border bg-surface-container-lowest p-4 sm:p-5"
    >
      <h2 className="mb-3 font-serif text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function OrderContent({
  order,
  partition,
  recheck,
}: {
  order: ShopperOrderDetail;
  partition: string;
  recheck: () => void;
}) {
  const currency = order.currency;
  const pay = order.payment;
  const cancelled = order.status === 'CANCELLED';
  const lineById = new Map(order.lines.map((line) => [line.id, line.title]));
  const steps = [
    { label: 'Order placed', time: order.placedAt },
    { label: 'Order confirmed', time: order.confirmedAt },
    { label: 'Order completed', time: order.completedAt },
    { label: 'Order cancelled', time: order.cancelledAt },
  ].filter((entry) => entry.time);
  return (
    <>
      <header className="my-5 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <h1 className="break-words font-serif text-3xl font-semibold sm:text-4xl">
            Order {order.number}
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant">
            Placed {formatOrderDate(order.placedAt)}
          </p>
        </div>
        <div className="text-sm">
          <p className="font-semibold">{orderStatusLabel[order.status]}</p>
          <p>{deliveryLabels[order.deliveryStatus]}</p>
        </div>
      </header>
      <div className="my-4">
        <AccountSupportButton orderId={order.id} />
      </div>
      {order.supportEmail && (
        <Link
          className="mb-4 inline-flex min-h-12 items-center font-semibold text-primary underline"
          href={`mailto:${order.supportEmail}?subject=${encodeURIComponent(`Help with order ${order.number}`)}`}
        >
          Get help with this order
        </Link>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid gap-4">
          <Section title="Items">
            <ul className="divide-y divide-border">
              {order.lines.map((line) => (
                <li key={line.id} className="flex flex-wrap justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{line.title}</p>
                    {line.variant && (
                      <p className="text-sm text-on-surface-variant">{line.variant}</p>
                    )}
                    <p className="text-sm">
                      {quantity(line.quantity)} ×{' '}
                      <Money amount={line.unitPrice} currency={currency} />
                    </p>
                    {line.cancelledAt && (
                      <p className="text-sm">Cancelled {formatOrderDate(line.cancelledAt)}</p>
                    )}
                  </div>
                  <Money amount={line.total} currency={currency} className="font-semibold" />
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Delivery">
            {order.deliveryAddress && (
              <address className="not-italic text-sm">
                <p className="font-medium">{order.deliveryAddress.recipient}</p>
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
            {order.shipments.length > 0 ? (
              <ol className="mt-4 grid gap-3">
                {order.shipments.map((shipment, index) => (
                  <li key={shipment.id} className="rounded-lg border border-border p-3 text-sm">
                    <h3 className="font-semibold">Shipment {index + 1}</h3>
                    <p>{shipmentLabels[shipment.status] ?? 'Status pending'}</p>
                    {shipment.carrier && <p>{shipment.carrier}</p>}
                    {shipment.deliveredAt ? (
                      <p>Delivered {formatOrderDate(shipment.deliveredAt)}</p>
                    ) : (
                      shipment.handedOverAt && (
                        <p>Shipped {formatOrderDate(shipment.handedOverAt)}</p>
                      )
                    )}
                    {shipment.trackingNumber && (
                      <p className="break-words">Tracking number {shipment.trackingNumber}</p>
                    )}
                    {shipment.trackingUrl && (
                      <a
                        className="inline-flex min-h-12 items-center text-primary underline"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={shipment.trackingUrl}
                      >
                        Track shipment (new tab)
                      </a>
                    )}
                    <ul className="mt-2 space-y-1">
                      {shipment.items.map((item, i) => (
                        <li key={`${item.lineId}-${i}`}>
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
              <p className="mt-3 text-sm text-on-surface-variant">
                {cancelled
                  ? 'The order was cancelled before shipping.'
                  : 'Tracking details will appear once the order ships.'}
              </p>
            )}
          </Section>
          {(order.returns.length > 0 || order.refunds.length > 0) && (
            <Section title="Returns and refunds">
              <ul className="grid gap-3 text-sm">
                {order.returns.map((entry) => (
                  <li key={entry.id}>
                    Return {entry.number} · {words(entry.status)} · {words(entry.authorization)}
                    {entry.resolution !== 'PENDING' && ` · ${words(entry.resolution)}`}
                  </li>
                ))}
                {order.refunds.map((entry) => (
                  <li key={entry.id}>
                    <Money amount={entry.amount} currency={currency} /> ·
                    {entry.status === 'UNKNOWN_EXTERNAL_OUTCOME'
                      ? ' Under review'
                      : ` ${words(entry.status)}`}{' '}
                    · {formatOrderDate(entry.requestedAt)}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div className="grid gap-4">
          <Section title="Payment summary" id="order-payment">
            <p className="text-sm font-semibold">{paymentStatusLabel(order.paymentStatus)}</p>
            <p className="mb-3 text-sm text-on-surface-variant">
              {pay.method === 'COD'
                ? 'Cash on delivery'
                : pay.method === 'BKASH_MANUAL'
                  ? 'bKash'
                  : 'Nagad'}
            </p>
            <dl className="grid grid-cols-[1fr_auto] gap-2 text-sm">
              {[
                ['Subtotal', order.subtotal],
                ['Discount', order.discount],
                ['Delivery', order.deliveryCharge],
                ...(hasAmount(order.tax) ? [['Tax', order.tax]] : []),
                ...(hasAmount(order.paymentFee) ? [['Payment fee', order.paymentFee]] : []),
                ...(hasAmount(order.roundingAdjustment)
                  ? [['Rounding adjustment', order.roundingAdjustment]]
                  : []),
                ...(order.originalTotal !== order.total
                  ? [['Original order total', order.originalTotal]]
                  : []),
                ['Order total', order.total],
                ['Amount received', pay.allocated],
                ...(pay.authorizedWaiver && hasAmount(pay.authorizedWaiver)
                  ? [['Authorized cash adjustment', pay.authorizedWaiver]]
                  : []),
                ...(hasAmount(pay.refundedFromAllocation)
                  ? [['Refunded from payment', pay.refundedFromAllocation]]
                  : []),
                ...(!cancelled ? [['Outstanding balance', pay.outstanding]] : []),
              ].map(([label, amount]) => (
                <div key={label} className="contents">
                  <dt>{label}</dt>
                  <dd className="text-right">
                    <Money amount={amount} currency={currency} />
                  </dd>
                </div>
              ))}
            </dl>
            {pay.settlementStatus === 'SETTLED_WITH_ADJUSTMENT' && (
              <p className="mt-2 text-sm">Settled with adjustment</p>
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
            <ol className="grid gap-2 text-sm">
              {steps.map(
                (entry) =>
                  entry.time && (
                    <li key={entry.label} className="flex flex-wrap justify-between gap-2">
                      <span>{entry.label}</span>
                      <time dateTime={entry.time}>{formatOrderDate(entry.time)}</time>
                    </li>
                  ),
              )}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
