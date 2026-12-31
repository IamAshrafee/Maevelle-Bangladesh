import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds Meta token lifecycle metadata to Facebook connection state and a
 * compliance request table for signed Deauthorize and Data Deletion callbacks.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table messaging.facebook_connection_state
      add column if not exists token_type text,
      add column if not exists token_expires_at timestamptz,
      add column if not exists data_access_expires_at timestamptz,
      add column if not exists token_last_debugged_at timestamptz,
      add column if not exists token_is_valid boolean,
      add column if not exists authorized_meta_user_id text;

    create index if not exists facebook_connection_authorized_user_idx
      on messaging.facebook_connection_state (app_id, authorized_meta_user_id)
      where authorized_meta_user_id is not null;

    create table if not exists messaging.meta_compliance_requests (
      id uuid primary key default uuidv7(),
      organization_id uuid references platform.organizations(id),
      provider text not null check (provider in ('META_MESSENGER', 'META_INSTAGRAM')),
      app_id text not null check (length(trim(app_id)) between 1 and 128),
      request_type text not null check (request_type in ('DEAUTHORIZE', 'DATA_DELETION')),
      meta_user_id text not null check (length(trim(meta_user_id)) between 1 and 255),
      confirmation_code text not null unique check (confirmation_code ~ '^[A-Z0-9]{12,64}$'),
      status text not null check (status in ('RECEIVED', 'COMPLETED', 'NO_MATCH', 'FAILED')),
      affected_connections integer not null default 0 check (affected_connections >= 0),
      issued_at timestamptz,
      completed_at timestamptz,
      created_at timestamptz not null default now()
    );

    create index if not exists meta_compliance_requests_user_idx
      on messaging.meta_compliance_requests (app_id, meta_user_id, created_at desc);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Meta token and compliance migration has no automatic down migration.');
}
