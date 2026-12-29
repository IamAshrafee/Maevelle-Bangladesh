import type { CheckoutOrderPaymentDto } from './checkout-placement.js';
import type { OrderStatusDto } from './index.js';

export interface ShopperOrderPreviewItem {
  readonly title: string;
  readonly thumbnailUrl: string | null;
  readonly quantity: string;
}

export interface ShopperOrderSummary {
  readonly displayReference?: string | null;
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
  readonly previewItems: readonly ShopperOrderPreviewItem[];
  readonly isGift?: boolean;
}
export interface ShopperOrderPage {
  readonly orders: readonly ShopperOrderSummary[];
  readonly nextCursor: string | null;
}

export type ShopperOrderLineAvailability = 'AVAILABLE' | 'OUT_OF_STOCK' | 'UNAVAILABLE';

export interface ShopperOrderAddressSnapshot {
  readonly recipient: string;
  readonly phone?: string | null;
  readonly line1: string;
  readonly line2: string | null;
  readonly area: string | null;
  readonly city: string | null;
  readonly district: string | null;
  readonly postalCode: string | null;
}

export interface ShopperOrderMerchantSummary {
  readonly name: string;
  readonly supportEmail: string | null;
  readonly supportPhone: string | null;
}

export interface ShopperOrderLineDto {
  readonly id: string;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly productHandle: string | null;
  readonly sku: string;
  readonly title: string;
  readonly variant: string | null;
  readonly thumbnailUrl: string | null;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly grossAmount: string;
  readonly discountAmount: string;
  readonly total: string;
  readonly cancelledAt: string | null;
  readonly canReorder: boolean;
  readonly availabilityStatus: ShopperOrderLineAvailability;
  readonly availableQuantity: number;
}

export interface ShopperOrderDetail extends ShopperOrderSummary {
  readonly checkoutId: string;
  readonly supportEmail?: string;
  readonly merchant?: ShopperOrderMerchantSummary;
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
  readonly lines: readonly ShopperOrderLineDto[];
  readonly deliveryAddress: ShopperOrderAddressSnapshot | null;
  readonly billingAddress?: ShopperOrderAddressSnapshot | null;
  readonly isGift?: boolean;
  readonly giftMessage?: string | null;
  readonly hidePricesOnParcel?: boolean;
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
    version?: string;
    originChannel?: 'ADMIN' | 'STOREFRONT_ACCOUNT';
    preferredResolution?: 'EXCHANGE' | 'REFUND' | 'STORE_CREDIT';
    rejectionReason?: string | null;
    canCancel?: boolean;
  }[];
  readonly refunds: readonly { id: string; status: string; amount: string; requestedAt: string }[];
  readonly confirmedAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
}
