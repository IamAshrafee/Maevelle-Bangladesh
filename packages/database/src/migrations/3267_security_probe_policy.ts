import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table platform.security_controls
      add column probe_threshold integer not null default 12 check (probe_threshold between 10 and 30),
      add column probe_block_seconds integer not null default 900 check (probe_block_seconds in (900, 1800, 3600));
    create index security_blocks_expiration on platform.security_blocks (expires_at)
      where source <> 'manual_admin';
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    drop index platform.security_blocks_expiration;
    alter table platform.security_controls drop column probe_threshold, drop column probe_block_seconds;
  `.execute(db);
}
