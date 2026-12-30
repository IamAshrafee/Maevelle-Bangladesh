import type {
  OrderWorkspaceCapabilities,
  OrderWorkspaceDeliveryMethod,
  OrderWorkspaceDeliveryStatus,
  OrderWorkspaceFulfillmentStatus,
  OrderWorkspacePaymentStatus,
  OrderWorkspaceStatus,
} from '@maevelle/contracts';

export interface DeriveCapabilitiesInput {
  readonly status: OrderWorkspaceStatus;
  readonly deliveryMethod: OrderWorkspaceDeliveryMethod;
  readonly paymentStatus: OrderWorkspacePaymentStatus;
  readonly fulfillmentStatus: OrderWorkspaceFulfillmentStatus;
  readonly deliveryStatus: OrderWorkspaceDeliveryStatus;
  readonly hasDispatchedDeliveries: boolean;
  readonly hasBookedOrDispatchedDeliveries: boolean;
  readonly hasDeliveredOrPickedUp: boolean;
  readonly hasUnbookedDelivery: boolean;
}

/**
 * Authoritative capability matrix for the Admin Order Workspace.
 * Matches backend domain guards (e.g. completeOrder requires CONFIRMED, never PENDING).
 */
export function deriveOrderWorkspaceCapabilities(
  input: DeriveCapabilitiesInput,
): OrderWorkspaceCapabilities {
  const {
    status,
    deliveryMethod,
    paymentStatus,
    fulfillmentStatus,
    deliveryStatus,
    hasDispatchedDeliveries,
    hasBookedOrDispatchedDeliveries,
    hasDeliveredOrPickedUp,
    hasUnbookedDelivery,
  } = input;

  const isTerminal = status === 'CANCELLED' || status === 'COMPLETED';
  const isPickup = deliveryMethod === 'CUSTOMER_PICKUP';

  return {
    canConfirm: status === 'PENDING',
    canHold: status === 'PENDING' || status === 'CONFIRMED',
    canResume: status === 'ON_HOLD',
    canCancel:
      (status === 'PENDING' || status === 'CONFIRMED' || status === 'ON_HOLD') &&
      !hasDispatchedDeliveries,
    canCancelLines:
      (status === 'PENDING' || status === 'CONFIRMED') &&
      paymentStatus === 'UNPAID' &&
      fulfillmentStatus === 'UNFULFILLED',
    canEditAddress: !isPickup && !isTerminal && !hasDispatchedDeliveries,
    canEditPickupDetails: isPickup && !isTerminal && deliveryStatus !== 'DELIVERED',
    canEditGift: !isTerminal,
    canEditCustomerContact: !isTerminal,
    canAddNote: true,
    canRecordVerification: status === 'PENDING' || status === 'CONFIRMED' || status === 'ON_HOLD',
    canComplete: status === 'CONFIRMED',
    canCreateFulfillment:
      (status === 'PENDING' || status === 'CONFIRMED') &&
      fulfillmentStatus !== 'FULFILLED' &&
      fulfillmentStatus !== 'CANCELLED',
    canConvertToPickup:
      !isPickup &&
      (status === 'PENDING' || status === 'CONFIRMED' || status === 'ON_HOLD') &&
      !hasBookedOrDispatchedDeliveries,
    canConvertToHomeDelivery:
      isPickup &&
      (status === 'PENDING' || status === 'CONFIRMED' || status === 'ON_HOLD') &&
      !hasDispatchedDeliveries,
    canMarkPickupReady:
      isPickup &&
      status === 'CONFIRMED' &&
      deliveryStatus !== 'READY_FOR_PICKUP' &&
      deliveryStatus !== 'DELIVERED',
    canHandOverPickup:
      isPickup &&
      (status === 'PENDING' || status === 'CONFIRMED') &&
      deliveryStatus !== 'DELIVERED',
    canBookCourier: !isPickup && status === 'CONFIRMED' && hasUnbookedDelivery,
    canInitiateReturn: hasDeliveredOrPickedUp && status !== 'CANCELLED',
  };
}
