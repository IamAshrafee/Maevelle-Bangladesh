import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { FinanceDomainError } from './error.js';

export async function replayFinanceTransaction(db: Kysely<DatabaseSchema>, claimId: string) {
  const result = await sql<{ id: string }>`select result_entity_id::text as id
    from platform.idempotency_records where id=${claimId} and status='SUCCEEDED'
      and result_entity_type='finance.finance_transaction'`.execute(db);
  if (!result.rows[0]?.id)
    throw new FinanceDomainError(
      'CONFLICT',
      'The previous operation has no recoverable result. Review account activity before retrying.',
    );
  return { financeTransactionId: result.rows[0].id };
}

export async function completeFinanceTransaction(
  db: Kysely<DatabaseSchema>,
  claimId: string,
  transactionId: string,
) {
  await sql`update platform.idempotency_records set status='SUCCEEDED',
    result_entity_type='finance.finance_transaction',result_entity_id=${transactionId}::uuid,
    safe_response=${JSON.stringify({ financeTransactionId: transactionId })}::jsonb,completed_at=now()
    where id=${claimId}`.execute(db);
}
