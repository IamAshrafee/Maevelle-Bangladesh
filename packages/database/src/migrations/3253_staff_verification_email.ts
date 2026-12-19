import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table notifications.staff_verification_email_payloads (
      notification_id uuid primary key references notifications.notifications(id) on delete cascade,
      encrypted_token text not null,
      expires_at timestamptz not null
    );
    create index staff_verification_email_payloads_expiry
      on notifications.staff_verification_email_payloads(expires_at);

    insert into notifications.notification_policies
      (notification_type,delivery_requirement,category,default_priority,contains_sensitive_data)
    values
      ('IAM_EMAIL_VERIFICATION_CODE','REQUIRED_OPERATIONAL','SECURITY','HIGH',true),
      ('IAM_EMAIL_CHANGE_CODE','REQUIRED_OPERATIONAL','SECURITY','HIGH',true)
    on conflict (notification_type) do nothing;

    insert into notifications.notification_channel_policies
      (notification_type,channel,enabled,automatic_enabled,manual_allowed)
    values
      ('IAM_EMAIL_VERIFICATION_CODE','EMAIL',true,true,false),
      ('IAM_EMAIL_CHANGE_CODE','EMAIL',true,true,false)
    on conflict (notification_type,channel) do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Staff verification delivery evidence must not be removed automatically.');
}
