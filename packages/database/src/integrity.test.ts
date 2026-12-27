import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import {
  executeIntegrityRepair,
  executeIntegrityRun,
  getIntegrityFinding,
  getIntegrityOverview,
  getIntegrityRun,
  listIntegrityFindings,
  processIntegrityRuns,
  previewIntegrityRepair,
  requestIntegrityRun,
} from './integrity.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 4,
});

afterAll(async () => database.close());

async function organization(label: string) {
  return createOrganization(database.db, {
    code: `integrity-${label}-${crypto.randomUUID().slice(0, 8)}`,
    displayName: `Integrity ${label}`,
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
}

async function rejectSuccessfulCheck<T>(organizationId: string, run: () => Promise<T>) {
  await sql`alter table platform.integrity_run_checks add constraint test_integrity_outcome_failure
    check (organization_id<>${sql.lit(organizationId)}::uuid or status<>'SUCCEEDED')`.execute(
    database.db,
  );
  try {
    return await run();
  } finally {
    await sql`alter table platform.integrity_run_checks drop constraint test_integrity_outcome_failure`.execute(
      database.db,
    );
  }
}

async function detectFinding(organizationId: string, checkId: string, code: string) {
  const run = await requestIntegrityRun(database.db, {
    organizationId,
    triggerType: 'TARGETED',
    checkIds: [checkId],
  });
  expect(await executeIntegrityRun(database.db, run.id)).toMatchObject({ status: 'SUCCEEDED' });
  const findings = await listIntegrityFindings(database.db, {
    organizationId,
    checkId,
    query: code,
    page: 1,
    pageSize: 10,
  });
  expect(findings.items).toHaveLength(1);
  const id = (findings.items[0] as { id: string }).id;
  return getIntegrityFinding(database.db, organizationId, id);
}

describe('durable System Integrity orchestration', () => {
  it.each([false, true])(
    'prevents an expired worker from publishing (recovery ran before it resumed: %s)',
    async (recoverBeforeResume) => {
      const tenant = await organization('lease-expiry');
      await sql`insert into platform.jobs
        (organization_id,queue_name,job_type,payload_version,payload,status,initiator_type,authorization_mode)
        values(${tenant.id},'default','test.integrity.lease',1,'{}'::jsonb,'DEAD_LETTER','SYSTEM','SYSTEM')`.execute(
        database.db,
      );
      const run = await requestIntegrityRun(database.db, {
        organizationId: tenant.id,
        triggerType: 'TARGETED',
        checkIds: ['payments.core', 'platform.recovery'],
      });

      let oldWorker: ReturnType<typeof executeIntegrityRun> | undefined;
      try {
        await database.db.transaction().execute(async (blocker) => {
          await sql`lock table platform.jobs in access exclusive mode`.execute(blocker);
          oldWorker = executeIntegrityRun(database.db, run.id, 'old-worker');
          await expect
            .poll(() => getIntegrityRun(database.db, tenant.id, run.id))
            .toMatchObject({
              status: 'RUNNING',
              checks_completed: 1,
              checks: [
                { check_id: 'payments.core', status: 'SUCCEEDED' },
                { check_id: 'platform.recovery', status: 'RUNNING' },
              ],
            });
          await sql`update platform.integrity_runs set lease_expires_at=clock_timestamp()-interval '1 second'
            where id=${run.id}::uuid`.execute(database.db);
          if (recoverBeforeResume) await processIntegrityRuns(database.db, 'replacement-worker');
        });
      } finally {
        expect(await oldWorker).toBeUndefined();
      }
      await processIntegrityRuns(database.db, 'replacement-worker');
      expect(await getIntegrityRun(database.db, tenant.id, run.id)).toMatchObject({
        status: 'INTERRUPTED',
        checks_completed: 1,
        checks_failed: 0,
        findings_detected: 0,
        checks: [
          { check_id: 'payments.core', status: 'SUCCEEDED' },
          { check_id: 'platform.recovery', status: 'SKIPPED', error_code: 'RUN_LEASE_EXPIRED' },
        ],
      });
      expect(
        await listIntegrityFindings(database.db, {
          organizationId: tenant.id,
          page: 1,
          pageSize: 25,
        }),
      ).toMatchObject({ items: [] });
    },
  );

  it('rolls back findings, timeline events and outbox alerts if the check outcome fails to persist', async () => {
    const tenant = await organization('atomic-result');
    await sql`with integration as (
      insert into integrations.integrations(organization_id,provider_code,integration_type,name)
      values(${tenant.id},'TEST','COURIER','Test integration') returning id
    ), account as (
      insert into integrations.integration_accounts(organization_id,integration_id,name)
      select ${tenant.id}::uuid,id,'Test account' from integration returning id
    ) insert into integrations.integration_operations
      (organization_id,integration_account_id,operation_type,operation_key,local_entity_type,local_entity_id,request_fingerprint,status)
      select ${tenant.id}::uuid,id,'TEST','integrity-audit','test.order',${crypto.randomUUID()}::uuid,'test','UNKNOWN_OUTCOME' from account`.execute(
      database.db,
    );

    const scan = () =>
      requestIntegrityRun(database.db, {
        organizationId: tenant.id,
        triggerType: 'TARGETED',
        checkIds: ['platform.recovery'],
      });
    const failed = await scan();
    await rejectSuccessfulCheck(tenant.id, () => executeIntegrityRun(database.db, failed.id));

    expect(await getIntegrityRun(database.db, tenant.id, failed.id)).toMatchObject({
      status: 'FAILED',
      checks_completed: 0,
      checks_failed: 1,
      findings_detected: 0,
      checks: [{ status: 'FAILED', error_code: 'CHECK_EXECUTION_FAILED' }],
    });
    const records = () =>
      sql`select
      (select count(*)::int from platform.integrity_issues where organization_id=${tenant.id}) as findings,
      (select count(*)::int from platform.integrity_finding_events where organization_id=${tenant.id}) as events,
      (select count(*)::int from platform.outbox_events where organization_id=${tenant.id}
        and event_type='integrity.critical_finding.detected') as alerts`.execute(database.db);
    expect((await records()).rows).toEqual([{ findings: 0, events: 0, alerts: 0 }]);

    const retry = await scan();
    expect(await executeIntegrityRun(database.db, retry.id)).toMatchObject({
      status: 'SUCCEEDED',
      checksCompleted: 1,
      findingsDetected: 1,
    });
    expect((await records()).rows).toEqual([{ findings: 1, events: 1, alerts: 1 }]);
  });

  it('keeps an Analytics finding open when repair verification cannot commit', async () => {
    const tenant = await organization('repair-verification');
    const finding = await sql<{ id: string }>`insert into platform.integrity_issues
      (organization_id,check_id,check_version,fingerprint,domain,category,issue_type,severity,confidence,status,summary)
      values(${tenant.id},'analytics.projection',1,'test-analytics-drift','Analytics','PROJECTION','TEST_DRIFT','WARNING','HIGH','OPEN','Test Analytics drift')
      returning id::text`.execute(database.db);
    const findingId = finding.rows[0]!.id;
    const repair = await rejectSuccessfulCheck(tenant.id, () =>
      executeIntegrityRepair(database.db, {
        organizationId: tenant.id,
        actorId: crypto.randomUUID(),
        findingId,
        findingVersion: 1,
        repairKey: 'ANALYTICS',
        idempotencyKey: 'test-verification-failure',
      }),
    );
    expect(repair).toMatchObject({
      status: 'VERIFICATION_FAILED',
      verificationOutcome: 'CHECK_INCOMPLETE',
      verificationRunId: expect.any(String),
    });
    expect(await getIntegrityFinding(database.db, tenant.id, findingId)).toMatchObject({
      status: 'OPEN',
    });
  });

  it('previews an Analytics rebuild, repairs an actual missing Order fact, and replays the same receipt', async () => {
    const tenant = await organization('analytics-rebuild');
    const order = await sql<{ id: string }>`insert into orders.orders
      (organization_id,order_number,currency_code,payment_method,subtotal_amount,discount_amount,total_amount)
      values (${tenant.id},'INTEGRITY-TEST-ORDER','BDT','COD',100,0,100) returning id::text`.execute(
      database.db,
    );
    const finding = await detectFinding(tenant.id, 'analytics.projection', 'MISSING_ORDER_FACT');
    const input = {
      organizationId: tenant.id,
      findingId: finding.id,
      actorId: crypto.randomUUID(),
    };
    const preview = await previewIntegrityRepair(database.db, input);
    expect(preview).toMatchObject({ key: 'ANALYTICS', target: { scope: 'ORGANIZATION' } });
    const facts = () =>
      sql`select source_order_id::text from analytics.order_facts where organization_id=${tenant.id}`.execute(
        database.db,
      );
    expect((await facts()).rows).toEqual([]);
    const request = {
      ...input,
      findingVersion: preview.findingVersion,
      repairKey: preview.key,
      idempotencyKey: 'analytics-confirmed-preview',
    };
    const receipt = await executeIntegrityRepair(database.db, request);
    expect(receipt).toMatchObject({
      status: 'SUCCEEDED',
      verificationOutcome: 'CLEARED',
      verificationRunId: expect.any(String),
    });
    expect(await executeIntegrityRepair(database.db, request)).toEqual(receipt);
    expect((await facts()).rows).toEqual([{ source_order_id: order.rows[0]!.id }]);
    expect(await getIntegrityFinding(database.db, tenant.id, finding.id)).toMatchObject({
      status: 'RESOLVED',
      events: expect.arrayContaining([expect.objectContaining({ event_type: 'REPAIR_SUCCEEDED' })]),
      repairs: [{ id: receipt.id, verification_run_id: receipt.verificationRunId }],
    });
  });

  it('previews and verifies a product rating rebuild when the count matches and the score differs', async () => {
    const tenant = await organization('ratings-rebuild');
    const product = await sql<{ id: string }>`with product_type as (
      insert into catalog.product_types(organization_id,code,name) values(${tenant.id},'test-type','Test type') returning id
    ) insert into catalog.products(organization_id,product_type_id,handle,title)
      select ${tenant.id}::uuid,id,'test-ratings','Test ratings' from product_type returning id::text`.execute(
      database.db,
    );
    const productId = product.rows[0]!.id;
    const review = await sql<{ id: string }>`with customer as (
      insert into customers.customers(organization_id,customer_number,display_name) values(${tenant.id},'TEST-RATINGS','Test customer') returning id
    ) insert into reviews.reviews(organization_id,product_id,customer_id,visibility_status)
      select ${tenant.id}::uuid,${productId}::uuid,id,'VISIBLE' from customer returning id::text`.execute(
      database.db,
    );
    const reviewId = review.rows[0]!.id;
    await sql`with approved as (
      insert into reviews.review_revisions(organization_id,review_id,revision_number,rating,public_display_name,moderation_status)
      values(${tenant.id},${reviewId},1,5,'Test customer','APPROVED') returning id
    ) update reviews.reviews set published_revision_id=approved.id from approved where reviews.id=${reviewId}`.execute(
      database.db,
    );
    await sql`insert into reviews.product_rating_summary(organization_id,product_id,rating_count,rating_sum,rating_2_count)
      values(${tenant.id},${productId},1,2,1)`.execute(database.db);

    const finding = await detectFinding(tenant.id, 'reviews.projection', 'RATING_SUMMARY_DRIFT');
    expect(finding).toMatchObject({
      entity_id: productId,
      repairability: 'REBUILDABLE_PROJECTION',
      details: {
        expected: 'Rating count 1 · Total stars 5',
        observed: 'Rating count 1 · Total stars 2',
      },
    });
    const input = {
      organizationId: tenant.id,
      findingId: finding.id,
      actorId: crypto.randomUUID(),
    };
    const preview = await previewIntegrityRepair(database.db, input);
    expect(preview).toMatchObject({
      key: 'REVIEW_RATINGS',
      target: { scope: 'PRODUCT', entityId: productId },
    });
    const request = {
      ...input,
      findingVersion: preview.findingVersion,
      repairKey: preview.key,
      idempotencyKey: 'ratings-confirmed-preview',
    };
    await expect(
      executeIntegrityRepair(database.db, {
        ...request,
        findingVersion: preview.findingVersion + 1,
      }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
    expect(await executeIntegrityRepair(database.db, request)).toMatchObject({
      status: 'SUCCEEDED',
      verificationOutcome: 'CLEARED',
    });
    expect(
      (
        await sql`select rating_count,rating_sum from reviews.product_rating_summary
      where organization_id=${tenant.id} and product_id=${productId}`.execute(database.db)
      ).rows,
    ).toEqual([{ rating_count: 1, rating_sum: 5 }]);
    expect(await getIntegrityFinding(database.db, tenant.id, finding.id)).toMatchObject({
      status: 'RESOLVED',
    });
  });

  it('executes every registered check against a clean Organization without failed coverage', async () => {
    const tenant = await organization('catalog');
    const run = await requestIntegrityRun(database.db, {
      organizationId: tenant.id,
      triggerType: 'MANUAL',
    });
    expect(await executeIntegrityRun(database.db, run.id)).toEqual(
      expect.objectContaining({ status: 'SUCCEEDED', checksFailed: 0 }),
    );
  });

  it('deduplicates recurrence, isolates tenants, and resolves only after a successful clean recheck', async () => {
    const [first, second] = await Promise.all([organization('first'), organization('second')]);
    const job = await sql<{ id: string }>`insert into platform.jobs
      (organization_id,queue_name,job_type,payload_version,payload,status,initiator_type,authorization_mode)
      values(${first.id},'default','test.integrity.dead-letter',1,'{}'::jsonb,'DEAD_LETTER','SYSTEM','SYSTEM') returning id::text`.execute(
      database.db,
    );

    const initial = await requestIntegrityRun(database.db, {
      organizationId: first.id,
      triggerType: 'MANUAL',
      checkIds: ['platform.recovery'],
    });
    expect((await executeIntegrityRun(database.db, initial.id))?.status).toBe('SUCCEEDED');

    const firstList = await listIntegrityFindings(database.db, {
      organizationId: first.id,
      page: 1,
      pageSize: 25,
      status: 'OPEN',
    });
    expect(firstList.items).toEqual([
      expect.objectContaining({ code: 'DEAD_LETTER_JOB', occurrence_count: 1 }),
    ]);
    expect(
      (
        await listIntegrityFindings(database.db, {
          organizationId: second.id,
          page: 1,
          pageSize: 25,
        })
      ).items,
    ).toEqual([]);

    const repeated = await requestIntegrityRun(database.db, {
      organizationId: first.id,
      triggerType: 'MANUAL',
      checkIds: ['platform.recovery'],
    });
    await executeIntegrityRun(database.db, repeated.id);
    const repeatedList = await listIntegrityFindings(database.db, {
      organizationId: first.id,
      page: 1,
      pageSize: 25,
      status: 'OPEN',
    });
    expect(repeatedList.items[0]).toEqual(expect.objectContaining({ occurrence_count: 2 }));

    const findingId = String((repeatedList.items[0] as { id: string }).id);
    await sql`delete from platform.jobs where id=${job.rows[0]!.id}::uuid`.execute(database.db);
    const clean = await requestIntegrityRun(database.db, {
      organizationId: first.id,
      triggerType: 'MANUAL',
      checkIds: ['platform.recovery'],
    });
    await executeIntegrityRun(database.db, clean.id);
    expect(await getIntegrityFinding(database.db, first.id, findingId)).toEqual(
      expect.objectContaining({ status: 'RESOLVED' }),
    );
  });

  it('rejects equivalent overlapping scans and records unavailable definitions as failed coverage', async () => {
    const tenant = await organization('concurrency');
    const first = await requestIntegrityRun(database.db, {
      organizationId: tenant.id,
      triggerType: 'MANUAL',
      checkIds: ['platform.recovery'],
    });
    await expect(
      requestIntegrityRun(database.db, {
        organizationId: tenant.id,
        triggerType: 'MANUAL',
        checkIds: ['platform.recovery'],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await executeIntegrityRun(database.db, first.id);

    const unavailable = await sql<{ id: string }>`insert into platform.integrity_runs
      (organization_id,trigger_type,scope_type,selected_check_ids,execution_key,status,checks_total)
      values(${tenant.id},'MANUAL','ORGANIZATION',array['removed.definition'],'test:removed','QUEUED',1)
      returning id::text`.execute(database.db);
    await executeIntegrityRun(database.db, unavailable.rows[0]!.id);
    expect(await getIntegrityRun(database.db, tenant.id, unavailable.rows[0]!.id)).toEqual(
      expect.objectContaining({ status: 'FAILED', checks_failed: 1 }),
    );
  });

  it('computes honest overview metrics and filters findings by search term and repairability', async () => {
    const tenant = await organization('overview');

    // Before any scans, status is NOT_ASSESSED
    const initialOverview = await getIntegrityOverview(database.db, tenant.id);
    expect(initialOverview.overallStatus).toBe('NOT_ASSESSED');
    expect(initialOverview.latestRun).toBeNull();
    expect(initialOverview.modules.every((module) => module.status === 'NOT_RUN')).toBe(true);
    expect(initialOverview.checksSummary.total).toBe(13);

    // Create a dead letter job to produce a finding
    await sql`insert into platform.jobs
      (organization_id,queue_name,job_type,payload_version,payload,status,initiator_type,authorization_mode)
      values(${tenant.id},'default','test.integrity.overview-dead-letter',1,'{}'::jsonb,'DEAD_LETTER','SYSTEM','SYSTEM')`.execute(
      database.db,
    );

    const run = await requestIntegrityRun(database.db, {
      organizationId: tenant.id,
      triggerType: 'MANUAL',
      checkIds: ['platform.recovery'],
    });
    await executeIntegrityRun(database.db, run.id);

    // After scan with finding, overallStatus is ATTENTION_REQUIRED or CRITICAL_ISSUES_DETECTED
    const postOverview = await getIntegrityOverview(database.db, tenant.id);
    expect(postOverview.findingsCounts.totalOpen).toBe(1);
    expect(postOverview.latestRun).toEqual(
      expect.objectContaining({ status: 'SUCCEEDED', findings_detected: 1 }),
    );
    expect(postOverview.recentFindings.length).toBe(1);
    expect(postOverview.modules.find((module) => module.module === 'Finance')?.status).toBe(
      'NOT_RUN',
    );
    expect(postOverview.modules.find((module) => module.module === 'Inventory')?.status).toBe(
      'NOT_RUN',
    );

    // Search query filter
    const matchSearch = await listIntegrityFindings(database.db, {
      organizationId: tenant.id,
      page: 1,
      pageSize: 10,
      query: 'DEAD_LETTER_JOB',
    });
    expect(matchSearch.items.length).toBe(1);

    const noMatchSearch = await listIntegrityFindings(database.db, {
      organizationId: tenant.id,
      page: 1,
      pageSize: 10,
      query: 'NON_EXISTENT_QUERY',
    });
    expect(noMatchSearch.items.length).toBe(0);

    // Repairable filter (DEAD_LETTER_JOB is diagnosis only)
    const repairableList = await listIntegrityFindings(database.db, {
      organizationId: tenant.id,
      page: 1,
      pageSize: 10,
      repairableOnly: true,
    });
    expect(repairableList.items.length).toBe(0);
  });

  it('reports stale, never-run and outdated checks independently of critical findings and scan activity', async () => {
    const tenant = await organization('dashboard-coverage');
    const run = await requestIntegrityRun(database.db, {
      organizationId: tenant.id,
      triggerType: 'TARGETED',
      checkIds: ['payments.core', 'finance.core'],
    });
    await executeIntegrityRun(database.db, run.id);
    const current = await getIntegrityOverview(database.db, tenant.id);
    expect(current.overallStatus).toBe('CHECKS_INCOMPLETE');
    expect(current.checkCoverage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkId: 'payments.core', status: 'CURRENT' }),
        expect.objectContaining({
          checkId: 'inventory.core',
          status: 'NOT_RUN',
          lastSuccessfulAt: null,
        }),
      ]),
    );

    await sql`update platform.integrity_run_checks set completed_at=now()-interval '3 hours'
      where run_id=${run.id}::uuid and check_id='payments.core'`.execute(database.db);
    await sql`update platform.integrity_run_checks set check_version=check_version-1
      where run_id=${run.id}::uuid and check_id='finance.core'`.execute(database.db);
    await sql`insert into platform.integrity_issues
      (organization_id,check_id,check_version,fingerprint,domain,category,issue_type,severity,confidence,status,summary)
      values(${tenant.id},'finance.core',1,'test-critical','Finance','FINANCIAL','TEST_CRITICAL','CRITICAL','HIGH','INVESTIGATING','Critical finding under investigation')`.execute(
      database.db,
    );
    const queued = await requestIntegrityRun(database.db, {
      organizationId: tenant.id,
      triggerType: 'TARGETED',
      checkIds: ['payments.core', 'inventory.core'],
    });

    const overview = await getIntegrityOverview(database.db, tenant.id);
    expect(overview).toMatchObject({
      overallStatus: 'CRITICAL_ISSUES_DETECTED',
      findingsCounts: { critical: 1 },
      activeRun: { id: queued.id, status: 'QUEUED' },
      queueHealth: { queuedRuns: 1, runningRuns: 0 },
      checkCoverage: expect.arrayContaining([
        expect.objectContaining({
          checkId: 'payments.core',
          status: 'STALE',
          lastSuccessfulAt: expect.any(String),
        }),
        expect.objectContaining({
          checkId: 'finance.core',
          status: 'OUTDATED',
          lastSuccessfulAt: expect.any(String),
        }),
        expect.objectContaining({ checkId: 'inventory.core', status: 'NOT_RUN' }),
      ]),
    });
    expect(
      await listIntegrityFindings(database.db, {
        organizationId: tenant.id,
        status: 'ACTIVE',
        page: 1,
        pageSize: 25,
      }),
    ).toMatchObject({
      items: [{ severity: 'CRITICAL', status: 'INVESTIGATING' }],
      pagination: { totalItems: 1 },
    });

    await executeIntegrityRun(database.db, queued.id);
    expect(await getIntegrityOverview(database.db, tenant.id)).toMatchObject({
      overallStatus: 'CRITICAL_ISSUES_DETECTED',
      queueHealth: { queuedRuns: 0, runningRuns: 0 },
      checkCoverage: expect.arrayContaining([
        expect.objectContaining({ checkId: 'payments.core', status: 'CURRENT' }),
        expect.objectContaining({ checkId: 'inventory.core', status: 'CURRENT' }),
      ]),
    });
  });
});
