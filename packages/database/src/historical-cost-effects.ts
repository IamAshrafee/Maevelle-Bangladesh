import { sql, type Transaction } from 'kysely';
import {
  CostingDomainError,
  recognizeCogsForDeliveredFulfillmentInTransaction,
} from './costing.js';
import type { DatabaseSchema } from './index.js';
import { type prepareHistoricalCost } from './historical-cost-state.js';

type State = Awaited<ReturnType<typeof prepareHistoricalCost>>;

export async function valueHistoricalSource(
  tx: Transaction<DatabaseSchema>,
  organizationId: string,
  postingId: string,
  state: State,
) {
  const { review, preview, buckets } = state;
  const {
    rows: [layer],
  } = await sql<{ id: string }>`insert into costing.cost_layers
    (organization_id,historical_cost_posting_id,inventory_item_id,location_id,condition_code,original_quantity,base_purchase_cost,currency_code,cost_state,received_at)
    values (${organizationId},${postingId},${review.itemId},${review.locationId},${review.condition},${preview.quantity}::numeric,
      ${preview.proposedTotal}::numeric,${preview.currency},'FINALIZED',${review.sourceDate}::timestamptz) returning id`.execute(
    tx,
  );
  for (const bucket of buckets) {
    if (bucket.category === 'ON_HAND') {
      await sql`insert into costing.cost_layer_positions(organization_id,cost_layer_id,location_id,condition_code,remaining_quantity)
        values (${organizationId},${layer!.id},${bucket.locationId},${bucket.condition},${bucket.quantity}::numeric)`.execute(
        tx,
      );
    } else if (bucket.category === 'IN_TRANSIT') {
      await sql`insert into costing.transfer_cost_allocations(organization_id,transfer_line_id,dispatch_inventory_transaction_id,cost_layer_id,dispatched_quantity)
        select organization_id,transfer_line_id,dispatch_inventory_transaction_id,${layer!.id},${bucket.quantity}::numeric
        from costing.transfer_cost_allocations where organization_id=${organizationId} and id=${bucket.id}`.execute(
        tx,
      );
    } else if (bucket.category === 'WRITTEN_OFF') {
      await sql`insert into costing.inventory_cost_position_movements(organization_id,inventory_transaction_id,movement_kind,cost_layer_id,from_location_id,from_condition_code,quantity)
        select organization_id,inventory_transaction_id,movement_kind,${layer!.id},from_location_id,from_condition_code,quantity
        from costing.inventory_cost_position_movements where organization_id=${organizationId} and id=${bucket.id}`.execute(
        tx,
      );
    } else {
      const {
        rows: [assignment],
      } = await sql<{
        id: string;
        status: string;
        currency: string;
      }>`insert into costing.outbound_cost_assignments(organization_id,fulfillment_id,total_cost,currency_code)
        values (${organizationId},${bucket.fulfillmentId},0,${preview.currency})
        on conflict(fulfillment_id) do update set fulfillment_id=excluded.fulfillment_id
        returning id,status,currency_code as currency`.execute(tx);
      if (assignment!.currency !== preview.currency)
        throw new CostingDomainError(
          'CONFLICT',
          'The fulfillment already contains costs in another currency.',
        );
      await sql`insert into costing.outbound_cost_assignment_lines(organization_id,outbound_cost_assignment_id,fulfillment_line_id,cost_layer_id,quantity,unit_cost,total_cost)
        values (${organizationId},${assignment!.id},${bucket.id},${layer!.id},${bucket.quantity}::numeric,
          round(${preview.proposedTotal}::numeric/${preview.quantity}::numeric,8),${bucket.amount}::numeric)`.execute(
        tx,
      );
      await sql`update costing.outbound_cost_assignments set total_cost=total_cost+${bucket.amount}::numeric where organization_id=${organizationId} and id=${assignment!.id}`.execute(
        tx,
      );
    }
  }
  // Supplement immutable original recognition once for each affected fulfillment.
  await sql`insert into costing.historical_cogs_entries(organization_id,posting_id,outbound_assignment_id,total_cost,currency_code)
    select ${organizationId},${postingId},a.id,sum(l.total_cost),${preview.currency}
    from costing.outbound_cost_assignment_lines l join costing.outbound_cost_assignments a
      on a.organization_id=l.organization_id and a.id=l.outbound_cost_assignment_id
    where l.organization_id=${organizationId} and l.cost_layer_id=${layer!.id} and a.status='COGS_RECOGNIZED' group by a.id`.execute(
    tx,
  );
  await sql`update costing.pending_cost_positions set remaining_quantity=0,version=version+1,updated_at=now()
    where organization_id=${organizationId} and unvalued_addition_id=${review.sourceId} and remaining_quantity>0`.execute(
    tx,
  );
  await sql`update costing.transfer_cost_allocations set resolved_by_posting_id=${postingId},updated_at=now()
    where organization_id=${organizationId} and unvalued_addition_id=${review.sourceId} and resolved_by_posting_id is null`.execute(
    tx,
  );
  // Recognize once per fulfillment, after all its lines have been extended.
  for (const fulfillmentId of new Set(
    buckets.filter((b) => b.category === 'DELIVERED').map((b) => b.fulfillmentId!),
  )) {
    await recognizeCogsForDeliveredFulfillmentInTransaction(tx, {
      organizationId,
      fulfillmentId,
      historicalPostingId: postingId,
    });
  }
}

export async function correctHistoricalValuation(
  tx: Transaction<DatabaseSchema>,
  organizationId: string,
  actorId: string,
  postingId: string,
  state: State,
) {
  const { review, preview } = state;
  const {
    rows: [correction],
  } = await sql<{ id: string }>`insert into costing.existing_stock_valuation_corrections
    (organization_id,valuation_id,historical_posting_id,review_posting_id,previous_total,corrected_total,evidence_reference,reason,posted_by)
    values (${organizationId},${review.valuationId},${review.historicalPostingId ?? null},${postingId},${preview.previousTotal}::numeric,${preview.proposedTotal}::numeric,
      ${review.evidenceReference},${review.reason},${actorId}) returning id`.execute(tx);
  const {
    rows: [adjustment],
  } = await sql<{ id: string }>`insert into costing.cost_layer_adjustments
    (organization_id,cost_layer_id,existing_stock_correction_id,delta_total_cost,reason)
    values (${organizationId},${review.layerId},${correction!.id},${preview.change}::numeric,'ADJUSTMENT') returning id`.execute(
    tx,
  );
  const allocations = JSON.stringify(state.buckets);
  // Every leaf carries its ancestor line and return IDs. Summing those exact
  // leaf allocations preserves the remainder through arbitrarily many returns.
  await sql`insert into costing.historical_return_cost_adjustments(organization_id,posting_id,return_layer_id,amount)
    select ${organizationId},${postingId},path.id::uuid,sum((leaf->>'amount')::numeric)
    from jsonb_array_elements(${allocations}::jsonb) leaf
    cross join lateral jsonb_array_elements_text(leaf->'returnPath') path(id) group by path.id`.execute(
    tx,
  );
  await sql`insert into costing.historical_line_cost_adjustments(organization_id,posting_id,line_id,cost_layer_adjustment_id,amount)
    select ${organizationId},${postingId},path.id::uuid,${adjustment!.id},sum((leaf->>'amount')::numeric)
    from jsonb_array_elements(${allocations}::jsonb) leaf
    cross join lateral jsonb_array_elements_text(leaf->'linePath') path(id) group by path.id`.execute(
    tx,
  );
  const invalid =
    await sql`select id from costing.effective_outbound_cost_lines where organization_id=${organizationId} and effective_total_cost<0
    union all select id from costing.effective_return_cost_layers where organization_id=${organizationId} and effective_total_cost<0 limit 1`.execute(
      tx,
    );
  if (invalid.rows.length)
    throw new CostingDomainError(
      'CONFLICT',
      'The corrected amount would make a downstream cost negative after rounding. Review the source allocation.',
    );
  // Pending orders recognize these adjustments when delivery succeeds.
  await sql`insert into costing.outbound_cost_assignment_adjustments(organization_id,outbound_cost_assignment_line_id,cost_layer_adjustment_id,amount)
    select ${organizationId},l.id,${adjustment!.id},a.amount
    from costing.historical_line_cost_adjustments a join costing.outbound_cost_assignment_lines l on l.organization_id=a.organization_id and l.id=a.line_id
    join costing.outbound_cost_assignments assignment on assignment.organization_id=l.organization_id and assignment.id=l.outbound_cost_assignment_id
    where a.posting_id=${postingId} and assignment.status='PENDING_SALE_OUTCOME'`.execute(tx);
  await sql`insert into costing.historical_cogs_entries(organization_id,posting_id,outbound_assignment_id,total_cost,currency_code)
    select ${organizationId},${postingId},l.outbound_cost_assignment_id,
      sum(a.amount-coalesce((select sum(r.amount) from costing.historical_return_cost_adjustments r
        join costing.return_cost_layers returned on returned.organization_id=r.organization_id and returned.id=r.return_layer_id
        where r.posting_id=${postingId} and returned.original_outbound_assignment_line_id=l.id),0)),${preview.currency}
    from costing.historical_line_cost_adjustments a join costing.outbound_cost_assignment_lines l on l.organization_id=a.organization_id and l.id=a.line_id
    join costing.outbound_cost_assignments assignment on assignment.organization_id=l.organization_id and assignment.id=l.outbound_cost_assignment_id
    where a.posting_id=${postingId} and assignment.status='COGS_RECOGNIZED' group by l.outbound_cost_assignment_id`.execute(
    tx,
  );
}

export async function recordHistoricalLosses(
  tx: Transaction<DatabaseSchema>,
  organizationId: string,
  postingId: string,
  state: State,
) {
  for (const b of state.buckets.filter((b) => b.category === 'WRITTEN_OFF')) {
    await sql`insert into costing.inventory_loss_cost_entries(organization_id,posting_id,source_movement_id,inventory_transaction_id,quantity,amount,currency_code)
      select ${organizationId},${postingId},id,inventory_transaction_id,${b.quantity}::numeric,${b.amount}::numeric,${state.preview.currency}
      from costing.inventory_cost_position_movements where organization_id=${organizationId} and id=${b.id}`.execute(
      tx,
    );
  }
}
