import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds targeted reporting indexes for messaging analytics so time-range
 * aggregations, hourly activity, cohort pruning, and follow-up counts avoid
 * full table scans as message volume grows.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create index if not exists messages_inbound_reporting_idx
      on messaging.messages (organization_id, (coalesce(provider_created_at, created_at)))
      where direction = 'INBOUND';

    create index if not exists messages_outbound_reporting_idx
      on messaging.messages (organization_id, (coalesce(sent_at, delivered_at, read_at, created_at)))
      where direction = 'OUTBOUND'
        and delivery_state in ('SENT', 'DELIVERED', 'READ');

    create index if not exists conversations_last_inbound_idx
      on messaging.conversations (organization_id, last_inbound_at)
      where last_inbound_at is not null;

    create index if not exists conversation_follow_ups_pending_org_due_idx
      on messaging.conversation_follow_ups (organization_id, due_at)
      where status = 'PENDING';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Messaging reporting indexes migration has no automatic down migration.');
}
