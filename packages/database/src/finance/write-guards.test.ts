import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { isolatedCartDatabase } from '../testing/cart-fixture.js';
import { migrationProvider } from '../migrations/index.js';
import { runMigrations } from '../migrate.js';
import { createOrganization } from '../platform.js';
import * as finance from '../finance.js';
import { executeIntegrityRun, requestIntegrityRun } from '../integrity.js';

let isolated: Awaited<ReturnType<typeof isolatedCartDatabase>>;
let organizationId: string;
let cashId: string;
let bankId: string;
const db = () => isolated.database.db;
beforeAll(async () => {
  isolated = await isolatedCartDatabase();
  const before = await new Migrator({ db: db(), provider: migrationProvider }).migrateTo(
    '3236_exact_return_cost',
  );
  if (before.error) throw before.error;
  organizationId = (
    await createOrganization(db(), {
      code: `guard-${crypto.randomUUID()}`,
      displayName: 'Financial guard test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    })
  ).id;
  const make = (name: string) =>
    finance.createFinancialAccount(db(), {
      organizationId,
      actorId: undefined as never,
      accountNumber: name,
      name,
      accountType: 'CASH',
      currencyCode: 'BDT',
      openingBalance: '10',
      idempotencyKey: crypto.randomUUID(),
    });
  cashId = (await make('CASH')).id;
  bankId = (await make('BANK')).id;
  // Preserve a pre-upgrade anomaly for the independent checker to discover.
  await sql`insert into finance.finance_transactions(organization_id,transaction_number,transaction_type,description)
    values(${organizationId},'LEGACY-BROKEN','EXTERNAL_ADJUSTMENT','Pre-upgrade missing entry')`.execute(
    db(),
  );
  await runMigrations(db());
}, 60_000);
afterAll(async () => {
  await isolated?.close();
});

async function rawTransaction(
  type = 'EXTERNAL_ADJUSTMENT',
  action: (tx: ReturnType<typeof db>, id: string) => Promise<unknown>,
) {
  return db()
    .transaction()
    .execute(async (tx) => {
      const result = await sql<{
        id: string;
      }>`insert into finance.finance_transactions(organization_id,transaction_number,transaction_type,description)
      values(${organizationId},${crypto.randomUUID()},${type},'Synthetic low-level write') returning id`.execute(
        tx,
      );
      const id = result.rows[0]!.id;
      await action(tx, id);
      return id;
    });
}
const entry = (
  tx: ReturnType<typeof db>,
  id: string,
  accountId: string,
  amount: string,
  currency = 'BDT',
) =>
  sql`insert into finance.financial_account_entries(organization_id,finance_transaction_id,financial_account_id,amount_delta,currency_code)
  values(${organizationId},${id}::uuid,${accountId}::uuid,${amount}::numeric,${currency})`.execute(
    tx,
  );

describe('Independent finance database guards', () => {
  it('detects a disabled guard', async () => {
    await db()
      .transaction()
      .execute(async (tx) => {
        await sql`alter table finance.financial_account_entries disable trigger finance_entry_compatible`.execute(
          tx,
        );
        try {
          expect(
            (await finance.getFinanceSafetyStatus(tx, organizationId)).databaseGuards.enforced,
          ).toBe(false);
        } finally {
          await sql`alter table finance.financial_account_entries enable trigger finance_entry_compatible`.execute(
            tx,
          );
        }
      });
  });
  it('upgrades without inventing repairs, reports legacy anomalies, and never reports unrun checks as healthy', async () => {
    const initial = await finance.getFinanceSafetyStatus(db(), organizationId);
    expect(initial.databaseGuards).toEqual({ enforced: true, installed: 50, expected: 50 });
    expect(initial.lastCheck.status).toBe('NOT_RUN');
    const interrupted = await requestIntegrityRun(db(), {
      organizationId,
      triggerType: 'TARGETED',
      checkIds: ['finance.core'],
    });
    expect((await finance.getFinanceSafetyStatus(db(), organizationId)).lastCheck.status).toBe(
      'QUEUED',
    );
    await sql`update platform.integrity_runs set status='INTERRUPTED',completed_at=now() where id=${interrupted.id}`.execute(
      db(),
    );
    expect((await finance.getFinanceSafetyStatus(db(), organizationId)).lastCheck.status).toBe(
      'FAILED',
    );
    expect(await finance.verifyFinanceIntegrity(db(), organizationId)).toContain(
      'FINANCIAL_TRANSACTION_INCOMPLETE',
    );
    const run = await requestIntegrityRun(db(), {
      organizationId,
      triggerType: 'TARGETED',
      checkIds: ['finance.core'],
    });
    await executeIntegrityRun(db(), run.id);
    const status = await finance.getFinanceSafetyStatus(db(), organizationId);
    expect(status.lastCheck).toMatchObject({ status: 'SUCCEEDED', stale: false });
    expect(status.unresolvedCriticalFindings).toBeGreaterThan(0);
    for (const findingStatus of ['INVESTIGATING', 'ACCEPTED']) {
      await sql`update platform.integrity_issues set status=${findingStatus} where organization_id=${organizationId} and check_id='finance.core' and severity='CRITICAL'`.execute(
        db(),
      );
      expect(
        (await finance.getFinanceSafetyStatus(db(), organizationId)).unresolvedCriticalFindings,
      ).toBeGreaterThan(0);
    }
    const legacy = await sql<{
      count: string;
    }>`select count(*)::text as count from finance.finance_transactions where organization_id=${organizationId} and transaction_number='LEGACY-BROKEN'`.execute(
      db(),
    );
    expect(legacy.rows[0]?.count).toBe('1');
  });

  it('rejects missing entries and wrong currencies without leaving a transaction behind', async () => {
    const before = await finance.getFinancialAccountDetail(db(), organizationId, cashId);
    await expect(rawTransaction('EXTERNAL_ADJUSTMENT', async () => {})).rejects.toMatchObject({
      constraint: 'finance_transaction_entry_shape',
    });
    await expect(
      rawTransaction('EXTERNAL_ADJUSTMENT', (tx) =>
        entry(tx, crypto.randomUUID(), cashId, '1', 'USD'),
      ),
    ).rejects.toMatchObject({ constraint: 'finance_transaction_sealed' });
    await expect(
      rawTransaction('EXTERNAL_ADJUSTMENT', (tx, id) => entry(tx, id, cashId, '1', 'USD')),
    ).rejects.toMatchObject({ constraint: 'finance_entry_account_compatible' });
    expect(
      (await finance.getFinancialAccountDetail(db(), organizationId, cashId)).ledger_balance,
    ).toBe(before.ledger_balance);
  });

  it('rejects balanced but fictitious transfers and unauthorized overdrafts', async () => {
    await expect(
      rawTransaction('INTERNAL_TRANSFER', async (tx, id) => {
        await entry(tx, id, cashId, '-1');
        await entry(tx, id, bankId, '1');
      }),
    ).rejects.toMatchObject({ constraint: 'finance_transfer_conservation' });
    await expect(
      rawTransaction('EXTERNAL_ADJUSTMENT', (tx, id) => entry(tx, id, cashId, '-1000')),
    ).rejects.toMatchObject({ constraint: 'finance_account_funds_available' });
  });

  it('rejects invented non-cash waivers and forged overdraft reversal provenance', async () => {
    await expect(rawTransaction('CUSTOMER_BALANCE_WAIVER', async () => {})).rejects.toMatchObject({
      constraint: 'finance_cash_waiver_conservation',
    });
    await expect(
      db()
        .transaction()
        .execute(async (tx) => {
          const created = await sql<{
            id: string;
          }>`insert into finance.finance_transactions(organization_id,transaction_number,transaction_type,description,source_domain,source_id)
        values(${organizationId},${crypto.randomUUID()},'EXTERNAL_ADJUSTMENT','Forged reversal','payments.receipt_reversal',${crypto.randomUUID()}) returning id`.execute(
            tx,
          );
          await entry(tx, created.rows[0]!.id, cashId, '-1000');
        }),
    ).rejects.toMatchObject({ constraint: 'finance_receipt_reversal_conservation' });
  });

  it('records independent audit/outbox evidence and seals committed transactions', async () => {
    const id = await rawTransaction('EXTERNAL_ADJUSTMENT', (tx, id) => entry(tx, id, cashId, '1'));
    const evidence = await sql<{ audit: string; outbox: string }>`select
      (select count(*)::text from audit.audit_events where organization_id=${organizationId} and target_id=${id}::uuid and action='finance.transaction.recorded') as audit,
      (select count(*)::text from platform.outbox_events where organization_id=${organizationId} and aggregate_id=${id}::uuid and event_type='finance.transaction.recorded') as outbox`.execute(
      db(),
    );
    expect(evidence.rows[0]).toEqual({ audit: '1', outbox: '1' });
    await expect(entry(db(), id, cashId, '1')).rejects.toMatchObject({
      constraint: 'finance_transaction_sealed',
    });
    await expect(
      sql`update finance.financial_account_entries set amount_delta=9 where finance_transaction_id=${id}::uuid`.execute(
        db(),
      ),
    ).rejects.toMatchObject({ constraint: 'finance_posted_evidence_immutable' });
    await expect(
      sql`delete from finance.finance_transactions where id=${id}::uuid`.execute(db()),
    ).rejects.toMatchObject({ constraint: 'finance_posted_evidence_immutable' });
    await expect(sql`truncate finance.financial_account_entries`.execute(db())).rejects.toThrow();
    await expect(
      sql`update finance.financial_accounts set currency_code='USD' where id=${cashId}::uuid`.execute(
        db(),
      ),
    ).rejects.toMatchObject({ constraint: 'finance_account_identity_immutable' });
  });

  it('rolls back money if independent commit evidence cannot be stored', async () => {
    const before = (await finance.getFinancialAccountDetail(db(), organizationId, cashId))
      .ledger_balance;
    await sql`create function audit.reject_test_finance_trace() returns trigger language plpgsql as $$
      begin raise exception 'Synthetic trace storage failure'; end $$`.execute(db());
    await sql`create trigger reject_test_finance_trace before insert on audit.audit_events
      for each row when (new.action='finance.transaction.recorded') execute function audit.reject_test_finance_trace()`.execute(
      db(),
    );
    try {
      await expect(
        rawTransaction('EXTERNAL_ADJUSTMENT', (tx, id) => entry(tx, id, cashId, '3')),
      ).rejects.toThrow('Synthetic trace storage failure');
    } finally {
      await sql`drop trigger reject_test_finance_trace on audit.audit_events`.execute(db());
      await sql`drop function audit.reject_test_finance_trace()`.execute(db());
    }
    expect(
      (await finance.getFinancialAccountDetail(db(), organizationId, cashId)).ledger_balance,
    ).toBe(before);
  });

  it('serializes low-level competing debits even when the application omits its balance check', async () => {
    const results = await Promise.allSettled(
      [0, 1].map(() =>
        rawTransaction('EXTERNAL_ADJUSTMENT', (tx, id) => entry(tx, id, cashId, '-8')),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { constraint: 'finance_account_funds_available' },
    });
  });
});
