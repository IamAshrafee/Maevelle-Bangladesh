import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds composite organization-scoped indexes used by the Order Workspace read model.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create index if not exists order_notes_org_order_created
      on orders.order_notes (organization_id, order_id, created_at desc);

    create index if not exists order_inventory_reservations_org_order
      on orders.order_inventory_reservations (organization_id, order_id);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Order workspace index migration has no automatic down migration.');
}
