import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table iam.users
      add column auth_realm text not null default 'STAFF',
      add column shopper_organization_id uuid references platform.organizations(id),
      add column shopper_verified_at timestamptz,
      add column shopper_session_version integer not null default 1,
      add constraint user_auth_realm_check check (
        (auth_realm='STAFF' and shopper_organization_id is null)
        or (auth_realm='SHOPPER' and shopper_organization_id is not null)
      );
    alter table iam.users drop constraint users_email_normalized_key;
    drop index iam.users_email_unique;
    create unique index staff_login_email_unique on iam.users(email_normalized)
      where auth_realm='STAFF';
    create unique index shopper_login_email_unique on iam.users(email_normalized)
      where auth_realm='SHOPPER';
    create index shopper_org_created on iam.users(shopper_organization_id,created_at desc,id desc)
      where auth_realm='SHOPPER';

    create view iam.staff_login_users as
      select * from iam.users where auth_realm='STAFF' with local check option;
    create view iam.shopper_login_users as
      select * from iam.users where auth_realm='SHOPPER' with local check option;
    alter view iam.shopper_login_users alter column auth_realm set default 'SHOPPER';

    create table iam.shopper_auth_accounts (
      id uuid primary key default uuidv7(),
      account_id text not null,
      provider_id text not null check (provider_id='credential'),
      user_id uuid not null references iam.users(id) on delete cascade,
      access_token text,
      refresh_token text,
      id_token text,
      access_token_expires_at timestamptz,
      refresh_token_expires_at timestamptz,
      scope text,
      password text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (provider_id,account_id),
      unique (user_id)
    );
    create table iam.shopper_auth_verifications (
      id uuid primary key default uuidv7(),
      identifier text not null,
      value text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index shopper_verifications_identifier on iam.shopper_auth_verifications(identifier);
    create index shopper_verifications_user on iam.shopper_auth_verifications(value);
    create function iam.invalidate_shopper_password_authority() returns trigger language plpgsql as $shopper_password$
    begin
      update iam.users set shopper_session_version=shopper_session_version+1,version=version+1,updated_at=now()
        where id=new.user_id and auth_realm='SHOPPER';
      delete from iam.shopper_auth_verifications where value=new.user_id::text;
      return new;
    end;
    $shopper_password$;
    create trigger shopper_password_authority_changed after update of password on iam.shopper_auth_accounts
      for each row when (old.password is distinct from new.password)
      execute function iam.invalidate_shopper_password_authority();

    alter table notifications.notifications drop constraint notifications_check;
    alter table notifications.notifications add constraint notifications_recipient_identity_check check (
      (recipient_type='CUSTOMER' and membership_id is null and
        (customer_id is not null or (source_domain='shopper_auth' and notification_type in
          ('SHOPPER_ACCOUNT_VERIFICATION','SHOPPER_PASSWORD_RESET'))))
      or (recipient_type='MEMBERSHIP' and membership_id is not null and customer_id is null)
    );
    create table notifications.shopper_auth_email_payloads (
      notification_id uuid primary key references notifications.notifications(id) on delete cascade,
      encrypted_link text not null,
      expires_at timestamptz not null
    );
    create index shopper_auth_email_payloads_expiry
      on notifications.shopper_auth_email_payloads(expires_at);

    insert into notifications.notification_policies
      (notification_type,delivery_requirement,category,default_priority,contains_sensitive_data)
    values
      ('SHOPPER_ACCOUNT_VERIFICATION','REQUIRED_OPERATIONAL','SECURITY','HIGH',true),
      ('SHOPPER_PASSWORD_RESET','REQUIRED_OPERATIONAL','SECURITY','HIGH',true);
    insert into notifications.notification_channel_policies
      (notification_type,channel,enabled,automatic_enabled,manual_allowed)
    values
      ('SHOPPER_ACCOUNT_VERIFICATION','EMAIL',true,true,false),
      ('SHOPPER_PASSWORD_RESET','EMAIL',true,true,false);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Shopper credential isolation must not be removed automatically.');
}
