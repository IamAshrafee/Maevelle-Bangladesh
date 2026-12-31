import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds Meta policy-enforcement state, proactive rate-limit usage tracking,
 * cooldown windows, and numeric error subcode diagnostics to Facebook connections.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table messaging.facebook_connection_state
      add column if not exists policy_status text not null default 'CLEAR'
        check (policy_status in ('CLEAR', 'WARNING', 'BLOCKED')),
      add column if not exists policy_reason text,
      add column if not exists policy_updated_at timestamptz,
      add column if not exists rate_limited_until timestamptz,
      add column if not exists usage_percent smallint
        check (usage_percent is null or usage_percent between 0 and 1000),
      add column if not exists usage_snapshot jsonb,
      add column if not exists usage_updated_at timestamptz,
      add column if not exists last_error_subcode integer;

    create index if not exists facebook_connection_backpressure_idx
      on messaging.facebook_connection_state (channel_connection_id, rate_limited_until)
      where rate_limited_until is not null or policy_status = 'BLOCKED';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Meta policy and rate-limit migration has no automatic down migration.');
}
