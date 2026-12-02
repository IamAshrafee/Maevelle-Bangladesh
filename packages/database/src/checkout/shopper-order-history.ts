import { sql, type Kysely } from 'kysely';
import type {
  CheckoutPlacementReceiptDto,
  OrderStatusDto,
  ShopperOrderDetail,
  ShopperOrderPage,
  ShopperOrderSummary,
} from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import { getOrderPaymentSummary } from '../payments.js';
import { lockCheckoutAuthority } from './authority.js';
import { checkoutTransaction } from './commands.js';
import { CheckoutError, type CheckoutAuthority } from './types.js';

type Owner = Extract<CheckoutAuthority, { kind: 'ACCOUNT' }>;
type Position = { readonly placedAt: string; readonly id: string };
type Filter = { status?: OrderStatusDto; reference?: string; cursor?: string };
const pageSize = 12;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function decodeCursor(cursor: string | undefined): Position | undefined {
  if (!cursor) return;
  const [placedAt, id, extra] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (
    !placedAt ||
    !id ||
    extra !== undefined ||
    !isoTimestamp.test(placedAt) ||
    !Number.isFinite(Date.parse(placedAt)) ||
    new Date(placedAt).toISOString().slice(0, 23) !== placedAt.slice(0, 23) ||
    !uuid.test(id) ||
    Buffer.from(`${placedAt}|${id}`).toString('base64url') !== cursor
  )
    throw new CheckoutError(
      'INVALID_REQUEST',
      'This order page is invalid. Start again from the first page.',
    );
  return { placedAt, id };
}

type Row = {
  id: string;
  number: string;
  placedAt: string;
  status: OrderStatusDto;
  currency: string;
  total: string;
  itemCount: number;
  deliveryStatus: ShopperOrderSummary['deliveryStatus'];
  intentId: string;
  method: CheckoutOrderPaymentDtoMethod;
};
type CheckoutOrderPaymentDtoMethod = ShopperOrderDetail['payment']['method'];
const columns = sql`o.id::text, o.order_number number,
  to_char(o.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "placedAt",
  o.order_status status, o.currency_code currency, o.total_amount::text total,
  o.payment_method method, p.intent_id::text "intentId"`;
const summaries = sql`
  (select coalesce(sum(line.quantity),0)::double precision from orders.order_lines line where line.organization_id=o.organization_id and line.order_id=o.id) "itemCount",
  case when o.order_status='CANCELLED' then 'CANCELLED'
    when delivery.delivered and delivery.complete then 'DELIVERED'
    when delivery.delivered then 'PARTIALLY_DELIVERED'
    when delivery.problem then 'ISSUE' when delivery.in_transit then 'SHIPPING'
    else 'PREPARING' end "deliveryStatus"`;
const deliverySummary = sql`
  left join lateral (
    select bool_or(d.outcome_status='DELIVERED') delivered,
      bool_and(d.outcome_status in ('DELIVERED','CANCELLED_BEFORE_HANDOVER'))
        and not exists (
          select 1 from orders.order_lines l where l.organization_id=o.organization_id and l.order_id=o.id
            and l.line_status='ACTIVE' and l.quantity > coalesce((
              select sum(dl.delivered_quantity) from delivery.deliveries shipment
              join delivery.delivery_lines dl on dl.organization_id=shipment.organization_id and dl.delivery_id=shipment.id
              where shipment.organization_id=l.organization_id and shipment.order_id=l.order_id and dl.order_line_id=l.id
            ),0)
        ) complete,
      bool_or(d.operational_status in ('FAILED','RTO_INITIATED','RETURNING','RETURNED_TO_ORIGIN','LOST','DAMAGED')) problem,
      bool_or(d.operational_status in ('HANDED_OVER','IN_TRANSIT','OUT_FOR_DELIVERY')) in_transit
    from delivery.deliveries d where d.organization_id=o.organization_id and d.order_id=o.id
  ) delivery on true`;

export function ownedShopperOrders(owner: Owner, joins = sql``) {
  return sql`from orders.checkout_drafts draft
    join orders.checkout_placements p on p.organization_id=draft.organization_id and p.draft_id=draft.id
    join orders.orders o on o.organization_id=p.organization_id and o.id=p.order_id and o.checkout_draft_id=draft.id
    ${joins}
    where draft.organization_id=${owner.organizationId}::uuid and draft.owner_account_id=${owner.accountId}::uuid
      and draft.owner_user_id=${owner.userId}::uuid and draft.owner_customer_id=${owner.customerId}::uuid
      and draft.status='COMMITTED'`;
}

function payment(db: Kysely<DatabaseSchema>, owner: Owner, row: Row) {
  return getOrderPaymentSummary(db, {
    organizationId: owner.organizationId,
    orderId: row.id,
    expectedAmount: row.total,
    paymentMethod: row.method,
    intentId: row.intentId,
  });
}
function summary(row: Row, status: ShopperOrderSummary['paymentStatus']): ShopperOrderSummary {
  return {
    id: row.id,
    number: row.number,
    placedAt: row.placedAt,
    status: row.status,
    currency: row.currency,
    total: row.total,
    itemCount: row.itemCount,
    deliveryStatus: row.deliveryStatus,
    paymentStatus: status,
  };
}

export async function latestShopperOrder(db: Kysely<DatabaseSchema>, owner: Owner) {
  const row = (
    await sql<Row>`with latest as materialized (
      select o.id, o.organization_id, p.intent_id ${ownedShopperOrders(owner)}
      order by o.created_at desc,o.id desc limit 1
    ) select ${columns}, ${summaries}
      from latest p join orders.orders o on o.organization_id=p.organization_id and o.id=p.id
      ${deliverySummary}`.execute(db)
  ).rows[0];
  return row ? summary(row, (await payment(db, owner, row)).status) : null;
}

export function listShopperOrders(
  db: Kysely<DatabaseSchema>,
  owner: Owner,
  filter: Filter,
): Promise<ShopperOrderPage> {
  const cursor = decodeCursor(filter.cursor);
  return checkoutTransaction(
    db,
    async (tx) => {
      await lockCheckoutAuthority(tx, owner, { accountRead: true });
      const page = await sql<Row>`with candidates as materialized (
      select o.id, o.created_at, o.organization_id, p.intent_id ${ownedShopperOrders(owner)}
      ${filter.status ? sql`and o.order_status=${filter.status}` : sql``}
      ${filter.reference ? sql`and strpos(lower(o.order_number), lower(${filter.reference}))>0` : sql``}
      ${cursor ? sql`and (o.created_at,o.id)<(${cursor.placedAt}::timestamptz,${cursor.id}::uuid)` : sql``}
      order by o.created_at desc,o.id desc limit ${pageSize + 1}
    ) select ${columns}, ${summaries}
      from candidates p join orders.orders o on o.organization_id=p.organization_id and o.id=p.id
      ${deliverySummary} order by o.created_at desc,o.id desc`.execute(tx);
      const rows = page.rows.slice(0, pageSize);
      const orders = await Promise.all(
        rows.map(async (row) => summary(row, (await payment(tx, owner, row)).status)),
      );
      const last = rows.at(-1);
      return {
        orders,
        nextCursor:
          page.rows.length > pageSize && last
            ? Buffer.from(`${last.placedAt}|${last.id}`).toString('base64url')
            : null,
      };
    },
    'repeatable read',
  );
}

type DetailRow = Row &
  Pick<
    ShopperOrderDetail,
    | 'checkoutId'
    | 'subtotal'
    | 'discount'
    | 'tax'
    | 'paymentFee'
    | 'roundingAdjustment'
    | 'deliveryCharge'
    | 'confirmedAt'
    | 'completedAt'
    | 'cancelledAt'
  > & {
    finalTerms: { terms: CheckoutPlacementReceiptDto['terms'] };
  };
function publicTrackingUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function getShopperOrder(
  db: Kysely<DatabaseSchema>,
  owner: Owner,
  orderId: string,
): Promise<ShopperOrderDetail> {
  return checkoutTransaction(
    db,
    async (tx) => {
      await lockCheckoutAuthority(tx, owner, { accountRead: true });
      const { organizationId } = owner;
      const found = await sql<DetailRow>`with candidate as materialized (
      select o.id,o.organization_id,p.draft_id,p.intent_id,p.final_terms ${ownedShopperOrders(owner)} and o.id=${orderId}::uuid
    ) select ${columns}, ${summaries},p.draft_id::text "checkoutId",p.final_terms "finalTerms",
      o.subtotal_amount::text subtotal,o.discount_amount::text discount,o.tax_amount::text tax,
      o.payment_fee_amount::text "paymentFee",o.rounding_adjustment::text "roundingAdjustment",
      o.delivery_amount::text "deliveryCharge",o.confirmed_at "confirmedAt",o.completed_at "completedAt",o.cancelled_at "cancelledAt"
    from candidate p join orders.orders o on o.organization_id=p.organization_id and o.id=p.id ${deliverySummary}`.execute(
        tx,
      );
      const row = found.rows[0];
      if (!row) throw new CheckoutError('NOT_FOUND', 'Order was not found.');
      const [balance, lines, address, shipments, returns, refunds] = await Promise.all([
        payment(tx, owner, row),
        sql<
          ShopperOrderDetail['lines'][number]
        >`select id::text,product_title_snapshot title,variant_title_snapshot variant,
        quantity::text,unit_price::text "unitPrice",net_amount::text total,cancelled_at "cancelledAt"
        from orders.order_lines where organization_id=${organizationId} and order_id=${orderId} order by id`.execute(
          tx,
        ),
        sql<
          NonNullable<ShopperOrderDetail['deliveryAddress']>
        >`select recipient_name recipient,address_line_1 line1,address_line_2 line2,
        area,city,district,postal_code "postalCode" from orders.order_addresses
        where organization_id=${organizationId} and order_id=${orderId} and address_type='DELIVERY'`.execute(
          tx,
        ),
        sql<
          ShopperOrderDetail['shipments'][number]
        >`select d.id::text,d.operational_status status,d.manual_carrier_name carrier,
        coalesce(booking.tracking_number,d.tracking_reference) "trackingNumber",booking.tracking_url "trackingUrl",
        d.handed_over_at "handedOverAt",d.delivered_at "deliveredAt",
        coalesce((select jsonb_agg(jsonb_build_object('lineId',l.order_line_id,'quantity',l.quantity::text,
          'deliveredQuantity',l.delivered_quantity::text) order by l.id)
          from delivery.delivery_lines l where l.organization_id=d.organization_id and l.delivery_id=d.id),'[]'::jsonb) items
        from delivery.deliveries d left join lateral (
          select b.tracking_number,b.tracking_url from delivery.courier_bookings b
          where b.organization_id=d.organization_id and b.delivery_id=d.id and b.status='BOOKED'
          order by b.booking_sequence desc limit 1
        ) booking on true
        where d.organization_id=${organizationId} and d.order_id=${orderId} order by d.created_at,d.id`.execute(
          tx,
        ),
        sql<
          ShopperOrderDetail['returns'][number]
        >`select id::text,return_number number,case_status status,authorization_status "authorization",
         commercial_resolution_status resolution,created_at "placedAt" from returns.return_cases
         where organization_id=${organizationId} and order_id=${orderId} and case_type='CUSTOMER_RETURN' order by created_at,id`.execute(
          tx,
        ),
        sql<
          ShopperOrderDetail['refunds'][number]
        >`select id::text,status,amount::text,requested_at "requestedAt"
         from payments.refunds where organization_id=${organizationId} and order_id=${orderId} order by requested_at,id`.execute(
          tx,
        ),
      ]);
      return {
        ...summary(row, balance.status),
        checkoutId: row.checkoutId,
        originalTotal: row.finalTerms.terms.payable,
        subtotal: row.subtotal,
        discount: row.discount,
        deliveryCharge: row.deliveryCharge,
        tax: row.tax,
        paymentFee: row.paymentFee,
        roundingAdjustment: row.roundingAdjustment,
        confirmedAt: row.confirmedAt,
        completedAt: row.completedAt,
        cancelledAt: row.cancelledAt,
        lines: lines.rows,
        deliveryAddress: address.rows[0] ?? null,
        shipments: shipments.rows.map((shipment) => ({
          ...shipment,
          trackingUrl: publicTrackingUrl(shipment.trackingUrl),
        })),
        returns: returns.rows,
        refunds: refunds.rows,
        payment: {
          method: balance.method,
          allocated: balance.collected,
          refundedFromAllocation: balance.refunded,
          outstanding: balance.outstanding,
          authorizedWaiver: balance.authorizedWaiver,
          settlementStatus: balance.settlementStatus,
        },
      };
    },
    'repeatable read',
  );
}
