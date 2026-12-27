import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table messaging.conversation_follow_ups
      alter column created_by_membership_id drop not null,
      alter column responsible_membership_id drop not null,
      add column source text not null default 'STAFF',
      add constraint conversation_follow_ups_source_check check (
        (source='STAFF' and created_by_membership_id is not null and responsible_membership_id is not null)
        or (source='CUSTOMER_FEEDBACK' and created_by_membership_id is null)
      );
    create unique index conversation_follow_ups_customer_feedback
      on messaging.conversation_follow_ups (organization_id, conversation_id)
      where source='CUSTOMER_FEEDBACK';

    insert into messaging.conversation_follow_ups
      (organization_id, conversation_id, responsible_membership_id, due_at, note, source)
    select feedback.organization_id, feedback.conversation_id, agent.id, now(),
      coalesce(nullif(trim(feedback.note),''),'Customer requested follow-up in live chat.'), 'CUSTOMER_FEEDBACK'
    from messaging.conversation_feedback feedback
    join messaging.conversations c on c.organization_id=feedback.organization_id and c.id=feedback.conversation_id
    left join lateral (
      select member.id from iam.organization_memberships member
      where member.organization_id=c.organization_id and member.status='ACTIVE'
        and (member.membership_type='OWNER' or member.id=c.assignee_membership_id)
      order by (member.id is not distinct from c.assignee_membership_id) desc, member.id
      limit 1
    ) agent on true
    where feedback.rating='NEEDS_FOLLOW_UP' and c.channel_kind='WEBSITE';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Customer-requested follow-ups require forward repair.');
}
