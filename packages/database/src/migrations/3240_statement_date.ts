import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`alter table finance.reconciliation_sessions add column statement_date date,
    add column cutoff_exclusive timestamptz,
    add constraint reconciliation_cutoff_pair check ((statement_date is null) = (cutoff_exclusive is null))`.execute(
    db,
  );
}

export async function down(): Promise<void> {
  throw new Error('Preserve historical reconciliation evidence with a forward migration.');
}
