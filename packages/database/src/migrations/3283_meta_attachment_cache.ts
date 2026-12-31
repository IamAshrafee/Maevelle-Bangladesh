import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds reusable Meta `attachment_id` caching per connection and media asset,
 * plus a partial index for retrying transient inbound remote media downloads.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table if not exists messaging.meta_attachment_cache (
      organization_id uuid not null references platform.organizations(id),
      channel_connection_id uuid not null,
      media_asset_id uuid not null,
      provider_attachment_id text not null check (length(trim(provider_attachment_id)) between 1 and 255),
      attachment_type text not null check (attachment_type in ('image', 'video', 'audio', 'file')),
      mime_type text not null,
      created_at timestamptz not null default now(),
      primary key (organization_id, channel_connection_id, media_asset_id),
      foreign key (organization_id, channel_connection_id)
        references messaging.channel_connections(organization_id, id),
      foreign key (organization_id, media_asset_id)
        references media.media_assets(organization_id, id)
    );

    create index if not exists message_attachments_remote_retry_idx
      on messaging.message_attachments (expires_at, id)
      where security_status = 'REMOTE_ONLY' and download_attempts < 3;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Meta attachment cache migration has no automatic down migration.');
}
