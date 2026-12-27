import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function lockMetaMessageReference(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; connectionId: string; messageId: string },
): Promise<void> {
  const key = JSON.stringify([
    'meta-message',
    input.organizationId,
    input.connectionId,
    input.messageId,
  ]);
  await sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`.execute(db);
}

export async function hasMetaMessageReference(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; connectionId: string; messageId: string },
): Promise<boolean> {
  const existing = await sql`select 1 from messaging.message_external_references
    where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid
      and reference_type='PROVIDER_MESSAGE' and external_id=${input.messageId}`.execute(db);
  return existing.rows.length > 0;
}
