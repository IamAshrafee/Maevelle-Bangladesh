import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table customers.customer_accounts add column shopper_contact_mobile text
      check (shopper_contact_mobile ~ '^[+]8801[3-9][0-9]{8}$');

    create table iam.shopper_email_changes (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      user_id uuid not null references iam.users(id) on delete cascade,
      old_email text not null,
      new_email text not null,
      token_hash text not null unique check (token_hash ~ '^[A-Za-z0-9_-]{43}$'),
      session_version integer not null,
      created_at timestamptz not null default clock_timestamp(),
      expires_at timestamptz not null,
      closed_at timestamptz,
      completed_at timestamptz,
      check (old_email<>new_email and expires_at>created_at),
      check (completed_at is null or (closed_at is not null and completed_at=closed_at))
    );
    create unique index shopper_one_open_email_change
      on iam.shopper_email_changes(organization_id,user_id) where closed_at is null;
    create index shopper_email_change_user on iam.shopper_email_changes(user_id);
    create index shopper_email_change_expiry on iam.shopper_email_changes(expires_at);

    alter table notifications.notifications add column shopper_email_change_id uuid
      references iam.shopper_email_changes(id) on delete set null;
    create index notifications_shopper_email_change
      on notifications.notifications(shopper_email_change_id) where shopper_email_change_id is not null;

    insert into notifications.notification_policies
      (notification_type,delivery_requirement,category,default_priority,contains_sensitive_data)
    values
      ('SHOPPER_EMAIL_CHANGE_VERIFICATION','REQUIRED_OPERATIONAL','SECURITY','HIGH',true),
      ('SHOPPER_EMAIL_CHANGED_NOTICE','REQUIRED_OPERATIONAL','SECURITY','HIGH',true);
    insert into notifications.notification_channel_policies
      (notification_type,channel,enabled,automatic_enabled,manual_allowed)
    values
      ('SHOPPER_EMAIL_CHANGE_VERIFICATION','EMAIL',true,true,false),
      ('SHOPPER_EMAIL_CHANGED_NOTICE','EMAIL',true,true,false);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Shopper security evidence must not be removed automatically.');
}
