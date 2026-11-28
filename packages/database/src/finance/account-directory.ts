import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function listAccountDirectory(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filters: {
    q?: string;
    type?: string;
    status?: string;
    currency?: string;
    sort?: 'balance' | 'name' | 'activity';
    order?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  },
) {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 25;
  const query = filters.q?.trim() ?? '';
  const type = filters.type ?? '';
  const status = filters.status ?? '';
  const currency = filters.currency ?? '';
  const matches = sql`(${type} = '' or account_type = ${type})
    and (${status} = '' or status = ${status})
    and (${currency} = '' or currency_code = ${currency})
    and (${query} = '' or position(lower(${query}) in lower(name)) > 0
      or position(lower(${query}) in lower(account_number)) > 0
      or position(lower(${query}) in lower(coalesce(reference_label, ''))) > 0)`;
  const direction = filters.order === 'asc' ? sql`asc` : sql`desc`;
  const order =
    filters.sort === 'name'
      ? sql`lower(name) ${direction}`
      : filters.sort === 'activity'
        ? sql`last_movement_at ${direction} nulls last`
        : sql`currency_code asc, ledger_balance ${direction}`;
  const {
    rows: [result],
  } = await sql<{
    items: DirectoryAccount[];
    balances: DirectoryBalance[];
    total_items: number;
    total_count: number;
    active_count: number;
  }>`
    with positions as (
      select a.id, a.account_number, a.name, a.account_type, a.currency_code, a.status,
        a.reference_label, a.version::text,
        coalesce(sum(e.amount_delta), 0) as ledger_balance,
        max(e.created_at) as last_movement_at
      from finance.financial_accounts a
      left join finance.financial_account_entries e
        on e.organization_id = a.organization_id and e.financial_account_id = a.id
      where a.organization_id = ${organizationId}
      group by a.id
    ), page_rows as (
      select *, row_number() over (order by ${order}, id) as row_order
      from positions where ${matches}
      order by ${order}, id limit ${pageSize} offset ${(page - 1) * pageSize}
    ), totals as (
      select currency_code as currency,
        sum(ledger_balance)::text as total,
        coalesce(sum(ledger_balance) filter (where account_type = 'BANK'), 0)::text as bank,
        coalesce(sum(ledger_balance) filter (where account_type in ('CASH', 'MOBILE_WALLET')), 0)::text as cash_and_wallet
      from positions where status = 'ACTIVE' group by currency_code
    )
    select
      (select coalesce(jsonb_agg((to_jsonb(p) - 'row_order') ||
        jsonb_build_object('ledger_balance', p.ledger_balance::text) order by row_order), '[]')
        from page_rows p) as items,
      (select coalesce(jsonb_agg(t order by t.currency), '[]') from totals t) as balances,
      count(*)::int as total_count,
      count(*) filter (where status = 'ACTIVE')::int as active_count,
      count(*) filter (where ${matches})::int as total_items
    from positions
  `.execute(db);
  if (!result) throw new Error('Account directory aggregation did not return a result.');
  return {
    items: result.items,
    pagination: {
      page,
      pageSize,
      totalItems: result.total_items,
      totalPages: Math.ceil(result.total_items / pageSize),
    },
    summary: {
      balances: result.balances,
      activeCount: result.active_count,
      totalCount: result.total_count,
    },
  };
}

interface DirectoryAccount {
  id: string;
  account_number: string;
  name: string;
  account_type: string;
  currency_code: string;
  status: string;
  reference_label: string | null;
  version: string;
  ledger_balance: string;
  last_movement_at: string | null;
}

interface DirectoryBalance {
  currency: string;
  total: string;
  bank: string;
  cash_and_wallet: string;
}

export async function searchAccountOptions(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filters: { q?: string; currency?: string; status?: string; excludeId?: string; page?: number },
) {
  const page = filters.page ?? 1;
  const size = 20;
  const query = filters.q?.trim() ?? '';
  const { rows } = await sql<DirectoryAccount>`
    with matches as (
      select a.*
      from finance.financial_accounts a
      where a.organization_id = ${organizationId}
        and a.id is distinct from ${filters.excludeId ?? null}::uuid
        and (${filters.currency ?? null}::text is null or a.currency_code = ${filters.currency ?? null})
        and (${filters.status ?? null}::text is null or a.status = ${filters.status ?? null})
        and (${query} = '' or position(lower(${query}) in lower(a.name)) > 0
          or position(lower(${query}) in lower(a.account_number)) > 0
          or position(lower(${query}) in lower(coalesce(a.reference_label, ''))) > 0)
      order by lower(a.name), a.id
      limit ${size + 1} offset ${(page - 1) * size}
    )
    select a.id, a.account_number, a.name, a.account_type, a.currency_code, a.status,
      a.reference_label, a.version::text, coalesce(sum(e.amount_delta), 0)::text as ledger_balance,
      max(e.created_at)::text as last_movement_at
    from matches a
    left join finance.financial_account_entries e
      on e.organization_id = a.organization_id and e.financial_account_id = a.id
    group by a.id, a.account_number, a.name, a.account_type, a.currency_code, a.status, a.reference_label, a.version
    order by lower(a.name), a.id
  `.execute(db);
  return { items: rows.slice(0, size), hasNext: rows.length > size };
}
