import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  // Standalone Checkout pricing areas preserve existing address and order FKs.
  // These are commercial categories, so they do not belong to the locality tree.
  await sql`
    insert into geography.nodes(id,node_type,canonical_name,source_code)
    values
      ('00000000-0000-4000-8000-000000003271','OTHER','Inside Dhaka City','CHECKOUT_DHAKA_CITY'),
      ('00000000-0000-4000-8000-000000003272','OTHER','Nationwide (outside Dhaka City)','CHECKOUT_NATIONWIDE')
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Checkout pricing areas may be referenced by orders and require forward repair.');
}
