import assert from 'node:assert/strict';

import { sql } from 'kysely';

import type { UpgradeCase } from './upgrade-cases.js';

export const pendingInventoryCostUpgradeCase: UpgradeCase = {
  async before(db, organizationId) {
    await sql`
      with locations as (
        insert into warehouse.locations (organization_id, code, name, location_type, status)
        values (${organizationId}, 'cost-proven', 'Proven warehouse', 'WAREHOUSE', 'ACTIVE'),
               (${organizationId}, 'cost-ambiguous', 'Ambiguous warehouse', 'WAREHOUSE', 'ACTIVE')
        returning id, code
      ), item as (
        insert into inventory.inventory_items (organization_id) values (${organizationId}) returning id
      ), transactions as (
        insert into inventory.inventory_transactions (organization_id, transaction_type, transaction_number)
        values (${organizationId}, 'OPENING_BALANCE', 'cost-upgrade-opening'),
               (${organizationId}, 'ADJUSTMENT', 'cost-upgrade-loss')
        returning id, transaction_type
      ), condition_balances as (
        insert into inventory.inventory_level_conditions (organization_id, inventory_item_id, location_id, condition_code, quantity)
        select ${organizationId}, item.id, locations.id, 'SELLABLE',
          case when locations.code = 'cost-proven' then 7 else 5 end
        from item cross join locations
      ), additions as (
        insert into costing.unvalued_inventory_additions
          (organization_id, inventory_transaction_id, inventory_item_id, location_id, condition_code, quantity, reason_code)
        select ${organizationId}, transactions.id, item.id, locations.id, 'SELLABLE', 7, 'OPENING_BALANCE'
        from item cross join locations cross join transactions where transactions.transaction_type = 'OPENING_BALANCE'
      )
      insert into inventory.inventory_movement_lines
        (organization_id, inventory_transaction_id, inventory_item_id, location_id, condition_code, quantity_delta)
      select ${organizationId}, transactions.id, item.id, locations.id, 'SELLABLE',
        case when transactions.transaction_type = 'OPENING_BALANCE' then 7 else -2 end
      from item cross join locations cross join transactions
      where transactions.transaction_type = 'OPENING_BALANCE' or locations.code = 'cost-ambiguous'
    `.execute(db);
  },

  async after(db, organizationId) {
    const { rows } = await sql<{ code: string; on_hand: string; traced: string | null }>`
      select location.code, level.quantity::text as on_hand, position.remaining_quantity::text as traced
      from warehouse.locations location
      join inventory.inventory_level_conditions level on level.organization_id = location.organization_id and level.location_id = location.id
      left join costing.pending_cost_positions position on position.organization_id = location.organization_id and position.location_id = location.id
      where location.organization_id = ${organizationId} and location.code in ('cost-proven', 'cost-ambiguous')
      order by location.code
    `.execute(db);
    assert.deepEqual(rows, [
      { code: 'cost-ambiguous', on_hand: '5.000000', traced: null },
      { code: 'cost-proven', on_hand: '7.000000', traced: '7.000000' },
    ]);
  },
};
