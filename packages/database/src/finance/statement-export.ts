import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { FinanceDomainError } from './error.js';
import { validateStatementDate } from './statement-period.js';

function textCell(value: string) {
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function exportAccountStatement(
  db: Kysely<DatabaseSchema>,
  org: string,
  accountId: string,
  from: string,
  to: string,
) {
  validateStatementDate(from);
  validateStatementDate(to);
  if (from > to)
    throw new FinanceDomainError('VALIDATION_FAILED', 'The end date must follow the start date.');
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (tx) => {
      const account = (
        await sql<{
          account_number: string;
          currency_code: string;
          timezone: string;
          start_at: string;
          end_at: string;
        }>`
      select a.account_number,a.currency_code,o.timezone,
        (${from}::date::timestamp at time zone o.timezone)::text start_at,
        (((${to}::date+1)::timestamp) at time zone o.timezone)::text end_at
      from finance.financial_accounts a join platform.organizations o on o.id=a.organization_id
      where a.organization_id=${org} and a.id=${accountId}`.execute(tx)
      ).rows[0];
      if (!account) throw new FinanceDomainError('NOT_FOUND', 'Account was not found.');
      const source = sql`from finance.financial_account_entries e join finance.finance_transactions t
      on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
      where e.organization_id=${org} and e.financial_account_id=${accountId}`;
      const opening = (
        await sql<{ value: string }>`select coalesce(sum(e.amount_delta),0)::text value ${source}
      and t.occurred_at<${account.start_at}::timestamptz`.execute(tx)
      ).rows[0]!.value;
      const rows = (
        await sql<{
          day: string;
          reference: string;
          description: string;
          amount: string;
          balance: string;
        }>`
      select (t.occurred_at at time zone ${account.timezone})::date::text as day,t.transaction_number reference,t.description,
      e.amount_delta::text amount,(${opening}::numeric + sum(e.amount_delta) over(order by t.occurred_at,t.id,e.id))::text balance
      ${source} and t.occurred_at>=${account.start_at}::timestamptz and t.occurred_at<${account.end_at}::timestamptz
      order by t.occurred_at,t.id,e.id limit 10001`.execute(tx)
      ).rows;
      if (rows.length > 10000)
        throw new FinanceDomainError(
          'VALIDATION_FAILED',
          'Choose a shorter date range. One export supports 10,000 movements.',
        );
      const prefix = [textCell(account.account_number), textCell(account.currency_code)].join(',');
      const line = (
        day: string,
        ref: string,
        description: string,
        amount: string,
        balance: string,
      ) => [prefix, day, textCell(ref), textCell(description), amount, balance].join(',');
      return (
        [
          'Account,Currency,Business date,Transaction,Description,Movement,Balance',
          line(from, '', 'Opening balance', '', opening),
          ...rows.map((row) =>
            line(row.day, row.reference, row.description, row.amount, row.balance),
          ),
          line(to, '', 'Closing balance', '', rows.at(-1)?.balance ?? opening),
        ].join('\r\n') + '\r\n'
      );
    });
}
