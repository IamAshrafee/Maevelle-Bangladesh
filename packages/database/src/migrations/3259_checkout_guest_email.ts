import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Persist optional guest email on checkout_draft_delivery so order placement
 * copies it into orders.order_customer_snapshots.email and the existing Worker
 * order-confirmation email pipeline delivers transactional confirmations.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table orders.checkout_draft_delivery
      add column if not exists email text
        check (email is null or length(email) <= 160);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Checkout delivery email column requires forward repair.');
}
