import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`alter table iam.membership_invitations
    add column delivery_sender_from text,
    add column delivery_reply_to text`.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Invitation delivery evidence must not be removed automatically.');
}
