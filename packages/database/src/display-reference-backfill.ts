import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

const entities = [
  ['orders.orders', 'order'],
  ['customers.customers', 'customer'],
  ['catalog.products', 'product'],
  ['payments.payments', 'payment'],
  ['payments.refunds', 'refund'],
] as const;

/** One bounded transaction per table. Run repeatedly until remaining is zero. */
export async function backfillDisplayReferences(db: Kysely<DatabaseSchema>, batchSize = 250) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000)
    throw new Error('Batch size must be an integer from 1 to 1000.');
  const results: { entity: string; filled: number; remaining: boolean }[] = [];
  for (const [table, entity] of entities) {
    const result = await db.transaction().execute(async (tx) => {
      const updated = await sql<{ id: string }>`
        with batch as (
          select id from ${sql.table(table)} where display_reference is null
          order by id limit ${batchSize} for update skip locked
        )
        update ${sql.table(table)} item set display_reference=null
        from batch where item.id=batch.id and item.display_reference is null returning item.id
      `.execute(tx);
      const pending = await sql<{ pending: boolean }>`select exists(
        select 1 from ${sql.table(table)} where display_reference is null
      ) as pending`.execute(tx);
      return { filled: updated.rows.length, remaining: pending.rows[0]!.pending };
    });
    results.push({ entity, ...result });
  }
  return results;
}
