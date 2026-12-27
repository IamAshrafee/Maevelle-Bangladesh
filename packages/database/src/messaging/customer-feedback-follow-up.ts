import { sql, type Transaction } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { appendRealtimeEvent } from './index.js';

export async function queueCustomerFeedbackFollowUp(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; conversationId: string; note: string | null },
): Promise<void> {
  const { organizationId, conversationId, note } = input;
  const result = await sql<{ id: string }>`
    insert into messaging.conversation_follow_ups
      (organization_id, conversation_id, responsible_membership_id, due_at, note, source)
    select c.organization_id,c.id,agent.id,now(),${note ?? 'Customer requested follow-up in live chat.'},'CUSTOMER_FEEDBACK'
    from messaging.conversations c
    left join lateral (
      select member.id from iam.organization_memberships member
      where member.organization_id=c.organization_id and member.status='ACTIVE'
        and (member.membership_type='OWNER' or member.id=c.assignee_membership_id)
      order by (member.id is not distinct from c.assignee_membership_id) desc, member.id
      limit 1
    ) agent on true
    where c.organization_id=${organizationId} and c.id=${conversationId}
    on conflict (organization_id,conversation_id) where source='CUSTOMER_FEEDBACK' do nothing
    returning id`.execute(tx);
  const followUp = result.rows[0];
  if (!followUp) return;
  await sql`insert into messaging.conversation_events(organization_id,conversation_id,event_type,to_value)
    values(${organizationId},${conversationId},'FOLLOW_UP_CREATED',${JSON.stringify({ followUpId: followUp.id, source: 'CUSTOMER_FEEDBACK' })}::jsonb)`.execute(
    tx,
  );
  await appendRealtimeEvent(tx, {
    organizationId,
    audienceType: 'ORGANIZATION',
    conversationId,
    eventType: 'messaging.follow_up.created.v1',
    aggregateId: followUp.id,
    aggregateVersion: '1',
    payload: { conversationId, followUpId: followUp.id },
  });
}
