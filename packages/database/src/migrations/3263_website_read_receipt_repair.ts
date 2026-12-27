import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  // Older Workers could set SENT after the visitor had already read the reply.
  await sql`
    update messaging.messages message
    set delivery_state='READ', read_at=coalesce(message.read_at,cursor.updated_at),
        delivered_at=coalesce(message.delivered_at,cursor.updated_at), updated_at=now()
    from messaging.conversation_read_cursors cursor
    join messaging.conversations conversation
      on conversation.organization_id=cursor.organization_id and conversation.id=cursor.conversation_id
      and conversation.channel_kind='WEBSITE' and conversation.contact_identity_id=cursor.reader_id
    where cursor.reader_type='CONTACT_IDENTITY'
      and message.organization_id=cursor.organization_id and message.conversation_id=cursor.conversation_id
      and message.direction='OUTBOUND' and message.delivery_state in ('SENT','DELIVERED')
      and message.sequence<=cursor.last_read_sequence
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Corrected read evidence requires forward repair.');
}
