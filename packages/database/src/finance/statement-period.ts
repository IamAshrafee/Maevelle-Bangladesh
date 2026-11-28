import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { FinanceDomainError } from './error.js';

export function validateStatementDate(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  if (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    value.startsWith('0000') ||
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new FinanceDomainError('VALIDATION_FAILED', 'Choose a valid statement date.');
}

export async function historicalClosingBalance(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  accountId: string,
  date: string,
) {
  validateStatementDate(date);
  const result = await sql<{ balance: string; cutoff: string }>`
    select boundary.cutoff::text, coalesce(sum(e.amount_delta),0)::text as balance
    from (select ((${date}::date + 1)::timestamp at time zone timezone) as cutoff
      from platform.organizations where id=${organizationId} and ${date}::date < (now() at time zone timezone)::date) boundary
    left join (finance.financial_account_entries e join finance.finance_transactions t
      on t.organization_id=e.organization_id and t.id=e.finance_transaction_id)
      on e.organization_id=${organizationId} and e.financial_account_id=${accountId} and t.occurred_at < boundary.cutoff
    group by boundary.cutoff`.execute(db);
  const row = result.rows[0];
  if (!row)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Choose a completed day in the organization’s time zone.',
    );
  return row;
}
