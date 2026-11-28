import type {
  InventoryValuationDetailDto,
  InventoryValuationPositionDto,
  InventoryValuationQueueDto,
} from '@maevelle/contracts';
import { sql, type Kysely, type RawBuilder } from 'kysely';

import type { DatabaseSchema } from './index.js';
import { joinLatestValuationVerification } from './valuation-verification.js';
import { historicalReviewFields, historicalSourceQuantities } from './historical-stock-cost.js';

// Both the live worklist and Integrity compare the same cost-layer quantities with on-hand stock.
export const joinValuationCoverage = sql`
    cross join lateral (
      select coalesce(sum(slices.quantity), 0) as quantity from (
        select pos.remaining_quantity as quantity
        from costing.cost_layers layer
        join costing.cost_layer_positions pos on pos.organization_id = layer.organization_id
          and pos.cost_layer_id = layer.id
        where layer.organization_id = level.organization_id
          and layer.inventory_item_id = level.inventory_item_id
          and pos.location_id = level.location_id and pos.condition_code = level.condition_code
        union all
        select pos.remaining_quantity as quantity
        from costing.return_cost_layers layer
        join costing.return_cost_layer_positions pos on pos.organization_id = layer.organization_id
          and pos.return_cost_layer_id = layer.id
        where layer.organization_id = level.organization_id
          and layer.inventory_item_id = level.inventory_item_id
          and pos.location_id = level.location_id and pos.condition_code = level.condition_code
      ) slices
    ) coverage
`;

function positionCoverage(organizationId: string, filter: RawBuilder<unknown>) {
  return sql`
    select level.id as "positionId", item.id as "inventoryItemId", variant.sku,
      product.title as "productTitle", location.id as "locationId",
      location.name as "locationName", level.condition_code as condition,
      level.quantity as on_hand, coverage.quantity as valued
    from inventory.inventory_level_conditions level
    join inventory.inventory_items item
      on item.organization_id = level.organization_id and item.id = level.inventory_item_id
    join catalog.product_variants variant
      on variant.organization_id = item.organization_id and variant.id = item.variant_id
    join catalog.products product
      on product.organization_id = variant.organization_id and product.id = variant.product_id
    join warehouse.locations location
      on location.organization_id = level.organization_id and location.id = level.location_id
    ${joinValuationCoverage}
    where level.organization_id = ${organizationId} and ${filter}
  `;
}

export async function findInventoryValuationDiscrepancies(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
) {
  return sql<{ id: string; onHand: string; valued: string; difference: string; missing: boolean }>`
    select level.id, level.quantity::text as "onHand", coverage.quantity::text as valued,
      abs(level.quantity - coverage.quantity)::text as difference,
      level.quantity > coverage.quantity as missing
    from inventory.inventory_level_conditions level
    ${joinValuationCoverage}
    where level.organization_id = ${organizationId} and level.quantity <> coverage.quantity
  `.execute(db);
}

const positionFields = sql`
  "positionId", "inventoryItemId", sku, "productTitle", "locationId", "locationName", condition,
  on_hand::text as "onHandQuantity", valued::text as "valuedQuantity",
  greatest(on_hand - valued, 0)::text as "unvaluedQuantity",
  greatest(valued - on_hand, 0)::text as "excessValuedQuantity"
`;

export async function listInventoryValuationQueue(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryItemId?: string;
    locationId?: string;
    allowedLocationIds?: readonly string[] | undefined;
    condition?: string;
    search?: string;
    historical?: boolean;
    awaitingFinanceReview?: boolean;
    page: number;
    pageSize: number;
  },
): Promise<InventoryValuationQueueDto> {
  const { organizationId, page, pageSize } = input;
  const search = input.search?.trim() ?? '';
  const coverage = positionCoverage(
    organizationId,
    sql`
    (${input.inventoryItemId ?? null}::uuid is null or item.id = ${input.inventoryItemId ?? null}::uuid)
    and (${input.locationId ?? null}::uuid is null or location.id = ${input.locationId ?? null}::uuid)
    and (${input.allowedLocationIds ?? null}::uuid[] is null or location.id = any(${input.allowedLocationIds ?? null}::uuid[]))
    and (${input.condition ?? null}::text is null or level.condition_code = ${input.condition ?? null})
    and (strpos(lower(variant.sku), lower(${search})) > 0
      or strpos(lower(product.title), lower(${search})) > 0
      or strpos(lower(location.name), lower(${search})) > 0)
  `,
  );
  const matches = input.awaitingFinanceReview
    ? sql`exists (select 1 from costing.historical_stock_cost_reviews review
      join costing.unvalued_inventory_additions origin on origin.organization_id=review.organization_id
        and origin.id=coalesce(review.unvalued_addition_id,(select unvalued_addition_id from costing.existing_stock_valuations valuation
          where valuation.organization_id=review.organization_id and valuation.id=review.existing_valuation_id),
          (select unvalued_addition_id from costing.historical_cost_postings posted where posted.organization_id=review.organization_id and posted.id=review.historical_posting_id))
      where review.organization_id=${organizationId} and review.stock_position_id=position."positionId" and review.status='OPEN'
        and (${input.allowedLocationIds ?? null}::uuid[] is null or origin.location_id=any(${input.allowedLocationIds ?? null}::uuid[])))`
    : input.historical
      ? sql`(exists (select 1 from costing.existing_stock_valuations valuation where valuation.organization_id=${organizationId} and valuation.stock_position_id=position."positionId")
          or exists (select 1 from costing.historical_stock_cost_reviews review where review.organization_id=${organizationId} and review.stock_position_id=position."positionId")
          or exists (select 1 from costing.unvalued_inventory_additions addition
            ${historicalSourceQuantities(input.allowedLocationIds ?? null)}
            where addition.organization_id=${organizationId} and addition.inventory_item_id=position."inventoryItemId"
              and addition.location_id=position."locationId" and addition.condition_code=position.condition
              and consumed.unresolved>0))`
      : sql`on_hand > valued`;
  const result = await sql<{ items: InventoryValuationPositionDto[]; totalCount: number }>`
    with outstanding as materialized (
      select ${positionFields} from (${coverage}) position where ${matches}
    ), page_rows as (
      select * from outstanding
      order by sku, "locationName", condition, "positionId"
      limit ${pageSize} offset ${(page - 1) * pageSize}
    )
    select coalesce((select jsonb_agg(to_jsonb(row) order by sku, "locationName", condition, "positionId")
      from page_rows row), '[]'::jsonb) as items,
      (select count(*)::int from outstanding) as "totalCount"
  `.execute(db);
  return { ...result.rows[0]!, page, pageSize };
}

export async function getInventoryValuationDetail(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    positionId: string;
    allowedLocationIds?: readonly string[] | undefined;
  },
): Promise<InventoryValuationDetailDto | undefined> {
  const position = positionCoverage(
    input.organizationId,
    sql`level.id = ${input.positionId}::uuid
      and (${input.allowedLocationIds ?? null}::uuid[] is null or level.location_id = any(${input.allowedLocationIds ?? null}::uuid[]))`,
  );
  const result = await sql<InventoryValuationDetailDto>`
    with position as (${position}), sources as materialized (
      select addition.id, txn.id as "transactionId", txn.transaction_number as "transactionNumber",
        addition.reason_code as "reasonCode", txn.occurred_at as "occurredAt",
        addition.quantity::text as "originalQuantity", origin.name as "originalLocationName",
        pending.remaining_quantity::text as "tracedOnHandQuantity",
        pending.remaining_quantity as traced_quantity,
        (${input.allowedLocationIds ?? null}::uuid[] is null or origin.id = any(${input.allowedLocationIds ?? null}::uuid[])) as source_in_scope
      from position
      join costing.unvalued_inventory_additions addition on addition.organization_id = ${input.organizationId}
        and addition.inventory_item_id = position."inventoryItemId"
      join inventory.inventory_transactions txn
        on txn.organization_id = addition.organization_id and txn.id = addition.inventory_transaction_id
      join warehouse.locations origin on origin.organization_id = addition.organization_id and origin.id = addition.location_id
      left join costing.pending_cost_positions pending
        on pending.organization_id = addition.organization_id and pending.unvalued_addition_id = addition.id
        and pending.location_id = position."locationId" and pending.condition_code = position.condition
      where pending.remaining_quantity > 0
        or (addition.location_id = position."locationId" and addition.condition_code = position.condition)
    ), recent as (
      select * from sources where source_in_scope order by coalesce(traced_quantity, 0)>0 desc, "occurredAt" desc, id desc limit 20
    ), totals as (
      select count(*) filter (where source_in_scope)::int as source_count, coalesce(sum(traced_quantity), 0) as traced from sources
    )
    select (select to_jsonb(fields) from (select ${positionFields} from position) fields) as position,
      coalesce((select jsonb_agg(to_jsonb(recent) - 'traced_quantity' - 'source_in_scope' order by coalesce(traced_quantity, 0)>0 desc, "occurredAt" desc, id desc) from recent), '[]'::jsonb) as sources,
      totals.source_count as "sourceCount", totals.traced::text as "tracedPendingQuantity",
      greatest(position.on_hand - position.valued - totals.traced, 0)::text as "unattributedPendingQuantity",
      coalesce((select jsonb_agg(to_jsonb(history) order by "postedAt" desc, id desc) from (
        select valuation.id, valuation.quantity::text, valuation.total_cost::text as "totalCost",
          valuation.currency_code as currency, valuation.evidence_reference as "evidenceReference",
          valuation.created_at as "postedAt", run.status as "verificationStatus",
          exists (select 1 from costing.cost_layers layer
            join costing.cost_layer_positions pos on pos.organization_id=layer.organization_id and pos.cost_layer_id=layer.id
            where layer.organization_id=valuation.organization_id and layer.existing_stock_valuation_id=valuation.id
              and pos.location_id=position."locationId" and pos.condition_code=position.condition
              and pos.remaining_quantity=layer.original_quantity) as "correctionEligible",
          coalesce((select jsonb_agg(to_jsonb(correction) order by "postedAt" desc, id desc) from (
            select item.id, item.previous_total::text as "previousTotal", item.corrected_total::text as "correctedTotal",
              valuation.currency_code as currency, item.evidence_reference as "evidenceReference", item.reason, item.created_at as "postedAt"
            from costing.existing_stock_valuation_corrections item
            where item.organization_id=valuation.organization_id and item.valuation_id=valuation.id
            order by item.created_at desc, item.id desc limit 20
          ) correction), '[]'::jsonb) as corrections
        from costing.existing_stock_valuations valuation
        ${joinLatestValuationVerification}
        join costing.unvalued_inventory_additions addition on addition.organization_id = valuation.organization_id and addition.id = valuation.unvalued_addition_id
        where valuation.organization_id = ${input.organizationId} and valuation.stock_position_id = position."positionId"
          and (${input.allowedLocationIds ?? null}::uuid[] is null or addition.location_id = any(${input.allowedLocationIds ?? null}::uuid[]))
        order by valuation.created_at desc, valuation.id desc limit 20
      ) history), '[]'::jsonb) as postings,
      coalesce((select jsonb_agg(to_jsonb(history)) from (
        select addition.id as "sourceId", addition.inventory_transaction_id as "transactionId",
          consumed.sold::text as "soldQuantity", consumed.written_off::text as "writtenOffQuantity", consumed.unresolved::text as "pendingSourceQuantity"
        from costing.unvalued_inventory_additions addition
        ${historicalSourceQuantities(input.allowedLocationIds ?? null)}
        where addition.organization_id=${input.organizationId} and addition.inventory_item_id=position."inventoryItemId"
          and addition.location_id=position."locationId" and addition.condition_code=position.condition
          and consumed.unresolved>0
        order by addition.created_at desc, addition.id desc limit 20
      ) history), '[]'::jsonb) as "historicalSources",
      coalesce((select jsonb_agg(to_jsonb(history)) from (
        select ${historicalReviewFields} from costing.historical_stock_cost_reviews review
        where review.organization_id=${input.organizationId} and review.stock_position_id=position."positionId"
          and (${input.allowedLocationIds ?? null}::uuid[] is null or exists (select 1 from costing.unvalued_inventory_additions addition
            where addition.organization_id=review.organization_id and addition.location_id=any(${input.allowedLocationIds ?? null}::uuid[])
            and addition.id=coalesce(review.unvalued_addition_id,(select unvalued_addition_id from costing.existing_stock_valuations valuation
              where valuation.organization_id=review.organization_id and valuation.id=review.existing_valuation_id),
              (select unvalued_addition_id from costing.historical_cost_postings posted where posted.organization_id=review.organization_id and posted.id=review.historical_posting_id))))
        order by (review.status='OPEN') desc, review.created_at desc, review.id desc limit 20
      ) history), '[]'::jsonb) as "historicalReviews"
    from position cross join totals
  `.execute(db);
  return result.rows[0];
}

export function findPendingCostQuantityDiscrepancies(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
) {
  return sql<{ id: string }>`
    select addition.id from costing.unvalued_inventory_additions addition
    where addition.organization_id = ${organizationId}
      and not exists(select 1 from costing.historical_cost_postings posted where posted.organization_id=addition.organization_id and posted.unvalued_addition_id=addition.id)
      and exists (select 1 from costing.pending_cost_positions position
        where position.organization_id = addition.organization_id and position.unvalued_addition_id = addition.id)
      and addition.quantity <>
        coalesce((select sum(remaining_quantity) from costing.pending_cost_positions
          where organization_id = addition.organization_id and unvalued_addition_id = addition.id), 0)
        + coalesce((select sum(dispatched_quantity - received_quantity - written_off_quantity)
          from costing.transfer_cost_allocations where organization_id = addition.organization_id
            and unvalued_addition_id = addition.id), 0)
        + coalesce((select sum(quantity) from costing.inventory_cost_position_movements
          where organization_id = addition.organization_id and unvalued_addition_id = addition.id
            and movement_kind = 'WRITE_OFF'), 0)
        + coalesce((select sum(quantity) from costing.pending_fulfillment_costs
          where organization_id = addition.organization_id and unvalued_addition_id = addition.id), 0)
        - coalesce((select sum(quantity) from costing.pending_return_costs
          where organization_id = addition.organization_id and unvalued_addition_id = addition.id), 0)
        + coalesce((select sum(quantity) from costing.existing_stock_valuations
          where organization_id = addition.organization_id and unvalued_addition_id = addition.id), 0)
  `.execute(db);
}
