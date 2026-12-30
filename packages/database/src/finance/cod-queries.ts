import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import type { OutstandingCodSettlementPaymentView } from '../finance.js';

export async function listOutstandingCodSettlementPayments(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  input: { page?: number; pageSize?: number } = {},
) {
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 25)));
  type OutstandingRow = {
    payment_id: string;
    payment_number: string;
    order_id: string;
    order_number: string;
    delivery_id: string;
    delivery_number: string;
    carrier_name: string | null;
    tracking_reference: string | null;
    collected_at: string;
    amount: string;
    settled_amount: string;
    outstanding_amount: string;
    currency_code: string;
    source_account_id: string | null;
    source_account_name: string | null;
    source_account_status: string | null;
  };
  const source = sql`
    select payment.id as payment_id,payment.payment_number,allocation.order_id,allocation.order_number_snapshot as order_number,
      delivery.id as delivery_id,delivery.delivery_number,delivery.manual_carrier_name as carrier_name,
      delivery.tracking_reference,payment.confirmed_at::text as collected_at,payment.amount::text,
      coalesce(settled.amount,0)::numeric(20,4)::text as settled_amount,
      greatest(payment.amount-coalesce(settled.amount,0),0)::numeric(20,4)::text as outstanding_amount,
      payment.currency_code,posting.account_id as source_account_id,posting.account_name as source_account_name,
      posting.account_status as source_account_status
    from payments.payments payment
    join payments.payment_methods method on method.id=payment.payment_method_id and method.code='COD'
    join payments.payment_allocations allocation on allocation.organization_id=payment.organization_id and allocation.payment_id=payment.id
    join delivery.deliveries delivery on delivery.organization_id=payment.organization_id and delivery.id=payment.source_delivery_id
    join delivery.delivery_methods delivery_method on delivery_method.organization_id=delivery.organization_id and delivery_method.id=delivery.delivery_method_id and delivery_method.code<>'CUSTOMER_PICKUP'
    left join lateral (
      select sum(cod_allocation.amount) as amount
      from finance.cod_settlement_allocations cod_allocation
      where cod_allocation.organization_id=payment.organization_id and cod_allocation.payment_id=payment.id
    ) settled on true
    left join lateral (
      select account.id as account_id,account.name as account_name,account.status as account_status
      from finance.finance_transactions transaction
      join finance.financial_account_entries entry on entry.organization_id=transaction.organization_id and entry.finance_transaction_id=transaction.id
      join finance.financial_accounts account on account.organization_id=entry.organization_id and account.id=entry.financial_account_id
      where transaction.organization_id=payment.organization_id
        and transaction.transaction_type='PAYMENT_SOURCE_POSTING'
        and transaction.source_domain='payments.payment' and transaction.source_id=payment.id
      limit 1
    ) posting on true
    where payment.organization_id=${organizationId} and payment.status='CONFIRMED'
      and greatest(payment.amount-coalesce(settled.amount,0),0)>0
  `;
  const [result, summary] = await Promise.all([
    sql<OutstandingRow>`select * from (${source}) queue order by collected_at::timestamptz asc,payment_id asc limit ${pageSize} offset ${(page - 1) * pageSize}`.execute(
      db,
    ),
    sql<{
      currency: string;
      amount: string;
      total: string;
      ready: string;
    }>`select currency_code as currency,sum(outstanding_amount::numeric)::text as amount,count(*)::text as total,
      count(*) filter(where source_account_status='ACTIVE' and nullif(trim(carrier_name),'') is not null)::text as ready
      from (${source}) queue group by currency_code order by currency_code`.execute(db),
  ]);
  const totalItems = summary.rows.reduce((sum, row) => sum + Number(row.total), 0);
  const readyCount = summary.rows.reduce((sum, row) => sum + Number(row.ready), 0);
  const items: OutstandingCodSettlementPaymentView[] = result.rows.map((row) => ({
    paymentId: row.payment_id,
    paymentNumber: row.payment_number,
    orderId: row.order_id,
    orderNumber: row.order_number,
    deliveryId: row.delivery_id,
    deliveryNumber: row.delivery_number,
    carrierName: row.carrier_name ?? 'Unidentified courier',
    trackingReference: row.tracking_reference,
    collectedAt: row.collected_at,
    amount: row.amount,
    settledAmount: row.settled_amount,
    outstandingAmount: row.outstanding_amount,
    currency: row.currency_code,
    sourceAccountId: row.source_account_id,
    sourceAccountName: row.source_account_name,
    canSettle: row.source_account_status === 'ACTIVE' && Boolean(row.carrier_name?.trim()),
  }));
  return {
    items,
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    totals: summary.rows.map((row) => ({ currency: row.currency, amount: row.amount })),
    readyCount,
    blockedCount: totalItems - readyCount,
  };
}
