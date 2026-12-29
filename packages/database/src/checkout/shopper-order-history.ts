import { normalizeDisplayReference } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import type {
  CheckoutPlacementReceiptDto,
  OrderStatusDto,
  ShopperOrderAddressSnapshot,
  ShopperOrderDetail,
  ShopperOrderLineDto,
  ShopperOrderPage,
  ShopperOrderPreviewItem,
  ShopperOrderSummary,
} from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import { availableToSellByVariant } from '../cart/availability.js';
import { availableWholeUnits } from '../cart/value.js';
import { catalogVariantIsStructurallyValid } from '../catalog-variant-integrity.js';
import { getOrderPaymentSummaries, getOrderPaymentSummary } from '../payments.js';
import { resolveVariantPrices } from '../pricing.js';
import { lockCheckoutAuthority } from './authority.js';
import { checkoutTransaction } from './commands.js';
import { CheckoutError, type CheckoutAuthority } from './types.js';

type Owner = Extract<CheckoutAuthority, { kind: 'ACCOUNT' }>;
type Position = { readonly placedAt: string; readonly id: string };
type Filter = { status?: OrderStatusDto; reference?: string; cursor?: string };
const pageSize = 12;
const previewItemLimit = 4;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const sha256Pattern = /^[0-9a-f]{64}$/;

function formatPublicThumbnailUrl(
  assetId: string | null,
  renditionVersion: string | null,
): string | null {
  if (!assetId) return null;
  const base = `/api/media/public/${encodeURIComponent(assetId)}`;
  return renditionVersion && sha256Pattern.test(renditionVersion)
    ? `${base}?rendition=thumbnail&v=${renditionVersion}`
    : `${base}?rendition=thumbnail`;
}

/**
 * Live public thumbnail lookup for an order line.
 * Requires the product to remain ACTIVE + PUBLISHED and the asset to remain
 * PUBLIC + READY/ARCHIVED so unpublished/archived/deleted items degrade to null.
 */
const liveLineMediaLateralSql = sql`
  left join lateral (
    select media_link.asset_id::text as asset_id,
      (
        select rendition.checksum_sha256
        from media.media_renditions rendition
        where rendition.organization_id = asset.organization_id
          and rendition.asset_id = asset.id
          and rendition.source_object_id = asset.current_object_id
          and asset.asset_type = 'IMAGE'
          and rendition.storage_provider <> 'url'
          and rendition.mime_type in ('image/webp', 'image/avif')
          and rendition.rendition_key = 'thumbnail'
        order by rendition.created_at desc
        limit 1
      ) as rendition_version
    from catalog.product_media media_link
    join media.media_assets asset
      on asset.id = media_link.asset_id
      and asset.organization_id = media_link.organization_id
    where product.id is not null
      and media_link.organization_id = line.organization_id
      and media_link.product_id = product.id
      and asset.visibility_class = 'PUBLIC'
      and asset.status in ('READY', 'ARCHIVED')
      and media_link.role in ('GALLERY', 'THUMBNAIL', 'COLOR_GALLERY')
      and (
        media_link.variant_id = line.variant_id
        or (media_link.variant_id is null and media_link.option_value_id is null)
        or (
          media_link.variant_id is null
          and line.variant_id is not null
          and exists (
            select 1 from catalog.variant_option_values selected_option
            where selected_option.organization_id = line.organization_id
              and selected_option.variant_id = line.variant_id
              and selected_option.option_value_id = media_link.option_value_id
          )
        )
      )
    order by
      case
        when media_link.variant_id = line.variant_id then 0
        when media_link.option_value_id is not null and media_link.is_primary then 1
        when media_link.option_value_id is not null then 2
        when media_link.is_primary then 3
        else 4
      end,
      media_link.position,
      media_link.id
    limit 1
  ) line_media on true`;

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
  displayReference: string | null;
  placedAt: string;
  status: OrderStatusDto;
  currency: string;
  total: string;
  itemCount: number;
  deliveryStatus: ShopperOrderSummary['deliveryStatus'];
  intentId: string;
  method: CheckoutOrderPaymentDtoMethod;
  isGift?: boolean;
};
type CheckoutOrderPaymentDtoMethod = ShopperOrderDetail['payment']['method'];
const columns = sql`o.id::text, o.order_number number, o.display_reference "displayReference",
  to_char(o.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "placedAt",
  o.order_status status, o.currency_code currency, o.total_amount::text total,
  o.payment_method method, p.intent_id::text "intentId", o.is_gift "isGift"`;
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

function summary(
  row: Row,
  status: ShopperOrderSummary['paymentStatus'],
  previewItems: readonly ShopperOrderPreviewItem[] = [],
): ShopperOrderSummary {
  return {
    id: row.id,
    number: row.number,
    displayReference: row.displayReference,
    placedAt: row.placedAt,
    status: row.status,
    currency: row.currency,
    total: row.total,
    itemCount: row.itemCount,
    deliveryStatus: row.deliveryStatus,
    paymentStatus: status,
    previewItems,
    isGift: row.isGift === true,
  };
}

async function loadOrderPreviewItems(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  orderIds: readonly string[],
): Promise<Map<string, ShopperOrderPreviewItem[]>> {
  const byOrder = new Map<string, ShopperOrderPreviewItem[]>();
  if (!orderIds.length) return byOrder;

  const rows = await sql<{
    order_id: string;
    title: string;
    quantity: string;
    asset_id: string | null;
    rendition_version: string | null;
  }>`
    with ranked as (
      select line.organization_id,
        line.order_id,
        line.id,
        line.product_id,
        line.variant_id,
        line.product_title_snapshot as title,
        line.quantity::text as quantity,
        row_number() over (partition by line.order_id order by line.id) as rn
      from orders.order_lines line
      where line.organization_id = ${organizationId}::uuid
        and line.order_id = any(${[...orderIds]}::uuid[])
    )
    select line.order_id::text,
      line.title,
      line.quantity,
      line_media.asset_id,
      line_media.rendition_version
    from ranked line
    left join catalog.products product
      on product.organization_id = line.organization_id
      and product.id = line.product_id
      and product.status = 'ACTIVE'
      and product.publication_status = 'PUBLISHED'
    ${liveLineMediaLateralSql}
    where line.rn <= ${previewItemLimit}
    order by line.order_id, line.rn
  `.execute(db);

  for (const row of rows.rows) {
    const list = byOrder.get(row.order_id) ?? [];
    list.push({
      title: row.title,
      thumbnailUrl: formatPublicThumbnailUrl(row.asset_id, row.rendition_version),
      quantity: row.quantity,
    });
    byOrder.set(row.order_id, list);
  }
  return byOrder;
}

async function loadVariantAvailability(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  variantIds: readonly string[],
): Promise<Map<string, string>> {
  const stock = new Map<string, string>();
  const unique = [...new Set(variantIds)];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const partial = await availableToSellByVariant(db, organizationId, chunk);
    for (const [id, quantity] of partial) stock.set(id, quantity);
  }
  return stock;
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
  if (!row) return null;
  const paymentSummary = await payment(db, owner, row);
  const previews = await loadOrderPreviewItems(db, owner.organizationId, [row.id]);
  return summary(row, paymentSummary.status, previews.get(row.id) ?? []);
}

export function listShopperOrders(
  db: Kysely<DatabaseSchema>,
  owner: Owner,
  filter: Filter,
): Promise<ShopperOrderPage> {
  const cursor = decodeCursor(filter.cursor);
  const reference = filter.reference?.trim() || undefined;
  const normalizedReference = reference ? normalizeDisplayReference(reference) : '';
  const referencePattern =
    normalizedReference.length >= 2 && /^[A-Z0-9]+$/.test(normalizedReference)
      ? normalizedReference
      : null;
  return checkoutTransaction(
    db,
    async (tx) => {
      await lockCheckoutAuthority(tx, owner, { accountRead: true });
      const page = await sql<Row>`with candidates as materialized (
      select o.id, o.created_at, o.organization_id, p.intent_id ${ownedShopperOrders(owner)}
      ${filter.status ? sql`and o.order_status=${filter.status}` : sql``}
      ${reference ? sql`and (strpos(lower(o.order_number), lower(${reference}))>0 or (${referencePattern}::text is not null and strpos(replace(o.display_reference,'-',''),${referencePattern})>0))` : sql``}
      ${cursor ? sql`and (o.created_at,o.id)<(${cursor.placedAt}::timestamptz,${cursor.id}::uuid)` : sql``}
      order by o.created_at desc,o.id desc limit ${pageSize + 1}
    ) select ${columns}, ${summaries}
      from candidates p join orders.orders o on o.organization_id=p.organization_id and o.id=p.id
      ${deliverySummary} order by o.created_at desc,o.id desc`.execute(tx);
      const rows = page.rows.slice(0, pageSize);
      const orderIds = rows.map((row) => row.id);
      const paymentSummaries = await getOrderPaymentSummaries(tx, {
        organizationId: owner.organizationId,
        items: rows.map((row) => ({
          orderId: row.id,
          paymentMethod: row.method,
          expectedAmount: row.total,
          intentId: row.intentId,
        })),
      });
      const previews = await loadOrderPreviewItems(tx, owner.organizationId, orderIds);
      const orders = rows.map((row) =>
        summary(row, paymentSummaries.get(row.id)?.status ?? 'UNPAID', previews.get(row.id) ?? []),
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
    | 'isGift'
    | 'giftMessage'
    | 'hidePricesOnParcel'
  > & {
    finalTerms: { terms: CheckoutPlacementReceiptDto['terms'] };
  };

type RawOrderLineRow = {
  id: string;
  productId: string | null;
  variantId: string | null;
  productHandle: string | null;
  sku: string;
  title: string;
  variant: string | null;
  assetId: string | null;
  renditionVersion: string | null;
  quantity: string;
  unitPrice: string;
  grossAmount: string;
  discountAmount: string;
  total: string;
  cancelledAt: string | null;
  eligibleVariant: boolean;
};

type RawAddressRow = ShopperOrderAddressSnapshot & { addressType: 'DELIVERY' | 'BILLING' };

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
      o.delivery_amount::text "deliveryCharge",o.confirmed_at "confirmedAt",o.completed_at "completedAt",o.cancelled_at "cancelledAt",
      o.is_gift "isGift",o.gift_message "giftMessage",o.hide_prices_on_parcel "hidePricesOnParcel"
    from candidate p join orders.orders o on o.organization_id=p.organization_id and o.id=p.id ${deliverySummary}`.execute(
        tx,
      );
      const row = found.rows[0];
      if (!row) throw new CheckoutError('NOT_FOUND', 'Order was not found.');

      const balance = await payment(tx, owner, row);
      const rawLines = await sql<RawOrderLineRow>`
        select line.id::text,
          line.product_id::text "productId",
          line.variant_id::text "variantId",
          product.handle "productHandle",
          line.sku_snapshot sku,
          line.product_title_snapshot title,
          line.variant_title_snapshot variant,
          line_media.asset_id "assetId",
          line_media.rendition_version "renditionVersion",
          line.quantity::text,
          line.unit_price::text "unitPrice",
          line.gross_amount::text "grossAmount",
          line.discount_amount::text "discountAmount",
          line.net_amount::text total,
          line.cancelled_at "cancelledAt",
          case
            when product.id is not null and variant.id is not null
              then ${catalogVariantIsStructurallyValid({
                organizationId: sql.ref('variant.organization_id'),
                productId: sql.ref('variant.product_id'),
                variantId: sql.ref('variant.id'),
                optionSignature: sql.ref('variant.option_signature'),
              })}
            else false
          end as "eligibleVariant"
        from orders.order_lines line
        left join catalog.products product
          on product.organization_id = line.organization_id
          and product.id = line.product_id
          and product.status = 'ACTIVE'
          and product.publication_status = 'PUBLISHED'
        left join catalog.product_variants variant
          on variant.organization_id = line.organization_id
          and variant.product_id = product.id
          and variant.id = line.variant_id
          and variant.status = 'ACTIVE'
        ${liveLineMediaLateralSql}
        where line.organization_id = ${organizationId} and line.order_id = ${orderId}
        order by line.id
      `.execute(tx);

      const eligibleVariantIds = rawLines.rows
        .filter((line) => line.eligibleVariant && line.variantId !== null)
        .map((line) => line.variantId!);

      const stockByVariant = await loadVariantAvailability(tx, organizationId, eligibleVariantIds);
      const pricesByVariant = eligibleVariantIds.length
        ? await resolveVariantPrices(tx, {
            organizationId,
            variantIds: [...new Set(eligibleVariantIds)],
            currency: row.currency,
            at: new Date().toISOString(),
          })
        : new Map();

      const lines: ShopperOrderLineDto[] = rawLines.rows.map((line) => {
        const hasLiveVariant = Boolean(line.eligibleVariant && line.variantId);
        const hasLivePrice = hasLiveVariant && pricesByVariant.has(line.variantId!);
        const ats = hasLivePrice
          ? availableWholeUnits(stockByVariant.get(line.variantId!) ?? '0')
          : 0n;
        const availabilityStatus: ShopperOrderLineDto['availabilityStatus'] = !hasLivePrice
          ? 'UNAVAILABLE'
          : ats <= 0n
            ? 'OUT_OF_STOCK'
            : 'AVAILABLE';
        const availableQuantity = availabilityStatus === 'AVAILABLE' ? Number(ats) : 0;

        return {
          id: line.id,
          productId: line.productId,
          variantId: line.variantId,
          productHandle: line.productHandle,
          sku: line.sku,
          title: line.title,
          variant: line.variant,
          thumbnailUrl: formatPublicThumbnailUrl(line.assetId, line.renditionVersion),
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          grossAmount: line.grossAmount,
          discountAmount: line.discountAmount,
          total: line.total,
          cancelledAt: line.cancelledAt,
          canReorder: availabilityStatus === 'AVAILABLE',
          availabilityStatus,
          availableQuantity,
        };
      });

      const addresses = await sql<RawAddressRow>`
        select address_type "addressType",
          recipient_name recipient,
          phone,
          address_line_1 line1,
          address_line_2 line2,
          area,
          city,
          district,
          postal_code "postalCode"
        from orders.order_addresses
        where organization_id = ${organizationId}
          and order_id = ${orderId}
          and address_type in ('DELIVERY', 'BILLING')
      `.execute(tx);

      const toSnapshot = (entry: RawAddressRow | undefined): ShopperOrderAddressSnapshot | null => {
        if (!entry) return null;
        return {
          recipient: entry.recipient,
          phone: entry.phone ?? null,
          line1: entry.line1,
          line2: entry.line2,
          area: entry.area,
          city: entry.city,
          district: entry.district,
          postalCode: entry.postalCode,
        };
      };

      const deliveryAddress = toSnapshot(
        addresses.rows.find((entry) => entry.addressType === 'DELIVERY'),
      );
      const billingAddress = toSnapshot(
        addresses.rows.find((entry) => entry.addressType === 'BILLING'),
      );

      const shipments = await sql<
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
      );

      const returns = await sql<
        ShopperOrderDetail['returns'][number]
      >`select id::text,return_number number,case_status status,authorization_status "authorization",
         commercial_resolution_status resolution,created_at "placedAt" from returns.return_cases
         where organization_id=${organizationId} and order_id=${orderId} and case_type='CUSTOMER_RETURN' order by created_at,id`.execute(
        tx,
      );

      const refunds = await sql<
        ShopperOrderDetail['refunds'][number]
      >`select id::text,status,amount::text,requested_at "requestedAt"
         from payments.refunds where organization_id=${organizationId} and order_id=${orderId} order by requested_at,id`.execute(
        tx,
      );

      const previewItems: ShopperOrderPreviewItem[] = lines
        .slice(0, previewItemLimit)
        .map((line) => ({
          title: line.title,
          thumbnailUrl: line.thumbnailUrl,
          quantity: line.quantity,
        }));

      return {
        ...summary(row, balance.status, previewItems),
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
        lines,
        deliveryAddress,
        billingAddress,
        isGift: row.isGift === true,
        giftMessage: row.giftMessage ?? null,
        hidePricesOnParcel: row.hidePricesOnParcel === true,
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
