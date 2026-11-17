import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table costing.pending_return_costs (
      organization_id uuid not null,
      return_receipt_line_id uuid not null,
      fulfillment_line_id uuid not null,
      unvalued_addition_id uuid not null,
      quantity numeric(20,6) not null check (quantity > 0),
      created_at timestamptz not null default now(),
      primary key (organization_id, return_receipt_line_id, fulfillment_line_id, unvalued_addition_id),
      foreign key (organization_id, return_receipt_line_id)
        references returns.return_receipt_lines(organization_id, id),
      foreign key (organization_id, fulfillment_line_id, unvalued_addition_id)
        references costing.pending_fulfillment_costs(organization_id, fulfillment_line_id, unvalued_addition_id)
    );
    create index pending_return_costs_outbound on costing.pending_return_costs
      (organization_id, fulfillment_line_id, unvalued_addition_id);
    create index pending_return_costs_source on costing.pending_return_costs
      (organization_id, unvalued_addition_id);
    create trigger pending_return_costs_append_only before update or delete on costing.pending_return_costs
      for each row execute function inventory.reject_immutable_ledger_mutation();
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Pending return cost history requires a forward repair.');
}
