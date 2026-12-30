import { normalizeDisplayReference } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { normalizeCustomerPhone } from '../../customer-identities.js';
import type { DatabaseSchema } from '../../index.js';
import type { PaymentMethodCode } from '../../payments.js';
import {
  ORDER_BALANCE_DUE_EXPR,
  ORDER_DELIVERY_STATUS_EXPR,
  ORDER_FULFILLMENT_STATUS_EXPR,
  ORDER_PAYMENT_STATUS_EXPR,
} from '../status-sql.js';
import type {
  OrderDeliveryStatus,
  OrderFulfillmentStatus,
  OrderListFilters,
  OrderListItem,
  OrderPaymentStatus,
  OrderQueueSummary,
  OrderView,
  PaginationMeta,
} from '../types.js';
import { digitsToAscii } from './shared.js';

function escapeLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function extractPhoneSuffixDigits(value: string): string | null {
  const ascii = digitsToAscii(value);
  if (!/^[\d+\s()-]+$/.test(ascii)) return null;
  const digits = ascii.replace(/\D/g, '');
  return digits.length >= 4 && digits.length <= 15 ? digits : null;
}

export async function getOrderQueueSummary(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<OrderQueueSummary> {
  const result = await sql<{
    currency_code: string | null;
    currency_count: string;
    all_count: string;
    today_orders_count: string;
    today_revenue: string;
    needs_review_count: string;
    on_hold_count: string;
    to_fulfill_count: string;
    ready_for_pickup_count: string;
    payment_review_count: string;
    in_delivery_count: string;
    delivery_issues_count: string;
    completed_count: string;
    cancelled_count: string;
    pickup_active_count: string;
    unpaid_balance_total: string;
  }>`
    with latest_intent as (
      select distinct on (intent.order_id) intent.order_id, intent.status as intent_status
      from payments.payment_intents intent
      where intent.organization_id = ${organizationId}
      order by intent.order_id, intent.created_at desc, intent.id desc
    ),
    collected as (
      select allocation.order_id, coalesce(sum(allocation.amount), 0) as collected
      from payments.payment_allocations allocation
      join payments.payments payment
        on payment.organization_id = allocation.organization_id
        and payment.id = allocation.payment_id
      where allocation.organization_id = ${organizationId}
        and payment.status = 'CONFIRMED'
      group by allocation.order_id
    ),
    refunded as (
      select refund.order_id, coalesce(sum(refund.amount), 0) as refunded
      from payments.refunds refund
      where refund.organization_id = ${organizationId}
        and refund.status = 'COMPLETED'
      group by refund.order_id
    ),
    pending_attempts as (
      select intent.order_id, count(*) as pending_attempt_count
      from payments.payment_attempts attempt
      join payments.payment_intents intent
        on intent.organization_id = attempt.organization_id
        and intent.id = attempt.payment_intent_id
      where intent.organization_id = ${organizationId}
        and attempt.status = 'PENDING_VERIFICATION'
      group by intent.order_id
    ),
    pay as (
      select
        o.id as order_id,
        li.intent_status,
        coalesce(c.collected, 0) as collected,
        coalesce(r.refunded, 0) as refunded,
        coalesce(pa.pending_attempt_count, 0) as pending_attempt_count
      from orders.orders o
      left join latest_intent li on li.order_id = o.id
      left join collected c on c.order_id = o.id
      left join refunded r on r.order_id = o.id
      left join pending_attempts pa on pa.order_id = o.id
      where o.organization_id = ${organizationId}
    ),
    lines as (
      select line.order_id, coalesce(sum(line.quantity), 0) as ordered_quantity
      from orders.order_lines line
      where line.organization_id = ${organizationId}
        and line.line_status = 'ACTIVE'
      group by line.order_id
    ),
    fulfillment as (
      select
        record.order_id,
        coalesce(sum(line.quantity) filter (where record.status <> 'CANCELLED'), 0) as allocated_quantity,
        count(*) filter (where record.status not in ('DISPATCHED', 'CANCELLED')) as open_count
      from fulfillment.fulfillments record
      join fulfillment.fulfillment_lines line
        on line.organization_id = record.organization_id and line.fulfillment_id = record.id
      where record.organization_id = ${organizationId}
      group by record.order_id
    ),
    shipment as (
      select
        delivery.order_id,
        count(*) as delivery_count,
        count(*) filter (where delivery.outcome_status = 'DELIVERED') as delivered_count,
        count(*) filter (
          where delivery.outcome_status in ('FAILED', 'LOST', 'DAMAGED', 'RETURNED_TO_ORIGIN')
            or delivery.operational_status in ('RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN')
        ) as failed_count,
        count(*) filter (where delivery.outcome_status = 'CANCELLED_BEFORE_HANDOVER') as cancelled_count,
        count(*) filter (
          where delivery.outcome_status = 'PENDING'
            and delivery.operational_status = 'READY_FOR_PICKUP'
        ) as pickup_ready_count,
        count(*) filter (
          where delivery.outcome_status = 'PENDING'
            and delivery.operational_status in ('BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY')
        ) as in_transit_count
      from delivery.deliveries delivery
      where delivery.organization_id = ${organizationId}
      group by delivery.order_id
    ),
    projected as (
      select
        o.order_status,
        o.delivery_method_code,
        o.currency_code,
        o.total_amount,
        o.created_at,
        ${ORDER_BALANCE_DUE_EXPR} as balance_due,
        ${ORDER_PAYMENT_STATUS_EXPR} as payment_status,
        ${ORDER_FULFILLMENT_STATUS_EXPR} as fulfillment_status,
        ${ORDER_DELIVERY_STATUS_EXPR} as delivery_status
      from orders.orders o
      join pay on pay.order_id = o.id
      left join lines on lines.order_id = o.id
      left join fulfillment on fulfillment.order_id = o.id
      left join shipment on shipment.order_id = o.id
      where o.organization_id = ${organizationId}
    )
    select
      max(currency_code) as currency_code,
      count(distinct currency_code)::text as currency_count,
      count(*)::text as all_count,
      count(*) filter (
        where order_status <> 'CANCELLED'
          and (created_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date
      )::text as today_orders_count,
      coalesce(sum(total_amount) filter (
        where order_status <> 'CANCELLED'
          and (created_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date
      ), 0)::text as today_revenue,
      count(*) filter (where order_status = 'PENDING')::text as needs_review_count,
      count(*) filter (where order_status = 'ON_HOLD')::text as on_hold_count,
      count(*) filter (where order_status = 'CONFIRMED' and fulfillment_status = 'UNFULFILLED')::text as to_fulfill_count,
      count(*) filter (where delivery_status = 'READY_FOR_PICKUP')::text as ready_for_pickup_count,
      count(*) filter (where payment_status = 'PAYMENT_PENDING')::text as payment_review_count,
      count(*) filter (where delivery_status = 'IN_TRANSIT')::text as in_delivery_count,
      count(*) filter (where delivery_status = 'FAILED')::text as delivery_issues_count,
      count(*) filter (where order_status = 'COMPLETED')::text as completed_count,
      count(*) filter (where order_status = 'CANCELLED')::text as cancelled_count,
      count(*) filter (
        where delivery_method_code = 'CUSTOMER_PICKUP'
          and order_status not in ('COMPLETED', 'CANCELLED')
      )::text as pickup_active_count,
      coalesce(sum(balance_due) filter (where order_status <> 'CANCELLED'), 0)::text as unpaid_balance_total
    from projected
  `.execute(db);

  const row = result.rows[0];
  return {
    currency: row?.currency_code ?? 'BDT',
    currencyMismatch: Number(row?.currency_count ?? 0) > 1,
    allCount: Number(row?.all_count ?? 0),
    todayOrdersCount: Number(row?.today_orders_count ?? 0),
    todayRevenue: row?.today_revenue ?? '0.0000',
    needsReviewCount: Number(row?.needs_review_count ?? 0),
    onHoldCount: Number(row?.on_hold_count ?? 0),
    toFulfillCount: Number(row?.to_fulfill_count ?? 0),
    readyForPickupCount: Number(row?.ready_for_pickup_count ?? 0),
    paymentReviewCount: Number(row?.payment_review_count ?? 0),
    inDeliveryCount: Number(row?.in_delivery_count ?? 0),
    deliveryIssuesCount: Number(row?.delivery_issues_count ?? 0),
    completedCount: Number(row?.completed_count ?? 0),
    cancelledCount: Number(row?.cancelled_count ?? 0),
    pickupActiveCount: Number(row?.pickup_active_count ?? 0),
    unpaidBalanceTotal: row?.unpaid_balance_total ?? '0.0000',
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
  const searchSensitive = filters?.searchSensitive ?? true;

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
  const escapedSearch = searchTerm ? escapeLikePattern(searchTerm) : '';
  const escapedLowerSearch = searchTerm ? escapeLikePattern(searchTerm.toLocaleLowerCase()) : '';
  const normalizedReference = searchTerm ? normalizeDisplayReference(searchTerm) : '';
  let normalizedSearchPhone: string | null = null;
  let phoneSuffixDigits: string | null = null;
  if (searchTerm && searchSensitive) {
    try {
      normalizedSearchPhone = normalizeCustomerPhone(searchTerm);
    } catch {
      normalizedSearchPhone = null;
    }
    phoneSuffixDigits = extractPhoneSuffixDigits(searchTerm);
  }

  const orderByClause =
    filters?.sort === 'oldest'
      ? sql`order by created_at asc, id asc`
      : filters?.sort === 'total_desc'
        ? sql`order by total_amount_num desc, created_at desc, id desc`
        : filters?.sort === 'total_asc'
          ? sql`order by total_amount_num asc, created_at desc, id desc`
          : sql`order by created_at desc, id desc`;

  const isGiftFilter = typeof filters?.isGift === 'boolean' ? filters.isGift : null;
  const unpaidOnly = filters?.unpaidOnly === true;

  const result = await sql<{
    id: string;
    version: string;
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
    collected_amount: string;
    net_collected_amount: string;
    balance_due: string;
    pending_attempt_count: string;
    currency_code: string;
    is_gift: boolean;
    display_name: string;
    customer_id: string | null;
    phone: string;
    normalized_phone: string;
    email: string | null;
    created_at: Date;
    updated_at: Date;
    payment_status: OrderPaymentStatus;
    fulfillment_status: OrderFulfillmentStatus;
    delivery_status: OrderDeliveryStatus;
    risk_level: string | null;
    total_count: string;
  }>`
    with base as (
      select
        o.id, o.version, o.order_number, o.display_reference, o.source, o.sales_channel, o.delivery_method_code,
        o.pickup_location_id, o.order_status, o.payment_method,
        o.total_amount, o.delivery_amount, o.currency_code, o.is_gift,
        o.created_at, o.updated_at,
        snap.display_name, snap.customer_id, snap.phone, snap.normalized_phone, snap.email,
        risk.overall_risk_level as risk_level
      from orders.orders o
      join orders.order_customer_snapshots snap
        on snap.organization_id = o.organization_id and snap.order_id = o.id
      left join orders.order_delivery_risk_evaluations risk
        on risk.organization_id = o.organization_id and risk.order_id = o.id
      where o.organization_id = ${organizationId}
        and (${filters?.status ?? null}::text is null or o.order_status = ${filters?.status ?? null})
        and (${filters?.paymentMethod ?? null}::text is null or o.payment_method = ${filters?.paymentMethod ?? null})
        and (${filters?.salesChannel ?? null}::text is null or o.sales_channel = ${filters?.salesChannel ?? null})
        and (${filters?.deliveryMethod ?? null}::text is null or o.delivery_method_code = ${filters?.deliveryMethod ?? null})
        and (${filters?.pickupLocationId ?? null}::uuid is null or o.pickup_location_id = ${filters?.pickupLocationId ?? null}::uuid)
        and (${filters?.source ?? null}::text is null or o.source = ${filters?.source ?? null})
        and (${isGiftFilter}::boolean is null or o.is_gift = ${isGiftFilter}::boolean)
        and (${filters?.riskLevel ?? null}::text is null or risk.overall_risk_level = ${filters?.riskLevel ?? null})
        and (${filters?.from ?? null}::text is null or o.created_at >= (${filters?.from ?? null})::timestamptz)
        and (${filters?.to ?? null}::text is null or o.created_at <= (${filters?.to ?? null})::timestamptz)
        and (
          ${customerIds ?? null}::uuid[] is null
          or snap.customer_id = any(${customerIds ?? null}::uuid[])
        )
        and (
          ${searchTerm ?? null}::text is null
          or o.order_number ilike ${searchTerm ? `%${escapedSearch}%` : ''} escape '\\'
          or (${normalizedReference.length >= 2 && /^[A-Z0-9]+$/.test(normalizedReference)} and replace(o.display_reference,'-','') like ${`${normalizedReference}%`})
          or lower(snap.display_name) like ${searchTerm ? `%${escapedLowerSearch}%` : ''} escape '\\'
          or lower(coalesce(snap.email, '')) like ${searchTerm ? `%${escapedLowerSearch}%` : ''} escape '\\'
          or (${normalizedSearchPhone !== null} and snap.normalized_phone = ${normalizedSearchPhone ?? ''})
          or (${phoneSuffixDigits !== null} and snap.normalized_phone like ${phoneSuffixDigits ? `%${phoneSuffixDigits}` : ''} escape '\\')
        )
        and (
          ${filters?.tagId ?? null}::uuid is null
          or exists (
            select 1 from orders.order_tag_assignments ota
            where ota.organization_id = ${organizationId} and ota.order_id = o.id and ota.tag_id = ${filters?.tagId ?? null}::uuid
          )
        )
    ),
    projected as (
      select
        o.id, o.version::text, o.order_number, o.display_reference, o.source, o.sales_channel, o.delivery_method_code,
        pickup_loc.name as pickup_location_name,
        o.order_status, o.payment_method,
        o.total_amount as total_amount_num,
        o.total_amount::text, o.delivery_amount::text, o.currency_code, o.is_gift,
        o.display_name, o.customer_id, o.phone, o.normalized_phone, o.email,
        o.created_at, o.updated_at,
        o.risk_level,
        pay.collected::text as collected_amount,
        greatest(pay.collected - pay.refunded, 0)::text as net_collected_amount,
        ${ORDER_BALANCE_DUE_EXPR} as balance_due_num,
        (${ORDER_BALANCE_DUE_EXPR})::text as balance_due,
        pay.pending_attempt_count::text as pending_attempt_count,
        ${ORDER_PAYMENT_STATUS_EXPR} as payment_status,
        ${ORDER_FULFILLMENT_STATUS_EXPR} as fulfillment_status,
        ${ORDER_DELIVERY_STATUS_EXPR} as delivery_status
      from base o
      left join warehouse.locations pickup_loc
        on pickup_loc.id = o.pickup_location_id and pickup_loc.organization_id = ${organizationId}
      left join lateral (
        select
          (select intent.status from payments.payment_intents intent
            where intent.organization_id = ${organizationId} and intent.order_id = o.id
            order by intent.created_at desc, intent.id desc limit 1) as intent_status,
          coalesce((select sum(allocation.amount)
            from payments.payment_allocations allocation
            join payments.payments payment
              on payment.organization_id = allocation.organization_id
              and payment.id = allocation.payment_id
            where allocation.organization_id = ${organizationId}
              and allocation.order_id = o.id and payment.status = 'CONFIRMED'), 0) as collected,
          coalesce((select sum(refund.amount)
            from payments.refunds refund
            where refund.organization_id = ${organizationId}
              and refund.order_id = o.id and refund.status = 'COMPLETED'), 0) as refunded,
          (select count(*) from payments.payment_attempts attempt
            join payments.payment_intents intent
              on intent.organization_id = attempt.organization_id
              and intent.id = attempt.payment_intent_id
            where intent.organization_id = ${organizationId} and intent.order_id = o.id
              and attempt.status = 'PENDING_VERIFICATION') as pending_attempt_count
      ) pay on true
      left join lateral (
        select coalesce(sum(line.quantity), 0) as ordered_quantity
        from orders.order_lines line
        where line.organization_id = ${organizationId} and line.order_id = o.id
          and line.line_status = 'ACTIVE'
      ) lines on true
      left join lateral (
        select
          coalesce(sum(line.quantity) filter (where record.status <> 'CANCELLED'), 0) as allocated_quantity,
          count(*) filter (where record.status not in ('DISPATCHED', 'CANCELLED')) as open_count
        from fulfillment.fulfillments record
        join fulfillment.fulfillment_lines line
          on line.organization_id = record.organization_id and line.fulfillment_id = record.id
        where record.organization_id = ${organizationId} and record.order_id = o.id
      ) fulfillment on true
      left join lateral (
        select count(*) as delivery_count,
          count(*) filter (where delivery.outcome_status = 'DELIVERED') as delivered_count,
          count(*) filter (
            where delivery.outcome_status in ('FAILED', 'LOST', 'DAMAGED', 'RETURNED_TO_ORIGIN')
              or delivery.operational_status in ('RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN')
          ) as failed_count,
          count(*) filter (where delivery.outcome_status = 'CANCELLED_BEFORE_HANDOVER') as cancelled_count,
          count(*) filter (
            where delivery.outcome_status = 'PENDING'
              and delivery.operational_status = 'READY_FOR_PICKUP'
          ) as pickup_ready_count,
          count(*) filter (
            where delivery.outcome_status = 'PENDING'
              and delivery.operational_status in ('BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY')
          ) as in_transit_count
        from delivery.deliveries delivery
        where delivery.organization_id = ${organizationId} and delivery.order_id = o.id
      ) shipment on true
    )
    select projected.*,
      count(*) over ()::text as total_count
    from projected
    where (${filters?.paymentStatus ?? null}::text is null or payment_status = ${filters?.paymentStatus ?? null})
      and (${filters?.fulfillmentStatus ?? null}::text is null or fulfillment_status = ${filters?.fulfillmentStatus ?? null})
      and (${filters?.deliveryStatus ?? null}::text is null or delivery_status = ${filters?.deliveryStatus ?? null})
      and (${!unpaidOnly} or (order_status <> 'CANCELLED' and balance_due_num > 0))
    ${orderByClause}
    limit ${pageSize} offset ${offset}
  `.execute(db);

  const totalItems = Number(result.rows[0]?.total_count ?? 0);
  const orderIds = result.rows.map((r) => r.id);

  const tagsByOrderId = new Map<
    string,
    { id: string; label: string; color: string | null; createdAt: string }[]
  >();
  const lineSummaryByOrderId = new Map<
    string,
    { itemCount: number; firstItemTitle: string | null; firstItemImageUrl: string | null }
  >();
  const addressByOrderId = new Map<
    string,
    { area: string | null; city: string | null; district: string | null }
  >();
  const canonicalByCustomerId = new Map<string, string>();
  const countByCanonicalCustomerId = new Map<string, number>();
  const countByGuestPhone = new Map<string, number>();

  if (orderIds.length > 0) {
    const linkedCustomerIds = Array.from(
      new Set(result.rows.map((r) => r.customer_id).filter((v): v is string => Boolean(v))),
    );
    const guestPhones = Array.from(
      new Set(
        result.rows.filter((r) => !r.customer_id && r.normalized_phone).map((r) => r.normalized_phone),
      ),
    );

    const [tagAssignments, lineSummaries, addressRows, canonicalRows, guestPhoneCounts] =
      await Promise.all([
        sql<{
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
        `.execute(db),
        sql<{
          order_id: string;
          item_count: string;
          first_title: string | null;
          first_image_url: string | null;
        }>`
          select
            ol.order_id,
            coalesce(sum(ol.quantity) filter (where ol.line_status = 'ACTIVE'), 0)::text as item_count,
            (array_agg(ol.product_title_snapshot order by ol.id asc) filter (where ol.line_status = 'ACTIVE'))[1] as first_title,
            (array_agg(ol.image_url_snapshot order by ol.id asc) filter (where ol.line_status = 'ACTIVE' and ol.image_url_snapshot is not null))[1] as first_image_url
          from orders.order_lines ol
          where ol.organization_id = ${organizationId}
            and ol.order_id = any(${orderIds}::uuid[])
          group by ol.order_id
        `.execute(db),
        sql<{
          order_id: string;
          area: string | null;
          city: string | null;
          district: string | null;
        }>`
          select order_id, area, city, district
          from orders.order_addresses
          where organization_id = ${organizationId}
            and order_id = any(${orderIds}::uuid[])
            and address_type = 'DELIVERY'
        `.execute(db),
        linkedCustomerIds.length > 0
          ? sql<{ customer_id: string; canonical_id: string }>`
              select c.id as customer_id, coalesce(c.canonical_customer_id, c.id) as canonical_id
              from customers.customers c
              where c.organization_id = ${organizationId}
                and c.id = any(${linkedCustomerIds}::uuid[])
            `.execute(db)
          : Promise.resolve({ rows: [] as { customer_id: string; canonical_id: string }[] }),
        guestPhones.length > 0
          ? sql<{ normalized_phone: string; order_count: string }>`
              select snap.normalized_phone, count(*)::text as order_count
              from orders.orders o
              join orders.order_customer_snapshots snap
                on snap.organization_id = o.organization_id and snap.order_id = o.id
              where o.organization_id = ${organizationId}
                and o.order_status <> 'CANCELLED'
                and snap.customer_id is null
                and snap.normalized_phone = any(${guestPhones}::text[])
              group by snap.normalized_phone
            `.execute(db)
          : Promise.resolve({ rows: [] as { normalized_phone: string; order_count: string }[] }),
      ]);

    for (const row of canonicalRows.rows) {
      canonicalByCustomerId.set(row.customer_id, row.canonical_id);
    }
    const canonicalIds = Array.from(
      new Set(
        linkedCustomerIds.map((id) => canonicalByCustomerId.get(id) ?? id),
      ),
    );
    if (canonicalIds.length > 0) {
      const canonicalCounts = await sql<{ canonical_id: string; order_count: string }>`
        select coalesce(c.canonical_customer_id, o.customer_id) as canonical_id, count(*)::text as order_count
        from orders.orders o
        left join customers.customers c
          on c.organization_id = o.organization_id and c.id = o.customer_id
        where o.organization_id = ${organizationId}
          and o.order_status <> 'CANCELLED'
          and coalesce(c.canonical_customer_id, o.customer_id) = any(${canonicalIds}::uuid[])
        group by coalesce(c.canonical_customer_id, o.customer_id)
      `.execute(db);
      for (const row of canonicalCounts.rows) {
        countByCanonicalCustomerId.set(row.canonical_id, Number(row.order_count ?? 0));
      }
    }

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
    for (const row of lineSummaries.rows) {
      lineSummaryByOrderId.set(row.order_id, {
        itemCount: Number(row.item_count ?? 0),
        firstItemTitle: row.first_title ?? null,
        firstItemImageUrl: row.first_image_url ?? null,
      });
    }
    for (const row of addressRows.rows) {
      addressByOrderId.set(row.order_id, {
        area: row.area ?? null,
        city: row.city ?? null,
        district: row.district ?? null,
      });
    }
    for (const row of guestPhoneCounts.rows) {
      countByGuestPhone.set(row.normalized_phone, Number(row.order_count ?? 0));
    }
  }

  const data: OrderListItem[] = result.rows.map((row) => {
    const lineSummary = lineSummaryByOrderId.get(row.id);
    const addr = addressByOrderId.get(row.id);
    const customerOrderCount = row.customer_id
      ? (countByCanonicalCustomerId.get(canonicalByCustomerId.get(row.customer_id) ?? row.customer_id) ?? 1)
      : (countByGuestPhone.get(row.normalized_phone) ?? 1);
    return {
      id: row.id,
      version: Number(row.version),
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
      collectedAmount: row.collected_amount,
      netCollectedAmount: row.net_collected_amount,
      balanceDue: row.balance_due,
      pendingAttemptCount: Number(row.pending_attempt_count ?? 0),
      currency: row.currency_code,
      isGift: row.is_gift === true,
      itemCount: lineSummary?.itemCount ?? 0,
      firstItemTitle: lineSummary?.firstItemTitle ?? null,
      firstItemImageUrl: lineSummary?.firstItemImageUrl ?? null,
      deliveryArea: addr?.area ?? null,
      deliveryCity: addr?.city ?? null,
      deliveryDistrict: addr?.district ?? null,
      customerName: row.display_name,
      customerId: row.customer_id ?? null,
      customerPhone: row.phone,
      customerEmail: row.email,
      customerOrderCount,
      tags: tagsByOrderId.get(row.id) ?? [],
      riskLevel: row.risk_level ?? null,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  });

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

