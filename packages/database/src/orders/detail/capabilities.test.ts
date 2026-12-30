import { describe, expect, it } from 'vitest';

import { deriveOrderWorkspaceCapabilities } from './capabilities.js';

describe('deriveOrderWorkspaceCapabilities', () => {
  it('disallows completing PENDING orders and allows completing CONFIRMED orders', () => {
    const pending = deriveOrderWorkspaceCapabilities({
      status: 'PENDING',
      deliveryMethod: 'HOME_DELIVERY',
      paymentStatus: 'UNPAID',
      fulfillmentStatus: 'UNFULFILLED',
      deliveryStatus: 'NOT_STARTED',
      hasDispatchedDeliveries: false,
      hasBookedOrDispatchedDeliveries: false,
      hasDeliveredOrPickedUp: false,
      hasUnbookedDelivery: false,
    });
    expect(pending.canComplete).toBe(false);
    expect(pending.canConfirm).toBe(true);
    expect(pending.canCancelLines).toBe(true);
    expect(pending.canEditGift).toBe(true);
    expect(pending.canEditPickupDetails).toBe(false);

    const confirmed = deriveOrderWorkspaceCapabilities({
      ...{
        deliveryMethod: 'HOME_DELIVERY' as const,
        paymentStatus: 'PAID' as const,
        fulfillmentStatus: 'FULFILLED' as const,
        deliveryStatus: 'DELIVERED' as const,
        hasDispatchedDeliveries: true,
        hasBookedOrDispatchedDeliveries: true,
        hasDeliveredOrPickedUp: true,
        hasUnbookedDelivery: false,
      },
      status: 'CONFIRMED',
    });
    expect(confirmed.canComplete).toBe(true);
    expect(confirmed.canCancel).toBe(false);
    expect(confirmed.canCancelLines).toBe(false);
    expect(confirmed.canInitiateReturn).toBe(true);
  });

  it('supports immediate walk-in pickup handover on PENDING and blocks edits after pickup', () => {
    const pendingPickup = deriveOrderWorkspaceCapabilities({
      status: 'PENDING',
      deliveryMethod: 'CUSTOMER_PICKUP',
      paymentStatus: 'UNPAID',
      fulfillmentStatus: 'UNFULFILLED',
      deliveryStatus: 'NOT_STARTED',
      hasDispatchedDeliveries: false,
      hasBookedOrDispatchedDeliveries: false,
      hasDeliveredOrPickedUp: false,
      hasUnbookedDelivery: false,
    });
    expect(pendingPickup.canHandOverPickup).toBe(true);
    expect(pendingPickup.canMarkPickupReady).toBe(false);
    expect(pendingPickup.canEditPickupDetails).toBe(true);
    expect(pendingPickup.canEditAddress).toBe(false);
    expect(pendingPickup.canConvertToHomeDelivery).toBe(true);
    expect(pendingPickup.canBookCourier).toBe(false);

    const pickedUp = deriveOrderWorkspaceCapabilities({
      status: 'COMPLETED',
      deliveryMethod: 'CUSTOMER_PICKUP',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'FULFILLED',
      deliveryStatus: 'DELIVERED',
      hasDispatchedDeliveries: true,
      hasBookedOrDispatchedDeliveries: true,
      hasDeliveredOrPickedUp: true,
      hasUnbookedDelivery: false,
    });
    expect(pickedUp.canHandOverPickup).toBe(false);
    expect(pickedUp.canEditPickupDetails).toBe(false);
    expect(pickedUp.canEditGift).toBe(false);
    expect(pickedUp.canInitiateReturn).toBe(true);
  });

  it('allows courier booking only on confirmed unbooked home deliveries', () => {
    const readyForBooking = deriveOrderWorkspaceCapabilities({
      status: 'CONFIRMED',
      deliveryMethod: 'HOME_DELIVERY',
      paymentStatus: 'UNPAID',
      fulfillmentStatus: 'FULFILLED',
      deliveryStatus: 'PENDING',
      hasDispatchedDeliveries: false,
      hasBookedOrDispatchedDeliveries: false,
      hasDeliveredOrPickedUp: false,
      hasUnbookedDelivery: true,
    });
    expect(readyForBooking.canBookCourier).toBe(true);
    expect(readyForBooking.canConvertToPickup).toBe(true);
  });
});
