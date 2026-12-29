import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create index if not exists contact_submissions_spam_cleanup_idx
      on contact.submissions (updated_at)
      where status = 'SPAM';
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`drop index if exists contact.contact_submissions_spam_cleanup_idx;`.execute(db);
}
