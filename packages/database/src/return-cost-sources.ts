import { sql, type Transaction } from 'kysely';

import type { DatabaseSchema } from './index.js';

type ReturnCostSlice =
  | {
      kind: 'PRICED';
      sourceId: string;
      quantity: string;
      unitCost: string;
      exactTotal: string | null;
      currency: string;
      assignmentId: string;
      recognized: boolean;
    }
  | { kind: 'PENDING'; sourceId: string; quantity: string };

export async function readReturnCostSlices(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; fulfillmentLineId: string; quantity: string },
) {
  // The caller holds the fulfillment line lock across receipt preparation and posting.
  const result = await sql<{
    covered: boolean;
    slices: ReturnCostSlice[];
  }>`
    with sources as (
      select 0 as priority, line.id as source_id, line.created_at,
        line.quantity - returned.quantity as available,
        line.quantity as source_quantity, returned.quantity as returned_quantity,
        case when original.existing_stock_valuation_id is not null or restored.exact_total_cost is not null then line.total_cost end as exact_total,
        jsonb_build_object('kind', 'PRICED', 'sourceId', line.id, 'unitCost', line.unit_cost::text,
          'currency', assignment.currency_code, 'assignmentId', assignment.id,
          'recognized', assignment.status = 'COGS_RECOGNIZED') as evidence
      from costing.outbound_cost_assignment_lines line
      join costing.outbound_cost_assignments assignment
        on assignment.organization_id = line.organization_id and assignment.id = line.outbound_cost_assignment_id
      left join costing.cost_layers original on original.organization_id=line.organization_id and original.id=line.cost_layer_id
      left join costing.return_cost_layers restored on restored.organization_id=line.organization_id and restored.id=line.return_cost_layer_id
      cross join lateral (select coalesce(sum(quantity),0) as quantity from costing.return_cost_layers
        where organization_id=line.organization_id and original_outbound_assignment_line_id=line.id) returned
      where line.organization_id = ${input.organizationId} and line.fulfillment_line_id = ${input.fulfillmentLineId}
      union all
      select 1, pending.unvalued_addition_id, source.occurred_at,
        pending.quantity - coalesce((select sum(quantity) from costing.pending_return_costs returned
          where returned.organization_id = pending.organization_id and returned.fulfillment_line_id = pending.fulfillment_line_id
            and returned.unvalued_addition_id = pending.unvalued_addition_id), 0),
        null, null, null, jsonb_build_object('kind', 'PENDING', 'sourceId', pending.unvalued_addition_id)
      from costing.pending_fulfillment_costs pending
      join costing.unvalued_inventory_additions addition
        on addition.organization_id = pending.organization_id and addition.id = pending.unvalued_addition_id
      join inventory.inventory_transactions source
        on source.organization_id = addition.organization_id and source.id = addition.inventory_transaction_id
      where pending.organization_id = ${input.organizationId} and pending.fulfillment_line_id = ${input.fulfillmentLineId}
    ), allocated as (
      select *, least(available, ${input.quantity}::numeric - coalesce(sum(available) over (
        order by priority, created_at, source_id rows between unbounded preceding and 1 preceding
      ), 0)) as take
      from sources where available > 0
    )
    select coalesce(sum(take), 0) = ${input.quantity}::numeric as covered,
      coalesce(jsonb_agg(evidence || jsonb_build_object('quantity', take::text, 'exactTotal', (
        round(exact_total * (returned_quantity + take) / source_quantity, 8)
          - round(exact_total * returned_quantity / source_quantity, 8))::text)
        order by priority, created_at, source_id), '[]'::jsonb) as slices
    from allocated where take > 0
  `.execute(tx);
  return result.rows[0]!;
}
