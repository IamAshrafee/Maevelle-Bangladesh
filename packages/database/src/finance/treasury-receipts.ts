import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function listTreasuryReceipts(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  actorId: string,
  page: number,
) {
  const pageSize = 25;
  const { rows } = await sql<{
    id: string;
    operation: string;
    completed_at: string;
    account_id: string | null;
    reference: string | null;
  }>`
    select receipt.id, receipt.operation_type as operation, receipt.completed_at::text,
      account.id as account_id,
      coalesce(account.account_number, movement.transaction_number, settlement.settlement_number) as reference
    from platform.idempotency_records receipt
    left join finance.financial_accounts account
      on receipt.result_entity_type = 'finance.financial_account'
      and account.organization_id = receipt.organization_id and account.id = receipt.result_entity_id
    left join finance.finance_transactions movement
      on receipt.result_entity_type = 'finance.finance_transaction'
      and movement.organization_id = receipt.organization_id and movement.id = receipt.result_entity_id
    left join finance.cod_settlements settlement
      on receipt.result_entity_type = 'finance.cod_settlement'
      and settlement.organization_id = receipt.organization_id and settlement.id = receipt.result_entity_id
    where receipt.organization_id = ${organizationId}
      and receipt.principal_type = 'USER' and receipt.principal_id = ${actorId}
      and receipt.status = 'SUCCEEDED' and receipt.completed_at is not null
      and receipt.operation_type in (
        'finance.account.create', 'finance.account.set_opening_balance', 'finance.transfer.create',
        'finance.transfer.reverse', 'finance.cash.adjust', 'finance.cash.adjust.reverse', 'finance.cod-settlement.create'
      )
    order by receipt.completed_at desc, receipt.id desc
    limit ${pageSize + 1} offset ${(page - 1) * pageSize}
  `.execute(db);
  return { items: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}
