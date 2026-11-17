import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table costing.existing_stock_valuation_corrections (
      id uuid primary key default uuidv7(),
      organization_id uuid not null,
      valuation_id uuid not null,
      previous_total numeric(24,8) not null check (previous_total > 0),
      corrected_total numeric(24,8) not null check (corrected_total > 0 and corrected_total <> previous_total),
      evidence_reference text not null check (length(trim(evidence_reference)) between 1 and 160),
      reason text not null check (length(trim(reason)) between 8 and 500),
      posted_by uuid not null,
      created_at timestamptz not null default now(),
      unique (organization_id, id),
      foreign key (organization_id, valuation_id) references costing.existing_stock_valuations(organization_id, id)
    );
    create index existing_stock_corrections_by_valuation on costing.existing_stock_valuation_corrections (organization_id, valuation_id, created_at);
    create trigger existing_stock_valuation_corrections_append_only before update or delete on costing.existing_stock_valuation_corrections
      for each row execute function inventory.reject_immutable_ledger_mutation();
    alter table costing.cost_layer_adjustments alter column worksheet_revision_id drop not null,
      add column existing_stock_correction_id uuid unique,
      add foreign key (organization_id, existing_stock_correction_id) references costing.existing_stock_valuation_corrections(organization_id, id),
      add constraint layer_adjustments_one_source check (num_nonnulls(worksheet_revision_id, existing_stock_correction_id) = 1);
    insert into iam.capability_definitions (capability_code, domain, description, sensitivity)
      values ('costing.valuation.correct', 'costing', 'Correct posted valuation while the original quantity remains on hand.', 'HIGH')
      on conflict (capability_code) do nothing;
    insert into iam.membership_capability_grants (membership_id, capability_code)
      select id, 'costing.valuation.correct' from iam.organization_memberships where membership_type = 'OWNER' and status = 'ACTIVE'
      on conflict do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Posted valuation corrections require a forward repair.');
}
