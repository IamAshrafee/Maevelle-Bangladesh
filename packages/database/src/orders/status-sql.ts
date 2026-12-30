import { sql } from 'kysely';

/**
 * Shared SQL expressions for order payment, fulfillment, delivery, and balance
 * derivation. Keeping these in one place guarantees listOrders,
 * getOrderQueueSummary, and Order Details never drift.
 */

export const ORDER_PAYMENT_STATUS_EXPR = sql`
  case
    when pay.refunded > 0 and pay.collected - pay.refunded <= 0 then 'REFUNDED'
    when pay.refunded > 0 then 'PARTIALLY_REFUNDED'
    when pay.collected >= o.total_amount and o.total_amount > 0 then 'PAID'
    when pay.collected > 0 then 'PARTIALLY_PAID'
    when pay.intent_status = 'CANCELLED' then 'CANCELLED'
    when pay.pending_attempt_count > 0 then 'PAYMENT_PENDING'
    when pay.intent_status = 'EXPIRED' then 'EXPIRED'
    else 'UNPAID'
  end
`;

export const ORDER_FULFILLMENT_STATUS_EXPR = sql`
  case
    when o.order_status = 'CANCELLED' then 'CANCELLED'
    when coalesce(fulfillment.allocated_quantity, 0) = 0 then 'UNFULFILLED'
    when coalesce(fulfillment.allocated_quantity, 0) < coalesce(lines.ordered_quantity, 0) then 'PARTIALLY_FULFILLED'
    when coalesce(fulfillment.open_count, 0) > 0 then 'IN_PROGRESS'
    else 'FULFILLED'
  end
`;

export const ORDER_DELIVERY_STATUS_EXPR = sql`
  case
    when o.order_status = 'CANCELLED' then 'CANCELLED'
    when coalesce(shipment.delivery_count, 0) = 0 then 'NOT_STARTED'
    when coalesce(shipment.failed_count, 0) > 0 then 'FAILED'
    when coalesce(shipment.delivered_count, 0) = shipment.delivery_count then 'DELIVERED'
    when coalesce(shipment.delivered_count, 0) > 0 then 'PARTIALLY_DELIVERED'
    when coalesce(shipment.in_transit_count, 0) > 0 then 'IN_TRANSIT'
    when coalesce(shipment.pickup_ready_count, 0) > 0 then 'READY_FOR_PICKUP'
    when coalesce(shipment.cancelled_count, 0) = shipment.delivery_count then 'CANCELLED'
    else 'PENDING'
  end
`;

/**
 * Gross unpaid balance (`max(total - grossConfirmedCollected, 0)`, 0 when cancelled).
 * Refunds never re-open a customer balance due, matching `detail/payments.ts`.
 */
export const ORDER_BALANCE_DUE_EXPR = sql`
  case
    when o.order_status = 'CANCELLED' then 0::numeric(20,4)
    else greatest(o.total_amount - coalesce(pay.collected, 0), 0)::numeric(20,4)
  end
`;

export const DELIVERY_IN_TRANSIT_OPERATIONAL_STATUSES = [
  'BOOKED',
  'HANDED_OVER',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
] as const;

export const DELIVERY_FAILED_OUTCOME_STATUSES = [
  'FAILED',
  'LOST',
  'DAMAGED',
  'RETURNED_TO_ORIGIN',
] as const;

export const DELIVERY_RTO_OPERATIONAL_STATUSES = [
  'RTO_INITIATED',
  'RETURNING',
  'RETURNED_TO_ORIGIN',
] as const;
