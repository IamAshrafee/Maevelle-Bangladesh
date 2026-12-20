import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table notifications.email_template_versions (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      template_key text not null,
      version integer not null check (version > 1),
      subject text not null,
      heading text not null,
      message text not null,
      cta text not null,
      status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED', 'SUPERSEDED')),
      created_by uuid not null,
      created_at timestamptz not null default now(),
      published_at timestamptz,
      unique (organization_id, template_key, version),
      unique (organization_id, id)
    );
    create unique index email_template_one_published
      on notifications.email_template_versions (organization_id, template_key)
      where status = 'PUBLISHED';
    alter table notifications.notifications
      add column email_template_version_id uuid,
      add constraint notifications_email_template_version_fk
        foreign key (organization_id, email_template_version_id)
        references notifications.email_template_versions (organization_id, id);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Published email template history must not be removed automatically.');
}
