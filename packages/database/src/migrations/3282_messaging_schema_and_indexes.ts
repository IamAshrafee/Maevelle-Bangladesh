import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Aligns `facebook_sync_jobs.cursor` to `jsonb` (matching Instagram sync jobs),
 * adds bounded retry cap (`max_errors`), prepares attachment download retry
 * columns, and adds targeted partial/composite indexes for worker leasing,
 * expired-lease recovery, sync history, and quarantined attachment refresh.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    do $$
    begin
      if exists (
        select 1
        from information_schema.columns
        where table_schema = 'messaging'
          and table_name = 'facebook_sync_jobs'
          and column_name = 'cursor'
          and data_type = 'text'
      ) then
        alter table messaging.facebook_sync_jobs
          alter column cursor type jsonb
          using case
            when cursor is null or btrim(cursor) = '' then null
            else cursor::jsonb
          end;
      end if;
    end $$;

    alter table messaging.facebook_sync_jobs
      add column if not exists max_errors integer not null default 10
        check (max_errors between 1 and 100);

    do $$
    begin
      if not exists (
        select 1
        from pg_constraint
        where conname = 'facebook_sync_jobs_cursor_object_check'
          and conrelid = 'messaging.facebook_sync_jobs'::regclass
      ) then
        alter table messaging.facebook_sync_jobs
          add constraint facebook_sync_jobs_cursor_object_check
          check (cursor is null or jsonb_typeof(cursor) = 'object');
      end if;
    end $$;

    alter table messaging.message_attachments
      add column if not exists download_attempts integer not null default 0
        check (download_attempts >= 0),
      add column if not exists download_error_code text;

    create index if not exists provider_events_claim_provider_idx
      on messaging.provider_events (provider, available_at, id)
      where status in ('PENDING', 'RETRY_WAIT');

    create index if not exists provider_events_expired_lease_idx
      on messaging.provider_events (provider, lease_expires_at, id)
      where status = 'PROCESSING';

    create index if not exists facebook_sync_jobs_history_idx
      on messaging.facebook_sync_jobs (organization_id, channel_connection_id, created_at desc);

    create index if not exists facebook_sync_jobs_expired_lease_idx
      on messaging.facebook_sync_jobs (lease_expires_at, id)
      where status = 'PROCESSING';

    create index if not exists message_attachments_quarantined_idx
      on messaging.message_attachments (organization_id, message_id)
      where security_status = 'QUARANTINED';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Messaging schema and index migration has no automatic down migration.');
}
