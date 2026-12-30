'use client';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { StatusBadge } from '@/components/status-badge';
import {
  Stats,
  StatsCard,
  StatsDescription,
  StatsTitle,
  StatsValue,
} from '@/components/ui/stats';

import {
  formatOrderMoney,
  formatOrderQty,
  paymentMethodLabel,
} from './order-formatters';

export function OrderKpiStrip({ order }: { readonly order: OrderWorkspaceDto }) {
  const activeLines = order.lines.filter((line) => line.status === 'ACTIVE');
  const totalQty = activeLines.reduce((sum, line) => sum + Number(line.quantity), 0);
  const packedQty = activeLines.reduce((sum, line) => sum + Number(line.fulfilledQuantity), 0);
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';

  const deliveryFeeText =
    isPickup
      ? 'Customer Pickup'
      : Number(order.deliveryAmount) === 0
        ? 'Free delivery'
        : `${formatOrderMoney(order.deliveryAmount, order.currency)} delivery`;

  const outstandingNum = Number(order.payments.outstandingAmount);
  const paymentHint =
    order.payments.status === 'PAID'
      ? `Collected · ${paymentMethodLabel(order.payments.method, order.deliveryMethod)}`
      : outstandingNum > 0
        ? `Due ${formatOrderMoney(order.payments.outstandingAmount, order.currency)} · ${paymentMethodLabel(order.payments.method, order.deliveryMethod)}`
        : paymentMethodLabel(order.payments.method, order.deliveryMethod);

  const deliveryLabel = isPickup
    ? order.deliveryStatus === 'NOT_STARTED'
      ? 'Not prepared'
      : order.deliveryStatus === 'READY_FOR_PICKUP'
        ? 'Ready for pickup'
        : order.deliveryStatus === 'DELIVERED'
          ? 'Picked up'
          : order.deliveryStatus.replaceAll('_', ' ')
    : order.deliveryStatus.replaceAll('_', ' ');

  return (
    <Stats aria-label="Order summary metrics">
      <StatsCard>
        <StatsTitle>Order Value</StatsTitle>
        <StatsValue className="min-w-[8ch]">
          {formatOrderMoney(order.total, order.currency)}
        </StatsValue>
        <StatsDescription>
          <span className="font-mono tabular-nums">{formatOrderQty(totalQty)}</span>{' '}
          {totalQty === 1 ? 'item' : 'items'} · {deliveryFeeText}
        </StatsDescription>
      </StatsCard>

      <StatsCard>
        <StatsTitle>Payment</StatsTitle>
        <div className="mt-1.5 mb-1.5 flex items-center gap-2">
          <StatusBadge status={order.payments.status} />
        </div>
        <StatsDescription className="truncate font-mono tabular-nums">
          {paymentHint}
        </StatsDescription>
      </StatsCard>

      <StatsCard>
        <StatsTitle>Fulfillment</StatsTitle>
        <div className="mt-1.5 mb-1.5 flex items-center gap-2">
          <StatusBadge status={order.fulfillmentStatus} />
        </div>
        <StatsDescription className="font-mono tabular-nums">
          {formatOrderQty(packedQty)} / {formatOrderQty(totalQty)} allocated
          {order.fulfillments.length > 0 ? ` · ${order.fulfillments.length} pkg` : ''}
        </StatsDescription>
      </StatsCard>

      <StatsCard>
        <StatsTitle>{isPickup ? 'Pickup Status' : 'Delivery'}</StatsTitle>
        <div className="mt-1.5 mb-1.5 flex items-center gap-2">
          <StatusBadge
            status={
              isPickup && order.deliveryStatus === 'NOT_STARTED'
                ? 'PENDING'
                : order.deliveryStatus
            }
          />
        </div>
        <StatsDescription className="truncate">
          {isPickup
            ? `${deliveryLabel} · ${order.pickup?.locationName ?? 'Pickup counter'}`
            : order.deliveries[0]?.carrierName
              ? `${order.deliveries[0].carrierName}${order.deliveries[0].trackingReference ? ` · ${order.deliveries[0].trackingReference}` : ''}`
              : order.deliveryAddress?.city ?? order.deliveryAddress?.district ?? 'Awaiting dispatch'}
        </StatsDescription>
      </StatsCard>
    </Stats>
  );
}
