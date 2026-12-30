import { sql, type Kysely } from 'kysely';

import type {
  OrderWorkspaceDelivery,
  OrderWorkspaceDeliveryMethod,
  OrderWorkspaceDeliveryStatus,
  OrderWorkspaceFulfillment,
  OrderWorkspaceFulfillmentStatus,
  OrderWorkspaceReturnCase,
  OrderWorkspaceStatus,
} from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';

export interface OrderLogisticsResult {
  readonly fulfillmentStatus: OrderWorkspaceFulfillmentStatus;
  readonly deliveryStatus: OrderWorkspaceDeliveryStatus;
  readonly fulfillments: readonly OrderWorkspaceFulfillment[];
  readonly deliveries: readonly OrderWorkspaceDelivery[];
  readonly returnCases: readonly OrderWorkspaceReturnCase[];
  readonly hasDispatchedDeliveries: boolean;
  readonly hasBookedOrDispatchedDeliveries: boolean;
  readonly hasDeliveredOrPickedUp: boolean;
  readonly hasUnbookedDelivery: boolean;
  readonly firstFulfilledAt: string | null;
  readonly firstDispatchedAt: string | null;
  readonly deliveredAt: string | null;
}

export async function fetchOrderLogisticsData(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
) {
  const [fulfillmentsRes, fulfillmentLinesRes, deliveriesRes, bookingsRes, attemptsRes, exceptionsRes, claimsRes, returnsRes] =
    await Promise.all([
      sql<{
        id: string;
        fulfillment_number: string;
        status: string;
        location_id: string;
        location_name: string;
        allocated_quantity: string;
        dispatched_at: Date | null;
        created_at: Date;
      }>`
        select
          f.id, f.fulfillment_number, f.status, f.location_id::text,
          loc.name as location_name,
          coalesce(sum(fl.quantity), 0)::text as allocated_quantity,
          f.dispatched_at, f.created_at
        from fulfillment.fulfillments f
        join warehouse.locations loc
          on loc.organization_id = f.organization_id and loc.id = f.location_id
        left join fulfillment.fulfillment_lines fl
          on fl.organization_id = f.organization_id and fl.fulfillment_id = f.id
        where f.organization_id = ${input.organizationId} and f.order_id = ${input.orderId}
        group by f.id, loc.name
        order by f.created_at desc
      `.execute(db),
      sql<{
        fulfillment_id: string;
        order_line_id: string;
        sku_snapshot: string;
        product_title_snapshot: string;
        quantity: string;
      }>`
        select fl.fulfillment_id, fl.order_line_id, ol.sku_snapshot, ol.product_title_snapshot, fl.quantity::text
        from fulfillment.fulfillment_lines fl
        join fulfillment.fulfillments f
          on f.organization_id = fl.organization_id and f.id = fl.fulfillment_id
        join orders.order_lines ol
          on ol.organization_id = fl.organization_id and ol.id = fl.order_line_id
        where f.organization_id = ${input.organizationId} and f.order_id = ${input.orderId}
      `.execute(db),
      sql<{
        id: string;
        delivery_number: string;
        fulfillment_id: string | null;
        delivery_method_code: OrderWorkspaceDeliveryMethod;
        operational_status: string;
        outcome_status: string | null;
        manual_carrier_name: string | null;
        tracking_reference: string | null;
        cod_required: boolean;
        cod_expected_amount: string;
        ready_at: Date | null;
        handed_over_at: Date | null;
        estimated_delivery_at: Date | null;
        delivered_at: Date | null;
        failed_at: Date | null;
        pickup_ready_at: Date | null;
        pickup_collected_by_name: string | null;
        pickup_collected_by_phone: string | null;
        pickup_handover_note: string | null;
        created_at: Date;
        version: string;
      }>`
        select
          d.id, d.delivery_number, d.fulfillment_id::text,
          dm.code as delivery_method_code, d.operational_status, d.outcome_status,
          d.manual_carrier_name, d.tracking_reference, d.cod_required,
          d.cod_expected_amount::text, d.ready_at, d.handed_over_at,
          d.estimated_delivery_at, d.delivered_at, d.failed_at,
          d.pickup_ready_at, d.pickup_collected_by_name,
          d.pickup_collected_by_phone, d.pickup_handover_note,
          d.created_at, d.version::text
        from delivery.deliveries d
        join delivery.delivery_methods dm
          on dm.organization_id = d.organization_id and dm.id = d.delivery_method_id
        where d.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
        order by d.created_at desc
      `.execute(db),
      sql<{
        id: string;
        delivery_id: string;
        provider_code: string;
        status: string;
        tracking_number: string | null;
        tracking_url: string | null;
        external_consignment_id: string | null;
        provider_status_raw: string | null;
        requested_cod_amount: string | null;
        provider_confirmed_cod_amount: string | null;
        last_error_message: string | null;
        booked_at: Date | null;
        version: string;
      }>`
        select
          cb.id, cb.delivery_id, cb.provider_code, cb.status,
          cb.tracking_number, cb.tracking_url, cb.external_consignment_id,
          cb.provider_status_raw, cb.requested_cod_amount::text,
          cb.provider_confirmed_cod_amount::text, cb.last_error_message,
          cb.booked_at, cb.version::text
        from delivery.courier_bookings cb
        join delivery.deliveries d
          on d.organization_id = cb.organization_id and d.id = cb.delivery_id
        where d.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
        order by cb.booking_sequence desc, cb.created_at desc
      `.execute(db),
      sql<{
        id: string;
        delivery_id: string;
        attempt_number: number;
        attempted_at: Date;
        outcome: string;
        reason_code: string | null;
        notes: string | null;
        next_attempt_at: Date | null;
      }>`
        select da.id, da.delivery_id, da.attempt_number, da.attempted_at, da.outcome,
               da.reason_code, da.notes, da.next_attempt_at
        from delivery.delivery_attempts da
        join delivery.deliveries d
          on d.organization_id = da.organization_id and d.id = da.delivery_id
        where d.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
        order by da.attempt_number desc
      `.execute(db),
      sql<{
        id: string;
        delivery_id: string;
        exception_type: string;
        severity: string;
        summary: string;
        created_at: Date;
      }>`
        select de.id, de.delivery_id, de.exception_type, de.severity, de.summary, de.created_at
        from delivery.delivery_exceptions de
        join delivery.deliveries d
          on d.organization_id = de.organization_id and d.id = de.delivery_id
        where d.organization_id = ${input.organizationId}
          and d.order_id = ${input.orderId}
          and de.status <> 'RESOLVED'
        order by de.created_at desc
      `.execute(db),
      sql<{
        id: string;
        delivery_id: string;
        claim_number: string;
        status: string;
        claimed_amount: string;
        approved_amount: string | null;
      }>`
        select dc.id, dc.delivery_id, dc.claim_number, dc.status,
               dc.claimed_amount::text, dc.approved_amount::text
        from delivery.delivery_claims dc
        join delivery.deliveries d
          on d.organization_id = dc.organization_id and d.id = dc.delivery_id
        where d.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
        order by dc.created_at desc
      `.execute(db),
      sql<{
        id: string;
        return_number: string;
        case_type: string;
        case_status: string;
        authorization_status: string | null;
        transport_status: string | null;
        receipt_status: string | null;
        inspection_status: string | null;
        commercial_resolution_status: string | null;
        reason_code: string | null;
        reason_text: string | null;
        linked_refund_count: string;
        created_at: Date;
      }>`
        select
          rc.id, rc.return_number, rc.case_type, rc.case_status,
          rc.authorization_status, rc.transport_status, rc.receipt_status,
          rc.inspection_status, rc.commercial_resolution_status,
          rc.reason_code, rc.reason_text,
          (select count(*)::text from returns.return_refund_links rrl
           where rrl.organization_id = rc.organization_id and rrl.return_case_id = rc.id) as linked_refund_count,
          rc.created_at
        from returns.return_cases rc
        where rc.organization_id = ${input.organizationId} and rc.order_id = ${input.orderId}
        order by rc.created_at desc
      `.execute(db),
    ]);

  return {
    fulfillmentsRes,
    fulfillmentLinesRes,
    deliveriesRes,
    bookingsRes,
    attemptsRes,
    exceptionsRes,
    claimsRes,
    returnsRes,
  };
}

export function computeOrderLogistics(
  raw: Awaited<ReturnType<typeof fetchOrderLogisticsData>>,
  input: {
    readonly orderStatus: OrderWorkspaceStatus;
    readonly orderedQuantity: number;
  },
): OrderLogisticsResult {
  const {
    fulfillmentsRes,
    fulfillmentLinesRes,
    deliveriesRes,
    bookingsRes,
    attemptsRes,
    exceptionsRes,
    claimsRes,
    returnsRes,
  } = raw;

  const fLinesByFulfillment = new Map<string, { orderLineId: string; sku: string; productTitle: string; quantity: string }[]>();
  for (const line of fulfillmentLinesRes.rows) {
    const list = fLinesByFulfillment.get(line.fulfillment_id) ?? [];
    list.push({
      orderLineId: line.order_line_id,
      sku: line.sku_snapshot,
      productTitle: line.product_title_snapshot,
      quantity: line.quantity,
    });
    fLinesByFulfillment.set(line.fulfillment_id, list);
  }

  const fulfillments: OrderWorkspaceFulfillment[] = fulfillmentsRes.rows.map((f) => ({
    id: f.id,
    fulfillmentNumber: f.fulfillment_number,
    status: f.status,
    locationId: f.location_id,
    locationName: f.location_name,
    allocatedQuantity: f.allocated_quantity,
    dispatchedAt: f.dispatched_at ? f.dispatched_at.toISOString() : null,
    createdAt: f.created_at.toISOString(),
    lines: fLinesByFulfillment.get(f.id) ?? [],
  }));

  const bookingsByDelivery = new Map<string, OrderWorkspaceDelivery['bookings'][number][]>();
  for (const b of bookingsRes.rows) {
    const list = bookingsByDelivery.get(b.delivery_id) ?? [];
    list.push({
      id: b.id,
      providerCode: b.provider_code,
      status: b.status,
      trackingNumber: b.tracking_number,
      trackingUrl: b.tracking_url,
      externalConsignmentId: b.external_consignment_id,
      providerStatusRaw: b.provider_status_raw,
      requestedCodAmount: b.requested_cod_amount,
      providerConfirmedCodAmount: b.provider_confirmed_cod_amount,
      lastErrorMessage: b.last_error_message,
      bookedAt: b.booked_at ? b.booked_at.toISOString() : null,
      version: Number(b.version),
    });
    bookingsByDelivery.set(b.delivery_id, list);
  }

  const attemptsByDelivery = new Map<string, OrderWorkspaceDelivery['attempts'][number][]>();
  for (const a of attemptsRes.rows) {
    const list = attemptsByDelivery.get(a.delivery_id) ?? [];
    list.push({
      id: a.id,
      attemptNumber: a.attempt_number,
      attemptedAt: a.attempted_at.toISOString(),
      outcome: a.outcome,
      reasonCode: a.reason_code,
      notes: a.notes,
      nextAttemptAt: a.next_attempt_at ? a.next_attempt_at.toISOString() : null,
    });
    attemptsByDelivery.set(a.delivery_id, list);
  }

  const exceptionsByDelivery = new Map<string, OrderWorkspaceDelivery['openExceptions'][number][]>();
  for (const e of exceptionsRes.rows) {
    const list = exceptionsByDelivery.get(e.delivery_id) ?? [];
    list.push({
      id: e.id,
      exceptionType: e.exception_type,
      severity: e.severity,
      summary: e.summary,
      createdAt: e.created_at.toISOString(),
    });
    exceptionsByDelivery.set(e.delivery_id, list);
  }

  const claimsByDelivery = new Map<string, OrderWorkspaceDelivery['claims'][number][]>();
  for (const c of claimsRes.rows) {
    const list = claimsByDelivery.get(c.delivery_id) ?? [];
    list.push({
      id: c.id,
      claimNumber: c.claim_number,
      status: c.status,
      claimedAmount: c.claimed_amount,
      approvedAmount: c.approved_amount,
    });
    claimsByDelivery.set(c.delivery_id, list);
  }

  const deliveries: OrderWorkspaceDelivery[] = deliveriesRes.rows.map((d) => {
    const bookings = bookingsByDelivery.get(d.id) ?? [];
    const activeBooking = bookings.find((b) => b.status !== 'CANCELLED') ?? bookings[0] ?? null;
    return {
      id: d.id,
      deliveryNumber: d.delivery_number,
      fulfillmentId: d.fulfillment_id,
      deliveryMethodCode: d.delivery_method_code,
      operationalStatus: d.operational_status,
      outcomeStatus: d.outcome_status,
      carrierName: activeBooking?.providerCode ?? d.manual_carrier_name,
      trackingReference: d.tracking_reference ?? activeBooking?.trackingNumber ?? null,
      trackingUrl: activeBooking?.trackingUrl ?? null,
      codRequired: d.cod_required,
      codExpectedAmount: d.cod_expected_amount,
      readyAt: d.ready_at ? d.ready_at.toISOString() : null,
      handedOverAt: d.handed_over_at ? d.handed_over_at.toISOString() : null,
      estimatedDeliveryAt: d.estimated_delivery_at ? d.estimated_delivery_at.toISOString() : null,
      deliveredAt: d.delivered_at ? d.delivered_at.toISOString() : null,
      failedAt: d.failed_at ? d.failed_at.toISOString() : null,
      pickupReadyAt: d.pickup_ready_at ? d.pickup_ready_at.toISOString() : null,
      pickupCollectedByName: d.pickup_collected_by_name,
      pickupCollectedByPhone: d.pickup_collected_by_phone,
      pickupHandoverNote: d.pickup_handover_note,
      createdAt: d.created_at.toISOString(),
      version: Number(d.version),
      bookings,
      attempts: attemptsByDelivery.get(d.id) ?? [],
      openExceptions: exceptionsByDelivery.get(d.id) ?? [],
      claims: claimsByDelivery.get(d.id) ?? [],
    };
  });

  const allocatedQuantity = fulfillments
    .filter((f) => f.status !== 'CANCELLED')
    .reduce((sum, f) => sum + Number(f.allocatedQuantity), 0);
  const openFulfillmentCount = fulfillments.filter(
    (f) => f.status !== 'DISPATCHED' && f.status !== 'CANCELLED',
  ).length;

  let fulfillmentStatus: OrderWorkspaceFulfillmentStatus = 'UNFULFILLED';
  if (input.orderStatus === 'CANCELLED') fulfillmentStatus = 'CANCELLED';
  else if (allocatedQuantity === 0) fulfillmentStatus = 'UNFULFILLED';
  else if (allocatedQuantity < input.orderedQuantity) fulfillmentStatus = 'PARTIALLY_FULFILLED';
  else if (openFulfillmentCount > 0) fulfillmentStatus = 'IN_PROGRESS';
  else fulfillmentStatus = 'FULFILLED';

  let deliveryStatus: OrderWorkspaceDeliveryStatus = 'NOT_STARTED';
  if (input.orderStatus === 'CANCELLED') deliveryStatus = 'CANCELLED';
  else if (deliveries.length === 0) deliveryStatus = 'NOT_STARTED';
  else if (deliveries.some((d) => ['FAILED', 'LOST', 'DAMAGED'].includes(d.outcomeStatus ?? '')))
    deliveryStatus = 'FAILED';
  else if (deliveries.every((d) => d.outcomeStatus === 'DELIVERED')) deliveryStatus = 'DELIVERED';
  else if (deliveries.some((d) => d.outcomeStatus === 'DELIVERED'))
    deliveryStatus = 'PARTIALLY_DELIVERED';
  else if (
    deliveries.some((d) => ['BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(d.operationalStatus))
  )
    deliveryStatus = 'IN_TRANSIT';
  else if (deliveries.some((d) => d.operationalStatus === 'READY_FOR_PICKUP'))
    deliveryStatus = 'READY_FOR_PICKUP';
  else if (deliveries.every((d) => d.outcomeStatus === 'CANCELLED_BEFORE_HANDOVER'))
    deliveryStatus = 'CANCELLED';
  else deliveryStatus = 'PENDING';

  const hasDispatchedDeliveries = deliveries.some((d) =>
    ['HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(d.operationalStatus),
  );
  const hasBookedOrDispatchedDeliveries = deliveries.some((d) =>
    ['BOOKING', 'BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
      d.operationalStatus,
    ),
  );
  const hasDeliveredOrPickedUp = deliveries.some((d) => d.outcomeStatus === 'DELIVERED');
  const hasUnbookedDelivery = deliveries.some(
    (d) =>
      d.deliveryMethodCode === 'HOME_DELIVERY' &&
      !['BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
        d.operationalStatus,
      ) &&
      d.outcomeStatus !== 'CANCELLED_BEFORE_HANDOVER',
  );

  const firstFulfilledAt = fulfillments
    .map((f) => f.createdAt)
    .sort()[0] ?? null;
  const firstDispatchedAt = [
    ...fulfillments.map((f) => f.dispatchedAt).filter((v): v is string => Boolean(v)),
    ...deliveries.map((d) => d.handedOverAt).filter((v): v is string => Boolean(v)),
  ].sort()[0] ?? null;
  const deliveredAt = deliveries
    .map((d) => d.deliveredAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1) ?? null;

  return {
    fulfillmentStatus,
    deliveryStatus,
    fulfillments,
    deliveries,
    returnCases: returnsRes.rows.map((r) => ({
      id: r.id,
      caseNumber: r.return_number,
      caseType: r.case_type,
      caseStatus: r.case_status,
      authorizationStatus: r.authorization_status,
      transportStatus: r.transport_status,
      receiptStatus: r.receipt_status,
      inspectionStatus: r.inspection_status,
      commercialResolutionStatus: r.commercial_resolution_status,
      reasonCode: r.reason_code,
      reasonText: r.reason_text,
      linkedRefundCount: Number(r.linked_refund_count),
      createdAt: r.created_at.toISOString(),
    })),
    hasDispatchedDeliveries,
    hasBookedOrDispatchedDeliveries,
    hasDeliveredOrPickedUp,
    hasUnbookedDelivery,
    firstFulfilledAt,
    firstDispatchedAt,
    deliveredAt,
  };
}
