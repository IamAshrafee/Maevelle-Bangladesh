import {
  checkoutDeliveryAreas,
  normalizeBanglaDigits,
  normalizeDisplayReference,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { normalizeCustomerPhone } from '../customer-identities.js';
import { decimal4Minor, decimal4Text, type PaginationMeta } from './types.js';

export { normalizeBanglaDigits };

export function normalizeManualOrderPhone(value: string): string {
  return normalizeCustomerPhone(normalizeBanglaDigits(value));
}

export interface ManualOrderLocationOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly locationType: string;
  readonly supportsPickup: boolean;
  readonly addressSummary: string | null;
  readonly availableUnits: number;
  readonly onHandUnits: number;
  readonly reservedUnits: number;
  readonly inStockSkuCount: number;
  readonly totalSkuCount: number;
}

export function formatWarehouseLocationAddress(addressJson: unknown): string | null {
  if (!addressJson || typeof addressJson !== 'object' || Array.isArray(addressJson)) return null;
  const record = addressJson as Record<string, unknown>;
  const parts = [
    record.addressLine1 ?? record.address_line_1 ?? record.street ?? record.line1,
    record.addressLine2 ?? record.address_line_2 ?? record.line2,
    record.area,
    record.city,
    record.district,
    record.postalCode ?? record.postal_code,
    record.countryCode ?? record.country_code,
  ]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * Lists only ACTIVE STOCK_HOLDING warehouse locations with live unit and SKU counts
 * so operators can pick a location without guessing where inventory sits.
 */
export async function listManualOrderLocations(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  allowedLocationIds?: readonly string[],
): Promise<readonly ManualOrderLocationOption[]> {
  if (allowedLocationIds && allowedLocationIds.length === 0) return [];

  const result = await sql<{
    id: string;
    code: string;
    name: string;
    location_type: string;
    address_json: unknown;
    supports_pickup: boolean;
    available_units: string;
    on_hand_units: string;
    reserved_units: string;
    in_stock_sku_count: string;
    total_sku_count: string;
  }>`
    select
      loc.id::text,
      loc.code,
      loc.name,
      loc.location_type,
      loc.address_json,
      exists (
        select 1 from warehouse.location_capabilities pc
        where pc.location_id = loc.id
          and pc.organization_id = loc.organization_id
          and pc.capability_code = 'CUSTOMER_PICKUP'
      ) as supports_pickup,
      coalesce(sum(greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0)), 0)::text as available_units,
      coalesce(sum(lvl.sellable_quantity + lvl.unavailable_quantity), 0)::text as on_hand_units,
      coalesce(sum(lvl.reserved_quantity), 0)::text as reserved_units,
      count(lvl.inventory_item_id) filter (where (lvl.sellable_quantity - lvl.reserved_quantity) > 0)::text as in_stock_sku_count,
      count(lvl.inventory_item_id)::text as total_sku_count
    from warehouse.locations loc
    join warehouse.location_capabilities cap
      on cap.location_id = loc.id
      and cap.organization_id = loc.organization_id
      and cap.capability_code = 'STOCK_HOLDING'
    left join inventory.inventory_levels lvl
      on lvl.location_id = loc.id
      and lvl.organization_id = loc.organization_id
    where loc.organization_id = ${organizationId}
      and loc.status = 'ACTIVE'
      ${
        allowedLocationIds !== undefined
          ? sql`and loc.id = any(${allowedLocationIds}::uuid[])`
          : sql``
      }
    group by loc.id, loc.code, loc.name, loc.location_type, loc.address_json
    order by coalesce(sum(greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0)), 0) desc, loc.name asc, loc.id asc
  `.execute(db);

  return result.rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    locationType: row.location_type,
    supportsPickup: row.supports_pickup,
    addressSummary: formatWarehouseLocationAddress(row.address_json),
    availableUnits: Number(row.available_units),
    onHandUnits: Number(row.on_hand_units),
    reservedUnits: Number(row.reserved_units),
    inStockSkuCount: Number(row.in_stock_sku_count),
    totalSkuCount: Number(row.total_sku_count),
  }));
}

export interface ManualOrderLocationStockBreakdown {
  readonly locationId: string;
  readonly locationName: string;
  readonly code: string;
  readonly availableQuantity: number;
}

export interface ManualOrderVariantOption {
  readonly id: string;
  readonly productId: string;
  readonly productTitle: string;
  readonly variantTitle: string | null;
  readonly sku: string;
  readonly barcode: string | null;
  readonly optionSummary: string;
  readonly categoryName: string | null;
  readonly primaryImageUrl: string | null;
  readonly unitPrice: string | null;
  readonly compareAtPrice: string | null;
  readonly estimatedCostAmount?: string | null;
  readonly currency: string;
  readonly availableQuantity: number | null;
  readonly onHandQuantity: number | null;
  readonly reservedQuantity: number | null;
  readonly totalAvailableAllLocations: number;
  readonly otherLocations: readonly ManualOrderLocationStockBreakdown[];
}

/**
 * Two-stage paginated variant lookup tailored for manual order creation.
 * Filters, sorts, and paginates variant IDs FIRST, then runs expensive media,
 * price, option, and multi-warehouse breakdown subqueries only for the returned page.
 * Supports `variantIds` for single-request stock refreshes when switching locations.
 */
export async function searchManualOrderVariants(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    locationId?: string | null | undefined;
    query?: string | null | undefined;
    variantIds?: readonly string[] | undefined;
    currency?: string | null | undefined;
    includeCost?: boolean | undefined;
    allowedLocationIds?: readonly string[] | undefined;
    page?: number | undefined;
    pageSize?: number | undefined;
  },
): Promise<{ items: readonly ManualOrderVariantOption[]; pagination: PaginationMeta }> {
  const currency = (input.currency?.trim() || 'BDT').toUpperCase();
  const hasBatchIds = Boolean(input.variantIds && input.variantIds.length > 0);
  const page = hasBatchIds ? 1 : Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = hasBatchIds
    ? Math.min(100, input.variantIds!.length)
    : Math.min(50, Math.max(6, Math.trunc(input.pageSize ?? 20)));
  const offset = (page - 1) * pageSize;
  const trimmed = input.query?.trim() ?? '';
  const queryPattern = trimmed ? `%${trimmed}%` : null;
  const locationId = input.locationId?.trim() || null;

  // Enforce location scope if caller is restricted to specific locations.
  const effectiveLocationId =
    locationId &&
    (input.allowedLocationIds === undefined || input.allowedLocationIds.includes(locationId))
      ? locationId
      : null;

  const result = await sql<{
    id: string;
    product_id: string;
    product_title: string;
    variant_title: string | null;
    sku: string;
    barcode: string | null;
    estimated_cost_amount: string | null;
    option_summary: string;
    category_name: string | null;
    primary_image_url: string | null;
    unit_price: string | null;
    compare_at_price: string | null;
    available_quantity: string | null;
    on_hand_quantity: string | null;
    reserved_quantity: string | null;
    total_available_all: string;
    other_locations: ManualOrderLocationStockBreakdown[];
    filtered_total: string;
  }>`
    with matched as (
      select
        v.id,
        v.product_id,
        v.organization_id,
        v.title as variant_title,
        v.sku,
        v.barcode,
        v.estimated_cost_amount,
        p.title as product_title,
        cat.name as category_name,
        item.id as inventory_item_id,
        loc_level.available_qty,
        loc_level.on_hand_qty,
        loc_level.reserved_qty,
        count(*) over() as filtered_total,
        row_number() over (
          order by
            case when ${trimmed} <> '' and (lower(v.sku) = lower(${trimmed}) or (v.barcode is not null and lower(v.barcode) = lower(${trimmed}))) then 0 else 1 end,
            case when ${effectiveLocationId}::uuid is not null and coalesce(loc_level.available_qty, 0) > 0 then 0 else 1 end,
            p.title asc,
            v.sku asc,
            v.id asc
        ) as sort_rank
      from catalog.product_variants v
      join catalog.products p
        on p.id = v.product_id and p.organization_id = v.organization_id
      join inventory.inventory_items item
        on item.variant_id = v.id and item.organization_id = v.organization_id and item.status = 'ACTIVE'
      left join catalog.categories cat
        on cat.id = p.primary_category_id and cat.organization_id = p.organization_id
      left join lateral (
        select
          greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0) as available_qty,
          (lvl.sellable_quantity + lvl.unavailable_quantity) as on_hand_qty,
          lvl.reserved_quantity as reserved_qty
        from inventory.inventory_levels lvl
        where lvl.organization_id = v.organization_id
          and lvl.inventory_item_id = item.id
          and ${effectiveLocationId}::uuid is not null
          and lvl.location_id = ${effectiveLocationId}::uuid
        limit 1
      ) loc_level on true
      where v.organization_id = ${input.organizationId}
        and v.status = 'ACTIVE'
        and p.status = 'ACTIVE'
        ${
          hasBatchIds
            ? sql`and v.id = any(${input.variantIds!}::uuid[])`
            : queryPattern
              ? sql`and (
                  p.title ilike ${queryPattern}
                  or coalesce(v.title, '') ilike ${queryPattern}
                  or v.sku ilike ${queryPattern}
                  or coalesce(v.barcode, '') ilike ${queryPattern}
                  or coalesce(cat.name, '') ilike ${queryPattern}
                  or exists (
                    select 1
                    from catalog.variant_option_values slink
                    join catalog.product_option_values sval
                      on sval.id = slink.option_value_id
                      and sval.organization_id = slink.organization_id
                    where slink.organization_id = v.organization_id
                      and slink.variant_id = v.id
                      and sval.display_value ilike ${queryPattern}
                  )
                )`
              : sql``
        }
    ),
    paged as (
      select * from matched
      order by sort_rank
      limit ${pageSize} offset ${offset}
    )
    select
      m.id::text,
      m.product_id::text,
      m.product_title,
      m.variant_title,
      m.sku,
      m.barcode,
      m.estimated_cost_amount::text,
      m.category_name,
      coalesce(
        (select string_agg(axis.name || ': ' || val.display_value, ' · ' order by axis.position, val.position)
         from catalog.variant_option_values link
         join catalog.product_option_axes axis on axis.id = link.option_axis_id
         join catalog.product_option_values val on val.id = link.option_value_id
         where link.organization_id = m.organization_id and link.variant_id = m.id),
        ''
      ) as option_summary,
      (select case
         when asset.visibility_class = 'PUBLIC' then '/api/media/public/' || asset.id::text || '?rendition=thumbnail'
         else '/api/admin/media/' || asset.id::text || '/content?rendition=thumbnail'
       end
       from catalog.product_media media
       join media.media_assets asset on asset.id = media.asset_id and asset.organization_id = media.organization_id
       where media.organization_id = m.organization_id
         and media.product_id = m.product_id
         and asset.status in ('READY', 'ARCHIVED')
         and (media.variant_id = m.id or media.variant_id is null)
       order by case when media.variant_id = m.id then 0 else 1 end, media.position asc
       limit 1
      ) as primary_image_url,
      current_price.amount::text as unit_price,
      current_price.compare_at_amount::text as compare_at_price,
      case when ${effectiveLocationId}::uuid is null then null else coalesce(m.available_qty, 0)::text end as available_quantity,
      case when ${effectiveLocationId}::uuid is null then null else coalesce(m.on_hand_qty, 0)::text end as on_hand_quantity,
      case when ${effectiveLocationId}::uuid is null then null else coalesce(m.reserved_qty, 0)::text end as reserved_quantity,
      coalesce(all_stock.total_available, 0)::text as total_available_all,
      coalesce(all_stock.other_locations, '[]'::jsonb) as other_locations,
      m.filtered_total::text
    from paged m
    left join lateral (
      select price.amount, price.compare_at_amount
      from pricing.price_definitions price
      where price.organization_id = m.organization_id
        and price.variant_id = m.id
        and price.currency_code = ${currency}
        and price.status = 'ACTIVE'
        and price.effective_from <= now()
        and (price.effective_to is null or price.effective_to > now())
      order by price.effective_from desc, price.id desc
      limit 1
    ) current_price on true
    left join lateral (
      select
        coalesce(sum(greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0)), 0) as total_available,
        coalesce(
          jsonb_agg(
            jsonb_build_object(
              'locationId', loc.id::text,
              'locationName', loc.name,
              'code', loc.code,
              'availableQuantity', greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0)::float
            )
            order by greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0) desc, loc.name asc
          ) filter (
            where greatest(lvl.sellable_quantity - lvl.reserved_quantity, 0) > 0
              and (${effectiveLocationId}::uuid is null or loc.id <> ${effectiveLocationId}::uuid)
          ),
          '[]'::jsonb
        ) as other_locations
      from inventory.inventory_levels lvl
      join warehouse.locations loc
        on loc.id = lvl.location_id
        and loc.organization_id = lvl.organization_id
        and loc.status = 'ACTIVE'
      join warehouse.location_capabilities cap
        on cap.location_id = loc.id
        and cap.organization_id = loc.organization_id
        and cap.capability_code = 'STOCK_HOLDING'
      where lvl.organization_id = m.organization_id
        and lvl.inventory_item_id = m.inventory_item_id
        ${
          input.allowedLocationIds !== undefined
            ? sql`and loc.id = any(${input.allowedLocationIds}::uuid[])`
            : sql``
        }
    ) all_stock on true
    order by m.sort_rank
  `.execute(db);

  const totalItems = Number(result.rows[0]?.filtered_total ?? 0);
  return {
    items: result.rows.map((row) => ({
      id: row.id,
      productId: row.product_id,
      productTitle: row.product_title,
      variantTitle: row.variant_title,
      sku: row.sku,
      barcode: row.barcode,
      optionSummary: row.option_summary,
      categoryName: row.category_name,
      primaryImageUrl: row.primary_image_url,
      unitPrice: row.unit_price,
      compareAtPrice: row.compare_at_price,
      ...(input.includeCost ? { estimatedCostAmount: row.estimated_cost_amount } : {}),
      currency,
      availableQuantity: row.available_quantity !== null ? Number(row.available_quantity) : null,
      onHandQuantity: row.on_hand_quantity !== null ? Number(row.on_hand_quantity) : null,
      reservedQuantity: row.reserved_quantity !== null ? Number(row.reserved_quantity) : null,
      totalAvailableAllLocations: Number(row.total_available_all),
      otherLocations: Array.isArray(row.other_locations) ? row.other_locations : [],
    })),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
    },
  };
}

export interface ManualOrderCustomerCandidate {
  readonly id: string;
  readonly customerNumber: string;
  readonly displayReference: string | null;
  readonly displayName: string;
  readonly status: string;
  readonly primaryPhone: string | null;
  readonly matchedPhone: string | null;
  readonly primaryEmail: string | null;
  readonly orderCount: number;
  readonly totalSpend: string;
  readonly lastOrderAt: string | null;
  readonly activeRestrictions: readonly string[];
  readonly matchReason: 'EXACT_PHONE' | 'PHONE' | 'DISPLAY_ID' | 'NAME' | 'EMAIL' | 'RECENT';
}

/**
 * Two-stage customer search & duplicate detection for Manual Order creation.
 *
 * - Ranks and limits matching customer IDs BEFORE aggregating order history and restrictions.
 * - In `duplicate-phone` and `duplicate-name` modes, includes BLOCKED/INACTIVE/MERGED profiles
 *   so operators are warned instead of accidentally creating a duplicate account.
 * - Surfaces `matchedPhone` when a secondary phone matched the search query.
 */
export async function searchManualOrderCustomers(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    query?: string | null | undefined;
    mode?: 'search' | 'duplicate-name' | 'duplicate-phone' | undefined;
    limit?: number | undefined;
    searchSensitive: boolean;
  },
): Promise<readonly ManualOrderCustomerCandidate[]> {
  const mode = input.mode ?? 'search';
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit ?? 12)));
  const rawQuery = input.query?.trim() ?? '';
  const asciiQuery = normalizeBanglaDigits(rawQuery);
  const digitsOnly = asciiQuery.replace(/\D/g, '');
  const normalizedRef = normalizeDisplayReference(rawQuery);
  const refSearchEnabled = normalizedRef.length >= 2 && /^[A-Z0-9]+$/.test(normalizedRef);

  let exactE164Phone: string | null = null;
  if (rawQuery) {
    try {
      exactE164Phone = normalizeManualOrderPhone(rawQuery);
    } catch {
      exactE164Phone = null;
    }
  }

  if (mode === 'duplicate-phone' && (!input.searchSensitive || !exactE164Phone)) {
    return [];
  }
  if (mode === 'duplicate-name' && rawQuery.length < 2) {
    return [];
  }

  const lowerPattern = `%${rawQuery.toLocaleLowerCase()}%`;
  const prefixLowerPattern = `${rawQuery.toLocaleLowerCase()}%`;
  const digitsPattern = digitsOnly.length >= 4 ? `%${digitsOnly}%` : null;
  const includeNonActive = mode === 'duplicate-phone' || mode === 'duplicate-name';

  const result = await sql<{
    id: string;
    customer_number: string;
    display_reference: string | null;
    display_name: string;
    status: string;
    primary_phone: string | null;
    matched_phone: string | null;
    primary_email: string | null;
    order_count: string;
    total_spend: string;
    last_order_at: Date | null;
    active_restrictions: string[] | null;
    match_reason: ManualOrderCustomerCandidate['matchReason'];
  }>`
    with candidates as (
      select
        c.id,
        c.organization_id,
        c.customer_number,
        c.display_reference,
        c.display_name,
        c.status,
        c.created_at,
        c.last_activity_at,
        exact_match.raw_value as exact_matched_phone,
        partial_match.raw_value as partial_matched_phone,
        case
          when ${rawQuery === ''} then 'RECENT'
          when exact_match.raw_value is not null then 'EXACT_PHONE'
          when ${refSearchEnabled} and (
            replace(coalesce(c.display_reference, ''), '-', '') = ${normalizedRef}
            or replace(coalesce(c.display_reference, ''), '-', '') like ${`%${normalizedRef}%`}
            or lower(c.customer_number) like ${lowerPattern}
          ) then 'DISPLAY_ID'
          when partial_match.raw_value is not null then 'PHONE'
          when lower(c.display_name) like ${lowerPattern} then 'NAME'
          when ${input.searchSensitive} and exists (
            select 1 from customers.customer_emails ce
            where ce.customer_id = c.id
              and lower(ce.normalized_value) like ${lowerPattern}
          ) then 'EMAIL'
          else 'RECENT'
        end as match_reason,
        case
          when exact_match.raw_value is not null then 0
          when ${refSearchEnabled} and replace(coalesce(c.display_reference, ''), '-', '') = ${normalizedRef} then 1
          when ${rawQuery !== ''} and lower(c.display_name) = lower(${rawQuery}) then 2
          when ${rawQuery !== ''} and lower(c.display_name) like ${prefixLowerPattern} then 3
          when c.status = 'ACTIVE' then 4
          else 5
        end as rank_order
      from customers.customers c
      left join lateral (
        select cp.raw_value
        from customers.customer_phones cp
        where ${input.searchSensitive && exactE164Phone !== null}
          and cp.organization_id = c.organization_id
          and cp.customer_id = c.id
          and cp.normalized_value = ${exactE164Phone ?? ''}
        order by cp.is_primary desc, cp.created_at asc
        limit 1
      ) exact_match on true
      left join lateral (
        select cp.raw_value
        from customers.customer_phones cp
        where ${input.searchSensitive && digitsPattern !== null && mode === 'search'}
          and cp.organization_id = c.organization_id
          and cp.customer_id = c.id
          and regexp_replace(cp.raw_value, '\\D', '', 'g') like ${digitsPattern ?? ''}
        order by cp.is_primary desc, cp.created_at asc
        limit 1
      ) partial_match on true
      where c.organization_id = ${input.organizationId}
        ${includeNonActive ? sql`and c.status <> 'ANONYMIZED'` : sql`and c.status = 'ACTIVE'`}
        and (
          ${
            mode === 'duplicate-phone'
              ? sql`exact_match.raw_value is not null`
              : mode === 'duplicate-name'
                ? sql`lower(c.display_name) like ${lowerPattern}`
                : rawQuery === ''
                  ? sql`true`
                  : sql`(
                      exact_match.raw_value is not null
                      or partial_match.raw_value is not null
                      or lower(c.display_name) like ${lowerPattern}
                      or lower(c.customer_number) like ${lowerPattern}
                      or (${refSearchEnabled} and replace(coalesce(c.display_reference, ''), '-', '') like ${`%${normalizedRef}%`})
                      or c.id::text = ${rawQuery}
                      or (${input.searchSensitive} and exists (
                        select 1 from customers.customer_emails ce
                        where ce.customer_id = c.id
                          and (lower(ce.raw_value) like ${lowerPattern} or lower(ce.normalized_value) like ${lowerPattern})
                      ))
                      or exists (
                        select 1 from orders.orders so
                        where so.organization_id = c.organization_id
                          and so.customer_id = c.id
                          and lower(so.order_number) like ${lowerPattern}
                      )
                    )`
          }
        )
      order by rank_order asc, c.last_activity_at desc nulls last, c.created_at desc, c.id desc
      limit ${limit}
    )
    select
      c.id::text,
      c.customer_number,
      c.display_reference,
      c.display_name,
      c.status,
      (select raw_value from customers.customer_phones p where p.customer_id = c.id order by is_primary desc, created_at, id limit 1) as primary_phone,
      coalesce(c.exact_matched_phone, c.partial_matched_phone) as matched_phone,
      (select raw_value from customers.customer_emails e where e.customer_id = c.id order by is_primary desc, created_at, id limit 1) as primary_email,
      stats.order_count,
      stats.total_spend,
      stats.last_order_at,
      restr.active_restrictions,
      c.match_reason
    from candidates c
    left join lateral (
      select
        count(*)::text as order_count,
        coalesce(sum(o.total_amount) filter (where o.order_status <> 'CANCELLED'), 0)::text as total_spend,
        max(o.created_at) as last_order_at
      from orders.orders o
      where o.organization_id = c.organization_id
        and (
          o.customer_id = c.id
          or o.customer_id in (
            select alias_customer_id from customers.customer_aliases
            where organization_id = c.organization_id and canonical_customer_id = c.id
          )
        )
    ) stats on true
    left join lateral (
      select array_agg(cr.restriction_type) as active_restrictions
      from customers.customer_restrictions cr
      where cr.organization_id = c.organization_id
        and (
          cr.customer_id = c.id
          or cr.customer_id in (
            select alias_customer_id from customers.customer_aliases
            where organization_id = c.organization_id and canonical_customer_id = c.id
          )
        )
        and cr.status = 'ACTIVE'
        and (cr.expires_at is null or cr.expires_at > now())
    ) restr on true
    order by c.rank_order asc, stats.last_order_at desc nulls last, c.created_at desc, c.id desc
  `.execute(db);

  return result.rows.map((row) => ({
    id: row.id,
    customerNumber: row.customer_number,
    displayReference: row.display_reference,
    displayName: row.display_name,
    status: row.status,
    primaryPhone: row.primary_phone,
    matchedPhone: row.matched_phone,
    primaryEmail: row.primary_email,
    orderCount: Number(row.order_count),
    totalSpend: row.total_spend,
    lastOrderAt: row.last_order_at ? row.last_order_at.toISOString() : null,
    activeRestrictions: row.active_restrictions ?? [],
    matchReason: row.match_reason,
  }));
}

export interface ManualOrderDeliveryRateSummary {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly amount: string;
  readonly currency: string;
  readonly allowedPaymentMethods: readonly ('COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL')[];
}

/**
 * Resolves exact active Inside Dhaka and Nationwide delivery rates (plus allowed payment methods)
 * using the same priority/depth/id rules as checkout and order placement.
 */
export async function getManualOrderDeliveryRates(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  currency = 'BDT',
): Promise<{
  dhaka: ManualOrderDeliveryRateSummary | null;
  nationwide: ManualOrderDeliveryRateSummary | null;
}> {
  const resolveOne = async (
    scope: 'dhaka' | 'nationwide',
  ): Promise<ManualOrderDeliveryRateSummary | null> => {
    const res = await sql<{
      id: string;
      name: string;
      flat_amount: string;
      currency_code: string;
      allowed_payment_methods: readonly ('COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL')[];
    }>`
      select id::text, name, flat_amount::text, currency_code, allowed_payment_methods
      from orders.delivery_pricing_rules
      where organization_id = ${organizationId}
        and status = 'ACTIVE'
        and country_code = 'BD'
        and currency_code = ${currency.toUpperCase()}
        and ${
          scope === 'dhaka'
            ? sql`geography_node_id = ${checkoutDeliveryAreas.dhaka.id}::uuid`
            : sql`geography_node_id is null`
        }
      order by priority desc, id asc
      limit 1
    `.execute(db);
    const row = res.rows[0];
    if (!row) return null;
    return {
      ruleId: row.id,
      ruleName: row.name,
      amount: row.flat_amount,
      currency: row.currency_code,
      allowedPaymentMethods: row.allowed_payment_methods ?? ['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL'],
    };
  };

  const [dhaka, nationwide] = await Promise.all([resolveOne('dhaka'), resolveOne('nationwide')]);
  return { dhaka, nationwide };
}

export interface ManualOrderCouponValidationResult {
  readonly valid: boolean;
  readonly code: string;
  readonly promotionId: string | null;
  readonly promotionName: string | null;
  readonly benefitType: 'FIXED_AMOUNT' | 'PERCENTAGE' | null;
  readonly benefitValue: string | null;
  readonly discountAmount: string | null;
  readonly reason: string | null;
}

/**
 * Validates a real coupon code against `promotions.coupon_codes`, active revision window,
 * usage limits, and minimum merchandise subtotal for manual order operators.
 * Read-only preview; never mutates promotion usage counts.
 */
export async function validateManualOrderCoupon(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    code: string;
    subtotal: string;
    customerId?: string | null | undefined;
  },
): Promise<ManualOrderCouponValidationResult> {
  const normalizedCode = input.code.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalizedCode) {
    return {
      valid: false,
      code: '',
      promotionId: null,
      promotionName: null,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: 'Enter a coupon code to validate.',
    };
  }

  const res = await sql<{
    promotion_id: string;
    promotion_name: string;
    promotion_status: string;
    coupon_status: string;
    starts_at: Date | null;
    ends_at: Date | null;
    benefit_type: string;
    benefit_value: string;
    minimum_merchandise_subtotal: string | null;
    usage_limit_total: number | null;
    usage_limit_per_customer: number | null;
    total_used: string;
    customer_used: string;
  }>`
    select
      p.id::text as promotion_id,
      p.name as promotion_name,
      p.status as promotion_status,
      c.status as coupon_status,
      p.starts_at,
      p.ends_at,
      r.benefit_type,
      r.benefit_value::text,
      r.minimum_merchandise_subtotal::text,
      c.usage_limit_total,
      c.usage_limit_per_customer,
      (select count(*) from promotions.promotion_usage u
       where u.organization_id = c.organization_id and u.coupon_code_id = c.id and u.status = 'COMMITTED')::text as total_used,
      (select count(*) from promotions.promotion_usage u
       where u.organization_id = c.organization_id and u.coupon_code_id = c.id and u.status = 'COMMITTED'
         and ${input.customerId ?? null}::uuid is not null and u.customer_id = ${input.customerId ?? null}::uuid)::text as customer_used
    from promotions.coupon_codes c
    join promotions.promotions p
      on p.id = c.promotion_id and p.organization_id = c.organization_id
    left join promotions.promotion_revisions r
      on r.promotion_id = p.id and r.organization_id = p.organization_id and r.status = 'ACTIVE'
    where c.organization_id = ${input.organizationId}
      and c.normalized_code = ${normalizedCode}
    limit 1
  `.execute(db);

  const row = res.rows[0];
  if (!row) {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: null,
      promotionName: null,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `Coupon "${normalizedCode}" was not found.`,
    };
  }
  if (row.coupon_status !== 'ACTIVE' || row.promotion_status !== 'ACTIVE') {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: row.promotion_id,
      promotionName: row.promotion_name,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `Coupon "${normalizedCode}" is currently inactive.`,
    };
  }
  const now = Date.now();
  if (row.starts_at && row.starts_at.getTime() > now) {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: row.promotion_id,
      promotionName: row.promotion_name,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `Coupon "${normalizedCode}" has not started yet.`,
    };
  }
  if (row.ends_at && row.ends_at.getTime() < now) {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: row.promotion_id,
      promotionName: row.promotion_name,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `Coupon "${normalizedCode}" has expired.`,
    };
  }
  if (row.usage_limit_total !== null && Number(row.total_used) >= row.usage_limit_total) {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: row.promotion_id,
      promotionName: row.promotion_name,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `Coupon "${normalizedCode}" has reached its usage limit.`,
    };
  }
  if (
    row.usage_limit_per_customer !== null &&
    input.customerId &&
    Number(row.customer_used) >= row.usage_limit_per_customer
  ) {
    return {
      valid: false,
      code: normalizedCode,
      promotionId: row.promotion_id,
      promotionName: row.promotion_name,
      benefitType: null,
      benefitValue: null,
      discountAmount: null,
      reason: `This customer has already used coupon "${normalizedCode}".`,
    };
  }

  const subtotalMinor = decimal4Minor(input.subtotal || '0');
  if (row.minimum_merchandise_subtotal) {
    const minMinor = decimal4Minor(row.minimum_merchandise_subtotal);
    if (subtotalMinor < minMinor) {
      return {
        valid: false,
        code: normalizedCode,
        promotionId: row.promotion_id,
        promotionName: row.promotion_name,
        benefitType: null,
        benefitValue: null,
        discountAmount: null,
        reason: `Minimum order subtotal of ${decimal4Text(minMinor)} required.`,
      };
    }
  }

  const benefitType: 'FIXED_AMOUNT' | 'PERCENTAGE' =
    row.benefit_type === 'PERCENTAGE_DISCOUNT' ? 'PERCENTAGE' : 'FIXED_AMOUNT';
  const benefitValueMinor = decimal4Minor(row.benefit_value);
  const computedMinor =
    benefitType === 'PERCENTAGE'
      ? (subtotalMinor * benefitValueMinor + 500_000n) / 1_000_000n
      : benefitValueMinor > subtotalMinor
        ? subtotalMinor
        : benefitValueMinor;

  return {
    valid: true,
    code: normalizedCode,
    promotionId: row.promotion_id,
    promotionName: row.promotion_name,
    benefitType,
    benefitValue: decimal4Text(benefitValueMinor),
    discountAmount: decimal4Text(computedMinor),
    reason: null,
  };
}
