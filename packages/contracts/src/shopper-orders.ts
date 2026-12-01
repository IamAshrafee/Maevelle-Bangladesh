import type { CheckoutOrderPaymentDto } from './checkout-placement.js';
import type { OrderStatusDto } from './index.js';

export interface ShopperOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly placedAt: string;
  readonly status: OrderStatusDto;
  readonly currency: string;
  readonly total: string;
  readonly itemCount: number;
  readonly paymentStatus: CheckoutOrderPaymentDto['paymentStatus'];
  readonly deliveryStatus:
    'PREPARING' | 'SHIPPING' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'ISSUE' | 'CANCELLED';
}
export interface ShopperOrderPage {
  readonly orders: readonly ShopperOrderSummary[];
  readonly nextCursor: string | null;
}
export interface ShopperOrderDetail extends ShopperOrderSummary {
  readonly checkoutId: string;
  readonly supportEmail?: string;
  readonly originalTotal: string;
  readonly subtotal: string;
  readonly discount: string;
  readonly deliveryCharge: string;
  readonly tax: string;
  readonly paymentFee: string;
  readonly roundingAdjustment: string;
  readonly payment: Pick<
    CheckoutOrderPaymentDto,
    | 'method'
    | 'allocated'
    | 'refundedFromAllocation'
    | 'outstanding'
    | 'authorizedWaiver'
    | 'settlementStatus'
  >;
  readonly lines: readonly {
    id: string;
    title: string;
    variant: string | null;
    quantity: string;
    unitPrice: string;
    total: string;
    cancelledAt: string | null;
  }[];
  readonly deliveryAddress: {
    recipient: string;
    line1: string;
    line2: string | null;
    area: string | null;
    city: string | null;
    district: string | null;
    postalCode: string | null;
  } | null;
  readonly shipments: readonly {
    id: string;
    status: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    handedOverAt: string | null;
    deliveredAt: string | null;
    items: readonly { lineId: string; quantity: string; deliveredQuantity: string }[];
  }[];
  readonly returns: readonly {
    id: string;
    number: string;
    status: string;
    authorization: string;
    resolution: string;
    placedAt: string;
  }[];
  readonly refunds: readonly { id: string; status: string; amount: string; requestedAt: string }[];
  readonly confirmedAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
}
