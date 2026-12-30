import { sql, type Kysely } from 'kysely';

import type {
  OrderWorkspaceDto,
  OrderWorkspacePermissions,
  OrderWorkspaceSla,
} from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { getOrderTimeline } from '../timeline.js';
import { OrderDomainError } from '../types.js';
import { deriveOrderWorkspaceCapabilities } from './capabilities.js';
import { loadOrderCommunicationsSummary } from './communications.js';
import { buildPickupDetails, loadCoreOrder, loadOrderCommercialSlices } from './core.js';
import { loadOrderCustomerContext } from './customer-context.js';
import {
  computeOrderUnitEconomics,
  fetchOrderUnitEconomicsData,
} from './finance-costing.js';
import { loadOrderInventoryReservations } from './inventory.js';
import { computeOrderLogistics, fetchOrderLogisticsData } from './logistics.js';
import { loadOrderPayments } from './payments.js';
import { loadOrderLineReviewStates } from './reviews.js';
import { loadOrderRiskAndVerifications } from './risk-verification.js';

export interface GetOrderWorkspaceInput {
  readonly organizationId: string;
  readonly orderId: string;
  readonly permissions: OrderWorkspacePermissions;
  readonly maskPhone?: (value: string) => string;
  readonly maskEmail?: (value: string | null) => string | null;
}

function diffMinutes(fromIso: string | null, toIso: string | null): number | null {
  if (!fromIso || !toIso) return null;
  const delta = Date.parse(toIso) - Date.parse(fromIso);
  return Number.isFinite(delta) && delta >= 0 ? Math.round(delta / 60_000) : null;
}

function diffHours(fromIso: string | null, toIso: string | null): number | null {
  if (!fromIso || !toIso) return null;
  const delta = Date.parse(toIso) - Date.parse(fromIso);
  return Number.isFinite(delta) && delta >= 0
    ? Math.round((delta / 3_600_000) * 10) / 10
    : null;
}

function redactPhonesInRecord(
  record: Record<string, unknown> | null,
  maskPhone: (value: string) => string,
): Record<string, unknown> | null {
  if (!record) return null;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' && /phone|mobile|msisdn/i.test(key)) {
      result[key] = maskPhone(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = redactPhonesInRecord(value as Record<string, unknown>, maskPhone);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Cohesive single-call read model for the Admin Order Workspace.
 * Fans out all cross-domain queries in ONE parallel Promise.all round-trip
 * and strictly omits sensitive data (PII, COGS, margin, settlement details)
 * when the caller lacks permission.
 */
export async function getOrderWorkspace(
  db: Kysely<DatabaseSchema>,
  input: GetOrderWorkspaceInput,
): Promise<OrderWorkspaceDto> {
  const { organizationId, orderId, permissions } = input;
  const core = await loadCoreOrder(db, { organizationId, orderId });

  const [
    commercial,
    reservationsMap,
    payments,
    customer,
    communications,
    riskAndVerifications,
    reviewStatesMap,
    timeline,
    rawLogistics,
    rawEconomics,
  ] = await Promise.all([
    loadOrderCommercialSlices(db, { organizationId, orderId, currency: core.currency_code }),
    loadOrderInventoryReservations(db, {
      organizationId,
      orderId,
      includeLevels: permissions.canViewInventory,
    }),
    loadOrderPayments(db, {
      organizationId,
      orderId,
      paymentMethod: core.payment_method,
      expectedAmount: core.total_amount,
      includeSettlements: permissions.canViewPayments || permissions.canViewUnitEconomics,
    }),
    loadOrderCustomerContext(db, {
      organizationId,
      customerId: core.customer_id,
      displayName: core.display_name,
      phone: core.phone,
      email: core.email,
    }),
    loadOrderCommunicationsSummary(db, {
      organizationId,
      orderId,
      customerEmail: core.email,
      customerPhone: core.phone,
    }),
    loadOrderRiskAndVerifications(db, { organizationId, orderId }),
    loadOrderLineReviewStates(db, { organizationId, orderId }),
    getOrderTimeline(db, { organizationId, orderId }),
    fetchOrderLogisticsData(db, { organizationId, orderId }),
    permissions.canViewUnitEconomics
      ? fetchOrderUnitEconomicsData(db, { organizationId, orderId })
      : Promise.resolve(null),
  ]);

  const orderedQuantity = commercial.lines
    .filter((line) => line.line_status === 'ACTIVE')
    .reduce((sum, line) => sum + Number(line.quantity), 0);

  const logistics = computeOrderLogistics(rawLogistics, {
    orderStatus: core.order_status,
    orderedQuantity,
  });

  const unitEconomics = rawEconomics
    ? computeOrderUnitEconomics(rawEconomics, {
        currency: core.currency_code,
        merchandiseGross: core.subtotal_amount,
        discountTotal: core.discount_amount,
        merchandiseNet: core.merchandise_net,
        deliveryCharged: core.delivery_amount,
        paymentFees: core.payment_fee_amount,
        refundedTotal: payments.refundedAmount,
      })
    : null;

  const piiMasked = !permissions.canViewSensitiveCustomers;
  const maskPhone = (value: string) =>
    piiMasked && input.maskPhone ? input.maskPhone(value) : value;
  const maskEmail = (value: string | null) =>
    piiMasked && input.maskEmail ? input.maskEmail(value) : value;

  const pickup = buildPickupDetails(core);
  const maskedPickup = pickup
    ? {
        ...pickup,
        recipientPhone: pickup.recipientPhone ? maskPhone(pickup.recipientPhone) : null,
      }
    : null;
  const maskedDeliveryAddress = commercial.deliveryAddress
    ? { ...commercial.deliveryAddress, phone: maskPhone(commercial.deliveryAddress.phone) }
    : null;
  const maskedBillingAddress = commercial.billingAddress
    ? { ...commercial.billingAddress, phone: maskPhone(commercial.billingAddress.phone) }
    : null;

  const placedAt = core.created_at.toISOString();
  const confirmedAt = core.confirmed_at ? core.confirmed_at.toISOString() : null;
  const completedAt = core.completed_at ? core.completed_at.toISOString() : null;
  const cancelledAt = core.cancelled_at ? core.cancelled_at.toISOString() : null;

  const sla: OrderWorkspaceSla = {
    placedAt,
    confirmedAt,
    firstFulfilledAt: logistics.firstFulfilledAt,
    firstDispatchedAt: logistics.firstDispatchedAt,
    deliveredAt: logistics.deliveredAt,
    completedAt,
    cancelledAt,
    confirmMinutes: diffMinutes(placedAt, confirmedAt),
    packMinutes: diffMinutes(confirmedAt ?? placedAt, logistics.firstFulfilledAt),
    transitHours: diffHours(logistics.firstDispatchedAt, logistics.deliveredAt),
    totalCycleHours: diffHours(placedAt, completedAt ?? logistics.deliveredAt),
  };

  const capabilities = deriveOrderWorkspaceCapabilities({
    status: core.order_status,
    deliveryMethod: core.delivery_method_code,
    paymentStatus: payments.status,
    fulfillmentStatus: logistics.fulfillmentStatus,
    deliveryStatus: logistics.deliveryStatus,
    hasDispatchedDeliveries: logistics.hasDispatchedDeliveries,
    hasBookedOrDispatchedDeliveries: logistics.hasBookedOrDispatchedDeliveries,
    hasDeliveredOrPickedUp: logistics.hasDeliveredOrPickedUp,
    hasUnbookedDelivery: logistics.hasUnbookedDelivery,
  });

  const maskedDeliveries = logistics.deliveries.map((d) => ({
    ...d,
    pickupCollectedByPhone: d.pickupCollectedByPhone
      ? maskPhone(d.pickupCollectedByPhone)
      : null,
  }));

  return {
    id: core.id,
    version: core.version,
    orderNumber: core.order_number,
    displayReference: core.display_reference,
    status: core.order_status,
    source: core.source,
    salesChannel: core.sales_channel,
    deliveryMethod: core.delivery_method_code,
    fulfillmentStatus: logistics.fulfillmentStatus,
    deliveryStatus: logistics.deliveryStatus,
    currency: core.currency_code,
    createdAt: placedAt,
    updatedAt: core.updated_at.toISOString(),

    isGift: core.is_gift === true,
    giftMessage: core.gift_message,
    hidePricesOnParcel: core.hide_prices_on_parcel === true,

    merchandiseGross: core.subtotal_amount,
    discountTotal: core.discount_amount,
    merchandiseNet: core.merchandise_net,
    deliveryAmount: core.delivery_amount,
    taxAmount: core.tax_amount,
    paymentFees: core.payment_fee_amount,
    roundingAdjustment: core.rounding_adjustment,
    total: core.total_amount,

    deliveryAddress: maskedDeliveryAddress,
    billingAddress: maskedBillingAddress,
    pickup: maskedPickup,
    deliveryPricingSnapshot: commercial.deliveryPricingSnapshot,

    discounts: commercial.discounts,
    cancellation: commercial.cancellation,
    tags: commercial.tags,
    lines: commercial.lines.map((line) => {
      const fulfilled = line.fulfilled_quantity ?? '0';
      const remaining =
        line.line_status === 'CANCELLED'
          ? '0'
          : Math.max(0, Number(line.quantity) - Number(fulfilled)).toString();
      return {
        id: line.id,
        productId: line.product_id,
        variantId: line.variant_id,
        inventoryItemId: line.inventory_item_id,
        sku: line.sku_snapshot,
        productTitle: line.product_title_snapshot,
        variantTitle: line.variant_title_snapshot,
        imageUrl: line.image_url_snapshot,
        options: line.option_snapshot ?? [],
        quantity: line.quantity,
        fulfilledQuantity: fulfilled,
        remainingFulfillableQuantity: remaining,
        unitPrice: line.unit_price,
        currentCatalogPrice: line.current_catalog_price,
        priceSource: line.price_source,
        priceOverrideReason: line.price_override_reason,
        gross: line.gross_amount,
        discount: line.discount_amount,
        net: line.net_amount,
        status: line.line_status,
        cancellationReasonCode: line.cancellation_reason_code,
        cancellationReasonText: line.cancellation_reason_text,
        cancelledAt: line.cancelled_at ? line.cancelled_at.toISOString() : null,
        reservations: reservationsMap.get(line.id) ?? [],
        reviewState: reviewStatesMap.get(line.id) ?? null,
      };
    }),

    payments,
    fulfillments: logistics.fulfillments,
    deliveries: maskedDeliveries,
    returnCases: logistics.returnCases,
    unitEconomics,

    customer: {
      ...customer,
      phone: maskPhone(customer.phone),
      email: maskEmail(customer.email),
      piiMasked,
    },
    communications,
    risk: riskAndVerifications.risk
      ? {
          ...riskAndVerifications.risk,
          internalHistory: piiMasked
            ? redactPhonesInRecord(riskAndVerifications.risk.internalHistory, maskPhone)
            : riskAndVerifications.risk.internalHistory,
          providerHistory: piiMasked
            ? redactPhonesInRecord(riskAndVerifications.risk.providerHistory, maskPhone)
            : riskAndVerifications.risk.providerHistory,
        }
      : null,
    verifications: riskAndVerifications.verifications,
    notes: commercial.notes,
    timeline: timeline
      .map((event) => ({
        id: event.id,
        category: event.category,
        eventType: event.eventType,
        title: event.title,
        description: event.description,
        actorType: event.actorType,
        actorName: event.actorName ?? null,
        occurredAt: event.occurredAt,
        metadata: event.metadata,
      }))
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    sla,

    permissions,
    capabilities,
  };
}

export async function updateOrderGiftOptions(
  db: Kysely<DatabaseSchema>,
  input: {
    readonly organizationId: string;
    readonly orderId: string;
    readonly actorId: string;
    readonly expectedVersion: number;
    readonly isGift: boolean;
    readonly giftMessage?: string | null;
    readonly hidePricesOnParcel?: boolean;
  },
): Promise<{
  readonly id: string;
  readonly version: number;
  readonly isGift: boolean;
  readonly giftMessage: string | null;
  readonly hidePricesOnParcel: boolean;
}> {
  const normalizedMessage = input.isGift ? input.giftMessage?.trim() || null : null;
  if (normalizedMessage && normalizedMessage.length > 300) {
    throw new OrderDomainError('VALIDATION_FAILED', 'Gift message cannot exceed 300 characters.');
  }
  const hidePrices = input.isGift ? Boolean(input.hidePricesOnParcel) : false;

  return db.transaction().execute(async (trx) => {
    const existingRes = await sql<{
      id: string;
      order_status: string;
      version: string;
      is_gift: boolean;
      gift_message: string | null;
      hide_prices_on_parcel: boolean;
    }>`
      select id, order_status, version::text, is_gift, gift_message, hide_prices_on_parcel
      from orders.orders
      where organization_id = ${input.organizationId} and id = ${input.orderId}
      for update
    `.execute(trx);

    const existing = existingRes.rows[0];
    if (!existing) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
    if (existing.order_status === 'CANCELLED' || existing.order_status === 'COMPLETED') {
      throw new OrderDomainError(
        'INVALID_TRANSITION',
        'Gift options cannot be updated on a completed or cancelled order.',
      );
    }
    if (Number(existing.version) !== input.expectedVersion) {
      throw new OrderDomainError(
        'STALE_VERSION',
        'This order was updated by another operator. Reload to see the latest version.',
      );
    }

    const updatedRes = await sql<{
      id: string;
      version: string;
      is_gift: boolean;
      gift_message: string | null;
      hide_prices_on_parcel: boolean;
    }>`
      update orders.orders
      set
        is_gift = ${input.isGift},
        gift_message = ${normalizedMessage},
        hide_prices_on_parcel = ${hidePrices},
        version = version + 1,
        updated_at = now()
      where organization_id = ${input.organizationId} and id = ${input.orderId}
      returning id, version::text, is_gift, gift_message, hide_prices_on_parcel
    `.execute(trx);

    const updated = updatedRes.rows[0]!;
    const summary = input.isGift
      ? `Gift order enabled${hidePrices ? ' (prices hidden on parcel)' : ''}${normalizedMessage ? `: "${normalizedMessage.slice(0, 120)}"` : ''}`
      : 'Gift order option removed';
    await sql`
      insert into orders.order_notes (organization_id, order_id, author_actor_id, note_type, body)
      values (${input.organizationId}, ${input.orderId}, ${input.actorId}, 'INTERNAL', ${`[Gift Options Updated] ${summary}`})
    `.execute(trx);

    return {
      id: updated.id,
      version: Number(updated.version),
      isGift: updated.is_gift,
      giftMessage: updated.gift_message,
      hidePricesOnParcel: updated.hide_prices_on_parcel,
    };
  });
}

export { deriveOrderWorkspaceCapabilities } from './capabilities.js';
