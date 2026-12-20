import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table reviews.invitation_delivery_payloads (
      source_event_id uuid primary key references platform.outbox_events(event_id),
      organization_id uuid not null references platform.organizations(id),
      access_token_id uuid not null,
      encrypted_token text not null,
      storefront_base_url text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      foreign key (organization_id, access_token_id) references reviews.review_access_tokens(organization_id,id)
    );
    create index review_invitation_delivery_expiry on reviews.invitation_delivery_payloads(expires_at);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Review invitation delivery data must not be removed automatically.');
}
