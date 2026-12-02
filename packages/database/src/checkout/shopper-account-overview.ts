import { sql, type Kysely, type Transaction } from 'kysely';
import type { CheckoutPlacementReceiptDto, ShopperAccountOverview } from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import {
  readCheckoutOrderPayment,
  type CheckoutCollectionAuthorization,
} from '../payments/checkout-order-payment.js';
import { lockCheckoutAuthority } from './authority.js';
import { checkoutTransaction } from './commands.js';
import { latestShopperOrder, ownedShopperOrders } from './shopper-order-history.js';
import type { CheckoutAuthority } from './types.js';

type Owner = Extract<CheckoutAuthority, { kind: 'ACCOUNT' }>;
type AddressSummary = ShopperAccountOverview['addresses'];
type PaymentAction = ShopperAccountOverview['paymentAction'];

async function addressSummary(
  tx: Transaction<DatabaseSchema>,
  owner: Owner,
): Promise<AddressSummary> {
  const row = (
    await sql<{ isDefault: boolean; label: string | null }>`
    select is_default "isDefault", label from customers.customer_addresses
    where organization_id=${owner.organizationId} and customer_id=${owner.customerId} and status='ACTIVE'
    order by is_default desc, id limit 1`.execute(tx)
  ).rows[0];
  return {
    hasAddresses: Boolean(row),
    defaultAddress: row?.isDefault ? { label: row.label } : null,
  };
}

type Candidate = {
  id: string;
  placedAt: string;
  intentId: string;
  terms: CheckoutPlacementReceiptDto['terms'];
};

async function paymentAction(
  tx: Transaction<DatabaseSchema>,
  owner: Owner,
  collection: CheckoutCollectionAuthorization,
): Promise<PaymentAction> {
  if (collection === false) return null;
  const batchSize = 8;
  let cursor: Pick<Candidate, 'id' | 'placedAt'> | undefined;
  // Search the still-open wallet window in small batches. The order payment
  // reader makes the authoritative decision after checking current policy.
  for (;;) {
    const { rows } = await sql<Candidate>`
      select o.id, to_char(o.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "placedAt",
        p.intent_id "intentId", p.final_terms->'terms' terms
      ${ownedShopperOrders(
        owner,
        sql`join payments.payment_intents intent
        on intent.organization_id=p.organization_id and intent.order_id=p.order_id and intent.id=p.intent_id`,
      )}
      and o.order_status='PENDING' and o.payment_method in ('BKASH_MANUAL','NAGAD_MANUAL')
      and intent.expires_at>statement_timestamp() and intent.review_expires_at is not null
      and intent.status not in ('CANCELLED','SATISFIED','EXPIRED')
      and not exists (select 1 from payments.payment_attempts attempt
        where attempt.organization_id=intent.organization_id and attempt.payment_intent_id=intent.id
          and attempt.status='PENDING_VERIFICATION')
      ${cursor ? sql`and (o.created_at,o.id)<(${cursor.placedAt}::timestamptz,${cursor.id}::uuid)` : sql``}
      order by o.created_at desc, o.id desc limit ${batchSize}`.execute(tx);
    for (const row of rows) {
      const payment = await readCheckoutOrderPayment(
        tx,
        {
          organizationId: owner.organizationId,
          orderId: row.id,
          intentId: row.intentId,
          terms: row.terms,
        },
        collection,
        'shared',
      );
      if (payment.transferAvailability === 'AVAILABLE' && payment.submissionDeadline) {
        return {
          orderId: payment.orderId,
          orderNumber: payment.orderNumber,
          outstanding: payment.outstanding,
          currency: payment.currency,
          deadline: payment.submissionDeadline,
        };
      }
    }
    if (rows.length < batchSize) return null;
    cursor = rows.at(-1);
  }
}

export function getShopperAccountOverview(
  db: Kysely<DatabaseSchema>,
  owner: Owner,
  collection: CheckoutCollectionAuthorization,
): Promise<ShopperAccountOverview> {
  return checkoutTransaction(
    db,
    async (tx) => {
      await sql`set local transaction_timeout='8s'`.execute(tx);
      await lockCheckoutAuthority(tx, owner, { accountRead: true });
      const latestOrder = await latestShopperOrder(tx, owner);
      const addresses = await addressSummary(tx, owner);
      return { latestOrder, addresses, paymentAction: await paymentAction(tx, owner, collection) };
    },
    'repeatable read',
  );
}
