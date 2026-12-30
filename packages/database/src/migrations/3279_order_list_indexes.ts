import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds a composite organization-scoped index on `orders.order_addresses` to
 * accelerate Order Listing destination enrichment.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create index if not exists order_addresses_org_order_type_idx
      on orders.order_addresses (organization_id, order_id, address_type);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Order list index migration has no automatic down migration.');
}
