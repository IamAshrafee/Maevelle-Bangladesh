import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import type { DatabaseSchema } from '../index.js';

interface IntegrityRunLease {
  runId: string;
  owner: string;
}

export class IntegrityRunLeaseLost extends Error {}

export async function claimIntegrityRun(db: Kysely<DatabaseSchema>, runId: string, worker: string) {
  const owner = `${worker}:${randomUUID()}`;
  const result = await sql<{ organization_id: string; selected_check_ids: string[] }>`
    with candidate as (
      select id from platform.integrity_runs where id=${runId}::uuid and status='QUEUED'
      for update skip locked
    )
    update platform.integrity_runs run
    set status='RUNNING', started_at=clock_timestamp(), lease_owner=${owner},
        lease_expires_at=clock_timestamp()+interval '10 minutes'
    from candidate where run.id=candidate.id
    returning run.organization_id::text, run.selected_check_ids`.execute(db);
  const row = result.rows[0];
  if (row) return { ...row, runId, owner };
}

function activeLease({ runId, owner }: IntegrityRunLease) {
  return sql`id=${runId}::uuid and status='RUNNING' and lease_owner=${owner}
    and lease_expires_at>clock_timestamp()`;
}

export async function lockIntegrityRunLease(
  tx: Transaction<DatabaseSchema>,
  lease: IntegrityRunLease,
) {
  const locked =
    await sql`select id from platform.integrity_runs where ${activeLease(lease)} for update`.execute(
      tx,
    );
  if (!locked.rows.length) throw new IntegrityRunLeaseLost();
}

type CheckProgress = { recordsInspected: number; findingsDetected: number } | { error: string };

export async function recordIntegrityRunProgress(
  tx: Transaction<DatabaseSchema>,
  lease: IntegrityRunLease,
  progress: CheckProgress,
) {
  const changes =
    'error' in progress
      ? sql`checks_failed=checks_failed+1, error_summary=left(concat_ws('; ',error_summary,${progress.error}::text),2000)`
      : sql`checks_completed=checks_completed+1, records_inspected=records_inspected+${progress.recordsInspected},
        findings_detected=findings_detected+${progress.findingsDetected}`;
  // Recheck wall-clock expiry after publishing so a transaction that outlives its lease rolls back.
  const recorded = await sql`update platform.integrity_runs set ${changes},
    lease_expires_at=clock_timestamp()+interval '10 minutes' where ${activeLease(lease)} returning id`.execute(
    tx,
  );
  if (!recorded.rows.length) throw new IntegrityRunLeaseLost();
}

export async function completeIntegrityRun(db: Kysely<DatabaseSchema>, lease: IntegrityRunLease) {
  const result = await sql<{
    id: string;
    status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED';
    checksCompleted: number;
    checksFailed: number;
    recordsInspected: string;
    findingsDetected: number;
  }>`update platform.integrity_runs
    set status=case when checks_failed=0 then 'SUCCEEDED' when checks_completed>0 then 'PARTIAL' else 'FAILED' end,
        completed_at=clock_timestamp(), lease_owner=null, lease_expires_at=null
    where ${activeLease(lease)}
    returning id::text, status, checks_completed as "checksCompleted", checks_failed as "checksFailed",
      records_inspected::text as "recordsInspected", findings_detected as "findingsDetected"`.execute(
    db,
  );
  const row = result.rows[0];
  if (row) return { ...row, recordsInspected: Number(row.recordsInspected) };
}

export async function interruptExpiredIntegrityRuns(db: Kysely<DatabaseSchema>) {
  await sql`with expired as (
    select id from platform.integrity_runs
    where status='RUNNING' and lease_expires_at<=clock_timestamp() for update skip locked
  ), interrupted as (
    update platform.integrity_runs run
    set status='INTERRUPTED', completed_at=clock_timestamp(), lease_owner=null, lease_expires_at=null,
        error_summary='Worker lease expired before the scan completed.'
    from expired where run.id=expired.id
    returning run.id, run.completed_at, run.error_summary
  ) update platform.integrity_run_checks check_result
    set status='SKIPPED', completed_at=interrupted.completed_at,
        error_code='RUN_LEASE_EXPIRED', error_summary=interrupted.error_summary
    from interrupted where check_result.run_id=interrupted.id and check_result.status in ('PENDING','RUNNING')`.execute(
    db,
  );
}
