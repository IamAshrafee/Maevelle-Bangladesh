import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table costing.existing_stock_valuations (
      id uuid primary key default uuidv7(),
      organization_id uuid not null,
      unvalued_addition_id uuid not null,
      pending_position_id uuid not null references costing.pending_cost_positions(id),
      stock_position_id uuid not null references inventory.inventory_level_conditions(id),
      quantity numeric(20,6) not null check (quantity > 0),
      total_cost numeric(24,8) not null check (total_cost > 0),
      currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
      evidence_type text not null check (evidence_type in ('SUPPLIER_INVOICE','OPENING_STOCK_SCHEDULE','DOCUMENTED_ACQUISITION_COST')),
      evidence_reference text not null check (length(trim(evidence_reference)) between 1 and 160),
      evidence_date date not null,
      posted_by uuid not null,
      verification_run_id uuid not null references platform.integrity_runs(id),
      created_at timestamptz not null default now(),
      unique (organization_id, id),
      foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id)
    );
    create index existing_stock_valuations_by_position on costing.existing_stock_valuations (stock_position_id, created_at desc, id);
    create index existing_stock_valuations_by_source on costing.existing_stock_valuations (organization_id, unvalued_addition_id);
    create trigger existing_stock_valuations_append_only before update or delete on costing.existing_stock_valuations
      for each row execute function inventory.reject_immutable_ledger_mutation();

    alter table costing.cost_layers alter column inbound_receipt_line_id drop not null,
      alter column shipment_allocation_id drop not null,
      add column existing_stock_valuation_id uuid unique,
      add foreign key (organization_id, existing_stock_valuation_id) references costing.existing_stock_valuations(organization_id, id),
      add constraint cost_layers_one_acquisition_source check (
        (existing_stock_valuation_id is null and inbound_receipt_line_id is not null and shipment_allocation_id is not null)
        or (existing_stock_valuation_id is not null and inbound_receipt_line_id is null and shipment_allocation_id is null and source_revision_id is null)
      );

    insert into iam.capability_definitions (capability_code, domain, description, sensitivity)
      values ('costing.valuation.post', 'costing', 'Post documented acquisition costs for existing stock.', 'HIGH')
      on conflict (capability_code) do nothing;
    insert into iam.membership_capability_grants (membership_id, capability_code)
      select id, 'costing.valuation.post' from iam.organization_memberships where membership_type = 'OWNER' and status = 'ACTIVE'
      on conflict do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Posted inventory valuations require a forward repair.');
}
