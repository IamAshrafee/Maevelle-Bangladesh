import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table platform.integrity_runs
      add column duplicate_schedule_bucket boolean not null default false;

    -- Keep all historical runs and their evidence. An active run takes precedence for its bucket.
    with ranked as (
      select id, row_number() over (
        partition by organization_id, execution_key
        order by (status in ('QUEUED', 'RUNNING')) desc, created_at, id
      ) as position
      from platform.integrity_runs where trigger_type='SCHEDULED'
    )
    update platform.integrity_runs run set duplicate_schedule_bucket=true
    from ranked where run.id=ranked.id and ranked.position>1;

    create unique index integrity_runs_scheduled_bucket
      on platform.integrity_runs (organization_id, execution_key)
      where trigger_type='SCHEDULED' and not duplicate_schedule_bucket;
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    drop index platform.integrity_runs_scheduled_bucket;
    alter table platform.integrity_runs drop column duplicate_schedule_bucket;
  `.execute(db);
}
