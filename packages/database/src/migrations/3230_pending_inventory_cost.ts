import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table costing.pending_cost_positions (
      id uuid primary key default uuidv7(),
      organization_id uuid not null,
      unvalued_addition_id uuid not null,
      location_id uuid not null,
      condition_code text not null check (condition_code in ('SELLABLE', 'DAMAGED', 'QUARANTINE', 'INSPECTION')),
      remaining_quantity numeric(20,6) not null check (remaining_quantity >= 0),
      version integer not null default 1 check (version > 0),
      updated_at timestamptz not null default now(),
      unique (organization_id, unvalued_addition_id, location_id, condition_code),
      foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id),
      foreign key (organization_id, location_id) references warehouse.locations(organization_id, id)
    );
    create index pending_cost_positions_available on costing.pending_cost_positions
      (organization_id, location_id, condition_code, unvalued_addition_id) where remaining_quantity > 0;

    alter table costing.transfer_cost_allocations
      drop constraint transfer_cost_allocations_check2,
      add column unvalued_addition_id uuid,
      add constraint transfer_cost_allocations_one_source check (num_nonnulls(cost_layer_id, return_cost_layer_id, unvalued_addition_id) = 1),
      add foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id);
    create unique index transfer_cost_pending_source_unique on costing.transfer_cost_allocations
      (transfer_line_id, unvalued_addition_id) where unvalued_addition_id is not null;

    alter table costing.inventory_cost_position_movements
      drop constraint inventory_cost_position_movements_check,
      add column unvalued_addition_id uuid,
      add constraint inventory_cost_position_movements_one_source check (num_nonnulls(cost_layer_id, return_cost_layer_id, unvalued_addition_id) = 1),
      add foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id);

    create table costing.pending_fulfillment_costs (
      organization_id uuid not null,
      fulfillment_line_id uuid not null,
      unvalued_addition_id uuid not null,
      quantity numeric(20,6) not null check (quantity > 0),
      created_at timestamptz not null default now(),
      primary key (organization_id, fulfillment_line_id, unvalued_addition_id),
      foreign key (organization_id, fulfillment_line_id) references fulfillment.fulfillment_lines(organization_id, id),
      foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id)
    );
    create index pending_fulfillment_costs_source on costing.pending_fulfillment_costs (organization_id, unvalued_addition_id);
    create trigger pending_fulfillment_costs_append_only before update or delete on costing.pending_fulfillment_costs
      for each row execute function inventory.reject_immutable_ledger_mutation();

    -- Attribute pre-existing stock only when the complete ledger at the position
    -- consists of matching unvalued additions and there is no valued coverage.
    with movement_totals as (
      select organization_id, inventory_item_id, location_id, condition_code, inventory_transaction_id,
        sum(quantity_delta) as quantity, bool_and(quantity_delta > 0) as only_additions
      from inventory.inventory_movement_lines
      group by organization_id, inventory_item_id, location_id, condition_code, inventory_transaction_id
    ), proven_positions as (
      select level.organization_id, level.inventory_item_id, level.location_id, level.condition_code
      from inventory.inventory_level_conditions level
      join movement_totals movement using (organization_id, inventory_item_id, location_id, condition_code)
      left join costing.unvalued_inventory_additions addition using
        (organization_id, inventory_item_id, location_id, condition_code, inventory_transaction_id)
      where level.quantity > 0
        and not exists (
          select 1 from costing.cost_layer_positions position join costing.cost_layers layer
            on layer.organization_id = position.organization_id and layer.id = position.cost_layer_id
          where layer.organization_id = level.organization_id and layer.inventory_item_id = level.inventory_item_id
            and position.location_id = level.location_id and position.condition_code = level.condition_code
            and position.remaining_quantity > 0
        ) and not exists (
          select 1 from costing.return_cost_layer_positions position join costing.return_cost_layers layer
            on layer.organization_id = position.organization_id and layer.id = position.return_cost_layer_id
          where layer.organization_id = level.organization_id and layer.inventory_item_id = level.inventory_item_id
            and position.location_id = level.location_id and position.condition_code = level.condition_code
            and position.remaining_quantity > 0
        )
      group by level.organization_id, level.inventory_item_id, level.location_id, level.condition_code, level.quantity
      having sum(movement.quantity) = level.quantity
        and bool_and(movement.only_additions and addition.id is not null and addition.quantity = movement.quantity)
    )
    insert into costing.pending_cost_positions (organization_id, unvalued_addition_id, location_id, condition_code, remaining_quantity)
    select movement.organization_id, addition.id, movement.location_id, movement.condition_code, movement.quantity
    from proven_positions proven
    join movement_totals movement using (organization_id, inventory_item_id, location_id, condition_code)
    join costing.unvalued_inventory_additions addition using
      (organization_id, inventory_item_id, location_id, condition_code, inventory_transaction_id);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Pending inventory cost history requires a forward repair.');
}
