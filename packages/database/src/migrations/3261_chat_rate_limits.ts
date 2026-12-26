import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Shared fixed-window rate-limit buckets backed by PostgreSQL so limits apply
 * consistently across all API replicas without requiring an external cache.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table if not exists platform.rate_limit_buckets (
      bucket_key text primary key check (length(bucket_key) between 1 and 200),
      window_ends_at timestamptz not null,
      request_count integer not null check (request_count >= 1),
      updated_at timestamptz not null default now()
    );
    create index if not exists rate_limit_buckets_expiry_idx
      on platform.rate_limit_buckets (window_ends_at);
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`drop table if exists platform.rate_limit_buckets`.execute(db);
}
