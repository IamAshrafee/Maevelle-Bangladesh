import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import type { ReconciliationResolutionCode } from '../finance.js';

export async function listReconciliations(
  db: Kysely<DatabaseSchema>,
  org: string,
  filters: {
    accountId?: string | undefined;
    status?: 'OPEN' | 'CLOSED' | 'ALL';
    page?: number;
    pageSize?: number;
  } = {},
) {
  const accountId = filters.accountId?.trim() || null;
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 25)));
  const status = filters.status ?? 'ALL';
  const where = sql`s.organization_id=${org}
    and (${accountId}::uuid is null or s.financial_account_id=${accountId}::uuid)
    and (${status}::text='ALL' or s.status=${status})`;
  const count = await sql<{ total: string; open_count: string }>`select count(*)::text as total,
    (select count(*)::text from finance.reconciliation_sessions outstanding
      where outstanding.organization_id=${org} and outstanding.status='OPEN'
        and (${accountId}::uuid is null or outstanding.financial_account_id=${accountId}::uuid)) as open_count
    from finance.reconciliation_sessions s where ${where}`.execute(db);
  const result = await sql<{
    id: string;
    account_id: string;
    statement_date: string | null;
    observed_balance: string;
    ledger_balance: string;
    difference_amount: string;
    status: 'OPEN' | 'CLOSED';
    created_at: string;
    account_name: string;
    resolution_code: ReconciliationResolutionCode | null;
    resolution_note: string | null;
    resolved_at: string | null;
    resolved_by: string | null;
  }>`
    select s.statement_date::text,s.id,s.financial_account_id as account_id,s.observed_balance::text,s.ledger_balance::text,
      s.difference_amount::text,s.status,s.created_at::text,a.name as account_name,
      resolution.metadata->>'resolutionCode' as resolution_code,
      resolution.reason as resolution_note,resolution.created_at::text as resolved_at,
      resolution.actor_id::text as resolved_by
    from finance.reconciliation_sessions s
    join finance.financial_accounts a on a.id=s.financial_account_id
    left join lateral (
      select event.metadata,event.reason,event.created_at,event.actor_id
      from audit.audit_events event
      where event.organization_id=s.organization_id
        and event.action='finance.reconciliation.resolved'
        and event.target_type='finance.reconciliation_session'
        and event.target_id=s.id
      order by event.created_at desc,event.id desc limit 1
    ) resolution on true
    where ${where}
    order by s.created_at desc,s.id desc
    limit ${pageSize} offset ${(page - 1) * pageSize}
  `.execute(db);
  const items = result.rows.map((row) => ({
    id: row.id,
    account_id: row.account_id,
    account_name: row.account_name,
    statement_date: row.statement_date,
    observed_balance: row.observed_balance,
    ledger_balance: row.ledger_balance,
    difference_amount: row.difference_amount,
    status: row.status,
    created_at: row.created_at,
    resolution:
      row.resolution_code && row.resolution_note && row.resolved_at
        ? {
            code: row.resolution_code,
            note: row.resolution_note,
            resolved_at: row.resolved_at,
            resolved_by: row.resolved_by,
          }
        : null,
  }));
  const totalItems = Number(count.rows[0]?.total ?? 0);
  return {
    items,
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    openCount: Number(count.rows[0]?.open_count ?? 0),
  };
}
