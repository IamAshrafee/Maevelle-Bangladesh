import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Post-Phase-10 Meta audit hardening:
 * 1. Allows media asset purging by adding ON DELETE CASCADE on meta_attachment_cache.media_asset_id.
 * 2. Adds token, policy, rate-limit, and usage parity columns to instagram_connection_state.
 * 3. Adds authorized_meta_user_id to FB/IG OAuth attempt tables so Data Deletion targets only the requesting Meta user.
 * 4. Tightens message_attachments remote-retry index to skip JSON null sourceUrl rows.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    do $$
    declare
      fk_name text;
    begin
      select c.conname into fk_name
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      join pg_class rt on rt.oid = c.confrelid
      join pg_namespace rn on rn.oid = rt.relnamespace
      where n.nspname = 'messaging'
        and t.relname = 'meta_attachment_cache'
        and rn.nspname = 'media'
        and rt.relname = 'media_assets'
        and c.contype = 'f'
      limit 1;
      if fk_name is not null then
        execute format('alter table messaging.meta_attachment_cache drop constraint %I', fk_name);
      end if;
    end $$;

    alter table messaging.meta_attachment_cache
      add constraint meta_attachment_cache_media_asset_fk
      foreign key (organization_id, media_asset_id)
      references media.media_assets(organization_id, id)
      on delete cascade;

    alter table messaging.instagram_connection_state
      add column if not exists authorized_meta_user_id text,
      add column if not exists token_type text,
      add column if not exists token_expires_at timestamptz,
      add column if not exists data_access_expires_at timestamptz,
      add column if not exists token_is_valid boolean,
      add column if not exists token_last_debugged_at timestamptz,
      add column if not exists policy_status text not null default 'CLEAR'
        check (policy_status in ('CLEAR', 'WARNING', 'BLOCKED')),
      add column if not exists policy_reason text,
      add column if not exists policy_updated_at timestamptz,
      add column if not exists rate_limited_until timestamptz,
      add column if not exists usage_percent integer,
      add column if not exists usage_snapshot jsonb,
      add column if not exists usage_updated_at timestamptz,
      add column if not exists last_error_subcode integer;

    create index if not exists instagram_connection_state_meta_user_idx
      on messaging.instagram_connection_state (app_id, authorized_meta_user_id)
      where authorized_meta_user_id is not null;

    alter table messaging.facebook_oauth_attempts
      add column if not exists authorized_meta_user_id text;

    alter table messaging.instagram_oauth_attempts
      add column if not exists authorized_meta_user_id text;

    drop index if exists messaging.message_attachments_remote_retry_idx;
    create index message_attachments_remote_retry_idx
      on messaging.message_attachments (expires_at, id)
      where security_status = 'REMOTE_ONLY'
        and download_attempts < 3
        and jsonb_typeof(provider_metadata->'sourceUrl') = 'string';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Meta audit hardening migration has no automatic down migration.');
}
