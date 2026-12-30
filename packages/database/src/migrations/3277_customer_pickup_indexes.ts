import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds partial and composite indexes supporting Customer Pickup filtering,
 * COD vs. Pay-at-Pickup settlement queries, and delivery method dashboards.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create index if not exists payments_source_delivery
      on payments.payments (organization_id, source_delivery_id)
      where source_delivery_id is not null;

    create index if not exists deliveries_method_status
      on delivery.deliveries (organization_id, delivery_method_id, operational_status);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Customer pickup index migration has no automatic down migration.');
}
