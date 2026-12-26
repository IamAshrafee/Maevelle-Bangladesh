import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Adds one-tap conversation CSAT feedback, throttled unread-reply email nudge
 * tracking, and the optional MESSAGING_UNREAD_REPLY email notification policy.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table if not exists messaging.conversation_feedback (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      conversation_id uuid not null,
      rating text not null check (rating in ('HELPFUL','NEEDS_FOLLOW_UP','UNHELPFUL')),
      note text check (note is null or length(trim(note)) <= 500),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (organization_id, conversation_id),
      foreign key (organization_id, conversation_id) references messaging.conversations(organization_id, id)
    );
    create index if not exists conversation_feedback_org_created_idx
      on messaging.conversation_feedback (organization_id, created_at desc);

    create table if not exists messaging.unread_reply_nudges (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      conversation_id uuid not null,
      customer_id uuid not null,
      message_sequence bigint not null check (message_sequence > 0),
      notification_id uuid,
      created_at timestamptz not null default now(),
      unique (organization_id, conversation_id, message_sequence),
      foreign key (organization_id, conversation_id) references messaging.conversations(organization_id, id),
      foreign key (organization_id, customer_id) references customers.customers(organization_id, id)
    );
    create index if not exists unread_reply_nudges_lookup_idx
      on messaging.unread_reply_nudges (organization_id, conversation_id, created_at desc);

    insert into notifications.notification_policies
      (notification_type, delivery_requirement, category, default_priority, contains_sensitive_data)
    values
      ('MESSAGING_UNREAD_REPLY', 'OPTIONAL', 'TRANSACTIONAL', 'NORMAL', false)
    on conflict (notification_type) do nothing;

    insert into notifications.notification_channel_policies
      (notification_type, channel, enabled, automatic_enabled, manual_allowed, template_key)
    values
      ('MESSAGING_UNREAD_REPLY', 'EMAIL', true, true, false, 'messaging-unread-reply')
    on conflict (notification_type, channel) do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Messaging CSAT and nudge records require forward repair.');
}
