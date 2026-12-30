import { sql, type Kysely } from 'kysely';

import type {
  OrderWorkspaceAddress,
  OrderWorkspaceDeliveryMethod,
  OrderWorkspaceDeliveryPricingSnapshot,
  OrderWorkspaceDiscount,
  OrderWorkspaceNote,
  OrderWorkspacePaymentMethod,
  OrderWorkspacePickupDetails,
  OrderWorkspaceSalesChannel,
  OrderWorkspaceStatus,
  OrderWorkspaceTag,
} from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { formatWarehouseLocationAddress } from '../manual-queries.js';
import { OrderDomainError } from '../types.js';

export interface CoreOrderRow {
  readonly id: string;
  readonly organization_id: string;
  readonly order_number: string;
  readonly display_reference: string | null;
  readonly order_status: OrderWorkspaceStatus;
  readonly source: 'STOREFRONT' | 'MANUAL';
  readonly sales_channel: OrderWorkspaceSalesChannel;
  readonly delivery_method_code: OrderWorkspaceDeliveryMethod;
  readonly pickup_location_id: string | null;
  readonly pickup_location_code: string | null;
  readonly pickup_location_name: string | null;
  readonly pickup_location_address_json: unknown;
  readonly pickup_address_override: string | null;
  readonly pickup_instructions: string | null;
  readonly pickup_recipient_name: string | null;
  readonly pickup_recipient_phone: string | null;
  readonly currency_code: string;
  readonly payment_method: OrderWorkspacePaymentMethod;
  readonly subtotal_amount: string;
  readonly discount_amount: string;
  readonly merchandise_net: string;
  readonly delivery_amount: string;
  readonly tax_amount: string;
  readonly payment_fee_amount: string;
  readonly rounding_adjustment: string;
  readonly total_amount: string;
  readonly version: number;
  readonly is_gift: boolean;
  readonly gift_message: string | null;
  readonly hide_prices_on_parcel: boolean;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly confirmed_at: Date | null;
  readonly completed_at: Date | null;
  readonly cancelled_at: Date | null;
  readonly customer_id: string | null;
  readonly display_name: string;
  readonly phone: string;
  readonly email: string | null;
}

export interface CoreLineRow {
  readonly id: string;
  readonly product_id: string | null;
  readonly variant_id: string | null;
  readonly inventory_item_id: string | null;
  readonly sku_snapshot: string;
  readonly product_title_snapshot: string;
  readonly variant_title_snapshot: string | null;
  readonly image_url_snapshot: string | null;
  readonly option_snapshot: readonly { name: string; value: string }[];
  readonly quantity: string;
  readonly fulfilled_quantity: string;
  readonly unit_price: string;
  readonly current_catalog_price: string | null;
  readonly price_source: 'CATALOG' | 'MANUAL_OVERRIDE';
  readonly price_override_reason: string | null;
  readonly gross_amount: string;
  readonly discount_amount: string;
  readonly net_amount: string;
  readonly line_status: 'ACTIVE' | 'CANCELLED';
  readonly cancellation_reason_code: string | null;
  readonly cancellation_reason_text: string | null;
  readonly cancelled_at: Date | null;
}

function mapAddress(row: {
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
}): OrderWorkspaceAddress {
  return {
    recipientName: row.recipient_name,
    phone: row.phone,
    addressLine1: row.address_line_1,
    ...(row.address_line_2 ? { addressLine2: row.address_line_2 } : {}),
    ...(row.geography_node_id ? { geographyNodeId: row.geography_node_id } : {}),
    ...(row.area ? { area: row.area } : {}),
    ...(row.city ? { city: row.city } : {}),
    ...(row.district ? { district: row.district } : {}),
    ...(row.postal_code ? { postalCode: row.postal_code } : {}),
    countryCode: row.country_code,
  };
}

export async function loadCoreOrder(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
): Promise<CoreOrderRow> {
  const result = await sql<{
    id: string;
    organization_id: string;
    order_number: string;
    display_reference: string | null;
    order_status: OrderWorkspaceStatus;
    source: 'STOREFRONT' | 'MANUAL';
    sales_channel: OrderWorkspaceSalesChannel;
    delivery_method_code: OrderWorkspaceDeliveryMethod;
    pickup_location_id: string | null;
    pickup_location_code: string | null;
    pickup_location_name: string | null;
    pickup_location_address_json: unknown;
    pickup_address_override: string | null;
    pickup_instructions: string | null;
    pickup_recipient_name: string | null;
    pickup_recipient_phone: string | null;
    currency_code: string;
    payment_method: OrderWorkspacePaymentMethod;
    subtotal_amount: string;
    discount_amount: string;
    merchandise_net: string;
    delivery_amount: string;
    tax_amount: string;
    payment_fee_amount: string;
    rounding_adjustment: string;
    total_amount: string;
    version: string;
    is_gift: boolean;
    gift_message: string | null;
    hide_prices_on_parcel: boolean;
    created_at: Date;
    updated_at: Date;
    confirmed_at: Date | null;
    completed_at: Date | null;
    cancelled_at: Date | null;
    customer_id: string | null;
    display_name: string;
    phone: string;
    email: string | null;
  }>`
    select
      o.id, o.organization_id, o.order_number, o.display_reference,
      o.order_status, o.source, o.sales_channel, o.delivery_method_code,
      o.pickup_location_id::text, loc.code as pickup_location_code,
      loc.name as pickup_location_name, loc.address_json as pickup_location_address_json,
      o.pickup_address_override, o.pickup_instructions,
      o.pickup_recipient_name, o.pickup_recipient_phone,
      o.currency_code, o.payment_method,
      o.subtotal_amount::text, o.discount_amount::text,
      (o.subtotal_amount - o.discount_amount)::text as merchandise_net,
      o.delivery_amount::text, o.tax_amount::text,
      o.payment_fee_amount::text, o.rounding_adjustment::text,
      o.total_amount::text, o.version::text,
      o.is_gift, o.gift_message, o.hide_prices_on_parcel,
      o.created_at, o.updated_at, o.confirmed_at, o.completed_at, o.cancelled_at,
      snap.customer_id::text as customer_id, snap.display_name, snap.phone, snap.email
    from orders.orders o
    join orders.order_customer_snapshots snap
      on snap.organization_id = o.organization_id and snap.order_id = o.id
    left join warehouse.locations loc
      on loc.organization_id = o.organization_id and loc.id = o.pickup_location_id
    where o.organization_id = ${input.organizationId} and o.id = ${input.orderId}
  `.execute(db);

  const row = result.rows[0];
  if (!row) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
  return { ...row, version: Number(row.version) };
}

export function buildPickupDetails(core: CoreOrderRow): OrderWorkspacePickupDetails | null {
  if (core.delivery_method_code !== 'CUSTOMER_PICKUP' || !core.pickup_location_id) return null;
  const warehouseAddress = formatWarehouseLocationAddress(core.pickup_location_address_json);
  return {
    locationId: core.pickup_location_id,
    locationCode: core.pickup_location_code ?? '',
    locationName: core.pickup_location_name ?? 'Pickup Location',
    warehouseAddress,
    addressOverride: core.pickup_address_override,
    effectiveAddress: core.pickup_address_override ?? warehouseAddress,
    instructions: core.pickup_instructions,
    recipientName: core.pickup_recipient_name,
    recipientPhone: core.pickup_recipient_phone,
  };
}

export async function loadOrderCommercialSlices(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string; readonly currency?: string },
): Promise<{
  readonly deliveryAddress: OrderWorkspaceAddress | null;
  readonly billingAddress: OrderWorkspaceAddress | null;
  readonly deliveryPricingSnapshot: OrderWorkspaceDeliveryPricingSnapshot | null;
  readonly lines: readonly CoreLineRow[];
  readonly discounts: readonly OrderWorkspaceDiscount[];
  readonly tags: readonly OrderWorkspaceTag[];
  readonly notes: readonly OrderWorkspaceNote[];
  readonly cancellation: {
    readonly reasonCode: string;
    readonly reasonText: string | null;
    readonly initiatedBy: 'CUSTOMER' | 'MERCHANT' | 'SYSTEM';
    readonly createdAt: string;
    readonly refundSettlement: 'NOT_REQUIRED' | 'REFUND_PENDING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
    readonly refundObligations: readonly { id: string; amount: string; status: string }[];
  } | null;
}> {
  const [
    addressesRes,
    pricingSnapRes,
    linesRes,
    discountsRes,
    tagsRes,
    notesRes,
    cancellationRes,
    cancellationRefundsRes,
  ] = await Promise.all([
    sql<{
      address_type: string;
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
    }>`
      select address_type, recipient_name, phone, address_line_1, address_line_2,
             geography_node_id, area, city, district, postal_code, country_code
      from orders.order_addresses
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
        and address_type in ('DELIVERY', 'BILLING')
    `.execute(db),
    sql<{
      rule_name_snapshot: string | null;
      amount: string;
      pricing_source: string;
      override_reason: string | null;
      created_at: Date;
    }>`
      select rule_name_snapshot, amount::text, pricing_source, override_reason, created_at
      from orders.order_delivery_pricing_snapshots
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
      limit 1
    `.execute(db),
    sql<CoreLineRow>`
      select
        ol.id, ol.product_id::text, ol.variant_id::text, ol.inventory_item_id::text,
        ol.sku_snapshot, ol.product_title_snapshot, ol.variant_title_snapshot,
        ol.image_url_snapshot, ol.option_snapshot,
        ol.quantity::text,
        coalesce((
          select sum(fl.quantity)::text
          from fulfillment.fulfillment_lines fl
          join fulfillment.fulfillments f
            on f.organization_id = fl.organization_id and f.id = fl.fulfillment_id
          where fl.organization_id = ol.organization_id
            and fl.order_line_id = ol.id
            and f.status <> 'CANCELLED'
        ), '0') as fulfilled_quantity,
        ol.unit_price::text,
        (
          select pd.amount::text
          from pricing.price_definitions pd
          where pd.organization_id = ol.organization_id
            and pd.variant_id = ol.variant_id
            and pd.currency_code = ${input.currency ?? 'BDT'}
            and pd.status = 'ACTIVE'
            and (pd.effective_from is null or pd.effective_from <= now())
            and (pd.effective_to is null or pd.effective_to > now())
          order by pd.effective_from desc nulls last, pd.updated_at desc
          limit 1
        ) as current_catalog_price,
        ol.price_source, ol.price_override_reason,
        ol.gross_amount::text, ol.discount_amount::text, ol.net_amount::text,
        ol.line_status, ol.cancellation_reason_code, ol.cancellation_reason_text,
        ol.cancelled_at
      from orders.order_lines ol
      where ol.organization_id = ${input.organizationId} and ol.order_id = ${input.orderId}
      order by ol.created_at asc, ol.id asc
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
      order by id asc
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
      author_actor_id: string;
      author_name: string | null;
      note_type: 'INTERNAL' | 'CUSTOMER_VISIBLE';
      body: string;
      created_at: Date;
    }>`
      select n.id, n.author_actor_id,
             coalesce(u.name, u.email) as author_name,
             n.note_type, n.body, n.created_at
      from orders.order_notes n
      left join iam.users u on u.id = n.author_actor_id
      where n.organization_id = ${input.organizationId} and n.order_id = ${input.orderId}
      order by n.created_at desc
      limit 50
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
      limit 1
    `.execute(db),
    sql<{ id: string; amount: string; status: string }>`
      select r.id, r.amount::text, r.status
      from orders.order_cancellation_refunds b
      join payments.refunds r
        on r.organization_id = b.organization_id and r.id = b.refund_id
      where b.organization_id = ${input.organizationId} and b.order_id = ${input.orderId}
      order by r.id asc
    `.execute(db),
  ]);

  const deliveryAddrRow = addressesRes.rows.find((a) => a.address_type === 'DELIVERY');
  const billingAddrRow = addressesRes.rows.find((a) => a.address_type === 'BILLING');
  const pricingRow = pricingSnapRes.rows[0];
  const cancelRow = cancellationRes.rows[0];
  const refundObligations = cancellationRefundsRes.rows;

  return {
    deliveryAddress: deliveryAddrRow ? mapAddress(deliveryAddrRow) : null,
    billingAddress: billingAddrRow ? mapAddress(billingAddrRow) : null,
    deliveryPricingSnapshot: pricingRow
      ? {
          ruleName: pricingRow.rule_name_snapshot,
          amount: pricingRow.amount,
          pricingSource: pricingRow.pricing_source,
          overrideReason: pricingRow.override_reason,
          createdAt: pricingRow.created_at.toISOString(),
        }
      : null,
    lines: linesRes.rows,
    discounts: discountsRes.rows.map((d) => ({
      promotionName: d.promotion_name_snapshot,
      couponCode: d.coupon_code_snapshot,
      benefitType: d.benefit_type_snapshot,
      benefitValue: d.benefit_value_snapshot,
      discountAmount: d.discount_amount,
    })),
    tags: tagsRes.rows.map((t) => ({
      id: t.id,
      label: t.label,
      color: t.color,
      createdAt: t.created_at.toISOString(),
    })),
    notes: notesRes.rows.map((n) => ({
      id: n.id,
      authorActorId: n.author_actor_id,
      authorName: n.author_name,
      noteType: n.note_type,
      body: n.body,
      createdAt: n.created_at.toISOString(),
    })),
    cancellation: cancelRow
      ? {
          reasonCode: cancelRow.reason_code,
          reasonText: cancelRow.reason_text,
          initiatedBy: cancelRow.initiated_by ?? 'MERCHANT',
          createdAt: cancelRow.created_at.toISOString(),
          refundSettlement:
            refundObligations.length === 0
              ? 'NOT_REQUIRED'
              : refundObligations.every((r) => r.status === 'COMPLETED')
                ? 'REFUNDED'
                : refundObligations.some((r) => r.status === 'COMPLETED')
                  ? 'PARTIALLY_REFUNDED'
                  : 'REFUND_PENDING',
          refundObligations,
        }
      : null,
  };
}
