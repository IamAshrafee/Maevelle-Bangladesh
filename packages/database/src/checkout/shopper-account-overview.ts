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
type PaymentAction = ShopperAccountOverview['paymentAction'];

type OverviewSummaryRow = {
  displayName: string;
  email: string;
  ordersCount: number;
  activeOrdersCount: number;
  addressesCount: number;
  defaultLabel: string | null;
  hasDefaultAddress: boolean;
};

/**
 * Fetches authenticated shopper identity, lightweight order/address counts,
 * and default address summary in a single round trip scoped strictly to the
 * verified shopper realm account.
 */
async function readOverviewSnapshot(
  tx: Transaction<DatabaseSchema>,
  owner: Owner,
): Promise<{
  shopper: ShopperAccountOverview['shopper'];
  ordersCount: number;
  activeOrdersCount: number;
  addressesCount: number;
  addresses: ShopperAccountOverview['addresses'];
}> {
  const row = (
    await sql<OverviewSummaryRow>`
      with identity as (
        select u.name as "displayName", u.email
        from customers.customer_accounts a
        join iam.users u on u.id = a.user_id
        where a.organization_id = ${owner.organizationId}::uuid
          and a.id = ${owner.accountId}::uuid
          and a.customer_id = ${owner.customerId}::uuid
          and a.user_id = ${owner.userId}::uuid
          and u.auth_realm = 'SHOPPER'
      ),
      order_counts as (
        select count(*)::integer as "ordersCount",
          count(*) filter (where o.order_status in ('PENDING', 'CONFIRMED', 'ON_HOLD'))::integer as "activeOrdersCount"
        ${ownedShopperOrders(owner)}
      ),
      address_stats as (
        select count(*)::integer as "addressesCount",
          coalesce(bool_or(is_default), false) as "hasDefaultAddress",
          max(label) filter (where is_default) as "defaultLabel"
        from customers.customer_addresses
        where organization_id = ${owner.organizationId}::uuid
          and customer_id = ${owner.customerId}::uuid
          and status = 'ACTIVE'
      )
      select identity."displayName",
        identity.email,
        order_counts."ordersCount",
        order_counts."activeOrdersCount",
        address_stats."addressesCount",
        address_stats."hasDefaultAddress",
        address_stats."defaultLabel"
      from order_counts
      cross join address_stats
      left join identity on true
    `.execute(tx)
  ).rows[0];

  const addressesCount = row?.addressesCount ?? 0;
  return {
    shopper: {
      displayName: row?.displayName ?? '',
      email: row?.email ?? '',
    },
    ordersCount: row?.ordersCount ?? 0,
    activeOrdersCount: row?.activeOrdersCount ?? 0,
    addressesCount,
    addresses: {
      hasAddresses: addressesCount > 0,
      defaultAddress: row?.hasDefaultAddress ? { label: row.defaultLabel } : null,
    },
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
  // Pre-filter in SQL to open, non-expired wallet intents that still reference
  // an active MOBILE_WALLET method and APPROVED receiving destination so dead
  // intents never invoke readCheckoutOrderPayment(). Surviving candidates still
  // pass through the full authoritative Tier D payment reader.
  for (;;) {
    const { rows } = await sql<Candidate>`
      select o.id, to_char(o.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "placedAt",
        p.intent_id "intentId", p.final_terms->'terms' terms
      ${ownedShopperOrders(
        owner,
        sql`join payments.payment_intents intent
          on intent.organization_id=p.organization_id and intent.order_id=p.order_id and intent.id=p.intent_id
        join payments.payment_methods method
          on method.organization_id=intent.organization_id
          and method.id=intent.payment_method_id
          and method.code=o.payment_method
          and method.status='ACTIVE'
          and method.method_type='MOBILE_WALLET'
        join payments.receiving_destinations dest
          on dest.organization_id=intent.organization_id
          and dest.id=intent.destination_id
          and dest.revision=intent.destination_revision
          and dest.state='APPROVED'`,
      )}
      and o.order_status='PENDING' and o.payment_method in ('BKASH_MANUAL','NAGAD_MANUAL')
      and intent.operating_policy_id is not null
      and intent.destination_id is not null
      and intent.currency_code='BDT'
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
          displayReference: payment.displayReference ?? null,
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
      const snapshot = await readOverviewSnapshot(tx, owner);
      const latestOrder =
        snapshot.ordersCount > 0 ? await latestShopperOrder(tx, owner) : null;
      const action =
        snapshot.activeOrdersCount > 0 ? await paymentAction(tx, owner, collection) : null;
      return {
        shopper: snapshot.shopper,
        ordersCount: snapshot.ordersCount,
        activeOrdersCount: snapshot.activeOrdersCount,
        addressesCount: snapshot.addressesCount,
        latestOrder,
        addresses: snapshot.addresses,
        paymentAction: action,
      };
    },
    'repeatable read',
  );
}
