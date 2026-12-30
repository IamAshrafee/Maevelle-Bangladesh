'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hand,
  Package,
  PackagePlus,
  Store,
  Truck,
} from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { CopyReference } from '@/components/copy-reference';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { formatOrderDateTime, formatOrderMoney, formatOrderQty } from './order-formatters';

interface OrderLogisticsCardProps {
  readonly order: OrderWorkspaceDto;
  readonly onOpenPickupEdit: () => void;
  readonly onMarkPickupReady: () => void;
  readonly onOpenHandover: () => void;
  readonly onOpenFulfillment: () => void;
  readonly onOpenConvertMethod: () => void;
  readonly onOpenBookCourier: (deliveryId: string) => void;
}

const STEP_LABELS_HOME = ['Placed', 'Confirmed', 'Packed', 'In Transit', 'Delivered'];
const STEP_LABELS_PICKUP = ['Placed', 'Confirmed', 'Ready', 'Picked Up'];

function currentStepIndex(order: OrderWorkspaceDto): number {
  if (order.status === 'CANCELLED') return -1;
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  if (isPickup) {
    if (order.deliveryStatus === 'DELIVERED' || order.status === 'COMPLETED') return 3;
    if (order.deliveryStatus === 'READY_FOR_PICKUP') return 2;
    if (order.status === 'CONFIRMED') return 1;
    return 0;
  }
  if (order.deliveryStatus === 'DELIVERED' || order.status === 'COMPLETED') return 4;
  if (order.deliveryStatus === 'IN_TRANSIT' || order.deliveryStatus === 'PARTIALLY_DELIVERED')
    return 3;
  if (order.fulfillmentStatus === 'FULFILLED' || order.fulfillmentStatus === 'IN_PROGRESS')
    return 2;
  if (order.status === 'CONFIRMED') return 1;
  return 0;
}

export function OrderLogisticsCard({
  order,
  onOpenPickupEdit,
  onMarkPickupReady,
  onOpenHandover,
  onOpenFulfillment,
  onOpenConvertMethod,
  onOpenBookCourier,
}: OrderLogisticsCardProps) {
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  const steps = isPickup ? STEP_LABELS_PICKUP : STEP_LABELS_HOME;
  const activeStep = currentStepIndex(order);
  const { capabilities, permissions } = order;

  return (
    <section
      id="section-logistics"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="logistics-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          {isPickup ? (
            <Store className="size-4 text-primary" aria-hidden="true" />
          ) : (
            <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
          <h2 id="logistics-heading" className="text-base font-semibold text-foreground">
            {isPickup ? 'Fulfillment & Customer Pickup' : 'Fulfillment & Delivery'}
          </h2>
          <StatusBadge status={order.deliveryStatus} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permissions.canManageOrders &&
          (capabilities.canConvertToPickup || capabilities.canConvertToHomeDelivery) ? (
            <Button type="button" variant="ghost" size="sm" onClick={onOpenConvertMethod}>
              {isPickup ? 'Switch to Delivery' : 'Switch to Pickup'}
            </Button>
          ) : null}

          {!isPickup && capabilities.canCreateFulfillment && permissions.canManageFulfillment ? (
            <Button type="button" size="sm" variant="outline" onClick={onOpenFulfillment}>
              <PackagePlus className="mr-1.5 size-3.5" aria-hidden="true" />
              Create Fulfillment
            </Button>
          ) : null}

          {isPickup && capabilities.canMarkPickupReady && permissions.canManageFulfillment ? (
            <Button type="button" size="sm" variant="outline" onClick={onMarkPickupReady}>
              <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
              Mark Ready
            </Button>
          ) : null}

          {isPickup &&
          capabilities.canHandOverPickup &&
          (permissions.canDispatchDelivery || permissions.canDispatchFulfillment) ? (
            <Button type="button" size="sm" onClick={onOpenHandover}>
              <Hand className="mr-1.5 size-3.5" aria-hidden="true" />
              Hand Over
            </Button>
          ) : null}
        </div>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Visual progress stepper */}
        {activeStep >= 0 ? (
          <ol className="flex items-center gap-2 overflow-x-auto pb-1" aria-label="Order progress">
            {steps.map((label, idx) => {
              const done = idx <= activeStep;
              const current = idx === activeStep;
              return (
                <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-mono font-semibold tabular-nums ${
                      done
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted text-muted-foreground'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span
                    className={`truncate text-xs ${
                      current
                        ? 'font-semibold text-foreground'
                        : done
                          ? 'text-foreground'
                          : 'text-muted-foreground'
                    }`}
                  >
                    {label}
                  </span>
                  {idx < steps.length - 1 ? (
                    <span
                      className={`h-0.5 min-w-3 flex-1 rounded-full ${
                        idx < activeStep ? 'bg-primary' : 'bg-border'
                      }`}
                      aria-hidden="true"
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        {/* Customer Pickup Counter Summary */}
        {isPickup && order.pickup ? (
          <div className="rounded-xl border border-primary/25 bg-primary-subtle/50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    {order.pickup.locationName}
                  </p>
                  {order.pickup.locationCode ? (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {order.pickup.locationCode}
                    </Badge>
                  ) : null}
                </div>
                {order.pickup.effectiveAddress ? (
                  <p className="text-xs text-muted-foreground">{order.pickup.effectiveAddress}</p>
                ) : null}
                {order.pickup.recipientName || order.pickup.recipientPhone ? (
                  <p className="text-xs text-foreground">
                    Collector:{' '}
                    <span className="font-medium">
                      {order.pickup.recipientName ?? order.customer.displayName}
                    </span>
                    {order.pickup.recipientPhone ? (
                      <span className="ml-1 font-mono text-muted-foreground">
                        · {order.pickup.recipientPhone}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {order.pickup.instructions ? (
                  <p className="text-xs italic text-muted-foreground">
                    Note: {order.pickup.instructions}
                  </p>
                ) : null}
              </div>

              {permissions.canManageOrders && capabilities.canEditPickupDetails ? (
                <Button type="button" variant="outline" size="sm" onClick={onOpenPickupEdit}>
                  Edit Details
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Fulfillment Packages */}
        {order.fulfillments.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Fulfillment Packages ({order.fulfillments.length})
              </h3>
              <Link
                href="/fulfillments"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                Open Fulfillments
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {order.fulfillments.map((pkg) => (
                <div
                  key={pkg.id}
                  className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {pkg.fulfillmentNumber}
                    </span>
                    <StatusBadge status={pkg.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="size-3" aria-hidden="true" />
                      {pkg.locationName}
                    </span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {formatOrderQty(pkg.allocatedQuantity)} pcs
                    </span>
                  </div>
                  {pkg.lines.length > 0 ? (
                    <ul className="space-y-0.5 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                      {pkg.lines.slice(0, 4).map((l) => (
                        <li key={`${pkg.id}-${l.orderLineId}`} className="flex justify-between gap-2">
                          <span className="truncate font-mono">{l.sku}</span>
                          <span className="shrink-0 font-mono tabular-nums">
                            ×{formatOrderQty(l.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {pkg.dispatchedAt ? (
                    <p className="text-[11px] text-muted-foreground">
                      Dispatched {formatOrderDateTime(pkg.dispatchedAt)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Deliveries / Courier Bookings / Pickup Records */}
        {order.deliveries.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isPickup ? 'Pickup Records' : `Deliveries (${order.deliveries.length})`}
              </h3>
              <Link
                href="/deliveries"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                Open Deliveries
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </div>

            <div className="space-y-3">
              {order.deliveries.map((del) => {
                const canBookThisDelivery =
                  !isPickup &&
                  permissions.canDispatchDelivery &&
                  del.deliveryMethodCode === 'HOME_DELIVERY' &&
                  !['BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
                    del.operationalStatus,
                  ) &&
                  del.outcomeStatus !== 'CANCELLED_BEFORE_HANDOVER';

                return (
                  <div key={del.id} className="rounded-xl border border-border p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-foreground">
                            {del.deliveryNumber}
                          </span>
                          <StatusBadge status={del.operationalStatus} />
                          {del.outcomeStatus ? <StatusBadge status={del.outcomeStatus} /> : null}
                          {del.carrierName ? (
                            <Badge variant="outline">{del.carrierName}</Badge>
                          ) : null}
                        </div>
                        {del.trackingReference ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>Tracking:</span>
                            <CopyReference value={del.trackingReference} label="tracking number" />
                            {del.trackingUrl ? (
                              <a
                                href={del.trackingUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 text-primary hover:underline"
                              >
                                Track
                                <ArrowUpRight className="size-3" aria-hidden="true" />
                              </a>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {del.codRequired ? (
                          <Badge variant="outline" className="font-mono tabular-nums">
                            <Banknote className="mr-1 size-3" aria-hidden="true" />
                            COD {formatOrderMoney(del.codExpectedAmount, order.currency)}
                          </Badge>
                        ) : null}
                        {canBookThisDelivery ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => onOpenBookCourier(del.id)}
                          >
                            <Truck className="mr-1.5 size-3.5" aria-hidden="true" />
                            Book Courier
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {del.deliveryMethodCode === 'CUSTOMER_PICKUP' ? (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {del.pickupReadyAt ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" aria-hidden="true" />
                            Ready: {formatOrderDateTime(del.pickupReadyAt)}
                          </span>
                        ) : null}
                        {del.deliveredAt ? (
                          <span className="text-success font-medium">
                            Picked up {formatOrderDateTime(del.deliveredAt)}
                            {del.pickupCollectedByName
                              ? ` by ${del.pickupCollectedByName}`
                              : ''}
                          </span>
                        ) : null}
                        {del.pickupHandoverNote ? (
                          <span>Note: {del.pickupHandoverNote}</span>
                        ) : null}
                      </div>
                    ) : null}

                    {del.openExceptions.length > 0 ? (
                      <div className="space-y-1.5">
                        {del.openExceptions.map((ex) => (
                          <div
                            key={ex.id}
                            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs"
                          >
                            <AlertTriangle
                              className="mt-0.5 size-3.5 shrink-0 text-destructive"
                              aria-hidden="true"
                            />
                            <div>
                              <span className="font-semibold text-foreground">
                                {ex.exceptionType.replaceAll('_', ' ')}
                              </span>
                              <p className="text-muted-foreground">{ex.summary}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {del.attempts.length > 0 ? (
                      <ul className="space-y-1 border-t border-border/70 pt-2.5 text-xs">
                        {del.attempts.slice(0, 3).map((att) => (
                          <li
                            key={att.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground"
                          >
                            <span>
                              <span className="font-mono tabular-nums">#{att.attemptNumber}</span>{' '}
                              · {att.outcome.replaceAll('_', ' ')}
                              {att.notes ? ` — ${att.notes}` : ''}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {formatOrderDateTime(att.attemptedAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {order.fulfillments.length === 0 && order.deliveries.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 text-center">
            <Package className="mb-2 size-7 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">
              {isPickup ? 'Not prepared for pickup yet' : 'No fulfillment or shipment yet'}
            </p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              {isPickup
                ? 'Confirm and mark this order ready when packed, or hand it over immediately for walk-in customers.'
                : 'Once the order is confirmed, create a fulfillment package to pack items and book a courier.'}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
