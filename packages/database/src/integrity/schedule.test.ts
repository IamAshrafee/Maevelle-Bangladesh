import { expect, it } from 'vitest';
import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { createDatabase } from '../index.js';
import {
  integrityCheckRegistry,
  processIntegrityRuns,
  scheduleDueIntegrityRuns,
} from '../integrity.js';
import { migrationProvider } from '../migrations/index.js';
import { createOrganization } from '../platform.js';
import { isolatedCartDatabase } from '../testing/cart-fixture.js';

it('preserves duplicate history on upgrade and queues only the latest due nightly bucket across concurrent workers', async () => {
  const isolated = await isolatedCartDatabase();
  const db = isolated.database.db;
  const peer = createDatabase({ connectionString: isolated.url, maxConnections: 2 });
  try {
    const prior = await new Migrator({ db, provider: migrationProvider }).migrateTo(
      '3263_website_read_receipt_repair',
    );
    if (prior.error) throw prior.error;
    const organization = await createOrganization(db, {
      code: 'integrity-schedule',
      displayName: 'Integrity schedule test',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const historical = await sql<{ id: string }>`insert into platform.integrity_runs
      (organization_id,trigger_type,scope_type,execution_key,status,created_at)
      values (${organization.id},'SCHEDULED','ORGANIZATION','nightly:2026-12-20','SUCCEEDED','2026-12-20T18:05:00Z'),
             (${organization.id},'SCHEDULED','ORGANIZATION','nightly:2026-12-20','FAILED','2026-12-20T18:08:00Z')
      returning id::text`.execute(db);
    await sql`insert into platform.integrity_run_checks (organization_id,run_id,check_id,check_version,status)
      values (${organization.id},${historical.rows[1]!.id}::uuid,'inventory.core',2,'FAILED')`.execute(
      db,
    );

    const upgrade = await new Migrator({ db, provider: migrationProvider }).migrateTo(
      '3264_integrity_schedule_buckets',
    );
    if (upgrade.error) throw upgrade.error;
    expect(upgrade.results?.map(({ migrationName, status }) => [migrationName, status]))
      .toEqual([['3264_integrity_schedule_buckets', 'Success']]);
    const oldRows =
      await sql`select id::text,status,duplicate_schedule_bucket from platform.integrity_runs
      where organization_id=${organization.id} order by created_at`.execute(db);
    expect(oldRows.rows).toEqual([
      { id: historical.rows[0]!.id, status: 'SUCCEEDED', duplicate_schedule_bucket: false },
      { id: historical.rows[1]!.id, status: 'FAILED', duplicate_schedule_bucket: true },
    ]);
    expect(
      (
        await sql`select status from platform.integrity_run_checks where run_id=${historical.rows[1]!.id}::uuid`.execute(
          db,
        )
      ).rows,
    ).toEqual([{ status: 'FAILED' }]);
    await expect(
      sql`insert into platform.integrity_runs (organization_id,trigger_type,scope_type,execution_key,status)
      values (${organization.id},'SCHEDULED','ORGANIZATION','nightly:2026-12-20','SUCCEEDED')`.execute(
        db,
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'integrity_runs_scheduled_bucket' });

    // Before 18:00 UTC, the most recent Dhaka midnight still belongs to the preceding UTC date.
    const resumedAt = new Date('2026-12-26T17:59:00Z');
    const counts = await Promise.all([
      scheduleDueIntegrityRuns(db, resumedAt),
      scheduleDueIntegrityRuns(peer.db, resumedAt),
    ]);
    expect(counts.reduce((total, count) => total + count, 0)).toBe(2);
    const runs = () =>
      sql<{ execution_key: string; selected_check_ids: string[]; status: string }>`
      select execution_key,selected_check_ids,status from platform.integrity_runs
      where organization_id=${organization.id} and execution_key<>'nightly:2026-12-20'
      order by execution_key`.execute(db);
    expect((await runs()).rows).toEqual([
      {
        execution_key: 'frequent:2026-12-26T17',
        status: 'QUEUED',
        selected_check_ids: integrityCheckRegistry
          .filter((check) => check.schedule === 'FREQUENT')
          .map((check) => check.id),
      },
      {
        execution_key: 'nightly:2026-12-25',
        status: 'QUEUED',
        selected_check_ids: integrityCheckRegistry
          .filter((check) => check.schedule === 'NIGHTLY')
          .map((check) => check.id),
      },
    ]);
    expect(await processIntegrityRuns(db, 'integrity-schedule-test', 2)).toBe(2);
    expect(await scheduleDueIntegrityRuns(peer.db, resumedAt)).toBe(0);
    expect((await runs()).rows.map((run) => run.status)).toEqual(['SUCCEEDED', 'SUCCEEDED']);

    expect(await scheduleDueIntegrityRuns(db, new Date('2026-12-26T18:00:00Z'))).toBe(2);
    expect(await scheduleDueIntegrityRuns(db, new Date('2026-12-30T19:01:00Z'))).toBe(2);
    expect(
      (await runs()).rows
        .filter((run) => run.execution_key.startsWith('nightly:'))
        .map((run) => run.execution_key),
    ).toEqual(['nightly:2026-12-25', 'nightly:2026-12-26', 'nightly:2026-12-30']);
  } finally {
    await peer.close();
    await isolated.close();
  }
}, 30_000);
