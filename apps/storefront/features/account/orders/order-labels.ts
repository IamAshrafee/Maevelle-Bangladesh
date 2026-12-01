import type { ShopperOrderSummary } from '@maevelle/contracts';
export const deliveryLabels: Record<ShopperOrderSummary['deliveryStatus'], string> = {
  PREPARING: 'Preparing for delivery',
  SHIPPING: 'On the way',
  PARTIALLY_DELIVERED: 'Partially delivered',
  DELIVERED: 'Delivered',
  ISSUE: 'Delivery needs attention',
  CANCELLED: 'Delivery cancelled',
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
