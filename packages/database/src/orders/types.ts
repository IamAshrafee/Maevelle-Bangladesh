import type { CartView } from '../cart.js';
import type { PaymentMethodCode, PaymentSummary } from '../payments.js';

export const checkoutLifetimeMs = 60 * 60 * 1000;
export const decimalPattern = /^\d+(\.\d{1,4})?$/;

export class OrderDomainError extends Error {
  public constructor(
    public readonly code:
      | 'NOT_FOUND'
      | 'VALIDATION_FAILED'
      | 'CHECKOUT_CHANGED'
      | 'CHECKOUT_COMPLETED'
      | 'CHECKOUT_EXPIRED'
      | 'OUT_OF_STOCK'
      | 'IDEMPOTENCY_CONFLICT'
      | 'STALE_VERSION'
      | 'INVALID_TRANSITION',
    message: string,
    public readonly checkout?: CheckoutView,
  ) {
    super(message);
    this.name = 'OrderDomainError';
  }
}

export interface CheckoutContactInput {
  readonly name: string;
  readonly phone: string;
  readonly email?: string;
}

export interface CheckoutAddressInput {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine1: string;
  readonly addressLine2?: string;
  readonly geographyNodeId?: string;
  readonly area?: string;
  readonly city?: string;
  readonly district?: string;
  readonly postalCode?: string;
  readonly countryCode: string;
}

export interface CheckoutView {
  readonly id: string;
  readonly version: number;
  readonly status: 'ACTIVE' | 'CHANGED' | 'ORDER_PLACED' | 'EXPIRED';
  readonly expiresAt: string;
  readonly paymentMethod: PaymentMethodCode;
  readonly calculationVersion: number;
  readonly calculationFingerprint: string;
  readonly deliveryAmount: string;
  readonly total: string;
  readonly cart: CartView;
  readonly contact: CheckoutContactInput | null;
  readonly address: CheckoutAddressInput | null;
  readonly orderNumber?: string;
}

export type OrderDeliveryMethodCode = 'HOME_DELIVERY' | 'CUSTOMER_PICKUP';

export interface OrderPickupDetails {
  readonly locationId: string;
  readonly locationCode: string;
  readonly locationName: string;
  readonly warehouseAddress: string | null;
  readonly addressOverride: string | null;
  readonly effectiveAddress: string | null;
  readonly instructions: string | null;
  readonly recipientName: string | null;
  readonly recipientPhone: string | null;
}

export interface OrderView {
  readonly displayReference?: string | null;
  readonly id: string;
  readonly version: number;
  readonly orderNumber: string;
  readonly status: 'PENDING' | 'CONFIRMED' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
  readonly source: 'STOREFRONT' | 'MANUAL';
  readonly salesChannel:
    | 'STOREFRONT'
    | 'ADMIN'
    | 'FACEBOOK'
    | 'INSTAGRAM'
    | 'WHATSAPP'
    | 'PHONE'
    | 'EXTERNAL_API'
    | 'IMPORT';
  readonly deliveryMethod: OrderDeliveryMethodCode;
  readonly pickup: OrderPickupDetails | null;
  readonly currency: string;
  readonly total: string;
  readonly createdAt: string;
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly customerEmail?: string | null;
  readonly customerId?: string | null;
  readonly paymentMethod: PaymentMethodCode;
  readonly paymentStatus: string;
  readonly payment: PaymentSummary;
  readonly merchandiseGross: string;
  readonly discountTotal: string;
  readonly merchandiseNet: string;
  readonly deliveryAmount: string;
  readonly taxAmount: string;
  readonly roundingAdjustment?: string;
  readonly paymentFees?: string;
  readonly customer: { displayName: string; phone: string; email: string | null };
  readonly address: CheckoutAddressInput | null;
  readonly billingAddress?: CheckoutAddressInput | null;
  readonly isGift?: boolean;
  readonly giftMessage?: string | null;
  readonly hidePricesOnParcel?: boolean;
  readonly lines: readonly {
    id: string;
    variantId: string | null;
    sku: string;
    productTitle: string;
    variantTitle: string | null;
    imageUrl?: string | null;
    quantity: string;
    unitPrice: string;
    gross: string;
    discount: string;
    net: string;
    status: 'ACTIVE' | 'CANCELLED';
    cancellationReasonCode: string | null;
    cancellationReasonText: string | null;
    cancelledAt: string | null;
    fulfilledQuantity?: string;
    remainingFulfillableQuantity?: string;
    priceSource?: 'CATALOG' | 'MANUAL_OVERRIDE';
    priceOverrideReason?: string | null;
    options: readonly { name: string; value: string }[];
  }[];
}

export interface DeliveryQuote {
  readonly ruleId: string | null;
  readonly ruleName: string;
  readonly amount: string;
  readonly currency: string;
}

export type PlaceOrderResult =
  | { readonly kind: 'PLACED'; readonly order: OrderView }
  | { readonly kind: 'CHANGED'; readonly checkout: CheckoutView };

export interface OrderTag {
  readonly id: string;
  readonly label: string;
  readonly color: string | null;
  readonly createdAt: string;
}

export interface OrderCapabilities {
  readonly canConfirm: boolean;
  readonly canHold: boolean;
  readonly canResume: boolean;
  readonly canCancel: boolean;
  readonly canCancelLines: boolean;
  readonly canEditAddress: boolean;
  readonly canEditCustomerContact: boolean;
  readonly canAddNote: boolean;
  readonly canRecordVerification: boolean;
  readonly canComplete: boolean;
  readonly canCreateFulfillment: boolean;
  readonly canConvertToPickup: boolean;
  readonly canConvertToHomeDelivery: boolean;
  readonly canHandOverPickup: boolean;
}

export interface AdminOrderDetailView extends OrderView {
  readonly fulfillmentStatus: OrderFulfillmentStatus;
  readonly deliveryStatus: OrderDeliveryStatus;
  readonly deliveryAmount: string;
  readonly capabilities: OrderCapabilities;
  readonly tags: readonly OrderTag[];
  readonly notes: readonly {
    id: string;
    authorActorId: string;
    noteType: string;
    body: string;
    createdAt: string;
  }[];
  readonly verifications?: readonly {
    id: string;
    orderId: string;
    actorId: string;
    actorName?: string | null;
    verificationType: string;
    outcome: string;
    notes: string | null;
    riskSnapshot: Record<string, unknown> | null;
    createdAt: string;
  }[];
  readonly riskSummary?: {
    readonly overallRiskLevel: string;
    readonly recommendation: string;
    readonly signalCount: number;
  } | null;
  readonly timeline: readonly {
    id: string;
    eventType: string;
    occurredAt: string;
    category?: string;
    title?: string;
    description?: string | null;
    actorType?: string;
    actorName?: string | null;
    metadata?: Record<string, unknown>;
    aggregateType?: string;
    aggregateId?: string;
    payload?: Record<string, unknown>;
  }[];
  readonly fulfillments: readonly {
    id: string;
    fulfillmentNumber: string;
    status: string;
    locationId: string;
    dispatchedAt: string | null;
  }[];
  readonly deliveries: readonly {
    id: string;
    deliveryNumber: string;
    deliveryMethodCode: OrderDeliveryMethodCode;
    status: string;
    outcomeStatus: string | null;
    trackingNumber: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    pickupReadyAt: string | null;
    pickupCollectedByName: string | null;
    pickupCollectedByPhone: string | null;
    pickupHandoverNote: string | null;
  }[];
  readonly returnCases: readonly {
    id: string;
    caseNumber: string;
    status: string;
    returnType: string;
    createdAt: string;
  }[];
  readonly refunds: readonly {
    id: string;
    amount: string;
    status: string;
    createdAt: string;
  }[];
  readonly discountApplications: readonly {
    promotionName: string;
    couponCode: string | null;
    benefitType: string;
    benefitValue: string;
    discountAmount: string;
  }[];
  readonly cancellation: {
    reasonCode: string;
    reasonText: string | null;
    initiatedBy?: 'CUSTOMER' | 'MERCHANT' | 'SYSTEM';
    createdAt: string;
    refundSettlement: 'NOT_REQUIRED' | 'REFUND_PENDING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
    refundObligations: readonly {
      id: string;
      amount: string;
      status: string;
    }[];
  } | null;
}

export type OrderListSort = 'newest' | 'oldest' | 'total_desc' | 'total_asc';

export interface OrderListFilters {
  readonly page?: number;
  readonly pageSize?: number;
  readonly status?: OrderView['status'];
  readonly paymentStatus?: OrderPaymentStatus;
  readonly fulfillmentStatus?: OrderFulfillmentStatus;
  readonly deliveryStatus?: OrderDeliveryStatus;
  readonly paymentMethod?: PaymentMethodCode;
  readonly salesChannel?: OrderView['salesChannel'];
  readonly deliveryMethod?: OrderDeliveryMethodCode;
  readonly pickupLocationId?: string;
  readonly source?: OrderView['source'];
  readonly isGift?: boolean;
  readonly unpaidOnly?: boolean;
  /** When false, disables exact and partial phone matching to prevent phone enumeration. */
  readonly searchSensitive?: boolean;
  readonly tagId?: string;
  readonly riskLevel?: string;
  readonly sort?: OrderListSort;
  /** Searched against historical order number, customer name, phone, and email snapshots. */
  readonly q?: string;
  readonly from?: string;
  readonly to?: string;
  /** When provided, also resolves MERGED alias customers to include their orders. */
  readonly customerId?: string;
}

export type OrderPaymentStatus =
  | 'UNPAID'
  | 'PAYMENT_PENDING'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'EXPIRED'
  | 'CANCELLED';

export type OrderFulfillmentStatus =
  'UNFULFILLED' | 'PARTIALLY_FULFILLED' | 'IN_PROGRESS' | 'FULFILLED' | 'CANCELLED';

export type OrderDeliveryStatus =
  | 'NOT_STARTED'
  | 'PENDING'
  | 'READY_FOR_PICKUP'
  | 'IN_TRANSIT'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'FAILED'
  | 'CANCELLED';

export interface OrderListItem {
  readonly displayReference: string | null;
  readonly id: string;
  readonly version: number;
  readonly orderNumber: string;
  readonly source: string;
  readonly salesChannel: OrderView['salesChannel'];
  readonly deliveryMethod: OrderDeliveryMethodCode;
  readonly pickupLocationName: string | null;
  readonly status: string;
  readonly paymentMethod: PaymentMethodCode;
  readonly paymentStatus: OrderPaymentStatus;
  readonly fulfillmentStatus: OrderFulfillmentStatus;
  readonly deliveryStatus: OrderDeliveryStatus;
  readonly total: string;
  readonly deliveryAmount: string;
  readonly collectedAmount: string;
  readonly netCollectedAmount: string;
  readonly balanceDue: string;
  readonly pendingAttemptCount: number;
  readonly currency: string;
  readonly customerName: string;
  readonly customerId: string | null;
  readonly customerPhone: string;
  readonly customerEmail: string | null;
  readonly customerOrderCount: number;
  readonly isGift: boolean;
  readonly itemCount: number;
  readonly firstItemTitle: string | null;
  readonly firstItemImageUrl: string | null;
  readonly deliveryArea: string | null;
  readonly deliveryCity: string | null;
  readonly deliveryDistrict: string | null;
  readonly tags?: readonly OrderTag[];
  readonly riskLevel?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrderQueueSummary {
  readonly currency: string;
  readonly currencyMismatch: boolean;
  readonly allCount: number;
  readonly todayOrdersCount: number;
  readonly todayRevenue: string;
  readonly needsReviewCount: number;
  readonly onHoldCount: number;
  readonly toFulfillCount: number;
  readonly readyForPickupCount: number;
  readonly paymentReviewCount: number;
  readonly inDeliveryCount: number;
  readonly deliveryIssuesCount: number;
  readonly completedCount: number;
  readonly cancelledCount: number;
  readonly pickupActiveCount: number;
  readonly unpaidBalanceTotal: string;
}

export interface PaginationMeta {
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
}

export interface ManualOrderLine {
  readonly variantId: string;
  readonly quantity: string;
  readonly unitPrice?: string;
  readonly priceOverrideReason?: string;
}

export interface ManualOrderDiscountInput {
  readonly label: string;
  readonly type: 'FIXED_AMOUNT' | 'PERCENTAGE';
  readonly value: string;
  readonly couponCode?: string | null | undefined;
}

export interface ManualOrderDeliveryAddress {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine1: string;
  readonly addressLine2?: string;
  readonly geographyNodeId?: string;
  readonly area?: string;
  readonly city?: string;
  readonly district?: string;
  readonly postalCode?: string;
  readonly countryCode: string;
  readonly saveToCustomer?: boolean;
  readonly instructions?: string;
}

export interface ManualOrderInlineCustomer {
  readonly name: string;
  readonly phone: string;
  readonly email?: string | null;
}

export interface CreateManualOrderInput {
  readonly organizationId: string;
  readonly actorId: string;
  readonly customerId?: string;
  readonly customer?: ManualOrderInlineCustomer;
  readonly locationId: string;
  readonly deliveryMethod?: OrderDeliveryMethodCode;
  readonly pickupLocationId?: string;
  readonly pickupDetails?: {
    readonly addressOverride?: string | null;
    readonly instructions?: string | null;
    readonly recipientName?: string | null;
    readonly recipientPhone?: string | null;
  };
  readonly lines: readonly ManualOrderLine[];
  readonly deliveryAddress?: ManualOrderDeliveryAddress;
  readonly deliveryAmount?: string;
  readonly deliveryOverrideReason?: string;
  readonly discountAmount?: string;
  readonly discountOverrideReason?: string;
  readonly discounts?: readonly ManualOrderDiscountInput[];
  readonly initialNote?: string;
  readonly isGift?: boolean;
  readonly giftMessage?: string;
  readonly hidePricesOnParcel?: boolean;
  readonly allowedLocationIds?: readonly string[];
  readonly paymentMethod: PaymentMethodCode;
  readonly salesChannel?: Exclude<OrderView['salesChannel'], 'STOREFRONT'>;
  readonly currency?: string;
  readonly idempotencyKey: string;
}

export interface UpdateOrderCustomerContactInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly actorId: string;
  readonly displayName: string;
  readonly phone: string;
  readonly email?: string | null | undefined;
  readonly reason: string;
  readonly idempotencyKey?: string | undefined;
}

export interface CompleteOrderInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly actorId: string | null;
  readonly idempotencyKey: string;
  readonly triggerOutboxEventId?: string | null | undefined;
  readonly manualReason?: string | null | undefined;
}

export interface PublicOrderTrackingShipmentView {
  readonly deliveryNumber: string;
  readonly operationalStatus: string;
  readonly outcomeStatus: string;
  readonly carrierName: string | null;
  readonly trackingReference: string | null;
  readonly trackingUrl: string | null;
  readonly handedOverAt: string | null;
  readonly estimatedDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly failedAt: string | null;
  readonly lastTrackingEventAt: string | null;
  readonly items: readonly {
    readonly productTitle: string;
    readonly variantTitle: string | null;
    readonly sku: string;
    readonly quantity: string;
    readonly deliveredQuantity: string;
  }[];
  readonly events: readonly {
    readonly eventType: string;
    readonly normalizedStatus: string | null;
    readonly source: 'MANUAL' | 'SYSTEM' | 'PROVIDER';
    readonly occurredAt: string;
  }[];
  readonly attempts: readonly {
    readonly attemptNumber: number;
    readonly attemptedAt: string;
    readonly outcome: string;
    readonly nextAttemptAt: string | null;
  }[];
}

export interface PublicOrderTrackingTimelineStepView {
  readonly key: string;
  readonly category: 'ORDER' | 'FULFILLMENT' | 'DELIVERY';
  readonly status: string;
  readonly title: string;
  readonly description: string | null;
  readonly occurredAt: string;
}

export interface PublicOrderTrackingView {
  readonly displayReference?: string | null;
  readonly orderNumber: string;
  readonly status: OrderView['status'];
  readonly paymentStatus: string;
  readonly paymentMethod: PaymentMethodCode;
  readonly settlementStatus: string;
  readonly fulfillmentStatus: OrderFulfillmentStatus;
  readonly deliveryStatus: OrderDeliveryStatus;
  readonly deliveryMethod?: OrderDeliveryMethodCode;
  readonly pickupLocationName?: string | null;
  readonly delivery?: {
    readonly carrierName: string | null;
    readonly trackingReference: string | null;
    readonly trackingUrl: string | null;
    readonly estimatedDeliveryAt: string | null;
    readonly deliveredAt: string | null;
  } | null;
  readonly shipments: readonly PublicOrderTrackingShipmentView[];
  readonly timeline: readonly PublicOrderTrackingTimelineStepView[];
  readonly destination: {
    readonly city: string | null;
    readonly area: string | null;
    readonly district: string | null;
    readonly countryCode: string;
  };
  readonly lines: readonly {
    readonly productTitle: string;
    readonly variantTitle: string | null;
    readonly sku: string;
    readonly quantity: string;
    readonly imageUrl: string | null;
    readonly unitPrice: string;
    readonly net: string;
    readonly lineStatus: 'ACTIVE' | 'CANCELLED';
    readonly cancelledAt: string | null;
    readonly options: readonly { readonly name: string; readonly value: string }[];
  }[];
  readonly merchandiseGross: string;
  readonly discountTotal: string;
  readonly deliveryAmount: string;
  readonly taxAmount: string;
  readonly paymentFeeAmount: string;
  readonly roundingAdjustment: string;
  readonly total: string;
  readonly amountPaid: string;
  readonly outstandingAmount: string;
  readonly currency: string;
  readonly createdAt: string;
  readonly confirmedAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
}

export function decimal6Minor(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
}

export function decimal4Minor(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

export function decimal4Text(value: bigint): string {
  const whole = value / 10_000n;
  const fraction = (value % 10_000n).toString().padStart(4, '0');
  return `${whole}.${fraction}`;
}

export function multiplyDecimal4(left: string, right: string): string {
  const scaledProduct = decimal4Minor(left) * decimal4Minor(right);
  return decimal4Text((scaledProduct + 5_000n) / 10_000n);
}
