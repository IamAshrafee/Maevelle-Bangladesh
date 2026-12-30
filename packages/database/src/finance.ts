import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import { nextFinanceNumber as nextNumber } from './finance/document-numbers.js';
import { completeFinanceTransaction, replayFinanceTransaction } from './finance/command-result.js';
import { getFinanceSafetyStatus } from './finance/safety-status.js';

import { FinanceDomainError } from './finance/error.js';
export { FinanceDomainError } from './finance/error.js';
export { isFinanceWriteGuardError } from './finance/error.js';
export { getFinanceSafetyStatus, getFinanceDatabaseGuards } from './finance/safety-status.js';
const money = /^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;
const signedMoney = /^-?(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;

/** Finance amounts use the database's NUMERIC(20,4) scale; compare them without IEEE-754. */
function moneyUnits(value: string): bigint {
  const normalized = value.trim();
  if (!signedMoney.test(normalized))
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Amount must be a decimal with up to 4 places.',
    );
  const negative = normalized.startsWith('-');
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  if (whole.length > 16)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Amount exceeds the supported monetary range.',
    );
  const result = BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
  return negative ? -result : result;
}

function moneyFromUnits(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 10_000n;
  const fraction = (absolute % 10_000n).toString().padStart(4, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

function positive(value: string, label = 'Amount'): string {
  const v = value.trim();
  if (!money.test(v) || moneyUnits(v) <= 0n)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      `${label} must be a positive decimal amount.`,
    );
  return v;
}
function nonNegative(value: string, label = 'Amount'): string {
  const v = value.trim();
  if (!money.test(v) || moneyUnits(v) < 0n)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      `${label} must be a non-negative decimal amount.`,
    );
  return v;
}
function signed(value: string): string {
  const v = value.trim();
  if (!signedMoney.test(v) || moneyUnits(v) === 0n)
    throw new FinanceDomainError('VALIDATION_FAILED', 'Amount must be a non-zero decimal amount.');
  return v;
}
function fingerprint(value: unknown) {
  return JSON.stringify(value);
}

function withFinanceTransaction<T>(
  db: Kysely<DatabaseSchema>,
  callback: (trx: Kysely<DatabaseSchema>) => Promise<T>,
): Promise<T> {
  if ('isTransaction' in db && (db as { isTransaction?: boolean }).isTransaction) {
    return callback(db);
  }
  return db.transaction().execute(callback);
}
async function outbox(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  event: string,
  id: string,
) {
  await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values (${organizationId},${event},1,'finance.finance_transaction',${id}::uuid,1,${JSON.stringify({ financeTransactionId: id })}::jsonb,now())`.execute(
    db,
  );
}
async function account(db: Kysely<DatabaseSchema>, org: string, id: string, lock = false) {
  // Serialize balance/status decisions without conflicting with FK KEY SHARE
  // locks already held by concurrent receipt evidence. FOR UPDATE upgrades
  // deadlock when two different receipts reference the same financial account.
  const r = await sql<{
    id: string;
    currency_code: string;
    status: string;
  }>`select id,currency_code,status from finance.financial_accounts where organization_id=${org} and id=${id}${lock ? sql` for no key update` : sql``}`.execute(
    db,
  );
  if (!r.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Financial account was not found.');
  return r.rows[0];
}
async function balance(db: Kysely<DatabaseSchema>, org: string, id: string) {
  const r = await sql<{
    amount: string;
  }>`select coalesce(sum(amount_delta),0)::text as amount from finance.financial_account_entries where organization_id=${org} and financial_account_id=${id}`.execute(
    db,
  );
  return r.rows[0]?.amount ?? '0';
}
async function movement(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    amount: string;
    currency: string;
    type: string;
    description: string;
    sourceDomain?: string;
    sourceId?: string;
  },
) {
  const number = await nextNumber(db, input.organizationId, 'FIN');
  const t = await sql<{
    id: string;
  }>`insert into finance.finance_transactions (organization_id,transaction_number,transaction_type,description,source_domain,source_id,created_by) values (${input.organizationId},${number},${input.type},${input.description},${input.sourceDomain ?? null},${input.sourceId ?? null}::uuid,${input.actorId}::uuid) returning id`.execute(
    db,
  );
  const id = t.rows[0]?.id;
  if (!id) throw new Error('Finance transaction was not created.');
  await sql`insert into finance.financial_account_entries (organization_id,finance_transaction_id,financial_account_id,amount_delta,currency_code) values (${input.organizationId},${id}::uuid,${input.accountId}::uuid,${input.amount}::numeric,${input.currency})`.execute(
    db,
  );
  return id;
}
async function claim(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; operation: string; key: string; body: unknown },
) {
  try {
    return await claimIdempotencyRecord(db, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: input.operation,
      idempotencyKey: input.key,
      requestFingerprint: fingerprint(input.body),
    });
  } catch (e) {
    if (e instanceof IdempotencyKeyReuseError) throw new FinanceDomainError('CONFLICT', e.message);
    throw e;
  }
}

export interface FinanceOverviewView {
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string; readonly label: string };
  readonly metrics: {
    readonly collectedPayments: string;
    readonly completedRefunds: string;
    readonly paidExpenses: string;
    readonly netAccountMovement: string;
    readonly accountBalance: string;
    readonly outstandingExpenses: string;
    readonly outstandingSupplierPayments: string;
    readonly outstandingCodHeld: string;
  };
  readonly attention: {
    readonly pendingPaymentVerifications: number;
    readonly pendingCodCollections: number;
    readonly unpostedPayments: number;
    readonly unpostedRefunds: number;
    readonly reconciliationDifferences: number;
    readonly outstandingExpenses: number;
    readonly outstandingSupplierPayments: number;
    readonly outstandingCodPayments: number;
  };
  readonly recentActivity: readonly {
    readonly id: string;
    readonly amount_delta: string;
    readonly currency_code: string;
    readonly created_at: string;
    readonly transaction_id: string;
    readonly transaction_number: string;
    readonly transaction_type: string;
    readonly description: string;
    readonly source_domain: string | null;
    readonly source_id: string | null;
    readonly account_id?: string;
    readonly account_name: string;
  }[];
}

export type FinanceTrendRange = 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'LAST_90_DAYS' | 'THIS_MONTH';

export interface FinanceTrendsView {
  readonly range: FinanceTrendRange;
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string; readonly label: string };
  readonly totals: {
    readonly collectedPayments: string;
    readonly completedRefunds: string;
    readonly paidExpenses: string;
    readonly courierDeductions: string;
    readonly netAccountMovement: string;
  };
  readonly series: readonly {
    readonly date: string;
    readonly collectedPayments: string;
    readonly completedRefunds: string;
    readonly paidExpenses: string;
    readonly courierDeductions: string;
    readonly netAccountMovement: string;
  }[];
}

export async function getFinanceTrends(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  range: FinanceTrendRange = 'LAST_30_DAYS',
): Promise<FinanceTrendsView> {
  if (!['LAST_7_DAYS', 'LAST_30_DAYS', 'LAST_90_DAYS', 'THIS_MONTH'].includes(range))
    throw new FinanceDomainError('VALIDATION_FAILED', 'Finance trend range is not supported.');
  const result = await sql<{
    currency: string;
    period_from: string;
    period_to: string;
    label: string;
    date: string;
    collected_payments: string;
    completed_refunds: string;
    paid_expenses: string;
    courier_deductions: string;
    net_account_movement: string;
  }>`
    with organization as (
      select default_currency::text as currency,timezone,(now() at time zone timezone)::date as local_today
      from platform.organizations where id=${organizationId}
    ), bounds as (
      select currency,timezone,local_today,
        case ${range}
          when 'LAST_7_DAYS' then local_today-6
          when 'LAST_30_DAYS' then local_today-29
          when 'LAST_90_DAYS' then local_today-89
          else date_trunc('month',local_today)::date
        end as from_date,
        case ${range}
          when 'LAST_7_DAYS' then 'Last 7 days'
          when 'LAST_30_DAYS' then 'Last 30 days'
          when 'LAST_90_DAYS' then 'Last 90 days'
          else 'This month'
        end as label
      from organization
    ), period as (
      select *,from_date::timestamp at time zone timezone as period_from,now() as period_to
      from bounds
    ), days as (
      select generate_series(period.from_date,period.local_today,'1 day'::interval)::date as day
      from period
    ), payment_daily as (
      select (payment.confirmed_at at time zone period.timezone)::date as day,sum(payment.amount) as amount
      from payments.payments payment cross join period
      where payment.organization_id=${organizationId} and payment.status='CONFIRMED'
        and payment.currency_code=period.currency and payment.confirmed_at>=period.period_from and payment.confirmed_at<=period.period_to
      group by 1
    ), refund_daily as (
      select (refund.completed_at at time zone period.timezone)::date as day,sum(refund.amount) as amount
      from payments.refunds refund cross join period
      where refund.organization_id=${organizationId} and refund.status='COMPLETED'
        and refund.currency_code=period.currency and refund.completed_at>=period.period_from and refund.completed_at<=period.period_to
      group by 1
    ), expense_daily as (
      select (payment.paid_at at time zone period.timezone)::date as day,sum(payment.amount) as amount
      from finance.expense_payments payment
      join finance.expenses expense on expense.id=payment.expense_id
      cross join period
      where payment.organization_id=${organizationId} and expense.currency_code=period.currency
        and payment.paid_at>=period.period_from and payment.paid_at<=period.period_to
      group by 1
    ), deduction_daily as (
      select (settlement.settled_at at time zone period.timezone)::date as day,sum(settlement.deduction_amount) as amount
      from finance.cod_settlements settlement cross join period
      where settlement.organization_id=${organizationId} and settlement.currency_code=period.currency
        and settlement.settled_at>=period.period_from and settlement.settled_at<=period.period_to
      group by 1
    ), movement_daily as (
      select (transaction.occurred_at at time zone period.timezone)::date as day,sum(entry.amount_delta) as amount
      from finance.financial_account_entries entry
      join finance.finance_transactions transaction on transaction.id=entry.finance_transaction_id
      cross join period
      where entry.organization_id=${organizationId} and entry.currency_code=period.currency
        and transaction.occurred_at>=period.period_from and transaction.occurred_at<=period.period_to
      group by 1
    )
    select period.currency,period.period_from::text,period.period_to::text,period.label,
      to_char(days.day,'YYYY-MM-DD') as date,
      coalesce(payment_daily.amount,0)::numeric(20,4)::text as collected_payments,
      coalesce(refund_daily.amount,0)::numeric(20,4)::text as completed_refunds,
      coalesce(expense_daily.amount,0)::numeric(20,4)::text as paid_expenses,
      coalesce(deduction_daily.amount,0)::numeric(20,4)::text as courier_deductions,
      coalesce(movement_daily.amount,0)::numeric(20,4)::text as net_account_movement
    from days cross join period
    left join payment_daily on payment_daily.day=days.day
    left join refund_daily on refund_daily.day=days.day
    left join expense_daily on expense_daily.day=days.day
    left join deduction_daily on deduction_daily.day=days.day
    left join movement_daily on movement_daily.day=days.day
    order by days.day
  `.execute(db);
  const first = result.rows[0];
  if (!first)
    throw new FinanceDomainError('NOT_FOUND', 'Organisation finance settings were not found.');
  const total = (
    key: keyof Pick<
      (typeof result.rows)[number],
      | 'collected_payments'
      | 'completed_refunds'
      | 'paid_expenses'
      | 'courier_deductions'
      | 'net_account_movement'
    >,
  ) => moneyFromUnits(result.rows.reduce((sum, row) => sum + moneyUnits(row[key]), 0n));
  return {
    range,
    currency: first.currency,
    period: { from: first.period_from, to: first.period_to, label: first.label },
    totals: {
      collectedPayments: total('collected_payments'),
      completedRefunds: total('completed_refunds'),
      paidExpenses: total('paid_expenses'),
      courierDeductions: total('courier_deductions'),
      netAccountMovement: total('net_account_movement'),
    },
    series: result.rows.map((row) => ({
      date: row.date,
      collectedPayments: row.collected_payments,
      completedRefunds: row.completed_refunds,
      paidExpenses: row.paid_expenses,
      courierDeductions: row.courier_deductions,
      netAccountMovement: row.net_account_movement,
    })),
  };
}

/** Authoritative Finance home read model. Period values use the organisation's local month. */
export async function getFinanceOverview(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<FinanceOverviewView> {
  const [summary, activity] = await Promise.all([
    sql<{
      currency: string;
      period_from: Date;
      period_to: Date;
      collected_payments: string;
      completed_refunds: string;
      paid_expenses: string;
      net_account_movement: string;
      account_balance: string;
      outstanding_expenses: string;
      outstanding_supplier_payments: string;
      outstanding_cod_held: string;
      pending_payment_verifications: string;
      pending_cod_collections: string;
      unposted_payments: string;
      unposted_refunds: string;
      reconciliation_differences: string;
      outstanding_expense_count: string;
      outstanding_supplier_payment_count: string;
      outstanding_cod_payment_count: string;
    }>`
      with organization as (
        select default_currency::text as currency, timezone
        from platform.organizations where id = ${organizationId}
      ), period as (
        select currency,
          (date_trunc('month', now() at time zone timezone) at time zone timezone) as period_from,
          now() as period_to
        from organization
      ), expense_balances as (
        select expense.id, expense.source_domain, expense.currency_code,
          greatest(
            expense.amount
              + coalesce((select sum(adjustment.amount) from finance.expense_adjustments adjustment where adjustment.organization_id = expense.organization_id and adjustment.expense_id = expense.id), 0)
              - coalesce((select sum(payment.amount) from finance.expense_payments payment where payment.organization_id = expense.organization_id and payment.expense_id = expense.id), 0),
            0
          ) as outstanding
        from finance.expenses expense
        where expense.organization_id = ${organizationId} and expense.status <> 'CANCELLED'
      ), latest_reconciliation as (
        select distinct on (session.financial_account_id)
          session.financial_account_id, session.difference_amount, session.status
        from finance.reconciliation_sessions session
        where session.organization_id = ${organizationId}
        order by session.financial_account_id, session.created_at desc, session.id desc
      )
      select period.currency, period.period_from, period.period_to,
        coalesce((select sum(payment.amount) from payments.payments payment
          where payment.organization_id = ${organizationId} and payment.status = 'CONFIRMED'
            and payment.currency_code = period.currency
            and payment.confirmed_at >= period.period_from and payment.confirmed_at <= period.period_to), 0)::text as collected_payments,
        coalesce((select sum(refund.amount) from payments.refunds refund
          where refund.organization_id = ${organizationId} and refund.status = 'COMPLETED'
            and refund.currency_code = period.currency
            and refund.completed_at >= period.period_from and refund.completed_at <= period.period_to), 0)::text as completed_refunds,
        coalesce((select sum(expense_payment.amount) from finance.expense_payments expense_payment
          join finance.expenses expense on expense.id = expense_payment.expense_id
          where expense_payment.organization_id = ${organizationId} and expense.currency_code = period.currency
            and expense_payment.paid_at >= period.period_from and expense_payment.paid_at <= period.period_to), 0)::text as paid_expenses,
        coalesce((select sum(entry.amount_delta) from finance.financial_account_entries entry
          where entry.organization_id = ${organizationId} and entry.currency_code = period.currency
            and entry.created_at >= period.period_from and entry.created_at <= period.period_to), 0)::text as net_account_movement,
        coalesce((select sum(entry.amount_delta) from finance.financial_account_entries entry
          where entry.organization_id = ${organizationId} and entry.currency_code = period.currency), 0)::text as account_balance,
        coalesce((select sum(outstanding) from expense_balances where currency_code = period.currency), 0)::text as outstanding_expenses,
        coalesce((select sum(outstanding) from expense_balances where currency_code = period.currency and source_domain = 'procurement.purchase'), 0)::text as outstanding_supplier_payments,
        coalesce((select sum(greatest(payment.amount - coalesce(settled.amount, 0), 0))
          from payments.payments payment
          join payments.payment_methods method on method.id = payment.payment_method_id and method.code = 'COD'
          join delivery.deliveries delivery on delivery.organization_id = payment.organization_id and delivery.id = payment.source_delivery_id
          join delivery.delivery_methods delivery_method on delivery_method.organization_id = delivery.organization_id and delivery_method.id = delivery.delivery_method_id and delivery_method.code <> 'CUSTOMER_PICKUP'
          left join lateral (select sum(allocation.amount) as amount from finance.cod_settlement_allocations allocation where allocation.organization_id = payment.organization_id and allocation.payment_id = payment.id) settled on true
          where payment.organization_id = ${organizationId} and payment.status = 'CONFIRMED'
            and payment.currency_code = period.currency), 0)::text as outstanding_cod_held,
        (select count(*) from payments.payment_attempts attempt where attempt.organization_id = ${organizationId} and attempt.status = 'PENDING_VERIFICATION')::text as pending_payment_verifications,
        (select count(*) from delivery.deliveries delivery
          join delivery.cod_collection_instructions instruction on instruction.delivery_id = delivery.id and instruction.status = 'ACTIVE'
          join payments.payment_intents intent on intent.organization_id = delivery.organization_id and intent.order_id = delivery.order_id and intent.status = 'READY'
          join payments.payment_methods method on method.id = intent.payment_method_id and method.code = 'COD'
          left join lateral (
            select sum(allocation.amount) as amount
            from payments.payment_allocations allocation
            join payments.payments payment on payment.id = allocation.payment_id and payment.status = 'CONFIRMED'
            where allocation.organization_id = delivery.organization_id and allocation.order_id = delivery.order_id
          ) collected on true
          where delivery.organization_id = ${organizationId} and delivery.outcome_status = 'DELIVERED'
            and delivery.cod_required and delivery.delivered_at is not null
            and greatest(intent.expected_amount - coalesce(collected.amount, 0) - payments.cash_waiver_total(intent.organization_id, intent.order_id), 0) > 0
            and not exists (select 1 from payments.payments payment where payment.organization_id = delivery.organization_id and payment.source_delivery_id = delivery.id))::text as pending_cod_collections,
        (select count(*) from payments.payments payment where payment.organization_id = ${organizationId} and payment.status = 'CONFIRMED'
          and not exists (select 1 from finance.finance_transactions transaction where transaction.organization_id = payment.organization_id and transaction.transaction_type = 'PAYMENT_SOURCE_POSTING' and transaction.source_domain = 'payments.payment' and transaction.source_id = payment.id))::text as unposted_payments,
        (select count(*) from payments.refunds refund where refund.organization_id = ${organizationId} and refund.status = 'COMPLETED'
          and not exists (select 1 from finance.finance_transactions transaction where transaction.organization_id = refund.organization_id and transaction.transaction_type = 'REFUND_SOURCE_POSTING' and transaction.source_domain = 'payments.refund' and transaction.source_id = refund.id))::text as unposted_refunds,
        (select count(*) from latest_reconciliation where status = 'OPEN' and difference_amount <> 0)::text as reconciliation_differences,
        (select count(*) from expense_balances where outstanding > 0)::text as outstanding_expense_count,
        (select count(*) from expense_balances where outstanding > 0 and source_domain = 'procurement.purchase')::text as outstanding_supplier_payment_count,
        (select count(*) from payments.payments payment
          join payments.payment_methods method on method.id = payment.payment_method_id and method.code = 'COD'
          join delivery.deliveries delivery on delivery.organization_id = payment.organization_id and delivery.id = payment.source_delivery_id
          join delivery.delivery_methods delivery_method on delivery_method.organization_id = delivery.organization_id and delivery_method.id = delivery.delivery_method_id and delivery_method.code <> 'CUSTOMER_PICKUP'
          left join lateral (select sum(allocation.amount) as amount from finance.cod_settlement_allocations allocation where allocation.organization_id = payment.organization_id and allocation.payment_id = payment.id) settled on true
          where payment.organization_id = ${organizationId} and payment.status = 'CONFIRMED'
            and greatest(payment.amount - coalesce(settled.amount, 0), 0) > 0)::text as outstanding_cod_payment_count
      from period
    `.execute(db),
    sql<FinanceOverviewView['recentActivity'][number]>`
      select entry.id::text, entry.amount_delta::text, entry.currency_code, entry.created_at::text,
        transaction.id as transaction_id, transaction.transaction_number, transaction.transaction_type,
        transaction.description, transaction.source_domain, transaction.source_id,
        account.id as account_id, account.name as account_name
      from finance.financial_account_entries entry
      join finance.finance_transactions transaction on transaction.id = entry.finance_transaction_id
      join finance.financial_accounts account on account.id = entry.financial_account_id
      where entry.organization_id = ${organizationId}
      order by entry.created_at desc, entry.id desc
      limit 8
    `.execute(db),
  ]);
  const row = summary.rows[0];
  if (!row)
    throw new FinanceDomainError('NOT_FOUND', 'Organisation finance settings were not found.');
  return {
    currency: row.currency,
    period: {
      from: row.period_from.toISOString(),
      to: row.period_to.toISOString(),
      label: 'This month',
    },
    metrics: {
      collectedPayments: row.collected_payments,
      completedRefunds: row.completed_refunds,
      paidExpenses: row.paid_expenses,
      netAccountMovement: row.net_account_movement,
      accountBalance: row.account_balance,
      outstandingExpenses: row.outstanding_expenses,
      outstandingSupplierPayments: row.outstanding_supplier_payments,
      outstandingCodHeld: row.outstanding_cod_held,
    },
    attention: {
      pendingPaymentVerifications: Number(row.pending_payment_verifications),
      pendingCodCollections: Number(row.pending_cod_collections),
      unpostedPayments: Number(row.unposted_payments),
      unpostedRefunds: Number(row.unposted_refunds),
      reconciliationDifferences: Number(row.reconciliation_differences),
      outstandingExpenses: Number(row.outstanding_expense_count),
      outstandingSupplierPayments: Number(row.outstanding_supplier_payment_count),
      outstandingCodPayments: Number(row.outstanding_cod_payment_count),
    },
    recentActivity: activity.rows,
  };
}

export async function listFinancialAccounts(db: Kysely<DatabaseSchema>, organizationId: string) {
  return (
    await sql<{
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
    }>`select a.id,a.account_number,a.name,a.account_type,a.currency_code,a.status,a.reference_label,a.version::text,coalesce(sum(e.amount_delta),0)::text as ledger_balance,max(e.created_at)::text as last_movement_at from finance.financial_accounts a left join finance.financial_account_entries e on e.financial_account_id=a.id and e.organization_id=a.organization_id where a.organization_id=${organizationId} group by a.id order by a.name`.execute(
      db,
    )
  ).rows;
}

export async function getFinancialAccountDetail(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  accountId: string,
) {
  const result = await sql<{
    account_number: string;
    account_type: string;
    currency_code: string;
    entry_count: string;
    id: string;
    last_movement_at: string | null;
    latest_reconciliation_difference: string | null;
    latest_reconciliation_id: string | null;
    latest_reconciliation_observed_at: string | null;
    latest_reconciliation_status: 'OPEN' | 'CLOSED' | null;
    ledger_balance: string;
    name: string;
    reference_label: string | null;
    status: string;
    total_inflow: string;
    total_outflow: string;
    version: string;
    has_opening_balance: boolean;
    created_at: string;
    updated_at: string;
  }>`select account.id,account.account_number,account.name,account.account_type,
      account.currency_code,account.status,account.reference_label,account.version::text,
      account.created_at::text as created_at,account.updated_at::text as updated_at,
      coalesce(sum(entry.amount_delta),0)::numeric(20,4)::text as ledger_balance,
      coalesce(sum(entry.amount_delta) filter (where entry.amount_delta>0),0)::numeric(20,4)::text as total_inflow,
      coalesce(abs(sum(entry.amount_delta) filter (where entry.amount_delta<0)),0)::numeric(20,4)::text as total_outflow,
      count(entry.id)::text as entry_count,max(entry.created_at)::text as last_movement_at,
      reconciliation.id::text as latest_reconciliation_id,
      reconciliation.status as latest_reconciliation_status,
      reconciliation.difference_amount::text as latest_reconciliation_difference,
      reconciliation.observed_at::text as latest_reconciliation_observed_at,
      exists(
        select 1 from finance.finance_transactions t
        where t.organization_id = account.organization_id
          and t.source_domain = 'finance.account'
          and t.source_id = account.id
          and t.transaction_type = 'OPENING_BALANCE'
      ) as has_opening_balance
    from finance.financial_accounts account
    left join finance.financial_account_entries entry
      on entry.organization_id=account.organization_id and entry.financial_account_id=account.id
    left join lateral (
      select session.id,session.status,session.difference_amount,session.observed_at
      from finance.reconciliation_sessions session
      where session.organization_id=account.organization_id
        and session.financial_account_id=account.id
      order by session.observed_at desc,session.id desc limit 1
    ) reconciliation on true
    where account.organization_id=${organizationId} and account.id=${accountId}
    group by account.id,reconciliation.id,reconciliation.status,
      reconciliation.difference_amount,reconciliation.observed_at`.execute(db);
  const account = result.rows[0];
  if (!account) throw new FinanceDomainError('NOT_FOUND', 'Financial account was not found.');
  return {
    id: account.id,
    account_number: account.account_number,
    name: account.name,
    account_type: account.account_type,
    currency_code: account.currency_code,
    status: account.status,
    reference_label: account.reference_label,
    version: account.version,
    ledger_balance: account.ledger_balance,
    last_movement_at: account.last_movement_at,
    created_at: account.created_at,
    updated_at: account.updated_at,
    hasOpeningBalance: Boolean(account.has_opening_balance),
    canSetOpeningBalance:
      !account.has_opening_balance &&
      Number(account.entry_count) === 0 &&
      moneyUnits(account.ledger_balance) === 0n &&
      account.status === 'ACTIVE',
    summary: {
      totalInflow: account.total_inflow,
      totalOutflow: account.total_outflow,
      entryCount: Number(account.entry_count),
    },
    latestReconciliation:
      account.latest_reconciliation_id &&
      account.latest_reconciliation_status &&
      account.latest_reconciliation_difference !== null &&
      account.latest_reconciliation_observed_at
        ? {
            id: account.latest_reconciliation_id,
            status: account.latest_reconciliation_status,
            differenceAmount: account.latest_reconciliation_difference,
            observedAt: account.latest_reconciliation_observed_at,
          }
        : null,
  };
}

export type FinanceTransactionType =
  | 'OPENING_BALANCE'
  | 'EXPENSE_PAYMENT'
  | 'INTERNAL_TRANSFER'
  | 'EXTERNAL_ADJUSTMENT'
  | 'PAYMENT_SOURCE_POSTING'
  | 'REFUND_SOURCE_POSTING'
  | 'COD_SETTLEMENT'
  | 'CAPITAL_CONTRIBUTION'
  | 'OWNER_FUNDED_EXPENSE'
  | 'CAPITAL_WITHDRAWAL'
  | 'CAPITAL_REVERSAL'
  | 'ASSET_SALE';

export interface FinanceLedgerFilters {
  readonly accountId?: string;
  readonly query?: string;
  readonly transactionType?: FinanceTransactionType | 'ALL';
  readonly direction?: 'ALL' | 'IN' | 'OUT';
  readonly from?: string;
  readonly to?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export async function listLedger(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filters: FinanceLedgerFilters = {},
) {
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;
  const accountId = filters.accountId?.trim() || null;
  const query = filters.query?.trim() || null;
  const transactionType = filters.transactionType ?? 'ALL';
  const direction = filters.direction ?? 'ALL';
  const from = filters.from?.trim() || null;
  const to = filters.to?.trim() || null;
  const where = sql`entry.organization_id=${organizationId}
    and (${accountId}::uuid is null or entry.financial_account_id=${accountId}::uuid)
    and (${query}::text is null or concat_ws(' ',transaction.transaction_number,
      transaction.description,transaction.transaction_type,account.name,account.account_number,
      transaction.source_domain) ilike '%' || ${query}::text || '%')
    and (${transactionType}::text='ALL' or transaction.transaction_type=${transactionType}::text)
    and (${direction}::text='ALL' or (${direction}::text='IN' and entry.amount_delta>0)
      or (${direction}::text='OUT' and entry.amount_delta<0))
    and (${from}::text is null or
      (transaction.occurred_at at time zone organization.timezone)::date>=${from}::date)
    and (${to}::text is null or
      (transaction.occurred_at at time zone organization.timezone)::date<=${to}::date)`;
  const [entries, count] = await Promise.all([
    sql<{
      id: string;
      amount_delta: string;
      currency_code: string;
      created_at: string;
      reversed_by_number: string | null;
      transaction_id: string;
      transaction_number: string;
      transaction_type: string;
      description: string;
      source_domain: string | null;
      source_id: string | null;
      account_id: string;
      account_name: string;
    }>`select entry.id::text,entry.amount_delta::text,entry.currency_code,
      (select reversal.transaction_number from finance.finance_transactions reversal where reversal.organization_id=entry.organization_id
        and reversal.source_domain in ('finance.transfer_reversal','finance.adjustment_reversal') and reversal.source_id=transaction.id) as reversed_by_number,
      transaction.occurred_at::text as created_at,transaction.id as transaction_id,
      transaction.transaction_number,transaction.transaction_type,transaction.description,
      transaction.source_domain,transaction.source_id,account.id as account_id,account.name as account_name
    from finance.financial_account_entries entry
    join finance.finance_transactions transaction
      on transaction.organization_id=entry.organization_id
      and transaction.id=entry.finance_transaction_id
    join finance.financial_accounts account
      on account.organization_id=entry.organization_id and account.id=entry.financial_account_id
    join platform.organizations organization on organization.id=entry.organization_id
    where ${where}
    order by transaction.occurred_at desc,entry.id desc
    limit ${pageSize} offset ${offset}`.execute(db),
    sql<{ total: string }>`select count(*)::text as total
      from finance.financial_account_entries entry
      join finance.finance_transactions transaction
        on transaction.organization_id=entry.organization_id
        and transaction.id=entry.finance_transaction_id
      join finance.financial_accounts account
        on account.organization_id=entry.organization_id and account.id=entry.financial_account_id
      join platform.organizations organization on organization.id=entry.organization_id
      where ${where}`.execute(db),
  ]);
  const totalItems = Number(count.rows[0]?.total ?? 0);
  return {
    items: entries.rows,
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
  };
}

export async function changeFinancialAccountStatus(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    status: 'ACTIVE' | 'INACTIVE';
    expectedVersion: number;
    reason: string;
  },
) {
  const reason = input.reason.trim();
  if (reason.length < 4)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Account status changes require a meaningful reason.',
    );
  return withFinanceTransaction(db, async (tx) => {
    const current = await sql<{
      status: 'ACTIVE' | 'INACTIVE';
      version: string;
    }>`select status,version::text from finance.financial_accounts
      where organization_id=${input.organizationId} and id=${input.accountId} for no key update`.execute(
      tx,
    );
    const account = current.rows[0];
    if (!account) throw new FinanceDomainError('NOT_FOUND', 'Financial account was not found.');
    if (Number(account.version) !== input.expectedVersion)
      throw new FinanceDomainError(
        'CONFLICT',
        'Financial account changed since it was opened. Refresh before changing its status.',
      );
    if (account.status === input.status)
      throw new FinanceDomainError('CONFLICT', `Financial account is already ${input.status}.`);
    const updated = await sql<{
      version: string;
    }>`update finance.financial_accounts
      set status=${input.status},version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.accountId}
        and version=${input.expectedVersion}
      returning version::text`.execute(tx);
    const version = Number(updated.rows[0]?.version);
    if (!version)
      throw new FinanceDomainError(
        'CONFLICT',
        'Financial account changed before update completed.',
      );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.account.status_changed',
      targetType: 'finance.financial_account',
      targetId: input.accountId,
      reason,
      beforeDiff: { status: account.status },
      afterDiff: { status: input.status },
    });
    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.account.status_changed',1,
        'finance.financial_account',${input.accountId}::uuid,${version},
        ${JSON.stringify({ accountId: input.accountId, status: input.status, reason })}::jsonb,now())`.execute(
      tx,
    );
    return { id: input.accountId, status: input.status, version };
  });
}

export async function updateFinancialAccount(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    name?: string;
    referenceLabel?: string | null;
    expectedVersion: number;
  },
) {
  const name = input.name?.trim();
  const referenceLabel =
    input.referenceLabel !== undefined ? input.referenceLabel?.trim() || null : undefined;

  if (input.name !== undefined && !name) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Account name cannot be empty.');
  }

  return withFinanceTransaction(db, async (tx) => {
    const current = await sql<{
      id: string;
      name: string;
      reference_label: string | null;
      version: string;
    }>`select id, name, reference_label, version::text
       from finance.financial_accounts
       where organization_id = ${input.organizationId} and id = ${input.accountId}
       for no key update`.execute(tx);

    const account = current.rows[0];
    if (!account) {
      throw new FinanceDomainError('NOT_FOUND', 'Financial account was not found.');
    }
    if (Number(account.version) !== input.expectedVersion) {
      throw new FinanceDomainError(
        'CONFLICT',
        'Financial account changed since it was opened. Refresh before editing.',
      );
    }

    const newName = name ?? account.name;
    const newRef = referenceLabel !== undefined ? referenceLabel : account.reference_label;

    const updated = await sql<{ version: string }>`
      update finance.financial_accounts
      set name = ${newName},
          reference_label = ${newRef},
          version = version + 1,
          updated_at = now()
      where organization_id = ${input.organizationId}
        and id = ${input.accountId}
        and version = ${input.expectedVersion}
      returning version::text
    `.execute(tx);

    const version = Number(updated.rows[0]?.version);
    if (!version) {
      throw new FinanceDomainError(
        'CONFLICT',
        'Financial account changed before update completed.',
      );
    }

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.account.updated',
      targetType: 'finance.financial_account',
      targetId: input.accountId,
      beforeDiff: { name: account.name, referenceLabel: account.reference_label },
      afterDiff: { name: newName, referenceLabel: newRef },
    });

    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.account.updated',1,
        'finance.financial_account',${input.accountId}::uuid,${version},
        ${JSON.stringify({ accountId: input.accountId, name: newName, referenceLabel: newRef })}::jsonb,now())`.execute(
      tx,
    );

    return { id: input.accountId, name: newName, referenceLabel: newRef, version };
  });
}
export async function createFinancialAccount(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountNumber: string;
    name: string;
    accountType: 'CASH' | 'BANK' | 'MOBILE_WALLET' | 'OTHER';
    currencyCode: string;
    referenceLabel?: string;
    openingBalance?: string;
    idempotencyKey: string;
  },
) {
  const accountNumber = input.accountNumber.trim().toUpperCase();
  const name = input.name.trim();
  const currencyCode = input.currencyCode.trim().toUpperCase();
  const referenceLabel = input.referenceLabel?.trim() || null;
  const rawOpeningBalance = input.openingBalance?.replace(/,/g, '').trim();

  if (!accountNumber) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Account code is required.');
  }
  if (!name) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Account name is required.');
  }
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Currency code must be a 3-letter uppercase code (e.g. BDT).',
    );
  }

  return withFinanceTransaction(db, async (tx) => {
    const idempotency = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.account.create',
      key: input.idempotencyKey,
      body: {
        ...input,
        accountNumber,
        name,
        currencyCode,
        referenceLabel,
        openingBalance: rawOpeningBalance,
      },
    });
    if (!idempotency.created) {
      const r = await sql<{
        id: string;
      }>`select id from finance.financial_accounts where organization_id=${input.organizationId} and account_number=${accountNumber}`.execute(
        tx,
      );
      if (r.rows[0]) return r.rows[0];
    }
    let id: string;
    try {
      const r = await sql<{
        id: string;
      }>`insert into finance.financial_accounts (organization_id,account_number,name,account_type,currency_code,reference_label) values (${input.organizationId},${accountNumber},${name},${input.accountType},${currencyCode},${referenceLabel}) returning id`.execute(
        tx,
      );
      id = r.rows[0]?.id as string;
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new FinanceDomainError(
          'CONFLICT',
          `Financial account with code "${accountNumber}" already exists.`,
        );
      throw error;
    }
    if (!id) throw new Error('Financial account was not created.');
    if (rawOpeningBalance && moneyUnits(rawOpeningBalance) !== 0n) {
      const amount = signed(rawOpeningBalance);
      const openingTransactionId = await movement(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        accountId: id,
        amount,
        currency: currencyCode,
        type: 'OPENING_BALANCE',
        description: 'Opening balance',
        sourceDomain: 'finance.account',
        sourceId: id,
      });
      await outbox(tx, input.organizationId, 'finance.account.opened', openingTransactionId);
    }
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.account.created',
      targetType: 'finance.financial_account',
      targetId: id,
    });
    return { id };
  });
}

export interface SetFinancialAccountOpeningBalanceInput {
  organizationId: string;
  actorId: string;
  accountId: string;
  amount: string;
  description?: string;
  idempotencyKey: string;
}

export async function setFinancialAccountOpeningBalance(
  db: Kysely<DatabaseSchema>,
  input: SetFinancialAccountOpeningBalanceInput,
) {
  const rawAmount = input.amount?.replace(/,/g, '').trim();
  if (!rawAmount) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Opening balance amount is required.');
  }
  const units = moneyUnits(rawAmount);
  if (units <= 0n) {
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Opening balance amount must be greater than zero.',
    );
  }
  const amount = signed(rawAmount);

  return withFinanceTransaction(db, async (tx) => {
    const idempotency = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.account.set_opening_balance',
      key: input.idempotencyKey,
      body: {
        organizationId: input.organizationId,
        accountId: input.accountId,
        amount: rawAmount,
        description: input.description?.trim() || 'Opening balance',
      },
    });

    if (!idempotency.created) {
      const existing = await sql<{
        id: string;
      }>`select t.id
        from finance.finance_transactions t
        where t.organization_id = ${input.organizationId}
          and t.source_domain = 'finance.account'
          and t.source_id = ${input.accountId}
          and t.transaction_type = 'OPENING_BALANCE'`.execute(tx);
      if (existing.rows[0]) {
        return {
          id: input.accountId,
          transactionId: existing.rows[0].id,
        };
      }
    }

    // Lock before reading entries: a statement waiting on a row lock can retain
    // a snapshot taken before the preceding money command committed.
    await sql`select id from finance.financial_accounts
      where organization_id=${input.organizationId} and id=${input.accountId}
      for no key update`.execute(tx);
    const accountResult = await sql<{
      id: string;
      status: string;
      currency_code: string;
      ledger_balance: string;
      has_opening_balance: boolean;
      has_entries: boolean;
    }>`select account.id, account.status, account.currency_code,
        coalesce((
          select sum(entry.amount_delta)
          from finance.financial_account_entries entry
          where entry.organization_id = account.organization_id
            and entry.financial_account_id = account.id
        ), 0)::numeric(20,4)::text as ledger_balance,
        exists(
          select 1 from finance.finance_transactions t
          where t.organization_id = account.organization_id
            and t.source_domain = 'finance.account'
            and t.source_id = account.id
            and t.transaction_type = 'OPENING_BALANCE'
        ) as has_opening_balance,
        exists(select 1 from finance.financial_account_entries entry
          where entry.organization_id=account.organization_id
            and entry.financial_account_id=account.id) as has_entries
      from finance.financial_accounts account
      where account.organization_id = ${input.organizationId}
        and account.id = ${input.accountId}
      `.execute(tx);

    const account = accountResult.rows[0];
    if (!account) {
      throw new FinanceDomainError('NOT_FOUND', 'Financial account was not found.');
    }
    if (account.status !== 'ACTIVE') {
      throw new FinanceDomainError(
        'CONFLICT',
        'Opening balance can only be set on an ACTIVE financial account.',
      );
    }
    if (account.has_opening_balance) {
      throw new FinanceDomainError(
        'CONFLICT',
        'An opening balance has already been set for this account.',
      );
    }
    if (account.has_entries || moneyUnits(account.ledger_balance) !== 0n) {
      throw new FinanceDomainError(
        'CONFLICT',
        'Opening balance can only be set before the first account movement.',
      );
    }

    const description = input.description?.trim() || 'Opening balance';
    const openingTransactionId = await movement(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      accountId: account.id,
      amount,
      currency: account.currency_code,
      type: 'OPENING_BALANCE',
      description,
      sourceDomain: 'finance.account',
      sourceId: account.id,
    });

    await outbox(tx, input.organizationId, 'finance.account.opened', openingTransactionId);

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.account.opening_balance_set',
      targetType: 'finance.financial_account',
      targetId: account.id,
      afterDiff: {
        amount,
        currency: account.currency_code,
        transactionId: openingTransactionId,
      },
    });

    return {
      id: account.id,
      transactionId: openingTransactionId,
    };
  });
}

export async function createExpenseCategory(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; code: string; name: string; classification?: string },
) {
  const r = await sql<{
    id: string;
  }>`insert into finance.expense_categories (organization_id,code,name,classification) values (${input.organizationId},${input.code},${input.name},${input.classification ?? 'OPERATING'}) returning id`.execute(
    db,
  );
  return r.rows[0];
}
export async function listExpenseCategories(db: Kysely<DatabaseSchema>, org: string) {
  return (
    await sql<{
      id: string;
      code: string;
      name: string;
      classification: string;
      status: string;
    }>`select id,code,name,classification,status from finance.expense_categories where organization_id=${org} order by name`.execute(
      db,
    )
  ).rows;
}

export async function updateExpenseCategory(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    categoryId: string;
    name?: string;
    code?: string;
    classification?: string;
    status?: 'ACTIVE' | 'INACTIVE';
  },
) {
  if (input.name !== undefined && !input.name.trim()) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Category name cannot be blank.');
  }
  if (input.code !== undefined && !input.code.trim()) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Category code cannot be blank.');
  }

  const existing = await sql<{ id: string; status: string }>`
    select id, status from finance.expense_categories
    where organization_id = ${input.organizationId} and id = ${input.categoryId}::uuid
  `.execute(db);
  if (!existing.rows[0]) {
    throw new FinanceDomainError('NOT_FOUND', 'Expense category was not found.');
  }

  await sql`update finance.expense_categories set
    name = case when ${input.name !== undefined} then ${input.name?.trim()} else name end,
    code = case when ${input.code !== undefined} then ${input.code?.trim().toUpperCase()} else code end,
    classification = case when ${input.classification !== undefined} then ${input.classification ?? null} else classification end,
    status = case when ${input.status !== undefined} then ${input.status ?? null} else status end,
    updated_at = now(),
    version = version + 1
    where organization_id = ${input.organizationId} and id = ${input.categoryId}::uuid`.execute(db);

  return { id: input.categoryId };
}

async function recordExpensePayment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    expenseId: string;
    expenseNumber: string;
    accountId: string;
    amount: string;
    currency: string;
    reference?: string;
  },
) {
  const financialAccount = await account(db, input.organizationId, input.accountId, true);
  if (financialAccount.status !== 'ACTIVE' || financialAccount.currency_code !== input.currency)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Financial account must be active and use the expense currency.',
    );
  if (
    moneyUnits(await balance(db, input.organizationId, input.accountId)) < moneyUnits(input.amount)
  )
    throw new FinanceDomainError('CONFLICT', 'Financial account has insufficient balance.');
  const financeTransactionId = await movement(db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    accountId: input.accountId,
    amount: `-${input.amount}`,
    currency: input.currency,
    type: 'EXPENSE_PAYMENT',
    description: `Expense payment ${input.expenseNumber}`,
    sourceDomain: 'finance.expense',
    sourceId: input.expenseId,
  });
  await sql`insert into finance.expense_payments
    (organization_id,expense_id,finance_transaction_id,amount,reference,created_by)
    values (${input.organizationId},${input.expenseId}::uuid,${financeTransactionId}::uuid,${input.amount}::numeric,${input.reference?.trim() || null},${input.actorId ?? null}::uuid)`.execute(
    db,
  );
  return financeTransactionId;
}

export async function createExpense(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    categoryId: string;
    amount: string;
    currencyCode: string;
    description: string;
    expenseDate: string;
    payeeName?: string;
    externalReference?: string;
    notes?: string;
    accountId?: string;
    capitalContributorId?: string;
    paymentReference?: string;
    sourceDomain?: string;
    sourceId?: string;
    idempotencyKey: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const amount = positive(input.amount);
    const description = input.description.trim();
    if (!description)
      throw new FinanceDomainError('VALIDATION_FAILED', 'Expense description is required.');
    if (input.accountId && input.capitalContributorId)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'An expense cannot be funded by both a business account and owner capital on creation.',
      );
    if (input.paymentReference && !input.accountId && !input.capitalContributorId)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A payment reference requires an account or owner-funded expense payment.',
      );
    if (Boolean(input.sourceDomain) !== Boolean(input.sourceId))
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Expense source domain and source id must be supplied together.',
      );
    const claimResult = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.expense.create',
      key: input.idempotencyKey,
      body: input,
    });
    if (!claimResult.created) {
      const replay = await sql<{
        id: string;
      }>`select result_entity_id::text as id from platform.idempotency_records where id=${claimResult.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (replay.rows[0]?.id) return { id: replay.rows[0].id };
      throw new FinanceDomainError('CONFLICT', 'Expense creation is already being processed.');
    }
    if (input.sourceDomain && input.sourceId) {
      if (
        input.sourceDomain !== 'procurement.purchase' &&
        input.sourceDomain !== 'inbound_shipment.shipment'
      )
        throw new FinanceDomainError(
          'VALIDATION_FAILED',
          'Expense source domain is not supported.',
        );
      if (input.sourceDomain === 'inbound_shipment.shipment') {
        const source = await sql<{ currency_code: string; status: string }>`select
            min(purchase.currency_code) as currency_code, shipment.status
          from inbound_shipment.shipments shipment
          join inbound_shipment.purchase_line_allocations allocation on allocation.shipment_id=shipment.id
          join procurement.purchase_lines line on line.id=allocation.purchase_line_id
          join procurement.purchases purchase on purchase.id=line.purchase_id
          where shipment.organization_id=${input.organizationId} and shipment.id=${input.sourceId}
          group by shipment.id`.execute(tx);
        if (!source.rows[0])
          throw new FinanceDomainError('NOT_FOUND', 'Source inbound shipment was not found.');
        if (source.rows[0].status === 'CANCELLED')
          throw new FinanceDomainError(
            'CONFLICT',
            'Expenses cannot be recorded against a cancelled inbound shipment.',
          );
        if (source.rows[0].currency_code !== input.currencyCode)
          throw new FinanceDomainError(
            'VALIDATION_FAILED',
            'Shipment expense currency must match the shipment purchase currency.',
          );
      } else {
        const source = await sql<{
          currency_code: string;
          status: string;
        }>`select currency_code,status from procurement.purchases where organization_id=${input.organizationId} and id=${input.sourceId}`.execute(
          tx,
        );
        if (!source.rows[0])
          throw new FinanceDomainError('NOT_FOUND', 'Source Purchase was not found.');
        if (source.rows[0].status !== 'PLACED')
          throw new FinanceDomainError(
            'CONFLICT',
            'Supplier invoices can only be recorded for a placed Purchase.',
          );
        if (source.rows[0].currency_code !== input.currencyCode)
          throw new FinanceDomainError(
            'VALIDATION_FAILED',
            'Supplier invoice currency must match the Purchase currency.',
          );
      }
    }
    const category =
      await sql`select id from finance.expense_categories where organization_id=${input.organizationId} and id=${input.categoryId} and status='ACTIVE'`.execute(
        tx,
      );
    if (!category.rows[0])
      throw new FinanceDomainError('NOT_FOUND', 'Active expense category was not found.');
    const n = await nextNumber(tx, input.organizationId, 'EXP');
    const r = await sql<{
      id: string;
    }>`insert into finance.expenses
      (organization_id,expense_number,expense_category_id,currency_code,amount,expense_date,description,payee_name,external_reference,notes,source_domain,source_id,created_by)
      values (${input.organizationId},${n},${input.categoryId}::uuid,${input.currencyCode},${amount}::numeric,${input.expenseDate}::date,${description},${input.payeeName?.trim() || null},${input.externalReference?.trim() || null},${input.notes?.trim() || null},${input.sourceDomain ?? null},${input.sourceId ?? null}::uuid,${input.actorId ?? null}::uuid) returning id`.execute(
      tx,
    );
    const id = r.rows[0]?.id;
    if (!id) throw new Error('Expense was not created.');
    if (input.sourceDomain && input.sourceId)
      await sql`insert into finance.expense_links (organization_id,expense_id,source_domain,source_id) values (${input.organizationId},${id}::uuid,${input.sourceDomain},${input.sourceId}::uuid)`.execute(
        tx,
      );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense.created',
      targetType: 'finance.expense',
      targetId: id,
      metadata: {
        amount,
        currency: input.currencyCode,
        accountId: input.accountId ?? null,
      },
    });
    let financeTransactionId: string | undefined;
    if (input.accountId) {
      financeTransactionId = await recordExpensePayment(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        expenseId: id,
        expenseNumber: n,
        accountId: input.accountId,
        amount,
        currency: input.currencyCode,
        ...(input.paymentReference ? { reference: input.paymentReference } : {}),
      });
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'finance.expense.paid',
        targetType: 'finance.expense',
        targetId: id,
        metadata: { amount, accountId: input.accountId, reference: input.paymentReference ?? null },
      });
      await outbox(tx, input.organizationId, 'finance.expense.paid', financeTransactionId);
    }
    let capitalEventId: string | undefined;
    if (input.capitalContributorId) {
      const contributorResult = await sql<{ id: string; display_name: string; status: string }>`
        select id, display_name, status from finance.capital_contributors
        where organization_id=${input.organizationId} and id=${input.capitalContributorId}`.execute(
        tx,
      );
      const contributor = contributorResult.rows[0];
      if (!contributor)
        throw new FinanceDomainError('NOT_FOUND', 'Capital contributor was not found.');
      if (contributor.status !== 'ACTIVE')
        throw new FinanceDomainError('CONFLICT', 'Capital contributor is inactive.');
      const org = await sql<{ default_currency: string }>`
        select default_currency::text as default_currency from platform.organizations where id=${input.organizationId}`.execute(
        tx,
      );
      if (org.rows[0]?.default_currency !== input.currencyCode)
        throw new FinanceDomainError(
          'VALIDATION_FAILED',
          `Owner capital is reported in the organisation default currency (${org.rows[0]?.default_currency}).`,
        );
      const txnNumber = await nextNumber(tx, input.organizationId, 'FIN');
      const txn = await sql<{ id: string }>`insert into finance.finance_transactions
        (organization_id,transaction_number,transaction_type,occurred_at,description,source_domain,source_id,created_by)
        values (${input.organizationId},${txnNumber},'OWNER_FUNDED_EXPENSE',${input.expenseDate}::timestamptz,
          ${`Owner-funded payment for ${n}`},'finance.expense',${id}::uuid,${input.actorId ?? null}::uuid) returning id`.execute(
        tx,
      );
      financeTransactionId = txn.rows[0]?.id;
      if (!financeTransactionId) throw new Error('Finance transaction was not created.');
      const payment = await sql<{ id: string }>`insert into finance.expense_payments
        (organization_id,expense_id,finance_transaction_id,amount,payment_source,capital_contributor_id,reference,paid_at,created_by)
        values (${input.organizationId},${id}::uuid,${financeTransactionId}::uuid,${amount}::numeric,
          'OWNER_CAPITAL',${input.capitalContributorId}::uuid,${input.paymentReference?.trim() || null},${input.expenseDate}::timestamptz,
          ${input.actorId ?? null}::uuid) returning id`.execute(tx);
      const expensePaymentId = payment.rows[0]?.id;
      if (!expensePaymentId) throw new Error('Expense payment was not created.');
      const event = await sql<{ id: string }>`insert into finance.capital_events
        (organization_id,contributor_id,finance_transaction_id,event_type,amount_delta,currency_code,
          expense_payment_id,reference,note,occurred_at,created_by)
        values (${input.organizationId},${input.capitalContributorId}::uuid,${financeTransactionId}::uuid,
          'OWNER_FUNDED_EXPENSE',${amount}::numeric,${input.currencyCode},${expensePaymentId}::uuid,
          ${input.paymentReference?.trim() || null},${input.notes?.trim() || null},${input.expenseDate}::timestamptz,
          ${input.actorId ?? null}::uuid) returning id`.execute(tx);
      capitalEventId = event.rows[0]?.id;
      if (!capitalEventId) throw new Error('Capital event was not created.');
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'finance.capital.owner_funded_expense_recorded',
        targetType: 'finance.capital_event',
        targetId: capitalEventId,
        metadata: {
          contributorId: input.capitalContributorId,
          expenseId: id,
          expensePaymentId,
          amount,
          currency: input.currencyCode,
        },
      });
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'finance.expense.paid_by_owner',
        targetType: 'finance.expense',
        targetId: id,
        metadata: {
          contributorId: input.capitalContributorId,
          capitalEventId,
          amount,
          currency: input.currencyCode,
        },
      });
      await outbox(
        tx,
        input.organizationId,
        'finance.capital.owner_funded_expense_recorded',
        financeTransactionId,
      );
    }
    await sql`update platform.idempotency_records set status='SUCCEEDED',result_entity_type='finance.expense',result_entity_id=${id}::uuid,safe_response=${JSON.stringify({ expenseId: id, financeTransactionId: financeTransactionId ?? null, capitalEventId: capitalEventId ?? null })}::jsonb,completed_at=now() where id=${claimResult.id}`.execute(
      tx,
    );
    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.expense.created',1,'finance.expense',${id}::uuid,1,${JSON.stringify({ expenseId: id, financeTransactionId: financeTransactionId ?? null, capitalEventId: capitalEventId ?? null })}::jsonb,now())`.execute(
      tx,
    );
    return { id, financeTransactionId, capitalEventId };
  });
}
export interface FinanceExpenseView {
  readonly id: string;
  readonly expense_number: string;
  readonly description: string;
  readonly amount: string;
  readonly currency_code: string;
  readonly expense_date: string;
  readonly status: string;
  readonly category_id: string;
  readonly category_name: string;
  readonly category_classification: string;
  readonly paid: string;
  readonly adjustments: string;
  readonly outstanding: string;
  readonly source_domain: string | null;
  readonly source_id: string | null;
  readonly source_reference: string | null;
  readonly source_counterparty: string | null;
  readonly payee_name: string | null;
  readonly external_reference: string | null;
  readonly notes: string | null;
  readonly created_at: string;
  readonly version: number;
}

type FinanceExpenseRow = Omit<FinanceExpenseView, 'version'> & { readonly version: string };

function financeExpenseView(row: FinanceExpenseRow): FinanceExpenseView {
  return { ...row, version: Number(row.version) };
}

export interface FinanceExpenseListFilters {
  readonly query?: string;
  readonly categoryId?: string;
  readonly accountId?: string;
  readonly status?: 'ALL' | 'RECORDED' | 'CANCELLED';
  readonly paymentState?: 'ALL' | 'OUTSTANDING' | 'PAID';
  readonly from?: string;
  readonly to?: string;
  readonly sourceDomain?: 'procurement.purchase' | 'inbound_shipment.shipment';
  readonly sourceId?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export async function listExpenses(
  db: Kysely<DatabaseSchema>,
  org: string,
  filters: FinanceExpenseListFilters = {},
) {
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;
  const query = filters.query?.trim() || null;
  const categoryId = filters.categoryId ?? null;
  const accountId = filters.accountId ?? null;
  const status = filters.status ?? 'ALL';
  const paymentState = filters.paymentState ?? 'ALL';
  const from = filters.from ?? null;
  const to = filters.to ?? null;
  const sourceDomain = filters.sourceDomain ?? null;
  const sourceId = filters.sourceId ?? null;
  const [rows, count] = await Promise.all([
    sql<FinanceExpenseRow>`select e.id,e.expense_number,e.description,e.amount::text,e.currency_code,
      e.expense_date::text,e.status,c.id as category_id,c.name as category_name,
      c.classification as category_classification,e.source_domain,e.source_id,
      coalesce(purchase.purchase_number,shipment.shipment_number) as source_reference,
      coalesce(supplier.name,case when shipment.id is not null then 'Inbound shipment' end) as source_counterparty,
      e.payee_name,e.external_reference,e.notes,e.created_at::text,e.version::text,
      coalesce(payment.total,0)::numeric(20,4)::text as paid,
      coalesce(adjustment.total,0)::numeric(20,4)::text as adjustments,
      greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)::numeric(20,4)::text as outstanding
      from finance.expenses e
      join finance.expense_categories c on c.id=e.expense_category_id
      left join procurement.purchases purchase on e.source_domain='procurement.purchase' and purchase.organization_id=e.organization_id and purchase.id=e.source_id
      left join procurement.suppliers supplier on supplier.organization_id=purchase.organization_id and supplier.id=purchase.supplier_id
      left join inbound_shipment.shipments shipment on e.source_domain='inbound_shipment.shipment' and shipment.organization_id=e.organization_id and shipment.id=e.source_id
      left join lateral (select sum(p.amount) as total from finance.expense_payments p where p.organization_id=e.organization_id and p.expense_id=e.id) payment on true
      left join lateral (select sum(a.amount) as total from finance.expense_adjustments a where a.organization_id=e.organization_id and a.expense_id=e.id) adjustment on true
      where e.organization_id=${org}
        and (${query}::text is null or concat_ws(' ',e.expense_number,e.description,e.payee_name,e.external_reference,c.name,purchase.purchase_number,supplier.name,shipment.shipment_number) ilike '%' || ${query}::text || '%')
        and (${categoryId}::uuid is null or e.expense_category_id=${categoryId}::uuid)
        and (${status}::text='ALL' or e.status=${status}::text)
        and (${paymentState}::text='ALL' or (${paymentState}::text='OUTSTANDING' and greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)>0) or (${paymentState}::text='PAID' and greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)=0 and e.status<>'CANCELLED'))
        and (${from}::text is null or e.expense_date>=${from}::date)
        and (${to}::text is null or e.expense_date<=${to}::date)
        and (${sourceDomain}::text is null or e.source_domain=${sourceDomain}::text)
        and (${sourceId}::uuid is null or e.source_id=${sourceId}::uuid)
        and (${accountId}::uuid is null or exists (
          select 1 from finance.expense_payments expense_payment
          join finance.financial_account_entries entry on entry.organization_id=expense_payment.organization_id and entry.finance_transaction_id=expense_payment.finance_transaction_id
          where expense_payment.organization_id=e.organization_id and expense_payment.expense_id=e.id and entry.financial_account_id=${accountId}::uuid
        ))
      order by e.expense_date desc,e.created_at desc,e.id desc limit ${pageSize} offset ${offset}`.execute(
      db,
    ),
    sql<{ total: string }>`select count(*)::text as total
      from finance.expenses e
      join finance.expense_categories c on c.id=e.expense_category_id
      left join procurement.purchases purchase on e.source_domain='procurement.purchase' and purchase.organization_id=e.organization_id and purchase.id=e.source_id
      left join procurement.suppliers supplier on supplier.organization_id=purchase.organization_id and supplier.id=purchase.supplier_id
      left join inbound_shipment.shipments shipment on e.source_domain='inbound_shipment.shipment' and shipment.organization_id=e.organization_id and shipment.id=e.source_id
      left join lateral (select sum(p.amount) as total from finance.expense_payments p where p.organization_id=e.organization_id and p.expense_id=e.id) payment on true
      left join lateral (select sum(a.amount) as total from finance.expense_adjustments a where a.organization_id=e.organization_id and a.expense_id=e.id) adjustment on true
      where e.organization_id=${org}
        and (${query}::text is null or concat_ws(' ',e.expense_number,e.description,e.payee_name,e.external_reference,c.name,purchase.purchase_number,supplier.name,shipment.shipment_number) ilike '%' || ${query}::text || '%')
        and (${categoryId}::uuid is null or e.expense_category_id=${categoryId}::uuid)
        and (${status}::text='ALL' or e.status=${status}::text)
        and (${paymentState}::text='ALL' or (${paymentState}::text='OUTSTANDING' and greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)>0) or (${paymentState}::text='PAID' and greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)=0 and e.status<>'CANCELLED'))
        and (${from}::text is null or e.expense_date>=${from}::date)
        and (${to}::text is null or e.expense_date<=${to}::date)
        and (${sourceDomain}::text is null or e.source_domain=${sourceDomain}::text)
        and (${sourceId}::uuid is null or e.source_id=${sourceId}::uuid)
        and (${accountId}::uuid is null or exists (
          select 1 from finance.expense_payments expense_payment
          join finance.financial_account_entries entry on entry.organization_id=expense_payment.organization_id and entry.finance_transaction_id=expense_payment.finance_transaction_id
          where expense_payment.organization_id=e.organization_id and expense_payment.expense_id=e.id and entry.financial_account_id=${accountId}::uuid
        ))`.execute(db),
  ]);
  const totalItems = Number(count.rows[0]?.total ?? 0);
  return {
    items: rows.rows.map(financeExpenseView),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
    },
  };
}

export interface FinanceExpensesSummary {
  readonly totalRecordedAmount: string;
  readonly totalPaidAmount: string;
  readonly totalOutstandingAmount: string;
  readonly outstandingCount: number;
  readonly totalCount: number;
  readonly mtdPaidAmount: string;
  readonly currencyCode: string;
}

export async function getExpensesSummary(
  db: Kysely<DatabaseSchema>,
  org: string,
): Promise<FinanceExpensesSummary> {
  const result = await sql<{
    currency: string;
    total_recorded: string;
    total_paid: string;
    total_outstanding: string;
    outstanding_count: string;
    total_count: string;
    mtd_paid: string;
  }>`
    with organization as (
      select default_currency::text as currency, timezone
      from platform.organizations where id = ${org}
    ), period as (
      select currency,
        (date_trunc('month', now() at time zone coalesce(timezone, 'Asia/Dhaka')) at time zone coalesce(timezone, 'Asia/Dhaka')) as month_start,
        now() as month_end
      from organization
    ), expense_calc as (
      select e.id, e.currency_code, e.amount, e.status,
        coalesce((select sum(p.amount) from finance.expense_payments p where p.organization_id = e.organization_id and p.expense_id = e.id), 0) as paid,
        coalesce((select sum(a.amount) from finance.expense_adjustments a where a.organization_id = e.organization_id and a.expense_id = e.id), 0) as adjustments,
        greatest(
          e.amount
            + coalesce((select sum(a.amount) from finance.expense_adjustments a where a.organization_id = e.organization_id and a.expense_id = e.id), 0)
            - coalesce((select sum(p.amount) from finance.expense_payments p where p.organization_id = e.organization_id and p.expense_id = e.id), 0),
          0
        ) as outstanding
      from finance.expenses e
      where e.organization_id = ${org} and e.status <> 'CANCELLED'
    )
    select
      coalesce((select currency from period), 'BDT') as currency,
      coalesce((select sum(amount) from expense_calc), 0)::numeric(20,4)::text as total_recorded,
      coalesce((select sum(paid) from expense_calc), 0)::numeric(20,4)::text as total_paid,
      coalesce((select sum(outstanding) from expense_calc), 0)::numeric(20,4)::text as total_outstanding,
      coalesce((select count(*) from expense_calc where outstanding > 0), 0)::text as outstanding_count,
      coalesce((select count(*) from expense_calc), 0)::text as total_count,
      coalesce((
        select sum(ep.amount)
        from finance.expense_payments ep
        join finance.expenses e on e.id = ep.expense_id
        cross join period p
        where ep.organization_id = ${org}
          and e.status <> 'CANCELLED'
          and ep.paid_at >= p.month_start and ep.paid_at <= p.month_end
      ), 0)::numeric(20,4)::text as mtd_paid
  `.execute(db);

  const row = result.rows[0];
  return {
    currencyCode: row?.currency ?? 'BDT',
    totalRecordedAmount: row?.total_recorded ?? '0',
    totalPaidAmount: row?.total_paid ?? '0',
    totalOutstandingAmount: row?.total_outstanding ?? '0',
    outstandingCount: Number(row?.outstanding_count ?? 0),
    totalCount: Number(row?.total_count ?? 0),
    mtdPaidAmount: row?.mtd_paid ?? '0',
  };
}

export async function updateExpense(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    expenseId: string;
    payeeName?: string | null;
    externalReference?: string | null;
    notes?: string | null;
  },
) {
  return db.transaction().execute(async (tx) => {
    const exp = await sql<{
      id: string;
      status: string;
    }>`select id, status from finance.expenses where organization_id=${input.organizationId} and id=${input.expenseId}::uuid for update`.execute(
      tx,
    );
    if (!exp.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Expense was not found.');
    if (exp.rows[0].status === 'CANCELLED') {
      throw new FinanceDomainError('CONFLICT', 'Cancelled expense details cannot be modified.');
    }

    await sql`update finance.expenses set
      payee_name = case when ${input.payeeName !== undefined} then ${input.payeeName?.trim() || null} else payee_name end,
      external_reference = case when ${input.externalReference !== undefined} then ${input.externalReference?.trim() || null} else external_reference end,
      notes = case when ${input.notes !== undefined} then ${input.notes?.trim() || null} else notes end,
      version = version + 1,
      updated_at = now()
      where organization_id = ${input.organizationId} and id = ${input.expenseId}::uuid`.execute(
      tx,
    );

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense.updated',
      targetType: 'finance.expense',
      targetId: input.expenseId,
      metadata: {
        payeeName: input.payeeName,
        externalReference: input.externalReference,
        notes: input.notes,
      },
    });

    return { id: input.expenseId };
  });
}
export async function payExpense(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    expenseId: string;
    accountId: string;
    amount: string;
    reference?: string;
    idempotencyKey: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const amount = positive(input.amount);
    const exp = await sql<{
      currency_code: string;
      expense_number: string;
      status: string;
      remaining: string;
    }>`select e.currency_code,e.expense_number,e.status,(e.amount+coalesce((select sum(amount) from finance.expense_adjustments where expense_id=e.id),0)-coalesce((select sum(amount) from finance.expense_payments where expense_id=e.id),0))::text as remaining from finance.expenses e where e.organization_id=${input.organizationId} and e.id=${input.expenseId} for update`.execute(
      tx,
    );
    if (!exp.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Expense was not found.');
    const c = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.expense.pay',
      key: input.idempotencyKey,
      body: input,
    });
    if (!c.created) {
      const replay = await sql<{
        id: string;
      }>`select result_entity_id::text as id from platform.idempotency_records where id=${c.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (replay.rows[0]?.id) return { financeTransactionId: replay.rows[0].id };
      throw new FinanceDomainError('CONFLICT', 'Expense payment is already being processed.');
    }
    if (exp.rows[0].status !== 'RECORDED')
      throw new FinanceDomainError('CONFLICT', 'Only a recorded Expense can be paid.');
    if (moneyUnits(amount) > moneyUnits(exp.rows[0].remaining))
      throw new FinanceDomainError('CONFLICT', 'Payment exceeds the outstanding expense amount.');
    const t = await recordExpensePayment(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      expenseId: input.expenseId,
      expenseNumber: exp.rows[0].expense_number,
      accountId: input.accountId,
      amount,
      currency: exp.rows[0].currency_code,
      ...(input.reference ? { reference: input.reference } : {}),
    });
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense.paid',
      targetType: 'finance.expense',
      targetId: input.expenseId,
      metadata: { amount, accountId: input.accountId, reference: input.reference ?? null },
    });
    await sql`update platform.idempotency_records set status='SUCCEEDED',result_entity_type='finance.finance_transaction',result_entity_id=${t}::uuid,safe_response=${JSON.stringify({ financeTransactionId: t })}::jsonb,completed_at=now() where id=${c.id}`.execute(
      tx,
    );
    await outbox(tx, input.organizationId, 'finance.expense.paid', t);
    return { financeTransactionId: t };
  });
}

/** One real account movement allocated across multiple recorded obligations. */
export async function settleExpenses(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    allocations: readonly { expenseId: string; amount: string }[];
    reference?: string;
    paidAt?: string;
    idempotencyKey: string;
  },
) {
  if (input.allocations.length < 2) {
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'A grouped settlement requires at least two expense allocations.',
    );
  }
  const uniqueIds = new Set(input.allocations.map((allocation) => allocation.expenseId));
  if (uniqueIds.size !== input.allocations.length) {
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Each expense may appear only once in a grouped settlement.',
    );
  }
  const normalized = input.allocations.map((allocation) => ({
    expenseId: allocation.expenseId,
    amount: positive(allocation.amount, 'Settlement allocation'),
  }));
  const totalUnits = normalized.reduce(
    (total, allocation) => total + moneyUnits(allocation.amount),
    0n,
  );
  const total = moneyFromUnits(totalUnits);

  return db.transaction().execute(async (tx) => {
    const claimResult = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.expense.settle-many',
      key: input.idempotencyKey,
      body: { ...input, allocations: normalized },
    });
    if (!claimResult.created) {
      const replay = await sql<{
        id: string;
        safe_response: {
          settlementId: string;
          financeTransactionId: string;
          total: string;
          currency: string;
        } | null;
      }>`select result_entity_id::text as id, safe_response
        from platform.idempotency_records where id=${claimResult.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (replay.rows[0]?.id && replay.rows[0].safe_response) return replay.rows[0].safe_response;
      throw new FinanceDomainError('CONFLICT', 'Expense settlement is already being processed.');
    }

    const expenses = await sql<{
      id: string;
      expense_number: string;
      currency_code: string;
      status: string;
      remaining: string;
    }>`select e.id, e.expense_number, e.currency_code, e.status,
        (e.amount + coalesce((select sum(amount) from finance.expense_adjustments where expense_id=e.id),0)
          - coalesce((select sum(amount) from finance.expense_payments where expense_id=e.id),0))::numeric(20,4)::text as remaining
      from finance.expenses e
      where e.organization_id=${input.organizationId}
        and e.id = any(${normalized.map((allocation) => allocation.expenseId)}::uuid[])
      order by e.id for update`.execute(tx);
    if (expenses.rows.length !== normalized.length) {
      throw new FinanceDomainError('NOT_FOUND', 'One or more settlement expenses were not found.');
    }
    const currencies = new Set(expenses.rows.map((expense) => expense.currency_code));
    if (currencies.size !== 1) {
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A grouped settlement can only pay expenses in one currency.',
      );
    }
    const currency = expenses.rows[0]!.currency_code;
    for (const allocation of normalized) {
      const expense = expenses.rows.find((candidate) => candidate.id === allocation.expenseId)!;
      if (expense.status !== 'RECORDED') {
        throw new FinanceDomainError('CONFLICT', 'Only recorded Expenses can be settled.');
      }
      if (moneyUnits(allocation.amount) > moneyUnits(expense.remaining)) {
        throw new FinanceDomainError(
          'CONFLICT',
          `Settlement allocation exceeds the outstanding amount for ${expense.expense_number}.`,
        );
      }
    }

    const financialAccount = await account(tx, input.organizationId, input.accountId, true);
    if (financialAccount.status !== 'ACTIVE' || financialAccount.currency_code !== currency) {
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Financial account must be active and use the settlement currency.',
      );
    }
    if (moneyUnits(await balance(tx, input.organizationId, input.accountId)) < totalUnits) {
      throw new FinanceDomainError('CONFLICT', 'Financial account has insufficient balance.');
    }

    const settlementId = crypto.randomUUID();
    const settlementNumber = await nextNumber(
      tx,
      input.organizationId,
      'EPS',
      'expense_settlements',
    );
    const transactionId = await movement(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      accountId: input.accountId,
      amount: moneyFromUnits(-totalUnits),
      currency,
      type: 'EXPENSE_PAYMENT',
      description: `Grouped expense settlement ${settlementNumber}`,
      sourceDomain: 'finance.expense_settlement',
      sourceId: settlementId,
    });
    await sql`insert into finance.expense_settlements (
        id, organization_id, settlement_number, finance_transaction_id, financial_account_id,
        currency_code, amount, reference, paid_at, created_by
      ) values (
        ${settlementId}::uuid, ${input.organizationId}, ${settlementNumber}, ${transactionId}::uuid,
        ${input.accountId}::uuid, ${currency}, ${total}::numeric, ${input.reference?.trim() || null},
        coalesce(${input.paidAt ?? null}::timestamptz, now()), ${input.actorId}::uuid
      )`.execute(tx);
    for (const allocation of normalized) {
      await sql`insert into finance.expense_payments (
          organization_id, expense_id, finance_transaction_id, settlement_id, amount, reference,
          paid_at, created_by
        ) values (
          ${input.organizationId}, ${allocation.expenseId}::uuid, ${transactionId}::uuid,
          ${settlementId}::uuid, ${allocation.amount}::numeric, ${input.reference?.trim() || null},
          coalesce(${input.paidAt ?? null}::timestamptz, now()), ${input.actorId}::uuid
        )`.execute(tx);
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'finance.expense.paid',
        targetType: 'finance.expense',
        targetId: allocation.expenseId,
        metadata: {
          amount: allocation.amount,
          accountId: input.accountId,
          settlementId,
          reference: input.reference ?? null,
        },
      });
    }
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense_settlement.created',
      targetType: 'finance.expense_settlement',
      targetId: settlementId,
      metadata: { total, currency, allocationCount: normalized.length, accountId: input.accountId },
    });
    await sql`update platform.idempotency_records
      set status='SUCCEEDED', result_entity_type='finance.expense_settlement',
        result_entity_id=${settlementId}::uuid,
        safe_response=${JSON.stringify({ settlementId, financeTransactionId: transactionId, total, currency })}::jsonb,
        completed_at=now()
      where id=${claimResult.id}`.execute(tx);
    await outbox(tx, input.organizationId, 'finance.expense_settlement.created', transactionId);
    return { settlementId, financeTransactionId: transactionId, total, currency };
  });
}

export async function getExpenseDetail(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  expenseId: string,
) {
  const [expense, payments, adjustments, activity, linkedAssets] = await Promise.all([
    sql<FinanceExpenseRow>`select e.id,e.expense_number,e.description,e.amount::text,e.currency_code,
      e.expense_date::text,e.status,c.id as category_id,c.name as category_name,
      c.classification as category_classification,e.source_domain,e.source_id,
      coalesce(purchase.purchase_number,shipment.shipment_number) as source_reference,
      coalesce(supplier.name,case when shipment.id is not null then 'Inbound shipment' end) as source_counterparty,
      e.payee_name,e.external_reference,e.notes,e.created_at::text,e.version::text,
      coalesce(payment.total,0)::numeric(20,4)::text as paid,
      coalesce(adjustment.total,0)::numeric(20,4)::text as adjustments,
      greatest(e.amount+coalesce(adjustment.total,0)-coalesce(payment.total,0),0)::numeric(20,4)::text as outstanding
      from finance.expenses e
      join finance.expense_categories c on c.id=e.expense_category_id
      left join procurement.purchases purchase on e.source_domain='procurement.purchase' and purchase.organization_id=e.organization_id and purchase.id=e.source_id
      left join procurement.suppliers supplier on supplier.organization_id=purchase.organization_id and supplier.id=purchase.supplier_id
      left join inbound_shipment.shipments shipment on e.source_domain='inbound_shipment.shipment' and shipment.organization_id=e.organization_id and shipment.id=e.source_id
      left join lateral (select sum(p.amount) as total from finance.expense_payments p where p.organization_id=e.organization_id and p.expense_id=e.id) payment on true
      left join lateral (select sum(a.amount) as total from finance.expense_adjustments a where a.organization_id=e.organization_id and a.expense_id=e.id) adjustment on true
      where e.organization_id=${organizationId} and e.id=${expenseId}`.execute(db),
    sql<{
      id: string;
      amount: string;
      paid_at: string;
      reference: string | null;
      payment_source: 'BUSINESS_ACCOUNT' | 'OWNER_CAPITAL' | 'REVERSAL';
      account_id: string | null;
      account_name: string | null;
      contributor_id: string | null;
      contributor_name: string | null;
      reversal_of_payment_id: string | null;
      reversal_reason: string | null;
      finance_transaction_id: string;
      transaction_number: string;
    }>`select payment.id,payment.amount::text,payment.paid_at::text,payment.reference,payment.payment_source,
      account.id as account_id,account.name as account_name,payment.finance_transaction_id,
      contributor.id as contributor_id,contributor.display_name as contributor_name,
      payment.reversal_of_payment_id,payment.reversal_reason,transaction.transaction_number
      from finance.expense_payments payment
      join finance.finance_transactions transaction on transaction.id=payment.finance_transaction_id
      left join finance.financial_account_entries entry on entry.organization_id=payment.organization_id and entry.finance_transaction_id=payment.finance_transaction_id
      left join finance.financial_accounts account on account.organization_id=entry.organization_id and account.id=entry.financial_account_id
      left join finance.capital_contributors contributor on contributor.organization_id=payment.organization_id and contributor.id=payment.capital_contributor_id
      where payment.organization_id=${organizationId} and payment.expense_id=${expenseId}
      order by payment.paid_at desc,payment.id desc`.execute(db),
    sql<{
      id: string;
      adjustment_type: string;
      amount: string;
      reason: string;
      created_at: string;
    }>`select id,adjustment_type,amount::text,reason,created_at::text
      from finance.expense_adjustments where organization_id=${organizationId} and expense_id=${expenseId}
      order by created_at desc,id desc`.execute(db),
    sql<{
      id: string;
      action: string;
      reason: string | null;
      created_at: string;
      actor_id: string | null;
    }>`select id::text,action,reason,created_at::text,actor_id::text
      from audit.audit_events where organization_id=${organizationId}
        and target_type='finance.expense' and target_id=${expenseId}
      order by created_at desc,id desc`.execute(db),
    sql<{
      id: string;
      asset_code: string;
      name: string;
      status: string;
      link_type: 'ACQUISITION' | 'MAINTENANCE';
    }>`select id::text,asset_code,name,status,'ACQUISITION' as link_type
      from assets.assets
      where organization_id=${organizationId} and finance_expense_id=${expenseId}
      union all
      select asset.id::text,asset.asset_code,asset.name,asset.status,'MAINTENANCE' as link_type
      from assets.maintenance_records record
      join assets.assets asset on asset.organization_id=record.organization_id and asset.id=record.asset_id
      where record.organization_id=${organizationId} and record.finance_expense_id=${expenseId}
      order by asset_code`.execute(db),
  ]);
  const row = expense.rows[0];
  if (!row) throw new FinanceDomainError('NOT_FOUND', 'Expense was not found.');
  return {
    ...financeExpenseView(row),
    payments: payments.rows.map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      paidAt: payment.paid_at,
      reference: payment.reference,
      paymentSource: payment.payment_source,
      accountId: payment.account_id,
      accountName: payment.account_name,
      contributorId: payment.contributor_id,
      contributorName: payment.contributor_name,
      reversalOfPaymentId: payment.reversal_of_payment_id,
      reversalReason: payment.reversal_reason,
      financeTransactionId: payment.finance_transaction_id,
      transactionNumber: payment.transaction_number,
    })),
    adjustmentHistory: adjustments.rows.map((adjustment) => ({
      id: adjustment.id,
      type: adjustment.adjustment_type,
      amount: adjustment.amount,
      reason: adjustment.reason,
      createdAt: adjustment.created_at,
    })),
    activity: activity.rows.map((event) => ({
      id: event.id,
      action: event.action,
      reason: event.reason,
      occurredAt: event.created_at,
      actorId: event.actor_id,
    })),
    linkedAssets: linkedAssets.rows.map((a) => ({
      id: a.id,
      assetCode: a.asset_code,
      name: a.name,
      status: a.status,
      linkType: a.link_type,
    })),
  };
}

export async function cancelExpense(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    expenseId: string;
    expectedVersion: number;
    reason: string;
  },
) {
  const reason = input.reason.trim();
  if (reason.length < 4)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Expense cancellation requires a meaningful reason.',
    );
  return db.transaction().execute(async (tx) => {
    const current = await sql<{
      status: string;
      version: string;
      paid: string;
    }>`select status,version::text,
      coalesce((select sum(amount) from finance.expense_payments where organization_id=expense.organization_id and expense_id=expense.id),0)::text as paid
      from finance.expenses expense where organization_id=${input.organizationId} and id=${input.expenseId} for update`.execute(
      tx,
    );
    const row = current.rows[0];
    if (!row) throw new FinanceDomainError('NOT_FOUND', 'Expense was not found.');
    if (Number(row.version) !== input.expectedVersion)
      throw new FinanceDomainError(
        'CONFLICT',
        'Expense changed since it was opened. Refresh before cancelling.',
      );
    if (row.status !== 'RECORDED')
      throw new FinanceDomainError('CONFLICT', 'Only a recorded Expense can be cancelled.');
    if (moneyUnits(row.paid) !== 0n)
      throw new FinanceDomainError(
        'CONFLICT',
        'An Expense with account-backed payments cannot be cancelled. Record a correcting financial event instead.',
      );
    const updated = await sql<{
      version: string;
    }>`update finance.expenses set status='CANCELLED',version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.expenseId} and version=${input.expectedVersion}
      returning version::text`.execute(tx);
    if (!updated.rows[0])
      throw new FinanceDomainError('CONFLICT', 'Expense changed before cancellation completed.');
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense.cancelled',
      targetType: 'finance.expense',
      targetId: input.expenseId,
      reason,
      beforeDiff: { status: 'RECORDED' },
      afterDiff: { status: 'CANCELLED' },
    });
    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.expense.cancelled',1,'finance.expense',${input.expenseId}::uuid,${Number(updated.rows[0].version)},${JSON.stringify({ expenseId: input.expenseId, reason })}::jsonb,now())`.execute(
      tx,
    );
    return {
      id: input.expenseId,
      status: 'CANCELLED' as const,
      version: Number(updated.rows[0].version),
    };
  });
}

export async function adjustExpense(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    expenseId: string;
    amount: string;
    adjustmentType: 'CREDIT' | 'CORRECTION' | 'REVERSAL';
    reason: string;
    expectedVersion: number;
    idempotencyKey: string;
  },
) {
  const amount = signed(input.amount);
  const reason = input.reason.trim();
  if (reason.length < 4)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Expense adjustment requires a meaningful reason.',
    );
  if (
    (input.adjustmentType === 'CREDIT' || input.adjustmentType === 'REVERSAL') &&
    moneyUnits(amount) > 0n
  )
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Credits and reversals must use a negative amount.',
    );
  return db.transaction().execute(async (tx) => {
    const current = await sql<{
      amount: string;
      adjustments: string;
      paid: string;
      status: string;
      version: string;
    }>`select expense.amount::text,expense.status,expense.version::text,
      coalesce((select sum(adjustment.amount) from finance.expense_adjustments adjustment where adjustment.organization_id=expense.organization_id and adjustment.expense_id=expense.id),0)::text as adjustments,
      coalesce((select sum(payment.amount) from finance.expense_payments payment where payment.organization_id=expense.organization_id and payment.expense_id=expense.id),0)::text as paid
      from finance.expenses expense
      where expense.organization_id=${input.organizationId} and expense.id=${input.expenseId}
      for update`.execute(tx);
    const expense = current.rows[0];
    if (!expense) throw new FinanceDomainError('NOT_FOUND', 'Expense was not found.');
    const claimResult = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.expense.adjust',
      key: input.idempotencyKey,
      body: input,
    });
    if (!claimResult.created) {
      const replay = await sql<{
        expense_id: string | null;
        id: string;
        version: string | null;
      }>`select result_entity_id::text as id,safe_response->>'expenseId' as expense_id,
          safe_response->>'version' as version
        from platform.idempotency_records where id=${claimResult.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (replay.rows[0]?.id)
        return {
          id: replay.rows[0].id,
          expenseId: replay.rows[0].expense_id ?? input.expenseId,
          version: Number(replay.rows[0].version ?? expense.version),
        };
      throw new FinanceDomainError('CONFLICT', 'Expense adjustment is already being processed.');
    }
    if (Number(expense.version) !== input.expectedVersion)
      throw new FinanceDomainError(
        'CONFLICT',
        'Expense changed since it was opened. Refresh before recording the adjustment.',
      );
    if (expense.status !== 'RECORDED')
      throw new FinanceDomainError('CONFLICT', 'Only a recorded Expense can be adjusted.');
    const previousTotal = moneyUnits(expense.amount) + moneyUnits(expense.adjustments);
    const adjustedTotal = previousTotal + moneyUnits(amount);
    if (adjustedTotal <= 0n)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'An adjustment must leave a positive Expense total. Cancel an unpaid Expense instead.',
      );
    if (adjustedTotal < moneyUnits(expense.paid))
      throw new FinanceDomainError(
        'CONFLICT',
        'An adjustment cannot reduce the Expense below the amount already paid.',
      );
    const adjustment = await sql<{
      id: string;
    }>`insert into finance.expense_adjustments
      (organization_id,expense_id,adjustment_type,amount,reason,created_by)
      values (${input.organizationId},${input.expenseId}::uuid,${input.adjustmentType},${amount}::numeric,${reason},${input.actorId ?? null}::uuid)
      returning id`.execute(tx);
    const adjustmentId = adjustment.rows[0]?.id;
    if (!adjustmentId) throw new Error('Expense adjustment was not created.');
    const updated = await sql<{
      version: string;
    }>`update finance.expenses set version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.expenseId} and version=${input.expectedVersion}
      returning version::text`.execute(tx);
    const version = Number(updated.rows[0]?.version);
    if (!version)
      throw new FinanceDomainError('CONFLICT', 'Expense changed before adjustment completed.');
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.expense.adjusted',
      targetType: 'finance.expense',
      targetId: input.expenseId,
      reason,
      beforeDiff: { total: moneyFromUnits(previousTotal) },
      afterDiff: {
        total: moneyFromUnits(adjustedTotal),
        adjustmentId,
        adjustmentType: input.adjustmentType,
        amount,
      },
    });
    await sql`update platform.idempotency_records
      set status='SUCCEEDED',result_entity_type='finance.expense_adjustment',
        result_entity_id=${adjustmentId}::uuid,
        safe_response=${JSON.stringify({ expenseId: input.expenseId, version })}::jsonb,
        completed_at=now()
      where id=${claimResult.id}`.execute(tx);
    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.expense.adjusted',1,'finance.expense',${input.expenseId}::uuid,${version},${JSON.stringify({ expenseId: input.expenseId, adjustmentId, adjustmentType: input.adjustmentType, amount, reason })}::jsonb,now())`.execute(
      tx,
    );
    return { id: adjustmentId, expenseId: input.expenseId, version };
  });
}
type TransferInput = {
  organizationId: string;
  actorId: string;
  sourceAccountId: string;
  destinationAccountId: string;
  amount: string;
  reference?: string;
  idempotencyKey: string;
};
export async function createInternalTransfer(db: Kysely<DatabaseSchema>, input: TransferInput) {
  return db.transaction().execute((tx) => postTransfer(tx, input));
}

export async function reverseInternalTransfer(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    transactionId: string;
    reason: string;
    idempotencyKey: string;
  },
) {
  const reason = input.reason.trim();
  if (reason.length < 4 || reason.length > 500)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Enter a correction reason of 4 to 500 characters.',
    );
  return db.transaction().execute(async (tx) => {
    const original = (
      await sql<{
        source_account_id: string;
        destination_account_id: string;
        amount: string;
        transaction_number: string;
        source_domain: string | null;
      }>`
      select d.source_account_id,d.destination_account_id,d.amount::text,t.transaction_number,t.source_domain
      from finance.internal_transfers d join finance.finance_transactions t on t.organization_id=d.organization_id and t.id=d.finance_transaction_id
      where d.organization_id=${input.organizationId} and t.id=${input.transactionId} for update of d`.execute(
        tx,
      )
    ).rows[0];
    if (!original) throw new FinanceDomainError('NOT_FOUND', 'Transfer was not found.');
    if (original.source_domain === 'finance.transfer_reversal')
      throw new FinanceDomainError('CONFLICT', 'This entry is already a reversal.');
    return postTransfer(
      tx,
      {
        organizationId: input.organizationId,
        actorId: input.actorId,
        sourceAccountId: original.destination_account_id,
        destinationAccountId: original.source_account_id,
        amount: original.amount,
        idempotencyKey: input.idempotencyKey,
        reference: `Reversal of ${original.transaction_number}: ${reason}`,
      },
      input.transactionId,
    );
  });
}

async function postTransfer(tx: Kysely<DatabaseSchema>, input: TransferInput, original?: string) {
  const cleanAmount = input.amount.replace(/,/g, '').trim();
  const cleanReference = input.reference?.trim() || null;
  const amount = positive(cleanAmount, 'Transfer amount');

  if (input.sourceAccountId === input.destinationAccountId)
    throw new FinanceDomainError('VALIDATION_FAILED', 'Transfer accounts must differ.');
  const c = await claim(tx, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    operation: original ? 'finance.transfer.reverse' : 'finance.transfer.create',
    key: input.idempotencyKey,
    body: { ...input, amount: cleanAmount, reference: cleanReference },
  });
  if (!c.created) return replayFinanceTransaction(tx, c.id);
  if (
    original &&
    (
      await sql`select id from finance.finance_transactions where organization_id=${input.organizationId} and source_domain='finance.transfer_reversal' and source_id=${original}`.execute(
        tx,
      )
    ).rows.length
  )
    throw new FinanceDomainError('CONFLICT', 'This transfer already has a reversal.');
  const ids = [input.sourceAccountId, input.destinationAccountId].sort();
  for (const id of ids) await account(tx, input.organizationId, id, true);
  const source = await account(tx, input.organizationId, input.sourceAccountId);
  const dest = await account(tx, input.organizationId, input.destinationAccountId);
  if (
    source.status !== 'ACTIVE' ||
    dest.status !== 'ACTIVE' ||
    source.currency_code !== dest.currency_code
  )
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Transfer accounts must be active and use the same currency.',
    );
  const sourceBalance = await balance(tx, input.organizationId, input.sourceAccountId);
  if (moneyUnits(sourceBalance) < moneyUnits(amount))
    throw new FinanceDomainError(
      'CONFLICT',
      `Source account has insufficient balance (available: ${source.currency_code} ${moneyFromUnits(moneyUnits(sourceBalance))}).`,
    );
  const n = await nextNumber(tx, input.organizationId, 'FIN');
  const tr = await sql<{
    id: string;
  }>`insert into finance.finance_transactions (organization_id,transaction_number,transaction_type,description,created_by,source_domain,source_id) values (${input.organizationId},${n},'INTERNAL_TRANSFER',${cleanReference ?? 'Internal transfer'},${input.actorId}::uuid,${original ? 'finance.transfer_reversal' : null},${original ?? null}::uuid) returning id`.execute(
    tx,
  );
  const tid = tr.rows[0]?.id;
  if (!tid) throw new Error('Transfer transaction failed.');
  await sql`insert into finance.financial_account_entries (organization_id,finance_transaction_id,financial_account_id,amount_delta,currency_code) values (${input.organizationId},${tid}::uuid,${input.sourceAccountId}::uuid,${`-${amount}`}::numeric,${source.currency_code}),(${input.organizationId},${tid}::uuid,${input.destinationAccountId}::uuid,${amount}::numeric,${source.currency_code})`.execute(
    tx,
  );
  await sql`insert into finance.internal_transfers (organization_id,finance_transaction_id,source_account_id,destination_account_id,amount,currency_code,reference,created_by) values (${input.organizationId},${tid}::uuid,${input.sourceAccountId}::uuid,${input.destinationAccountId}::uuid,${amount}::numeric,${source.currency_code},${cleanReference},${input.actorId}::uuid)`.execute(
    tx,
  );
  await appendAuditEvent(tx, {
    organizationId: input.organizationId,
    actorType: 'USER',
    actorId: input.actorId,
    action: original ? 'finance.transfer.reversed' : 'finance.transfer.created',
    ...(original ? { metadata: { originalTransactionId: original }, reason: cleanReference! } : {}),
    targetType: 'finance.internal_transfer',
    targetId: tid,
  });
  await outbox(
    tx,
    input.organizationId,
    original ? 'finance.transfer.reversed' : 'finance.transfer.created',
    tid,
  );
  await completeFinanceTransaction(tx, c.id, tid);
  return { financeTransactionId: tid };
}
export async function createExternalMovement(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    amount: string;
    description: string;
    idempotencyKey: string;
  },
) {
  const value = signed(input.amount);
  const description = input.description.trim();
  if (description.length < 4 || description.length > 1000)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Adjustment explanation must contain 4–1000 characters.',
    );
  return db.transaction().execute(async (tx) => {
    const c = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.cash.adjust',
      key: input.idempotencyKey,
      body: { ...input, amount: value, description },
    });
    if (!c.created) return replayFinanceTransaction(tx, c.id);
    const a = await account(tx, input.organizationId, input.accountId, true);
    if (a.status !== 'ACTIVE')
      throw new FinanceDomainError('VALIDATION_FAILED', 'Financial account is inactive.');
    if (
      moneyUnits(value) < 0n &&
      moneyUnits(await balance(tx, input.organizationId, input.accountId)) < -moneyUnits(value)
    )
      throw new FinanceDomainError('CONFLICT', 'Financial account has insufficient balance.');
    const t = await movement(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      accountId: input.accountId,
      amount: value,
      currency: a.currency_code,
      type: 'EXTERNAL_ADJUSTMENT',
      description,
    });
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.cash.adjusted',
      targetType: 'finance.finance_transaction',
      targetId: t,
    });
    await outbox(tx, input.organizationId, 'finance.cash.adjusted', t);
    await completeFinanceTransaction(tx, c.id, t);
    return { financeTransactionId: t };
  });
}

export async function reverseCashAdjustment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    transactionId: string;
    reason: string;
    idempotencyKey: string;
  },
) {
  const reason = input.reason.trim();
  if (reason.length < 4 || reason.length > 500)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Enter a correction reason of 4 to 500 characters.',
    );

  return db.transaction().execute(async (tx) => {
    const c = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.cash.adjust.reverse',
      key: input.idempotencyKey,
      body: { transactionId: input.transactionId, reason },
    });
    if (!c.created) return replayFinanceTransaction(tx, c.id);
    const { rows } = await sql<{
      account_id: string;
      amount: string;
      number: string;
      currency: string;
    }>`
      select e.financial_account_id as account_id, e.amount_delta::text as amount,
        t.transaction_number as number, e.currency_code as currency
      from finance.finance_transactions t
      join finance.financial_account_entries e
        on e.organization_id=t.organization_id and e.finance_transaction_id=t.id
      where t.organization_id=${input.organizationId} and t.id=${input.transactionId}
        and t.transaction_type='EXTERNAL_ADJUSTMENT' and t.source_domain is null
      for no key update of t
    `.execute(tx);
    const original = rows[0];
    if (!original || rows.length !== 1)
      throw new FinanceDomainError('NOT_FOUND', 'A reversible cash adjustment was not found.');
    const existing = await sql`select id from finance.finance_transactions
      where organization_id=${input.organizationId} and source_domain='finance.adjustment_reversal'
        and source_id=${input.transactionId}`.execute(tx);
    if (existing.rows.length)
      throw new FinanceDomainError('CONFLICT', 'This adjustment already has a reversal.');
    const target = await account(tx, input.organizationId, original.account_id, true);
    if (target.status !== 'ACTIVE')
      throw new FinanceDomainError(
        'CONFLICT',
        'Reactivate this account before reversing its adjustment.',
      );
    const units = -moneyUnits(original.amount);
    if (
      units < 0n &&
      moneyUnits(await balance(tx, input.organizationId, original.account_id)) < -units
    )
      throw new FinanceDomainError(
        'CONFLICT',
        'Financial account has insufficient balance for the reversal.',
      );
    const id = await movement(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      accountId: original.account_id,
      amount: moneyFromUnits(units),
      currency: original.currency,
      type: 'EXTERNAL_ADJUSTMENT',
      description: `Reversal of ${original.number}`,
      sourceDomain: 'finance.adjustment_reversal',
      sourceId: input.transactionId,
    });
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.cash.adjustment_reversed',
      targetType: 'finance.finance_transaction',
      targetId: id,
      reason,
      metadata: { originalTransactionId: input.transactionId },
    });
    await outbox(tx, input.organizationId, 'finance.cash.adjustment_reversed', id);
    await completeFinanceTransaction(tx, c.id, id);
    return { financeTransactionId: id };
  });
}

export interface OutstandingCodSettlementPaymentView {
  readonly paymentId: string;
  readonly paymentNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly deliveryId: string;
  readonly deliveryNumber: string;
  readonly carrierName: string;
  readonly trackingReference: string | null;
  readonly collectedAt: string;
  readonly amount: string;
  readonly settledAmount: string;
  readonly outstandingAmount: string;
  readonly currency: string;
  readonly sourceAccountId: string | null;
  readonly sourceAccountName: string | null;
  readonly canSettle: boolean;
}

export interface FinanceCodSettlementView {
  readonly id: string;
  readonly settlementNumber: string;
  readonly carrierName: string;
  readonly remittanceReference: string;
  readonly currency: string;
  readonly grossAmount: string;
  readonly deductionAmount: string;
  readonly netAmount: string;
  readonly deductionNote: string | null;
  readonly sourceAccountId: string;
  readonly sourceAccountName: string;
  readonly destinationAccountId: string;
  readonly destinationAccountName: string;
  readonly financeTransactionId: string;
  readonly settledAt: string;
  readonly createdBy: string | null;
  readonly allocations: readonly {
    readonly paymentId: string;
    readonly paymentNumber: string;
    readonly orderId: string;
    readonly orderNumber: string;
    readonly deliveryId: string;
    readonly deliveryNumber: string;
    readonly amount: string;
  }[];
}

export { listOutstandingCodSettlementPayments } from './finance/cod-queries.js';

export async function listCodSettlements(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  input: { page?: number; pageSize?: number } = {},
): Promise<{
  readonly items: readonly FinanceCodSettlementView[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}> {
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;
  const [settlements, total] = await Promise.all([
    sql<{
      id: string;
      settlement_number: string;
      carrier_name: string;
      remittance_reference: string;
      currency_code: string;
      gross_amount: string;
      deduction_amount: string;
      net_amount: string;
      deduction_note: string | null;
      source_account_id: string;
      source_account_name: string;
      destination_account_id: string;
      destination_account_name: string;
      finance_transaction_id: string;
      settled_at: string;
      created_by: string | null;
    }>`select settlement.id,settlement.settlement_number,settlement.carrier_name,settlement.remittance_reference,
      settlement.currency_code,settlement.gross_amount::text,settlement.deduction_amount::text,settlement.net_amount::text,
      settlement.deduction_note,settlement.source_account_id,source_account.name as source_account_name,
      settlement.destination_account_id,destination_account.name as destination_account_name,
      settlement.finance_transaction_id,settlement.settled_at::text,settlement.created_by::text
      from finance.cod_settlements settlement
      join finance.financial_accounts source_account on source_account.id=settlement.source_account_id
      join finance.financial_accounts destination_account on destination_account.id=settlement.destination_account_id
      where settlement.organization_id=${organizationId}
      order by settlement.settled_at desc,settlement.id desc limit ${pageSize} offset ${offset}`.execute(
      db,
    ),
    sql<{
      total: string;
    }>`select count(*)::text as total from finance.cod_settlements where organization_id=${organizationId}`.execute(
      db,
    ),
  ]);
  const settlementIds = settlements.rows.map((row) => row.id);
  const allocations = settlementIds.length
    ? await sql<{
        settlement_id: string;
        payment_id: string;
        payment_number: string;
        order_id: string;
        order_number: string;
        delivery_id: string;
        delivery_number: string;
        amount: string;
      }>`select allocation.settlement_id,allocation.payment_id,payment.payment_number,
        payment_allocation.order_id,payment_allocation.order_number_snapshot as order_number,
        delivery.id as delivery_id,delivery.delivery_number,allocation.amount::text
        from finance.cod_settlement_allocations allocation
        join payments.payments payment on payment.id=allocation.payment_id
        join payments.payment_allocations payment_allocation on payment_allocation.organization_id=allocation.organization_id and payment_allocation.payment_id=allocation.payment_id
        join delivery.deliveries delivery on delivery.organization_id=payment.organization_id and delivery.id=payment.source_delivery_id
      join delivery.delivery_methods delivery_method on delivery_method.organization_id=delivery.organization_id and delivery_method.id=delivery.delivery_method_id and delivery_method.code<>'CUSTOMER_PICKUP'
        where allocation.organization_id=${organizationId} and allocation.settlement_id in (${sql.join(settlementIds.map((id) => sql`${id}::uuid`))})
        order by allocation.created_at,allocation.id`.execute(db)
    : { rows: [] as const };
  return {
    items: settlements.rows.map((row) => ({
      id: row.id,
      settlementNumber: row.settlement_number,
      carrierName: row.carrier_name,
      remittanceReference: row.remittance_reference,
      currency: row.currency_code,
      grossAmount: row.gross_amount,
      deductionAmount: row.deduction_amount,
      netAmount: row.net_amount,
      deductionNote: row.deduction_note,
      sourceAccountId: row.source_account_id,
      sourceAccountName: row.source_account_name,
      destinationAccountId: row.destination_account_id,
      destinationAccountName: row.destination_account_name,
      financeTransactionId: row.finance_transaction_id,
      settledAt: row.settled_at,
      createdBy: row.created_by,
      allocations: allocations.rows
        .filter((allocation) => allocation.settlement_id === row.id)
        .map((allocation) => ({
          paymentId: allocation.payment_id,
          paymentNumber: allocation.payment_number,
          orderId: allocation.order_id,
          orderNumber: allocation.order_number,
          deliveryId: allocation.delivery_id,
          deliveryNumber: allocation.delivery_number,
          amount: allocation.amount,
        })),
    })),
    pagination: {
      page,
      pageSize,
      totalItems: Number(total.rows[0]?.total ?? 0),
      totalPages: Math.ceil(Number(total.rows[0]?.total ?? 0) / pageSize),
    },
  };
}

export async function createCodSettlement(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    destinationAccountId: string;
    remittanceReference: string;
    deductionAmount?: string;
    deductionNote?: string;
    settledAt?: string;
    allocations: readonly { paymentId: string; amount: string }[];
    idempotencyKey: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const claimResult = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.cod-settlement.create',
      key: input.idempotencyKey,
      body: input,
    });
    if (!claimResult.created) {
      const replay = await sql<{ id: string; finance_transaction_id: string }>`
        select settlement.id,settlement.finance_transaction_id
        from platform.idempotency_records record
        join finance.cod_settlements settlement on settlement.organization_id=record.organization_id and settlement.id=record.result_entity_id
        where record.id=${claimResult.id} and record.status='SUCCEEDED'
      `.execute(tx);
      if (replay.rows[0])
        return {
          id: replay.rows[0].id,
          financeTransactionId: replay.rows[0].finance_transaction_id,
        };
      throw new FinanceDomainError('CONFLICT', 'COD settlement is already being processed.');
    }
    if (!input.allocations.length || input.allocations.length > 5000)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A COD settlement must allocate between 1 and 5000 Payments.',
      );
    const paymentIds = input.allocations.map((allocation) => allocation.paymentId);
    if (new Set(paymentIds).size !== paymentIds.length)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Each Payment can appear only once in a COD settlement.',
      );
    const requested = new Map(
      input.allocations.map((allocation) => [
        allocation.paymentId,
        positive(allocation.amount, 'Settlement allocation'),
      ]),
    );
    const reference = input.remittanceReference.trim();
    if (!reference)
      throw new FinanceDomainError('VALIDATION_FAILED', 'Remittance reference is required.');
    const normalizedReference = reference.replace(/\s+/g, ' ').toLocaleUpperCase();
    const deduction = nonNegative(input.deductionAmount ?? '0', 'Deduction');
    const deductionNote = input.deductionNote?.trim() || undefined;
    if (moneyUnits(deduction) > 0n && !deductionNote)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A deduction note is required when the courier deducts an amount.',
      );
    const settledAt = input.settledAt?.trim() || new Date().toISOString();
    if (Number.isNaN(new Date(settledAt).valueOf()))
      throw new FinanceDomainError('VALIDATION_FAILED', 'Settlement time is invalid.');

    // Wait for preceding allocations before taking the snapshot used for sums.
    await sql`select id from payments.payments
      where organization_id=${input.organizationId}
        and id in (${sql.join(paymentIds.map((id) => sql`${id}::uuid`))})
      order by id for update`.execute(tx);
    const payments = await sql<{
      id: string;
      payment_number: string;
      amount: string;
      currency_code: string;
      carrier_name: string | null;
      source_account_id: string | null;
      settled_amount: string;
    }>`select payment.id,payment.payment_number,payment.amount::text,payment.currency_code,
      delivery.manual_carrier_name as carrier_name,posting.account_id as source_account_id,
      coalesce(settled.amount,0)::numeric(20,4)::text as settled_amount
      from payments.payments payment
      join payments.payment_methods method on method.id=payment.payment_method_id and method.code='COD'
      join delivery.deliveries delivery on delivery.organization_id=payment.organization_id and delivery.id=payment.source_delivery_id
      join delivery.delivery_methods delivery_method on delivery_method.organization_id=delivery.organization_id and delivery_method.id=delivery.delivery_method_id and delivery_method.code<>'CUSTOMER_PICKUP'
      left join lateral (
        select entry.financial_account_id as account_id
        from finance.finance_transactions transaction
        join finance.financial_account_entries entry on entry.organization_id=transaction.organization_id and entry.finance_transaction_id=transaction.id
        where transaction.organization_id=payment.organization_id
          and transaction.transaction_type='PAYMENT_SOURCE_POSTING'
          and transaction.source_domain='payments.payment' and transaction.source_id=payment.id
        limit 1
      ) posting on true
      left join lateral (
        select sum(allocation.amount) as amount from finance.cod_settlement_allocations allocation
        where allocation.organization_id=payment.organization_id and allocation.payment_id=payment.id
      ) settled on true
      where payment.organization_id=${input.organizationId} and payment.status='CONFIRMED'
        and payment.id in (${sql.join(paymentIds.map((id) => sql`${id}::uuid`))})
      order by payment.id for update of payment`.execute(tx);
    if (payments.rows.length !== paymentIds.length)
      throw new FinanceDomainError(
        'NOT_FOUND',
        'One or more confirmed COD Payments were not found.',
      );
    const sourceAccountId = payments.rows[0]?.source_account_id;
    if (!sourceAccountId || payments.rows.some((payment) => !payment.source_account_id))
      throw new FinanceDomainError(
        'CONFLICT',
        'Every COD Payment must be posted to a courier holding account before settlement.',
      );
    if (payments.rows.some((payment) => payment.source_account_id !== sourceAccountId))
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A settlement can only combine Payments posted to the same courier holding account.',
      );
    const currency = payments.rows[0]!.currency_code;
    if (payments.rows.some((payment) => payment.currency_code !== currency))
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A COD settlement cannot combine currencies.',
      );
    const carrierName = payments.rows[0]!.carrier_name?.trim() ?? '';
    if (
      !carrierName ||
      payments.rows.some(
        (payment) =>
          payment.carrier_name?.trim().toLocaleLowerCase() !== carrierName.toLocaleLowerCase(),
      )
    )
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'A COD settlement can only combine Payments from the same identified courier.',
      );
    let grossUnits = 0n;
    for (const payment of payments.rows) {
      const amount = requested.get(payment.id);
      if (!amount) throw new Error('Settlement allocation lookup failed.');
      const outstanding = moneyUnits(payment.amount) - moneyUnits(payment.settled_amount);
      if (moneyUnits(amount) > outstanding)
        throw new FinanceDomainError(
          'CONFLICT',
          `Allocation for ${payment.payment_number} exceeds its outstanding courier-held amount of ${moneyFromUnits(outstanding)} ${currency}.`,
        );
      grossUnits += moneyUnits(amount);
    }
    const deductionUnits = moneyUnits(deduction);
    if (deductionUnits >= grossUnits)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Deduction must be lower than the gross remittance amount.',
      );
    const gross = moneyFromUnits(grossUnits);
    const net = moneyFromUnits(grossUnits - deductionUnits);
    if (sourceAccountId === input.destinationAccountId)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Courier holding and receiving accounts must differ.',
      );
    const accountIds = [sourceAccountId, input.destinationAccountId].sort();
    const lockedAccounts = new Map<string, Awaited<ReturnType<typeof account>>>();
    for (const accountId of accountIds)
      lockedAccounts.set(accountId, await account(tx, input.organizationId, accountId, true));
    const source = lockedAccounts.get(sourceAccountId)!;
    const destination = lockedAccounts.get(input.destinationAccountId)!;
    if (
      source.status !== 'ACTIVE' ||
      destination.status !== 'ACTIVE' ||
      source.currency_code !== currency ||
      destination.currency_code !== currency
    )
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Settlement accounts must be active and match the COD currency.',
      );
    if (moneyUnits(await balance(tx, input.organizationId, sourceAccountId)) < grossUnits)
      throw new FinanceDomainError(
        'CONFLICT',
        'Courier holding account has insufficient balance for this settlement.',
      );

    const settlementId = crypto.randomUUID();
    const transactionNumber = await nextNumber(tx, input.organizationId, 'FIN');
    const settlementNumber = await nextNumber(tx, input.organizationId, 'CODS', 'cod_settlements');
    const transaction = await sql<{ id: string }>`insert into finance.finance_transactions
      (organization_id,transaction_number,transaction_type,occurred_at,description,source_domain,source_id,created_by)
      values (${input.organizationId},${transactionNumber},'COD_SETTLEMENT',${settledAt}::timestamptz,${`Courier COD settlement ${reference}`},'finance.cod_settlement',${settlementId}::uuid,${input.actorId ?? null}::uuid)
      returning id`.execute(tx);
    const financeTransactionId = transaction.rows[0]?.id;
    if (!financeTransactionId) throw new Error('COD settlement transaction was not created.');
    await sql`insert into finance.financial_account_entries
      (organization_id,finance_transaction_id,financial_account_id,amount_delta,currency_code)
      values (${input.organizationId},${financeTransactionId}::uuid,${sourceAccountId}::uuid,${`-${gross}`}::numeric,${currency}),
        (${input.organizationId},${financeTransactionId}::uuid,${input.destinationAccountId}::uuid,${net}::numeric,${currency})`.execute(
      tx,
    );
    try {
      await sql`insert into finance.cod_settlements
        (id,organization_id,settlement_number,finance_transaction_id,source_account_id,destination_account_id,carrier_name,remittance_reference,normalized_remittance_reference,currency_code,gross_amount,deduction_amount,net_amount,deduction_note,settled_at,created_by)
        values (${settlementId}::uuid,${input.organizationId},${settlementNumber},${financeTransactionId}::uuid,${sourceAccountId}::uuid,${input.destinationAccountId}::uuid,${carrierName},${reference},${normalizedReference},${currency},${gross}::numeric,${deduction}::numeric,${net}::numeric,${deductionNote ?? null},${settledAt}::timestamptz,${input.actorId ?? null}::uuid)`.execute(
        tx,
      );
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new FinanceDomainError(
          'CONFLICT',
          'This courier remittance reference has already been recorded.',
        );
      throw error;
    }
    const allocationRows = Array.from(requested, ([paymentId, amount]) => ({ paymentId, amount }));
    await sql`insert into finance.cod_settlement_allocations
      (organization_id,settlement_id,payment_id,amount)
      select ${input.organizationId}::uuid, ${settlementId}::uuid, allocation."paymentId", allocation.amount
      from jsonb_to_recordset(${JSON.stringify(allocationRows)}::jsonb) as allocation("paymentId" uuid, amount numeric)`.execute(
      tx,
    );
    await sql`update platform.idempotency_records set status='SUCCEEDED',result_entity_type='finance.cod_settlement',result_entity_id=${settlementId}::uuid,safe_response=${JSON.stringify({ settlementId, financeTransactionId })}::jsonb,completed_at=now() where id=${claimResult.id}`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.cod_settlement.created',
      targetType: 'finance.cod_settlement',
      targetId: settlementId,
      metadata: {
        carrierName,
        remittanceReference: reference,
        grossAmount: gross,
        deductionAmount: deduction,
        netAmount: net,
        allocationCount: input.allocations.length,
      },
    });
    await sql`insert into platform.outbox_events
      (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'finance.cod_settlement.created',1,'finance.cod_settlement',${settlementId}::uuid,1,${JSON.stringify({ settlementId, financeTransactionId, carrierName, grossAmount: gross, deductionAmount: deduction, netAmount: net })}::jsonb,now())`.execute(
      tx,
    );
    return { id: settlementId, financeTransactionId };
  });
}

/** Payments calls this inside receipt verification; it must never open another transaction. */
export async function postVerifiedReceiptInTransaction(
  tx: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    paymentId: string;
    accountId: string;
    amount: string;
    currency: string;
  },
) {
  const destination = await account(tx, input.organizationId, input.accountId, true);
  if (destination.status !== 'ACTIVE' || destination.currency_code !== input.currency)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Receipt account must be active and match the currency.',
    );
  const id = await movement(tx, {
    ...input,
    type: 'PAYMENT_SOURCE_POSTING',
    description: 'Independently verified manual receipt',
    sourceDomain: 'payments.payment',
    sourceId: input.paymentId,
  });
  await outbox(tx, input.organizationId, 'finance.payment.posted', id);
  return id;
}

export async function postVerifiedRefundInTransaction(
  tx: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    refundId: string;
    accountId: string;
    amount: string;
    currency: string;
  },
) {
  const source = await account(tx, input.organizationId, input.accountId, true);
  if (
    source.status !== 'ACTIVE' ||
    source.currency_code !== input.currency ||
    moneyUnits(await balance(tx, input.organizationId, input.accountId)) < moneyUnits(input.amount)
  )
    throw new FinanceDomainError(
      'CONFLICT',
      'The original refund account must be active, currency-compatible and sufficiently funded.',
    );
  const id = await movement(tx, {
    ...input,
    amount: `-${input.amount}`,
    type: 'REFUND_SOURCE_POSTING',
    description: 'Verified original-source manual refund',
    sourceDomain: 'payments.refund',
    sourceId: input.refundId,
  });
  await outbox(tx, input.organizationId, 'finance.refund.posted', id);
  return id;
}

export async function reverseVerifiedReceiptInTransaction(
  tx: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    paymentId: string;
    accountId: string;
    amount: string;
    currency: string;
  },
) {
  await account(tx, input.organizationId, input.accountId, true);
  const id = await movement(tx, {
    ...input,
    amount: `-${input.amount}`,
    type: 'EXTERNAL_ADJUSTMENT',
    description: 'Independently evidenced receipt reversal',
    sourceDomain: 'payments.receipt_reversal',
    sourceId: input.paymentId,
  });
  await outbox(tx, input.organizationId, 'finance.payment.reversed', id);
  return id;
}

async function replaySourcePosting(
  tx: Kysely<DatabaseSchema>,
  record: { id: string; status: string },
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    source: 'payment' | 'refund';
    sourceId: string;
  },
) {
  if (record.status === 'SUCCEEDED') return replayFinanceTransaction(tx, record.id);
  // Older posting commands persisted the source movement but left the claim in progress.
  const transactionType =
    input.source === 'payment' ? 'PAYMENT_SOURCE_POSTING' : 'REFUND_SOURCE_POSTING';
  const previous = await sql<{ id: string }>`
    select posting.id
    from finance.finance_transactions posting
    join finance.financial_account_entries entry
      on entry.organization_id = posting.organization_id and entry.finance_transaction_id = posting.id
    where posting.organization_id = ${input.organizationId}
      and posting.source_domain = ${'payments.' + input.source}
      and posting.source_id = ${input.sourceId}
      and posting.transaction_type = ${transactionType}
      and posting.created_by is not distinct from ${input.actorId}::uuid
      and entry.financial_account_id = ${input.accountId}
  `.execute(tx);
  const transactionId = previous.rows[0]?.id;
  if (!transactionId) return replayFinanceTransaction(tx, record.id);
  await completeFinanceTransaction(tx, record.id, transactionId);
  return { financeTransactionId: transactionId };
}

/**
 * Transaction-composable source posting helper so workflows like walk-in pickup
 * handover can record confirmed cash straight into an active Cash/Register account.
 */
export async function postPaymentToFinancialAccountInTransaction(
  tx: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    paymentId: string;
    accountId: string;
    description?: string;
  },
): Promise<{ financeTransactionId: string }> {
  const p = await sql<{
    amount: string;
    currency_code: string;
  }>`select amount::text,currency_code from payments.payments where organization_id=${input.organizationId} and id=${input.paymentId} and status='CONFIRMED'`.execute(
    tx,
  );
  if (!p.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Confirmed Payment was not found.');
  const a = await account(tx, input.organizationId, input.accountId, true);
  if (a.status !== 'ACTIVE' || a.currency_code !== p.rows[0].currency_code)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Account must be active and match the Payment currency.',
    );
  const t = await movement(tx, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    accountId: input.accountId,
    amount: p.rows[0].amount,
    currency: a.currency_code,
    type: 'PAYMENT_SOURCE_POSTING',
    description: input.description ?? 'Payment source posting',
    sourceDomain: 'payments.payment',
    sourceId: input.paymentId,
  });
  await outbox(tx, input.organizationId, 'finance.payment.posted', t);
  return { financeTransactionId: t };
}

export async function postPaymentToFinancialAccount(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    paymentId: string;
    accountId: string;
    idempotencyKey: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const c = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.payment.post',
      key: input.idempotencyKey,
      body: input,
    });
    if (!c.created)
      return replaySourcePosting(tx, c, {
        ...input,
        source: 'payment',
        sourceId: input.paymentId,
      });
    const p = await sql<{
      amount: string;
      currency_code: string;
    }>`select amount::text,currency_code from payments.payments where organization_id=${input.organizationId} and id=${input.paymentId} and status='CONFIRMED'`.execute(
      tx,
    );
    if (!p.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Confirmed Payment was not found.');
    const a = await account(tx, input.organizationId, input.accountId, true);
    if (a.status !== 'ACTIVE' || a.currency_code !== p.rows[0].currency_code)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Account must be active and match the Payment currency.',
      );
    try {
      const t = await movement(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        accountId: input.accountId,
        amount: p.rows[0].amount,
        currency: a.currency_code,
        type: 'PAYMENT_SOURCE_POSTING',
        description: 'Payment source posting',
        sourceDomain: 'payments.payment',
        sourceId: input.paymentId,
      });
      await outbox(tx, input.organizationId, 'finance.payment.posted', t);
      await completeFinanceTransaction(tx, c.id, t);
      return { financeTransactionId: t };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new FinanceDomainError('CONFLICT', 'Payment already has a Finance source posting.');
      throw error;
    }
  });
}
export async function postRefundToFinancialAccount(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    refundId: string;
    accountId: string;
    idempotencyKey: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const c = await claim(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'finance.refund.post',
      key: input.idempotencyKey,
      body: input,
    });
    if (!c.created)
      return replaySourcePosting(tx, c, {
        ...input,
        source: 'refund',
        sourceId: input.refundId,
      });
    const r = await sql<{
      amount: string;
      currency_code: string;
    }>`select amount::text,currency_code from payments.refunds where organization_id=${input.organizationId} and id=${input.refundId} and status='COMPLETED'`.execute(
      tx,
    );
    if (!r.rows[0]) throw new FinanceDomainError('NOT_FOUND', 'Completed Refund was not found.');
    const a = await account(tx, input.organizationId, input.accountId, true);
    if (a.status !== 'ACTIVE' || a.currency_code !== r.rows[0].currency_code)
      throw new FinanceDomainError(
        'VALIDATION_FAILED',
        'Account must be active and match the Refund currency.',
      );
    if (
      moneyUnits(await balance(tx, input.organizationId, input.accountId)) <
      moneyUnits(r.rows[0].amount)
    )
      throw new FinanceDomainError('CONFLICT', 'Financial account has insufficient balance.');
    try {
      const t = await movement(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        accountId: input.accountId,
        amount: `-${r.rows[0].amount}`,
        currency: a.currency_code,
        type: 'REFUND_SOURCE_POSTING',
        description: 'Refund source posting',
        sourceDomain: 'payments.refund',
        sourceId: input.refundId,
      });
      await outbox(tx, input.organizationId, 'finance.refund.posted', t);
      await completeFinanceTransaction(tx, c.id, t);
      return { financeTransactionId: t };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new FinanceDomainError('CONFLICT', 'Refund already has a Finance source posting.');
      throw error;
    }
  });
}
import { historicalClosingBalance } from './finance/statement-period.js';
export { exportAccountStatement } from './finance/statement-export.js';
export async function reconcileFinancialAccount(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    accountId: string;
    observedBalance: string;
    statementDate?: string;
    idempotencyKey?: string;
  },
) {
  const observed = input.observedBalance.replace(/,/g, '').trim();
  if (!observed) {
    throw new FinanceDomainError('VALIDATION_FAILED', 'Observed balance is required.');
  }
  if (!signedMoney.test(observed))
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Observed balance must be a valid numeric amount with up to 4 decimal places.',
    );

  return db.transaction().execute(async (tx) => {
    type Result = {
      id: string;
      ledgerBalance: string;
      difference: string;
      status: 'OPEN' | 'CLOSED';
    };
    const identity = input.idempotencyKey
      ? await claim(tx, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          operation: 'finance.reconciliation.create',
          key: input.idempotencyKey,
          body: {
            accountId: input.accountId,
            observed,
            statementDate: input.statementDate ?? null,
          },
        })
      : null;
    if (identity && !identity.created) {
      const {
        rows: [previous],
      } = await sql<{ result: Result | null }>`
        select safe_response as result from platform.idempotency_records
        where id=${identity.id} and status='SUCCEEDED'
        and result_entity_type='finance.reconciliation_session'
      `.execute(tx);
      if (!previous?.result)
        throw new FinanceDomainError(
          'CONFLICT',
          'The prior comparison has no recoverable result. Review the account history.',
        );
      return previous.result;
    }
    const a = await account(tx, input.organizationId, input.accountId, true);
    const closing =
      input.statementDate === undefined
        ? null
        : await historicalClosingBalance(tx, input.organizationId, a.id, input.statementDate);
    const ledger = closing?.balance ?? (await balance(tx, input.organizationId, input.accountId));
    const diff = moneyFromUnits(moneyUnits(observed) - moneyUnits(ledger));
    const status = moneyUnits(diff) === 0n ? 'CLOSED' : 'OPEN';
    const r = await sql<{
      id: string;
    }>`insert into finance.reconciliation_sessions (organization_id,financial_account_id,observed_balance,ledger_balance,difference_amount,status,created_by,statement_date,cutoff_exclusive) values (${input.organizationId},${a.id}::uuid,${observed}::numeric,${ledger}::numeric,${diff}::numeric,${status},${input.actorId}::uuid,${input.statementDate ?? null}::date,${closing?.cutoff ?? null}::timestamptz) returning id`.execute(
      tx,
    );
    const id = r.rows[0]?.id;
    if (!id) throw new Error('Reconciliation was not created.');
    if (moneyUnits(diff) !== 0n)
      await sql`insert into finance.reconciliation_issues (organization_id,reconciliation_session_id,issue_code,description,amount_delta) values (${input.organizationId},${id}::uuid,'LEDGER_DIFFERENCE','Observed balance differs from immutable ledger.',${diff}::numeric)`.execute(
        tx,
      );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.reconciliation.created',
      targetType: 'finance.reconciliation_session',
      targetId: id,
      metadata: {
        accountId: a.id,
        statementDate: input.statementDate ?? null,
        cutoffExclusive: closing?.cutoff ?? null,
        observedBalance: observed,
        ledgerBalance: ledger,
        difference: diff,
      },
    });
    await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values (${input.organizationId},'finance.reconciliation.created',1,'finance.reconciliation_session',${id}::uuid,1,${JSON.stringify({ reconciliationId: id, accountId: a.id, status })}::jsonb,now())`.execute(
      tx,
    );
    const result: Result = { id, ledgerBalance: ledger, difference: diff, status };
    if (identity)
      await sql`update platform.idempotency_records set
      status='SUCCEEDED',result_entity_type='finance.reconciliation_session',
      result_entity_id=${id},safe_response=${JSON.stringify(result)}::jsonb,completed_at=now()
      where id=${identity.id}`.execute(tx);
    return result;
  });
}

export type ReconciliationResolutionCode = 'EXPLAINED_DIFFERENCE' | 'EXTERNAL_BALANCE_CORRECTED';

export async function resolveReconciliation(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    reconciliationId: string;
    resolutionCode: ReconciliationResolutionCode;
    note: string;
  },
) {
  const note = input.note.trim();
  if (note.length < 4 || note.length > 1000)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Resolution note must contain 4–1000 characters.',
    );
  if (!['EXPLAINED_DIFFERENCE', 'EXTERNAL_BALANCE_CORRECTED'].includes(input.resolutionCode))
    throw new FinanceDomainError('VALIDATION_FAILED', 'Resolution code is not supported.');

  return db.transaction().execute(async (tx) => {
    const result = await sql<{
      id: string;
      financial_account_id: string;
      difference_amount: string;
      status: string;
    }>`select id,financial_account_id,difference_amount::text,status from finance.reconciliation_sessions where organization_id=${input.organizationId} and id=${input.reconciliationId} for update`.execute(
      tx,
    );
    const session = result.rows[0];
    if (!session) throw new FinanceDomainError('NOT_FOUND', 'Reconciliation was not found.');
    if (session.status !== 'OPEN')
      throw new FinanceDomainError('CONFLICT', 'Reconciliation is already closed.');
    if (moneyUnits(session.difference_amount) === 0n)
      throw new FinanceDomainError('CONFLICT', 'A matched reconciliation needs no resolution.');

    await sql`update finance.reconciliation_issues set status='RESOLVED' where organization_id=${input.organizationId} and reconciliation_session_id=${session.id}::uuid and status='OPEN'`.execute(
      tx,
    );
    await sql`update finance.reconciliation_sessions set status='CLOSED' where organization_id=${input.organizationId} and id=${session.id}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.reconciliation.resolved',
      targetType: 'finance.reconciliation_session',
      targetId: session.id,
      reason: note,
      beforeDiff: { status: 'OPEN' },
      afterDiff: { status: 'CLOSED' },
      metadata: {
        accountId: session.financial_account_id,
        difference: session.difference_amount,
        resolutionCode: input.resolutionCode,
      },
    });
    await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values (${input.organizationId},'finance.reconciliation.resolved',1,'finance.reconciliation_session',${session.id}::uuid,2,${JSON.stringify({ reconciliationId: session.id, accountId: session.financial_account_id, resolutionCode: input.resolutionCode })}::jsonb,now())`.execute(
      tx,
    );
    return { id: session.id, status: 'CLOSED' as const };
  });
}

export async function reopenReconciliation(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    reconciliationId: string;
    note: string;
  },
) {
  const note = input.note.trim();
  if (note.length < 4 || note.length > 1000)
    throw new FinanceDomainError(
      'VALIDATION_FAILED',
      'Reopen note must contain 4–1000 characters.',
    );

  return db.transaction().execute(async (tx) => {
    const result = await sql<{
      id: string;
      financial_account_id: string;
      difference_amount: string;
      status: string;
    }>`select id,financial_account_id,difference_amount::text,status from finance.reconciliation_sessions where organization_id=${input.organizationId} and id=${input.reconciliationId} for update`.execute(
      tx,
    );
    const session = result.rows[0];
    if (!session) throw new FinanceDomainError('NOT_FOUND', 'Reconciliation was not found.');
    if (session.status !== 'CLOSED')
      throw new FinanceDomainError('CONFLICT', 'Reconciliation is already open.');
    if (moneyUnits(session.difference_amount) === 0n)
      throw new FinanceDomainError('CONFLICT', 'A matched reconciliation cannot be reopened.');

    await sql`update finance.reconciliation_issues set status='OPEN' where organization_id=${input.organizationId} and reconciliation_session_id=${session.id}::uuid and status='RESOLVED'`.execute(
      tx,
    );
    await sql`update finance.reconciliation_sessions set status='OPEN' where organization_id=${input.organizationId} and id=${session.id}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'finance.reconciliation.reopened',
      targetType: 'finance.reconciliation_session',
      targetId: session.id,
      reason: note,
      beforeDiff: { status: 'CLOSED' },
      afterDiff: { status: 'OPEN' },
      metadata: {
        accountId: session.financial_account_id,
        difference: session.difference_amount,
      },
    });
    await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values (${input.organizationId},'finance.reconciliation.reopened',1,'finance.reconciliation_session',${session.id}::uuid,3,${JSON.stringify({ reconciliationId: session.id, accountId: session.financial_account_id })}::jsonb,now())`.execute(
      tx,
    );
    return { id: session.id, status: 'OPEN' as const };
  });
}
export { listReconciliations } from './finance/reconciliation-queries.js';

export async function verifyFinanceIntegrity(db: Kysely<DatabaseSchema>, organizationId: string) {
  const findings: string[] = [];
  if (!(await getFinanceSafetyStatus(db, organizationId)).databaseGuards.enforced)
    findings.push('FINANCIAL_GUARDS_MISSING');
  const badCurrency =
    await sql`select 1 from finance.financial_account_entries e join finance.financial_accounts a on a.id=e.financial_account_id where e.organization_id=${organizationId} and e.currency_code<>a.currency_code limit 1`.execute(
      db,
    );
  if (badCurrency.rows[0]) findings.push('ACCOUNT_ENTRY_CURRENCY_MISMATCH');
  const badTransfer =
    await sql`select t.id from finance.internal_transfers t left join finance.financial_account_entries e on e.finance_transaction_id=t.finance_transaction_id and e.organization_id=t.organization_id where t.organization_id=${organizationId} group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_delta),0)<>0
      or count(*) filter(where e.financial_account_id=t.source_account_id and e.amount_delta=-t.amount and e.currency_code=t.currency_code)<>1
      or count(*) filter(where e.financial_account_id=t.destination_account_id and e.amount_delta=t.amount and e.currency_code=t.currency_code)<>1 limit 1`.execute(
      db,
    );
  if (badTransfer.rows[0]) findings.push('TRANSFER_ENTRY_MISMATCH');
  const incomplete = await sql`select t.id from finance.finance_transactions t
    left join finance.financial_account_entries e on e.organization_id=t.organization_id and e.finance_transaction_id=t.id
    where t.organization_id=${organizationId} group by t.id
    having (t.transaction_type in ('OWNER_FUNDED_EXPENSE','CUSTOMER_BALANCE_WAIVER','CUSTOMER_BALANCE_WAIVER_REVERSAL') and count(e.id)<>0)
      or (t.transaction_type='CAPITAL_REVERSAL' and count(e.id)>1)
      or (t.transaction_type in ('INTERNAL_TRANSFER','COD_SETTLEMENT') and count(e.id)<>2)
      or (t.transaction_type not in ('OWNER_FUNDED_EXPENSE','CAPITAL_REVERSAL','INTERNAL_TRANSFER','COD_SETTLEMENT','CUSTOMER_BALANCE_WAIVER','CUSTOMER_BALANCE_WAIVER_REVERSAL') and count(e.id)<>1)
      or (t.transaction_type='INTERNAL_TRANSFER' and not exists(select 1 from finance.internal_transfers d where d.organization_id=t.organization_id and d.finance_transaction_id=t.id))
      or (t.transaction_type='COD_SETTLEMENT' and not exists(select 1 from finance.cod_settlements d where d.organization_id=t.organization_id and d.finance_transaction_id=t.id))
    limit 1`.execute(db);
  if (incomplete.rows[0]) findings.push('FINANCIAL_TRANSACTION_INCOMPLETE');
  const overpaid =
    await sql`select e.id from finance.expenses e where e.organization_id=${organizationId} and coalesce((select sum(amount) from finance.expense_payments where expense_id=e.id),0)>e.amount+coalesce((select sum(amount) from finance.expense_adjustments where expense_id=e.id),0) limit 1`.execute(
      db,
    );
  if (overpaid.rows[0]) findings.push('EXPENSE_OVERPAID');
  const invalidCodSettlement = await sql`
    select settlement.id
    from finance.cod_settlements settlement
    left join finance.financial_account_entries source_entry
      on source_entry.organization_id=settlement.organization_id
      and source_entry.finance_transaction_id=settlement.finance_transaction_id
      and source_entry.financial_account_id=settlement.source_account_id
    left join finance.financial_account_entries destination_entry
      on destination_entry.organization_id=settlement.organization_id
      and destination_entry.finance_transaction_id=settlement.finance_transaction_id
      and destination_entry.financial_account_id=settlement.destination_account_id
    where settlement.organization_id=${organizationId}
    group by settlement.id
    having count(source_entry.id)<>1 or count(destination_entry.id)<>1
      or coalesce(max(source_entry.amount_delta),0)<>-settlement.gross_amount
      or coalesce(max(destination_entry.amount_delta),0)<>settlement.net_amount
      or coalesce((select sum(allocation.amount) from finance.cod_settlement_allocations allocation where allocation.organization_id=settlement.organization_id and allocation.settlement_id=settlement.id),0)<>settlement.gross_amount
    limit 1
  `.execute(db);
  if (invalidCodSettlement.rows[0]) findings.push('COD_SETTLEMENT_ENTRY_MISMATCH');
  const overSettledCod = await sql`
    select payment.id from payments.payments payment
    join payments.payment_methods method on method.id=payment.payment_method_id and method.code='COD'
    where payment.organization_id=${organizationId}
      and coalesce((select sum(allocation.amount) from finance.cod_settlement_allocations allocation where allocation.organization_id=payment.organization_id and allocation.payment_id=payment.id),0)>payment.amount
    limit 1
  `.execute(db);
  if (overSettledCod.rows[0]) findings.push('COD_PAYMENT_OVER_SETTLED');
  return findings;
}
export * from './finance/bank-statements.js';
export { listAccountDirectory, searchAccountOptions } from './finance/account-directory.js';
export { listTreasuryReceipts } from './finance/treasury-receipts.js';
export * from './finance/accounting.js';
export * from './finance/pending-admin-command.js';
