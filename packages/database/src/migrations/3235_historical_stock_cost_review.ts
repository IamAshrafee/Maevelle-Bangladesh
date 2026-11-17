import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table costing.historical_stock_cost_reviews (
      id uuid primary key default uuidv7(), organization_id uuid not null,
      stock_position_id uuid not null references inventory.inventory_level_conditions(id),
      unvalued_addition_id uuid, existing_valuation_id uuid,
      status text not null default 'OPEN' check (status in ('OPEN','ACCOUNTING_RECORDED','DISMISSED')),
      proposed_total numeric(24,8) not null check (proposed_total > 0), currency_code text not null,
      evidence_reference text not null check (length(trim(evidence_reference)) between 1 and 160),
      reason text not null check (length(trim(reason)) between 8 and 500),
      evidence_snapshot jsonb not null, request_key uuid not null, requested_by uuid not null, created_at timestamptz not null default now(),
      accounting_reference text, accounting_period text, decision_note text, reviewed_by uuid, reviewed_at timestamptz,
      check (num_nonnulls(unvalued_addition_id, existing_valuation_id) = 1),
      check ((status = 'OPEN' and reviewed_by is null and reviewed_at is null and decision_note is null)
        or (status <> 'OPEN' and reviewed_by is not null and reviewed_at is not null and decision_note is not null)),
      check ((status = 'ACCOUNTING_RECORDED') = (accounting_reference is not null and accounting_period is not null)),
      unique (organization_id, requested_by, request_key),
      foreign key (organization_id, unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id, id),
      foreign key (organization_id, existing_valuation_id) references costing.existing_stock_valuations(organization_id, id)
    );
    create index historical_cost_reviews_position_history on costing.historical_stock_cost_reviews (organization_id,stock_position_id,created_at desc);
    create unique index historical_cost_reviews_open_source on costing.historical_stock_cost_reviews (organization_id,unvalued_addition_id) where status='OPEN' and unvalued_addition_id is not null;
    create unique index historical_cost_reviews_open_valuation on costing.historical_stock_cost_reviews (organization_id,existing_valuation_id) where status='OPEN' and existing_valuation_id is not null;
    insert into iam.capability_definitions (capability_code,domain,description,sensitivity)
      values ('costing.valuation.review','costing','Record the Finance decision for historical stock-cost evidence.','HIGH') on conflict do nothing;
    insert into iam.membership_capability_grants (membership_id,capability_code)
      select id,'costing.valuation.review' from iam.organization_memberships where membership_type='OWNER' and status='ACTIVE' on conflict do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Historical stock-cost review evidence requires a forward repair.');
}
