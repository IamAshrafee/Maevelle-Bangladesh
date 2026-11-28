import type {
  HistoricalCostPostingPreviewDto,
  HistoricalStockCostReviewDto,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { valuationDigest } from './post-inventory-valuation.js';

export type HistoricalCostBucket = {
  id: string;
  category: HistoricalCostPostingPreviewDto['effects'][number]['category'];
  quantity: string;
  amount: string;
  locationId: string;
  destinationId: string | null;
  condition: string | null;
  fulfillmentId: string | null;
  assignmentId: string | null;
  linePath: string[];
  returnPath: string[];
};

// A returned unit is counted at its current position or subsequent disposition,
// rather than also remaining in the original sale's quantity.
export function sourceBuckets(organizationId: string, sourceId: string) {
  return sql`
    select p.id, 'ON_HAND'::text as category, p.remaining_quantity as quantity, p.location_id,
      null::uuid as destination_id,p.condition_code as condition,null::uuid as fulfillment_id,null::uuid as assignment_id
    from costing.pending_cost_positions p where p.organization_id=${organizationId} and p.unvalued_addition_id=${sourceId}
    union all
    select a.id,'IN_TRANSIT',a.dispatched_quantity-a.received_quantity-a.written_off_quantity,t.source_location_id,
      t.destination_location_id,null,null,null
    from costing.transfer_cost_allocations a join warehouse.transfer_lines l on l.organization_id=a.organization_id and l.id=a.transfer_line_id
    join warehouse.transfers t on t.organization_id=l.organization_id and t.id=l.transfer_id
    where a.organization_id=${organizationId} and a.unvalued_addition_id=${sourceId} and a.resolved_by_posting_id is null
    union all
    select pending.fulfillment_line_id,case when exists(select 1 from delivery.deliveries d
      where d.organization_id=f.organization_id and d.fulfillment_id=f.id and d.outcome_status='DELIVERED') then 'DELIVERED' else 'DISPATCHED' end,
      pending.quantity-coalesce((select sum(r.quantity) from costing.pending_return_costs r where r.organization_id=pending.organization_id
        and r.fulfillment_line_id=pending.fulfillment_line_id and r.unvalued_addition_id=pending.unvalued_addition_id),0),
      f.location_id,null,null,f.id,a.id
    from costing.pending_fulfillment_costs pending join fulfillment.fulfillment_lines l on l.organization_id=pending.organization_id and l.id=pending.fulfillment_line_id
    join fulfillment.fulfillments f on f.organization_id=l.organization_id and f.id=l.fulfillment_id
    left join costing.outbound_cost_assignments a on a.organization_id=f.organization_id and a.fulfillment_id=f.id
    where pending.organization_id=${organizationId} and pending.unvalued_addition_id=${sourceId}
    union all
    select m.id,'WRITTEN_OFF',m.quantity,m.from_location_id,null,m.from_condition_code,null,null
    from costing.inventory_cost_position_movements m where m.organization_id=${organizationId} and m.unvalued_addition_id=${sourceId} and m.movement_kind='WRITE_OFF'
  `;
}

export function valuationTree(organizationId: string, valuationId: string) {
  return sql`
    with recursive tree as (
      select id,original_quantity as quantity,false as restored,'{}'::uuid[] as line_path,'{}'::uuid[] as return_path from costing.cost_layers
      where organization_id=${organizationId} and (existing_stock_valuation_id=${valuationId} or historical_cost_posting_id=${valuationId})
      union all
      select r.id,r.quantity,true,parent.line_path||l.id,parent.return_path||r.id from tree parent join costing.outbound_cost_assignment_lines l
        on l.organization_id=${organizationId} and ((not parent.restored and l.cost_layer_id=parent.id) or (parent.restored and l.return_cost_layer_id=parent.id))
      join costing.return_cost_layers r on r.organization_id=l.organization_id and r.original_outbound_assignment_line_id=l.id
    ) select * from tree
  `;
}

export function correctionBuckets(organizationId: string, valuationId: string) {
  return sql`
    with tree as (${valuationTree(organizationId, valuationId)})
    select p.id,'ON_HAND'::text as category,p.remaining_quantity as quantity,p.location_id,
      null::uuid as destination_id,p.condition_code as condition,null::uuid as fulfillment_id,null::uuid as assignment_id,tree.line_path,tree.return_path
    from tree join costing.cost_layer_positions p on not tree.restored and p.organization_id=${organizationId} and p.cost_layer_id=tree.id
    union all
    select p.id,'ON_HAND',p.remaining_quantity,p.location_id,null,p.condition_code,null,null,tree.line_path,tree.return_path
    from tree join costing.return_cost_layer_positions p on tree.restored and p.organization_id=${organizationId} and p.return_cost_layer_id=tree.id
    union all
    select a.id,'IN_TRANSIT',a.dispatched_quantity-a.received_quantity-a.written_off_quantity,t.source_location_id,t.destination_location_id,null,null,null,tree.line_path,tree.return_path
    from tree join costing.transfer_cost_allocations a on a.organization_id=${organizationId}
      and ((not tree.restored and a.cost_layer_id=tree.id) or (tree.restored and a.return_cost_layer_id=tree.id))
    join warehouse.transfer_lines l on l.organization_id=a.organization_id and l.id=a.transfer_line_id
    join warehouse.transfers t on t.organization_id=l.organization_id and t.id=l.transfer_id
    union all
    select l.id,case when a.status='COGS_RECOGNIZED' then 'DELIVERED' else 'DISPATCHED' end,
      l.quantity-coalesce((select sum(r.quantity) from costing.return_cost_layers r where r.organization_id=l.organization_id and r.original_outbound_assignment_line_id=l.id),0),
      f.location_id,null,null,f.id,a.id,tree.line_path||l.id,tree.return_path
    from tree join costing.outbound_cost_assignment_lines l on l.organization_id=${organizationId}
      and ((not tree.restored and l.cost_layer_id=tree.id) or (tree.restored and l.return_cost_layer_id=tree.id))
    join costing.outbound_cost_assignments a on a.organization_id=l.organization_id and a.id=l.outbound_cost_assignment_id
    join fulfillment.fulfillments f on f.organization_id=a.organization_id and f.id=a.fulfillment_id
    union all
    select m.id,'WRITTEN_OFF',m.quantity,m.from_location_id,null,m.from_condition_code,null,null,tree.line_path,tree.return_path
    from tree join costing.inventory_cost_position_movements m on m.organization_id=${organizationId}
      and ((not tree.restored and m.cost_layer_id=tree.id) or (tree.restored and m.return_cost_layer_id=tree.id)) and m.movement_kind='WRITE_OFF'
  `;
}

export async function prepareHistoricalCost(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; reviewId: string },
  locations: readonly string[] | null,
) {
  const {
    rows: [review],
  } = await sql<
    HistoricalStockCostReviewDto & {
      itemId: string;
      locationId: string;
      condition: string;
      sourceDate: string;
      sourceQuantity: string;
      previousTotal: string;
      layerId: string | null;
    }
  >`select r.id,r.unvalued_addition_id as "sourceId",r.existing_valuation_id as "valuationId",r.historical_posting_id as "historicalPostingId",r.status,
      r.proposed_total::text as "proposedTotal",r.currency_code as currency,r.evidence_reference as "evidenceReference",r.reason,r.evidence_snapshot as "evidenceSnapshot",
      a.inventory_item_id as "itemId",a.location_id as "locationId",a.condition_code as condition,t.occurred_at::text as "sourceDate",
      coalesce(v.quantity,hp.quantity,a.quantity-coalesce((select sum(quantity) from costing.existing_stock_valuations
        where organization_id=a.organization_id and unvalued_addition_id=a.id),0))::text as "sourceQuantity",
      coalesce(layer.base_purchase_cost+(select coalesce(sum(delta_total_cost),0) from costing.cost_layer_adjustments where cost_layer_id=layer.id),0)::text as "previousTotal",layer.id as "layerId"
    from costing.historical_stock_cost_reviews r
    left join costing.existing_stock_valuations v on v.organization_id=r.organization_id and v.id=r.existing_valuation_id
    left join costing.historical_cost_postings hp on hp.organization_id=r.organization_id and hp.id=r.historical_posting_id
    join costing.unvalued_inventory_additions a on a.organization_id=r.organization_id and a.id=coalesce(r.unvalued_addition_id,v.unvalued_addition_id,hp.unvalued_addition_id)
    join inventory.inventory_transactions t on t.organization_id=a.organization_id and t.id=a.inventory_transaction_id
    left join costing.cost_layers layer on layer.organization_id=r.organization_id and (layer.existing_stock_valuation_id=v.id or layer.historical_cost_posting_id=hp.id)
    where r.organization_id=${input.organizationId} and r.id=${input.reviewId}::uuid
      and (${locations}::uuid[] is null or a.location_id=any(${locations}::uuid[]))`.execute(db);
  if (!review) throw new CostingDomainError('NOT_FOUND', 'The Finance review was not found.');
  if (
    review.sourceId &&
    'sourceQuantity' in review.evidenceSnapshot &&
    review.evidenceSnapshot.sourceQuantity !== review.sourceQuantity
  )
    throw new CostingDomainError(
      'CONFLICT',
      'The unresolved source quantity changed after submission. Dismiss this review and submit the amount for the remaining source.',
    );
  if (review.status !== 'OPEN')
    throw new CostingDomainError('CONFLICT', 'This review already has a decision.');
  const query = review.sourceId
    ? sql`select *, '{}'::uuid[] as line_path,'{}'::uuid[] as return_path from (${sourceBuckets(input.organizationId, review.sourceId)}) sources`
    : correctionBuckets(input.organizationId, (review.valuationId ?? review.historicalPostingId)!);
  const {
    rows: [state],
  } = await sql<{
    buckets: HistoricalCostBucket[];
    effects: HistoricalCostPostingPreviewDto['effects'];
    valid: boolean;
  }>`
    with buckets as (${query}), allocated as (
      select *, round((${review.proposedTotal}::numeric-${review.previousTotal}::numeric)*sum(quantity) over(order by category,id)/nullif(${review.sourceQuantity}::numeric,0),8)
        - round((${review.proposedTotal}::numeric-${review.previousTotal}::numeric)*(sum(quantity) over(order by category,id)-quantity)/nullif(${review.sourceQuantity}::numeric,0),8) as amount
      from buckets where quantity>0
    ), effects as (select category,sum(quantity)::text as quantity,sum(amount)::text as amount from allocated group by category)
    select coalesce((select jsonb_agg(jsonb_build_object('id',id,'category',category,'quantity',quantity::text,'amount',amount::text,
      'locationId',location_id,'destinationId',destination_id,'condition',condition,'fulfillmentId',fulfillment_id,'assignmentId',assignment_id,'linePath',line_path,'returnPath',return_path) order by category,id) from allocated),'[]'::jsonb) as buckets,
      coalesce((select jsonb_agg(to_jsonb(effects) order by category) from effects),'[]'::jsonb) as effects,
      coalesce((select sum(quantity)=${review.sourceQuantity}::numeric and min(quantity)>=0 and bool_and(${locations}::uuid[] is null or
        (location_id=any(${locations}::uuid[]) and (destination_id is null or destination_id=any(${locations}::uuid[])))) from buckets),false) as valid
  `.execute(db);
  if (!state?.valid)
    throw new CostingDomainError(
      'CONFLICT',
      'The entire source must reconcile and all affected locations must be within your Finance access.',
    );
  if (
    (!review.sourceId && review.previousTotal === review.proposedTotal) ||
    Number(review.sourceQuantity) <= 0
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'The proposed cost must change the current value.',
    );
  const {
    rows: [change],
  } = await sql<{
    value: string;
  }>`select (${review.proposedTotal}::numeric-${review.previousTotal}::numeric)::numeric(24,8)::text as value`.execute(
    db,
  );
  const preview: HistoricalCostPostingPreviewDto = {
    revision: valuationDigest([review, state]),
    kind: review.sourceId ? 'VALUE_SOURCE' : 'CORRECT_VALUATION',
    quantity: review.sourceQuantity,
    previousTotal: review.previousTotal,
    proposedTotal: review.proposedTotal,
    change: change!.value,
    currency: review.currency,
    effects: state.effects,
  };
  return { review, buckets: state.buckets, preview };
}
