import { parseOrderDisplayReference } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { normalizeCustomerPhone } from '../../customer-identities.js';
import type { DatabaseSchema } from '../../index.js';
import { getOrderPaymentSummary, type PaymentMethodCode } from '../../payments.js';
import {
  OrderDomainError,
  type OrderDeliveryMethodCode,
  type OrderDeliveryStatus,
  type OrderFulfillmentStatus,
  type OrderView,
  type PublicOrderTrackingShipmentView,
  type PublicOrderTrackingTimelineStepView,
  type PublicOrderTrackingView,
} from '../types.js';
import { digitsToAscii } from './shared.js';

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

