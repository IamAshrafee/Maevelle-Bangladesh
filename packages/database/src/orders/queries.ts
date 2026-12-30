import { normalizeDisplayReference, parseOrderDisplayReference } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { getOrderPaymentSummary, type PaymentMethodCode } from '../payments.js';
import { normalizeCustomerPhone } from '../customer-identities.js';
import { checkoutRow } from './checkout.js';
import { OrderDomainError } from './types.js';
import type {
  AdminOrderDetailView,
  OrderCapabilities,
  OrderDeliveryMethodCode,
  OrderDeliveryStatus,
  OrderFulfillmentStatus,
  OrderListFilters,
  OrderListItem,
  OrderPaymentStatus,
  OrderView,
  PaginationMeta,
  PublicOrderTrackingShipmentView,
  PublicOrderTrackingTimelineStepView,
  PublicOrderTrackingView,
} from './types.js';
import { listOrderVerifications } from './verifications.js';
import { getOrderTimeline } from './timeline.js';
import { evaluateOrderDeliveryRisk } from './risk.js';
import { formatWarehouseLocationAddress } from './manual-queries.js';

export async function orderView(db: Kysely<DatabaseSchema>, orderId: string): Promise<OrderView> {
  const order = await sql<{
    id: string;
    organization_id: string;
    order_number: string;
    display_reference: string | null;
    order_status: OrderView['status'];
    source: OrderView['source'];
    sales_channel: OrderView['salesChannel'];
    delivery_method_code: OrderView['deliveryMethod'];
    pickup_location_id: string | null;
    pickup_location_code: string | null;
    pickup_location_name: string | null;
    pickup_location_address_json: unknown;
    pickup_address_override: string | null;
    pickup_instructions: string | null;
    pickup_recipient_name: string | null;
    pickup_recipient_phone: string | null;
    currency_code: string;
    payment_method: PaymentMethodCode;
    subtotal_amount: string;
    discount_amount: string;
    merchandise_net: string;
    total_amount: string;
    delivery_amount: string;
    tax_amount: string;
    rounding_adjustment: string;
    payment_fee_amount: string;
    version: string;
    created_at: Date;
    display_name: string;
    customer_id: string | null;
    phone: string;
    email: string | null;
    recipient_name: string | null;
    delivery_phone: string | null;
    address_line_1: string | null;
    address_line_2: string | null;
    geography_node_id: string | null;
    area: string | null;
    city: string | null;
    district: string | null;
    postal_code: string | null;
    country_code: string | null;
    is_gift: boolean;
    gift_message: string | null;
    hide_prices_on_parcel: boolean;
  }>`
    select order_row.id, order_row.organization_id, order_row.order_number, order_row.display_reference, order_row.order_status,
      order_row.source, order_row.sales_channel, order_row.delivery_method_code,
      order_row.pickup_location_id::text, pickup_loc.code as pickup_location_code, pickup_loc.name as pickup_location_name,
      pickup_loc.address_json as pickup_location_address_json,
      order_row.pickup_address_override, order_row.pickup_instructions,
      order_row.pickup_recipient_name, order_row.pickup_recipient_phone,
      order_row.currency_code, order_row.payment_method, order_row.version::text,
      order_row.subtotal_amount::text, order_row.discount_amount::text, order_row.delivery_amount::text,
      (order_row.subtotal_amount - order_row.discount_amount)::text as merchandise_net,
      order_row.tax_amount::text, order_row.rounding_adjustment::text, order_row.payment_fee_amount::text, order_row.total_amount::text, order_row.created_at,
      order_row.is_gift, order_row.gift_message, order_row.hide_prices_on_parcel,
      customer.customer_id::text as customer_id, customer.display_name, customer.phone, customer.email, address.recipient_name, address.phone as delivery_phone, address.address_line_1, address.address_line_2,
      address.geography_node_id, address.area, address.city, address.district, address.postal_code, address.country_code
    from orders.orders order_row
    join orders.order_customer_snapshots customer on customer.order_id = order_row.id
    left join orders.order_addresses address on address.order_id = order_row.id and address.address_type = 'DELIVERY'
    left join warehouse.locations pickup_loc on pickup_loc.id = order_row.pickup_location_id and pickup_loc.organization_id = order_row.organization_id
    where order_row.id = ${orderId}
  `.execute(db);
  const row = order.rows[0];
  if (!row) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
  const billingRow = (
    await sql<{
      recipient_name: string;
      phone: string;
      address_line_1: string;
      address_line_2: string | null;
      geography_node_id: string | null;
      area: string | null;
      city: string | null;
      district: string | null;
      postal_code: string | null;
      country_code: string;
    }>`select recipient_name, phone, address_line_1, address_line_2, geography_node_id, area, city, district, postal_code, country_code
      from orders.order_addresses
      where organization_id = ${row.organization_id} and order_id = ${orderId} and address_type = 'BILLING'
      limit 1`.execute(db)
  ).rows[0];
  const lines = await sql<{
    id: string;
    variant_id: string | null;
    sku_snapshot: string;
    product_title_snapshot: string;
    variant_title_snapshot: string | null;
    image_url_snapshot: string | null;
    quantity: string;
    unit_price: string;
    price_source: 'CATALOG' | 'MANUAL_OVERRIDE';
    price_override_reason: string | null;
    gross_amount: string;
    discount_amount: string;
    net_amount: string;
    line_status: 'ACTIVE' | 'CANCELLED';
    cancellation_reason_code: string | null;
    cancellation_reason_text: string | null;
    cancelled_at: Date | null;
    fulfilled_quantity: string;
    option_snapshot: readonly { name: string; value: string }[];
  }>`
    select ol.id, ol.variant_id, ol.sku_snapshot, ol.product_title_snapshot, ol.variant_title_snapshot, ol.image_url_snapshot,
      ol.quantity::text, ol.unit_price::text, ol.price_source, ol.price_override_reason, ol.gross_amount::text, ol.discount_amount::text, ol.net_amount::text,
      ol.line_status, ol.cancellation_reason_code, ol.cancellation_reason_text, ol.cancelled_at, ol.option_snapshot,
      coalesce(
        (select sum(fl.quantity)::text
         from fulfillment.fulfillment_lines fl
         join fulfillment.fulfillments f on f.id = fl.fulfillment_id
         where fl.order_line_id = ol.id and f.status <> 'CANCELLED'),
        '0'
      ) as fulfilled_quantity
    from orders.order_lines ol where ol.order_id = ${orderId} order by ol.id
  `.execute(db);
  const payment = await getOrderPaymentSummary(db, {
    organizationId: row.organization_id,
    orderId,
    paymentMethod: row.payment_method,
    expectedAmount: row.total_amount,
  });
  return {
    id: row.id,
    version: Number(row.version),
    orderNumber: row.order_number,
    displayReference: row.display_reference,
    status: row.order_status,
    source: row.source,
    salesChannel: row.sales_channel,
    deliveryMethod: row.delivery_method_code,
    pickup:
      row.delivery_method_code === 'CUSTOMER_PICKUP' && row.pickup_location_id
        ? (() => {
            const warehouseAddress = formatWarehouseLocationAddress(
              row.pickup_location_address_json,
            );
            return {
              locationId: row.pickup_location_id,
              locationCode: row.pickup_location_code ?? '',
              locationName: row.pickup_location_name ?? 'Pickup Location',
              warehouseAddress,
              addressOverride: row.pickup_address_override,
              effectiveAddress: row.pickup_address_override ?? warehouseAddress,
              instructions: row.pickup_instructions,
              recipientName: row.pickup_recipient_name,
              recipientPhone: row.pickup_recipient_phone,
            };
          })()
        : null,
    currency: row.currency_code,
    total: row.total_amount,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    customerName: row.display_name,
    customerPhone: row.phone,
    customerEmail: row.email,
    customerId: row.customer_id ?? null,
    paymentMethod: row.payment_method,
    paymentStatus: payment.status,
    payment,
    merchandiseGross: row.subtotal_amount,
    discountTotal: row.discount_amount,
    merchandiseNet: row.merchandise_net,
    deliveryAmount: row.delivery_amount,
    taxAmount: row.tax_amount,
    roundingAdjustment: row.rounding_adjustment,
    paymentFees: row.payment_fee_amount,
    customer: { displayName: row.display_name, phone: row.phone, email: row.email },
    address:
      row.recipient_name && row.delivery_phone && row.address_line_1 && row.country_code
        ? {
            recipientName: row.recipient_name,
            phone: row.delivery_phone,
            addressLine1: row.address_line_1,
            ...(row.address_line_2 ? { addressLine2: row.address_line_2 } : {}),
            ...(row.geography_node_id ? { geographyNodeId: row.geography_node_id } : {}),
            ...(row.area ? { area: row.area } : {}),
            ...(row.city ? { city: row.city } : {}),
            ...(row.district ? { district: row.district } : {}),
            ...(row.postal_code ? { postalCode: row.postal_code } : {}),
            countryCode: row.country_code,
          }
        : null,
    billingAddress: billingRow
      ? {
          recipientName: billingRow.recipient_name,
          phone: billingRow.phone,
          addressLine1: billingRow.address_line_1,
          ...(billingRow.address_line_2 ? { addressLine2: billingRow.address_line_2 } : {}),
          ...(billingRow.geography_node_id
            ? { geographyNodeId: billingRow.geography_node_id }
            : {}),
          ...(billingRow.area ? { area: billingRow.area } : {}),
          ...(billingRow.city ? { city: billingRow.city } : {}),
          ...(billingRow.district ? { district: billingRow.district } : {}),
          ...(billingRow.postal_code ? { postalCode: billingRow.postal_code } : {}),
          countryCode: billingRow.country_code,
        }
      : null,
    isGift: row.is_gift === true,
    giftMessage: row.gift_message ?? null,
    hidePricesOnParcel: row.hide_prices_on_parcel === true,
    lines: lines.rows.map((line) => {
      const fulfilled = line.fulfilled_quantity ?? '0';
      const remaining =
        line.line_status === 'CANCELLED'
          ? '0'
          : Math.max(0, Number(line.quantity) - Number(fulfilled)).toString();
      return {
        id: line.id,
        variantId: line.variant_id,
        sku: line.sku_snapshot,
        productTitle: line.product_title_snapshot,
        variantTitle: line.variant_title_snapshot,
        imageUrl: line.image_url_snapshot ?? null,
        quantity: line.quantity,
        unitPrice: line.unit_price,
        gross: line.gross_amount,
        discount: line.discount_amount,
        net: line.net_amount,
        status: line.line_status,
        cancellationReasonCode: line.cancellation_reason_code,
        cancellationReasonText: line.cancellation_reason_text,
        cancelledAt: line.cancelled_at?.toISOString() ?? null,
        fulfilledQuantity: fulfilled,
        remainingFulfillableQuantity: remaining,
        priceSource: line.price_source,
        priceOverrideReason: line.price_override_reason,
        options: line.option_snapshot,
      };
    }),
  };
}

export async function getOrderForCheckout(
  db: Kysely<DatabaseSchema>,
  checkoutToken: string,
): Promise<OrderView> {
  const checkout = await checkoutRow(db, checkoutToken);
  if (!checkout.resulting_order_id || checkout.status !== 'ORDER_PLACED')
    throw new OrderDomainError('NOT_FOUND', 'Order confirmation was not found.');
  return orderView(db, checkout.resulting_order_id);
}

export async function getOrderForCheckoutContext(
  db: Kysely<DatabaseSchema>,
  checkoutToken: string,
): Promise<{ order: OrderView; organizationId: string }> {
  const checkout = await checkoutRow(db, checkoutToken);
  if (!checkout.resulting_order_id || checkout.status !== 'ORDER_PLACED')
    throw new OrderDomainError('NOT_FOUND', 'Order confirmation was not found.');
  return {
    order: await orderView(db, checkout.resulting_order_id),
    organizationId: checkout.organization_id,
  };
}

export async function getOrderForAdmin(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; orderId: string },
): Promise<AdminOrderDetailView> {
  const exists = await sql<{
    id: string;
    delivery_amount: string;
  }>`select id, delivery_amount::text from orders.orders where id = ${input.orderId} and organization_id = ${input.organizationId}`.execute(
    db,
  );
  if (!exists.rows[0]) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');

  const baseOrderPromise = orderView(db, input.orderId);

  const [
    baseOrder,
    notesQuery,
    tagsQuery,
    fulfillmentsQuery,
    deliveriesQuery,
    returnsQuery,
    refundsQuery,
    discountsQuery,
    cancellationQuery,
    cancellationRefundsQuery,
    timeline,
    verifications,
    riskSummaryQuery,
  ] = await Promise.all([
    baseOrderPromise,
    sql<{ id: string; author_actor_id: string; note_type: string; body: string; created_at: Date }>`
      select id, author_actor_id, note_type, body, created_at
      from orders.order_notes
      where order_id = ${input.orderId}
      order by created_at desc limit 20
    `.execute(db),
    sql<{ id: string; label: string; color: string | null; created_at: Date }>`
      select t.id, t.label, t.color, t.created_at
      from orders.order_tag_assignments a
      join orders.order_tags t on t.id = a.tag_id
      where a.organization_id = ${input.organizationId} and a.order_id = ${input.orderId}
      order by t.label asc
    `.execute(db),
    sql<{
      id: string;
      fulfillment_number: string;
      status: string;
      location_id: string;
      dispatched_at: Date | null;
      allocated_quantity: string;
    }>`
      select record.id, record.fulfillment_number, record.status, record.location_id,
        record.dispatched_at, coalesce(sum(line.quantity), 0)::text as allocated_quantity
      from fulfillment.fulfillments record
      left join fulfillment.fulfillment_lines line
        on line.organization_id = record.organization_id and line.fulfillment_id = record.id
      where record.organization_id = ${input.organizationId} and record.order_id = ${input.orderId}
      group by record.id
      order by record.created_at desc
    `.execute(db),
    sql<{
      id: string;
      delivery_number: string;
      delivery_method_code: OrderView['deliveryMethod'];
      operational_status: string;
      outcome_status: string | null;
      tracking_reference: string | null;
      handed_over_at: Date | null;
      delivered_at: Date | null;
      pickup_ready_at: Date | null;
      pickup_collected_by_name: string | null;
      pickup_collected_by_phone: string | null;
      pickup_handover_note: string | null;
    }>`
      select d.id, d.delivery_number, method.code as delivery_method_code,
        d.operational_status, d.outcome_status, d.tracking_reference,
        d.handed_over_at, d.delivered_at,
        d.pickup_ready_at, d.pickup_collected_by_name, d.pickup_collected_by_phone, d.pickup_handover_note
      from delivery.deliveries d
      join delivery.delivery_methods method on method.id = d.delivery_method_id
      where d.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
      order by d.created_at desc
    `.execute(db),
    sql<{
      id: string;
      return_number: string;
      case_status: string;
      case_type: string;
      created_at: Date;
    }>`
      select id, return_number, case_status, case_type, created_at
      from returns.return_cases
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
      order by created_at desc
    `.execute(db),
    sql<{
      id: string;
      amount: string;
      status: string;
      created_at: Date;
    }>`
      select id, amount::text, status, created_at
      from payments.refunds
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
      order by created_at desc
    `.execute(db),
    sql<{
      promotion_name_snapshot: string;
      coupon_code_snapshot: string | null;
      benefit_type_snapshot: string;
      benefit_value_snapshot: string;
      discount_amount: string;
    }>`
      select promotion_name_snapshot, coupon_code_snapshot, benefit_type_snapshot,
        benefit_value_snapshot::text, discount_amount::text
      from orders.order_discount_applications
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
      order by id
    `.execute(db),
    sql<{
      reason_code: string;
      reason_text: string | null;
      initiated_by: 'CUSTOMER' | 'MERCHANT' | 'SYSTEM' | null;
      created_at: Date;
    }>`
      select reason_code, reason_text, initiated_by, created_at
      from orders.order_cancellations
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
    `.execute(db),
    sql<{
      id: string;
      amount: string;
      status: string;
    }>`
      select refund.id, refund.amount::text, refund.status
      from orders.order_cancellation_refunds bridge
      join payments.refunds refund
        on refund.organization_id = bridge.organization_id and refund.id = bridge.refund_id
      where bridge.organization_id = ${input.organizationId}
        and bridge.order_id = ${input.orderId}
      order by refund.id
    `.execute(db),
    getOrderTimeline(db, {
      organizationId: input.organizationId,
      orderId: input.orderId,
    }),
    listOrderVerifications(db, {
      organizationId: input.organizationId,
      orderId: input.orderId,
    }),
    sql<{
      overall_risk_level: string;
      recommendation: string;
      signal_count: string;
    }>`
      select overall_risk_level, recommendation, coalesce(jsonb_array_length(signals), 0)::text as signal_count
      from orders.order_delivery_risk_evaluations
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
    `.execute(db),
  ]);

  const orderedQuantity = baseOrder.lines
    .filter((l) => l.status === 'ACTIVE')
    .reduce((sum, l) => sum + Number(l.quantity), 0);
  const allocatedQuantity = fulfillmentsQuery.rows
    .filter((f) => f.status !== 'CANCELLED')
    .reduce((sum, f) => sum + Number(f.allocated_quantity), 0);
  const openFulfillmentCount = fulfillmentsQuery.rows.filter(
    (f) => !['DISPATCHED', 'CANCELLED'].includes(f.status),
  ).length;

  let fulfillmentStatus: OrderFulfillmentStatus = 'UNFULFILLED';
  if (baseOrder.status === 'CANCELLED') fulfillmentStatus = 'CANCELLED';
  else if (allocatedQuantity === 0) fulfillmentStatus = 'UNFULFILLED';
  else if (allocatedQuantity < orderedQuantity) fulfillmentStatus = 'PARTIALLY_FULFILLED';
  else if (openFulfillmentCount > 0) fulfillmentStatus = 'IN_PROGRESS';
  else fulfillmentStatus = 'FULFILLED';

  const deliveries = deliveriesQuery.rows;
  let deliveryStatus: OrderDeliveryStatus = 'NOT_STARTED';
  if (baseOrder.status === 'CANCELLED') deliveryStatus = 'CANCELLED';
  else if (deliveries.length === 0) deliveryStatus = 'NOT_STARTED';
  else if (deliveries.some((d) => ['FAILED', 'LOST', 'DAMAGED'].includes(d.outcome_status ?? '')))
    deliveryStatus = 'FAILED';
  else if (deliveries.every((d) => d.outcome_status === 'DELIVERED')) deliveryStatus = 'DELIVERED';
  else if (deliveries.some((d) => d.outcome_status === 'DELIVERED'))
    deliveryStatus = 'PARTIALLY_DELIVERED';
  else if (
    deliveries.some((d) => ['BOOKED', 'HANDED_OVER', 'IN_TRANSIT'].includes(d.operational_status))
  )
    deliveryStatus = 'IN_TRANSIT';
  else if (deliveries.some((d) => d.operational_status === 'READY_FOR_PICKUP'))
    deliveryStatus = 'READY_FOR_PICKUP';
  else if (deliveries.every((d) => d.outcome_status === 'CANCELLED_BEFORE_HANDOVER'))
    deliveryStatus = 'CANCELLED';
  else deliveryStatus = 'PENDING';

  const hasDispatchedDeliveries = deliveries.some((d) =>
    ['HANDED_OVER', 'IN_TRANSIT', 'DELIVERED'].includes(d.operational_status),
  );
  const hasBookedOrDispatched = deliveries.some((d) =>
    ['BOOKING', 'BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
      d.operational_status,
    ),
  );
  const canConfirm = baseOrder.status === 'PENDING';
  const canHold = ['PENDING', 'CONFIRMED'].includes(baseOrder.status);
  const canResume = baseOrder.status === 'ON_HOLD';
  const canCancel =
    ['PENDING', 'CONFIRMED', 'ON_HOLD'].includes(baseOrder.status) && !hasDispatchedDeliveries;
  const canCancelLines =
    ['PENDING', 'CONFIRMED'].includes(baseOrder.status) &&
    baseOrder.paymentStatus === 'UNPAID' &&
    fulfillmentStatus === 'UNFULFILLED';
  const canEditAddress =
    baseOrder.deliveryMethod === 'HOME_DELIVERY' &&
    !['CANCELLED', 'COMPLETED'].includes(baseOrder.status) &&
    !hasDispatchedDeliveries;
  const canEditCustomerContact = !['CANCELLED', 'COMPLETED'].includes(baseOrder.status);
  const canAddNote = true;
  const canRecordVerification = ['PENDING', 'CONFIRMED', 'ON_HOLD'].includes(baseOrder.status);
  const canComplete =
    ['PENDING', 'CONFIRMED'].includes(baseOrder.status) &&
    (deliveryStatus === 'DELIVERED' || !['CANCELLED', 'COMPLETED'].includes(baseOrder.status));
  const canCreateFulfillment =
    ['PENDING', 'CONFIRMED'].includes(baseOrder.status) &&
    !['FULFILLED', 'CANCELLED'].includes(fulfillmentStatus);
  const canConvertToPickup =
    baseOrder.deliveryMethod === 'HOME_DELIVERY' &&
    ['PENDING', 'CONFIRMED', 'ON_HOLD'].includes(baseOrder.status) &&
    !hasBookedOrDispatched;
  const canConvertToHomeDelivery =
    baseOrder.deliveryMethod === 'CUSTOMER_PICKUP' &&
    ['PENDING', 'CONFIRMED', 'ON_HOLD'].includes(baseOrder.status) &&
    !hasDispatchedDeliveries;
  const canHandOverPickup =
    baseOrder.deliveryMethod === 'CUSTOMER_PICKUP' &&
    ['PENDING', 'CONFIRMED'].includes(baseOrder.status) &&
    deliveryStatus !== 'DELIVERED';

  const capabilities: OrderCapabilities = {
    canConfirm,
    canHold,
    canResume,
    canCancel,
    canCancelLines,
    canEditAddress,
    canEditCustomerContact,
    canAddNote,
    canRecordVerification,
    canComplete,
    canCreateFulfillment,
    canConvertToPickup,
    canConvertToHomeDelivery,
    canHandOverPickup,
  };

  const riskRow = riskSummaryQuery.rows[0];
  let riskSummary = riskRow
    ? {
        overallRiskLevel: riskRow.overall_risk_level,
        recommendation: riskRow.recommendation,
        signalCount: Number(riskRow.signal_count),
      }
    : null;

  if (!riskSummary) {
    try {
      const evaluation = await evaluateOrderDeliveryRisk(db, {
        organizationId: input.organizationId,
        orderId: input.orderId,
      });
      riskSummary = {
        overallRiskLevel: evaluation.overallRiskLevel,
        recommendation: evaluation.recommendation,
        signalCount: evaluation.signals.length,
      };
    } catch {
      // Best effort fallback
    }
  }

  return {
    ...baseOrder,
    fulfillmentStatus,
    deliveryStatus,
    deliveryAmount: exists.rows[0]!.delivery_amount,
    capabilities,
    tags: tagsQuery.rows.map((t) => ({
      id: t.id,
      label: t.label,
      color: t.color,
      createdAt: t.created_at.toISOString(),
    })),
    notes: notesQuery.rows.map((n) => ({
      id: n.id,
      authorActorId: n.author_actor_id,
      noteType: n.note_type,
      body: n.body,
      createdAt: n.created_at.toISOString(),
    })),
    verifications,
    riskSummary,
    timeline,
    fulfillments: fulfillmentsQuery.rows.map((f) => ({
      id: f.id,
      fulfillmentNumber: f.fulfillment_number,
      status: f.status,
      locationId: f.location_id,
      dispatchedAt: f.dispatched_at ? f.dispatched_at.toISOString() : null,
    })),
    deliveries: deliveries.map((d) => ({
      id: d.id,
      deliveryNumber: d.delivery_number,
      deliveryMethodCode: d.delivery_method_code,
      status: d.operational_status,
      outcomeStatus: d.outcome_status,
      trackingNumber: d.tracking_reference,
      dispatchedAt: d.handed_over_at ? d.handed_over_at.toISOString() : null,
      deliveredAt: d.delivered_at ? d.delivered_at.toISOString() : null,
      pickupReadyAt: d.pickup_ready_at ? d.pickup_ready_at.toISOString() : null,
      pickupCollectedByName: d.pickup_collected_by_name,
      pickupCollectedByPhone: d.pickup_collected_by_phone,
      pickupHandoverNote: d.pickup_handover_note,
    })),
    returnCases: returnsQuery.rows.map((r) => ({
      id: r.id,
      caseNumber: r.return_number,
      status: r.case_status,
      returnType: r.case_type,
      createdAt: r.created_at.toISOString(),
    })),
    refunds: refundsQuery.rows.map((r) => ({
      id: r.id,
      amount: r.amount,
      status: r.status,
      createdAt: r.created_at.toISOString(),
    })),
    discountApplications: discountsQuery.rows.map((d) => ({
      promotionName: d.promotion_name_snapshot,
      couponCode: d.coupon_code_snapshot,
      benefitType: d.benefit_type_snapshot,
      benefitValue: d.benefit_value_snapshot,
      discountAmount: d.discount_amount,
    })),
    cancellation: cancellationQuery.rows[0]
      ? {
          reasonCode: cancellationQuery.rows[0].reason_code,
          reasonText: cancellationQuery.rows[0].reason_text,
          initiatedBy: cancellationQuery.rows[0].initiated_by ?? 'MERCHANT',
          createdAt: cancellationQuery.rows[0].created_at.toISOString(),
          refundSettlement:
            cancellationRefundsQuery.rows.length === 0
              ? 'NOT_REQUIRED'
              : cancellationRefundsQuery.rows.every((r) => r.status === 'COMPLETED')
                ? 'REFUNDED'
                : cancellationRefundsQuery.rows.some((r) => r.status === 'COMPLETED')
                  ? 'PARTIALLY_REFUNDED'
                  : 'REFUND_PENDING',
          refundObligations: cancellationRefundsQuery.rows.map((r) => ({
            id: r.id,
            amount: r.amount,
            status: r.status,
          })),
        }
      : null,
  };
}

export async function listOrders(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filters?: OrderListFilters,
): Promise<{ data: readonly OrderListItem[]; pagination: PaginationMeta }> {
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters?.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  let customerIds: string[] | null = null;
  if (filters?.customerId) {
    const aliasResult = await sql<{ customer_id: string }>`
      select ${filters.customerId}::uuid as customer_id
      union all
      select alias_customer_id as customer_id
      from customers.customer_aliases
      where organization_id = ${organizationId}
        and (canonical_customer_id = ${filters.customerId}
          or alias_customer_id = ${filters.customerId})
    `.execute(db);
    customerIds = aliasResult.rows.map((r) => r.customer_id);
  }

  const searchTerm = filters?.q?.trim() ?? null;
  const normalizedReference = searchTerm ? normalizeDisplayReference(searchTerm) : '';
  let normalizedSearchPhone: string | null = null;
  if (searchTerm) {
    try {
      normalizedSearchPhone = normalizeCustomerPhone(searchTerm);
    } catch {
      normalizedSearchPhone = null;
    }
  }

  const result = await sql<{
    id: string;
    order_number: string;
    display_reference: string | null;
    source: string;
    sales_channel: OrderView['salesChannel'];
    delivery_method_code: OrderView['deliveryMethod'];
    pickup_location_name: string | null;
    order_status: string;
    payment_method: PaymentMethodCode;
    total_amount: string;
    delivery_amount: string;
    currency_code: string;
    display_name: string;
    customer_id: string | null;
    phone: string;
    normalized_phone: string;
    email: string | null;
    created_at: Date;
    payment_status: OrderPaymentStatus;
    fulfillment_status: OrderFulfillmentStatus;
    delivery_status: OrderDeliveryStatus;
    risk_level: string | null;
    total_count: string;
  }>`
    with projected as (
      select
        o.id, o.order_number, o.display_reference, o.source, o.sales_channel, o.delivery_method_code,
        pickup_loc.name as pickup_location_name,
        o.order_status, o.payment_method,
        o.total_amount::text, o.delivery_amount::text, o.currency_code,
        snap.display_name, snap.customer_id, snap.phone, snap.normalized_phone, snap.email,
        o.created_at,
        risk.overall_risk_level as risk_level,
        case
          when pay.refunded > 0 and pay.collected - pay.refunded <= 0 then 'REFUNDED'
          when pay.refunded > 0 then 'PARTIALLY_REFUNDED'
          when pay.collected >= o.total_amount and o.total_amount > 0 then 'PAID'
          when pay.collected > 0 then 'PARTIALLY_PAID'
          when pay.intent_status = 'CANCELLED' then 'CANCELLED'
          when pay.pending_attempt_count > 0 then 'PAYMENT_PENDING'
          when pay.intent_status = 'EXPIRED' then 'EXPIRED'
          else 'UNPAID'
        end as payment_status,
        case
          when o.order_status = 'CANCELLED' then 'CANCELLED'
          when fulfillment.allocated_quantity = 0 then 'UNFULFILLED'
          when fulfillment.allocated_quantity < lines.ordered_quantity then 'PARTIALLY_FULFILLED'
          when fulfillment.open_count > 0 then 'IN_PROGRESS'
          else 'FULFILLED'
        end as fulfillment_status,
        case
          when o.order_status = 'CANCELLED' then 'CANCELLED'
          when shipment.delivery_count = 0 then 'NOT_STARTED'
          when shipment.failed_count > 0 then 'FAILED'
          when shipment.delivered_count = shipment.delivery_count then 'DELIVERED'
          when shipment.delivered_count > 0 then 'PARTIALLY_DELIVERED'
          when shipment.in_transit_count > 0 then 'IN_TRANSIT'
          when shipment.pickup_ready_count > 0 then 'READY_FOR_PICKUP'
          when shipment.cancelled_count = shipment.delivery_count then 'CANCELLED'
          else 'PENDING'
        end as delivery_status
      from orders.orders o
      join orders.order_customer_snapshots snap
        on snap.organization_id = o.organization_id and snap.order_id = o.id
      left join warehouse.locations pickup_loc
        on pickup_loc.id = o.pickup_location_id and pickup_loc.organization_id = o.organization_id
      left join orders.order_delivery_risk_evaluations risk
        on risk.organization_id = o.organization_id and risk.order_id = o.id
      left join lateral (
        select
          (select intent.status from payments.payment_intents intent
            where intent.organization_id = o.organization_id and intent.order_id = o.id
            order by intent.created_at desc, intent.id desc limit 1) as intent_status,
          coalesce((select sum(allocation.amount)
            from payments.payment_allocations allocation
            join payments.payments payment
              on payment.organization_id = allocation.organization_id
              and payment.id = allocation.payment_id
            where allocation.organization_id = o.organization_id
              and allocation.order_id = o.id and payment.status = 'CONFIRMED'), 0) as collected,
          coalesce((select sum(refund.amount)
            from payments.refunds refund
            where refund.organization_id = o.organization_id
              and refund.order_id = o.id and refund.status = 'COMPLETED'), 0) as refunded,
          (select count(*) from payments.payment_attempts attempt
            join payments.payment_intents intent
              on intent.organization_id = attempt.organization_id
              and intent.id = attempt.payment_intent_id
            where intent.organization_id = o.organization_id and intent.order_id = o.id
              and attempt.status = 'PENDING_VERIFICATION') as pending_attempt_count
      ) pay on true
      left join lateral (
        select coalesce(sum(line.quantity), 0) as ordered_quantity
        from orders.order_lines line
        where line.organization_id = o.organization_id and line.order_id = o.id
          and line.line_status = 'ACTIVE'
      ) lines on true
      left join lateral (
        select
          coalesce(sum(line.quantity) filter (where record.status <> 'CANCELLED'), 0) as allocated_quantity,
          count(*) filter (where record.status not in ('DISPATCHED', 'CANCELLED')) as open_count
        from fulfillment.fulfillments record
        join fulfillment.fulfillment_lines line
          on line.organization_id = record.organization_id and line.fulfillment_id = record.id
        where record.organization_id = o.organization_id and record.order_id = o.id
      ) fulfillment on true
      left join lateral (
        select count(*) as delivery_count,
          count(*) filter (where delivery.outcome_status = 'DELIVERED') as delivered_count,
          count(*) filter (where delivery.outcome_status in ('FAILED', 'LOST', 'DAMAGED')) as failed_count,
          count(*) filter (where delivery.outcome_status = 'CANCELLED_BEFORE_HANDOVER') as cancelled_count,
          count(*) filter (where delivery.operational_status = 'READY_FOR_PICKUP') as pickup_ready_count,
          count(*) filter (where delivery.operational_status in ('BOOKED', 'HANDED_OVER', 'IN_TRANSIT')) as in_transit_count
        from delivery.deliveries delivery
        where delivery.organization_id = o.organization_id and delivery.order_id = o.id
      ) shipment on true
      where o.organization_id = ${organizationId}
    )
    select projected.*,
      count(*) over ()::text as total_count
    from projected
    where (${filters?.status ?? null}::text is null or order_status = ${filters?.status ?? null})
      and (${filters?.paymentStatus ?? null}::text is null or payment_status = ${filters?.paymentStatus ?? null})
      and (${filters?.fulfillmentStatus ?? null}::text is null or fulfillment_status = ${filters?.fulfillmentStatus ?? null})
      and (${filters?.deliveryStatus ?? null}::text is null or delivery_status = ${filters?.deliveryStatus ?? null})
      and (${filters?.paymentMethod ?? null}::text is null or payment_method = ${filters?.paymentMethod ?? null})
      and (${filters?.salesChannel ?? null}::text is null or sales_channel = ${filters?.salesChannel ?? null})
      and (${filters?.deliveryMethod ?? null}::text is null or delivery_method_code = ${filters?.deliveryMethod ?? null})
      and (${filters?.source ?? null}::text is null or source = ${filters?.source ?? null})
      and (${filters?.riskLevel ?? null}::text is null or risk_level = ${filters?.riskLevel ?? null})
      and (${filters?.from ?? null}::text is null or created_at >= (${filters?.from ?? null})::timestamptz)
      and (${filters?.to ?? null}::text is null or created_at <= (${filters?.to ?? null})::timestamptz)
      and (
        ${customerIds ?? null}::uuid[] is null
        or customer_id = any(${customerIds ?? null}::uuid[])
      )
      and (
        ${searchTerm ?? null}::text is null
        or order_number ilike ${searchTerm ? `${searchTerm}%` : ''}
        or (${normalizedReference.length >= 2 && /^[A-Z0-9]+$/.test(normalizedReference)} and replace(display_reference,'-','') like ${`${normalizedReference}%`})
        or lower(display_name) like ${searchTerm ? `%${searchTerm.toLocaleLowerCase()}%` : ''}
        or lower(coalesce(email, '')) like ${searchTerm ? `%${searchTerm.toLocaleLowerCase()}%` : ''}
        or normalized_phone = ${normalizedSearchPhone ?? ''}
      )
      and (
        ${filters?.tagId ?? null}::uuid is null
        or exists (
          select 1 from orders.order_tag_assignments ota
          where ota.organization_id = ${organizationId} and ota.order_id = projected.id and ota.tag_id = ${filters?.tagId ?? null}::uuid
        )
      )
    order by created_at desc, id desc
    limit ${pageSize} offset ${offset}
  `.execute(db);

  const totalItems = Number(result.rows[0]?.total_count ?? 0);

  const orderIds = result.rows.map((r) => r.id);
  const tagsByOrderId = new Map<
    string,
    { id: string; label: string; color: string | null; createdAt: string }[]
  >();
  if (orderIds.length > 0) {
    const tagAssignments = await sql<{
      order_id: string;
      id: string;
      label: string;
      color: string | null;
      created_at: Date;
    }>`
      select a.order_id, t.id, t.label, t.color, t.created_at
      from orders.order_tag_assignments a
      join orders.order_tags t on t.id = a.tag_id
      where a.organization_id = ${organizationId}
        and a.order_id = any(${orderIds}::uuid[])
      order by t.label asc
    `.execute(db);
    for (const row of tagAssignments.rows) {
      const list = tagsByOrderId.get(row.order_id) ?? [];
      list.push({
        id: row.id,
        label: row.label,
        color: row.color,
        createdAt: row.created_at.toISOString(),
      });
      tagsByOrderId.set(row.order_id, list);
    }
  }

  const data: OrderListItem[] = result.rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    displayReference: row.display_reference,
    source: row.source,
    salesChannel: row.sales_channel,
    deliveryMethod: row.delivery_method_code,
    pickupLocationName: row.pickup_location_name,
    status: row.order_status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    fulfillmentStatus: row.fulfillment_status,
    deliveryStatus: row.delivery_status,
    total: row.total_amount,
    deliveryAmount: row.delivery_amount,
    currency: row.currency_code,
    customerName: row.display_name,
    customerId: row.customer_id ?? null,
    customerPhone: row.phone,
    customerEmail: row.email,
    tags: tagsByOrderId.get(row.id) ?? [],
    riskLevel: row.risk_level ?? null,
    createdAt: row.created_at.toISOString(),
  }));

  return {
    data,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: totalItems === 0 ? 1 : Math.ceil(totalItems / pageSize),
    },
  };
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

function digitsToAscii(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String(BENGALI_DIGITS.indexOf(digit)));
}

function safePublicTrackingUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

function trackingPhoneCandidates(rawPhone: string): {
  readonly normalizedPhone: string | null;
  readonly compactCandidates: readonly string[];
} {
  const ascii = digitsToAscii(rawPhone).trim();
  const compact = ascii.replace(/[^0-9+]/g, '');
  const candidates = new Set<string>();
  if (compact) candidates.add(compact);
  let normalizedPhone: string | null = null;
  try {
    normalizedPhone = normalizeCustomerPhone(ascii);
    candidates.add(normalizedPhone);
    if (normalizedPhone.startsWith('+880')) {
      candidates.add(normalizedPhone.slice(1));
      candidates.add(`0${normalizedPhone.slice(4)}`);
    }
  } catch {
    const digitsOnly = compact.replace(/\+/g, '');
    if (digitsOnly) candidates.add(digitsOnly);
  }
  return { normalizedPhone, compactCandidates: [...candidates] };
}

const DELIVERY_EVENT_TITLES: Record<string, string> = {
  CREATED: 'Shipment created',
  READY: 'Parcel prepared for dispatch',
  READY_FOR_PICKUP: 'Ready for customer pickup',
  PICKED_UP: 'Picked up by customer',
  BOOKING: 'Courier booking started',
  BOOKED: 'Courier booked',
  HANDED_OVER: 'Handed over to courier',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Parcel delivered',
  FAILED: 'Delivery attempt unsuccessful',
  CANCELLED: 'Shipment cancelled',
  RTO_INITIATED: 'Return to Maevelle initiated',
  RETURNING: 'Returning to Maevelle',
  RETURNED_TO_ORIGIN: 'Returned to Maevelle',
  LOST: 'Shipment issue recorded',
  DAMAGED: 'Shipment issue recorded',
};

const DELIVERY_ATTEMPT_LABELS: Record<string, string> = {
  DELIVERED: 'Delivered successfully',
  CUSTOMER_UNAVAILABLE: 'Recipient unavailable',
  CUSTOMER_REFUSED: 'Delivery refused',
  ADDRESS_NOT_FOUND: 'Address could not be located',
  RESCHEDULE_REQUESTED: 'Delivery reschedule requested',
  PHONE_UNREACHABLE: 'Recipient phone unreachable',
  PROVIDER_FAILURE: 'Courier delivery issue',
  OTHER_FAILED: 'Delivery attempt unsuccessful',
};

function labelFromEventCode(code: string): string {
  const mapped = DELIVERY_EVENT_TITLES[code];
  if (mapped) return mapped;
  return code
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function buildPublicTrackingTimeline(input: {
  orderNumber: string;
  orderStatus: OrderView['status'];
  createdAt: Date;
  confirmedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  shipments: readonly PublicOrderTrackingShipmentView[];
}): readonly PublicOrderTrackingTimelineStepView[] {
  const steps: PublicOrderTrackingTimelineStepView[] = [
    {
      key: `order-placed-${input.orderNumber}`,
      category: 'ORDER',
      status: 'PLACED',
      title: 'Order placed',
      description: `Order #${input.orderNumber} was received.`,
      occurredAt: input.createdAt.toISOString(),
    },
  ];
  if (input.confirmedAt) {
    steps.push({
      key: `order-confirmed-${input.orderNumber}`,
      category: 'ORDER',
      status: 'CONFIRMED',
      title: 'Order confirmed',
      description: 'Confirmed and queued for preparation.',
      occurredAt: input.confirmedAt.toISOString(),
    });
  }
  for (const shipment of input.shipments) {
    const carrierSuffix = shipment.carrierName ? ` via ${shipment.carrierName}` : '';
    const refSuffix = shipment.trackingReference ? ` (${shipment.trackingReference})` : '';
    const seenEventStatuses = new Set<string>();
    for (const event of shipment.events) {
      const code = event.normalizedStatus || event.eventType;
      // Skip purely internal/duplicate booking noise in favor of concise shopper milestones.
      if (
        ['COD_INSTRUCTION_CREATED', 'CHARGE_RECORDED', 'CLAIM_OPENED'].includes(event.eventType)
      ) {
        continue;
      }
      seenEventStatuses.add(code);
      const description =
        code === 'HANDED_OVER' && (shipment.carrierName || shipment.trackingReference)
          ? `Parcel ${shipment.deliveryNumber} dispatched${carrierSuffix}${refSuffix}.`
          : `Parcel ${shipment.deliveryNumber}`;
      steps.push({
        key: `shipment-${shipment.deliveryNumber}-event-${code}-${event.occurredAt}`,
        category: 'DELIVERY',
        status: code,
        title: labelFromEventCode(code),
        description,
        occurredAt: event.occurredAt,
      });
    }
    if (shipment.handedOverAt && !seenEventStatuses.has('HANDED_OVER')) {
      steps.push({
        key: `shipment-${shipment.deliveryNumber}-handed-over`,
        category: 'DELIVERY',
        status: 'HANDED_OVER',
        title: 'Handed over to courier',
        description: `Parcel ${shipment.deliveryNumber} dispatched${carrierSuffix}${refSuffix}.`,
        occurredAt: shipment.handedOverAt,
      });
    }
    for (const attempt of shipment.attempts) {
      if (attempt.outcome === 'DELIVERED') continue;
      steps.push({
        key: `shipment-${shipment.deliveryNumber}-attempt-${attempt.attemptNumber}`,
        category: 'DELIVERY',
        status: attempt.outcome,
        title: `Delivery attempt #${attempt.attemptNumber}`,
        description:
          DELIVERY_ATTEMPT_LABELS[attempt.outcome] ?? 'Delivery attempt could not be completed.',
        occurredAt: attempt.attemptedAt,
      });
    }
    if (shipment.deliveredAt && !seenEventStatuses.has('DELIVERED')) {
      steps.push({
        key: `shipment-${shipment.deliveryNumber}-delivered`,
        category: 'DELIVERY',
        status: 'DELIVERED',
        title: 'Parcel delivered',
        description: `Parcel ${shipment.deliveryNumber} was delivered.`,
        occurredAt: shipment.deliveredAt,
      });
    }
  }
  if (input.completedAt) {
    steps.push({
      key: `order-completed-${input.orderNumber}`,
      category: 'ORDER',
      status: 'COMPLETED',
      title: 'Order completed',
      description: 'Order fulfillment and handover are complete.',
      occurredAt: input.completedAt.toISOString(),
    });
  }
  if (input.cancelledAt) {
    steps.push({
      key: `order-cancelled-${input.orderNumber}`,
      category: 'ORDER',
      status: 'CANCELLED',
      title: 'Order cancelled',
      description: 'This order was cancelled.',
      occurredAt: input.cancelledAt.toISOString(),
    });
  }
  return steps.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

export async function getOrderPublicTracking(
  db: Kysely<DatabaseSchema>,
  input: { organizationId?: string; orderNumber: string; phone: string },
): Promise<PublicOrderTrackingView> {
  const cleanOrderNumber = input.orderNumber.trim().replace(/^#/, '');
  const referenceCandidate = parseOrderDisplayReference(cleanOrderNumber);
  const { normalizedPhone, compactCandidates } = trackingPhoneCandidates(input.phone);
  if (!cleanOrderNumber || compactCandidates.length === 0) {
    throw new OrderDomainError(
      'NOT_FOUND',
      'We could not find an order matching that order number and phone number.',
    );
  }

  const orgFilter = input.organizationId
    ? sql`and o.organization_id = ${input.organizationId}::uuid`
    : sql``;
  const phoneFilter = normalizedPhone
    ? sql`(
        snap.normalized_phone = ${normalizedPhone}
        or regexp_replace(coalesce(addr.phone, ''), '[^0-9+]', '', 'g') = any(${compactCandidates}::text[])
        or regexp_replace(coalesce(snap.phone, ''), '[^0-9+]', '', 'g') = any(${compactCandidates}::text[])
      )`
    : sql`(
        regexp_replace(coalesce(addr.phone, ''), '[^0-9+]', '', 'g') = any(${compactCandidates}::text[])
        or regexp_replace(coalesce(snap.phone, ''), '[^0-9+]', '', 'g') = any(${compactCandidates}::text[])
      )`;

  const orderResult = await sql<{
    id: string;
    organization_id: string;
    order_number: string;
    display_reference: string | null;
    order_status: OrderView['status'];
    payment_method: PaymentMethodCode;
    currency_code: string;
    subtotal_amount: string;
    discount_amount: string;
    delivery_amount: string;
    tax_amount: string;
    payment_fee_amount: string;
    rounding_adjustment: string;
    total_amount: string;
    created_at: Date;
    confirmed_at: Date | null;
    completed_at: Date | null;
    cancelled_at: Date | null;
    delivery_method_code: OrderDeliveryMethodCode;
    pickup_location_name: string | null;
    area: string | null;
    city: string | null;
    district: string | null;
    country_code: string | null;
  }>`
    select o.id, o.organization_id, o.order_number, o.display_reference, o.order_status, o.payment_method,
      o.currency_code, o.subtotal_amount::text, o.discount_amount::text, o.delivery_amount::text,
      o.tax_amount::text, o.payment_fee_amount::text, o.rounding_adjustment::text,
      o.total_amount::text, o.created_at, o.confirmed_at, o.completed_at, o.cancelled_at,
      o.delivery_method_code, loc.name as pickup_location_name,
      addr.area, addr.city, addr.district, addr.country_code
    from orders.orders o
    join orders.order_customer_snapshots snap
      on snap.organization_id = o.organization_id and snap.order_id = o.id
    left join orders.order_addresses addr
      on addr.organization_id = o.organization_id and addr.order_id = o.id and addr.address_type = 'DELIVERY'
    left join warehouse.locations loc
      on loc.organization_id = o.organization_id and loc.id = o.pickup_location_id
    where (lower(o.order_number) = lower(${cleanOrderNumber})
      or (${referenceCandidate}::text is not null and o.display_reference = ${referenceCandidate}))
      ${orgFilter}
      and ${phoneFilter}
    limit 2
  `.execute(db);
  const row = orderResult.rows[0];
  if (!row || orderResult.rows.length !== 1) {
    throw new OrderDomainError(
      'NOT_FOUND',
      'We could not find an order matching that order number and phone number.',
    );
  }

  const [lines, payment, fulfillmentAndDelivery, deliveriesResult] = await Promise.all([
    sql<{
      id: string;
      sku_snapshot: string;
      product_title_snapshot: string;
      variant_title_snapshot: string | null;
      image_url_snapshot: string | null;
      quantity: string;
      unit_price: string;
      net_amount: string;
      line_status: 'ACTIVE' | 'CANCELLED';
      cancelled_at: Date | null;
      option_snapshot: readonly { name: string; value: string }[];
    }>`
      select id::text, sku_snapshot, product_title_snapshot, variant_title_snapshot, image_url_snapshot,
        quantity::text, unit_price::text, net_amount::text, line_status, cancelled_at, option_snapshot
      from orders.order_lines
      where organization_id = ${row.organization_id} and order_id = ${row.id}
      order by id
    `.execute(db),
    getOrderPaymentSummary(db, {
      organizationId: row.organization_id,
      orderId: row.id,
      paymentMethod: row.payment_method,
      expectedAmount: row.total_amount,
    }),
    sql<{
      fulfillment_status: OrderFulfillmentStatus;
      delivery_status: OrderDeliveryStatus;
    }>`
      select
        case
          when o.order_status = 'CANCELLED' then 'CANCELLED'
          when fulfillment.allocated_quantity = 0 then 'UNFULFILLED'
          when fulfillment.allocated_quantity < lines.ordered_quantity then 'PARTIALLY_FULFILLED'
          when fulfillment.open_count > 0 then 'IN_PROGRESS'
          else 'FULFILLED'
        end as fulfillment_status,
        case
          when o.order_status = 'CANCELLED' then 'CANCELLED'
          when shipment.delivery_count = 0 then 'NOT_STARTED'
          when shipment.failed_count > 0 then 'FAILED'
          when shipment.delivered_count = shipment.delivery_count then 'DELIVERED'
          when shipment.delivered_count > 0 then 'PARTIALLY_DELIVERED'
          when shipment.in_transit_count > 0 then 'IN_TRANSIT'
          when shipment.cancelled_count = shipment.delivery_count then 'CANCELLED'
          else 'PENDING'
        end as delivery_status
      from orders.orders o
      left join lateral (
        select coalesce(sum(line.quantity), 0) as ordered_quantity
        from orders.order_lines line
        where line.organization_id = o.organization_id and line.order_id = o.id
          and line.line_status = 'ACTIVE'
      ) lines on true
      left join lateral (
        select
          coalesce(sum(line.quantity) filter (where record.status <> 'CANCELLED'), 0) as allocated_quantity,
          count(*) filter (where record.status not in ('DISPATCHED', 'CANCELLED')) as open_count
        from fulfillment.fulfillments record
        join fulfillment.fulfillment_lines line
          on line.organization_id = record.organization_id and line.fulfillment_id = record.id
        where record.organization_id = o.organization_id and record.order_id = o.id
      ) fulfillment on true
      left join lateral (
        select count(*) as delivery_count,
          count(*) filter (where delivery.outcome_status = 'DELIVERED') as delivered_count,
          count(*) filter (where delivery.outcome_status in ('FAILED', 'LOST', 'DAMAGED')) as failed_count,
          count(*) filter (where delivery.outcome_status = 'CANCELLED_BEFORE_HANDOVER') as cancelled_count,
          count(*) filter (where delivery.operational_status in ('BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY')) as in_transit_count
        from delivery.deliveries delivery
        where delivery.organization_id = o.organization_id and delivery.order_id = o.id
      ) shipment on true
      where o.id = ${row.id}
    `.execute(db),
    sql<{
      id: string;
      delivery_number: string;
      operational_status: string;
      outcome_status: string;
      manual_carrier_name: string | null;
      booking_provider_code: string | null;
      tracking_reference: string | null;
      booking_tracking_number: string | null;
      booking_tracking_url: string | null;
      handed_over_at: Date | null;
      estimated_delivery_at: Date | null;
      delivered_at: Date | null;
      failed_at: Date | null;
      last_tracking_event_at: Date | null;
      items: PublicOrderTrackingShipmentView['items'];
      events: {
        eventType: string;
        normalizedStatus: string | null;
        source: 'MANUAL' | 'SYSTEM' | 'PROVIDER';
        occurredAt: string;
      }[];
      attempts: PublicOrderTrackingShipmentView['attempts'];
    }>`
      select
        d.id::text,
        d.delivery_number,
        d.operational_status,
        d.outcome_status,
        d.manual_carrier_name,
        booking.provider_code as booking_provider_code,
        d.tracking_reference,
        booking.tracking_number as booking_tracking_number,
        booking.tracking_url as booking_tracking_url,
        d.handed_over_at,
        d.estimated_delivery_at,
        d.delivered_at,
        d.failed_at,
        d.last_tracking_event_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'productTitle', ol.product_title_snapshot,
            'variantTitle', ol.variant_title_snapshot,
            'sku', ol.sku_snapshot,
            'quantity', dl.quantity::text,
            'deliveredQuantity', dl.delivered_quantity::text
          ) order by dl.id)
          from delivery.delivery_lines dl
          join orders.order_lines ol
            on ol.organization_id = dl.organization_id and ol.id = dl.order_line_id
          where dl.organization_id = d.organization_id and dl.delivery_id = d.id
        ), '[]'::jsonb) as items,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'eventType', e.event_type,
            'normalizedStatus', e.normalized_status,
            'source', e.source,
            'occurredAt', to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ) order by e.occurred_at asc, e.id asc)
          from delivery.delivery_events e
          where e.organization_id = d.organization_id and e.delivery_id = d.id
        ), '[]'::jsonb) as events,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'attemptNumber', a.attempt_number,
            'attemptedAt', to_char(a.attempted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'outcome', a.outcome,
            'nextAttemptAt', case
              when a.next_attempt_at is not null
              then to_char(a.next_attempt_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              else null
            end
          ) order by a.attempt_number asc)
          from delivery.delivery_attempts a
          where a.organization_id = d.organization_id and a.delivery_id = d.id
        ), '[]'::jsonb) as attempts
      from delivery.deliveries d
      left join lateral (
        select b.provider_code, b.tracking_number, b.tracking_url
        from delivery.courier_bookings b
        where b.organization_id = d.organization_id and b.delivery_id = d.id and b.status = 'BOOKED'
        order by b.booking_sequence desc
        limit 1
      ) booking on true
      where d.organization_id = ${row.organization_id} and d.order_id = ${row.id}
      order by d.created_at asc, d.id asc
    `.execute(db),
  ]);

  const fAndD = fulfillmentAndDelivery.rows[0];
  const shipments: PublicOrderTrackingShipmentView[] = deliveriesResult.rows.map((d) => {
    const providerCarrier =
      d.booking_provider_code && d.booking_provider_code !== 'MANUAL'
        ? d.booking_provider_code
        : null;
    return {
      deliveryNumber: d.delivery_number,
      operationalStatus: d.operational_status,
      outcomeStatus: d.outcome_status,
      carrierName: d.manual_carrier_name?.trim() || providerCarrier,
      trackingReference: d.booking_tracking_number || d.tracking_reference,
      trackingUrl: safePublicTrackingUrl(d.booking_tracking_url),
      handedOverAt: d.handed_over_at?.toISOString() ?? null,
      estimatedDeliveryAt: d.estimated_delivery_at?.toISOString() ?? null,
      deliveredAt: d.delivered_at?.toISOString() ?? null,
      failedAt: d.failed_at?.toISOString() ?? null,
      lastTrackingEventAt: d.last_tracking_event_at?.toISOString() ?? null,
      items: d.items ?? [],
      events: d.events ?? [],
      attempts: d.attempts ?? [],
    };
  });

  const primaryShipment =
    [...shipments].reverse().find((s) => s.operationalStatus !== 'CANCELLED') ??
    shipments.at(-1) ??
    null;

  const timeline = buildPublicTrackingTimeline({
    orderNumber: row.order_number,
    orderStatus: row.order_status,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    shipments,
  });

  return {
    displayReference: row.display_reference,
    orderNumber: row.order_number,
    status: row.order_status,
    paymentStatus: payment.status,
    paymentMethod: row.payment_method,
    settlementStatus: payment.settlementStatus,
    fulfillmentStatus: fAndD?.fulfillment_status ?? 'UNFULFILLED',
    deliveryStatus: fAndD?.delivery_status ?? 'NOT_STARTED',
    deliveryMethod: row.delivery_method_code,
    pickupLocationName: row.pickup_location_name,
    delivery:
      primaryShipment &&
      (primaryShipment.trackingReference ||
        primaryShipment.carrierName ||
        primaryShipment.estimatedDeliveryAt ||
        primaryShipment.deliveredAt)
        ? {
            carrierName: primaryShipment.carrierName,
            trackingReference: primaryShipment.trackingReference,
            trackingUrl: primaryShipment.trackingUrl,
            estimatedDeliveryAt: primaryShipment.estimatedDeliveryAt,
            deliveredAt: primaryShipment.deliveredAt,
          }
        : null,
    shipments,
    timeline,
    destination: {
      city: row.city,
      area: row.area,
      district: row.district,
      countryCode: row.country_code ?? 'BD',
    },
    lines: lines.rows.map((l) => ({
      productTitle: l.product_title_snapshot,
      variantTitle: l.variant_title_snapshot,
      sku: l.sku_snapshot,
      quantity: l.quantity,
      imageUrl: l.image_url_snapshot,
      unitPrice: l.unit_price,
      net: l.net_amount,
      lineStatus: l.line_status,
      cancelledAt: l.cancelled_at?.toISOString() ?? null,
      options: l.option_snapshot,
    })),
    merchandiseGross: row.subtotal_amount,
    discountTotal: row.discount_amount,
    deliveryAmount: row.delivery_amount,
    taxAmount: row.tax_amount,
    paymentFeeAmount: row.payment_fee_amount,
    roundingAdjustment: row.rounding_adjustment,
    total: row.total_amount,
    amountPaid: payment.collected,
    outstandingAmount: row.order_status === 'CANCELLED' ? '0' : payment.outstanding,
    currency: row.currency_code,
    createdAt: row.created_at.toISOString(),
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    completedAt: row.completed_at?.toISOString() ?? null,
    cancelledAt: row.cancelled_at?.toISOString() ?? null,
  };
}
