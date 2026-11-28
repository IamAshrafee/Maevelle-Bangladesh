import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from '../platform.js';
import { createHash } from 'node:crypto';
import { FinanceDomainError } from './error.js';

type Db = Kysely<DatabaseSchema>;
type Actor = { organizationId: string; actorId: string };

async function audit(db: Db, actor: Actor, type: string, id: string, action: string) {
  await appendAuditEvent(db, {
    ...actor,
    actorType: 'USER',
    action: `accounting.${action}`,
    targetType: `accounting.${type}`,
    targetId: id,
  });
  await sql`
    insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,payload,occurred_at)
    values (${actor.organizationId},${`accounting.${action}`},1,${`accounting.${type}`},${id},
      jsonb_build_object('id',${id}::text),now())
  `.execute(db);
}

const invalid = (message: string) => new FinanceDomainError('VALIDATION_FAILED', message);
const conflict = (message: string) => new FinanceDomainError('CONFLICT', message);

export async function createLedgerAccount(
  db: Db,
  actor: Actor,
  input: { code: string; name: string; class: string },
) {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  if (!/^[A-Z0-9][A-Z0-9.-]{0,31}$/.test(code) || !name)
    throw invalid('Enter an account code and name.');
  return db.transaction().execute(async (tx) => {
    const {
      rows: [result],
    } = await sql<{ id: string }>`
      insert into accounting.accounts(organization_id,code,name,class)
      values(${actor.organizationId},${code},${name},${input.class})
      on conflict (organization_id,code) do nothing returning id
    `.execute(tx);
    if (!result) throw conflict('The account code is already in the chart.');
    await audit(tx, actor, 'account', result.id, 'account.created');
    return result;
  });
}

export async function createAccountingPeriod(
  db: Db,
  actor: Actor,
  input: { label: string; from: string; to: string },
) {
  if (input.from > input.to || !input.label.trim())
    throw invalid('Enter a period label and ordered dates.');
  return db
    .transaction()
    .execute(async (tx) => {
      const {
        rows: [result],
      } = await sql<{ id: string }>`
      insert into accounting.periods(organization_id,label,starts_on,ends_on)
      values(${actor.organizationId},${input.label.trim()},${input.from}::date,${input.to}::date) returning id
    `.execute(tx);
      if (!result) throw new Error('Period insert did not return an id.');
      await audit(tx, actor, 'period', result.id, 'period.created');
      return result;
    })
    .catch((error: unknown) => {
      if ((error as { constraint?: string }).constraint === 'finance_accounting_period_overlap')
        throw conflict('The dates overlap an existing accounting period.');
      throw error;
    });
}

export async function closeAccountingPeriod(db: Db, actor: Actor, id: string) {
  return db.transaction().execute(async (tx) => {
    const {
      rows: [period],
    } = await sql<{ closed_at: string | null; ended: boolean }>`
      select p.closed_at::text, p.ends_on < (now() at time zone org.timezone)::date as ended
      from accounting.periods p join platform.organizations org on org.id=p.organization_id
      where p.organization_id=${actor.organizationId} and p.id=${id} for update of p
    `.execute(tx);
    if (!period) throw new FinanceDomainError('NOT_FOUND', 'Accounting period was not found.');
    if (period.closed_at) return { id };
    if (!period.ended) throw conflict('The period must end before it can be closed.');
    await sql`update accounting.periods set closed_at=now(),closed_by=${actor.actorId}
      where organization_id=${actor.organizationId} and id=${id}`.execute(tx);
    await audit(tx, actor, 'period', id, 'period.closed');
    return { id };
  });
}

type JournalInput = {
  date: string;
  currency: string;
  description: string;
  idempotencyKey: string;
  lines: readonly { code: string; amount: string }[];
};

export function postAccountingJournal(db: Db, actor: Actor, input: JournalInput) {
  return postJournal(db, actor, input);
}

export async function reverseAccountingJournal(
  db: Db,
  actor: Actor,
  id: string,
  input: { date: string; reason: string; idempotencyKey: string },
) {
  const {
    rows: [original],
  } = await sql<{ accounting_date: string; currency: string; reversal_of: string | null }>`
    select accounting_date::text,currency_code as currency,reversal_of
    from accounting.journals where organization_id=${actor.organizationId} and id=${id} and posted_at is not null
  `.execute(db);
  if (!original) throw new FinanceDomainError('NOT_FOUND', 'Journal was not found.');
  if (original.reversal_of) throw conflict('A reversal cannot be reversed.');
  if (input.date < original.accounting_date || input.reason.trim().length < 4)
    throw invalid('Enter a reason and a reversal date on or after the original posting date.');
  const lines = await accountingJournalLines(db, actor.organizationId, id);
  return postJournal(
    db,
    actor,
    {
      date: input.date,
      currency: original.currency,
      description: input.reason,
      idempotencyKey: input.idempotencyKey,
      lines: lines.map(({ code, amount }) => ({
        code,
        amount: amount.startsWith('-') ? amount.slice(1) : `-${amount}`,
      })),
    },
    id,
  );
}

async function postJournal(db: Db, actor: Actor, input: JournalInput, reversalOf?: string) {
  const description = input.description.trim();
  if (description.length < 4) throw invalid('Enter a journal explanation.');
  const lines = input.lines.map(({ code, amount }) => ({
    code: code.trim().toUpperCase(),
    amount,
  }));
  if (lines.some((line) => /^-?0(?:[.]0+)?$/.test(line.amount)))
    throw invalid('Every journal line must have a nonzero amount.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        date: input.date,
        currency: input.currency,
        description,
        lines,
        reversalOf,
      }),
    )
    .digest('hex');
  return db
    .transaction()
    .execute(async (tx) => {
      const claim = await claimIdempotencyRecord(tx, {
        organizationId: actor.organizationId,
        principalId: actor.actorId,
        principalType: 'USER',
        operationType: reversalOf ? 'accounting.journal.reverse' : 'accounting.journal.post',
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: fingerprint,
      });
      if (!claim.created) {
        const {
          rows: [receipt],
        } = await sql<{ id: string }>`
        select result_entity_id as id from platform.idempotency_records
        where id=${claim.id} and status='SUCCEEDED'
      `.execute(tx);
        if (!receipt)
          throw conflict('This journal request has no confirmed posting. Review journal history.');
        return receipt;
      }
      const {
        rows: [period],
      } = await sql<{ id: string }>`
      select id from accounting.periods where organization_id=${actor.organizationId}
        and closed_at is null and ${input.date}::date between starts_on and ends_on for share
    `.execute(tx);
      if (!period) throw conflict('The journal date must fall within an open accounting period.');
      const {
        rows: [journal],
      } = await sql<{ id: string }>`
      insert into accounting.journals(organization_id,period_id,accounting_date,currency_code,description,created_by,reversal_of)
      values(${actor.organizationId},${period.id},${input.date}::date,${input.currency},${description},${actor.actorId},${reversalOf ?? null}) returning id
    `.execute(tx);
      if (!journal) throw new Error('Journal insert did not return an id.');
      const inserted = await sql`
      insert into accounting.lines(organization_id,journal_id,position,account_id,amount)
      select a.organization_id,${journal.id},line.ordinality,a.id,(line.value->>'amount')::numeric
      from jsonb_array_elements(${JSON.stringify(lines)}::jsonb) with ordinality as line(value,ordinality)
      join accounting.accounts a on a.organization_id=${actor.organizationId} and a.code=line.value->>'code'
    `.execute(tx);
      if (inserted.numAffectedRows !== BigInt(lines.length))
        throw invalid('Every line must reference a code in your chart of accounts.');
      await sql`update accounting.journals set posted_at=now() where organization_id=${actor.organizationId} and id=${journal.id}`.execute(
        tx,
      );
      await audit(
        tx,
        actor,
        'journal',
        journal.id,
        reversalOf ? 'journal.reversed' : 'journal.posted',
      );
      await sql`update platform.idempotency_records set status='SUCCEEDED',result_entity_type='accounting.journal',
      result_entity_id=${journal.id},completed_at=now() where id=${claim.id}`.execute(tx);
      return journal;
    })
    .catch((error: unknown) => {
      if (error instanceof IdempotencyKeyReuseError) throw conflict(error.message);
      if ((error as { constraint?: string }).constraint === 'finance_accounting_reversal_once')
        throw conflict('This journal already has a reversal.');
      if ((error as { constraint?: string }).constraint === 'finance_accounting_journal_balance')
        throw invalid('Enter equal total debits and credits across at least two accounts.');
      throw error;
    });
}

const pageSize = 25;
function page<T>(rows: readonly T[]) {
  return { items: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}
export async function ledgerAccounts(db: Db, org: string, pageNumber: number, query: string) {
  return page(
    (
      await sql<{ id: string; code: string; name: string; class: string }>`
    select id,code,name,class from accounting.accounts
    where organization_id=${org} and (${query}='' or position(lower(${query}) in lower(code || ' ' || name))>0)
    order by code limit ${pageSize + 1} offset ${(pageNumber - 1) * pageSize}
  `.execute(db)
    ).rows,
  );
}
export async function accountingPeriods(db: Db, org: string, pageNumber: number) {
  return page(
    (
      await sql<{
        id: string;
        label: string;
        starts_on: string;
        ends_on: string;
        closed_at: string | null;
      }>`
    select id,label,starts_on::text,ends_on::text,closed_at::text from accounting.periods
    where organization_id=${org} order by starts_on desc,id desc
    limit ${pageSize + 1} offset ${(pageNumber - 1) * pageSize}
  `.execute(db)
    ).rows,
  );
}
export async function accountingJournals(db: Db, org: string, pageNumber: number) {
  return page(
    (
      await sql<{
        id: string;
        accounting_date: string;
        currency: string;
        description: string;
        posted_at: string;
        reversal_of: string | null;
        reversed_by: string | null;
      }>`
    select j.id,j.accounting_date::text,j.currency_code as currency,j.description,j.posted_at::text,
      j.reversal_of,reversal.id as reversed_by
    from accounting.journals j
    left join accounting.journals reversal on reversal.organization_id=j.organization_id and reversal.reversal_of=j.id
    where j.organization_id=${org} and j.posted_at is not null
    order by j.accounting_date desc,j.id desc limit ${pageSize + 1} offset ${(pageNumber - 1) * pageSize}
  `.execute(db)
    ).rows,
  );
}
export async function accountingJournalLines(db: Db, org: string, id: string) {
  const { rows } = await sql<{ code: string; name: string; amount: string }>`
    select a.code,a.name,l.amount::text from accounting.lines l
    join accounting.accounts a on a.organization_id=l.organization_id and a.id=l.account_id
    where l.organization_id=${org} and l.journal_id=${id} order by l.position
  `.execute(db);
  if (!rows.length) throw new FinanceDomainError('NOT_FOUND', 'Journal was not found.');
  return rows;
}
export async function accountingTrialBalance(
  db: Db,
  org: string,
  from: string,
  to: string,
  currency: string,
  pageNumber: number,
) {
  if (from > to) throw invalid('Choose an ordered reporting period.');
  const { rows } = await sql<{
    code: string;
    name: string;
    class: string;
    opening: string;
    debit: string;
    credit: string;
    closing: string;
  }>`
    select a.code,a.name,a.class,
      coalesce(sum(l.amount) filter (where j.accounting_date<${from}::date),0)::text as opening,
      coalesce(sum(l.amount) filter (where j.accounting_date>=${from}::date and l.amount>0),0)::text as debit,
      coalesce(-sum(l.amount) filter (where j.accounting_date>=${from}::date and l.amount<0),0)::text as credit,
      sum(l.amount)::text as closing
    from accounting.journals j
    join accounting.lines l on l.organization_id=j.organization_id and l.journal_id=j.id
    join accounting.accounts a on a.organization_id=l.organization_id and a.id=l.account_id
    where j.organization_id=${org} and j.currency_code=${currency} and j.posted_at is not null
      and j.accounting_date<=${to}::date
    group by a.code,a.name,a.class order by a.code
    limit ${pageSize + 1} offset ${(pageNumber - 1) * pageSize}
  `.execute(db);
  return page(rows);
}

export async function accountingManagementReport(
  db: Db,
  org: string,
  from: string,
  to: string,
  currency: string,
) {
  if (from > to) throw invalid('Choose an ordered reporting period.');
  const {
    rows: [report],
  } = await sql<{
    journal_count: number;
    assets: string;
    liabilities: string;
    equity: string;
    cumulative_result: string;
    income: string;
    expenses: string;
    period_result: string;
    position_difference: string;
  }>`
    with amounts as (
      select
        count(distinct j.id)::int as journal_count,
        coalesce(sum(l.amount) filter (where a.class='ASSET'),0) as assets,
        coalesce(-sum(l.amount) filter (where a.class='LIABILITY'),0) as liabilities,
        coalesce(-sum(l.amount) filter (where a.class='EQUITY'),0) as equity,
        coalesce(-sum(l.amount) filter (where a.class in ('INCOME','EXPENSE')),0) as cumulative_result,
        coalesce(-sum(l.amount) filter (where a.class='INCOME' and j.accounting_date>=${from}::date),0) as income,
        coalesce(sum(l.amount) filter (where a.class='EXPENSE' and j.accounting_date>=${from}::date),0) as expenses
      from accounting.journals j
      join accounting.lines l on l.organization_id=j.organization_id and l.journal_id=j.id
      join accounting.accounts a on a.organization_id=l.organization_id and a.id=l.account_id
      where j.organization_id=${org} and j.currency_code=${currency} and j.posted_at is not null
        and j.accounting_date<=${to}::date
    )
    select journal_count,assets::text,liabilities::text,equity::text,cumulative_result::text,
      income::text,expenses::text,(income-expenses)::text as period_result,
      (assets-liabilities-equity-cumulative_result)::text as position_difference
    from amounts
  `.execute(db);
  if (!report) throw new Error('Accounting report did not return a result.');
  return report;
}
