import type { OrderPaymentStatusDto, OrderStatusDto, ShopperOrderSummary } from '@maevelle/contracts';
import type { BadgeVariant } from '@/components/ui/badge';

export const deliveryLabels: Record<ShopperOrderSummary['deliveryStatus'], string> = {
  PREPARING: 'Preparing for delivery',
  SHIPPING: 'On the way',
  PARTIALLY_DELIVERED: 'Partially delivered',
  DELIVERED: 'Delivered',
  ISSUE: 'Delivery needs attention',
  CANCELLED: 'Delivery cancelled',
};

export const orderStatusBadgeVariant: Record<OrderStatusDto, BadgeVariant> = {
  PENDING: 'warning',
  CONFIRMED: 'info',
  ON_HOLD: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

const paymentStatusVariants: Record<OrderPaymentStatusDto, BadgeVariant> = {
  UNPAID: 'neutral',
  PAYMENT_PENDING: 'warning',
  PARTIALLY_PAID: 'info',
  PAID: 'success',
  PARTIALLY_REFUNDED: 'info',
  REFUNDED: 'neutral',
  EXPIRED: 'danger',
  CANCELLED: 'danger',
};

export function paymentStatusBadgeVariant(value: string): BadgeVariant {
  return Object.hasOwn(paymentStatusVariants, value)
    ? paymentStatusVariants[value as OrderPaymentStatusDto]
    : 'neutral';
}

export const deliveryStatusBadgeVariant: Record<
  ShopperOrderSummary['deliveryStatus'],
  BadgeVariant
> = {
  PREPARING: 'neutral',
  SHIPPING: 'info',
  PARTIALLY_DELIVERED: 'info',
  DELIVERED: 'success',
  ISSUE: 'danger',
  CANCELLED: 'neutral',
};

export const shipmentLabels: Record<string, string> = {
  READY: 'Preparing to ship',
  BOOKING: 'Preparing to ship',
  BOOKED: 'Preparing to ship',
  HANDED_OVER: 'Handed to courier',
  IN_TRANSIT: 'On the way',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery needs attention',
  CANCELLED: 'Shipment cancelled',
  RTO_INITIATED: 'Returning to Maevelle',
  RETURNING: 'Returning to Maevelle',
  RETURNED_TO_ORIGIN: 'Returned to Maevelle',
  LOST: 'Delivery needs attention',
  DAMAGED: 'Delivery needs attention',
};
