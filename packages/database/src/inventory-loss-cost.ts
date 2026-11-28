import { sql, type Transaction } from 'kysely';
import type { DatabaseSchema } from './index.js';

/** Record an expense valuation alongside a real physical loss, without fabricating a cash payment. */
export async function recordInventoryLossCost(
  tx: Transaction<DatabaseSchema>,
  organizationId: string,
  movementId: string,
) {
  await sql`select layer.id from costing.cost_layers layer join costing.inventory_cost_position_movements movement
    on movement.organization_id=layer.organization_id and movement.cost_layer_id=layer.id
    where movement.organization_id=${organizationId} and movement.id=${movementId} for update of layer`.execute(
    tx,
  );
  await sql`select layer.id from costing.return_cost_layers layer join costing.inventory_cost_position_movements movement
    on movement.organization_id=layer.organization_id and movement.return_cost_layer_id=layer.id
    where movement.organization_id=${organizationId} and movement.id=${movementId} for update of layer`.execute(
    tx,
  );
  await sql`insert into costing.inventory_loss_cost_entries(organization_id,source_movement_id,inventory_transaction_id,quantity,amount,currency_code)
    select m.organization_id,m.id,m.inventory_transaction_id,m.quantity,
      round(m.quantity*coalesce(manual.remaining_cost/(manual.remaining_quantity+m.quantity),
        (layer.base_purchase_cost+(select coalesce(sum(delta_total_cost),0) from costing.cost_layer_adjustments
        where organization_id=m.organization_id and cost_layer_id=layer.id))/layer.original_quantity,
        restored.remaining_cost/(restored.remaining_quantity+m.quantity)),8),coalesce(layer.currency_code,returned.currency_code)
    from costing.inventory_cost_position_movements m
    left join costing.cost_layers layer on layer.organization_id=m.organization_id and layer.id=m.cost_layer_id
    left join costing.effective_return_cost_layers returned on returned.organization_id=m.organization_id and returned.id=m.return_cost_layer_id
    left join costing.manual_layer_balances manual on manual.organization_id=m.organization_id and manual.id=m.cost_layer_id
    left join costing.return_layer_balances restored on restored.organization_id=m.organization_id and restored.id=m.return_cost_layer_id
    where m.organization_id=${organizationId} and m.id=${movementId} and m.unvalued_addition_id is null and m.movement_kind='WRITE_OFF'
    on conflict(organization_id,source_movement_id) where posting_id is null do nothing`.execute(
    tx,
  );
}
