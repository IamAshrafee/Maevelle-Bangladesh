import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../../index.js';
import { evaluateOrderDeliveryRisk } from '../risk.js';
import {
  DELIVERY_FAILED_OUTCOME_STATUSES,
  DELIVERY_IN_TRANSIT_OPERATIONAL_STATUSES,
  DELIVERY_RTO_OPERATIONAL_STATUSES,
} from '../status-sql.js';
import { getOrderTimeline } from '../timeline.js';
import {
  OrderDomainError,
  type AdminOrderDetailView,
  type OrderCapabilities,
  type OrderDeliveryStatus,
  type OrderFulfillmentStatus,
  type OrderView,
} from '../types.js';
import { listOrderVerifications } from '../verifications.js';
import { orderView } from './view.js';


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
  else if (
    deliveries.some(
      (d) =>
        (DELIVERY_FAILED_OUTCOME_STATUSES as readonly string[]).includes(d.outcome_status ?? '') ||
        (DELIVERY_RTO_OPERATIONAL_STATUSES as readonly string[]).includes(d.operational_status),
    )
  )
    deliveryStatus = 'FAILED';
  else if (deliveries.every((d) => d.outcome_status === 'DELIVERED')) deliveryStatus = 'DELIVERED';
  else if (deliveries.some((d) => d.outcome_status === 'DELIVERED'))
    deliveryStatus = 'PARTIALLY_DELIVERED';
  else if (
    deliveries.some(
      (d) =>
        (d.outcome_status ?? 'PENDING') === 'PENDING' &&
        (DELIVERY_IN_TRANSIT_OPERATIONAL_STATUSES as readonly string[]).includes(
          d.operational_status,
        ),
    )
  )
    deliveryStatus = 'IN_TRANSIT';
  else if (
    deliveries.some(
      (d) =>
        (d.outcome_status ?? 'PENDING') === 'PENDING' &&
        d.operational_status === 'READY_FOR_PICKUP',
    )
  )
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
  const canComplete = baseOrder.status === 'CONFIRMED';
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

