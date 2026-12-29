import { sql, type Kysely } from 'kysely';
import type {
  ShopperOrderLineReviewStateDto,
  ShopperPendingReviewItemDto,
  ShopperProductPurchaseContextDto,
  ShopperReviewAccessResponseDto,
  ShopperReviewModerationStatus,
} from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';
import type { ShopperPrincipal } from './shopper.js';
import { ownedShopperOrders } from './checkout/shopper-order-history.js';
import { createReviewAccess, formatVariantLabel, ReviewDomainError } from './reviews.js';

type ShopperAccountOwner = ShopperPrincipal & { kind: 'ACCOUNT'; sessionKeyHash: string };

const sha256Pattern = /^[0-9a-f]{64}$/i;

function formatPublicThumbnailUrl(
  assetId: string | null,
  renditionVersion: string | null,
): string | null {
  if (!assetId) return null;
  const base = `/api/media/${encodeURIComponent(assetId)}`;
  return renditionVersion && sha256Pattern.test(renditionVersion)
    ? `${base}?rendition=thumbnail&v=${renditionVersion}`
    : `${base}?rendition=thumbnail`;
}

function asModerationStatus(value: string | null): ShopperReviewModerationStatus | null {
  if (value === 'PENDING' || value === 'APPROVED' || value === 'REJECTED') return value;
  return null;
}

const lineMediaLateralSql = sql`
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
      media_link.position asc,
      media_link.id asc
    limit 1
  ) media on true
`;

/**
 * Lists delivered/dispatched order lines awaiting review for the authenticated shopper.
 * Dedupes by product_id (most recent eligible line wins) and excludes any product with
 * an active review by the same customer — preventing cross-order duplicate prompts.
 * Never returns or mints review access tokens.
 */
export async function listShopperPendingReviews(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  options: { limit?: number } = {},
): Promise<readonly ShopperPendingReviewItemDto[]> {
  const limit = Math.max(1, Math.min(20, Math.floor(options.limit ?? 5)));

  const rows = await sql<{
    order_line_id: string;
    order_id: string;
    order_number: string;
    display_reference: string | null;
    placed_at: string;
    delivered_at: string | null;
    product_id: string;
    product_handle: string | null;
    product_title: string;
    sku_snapshot: string | null;
    option_snapshot: unknown;
    asset_id: string | null;
    rendition_version: string | null;
  }>`
    with candidates as (
      select distinct on (line.product_id)
        line.id::text as order_line_id,
        o.id::text as order_id,
        o.order_number,
        o.display_reference,
        to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as placed_at,
        to_char(d.delivered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as delivered_at,
        line.product_id::text as product_id,
        product.handle as product_handle,
        coalesce(line.product_title_snapshot, product.title) as product_title,
        line.sku_snapshot,
        line.option_snapshot,
        media.asset_id,
        media.rendition_version,
        coalesce(d.delivered_at, o.created_at) as sort_at
      ${ownedShopperOrders(
        owner,
        sql`
          join orders.order_lines line
            on line.organization_id = o.organization_id
            and line.order_id = o.id
          left join catalog.products product
            on product.id = line.product_id
            and product.organization_id = line.organization_id
            and product.status = 'ACTIVE'
            and product.publication_status = 'PUBLISHED'
          join fulfillment.fulfillment_lines fl
            on fl.order_line_id = line.id
            and fl.organization_id = line.organization_id
          join fulfillment.fulfillments f
            on f.id = fl.fulfillment_id
            and f.organization_id = line.organization_id
          left join delivery.deliveries d
            on d.fulfillment_id = f.id
            and d.organization_id = line.organization_id
          ${lineMediaLateralSql}
        `,
      )}
        and o.order_status <> 'CANCELLED'
        and line.cancelled_at is null
        and (d.outcome_status = 'DELIVERED' or f.status = 'DISPATCHED')
        and not exists (
          select 1 from reviews.reviews existing
          where existing.organization_id = o.organization_id
            and existing.customer_id = ${owner.customerId}::uuid
            and existing.product_id = line.product_id
            and existing.lifecycle_status = 'ACTIVE'
        )
      order by line.product_id, coalesce(d.delivered_at, o.created_at) desc, o.id desc, line.id desc
    )
    select
      order_line_id, order_id, order_number, display_reference, placed_at, delivered_at,
      product_id, product_handle, product_title, sku_snapshot, option_snapshot,
      asset_id, rendition_version
    from candidates
    order by sort_at desc, order_id desc
    limit ${limit}
  `.execute(db);

  return rows.rows.map((row) => ({
    orderLineId: row.order_line_id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    displayReference: row.display_reference,
    placedAt: row.placed_at,
    deliveredAt: row.delivered_at,
    productId: row.product_id,
    productHandle: row.product_handle,
    productTitle: row.product_title,
    variantLabel: formatVariantLabel(row.option_snapshot, row.sku_snapshot),
    thumbnailUrl: formatPublicThumbnailUrl(row.asset_id, row.rendition_version),
  }));
}

/**
 * Returns per-line review state for a single authenticated shopper order.
 * Matches active reviews by (customer_id, product_id) so repeat orders of an already-reviewed
 * product accurately report reviewSubmitted instead of showing a duplicate CTA.
 * Never returns or mints review access tokens.
 */
export async function getShopperOrderReviewState(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  orderId: string,
): Promise<readonly ShopperOrderLineReviewStateDto[]> {
  const rows = await sql<{
    order_line_id: string;
    product_id: string;
    order_status: string;
    line_cancelled_at: string | null;
    is_delivered_or_dispatched: boolean;
    review_id: string | null;
    review_rating: number | null;
    review_status: string | null;
  }>`
    select
      line.id::text as order_line_id,
      line.product_id::text as product_id,
      o.order_status,
      line.cancelled_at::text as line_cancelled_at,
      exists (
        select 1
        from fulfillment.fulfillment_lines fl
        join fulfillment.fulfillments f
          on f.id = fl.fulfillment_id
          and f.organization_id = fl.organization_id
        left join delivery.deliveries d
          on d.fulfillment_id = f.id
          and d.organization_id = f.organization_id
        where fl.organization_id = line.organization_id
          and fl.order_line_id = line.id
          and (d.outcome_status = 'DELIVERED' or f.status = 'DISPATCHED')
      ) as is_delivered_or_dispatched,
      review.id::text as review_id,
      latest_rev.rating as review_rating,
      latest_rev.moderation_status as review_status
    ${ownedShopperOrders(
      owner,
      sql`
        join orders.order_lines line
          on line.organization_id = o.organization_id
          and line.order_id = o.id
        left join reviews.reviews review
          on review.organization_id = o.organization_id
          and review.customer_id = ${owner.customerId}::uuid
          and review.product_id = line.product_id
          and review.lifecycle_status = 'ACTIVE'
        left join lateral (
          select rev.rating, rev.moderation_status
          from reviews.review_revisions rev
          where rev.review_id = review.id
          order by rev.revision_number desc
          limit 1
        ) latest_rev on true
      `,
    )}
      and o.id = ${orderId}::uuid
    order by line.created_at asc, line.id asc
  `.execute(db);

  if (rows.rows.length === 0) {
    // Verify order ownership vs empty order so unauthorized IDs return 404.
    const owned = await sql<{ id: string }>`
      select o.id::text ${ownedShopperOrders(owner)} and o.id = ${orderId}::uuid limit 1
    `.execute(db);
    if (!owned.rows.length) {
      throw new ReviewDomainError('NOT_FOUND', 'Order not found.');
    }
    return [];
  }

  return rows.rows.map((row) => {
    const isCancelled = row.order_status === 'CANCELLED' || row.line_cancelled_at !== null;
    const isDeliveredOrDispatched = Boolean(row.is_delivered_or_dispatched) && !isCancelled;
    const reviewSubmitted = Boolean(row.review_id);
    return {
      orderLineId: row.order_line_id,
      productId: row.product_id,
      isDeliveredOrDispatched,
      isEligible: isDeliveredOrDispatched && !reviewSubmitted,
      reviewSubmitted,
      reviewId: row.review_id,
      reviewRating: row.review_rating,
      reviewStatus: asModerationStatus(row.review_status),
    };
  });
}

/**
 * Returns the authenticated shopper's purchase and review context for a single product on PDP.
 * Strictly tenant- and account-scoped via ownedShopperOrders.
 */
export async function getShopperProductPurchaseContext(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  productId: string,
): Promise<ShopperProductPurchaseContextDto> {
  const latestOrderRow = await sql<{
    order_id: string;
    order_number: string;
    display_reference: string | null;
    placed_at: string;
    order_line_id: string;
    is_delivered_or_dispatched: boolean;
  }>`
    select
      o.id::text as order_id,
      o.order_number,
      o.display_reference,
      to_char(o.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as placed_at,
      line.id::text as order_line_id,
      exists (
        select 1
        from fulfillment.fulfillment_lines fl
        join fulfillment.fulfillments f
          on f.id = fl.fulfillment_id
          and f.organization_id = fl.organization_id
        left join delivery.deliveries d
          on d.fulfillment_id = f.id
          and d.organization_id = f.organization_id
        where fl.organization_id = line.organization_id
          and fl.order_line_id = line.id
          and (d.outcome_status = 'DELIVERED' or f.status = 'DISPATCHED')
      ) as is_delivered_or_dispatched
    ${ownedShopperOrders(
      owner,
      sql`
        join orders.order_lines line
          on line.organization_id = o.organization_id
          and line.order_id = o.id
      `,
    )}
      and o.order_status <> 'CANCELLED'
      and line.cancelled_at is null
      and line.product_id = ${productId}::uuid
    order by is_delivered_or_dispatched desc, o.created_at desc, o.id desc, line.id desc
    limit 1
  `.execute(db);

  const latest = latestOrderRow.rows[0];
  if (!latest) {
    return {
      hasPurchased: false,
      latestOrder: null,
      canReview: false,
      existingReviewId: null,
      reviewStatus: null,
    };
  }

  const reviewRow = await sql<{
    review_id: string;
    moderation_status: string | null;
  }>`
    select
      r.id::text as review_id,
      latest_rev.moderation_status
    from reviews.reviews r
    left join lateral (
      select rev.moderation_status
      from reviews.review_revisions rev
      where rev.review_id = r.id
      order by rev.revision_number desc
      limit 1
    ) latest_rev on true
    where r.organization_id = ${owner.organizationId}::uuid
      and r.customer_id = ${owner.customerId}::uuid
      and r.product_id = ${productId}::uuid
      and r.lifecycle_status = 'ACTIVE'
    limit 1
  `.execute(db);

  const existing = reviewRow.rows[0];
  const isDeliveredOrDispatched = Boolean(latest.is_delivered_or_dispatched);

  return {
    hasPurchased: true,
    latestOrder: {
      id: latest.order_id,
      number: latest.order_number,
      displayReference: latest.display_reference,
      placedAt: latest.placed_at,
      orderLineId: latest.order_line_id,
      isDeliveredOrDispatched,
    },
    canReview: isDeliveredOrDispatched && !existing,
    existingReviewId: existing?.review_id ?? null,
    reviewStatus: asModerationStatus(existing?.moderation_status ?? null),
  };
}

/**
 * Verifies the authenticated shopper strictly owns the requested order line before
 * minting a 30-day review submission access token via the authoritative createReviewAccess helper.
 */
export async function issueShopperReviewAccess(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  orderLineId: string,
): Promise<ShopperReviewAccessResponseDto> {
  const ownership = await sql<{ id: string }>`
    select line.id::text
    ${ownedShopperOrders(
      owner,
      sql`
        join orders.order_lines line
          on line.organization_id = o.organization_id
          and line.order_id = o.id
      `,
    )}
      and o.order_status <> 'CANCELLED'
      and line.cancelled_at is null
      and line.id = ${orderLineId}::uuid
    limit 1
  `.execute(db);

  if (!ownership.rows.length) {
    throw new ReviewDomainError('NOT_FOUND', 'Eligible order item not found for this account.');
  }

  const access = await createReviewAccess(db, {
    organizationId: owner.organizationId,
    orderLineId,
    channel: 'MANUAL',
  });

  return {
    organizationId: owner.organizationId,
    accessToken: access.token,
    expiresAt: access.expiresAt,
  };
}
