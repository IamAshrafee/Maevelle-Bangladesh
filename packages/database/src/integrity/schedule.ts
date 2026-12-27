import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function enqueueDueIntegrityScans(
  db: Kysely<DatabaseSchema>,
  checks: { hourly: readonly string[]; nightly: readonly string[] },
  asOf?: Date,
) {
  const inserted = await sql<{ count: number }>`
    with clock as (
      select coalesce(${asOf?.toISOString() ?? null}::timestamptz, statement_timestamp()) at time zone 'UTC' as utc_now
    ), due as (
      select 'frequent:' || to_char(utc_now, 'YYYY-MM-DD"T"HH24') as bucket,
        ${checks.hourly}::text[] as check_ids from clock
      union all
      -- Midnight in Dhaka is 18:00 UTC. Keep the corresponding UTC date in existing bucket keys.
      select 'nightly:' || to_char(utc_now - interval '18 hours', 'YYYY-MM-DD'),
        ${checks.nightly}::text[] from clock
    ), queued as (
      insert into platform.integrity_runs
        (organization_id, trigger_type, scope_type, selected_check_ids, execution_key, checks_total)
      select organization.id, 'SCHEDULED', 'ORGANIZATION', due.check_ids, due.bucket, cardinality(due.check_ids)
      from platform.organizations organization cross join due
      where organization.status='ACTIVE' and cardinality(due.check_ids)>0
        and not exists (
          select 1 from platform.integrity_runs existing
          where existing.organization_id=organization.id and existing.execution_key=due.bucket
            and existing.trigger_type='SCHEDULED' and not existing.duplicate_schedule_bucket
        )
      order by organization.id, due.bucket
      on conflict do nothing
      returning id
    )
    select count(*)::int as count from queued
  `.execute(db);
  return inserted.rows[0]!.count;
}
