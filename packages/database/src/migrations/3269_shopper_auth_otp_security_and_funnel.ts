import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table iam.shopper_email_verification_codes (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      user_id uuid not null references iam.users(id) on delete cascade,
      purpose text not null check (purpose in ('SIGNUP_VERIFY')),
      code_hash text not null check (length(code_hash) = 43),
      attempts integer not null default 0 check (attempts >= 0),
      expires_at timestamptz not null,
      consumed_at timestamptz,
      invalidated_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index shopper_verification_codes_active
      on iam.shopper_email_verification_codes(organization_id, user_id, purpose)
      where consumed_at is null and invalidated_at is null;
    create index shopper_verification_codes_expiry
      on iam.shopper_email_verification_codes(expires_at);

    alter table notifications.shopper_auth_email_payloads
      add column encrypted_code text;

    create table iam.shopper_known_devices (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      user_id uuid not null references iam.users(id) on delete cascade,
      device_hash text not null check (length(device_hash) = 43),
      device_label text not null check (length(device_label) between 1 and 120),
      first_seen_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now(),
      unique (organization_id, user_id, device_hash)
    );
    create index shopper_known_devices_user
      on iam.shopper_known_devices(organization_id, user_id, last_seen_at desc);

    create table analytics.shopper_auth_funnel_daily (
      organization_id uuid not null references platform.organizations(id),
      bucket_date date not null,
      event_kind text not null check (event_kind in (
        'SIGNUP_CREATED',
        'VERIFICATION_SENT',
        'VERIFICATION_RESENT',
        'VERIFIED_OTP',
        'VERIFIED_LINK',
        'FIRST_SIGN_IN',
        'RATE_LIMITED_429',
        'POST_CHECKOUT_SIGNUP'
      )),
      count integer not null default 0 check (count >= 0),
      total_verify_seconds bigint not null default 0 check (total_verify_seconds >= 0),
      verify_samples integer not null default 0 check (verify_samples >= 0),
      primary key (organization_id, bucket_date, event_kind)
    );
    create index shopper_auth_funnel_daily_date
      on analytics.shopper_auth_funnel_daily(organization_id, bucket_date desc);

    alter table notifications.notifications drop constraint if exists notifications_recipient_identity_check;
    alter table notifications.notifications add constraint notifications_recipient_identity_check check (
      (recipient_type='CUSTOMER' and membership_id is null and
        (customer_id is not null or (source_domain='shopper_auth' and notification_type in (
          'SHOPPER_ACCOUNT_VERIFICATION',
          'SHOPPER_PASSWORD_RESET',
          'SHOPPER_PASSWORD_CHANGED_NOTICE',
          'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE'
        ))))
      or (recipient_type='MEMBERSHIP' and membership_id is not null and customer_id is null)
    );

    insert into notifications.notification_policies
      (notification_type,delivery_requirement,category,default_priority,contains_sensitive_data)
    values
      ('SHOPPER_PASSWORD_CHANGED_NOTICE','REQUIRED_OPERATIONAL','SECURITY','HIGH',false),
      ('SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE','REQUIRED_OPERATIONAL','SECURITY','NORMAL',false)
    on conflict (notification_type) do nothing;

    insert into notifications.notification_channel_policies
      (notification_type,channel,enabled,automatic_enabled,manual_allowed)
    values
      ('SHOPPER_PASSWORD_CHANGED_NOTICE','EMAIL',true,true,false),
      ('SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE','EMAIL',true,true,false)
    on conflict (notification_type,channel) do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Shopper auth OTP, device security, and funnel tables require forward repair.');
}
