/**
 * Cohesive transport contract for the rebuilt Admin Order Workspace
 * (`GET /admin/orders/:orderId/workspace`).
 */

export type OrderWorkspaceStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'CANCELLED';

export type OrderWorkspacePaymentStatus =
  | 'UNPAID'
  | 'PAYMENT_PENDING'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'EXPIRED'
  | 'CANCELLED';

export type OrderWorkspaceFulfillmentStatus =
  | 'UNFULFILLED'
  | 'PARTIALLY_FULFILLED'
  | 'IN_PROGRESS'
  | 'FULFILLED'
  | 'CANCELLED';

export type OrderWorkspaceDeliveryStatus =
  | 'NOT_STARTED'
  | 'PENDING'
  | 'READY_FOR_PICKUP'
  | 'IN_TRANSIT'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'FAILED'
  | 'CANCELLED';

export type OrderWorkspaceDeliveryMethod = 'HOME_DELIVERY' | 'CUSTOMER_PICKUP';

export type OrderWorkspacePaymentMethod = 'COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL';

export type OrderWorkspaceSalesChannel =
  | 'STOREFRONT'
  | 'ADMIN'
  | 'FACEBOOK'
  | 'INSTAGRAM'
  | 'WHATSAPP'
  | 'PHONE'
  | 'EXTERNAL_API'
  | 'IMPORT';

export interface OrderWorkspaceAddress {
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

export interface OrderWorkspacePickupDetails {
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

export interface OrderWorkspaceTag {
  readonly id: string;
  readonly label: string;
  readonly color: string | null;
  readonly createdAt: string;
}

export interface OrderWorkspacePermissions {
  readonly canManageOrders: boolean;
  readonly canViewSensitiveCustomers: boolean;
  readonly canViewCustomers: boolean;
  readonly canViewUnitEconomics: boolean;
  readonly canViewPayments: boolean;
  readonly canVerifyPayments: boolean;
  readonly canViewRefunds: boolean;
  readonly canManageRefunds: boolean;
  readonly canViewInventory: boolean;
  readonly canManageFulfillment: boolean;
  readonly canDispatchFulfillment: boolean;
  readonly canDispatchDelivery: boolean;
  readonly canRecordCash: boolean;
  readonly canViewReturns: boolean;
  readonly canManageReturns: boolean;
  readonly canViewNotifications: boolean;
  readonly canSendNotifications: boolean;
}

export interface OrderWorkspaceCapabilities {
  readonly canConfirm: boolean;
  readonly canHold: boolean;
  readonly canResume: boolean;
  readonly canCancel: boolean;
  readonly canCancelLines: boolean;
  readonly canEditAddress: boolean;
  readonly canEditPickupDetails: boolean;
  readonly canEditGift: boolean;
  readonly canEditCustomerContact: boolean;
  readonly canAddNote: boolean;
  readonly canRecordVerification: boolean;
  readonly canComplete: boolean;
  readonly canCreateFulfillment: boolean;
  readonly canConvertToPickup: boolean;
  readonly canConvertToHomeDelivery: boolean;
  readonly canMarkPickupReady: boolean;
  readonly canHandOverPickup: boolean;
  readonly canBookCourier: boolean;
  readonly canInitiateReturn: boolean;
}

export interface OrderWorkspaceLineReservation {
  readonly reservationId: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly quantity: string;
  readonly status: 'ACTIVE' | 'PARTIALLY_CONSUMED' | 'CONSUMED' | 'RELEASED' | 'EXPIRED';
  readonly expiresAt: string | null;
  readonly availableAtLocation: string | null;
  readonly onHandAtLocation: string | null;
  readonly reservedAtLocation: string | null;
}

export interface OrderWorkspaceLine {
  readonly id: string;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly inventoryItemId: string | null;
  readonly sku: string;
  readonly productTitle: string;
  readonly variantTitle: string | null;
  readonly imageUrl: string | null;
  readonly options: readonly { readonly name: string; readonly value: string }[];
  readonly quantity: string;
  readonly fulfilledQuantity: string;
  readonly remainingFulfillableQuantity: string;
  readonly unitPrice: string;
  readonly currentCatalogPrice?: string | null;
  readonly priceSource: 'CATALOG' | 'MANUAL_OVERRIDE';
  readonly priceOverrideReason: string | null;
  readonly gross: string;
  readonly discount: string;
  readonly net: string;
  readonly status: 'ACTIVE' | 'CANCELLED';
  readonly cancellationReasonCode: string | null;
  readonly cancellationReasonText: string | null;
  readonly cancelledAt: string | null;
  readonly reservations: readonly OrderWorkspaceLineReservation[];
  readonly reviewState: {
    readonly status: 'NOT_INVITED' | 'INVITED' | 'SUBMITTED' | 'PUBLISHED' | 'WITHDRAWN';
    readonly rating: number | null;
    readonly reviewId: string | null;
    readonly moderationStatus: string | null;
    readonly submittedAt: string | null;
  } | null;
}

export interface OrderWorkspaceDiscount {
  readonly promotionName: string;
  readonly couponCode: string | null;
  readonly benefitType: string;
  readonly benefitValue: string;
  readonly discountAmount: string;
}

export interface OrderWorkspaceDeliveryPricingSnapshot {
  readonly ruleName: string | null;
  readonly amount: string;
  readonly pricingSource: string;
  readonly overrideReason: string | null;
  readonly createdAt: string;
}

export interface OrderWorkspaceCancellation {
  readonly reasonCode: string;
  readonly reasonText: string | null;
  readonly initiatedBy: 'CUSTOMER' | 'MERCHANT' | 'SYSTEM';
  readonly createdAt: string;
  readonly refundSettlement: 'NOT_REQUIRED' | 'REFUND_PENDING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
  readonly refundObligations: readonly {
    readonly id: string;
    readonly amount: string;
    readonly status: string;
  }[];
}

export interface OrderWorkspacePaymentAttempt {
  readonly id: string;
  readonly intentId: string;
  readonly paymentMethodCode: string;
  readonly paymentMethodName: string;
  readonly customerReference: string;
  readonly payerReference: string | null;
  readonly claimedAmount: string;
  readonly status: string;
  readonly reviewState: string | null;
  readonly rejectionReasonCode: string | null;
  readonly reviewerNote: string | null;
  readonly submittedAt: string;
  readonly resolvedAt: string | null;
  readonly version: number;
}

export interface OrderWorkspaceConfirmedPayment {
  readonly id: string;
  readonly paymentNumber: string;
  readonly displayReference: string | null;
  readonly paymentMethodName: string;
  readonly allocatedAmount: string;
  readonly totalPaymentAmount: string;
  readonly externalReference: string | null;
  readonly status: string;
  readonly sourceDeliveryId: string | null;
  readonly confirmedAt: string | null;
  readonly createdAt: string;
}

export interface OrderWorkspaceRefund {
  readonly id: string;
  readonly refundNumber: string;
  readonly displayReference: string | null;
  readonly amount: string;
  readonly status: string;
  readonly reasonCode: string;
  readonly reasonText: string | null;
  readonly externalReference: string | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

export interface OrderWorkspacePayments {
  readonly method: OrderWorkspacePaymentMethod;
  readonly status: OrderWorkspacePaymentStatus;
  readonly expectedAmount: string;
  readonly collectedAmount: string;
  readonly refundedAmount: string;
  readonly netCollectedAmount: string;
  readonly pendingVerificationAmount: string;
  readonly outstandingAmount: string;
  readonly isFullyPaid: boolean;
  readonly hasPendingVerification: boolean;
  readonly activeIntent: {
    readonly id: string;
    readonly status: string;
    readonly expectedAmount: string;
    readonly expiresAt: string | null;
    readonly version: number;
  } | null;
  readonly attempts: readonly OrderWorkspacePaymentAttempt[];
  readonly confirmedPayments: readonly OrderWorkspaceConfirmedPayment[];
  readonly refunds: readonly OrderWorkspaceRefund[];
  readonly cashShortfalls: readonly {
    readonly id: string;
    readonly amount: string;
    readonly reason: string;
    readonly createdAt: string;
  }[];
  readonly codSettlements: readonly {
    readonly settlementId: string;
    readonly settlementNumber: string;
    readonly carrierName: string;
    readonly remittanceReference: string;
    readonly allocatedAmount: string;
    readonly settledAt: string;
  }[];
}

export interface OrderWorkspaceFulfillment {
  readonly id: string;
  readonly fulfillmentNumber: string;
  readonly status: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly allocatedQuantity: string;
  readonly dispatchedAt: string | null;
  readonly createdAt: string;
  readonly lines: readonly {
    readonly orderLineId: string;
    readonly sku: string;
    readonly productTitle: string;
    readonly quantity: string;
  }[];
}

export interface OrderWorkspaceDelivery {
  readonly id: string;
  readonly deliveryNumber: string;
  readonly fulfillmentId: string | null;
  readonly deliveryMethodCode: OrderWorkspaceDeliveryMethod;
  readonly operationalStatus: string;
  readonly outcomeStatus: string | null;
  readonly carrierName: string | null;
  readonly trackingReference: string | null;
  readonly trackingUrl: string | null;
  readonly codRequired: boolean;
  readonly codExpectedAmount: string;
  readonly readyAt: string | null;
  readonly handedOverAt: string | null;
  readonly estimatedDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly failedAt: string | null;
  readonly pickupReadyAt: string | null;
  readonly pickupCollectedByName: string | null;
  readonly pickupCollectedByPhone: string | null;
  readonly pickupHandoverNote: string | null;
  readonly createdAt: string;
  readonly version: number;
  readonly bookings: readonly {
    readonly id: string;
    readonly providerCode: string;
    readonly status: string;
    readonly trackingNumber: string | null;
    readonly trackingUrl: string | null;
    readonly externalConsignmentId: string | null;
    readonly providerStatusRaw: string | null;
    readonly requestedCodAmount: string | null;
    readonly providerConfirmedCodAmount: string | null;
    readonly lastErrorMessage: string | null;
    readonly bookedAt: string | null;
    readonly version: number;
  }[];
  readonly attempts: readonly {
    readonly id: string;
    readonly attemptNumber: number;
    readonly attemptedAt: string;
    readonly outcome: string;
    readonly reasonCode: string | null;
    readonly notes: string | null;
    readonly nextAttemptAt: string | null;
  }[];
  readonly openExceptions: readonly {
    readonly id: string;
    readonly exceptionType: string;
    readonly severity: string;
    readonly summary: string;
    readonly createdAt: string;
  }[];
  readonly claims: readonly {
    readonly id: string;
    readonly claimNumber: string;
    readonly status: string;
    readonly claimedAmount: string;
    readonly approvedAmount: string | null;
  }[];
}

export interface OrderWorkspaceReturnCase {
  readonly id: string;
  readonly caseNumber: string;
  readonly caseType: string;
  readonly caseStatus: string;
  readonly authorizationStatus: string | null;
  readonly transportStatus: string | null;
  readonly receiptStatus: string | null;
  readonly inspectionStatus: string | null;
  readonly commercialResolutionStatus: string | null;
  readonly reasonCode: string | null;
  readonly reasonText: string | null;
  readonly linkedRefundCount: number;
  readonly createdAt: string;
}

export interface OrderWorkspaceUnitEconomics {
  readonly currency: string;
  readonly merchandiseGross: string;
  readonly discountTotal: string;
  readonly merchandiseNet: string;
  readonly deliveryCharged: string;
  readonly actualCourierCharge: string | null;
  readonly deliveryVariance: string | null;
  readonly paymentFees: string;
  readonly refundedTotal: string;
  readonly recognizedCogs: string;
  readonly cogsAdjustments?: string;
  readonly currencyMismatch?: boolean;
  readonly hasPendingCogs: boolean;
  readonly pendingCogsLineCount: number;
  readonly grossProfit: string | null;
  readonly grossMarginPercent: string | null;
  readonly cogsAssignmentStatus: 'NONE' | 'PENDING' | 'PARTIAL' | 'RECOGNIZED';
  readonly providerCharges: readonly {
    readonly id: string;
    readonly deliveryNumber: string;
    readonly chargeType: string;
    readonly amount: string;
    readonly occurredAt: string;
  }[];
}

export interface OrderWorkspaceCustomerContext {
  readonly customerId: string | null;
  readonly customerNumber: string | null;
  readonly displayReference: string | null;
  readonly displayName: string;
  readonly phone: string;
  readonly email: string | null;
  readonly piiMasked: boolean;
  readonly lifecycleStage: string | null;
  readonly relationshipStatus: string | null;
  readonly totalOrders: number;
  readonly lifetimeNetAmount: string | null;
  readonly firstOrderAt: string | null;
  readonly lastOrderAt: string | null;
  readonly deliveredOrders: number;
  readonly failedOrRtoOrders: number;
  readonly deliverySuccessRate: number | null;
  readonly activeRestrictions: readonly {
    readonly id: string;
    readonly restrictionType: string;
    readonly reason: string;
    readonly expiresAt: string | null;
  }[];
  readonly segments: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly recentConversations: readonly {
    readonly id: string;
    readonly channelKind: string;
    readonly status: string;
    readonly subject: string | null;
    readonly lastMessageAt: string | null;
  }[];
}

export interface OrderWorkspaceCommunicationsSummary {
  readonly email: {
    readonly totalCount: number;
    readonly deliveredCount: number;
    readonly failedCount: number;
    readonly pendingCount: number;
    readonly isSuppressed: boolean;
    readonly suppressionReason: string | null;
    readonly latest: {
      readonly id: string;
      readonly notificationType: string;
      readonly status: string;
      readonly createdAt: string;
    } | null;
  };
  readonly linkedPaymentNotificationCount?: number;
  readonly sms: {
    readonly totalCount: number;
    readonly deliveredCount: number;
    readonly failedCount: number;
    readonly pendingCount: number;
    readonly isSuppressed: boolean;
    readonly suppressionReason: string | null;
    readonly latest: {
      readonly id: string;
      readonly notificationType: string;
      readonly status: string;
      readonly createdAt: string;
    } | null;
  };
}

export interface OrderWorkspaceRisk {
  readonly overallRiskLevel: string;
  readonly recommendation: string;
  readonly signalCount: number;
  readonly evaluatedAt: string | null;
  readonly signals: readonly {
    readonly code: string;
    readonly severity: string;
    readonly label: string;
    readonly detail?: string;
  }[];
  readonly duplicateOrders: readonly {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly displayReference?: string | null;
    readonly status: string;
    readonly totalAmount: string;
    readonly createdAt: string;
  }[];
  readonly internalHistory: Record<string, unknown> | null;
  readonly providerHistory: Record<string, unknown> | null;
}

export interface OrderWorkspaceVerification {
  readonly id: string;
  readonly actorId: string;
  readonly actorName: string | null;
  readonly verificationType: string;
  readonly outcome: string;
  readonly notes: string | null;
  readonly createdAt: string;
}

export interface OrderWorkspaceNote {
  readonly id: string;
  readonly authorActorId: string;
  readonly authorName: string | null;
  readonly noteType: 'INTERNAL' | 'CUSTOMER_VISIBLE';
  readonly body: string;
  readonly createdAt: string;
}

export interface OrderWorkspaceTimelineEvent {
  readonly id: string;
  readonly category:
    | 'ORDER'
    | 'PAYMENT'
    | 'FULFILLMENT'
    | 'DELIVERY'
    | 'RETURN'
    | 'VERIFICATION'
    | 'NOTE';
  readonly eventType: string;
  readonly title: string;
  readonly description: string | null;
  readonly actorType: 'CUSTOMER' | 'ADMIN' | 'SYSTEM' | 'COURIER';
  readonly actorName: string | null;
  readonly occurredAt: string;
  readonly metadata: Record<string, unknown>;
}

export interface OrderWorkspaceSla {
  readonly placedAt: string;
  readonly confirmedAt: string | null;
  readonly firstFulfilledAt: string | null;
  readonly firstDispatchedAt: string | null;
  readonly deliveredAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
  readonly confirmMinutes: number | null;
  readonly packMinutes: number | null;
  readonly transitHours: number | null;
  readonly totalCycleHours: number | null;
}

export interface OrderWorkspaceDto {
  readonly id: string;
  readonly version: number;
  readonly orderNumber: string;
  readonly displayReference: string | null;
  readonly status: OrderWorkspaceStatus;
  readonly source: 'STOREFRONT' | 'MANUAL';
  readonly salesChannel: OrderWorkspaceSalesChannel;
  readonly deliveryMethod: OrderWorkspaceDeliveryMethod;
  readonly fulfillmentStatus: OrderWorkspaceFulfillmentStatus;
  readonly deliveryStatus: OrderWorkspaceDeliveryStatus;
  readonly currency: string;
  readonly createdAt: string;
  readonly updatedAt: string;

  readonly isGift: boolean;
  readonly giftMessage: string | null;
  readonly hidePricesOnParcel: boolean;

  readonly merchandiseGross: string;
  readonly discountTotal: string;
  readonly merchandiseNet: string;
  readonly deliveryAmount: string;
  readonly taxAmount: string;
  readonly paymentFees: string;
  readonly roundingAdjustment: string;
  readonly total: string;

  readonly deliveryAddress: OrderWorkspaceAddress | null;
  readonly billingAddress: OrderWorkspaceAddress | null;
  readonly pickup: OrderWorkspacePickupDetails | null;
  readonly deliveryPricingSnapshot: OrderWorkspaceDeliveryPricingSnapshot | null;

  readonly discounts: readonly OrderWorkspaceDiscount[];
  readonly cancellation: OrderWorkspaceCancellation | null;
  readonly tags: readonly OrderWorkspaceTag[];
  readonly lines: readonly OrderWorkspaceLine[];

  readonly payments: OrderWorkspacePayments;
  readonly fulfillments: readonly OrderWorkspaceFulfillment[];
  readonly deliveries: readonly OrderWorkspaceDelivery[];
  readonly returnCases: readonly OrderWorkspaceReturnCase[];
  readonly unitEconomics: OrderWorkspaceUnitEconomics | null;

  readonly customer: OrderWorkspaceCustomerContext;
  readonly communications: OrderWorkspaceCommunicationsSummary;
  readonly risk: OrderWorkspaceRisk | null;
  readonly verifications: readonly OrderWorkspaceVerification[];
  readonly notes: readonly OrderWorkspaceNote[];
  readonly timeline: readonly OrderWorkspaceTimelineEvent[];
  readonly sla: OrderWorkspaceSla;

  readonly permissions: OrderWorkspacePermissions;
  readonly capabilities: OrderWorkspaceCapabilities;
}
