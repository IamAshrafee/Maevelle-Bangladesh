import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table iam.users add column shopper_last_sign_in_at timestamptz;
    alter table iam.users add constraint users_shopper_organization_id_unique unique (shopper_organization_id,id);

    create table customers.shopper_support_cases (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      shopper_user_id uuid not null,
      customer_id uuid,
      category text not null check(category in (
        'VERIFICATION','RESET','EMAIL_CHANGE','COMPROMISE','SUSPENSION','LOST_INBOX','ASSOCIATION','GUEST_ORDER','ACCOUNT_SUPPORT','ORDER_SUPPORT'
      )),
      status text not null default 'OPEN' check(status in ('OPEN','WAITING_FOR_SHOPPER','IN_REVIEW','RESOLVED','DECLINED')),
      reason text not null check(length(reason) between 3 and 500),
      resolution text check(length(resolution) between 3 and 500),
      assigned_membership_id uuid,
      conversation_id uuid,
      order_id uuid,
      due_at timestamptz,
      created_by uuid not null references iam.users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      closed_at timestamptz,
      version bigint not null default 1 check(version>0),
      foreign key(organization_id,shopper_user_id) references iam.users(shopper_organization_id,id),
      foreign key(organization_id,customer_id) references customers.customers(organization_id,id),
      foreign key(organization_id,assigned_membership_id) references iam.organization_memberships(organization_id,id),
      foreign key(organization_id,conversation_id) references messaging.conversations(organization_id,id),
      foreign key(organization_id,order_id) references orders.orders(organization_id,id),
      check ((status in ('RESOLVED','DECLINED'))=(closed_at is not null)),
      check ((closed_at is null)=(resolution is null))
    );
    create index shopper_support_account on customers.shopper_support_cases(organization_id,shopper_user_id,created_at desc,id desc);
    create unique index shopper_inbound_support_unique on customers.shopper_support_cases(organization_id,shopper_user_id,conversation_id,order_id) nulls not distinct
      where category in ('ACCOUNT_SUPPORT','ORDER_SUPPORT');
    create index shopper_support_customer on customers.shopper_support_cases(organization_id,customer_id,created_at desc,id desc);
    create index shopper_support_open on customers.shopper_support_cases(organization_id,status,due_at,id) where closed_at is null;
    create index shopper_support_assignee on customers.shopper_support_cases(organization_id,assigned_membership_id) where assigned_membership_id is not null;
    create index shopper_support_conversation on customers.shopper_support_cases(organization_id,conversation_id) where conversation_id is not null;

    insert into iam.capability_definitions(capability_code,domain,description,sensitivity)
    values ('customers.shopper.security.view','customers','View shopper account security and operational history.','RESTRICTED'),
      ('customers.shopper.access.manage','customers','Manage shopper access and initiate supported security emails.','RESTRICTED'),
      ('customers.shopper.recovery.review','customers','Review exceptional shopper account recovery cases.','RESTRICTED');

    insert into iam.membership_capability_grants(membership_id,capability_code)
    select membership_id,'customers.shopper.access.manage' from iam.membership_capability_grants
    where capability_code='customers.identity.manage' on conflict do nothing;
    insert into iam.membership_capability_grants(membership_id,capability_code)
    select membership_id,'customers.shopper.security.view' from iam.membership_capability_grants
    where capability_code='customers.identity.manage' on conflict do nothing;

    create index shopper_audit_activity on audit.audit_events(organization_id,target_id,created_at desc,id desc)
      where target_type='shopper.account';
    create index shopper_audit_customer_activity on audit.audit_events(organization_id,(metadata->>'customerId'),created_at desc,id desc)
      where target_type='shopper.account';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Shopper support and audit evidence must be preserved.');
}
