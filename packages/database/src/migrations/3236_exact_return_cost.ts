import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`alter table costing.return_cost_layers add column exact_total_cost numeric(24,8) check (exact_total_cost >= 0)`.execute(
    db,
  );
}

export async function down(): Promise<void> {
  throw new Error('Exact return costs require a forward repair.');
}
