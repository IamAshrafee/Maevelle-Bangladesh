import { createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent } from '../platform.js';
import { FinanceDomainError } from './error.js';
import { validateStatementDate } from './statement-period.js';

type Db = Kysely<DatabaseSchema>;
type Owner = { organizationId: string; actorId: string };
type Line = { date: string; reference: string; amount: string };
type Import = {
  accountId: string;
  reference: string;
  currency: string;
  from: string;
  to: string;
  opening: string;
  closing: string;
  lines: Line[];
};
type Statement = {
  id: string;
  reference: string;
  account_id: string;
  currency_code: string;
  period_from: string;
  period_to: string;
  opening: string;
  closing: string;
  closed_at: string | null;
  timezone: string;
};
const invalid = (message: string) => new FinanceDomainError('VALIDATION_FAILED', message);
function units(value: string) {
  if (!/^-?(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/.test(value))
    throw invalid('Amounts require up to 16 integer and 4 decimal digits.');
  const [whole, fraction = ''] = value.replace('-', '').split('.');
  return (value.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(4, '0'));
}
async function evidence(
  db: Db,
  owner: Owner,
  id: string,
  action: string,
  metadata: Record<string, unknown>,
) {
  await appendAuditEvent(db, {
    ...owner,
    actorType: 'USER',
    action,
    targetType: 'finance.bank_statement',
    targetId: id,
    metadata,
  });
  await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,payload,occurred_at)
 values(${owner.organizationId},${action},1,'finance.bank_statement',${id},${JSON.stringify({ statementId: id, ...metadata })}::jsonb,now())`.execute(
    db,
  );
}
const columns = sql`id,reference,account_id,currency_code,period_from::text,period_to::text,opening::text,closing::text,closed_at::text,timezone`;
async function statement(db: Db, org: string, id: string, lock = false) {
  const row = (
    await sql<Statement>`select ${columns} from finance.bank_statements where organization_id=${org} and id=${id} ${lock ? sql`for update` : sql``}`.execute(
      db,
    )
  ).rows[0];
  if (!row) throw new FinanceDomainError('NOT_FOUND', 'Statement was not found.');
  return row;
}
export async function importStatement(db: Db, owner: Owner, input: Import) {
  validateStatementDate(input.from);
  validateStatementDate(input.to);
  const reference = input.reference.trim();
  if (input.from > input.to || !reference || reference.length > 160 || input.lines.length > 5000)
    throw invalid('Check the statement reference, period, and 5,000-line import limit.');
  let closing = units(input.opening);
  const lines = input.lines.map((line, index) => {
    validateStatementDate(line.date);
    const amount = units(line.amount);
    if (
      !amount ||
      line.date < input.from ||
      line.date > input.to ||
      !line.reference.trim() ||
      line.reference.length > 300
    )
      throw invalid(`Check the date, reference and signed amount on line ${index + 1}.`);
    closing += amount;
    return { date: line.date, reference: line.reference.trim(), amount: line.amount };
  });
  if (closing !== units(input.closing))
    throw invalid('Opening balance plus statement movements must equal closing balance.');
  const hash = createHash('sha256')
    .update(
      JSON.stringify([input.currency, input.from, input.to, input.opening, input.closing, lines]),
    )
    .digest('hex');
  return db.transaction().execute(async (tx) => {
    const account = (
      await sql<{
        currency_code: string;
        timezone: string;
        today: string;
      }>`select currency_code,timezone,(now() at time zone timezone)::date::text today from finance.financial_accounts a join platform.organizations o on o.id=a.organization_id where a.organization_id=${owner.organizationId} and a.id=${input.accountId} for update of a`.execute(
        tx,
      )
    ).rows[0];
    if (!account) throw new FinanceDomainError('NOT_FOUND', 'Account was not found.');
    if (account.currency_code !== input.currency || input.to >= account.today)
      throw invalid('Choose the account currency and a completed statement period.');
    const existing = (
      await sql<{
        id: string;
        content_hash: string;
      }>`select id,content_hash from finance.bank_statements where organization_id=${owner.organizationId} and account_id=${input.accountId} and lower(reference)=lower(${reference})`.execute(
        tx,
      )
    ).rows[0];
    if (existing) {
      if (existing.content_hash === hash) return { id: existing.id };
      throw new FinanceDomainError(
        'CONFLICT',
        'This statement reference already has different contents.',
      );
    }
    const id = crypto.randomUUID();
    await sql`insert into finance.bank_statements(id,organization_id,account_id,reference,period_from,period_to,currency_code,timezone,opening,closing,content_hash,created_by)
  values(${id},${owner.organizationId},${input.accountId},${reference},${input.from},${input.to},${input.currency},${account.timezone},${input.opening},${input.closing},${hash},${owner.actorId})`.execute(
      tx,
    );
    await sql`insert into finance.bank_statement_lines(organization_id,statement_id,line_number,business_date,reference,amount)
  select ${owner.organizationId},${id},ordinality,(v->>'date')::date,v->>'reference',(v->>'amount')::numeric from jsonb_array_elements(${JSON.stringify(lines)}::jsonb) with ordinality as line(v,ordinality)`.execute(
      tx,
    );
    await evidence(tx, owner, id, 'finance.statement.imported', {
      accountId: input.accountId,
      lineCount: lines.length,
    });
    return { id };
  });
}
export async function listStatements(db: Db, org: string, accountId: string, page: number) {
  return (
    await sql<Statement>`select ${columns} from finance.bank_statements where organization_id=${org} and account_id=${accountId} order by created_at desc,id desc limit 25 offset ${(page - 1) * 25}`.execute(
      db,
    )
  ).rows;
}
export async function getStatement(db: Db, org: string, id: string, page: number) {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (tx) => {
      const header = await statement(tx, org, id);
      const lines = (
        await sql<{
          id: string;
          line_number: number;
          business_date: string;
          reference: string;
          amount: string;
          transaction_number: string | null;
        }>`select l.id,line_number,business_date::text,reference,amount::text,t.transaction_number
 from finance.bank_statement_lines l left join finance.financial_account_entries e on e.id=l.entry_id and e.organization_id=l.organization_id
 left join finance.finance_transactions t on t.id=e.finance_transaction_id and t.organization_id=e.organization_id
 where l.organization_id=${org} and l.statement_id=${id} order by line_number limit 50 offset ${(page - 1) * 50}`.execute(
          tx,
        )
      ).rows;
      return { header, lines, comparison: await statementComparison(tx, org, header) };
    });
}
export async function matchStatementLine(
  db: Db,
  owner: Owner,
  id: string,
  lineId: string,
  transactionNumber: string | null,
  expectedTransactionNumber?: string,
) {
  return db.transaction().execute(async (tx) => {
    const h = await statement(tx, owner.organizationId, id, true);
    if (h.closed_at) throw new FinanceDomainError('CONFLICT', 'This statement is closed.');
    const line = (
      await sql<{
        entry_id: string | null;
        amount: string;
        transaction_number: string | null;
      }>`select l.entry_id, l.amount::text, t.transaction_number
        from finance.bank_statement_lines l
        left join finance.financial_account_entries e on e.organization_id=l.organization_id and e.id=l.entry_id
        left join finance.finance_transactions t on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
        where l.organization_id=${owner.organizationId} and l.statement_id=${id} and l.id=${lineId}`.execute(
        tx,
      )
    ).rows[0];
    if (!line) throw new FinanceDomainError('NOT_FOUND', 'Statement line was not found.');
    let entry: string | null = null;
    if (transactionNumber !== null) {
      const candidate = (
        await sql<{
          id: string;
        }>`select e.id from finance.financial_account_entries e join finance.finance_transactions t on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
    where e.organization_id=${owner.organizationId} and e.financial_account_id=${h.account_id} and t.transaction_number=${transactionNumber.trim()} and e.amount_delta=${line.amount}::numeric
    and (t.occurred_at at time zone ${h.timezone})::date between ${h.period_from}::date and ${h.period_to}::date`.execute(
          tx,
        )
      ).rows;
      if (candidate.length !== 1)
        throw invalid(
          'Enter a ledger transaction number with the same signed amount in this account and statement period.',
        );
      entry = candidate[0]!.id;
    }
    if (entry === line.entry_id) return { id };
    if (!entry && expectedTransactionNumber !== line.transaction_number)
      throw new FinanceDomainError(
        'CONFLICT',
        'This match changed. Refresh the statement and review the current match.',
      );
    if (entry && line.entry_id)
      throw new FinanceDomainError('CONFLICT', 'Remove the existing match before changing it.');
    try {
      await sql`update finance.bank_statement_lines set entry_id=${entry}::bigint,matched_at=${entry ? sql`now()` : sql`null`},matched_by=${entry ? owner.actorId : null}::uuid where id=${lineId} and organization_id=${owner.organizationId}`.execute(
        tx,
      );
    } catch (e) {
      if ((e as { code?: string }).code === '23505')
        throw new FinanceDomainError('CONFLICT', 'This ledger entry is already matched.');
      throw e;
    }
    await evidence(tx, owner, id, 'finance.statement.match_changed', {
      lineId,
      previous: line.entry_id,
      entry,
    });
    return { id };
  });
}
export async function closeStatement(db: Db, owner: Owner, id: string) {
  return db.transaction().execute(async (tx) => {
    const h = await statement(tx, owner.organizationId, id, true);
    if (h.closed_at) return { id };
    await sql`select id from finance.financial_accounts where organization_id=${owner.organizationId} and id=${h.account_id} for no key update`.execute(
      tx,
    );
    const comparison = await statementComparison(tx, owner.organizationId, h);
    if (!comparison.matches)
      throw new FinanceDomainError(
        'CONFLICT',
        'The statement still has unmatched movements or different balances. Refresh and review the comparison before closing.',
      );
    await sql`update finance.bank_statements set closed_at=now(),closed_by=${owner.actorId} where organization_id=${owner.organizationId} and id=${id}`.execute(
      tx,
    );
    await evidence(tx, owner, id, 'finance.statement.closed', {});
    return { id };
  });
}

async function statementComparison(db: Db, org: string, statement: Statement) {
  const {
    rows: [result],
  } = await sql<{
    ledgerOpening: string;
    ledgerClosing: string;
    unmatchedStatementLines: number;
    unmatchedLedgerEntries: number;
    matches: boolean;
  }>`
    with comparison as (
      select
        coalesce(sum(e.amount_delta) filter (where t.occurred_at <
          (${statement.period_from}::date::timestamp at time zone ${statement.timezone})), 0) as opening,
        coalesce(sum(e.amount_delta), 0) as closing,
        count(*) filter (where t.occurred_at >=
          (${statement.period_from}::date::timestamp at time zone ${statement.timezone})
          and l.id is null)::int as ledger_gaps,
        (select count(*)::int from finance.bank_statement_lines s
          where s.organization_id=${org} and s.statement_id=${statement.id} and s.entry_id is null) as statement_gaps
      from finance.financial_account_entries e
      join finance.finance_transactions t
        on e.organization_id=t.organization_id and e.finance_transaction_id=t.id
      left join finance.bank_statement_lines l
        on l.organization_id=e.organization_id and l.entry_id=e.id and l.statement_id=${statement.id}
      where e.organization_id=${org} and e.financial_account_id=${statement.account_id}
        and t.occurred_at < ((${statement.period_to}::date+1)::timestamp at time zone ${statement.timezone})
    )
    select opening::text as "ledgerOpening", closing::text as "ledgerClosing",
      statement_gaps as "unmatchedStatementLines", ledger_gaps as "unmatchedLedgerEntries",
      (opening=${statement.opening}::numeric and closing=${statement.closing}::numeric
        and ledger_gaps=0 and statement_gaps=0) as matches
    from comparison
  `.execute(db);
  if (!result) throw new Error('Statement comparison did not return a result.');
  return result;
}

export async function statementMatchCandidates(
  db: Db,
  org: string,
  id: string,
  lineId: string,
  page: number,
  query: string,
) {
  const header = await statement(db, org, id);
  const {
    rows: [line],
  } = await sql<{ amount: string }>`
    select amount::text from finance.bank_statement_lines
    where organization_id=${org} and statement_id=${id} and id=${lineId}
  `.execute(db);
  if (!line) throw new FinanceDomainError('NOT_FOUND', 'Statement line was not found.');
  const pageSize = 20;
  const { rows } = await sql<{
    transaction_number: string;
    description: string;
    business_date: string;
    amount: string;
  }>`
    select t.transaction_number,t.description,(t.occurred_at at time zone ${header.timezone})::date::text as business_date,
      e.amount_delta::text as amount
    from finance.financial_account_entries e
    join finance.finance_transactions t
      on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
    where e.organization_id=${org} and e.financial_account_id=${header.account_id}
      and e.currency_code=${header.currency_code} and e.amount_delta=${line.amount}::numeric
      and t.occurred_at >= (${header.period_from}::date::timestamp at time zone ${header.timezone})
      and t.occurred_at < ((${header.period_to}::date+1)::timestamp at time zone ${header.timezone})
      and not exists (select 1 from finance.bank_statement_lines m where m.organization_id=e.organization_id and m.entry_id=e.id)
      and (${query}='' or position(lower(${query}) in lower(t.transaction_number || ' ' || t.description))>0)
    order by t.occurred_at,t.id,e.id limit ${pageSize + 1} offset ${(page - 1) * pageSize}
  `.execute(db);
  return { items: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}
