import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase } from '../index.js';
import { createOrganization } from '../platform.js';
import * as finance from '../finance.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 6,
});
const actorId = undefined as never;
afterAll(() => database.close());

async function fixture() {
  const org = await createOrganization(database.db, {
    code: `treasury-${crypto.randomUUID()}`,
    displayName: 'Treasury review',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const create = (name: string, openingBalance?: string) =>
    finance.createFinancialAccount(database.db, {
      organizationId: org.id,
      actorId,
      name,
      accountNumber: name,
      currencyCode: 'BDT',
      accountType: 'CASH',
      ...(openingBalance ? { openingBalance } : {}),
      idempotencyKey: crypto.randomUUID(),
    });
  return { organizationId: org.id, create };
}

describe('Treasury command recovery and account lifecycle', () => {
  it('posts a balanced journal once, reports exact movements, and locks its closed period', async () => {
    const { organizationId } = await fixture();
    const actorId = crypto.randomUUID();
    const email = actorId + '@example.test';
    await sql`insert into iam.users(id,name,email,email_normalized)
      values(${actorId},'Accountant',${email},${email})`.execute(database.db);
    const owner = { organizationId, actorId };
    await finance.createLedgerAccount(database.db, owner, {
      code: '1100',
      name: 'Cash',
      class: 'ASSET',
    });
    await finance.createLedgerAccount(database.db, owner, {
      code: '3100',
      name: 'Capital',
      class: 'EQUITY',
    });
    const period = await finance.createAccountingPeriod(database.db, owner, {
      label: 'January 2020',
      from: '2020-01-01',
      to: '2020-01-31',
    });
    await expect(
      finance.createAccountingPeriod(database.db, owner, {
        label: 'Overlapping',
        from: '2020-01-31',
        to: '2020-02-10',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const input = {
      date: '2020-01-04',
      currency: 'BDT',
      description: 'Record opening capital',
      idempotencyKey: crypto.randomUUID(),
      lines: [
        { code: '1100', amount: '500.4321' },
        { code: '3100', amount: '-500.4321' },
      ],
    };
    await expect(
      finance.postAccountingJournal(database.db, owner, {
        ...input,
        lines: [input.lines[0]!, { code: '3100', amount: '-2' }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const posted = await finance.postAccountingJournal(database.db, owner, input);
    expect(await finance.postAccountingJournal(database.db, owner, input)).toEqual(posted);
    expect(
      (await finance.accountingJournalLines(database.db, organizationId, posted.id)).map(
        ({ amount }) => amount,
      ),
    ).toEqual(['500.4321', '-500.4321']);
    const balances = await finance.accountingTrialBalance(
      database.db,
      organizationId,
      '2020-01-01',
      '2020-01-31',
      'BDT',
      1,
    );
    expect(balances.items[0]).toMatchObject({ debit: '500.4321', closing: '500.4321' });
    expect(balances.items[1]).toMatchObject({ credit: '500.4321', closing: '-500.4321' });
    expect(
      await finance.accountingManagementReport(
        database.db,
        organizationId,
        '2020-01-01',
        '2020-01-31',
        'BDT',
      ),
    ).toMatchObject({
      journal_count: 1,
      assets: '500.4321',
      equity: '500.4321',
      position_difference: '0.0000',
    });
    await finance.closeAccountingPeriod(database.db, owner, period.id);
    await expect(
      finance.postAccountingJournal(database.db, owner, {
        ...input,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await finance.postAccountingJournal(database.db, owner, input)).toEqual(posted);
    await finance.createAccountingPeriod(database.db, owner, {
      label: 'February 2020',
      from: '2020-02-01',
      to: '2020-02-29',
    });
    const reversal = {
      date: '2020-02-01',
      reason: 'Reverse duplicate capital',
      idempotencyKey: crypto.randomUUID(),
    };
    const corrected = await finance.reverseAccountingJournal(
      database.db,
      owner,
      posted.id,
      reversal,
    );
    expect(await finance.reverseAccountingJournal(database.db, owner, posted.id, reversal)).toEqual(
      corrected,
    );
    expect(
      (await finance.accountingJournalLines(database.db, organizationId, corrected.id)).map(
        ({ amount }) => amount,
      ),
    ).toEqual(['-500.4321', '500.4321']);
    await expect(
      finance.reverseAccountingJournal(database.db, owner, posted.id, {
        ...reversal,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('reverses a manual cash adjustment once and exposes the committed actor receipt', async () => {
    const { organizationId, create } = await fixture();
    const account = await create('Reversal account', '20');
    const reviewerId = crypto.randomUUID();
    const email = reviewerId + '@example.test';
    await sql`insert into iam.users(id,name,email,email_normalized)
      values(${reviewerId},'Finance reviewer',${email},${email})`.execute(database.db);
    const original = await finance.createExternalMovement(database.db, {
      organizationId,
      actorId: reviewerId,
      accountId: account.id,
      amount: '3.1234',
      description: 'Mistaken manual adjustment',
      idempotencyKey: crypto.randomUUID(),
    });
    const input = {
      organizationId,
      actorId: reviewerId,
      transactionId: original.financeTransactionId,
      reason: 'Mistaken manual adjustment',
      idempotencyKey: crypto.randomUUID(),
    };
    const reversed = await finance.reverseCashAdjustment(database.db, input);
    expect(await finance.reverseCashAdjustment(database.db, input)).toEqual(reversed);
    await expect(
      finance.reverseCashAdjustment(database.db, {
        ...input,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await finance.getFinancialAccountDetail(database.db, organizationId, account.id))
        .ledger_balance,
    ).toBe('20.0000');
    expect(
      (await finance.listTreasuryReceipts(database.db, organizationId, reviewerId, 1)).items,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          operation: 'finance.cash.adjust.reverse',
          reference: expect.any(String),
        }),
      ]),
    );
    expect(
      (await finance.listTreasuryReceipts(database.db, organizationId, crypto.randomUUID(), 1))
        .items,
    ).toEqual([]);
  });

  it('paginates and searches account balances with tenant-wide exact totals', async () => {
    const { organizationId, create } = await fixture();
    const highest = await create('Main-100%', '100.0001');
    await create('Main-Other', '20');
    const other = await fixture();
    await other.create('Main-Separate', '900');
    const first = await finance.listAccountDirectory(database.db, organizationId, { pageSize: 1 });
    expect(first.items.map(({ id }) => id)).toEqual([highest.id]);
    expect(first.summary.balances[0]?.total).toBe('120.0001');
    const filtered = await finance.listAccountDirectory(database.db, organizationId, { q: '100%' });
    expect(filtered.pagination.totalItems).toBe(1);
    expect(filtered.summary.totalCount).toBe(2);
    const options = await finance.searchAccountOptions(database.db, organizationId, {
      q: 'Main',
      currency: 'BDT',
      status: 'ACTIVE',
      excludeId: highest.id,
    });
    expect(options.items.map(({ name }) => name)).toEqual(['Main-Other']);
  });

  it('imports a balanced statement, requires a real matching ledger entry and preserves closed evidence', async () => {
    const { organizationId, create } = await fixture();
    const userId = crypto.randomUUID(),
      email = userId + '@example.test';
    await sql`insert into iam.users(id,name,email,email_normalized) values(${userId},'Finance reviewer',${email},${email})`.execute(
      database.db,
    );
    const owner = { organizationId, actorId: userId },
      account = await create('IMPORT');
    const transactionNumber = crypto.randomUUID();
    await database.db.transaction().execute(async (tx) => {
      const posting = (
        await sql<{
          id: string;
        }>`insert into finance.finance_transactions(organization_id,transaction_number,transaction_type,description,occurred_at) values(${organizationId},${transactionNumber},'EXTERNAL_ADJUSTMENT','Statement evidence','2020-05-31T17:59:59Z') returning id`.execute(
          tx,
        )
      ).rows[0]!;
      await sql`insert into finance.financial_account_entries(organization_id,financial_account_id,finance_transaction_id,amount_delta,currency_code) values(${organizationId},${account.id},${posting.id},1.2345,'BDT')`.execute(
        tx,
      );
    });
    const input = {
      accountId: account.id,
      reference: 'May 2020',
      currency: 'BDT',
      from: '2020-05-01',
      to: '2020-05-31',
      opening: '0',
      closing: '1.2345',
      lines: [{ date: '2020-05-31', reference: 'Bank deposit', amount: '1.2345' }],
    };
    const imported = await finance.importStatement(database.db, owner, input);
    expect(await finance.importStatement(database.db, owner, input)).toEqual(imported);
    await expect(finance.closeStatement(database.db, owner, imported.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const line = (await finance.getStatement(database.db, organizationId, imported.id, 1))
      .lines[0]!;
    expect(
      (
        await finance.statementMatchCandidates(
          database.db,
          organizationId,
          imported.id,
          line.id,
          1,
          transactionNumber,
        )
      ).items,
    ).toEqual([
      expect.objectContaining({ transaction_number: transactionNumber, amount: '1.2345' }),
    ]);
    await finance.matchStatementLine(database.db, owner, imported.id, line.id, transactionNumber);
    await expect(
      finance.matchStatementLine(database.db, owner, imported.id, line.id, null, 'Stale reference'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await finance.getStatement(database.db, organizationId, imported.id, 1)).comparison.matches,
    ).toBe(true);
    await finance.closeStatement(database.db, owner, imported.id);
    await expect(
      finance.matchStatementLine(database.db, owner, imported.id, line.id, null),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await finance.listStatements(database.db, organizationId, account.id, 1))[0]?.closed_at,
    ).toBeTruthy();
  });
  it('reverses a transfer once, preserves both entries and replays the confirmed correction', async () => {
    const { organizationId, create } = await fixture();
    const source = await create('SOURCE', '50'),
      destination = await create('DEST');
    const original = await finance.createInternalTransfer(database.db, {
      organizationId,
      actorId,
      sourceAccountId: source.id,
      destinationAccountId: destination.id,
      amount: '25.1234',
      idempotencyKey: crypto.randomUUID(),
    });
    const request = {
      organizationId,
      actorId,
      transactionId: original.financeTransactionId,
      reason: 'Incorrect recipient',
      idempotencyKey: crypto.randomUUID(),
    };
    const reversal = await finance.reverseInternalTransfer(database.db, request);
    expect(await finance.reverseInternalTransfer(database.db, request)).toEqual(reversal);
    await expect(
      finance.reverseInternalTransfer(database.db, {
        ...request,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await finance.getFinancialAccountDetail(database.db, organizationId, source.id))
        .ledger_balance,
    ).toBe('50.0000');
  });
  it('compares a completed Dhaka day and exports opening, movement and closing balances', async () => {
    const { organizationId, create } = await fixture();
    const account = await create('STATEMENT', '12.3456');
    const request = {
      organizationId,
      actorId,
      accountId: account.id,
      observedBalance: '0',
      idempotencyKey: crypto.randomUUID(),
    };
    const statementDate = '2020-05-31';
    const comparison = await finance.reconcileFinancialAccount(database.db, {
      ...request,
      statementDate,
    });
    expect(comparison.status).toBe('CLOSED');
    expect(
      await finance.reconcileFinancialAccount(database.db, { ...request, statementDate }),
    ).toEqual(comparison);
    expect(
      (await finance.listReconciliations(database.db, organizationId, { accountId: account.id }))
        .items[0]?.statement_date,
    ).toBe(statementDate);
    await expect(
      finance.reconcileFinancialAccount(database.db, {
        ...request,
        idempotencyKey: crypto.randomUUID(),
        statementDate: '9999-01-01',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const csv = await finance.exportAccountStatement(
      database.db,
      organizationId,
      account.id,
      '2020-01-01',
      '2099-12-31',
    );
    expect(csv).toContain('Opening balance');
    expect(csv).toContain('"Closing balance",,12.3456');
    const other = await fixture();
    await expect(
      finance.exportAccountStatement(
        database.db,
        other.organizationId,
        account.id,
        '2020-01-01',
        '2099-12-31',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('paginates balance checks with tenant-scoped open counts and status filters', async () => {
    const { organizationId, create } = await fixture();
    const cash = await create('CASH', '1');
    for (let index = 0; index < 27; index++)
      await finance.reconcileFinancialAccount(database.db, {
        organizationId,
        actorId,
        accountId: cash.id,
        observedBalance: index % 2 ? '0' : '1',
      });
    const first = await finance.listReconciliations(database.db, organizationId, {
      accountId: cash.id,
      pageSize: 10,
    });
    expect(first.pagination).toEqual({ page: 1, pageSize: 10, totalItems: 27, totalPages: 3 });
    expect(first.openCount).toBe(13);
    const last = await finance.listReconciliations(database.db, organizationId, {
      accountId: cash.id,
      pageSize: 10,
      page: 3,
    });
    expect(last.items).toHaveLength(7);
    expect(last.items.some((item) => first.items.some((earlier) => earlier.id === item.id))).toBe(
      false,
    );
    const closed = await finance.listReconciliations(database.db, organizationId, {
      status: 'CLOSED',
    });
    expect(closed.pagination.totalItems).toBe(14);
    expect(closed.items.every((item) => item.status === 'CLOSED')).toBe(true);
    expect(closed.openCount).toBe(13);
    const other = await fixture();
    expect(
      (await finance.listReconciliations(database.db, other.organizationId, { accountId: cash.id }))
        .pagination.totalItems,
    ).toBe(0);
  });
  it('replays a drained transfer after deactivation without duplicating money or evidence', async () => {
    const { organizationId, create } = await fixture();
    const source = await create('SOURCE', '1');
    const destination = await create('DESTINATION');
    const request = {
      organizationId,
      actorId,
      sourceAccountId: source.id,
      destinationAccountId: destination.id,
      amount: '1',
      idempotencyKey: crypto.randomUUID(),
    };
    const original = await finance.createInternalTransfer(database.db, request);
    await finance.changeFinancialAccountStatus(database.db, {
      organizationId,
      actorId,
      accountId: source.id,
      expectedVersion: 1,
      status: 'INACTIVE',
      reason: 'Cash drawer retired',
    });
    expect(await finance.createInternalTransfer(database.db, request)).toEqual(original);
    await expect(
      finance.createInternalTransfer(database.db, { ...request, amount: '0.5' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const result = await sql<{ entries: string; delta: string; events: string }>`select
      (select count(*)::text from finance.financial_account_entries where finance_transaction_id=${original.financeTransactionId}) as entries,
      (select sum(amount_delta)::text from finance.financial_account_entries where finance_transaction_id=${original.financeTransactionId}) as delta,
      (select count(*)::text from audit.audit_events where organization_id=${organizationId} and action='finance.transfer.created') as events`.execute(
      database.db,
    );
    expect(result.rows[0]).toEqual({ entries: '2', delta: '0.0000', events: '1' });
  });

  it('serializes competing withdrawals and replays concurrent identical commands', async () => {
    const { organizationId, create } = await fixture();
    const source = await create('SOURCE', '1');
    const destination = await create('DESTINATION');
    const request = {
      organizationId,
      actorId,
      sourceAccountId: source.id,
      destinationAccountId: destination.id,
      amount: '0.7501',
      idempotencyKey: crypto.randomUUID(),
    };
    const replay = await Promise.all([
      finance.createInternalTransfer(database.db, request),
      finance.createInternalTransfer(database.db, request),
    ]);
    expect(replay[0]).toEqual(replay[1]);
    const competing = await Promise.allSettled(
      [0, 1].map(() =>
        finance.createInternalTransfer(database.db, {
          ...request,
          amount: '0.2',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    );
    expect(competing.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await finance.getFinancialAccountDetail(database.db, organizationId, source.id))
        .ledger_balance,
    ).toBe('0.0499');
  });

  it('rejects opening balance after net-zero activity and serializes competing initial balances', async () => {
    const { organizationId, create } = await fixture();
    const used = await create('USED');
    for (const amount of ['1', '-1'])
      await finance.createExternalMovement(database.db, {
        organizationId,
        actorId,
        accountId: used.id,
        amount,
        description: 'Count correction',
        idempotencyKey: crypto.randomUUID(),
      });
    expect(
      (await finance.getFinancialAccountDetail(database.db, organizationId, used.id))
        .canSetOpeningBalance,
    ).toBe(false);
    await expect(
      finance.setFinancialAccountOpeningBalance(database.db, {
        organizationId,
        actorId,
        accountId: used.id,
        amount: '5',
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const fresh = await create('FRESH');
    const results = await Promise.allSettled(
      [0, 1].map(() =>
        finance.setFinancialAccountOpeningBalance(database.db, {
          organizationId,
          actorId,
          accountId: fresh.id,
          amount: '5',
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await finance.getFinancialAccountDetail(database.db, organizationId, fresh.id))
        .ledger_balance,
    ).toBe('5.0000');
  });

  it('replays adjustments after balance changes and validates explanation, range, and tenant ownership', async () => {
    const { organizationId, create } = await fixture();
    const cash = await create('CASH', '1');
    const request = {
      organizationId,
      actorId,
      accountId: cash.id,
      amount: '-1',
      description: 'Cash count correction',
      idempotencyKey: crypto.randomUUID(),
    };
    const result = await finance.createExternalMovement(database.db, request);
    expect(await finance.createExternalMovement(database.db, request)).toEqual(result);
    await expect(
      finance.createExternalMovement(database.db, {
        ...request,
        idempotencyKey: crypto.randomUUID(),
        description: ' ',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      finance.createExternalMovement(database.db, {
        ...request,
        idempotencyKey: crypto.randomUUID(),
        amount: '10000000000000000',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const other = await fixture();
    await expect(
      finance.createExternalMovement(database.db, {
        ...request,
        organizationId: other.organizationId,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
