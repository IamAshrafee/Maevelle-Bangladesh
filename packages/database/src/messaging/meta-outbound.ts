import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { appendRealtimeEvent } from './index.js';
import { hasMetaMessageReference, lockMetaMessageReference } from './meta-references.js';

type Db = Kysely<DatabaseSchema>;

export interface MetaOutboundReply {
  organizationId: string;
  connectionId: string;
  messageId: string;
  text?: string | null;
  providerCreatedAt: Date;
  attachments?: readonly {
    kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
    externalId?: string;
    mimeType?: string;
    sourceUrl?: string;
    mediaAssetId?: string;
    fileName?: string;
    byteSize?: number;
  }[];
}

export class MetaReplyPendingError extends Error {
  constructor(readonly sendInProgress: boolean) {
    super('A Meta reply is waiting for the result of a possible Maevelle send.');
    this.name = 'MetaReplyPendingError';
  }
}

export async function storeMetaOutboundReply(
  db: Db,
  input: MetaOutboundReply & {
    conversationId: string;
    live: boolean;
    sourceAppId?: string;
  },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    await lockMetaMessageReference(tx, input);
    if (await hasMetaMessageReference(tx, input)) return false;

    const target = await sql<{ contact_identity_id: string; local_app_id: string | null }>`
      select c.contact_identity_id,facebook.app_id local_app_id
      from messaging.conversations c
      left join messaging.facebook_connection_state facebook on facebook.organization_id=c.organization_id
        and facebook.channel_connection_id=c.channel_connection_id
      where c.organization_id=${input.organizationId} and c.channel_connection_id=${input.connectionId}
        and c.id=${input.conversationId}
      for no key update of c`.execute(tx);
    const conversation = target.rows[0];
    if (!conversation) return false;

    if (input.sourceAppId && input.sourceAppId === conversation.local_app_id)
      throw new MetaReplyPendingError(false);

    // Instagram does not reliably identify the sending app. While a staff
    // send could account for this echo, wait for the exact provider ID.
    if (!input.sourceAppId || !conversation.local_app_id) {
      const pending = await sql<{
        in_progress: boolean;
      }>`select intent.status='PROCESSING' in_progress
        from messaging.delivery_intents intent
        join messaging.messages message on message.organization_id=intent.organization_id
          and message.id=intent.message_id
        join messaging.conversations c on c.organization_id=message.organization_id
          and c.id=message.conversation_id
        where intent.organization_id=${input.organizationId}
          and intent.channel_connection_id=${input.connectionId}
          and c.contact_identity_id=${conversation.contact_identity_id}
          and intent.status in ('PROCESSING','RECONCILIATION_REQUIRED')
          and message.provider_message_id is null
          and message.created_at <= ${input.providerCreatedAt}::timestamptz+interval '30 seconds'
          and (intent.completed_at is null or intent.completed_at >= ${input.providerCreatedAt}::timestamptz-interval '30 seconds')
        order by in_progress desc
        limit 1`.execute(tx);
      if (pending.rows[0]) throw new MetaReplyPendingError(pending.rows[0].in_progress);
    }

    const text = input.text?.trim().slice(0, 10_000) || null;
    const attachments = input.attachments ?? [];
    const allocated = await sql<{ sequence: string }>`
      update messaging.conversations set next_message_sequence=next_message_sequence+1,
        last_message_sequence=next_message_sequence,
        last_outbound_at=greatest(last_outbound_at,${input.providerCreatedAt}),
        updated_at=now(),version=version+1
      where organization_id=${input.organizationId} and id=${input.conversationId}
      returning (next_message_sequence-1)::text sequence`.execute(tx);
    const sequence = allocated.rows[0]!.sequence;
    const inserted = await sql<{ id: string }>`
      insert into messaging.messages(organization_id,conversation_id,sequence,direction,sender_type,
        message_type,text_body,provider_message_id,delivery_state,provider_created_at,sent_at,created_at)
      values(${input.organizationId},${input.conversationId},${sequence}::bigint,'OUTBOUND','PROVIDER',
        ${attachments.length ? (text ? 'MIXED' : 'ATTACHMENT') : 'TEXT'},
        ${text ?? (attachments.length ? null : '[Message content unavailable from Meta]')},
        ${input.messageId},'SENT',${input.providerCreatedAt},${input.providerCreatedAt},${input.providerCreatedAt})
      returning id`.execute(tx);
    const messageId = inserted.rows[0]!.id;
    for (const [position, attachment] of attachments.entries()) {
      const metadata = {
        externalId: attachment.externalId ?? null,
        ...(attachment.sourceUrl ? { sourceUrl: attachment.sourceUrl } : {}),
        ...(input.live ? {} : { historical: true }),
      };
      await sql`insert into messaging.message_attachments(organization_id,message_id,position,kind,
          media_asset_id,filename,mime_type,byte_size,security_status,provider_metadata,expires_at)
        values(${input.organizationId},${messageId},${position},${attachment.kind},
          ${attachment.mediaAssetId ?? null},${attachment.fileName ?? null},${attachment.mimeType ?? null},
          ${attachment.byteSize ?? null},${attachment.mediaAssetId ? 'QUARANTINED' : 'REMOTE_ONLY'},
          ${JSON.stringify(metadata)}::jsonb,case when ${Boolean(attachment.sourceUrl)} then now()+interval '7 days' else null end)`.execute(
        tx,
      );
    }
    await sql`insert into messaging.message_external_references(organization_id,message_id,channel_connection_id,reference_type,external_id)
      values(${input.organizationId},${messageId},${input.connectionId},'PROVIDER_MESSAGE',${input.messageId})`.execute(
      tx,
    );
    await sql`update messaging.conversations set
        last_message_id=case when last_message_at is null or last_message_at<=${input.providerCreatedAt}
          then ${messageId} else last_message_id end,
        last_message_at=greatest(last_message_at,${input.providerCreatedAt})
      where organization_id=${input.organizationId} and id=${input.conversationId}`.execute(tx);

    if (input.live) {
      await appendRealtimeEvent(tx, {
        organizationId: input.organizationId,
        audienceType: 'ORGANIZATION',
        conversationId: input.conversationId,
        eventType: 'messaging.message.created.v1',
        aggregateId: messageId,
        aggregateVersion: sequence,
        payload: {
          conversationId: input.conversationId,
          messageId,
          sequence,
          direction: 'OUTBOUND',
        },
      });
    }
    return true;
  });
}
