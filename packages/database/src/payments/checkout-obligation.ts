import { sql, type Kysely, type Transaction } from 'kysely';
import {
  isValidAccountActionPair,
  type CheckoutPlacementMethod,
  type MfsAccountType,
  type MfsTransferAction,
} from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import { CheckoutError } from '../checkout/types.js';

type Tx = Transaction<DatabaseSchema>;
export type CheckoutPaymentSelection =
  | { method: 'COD' }
  | {
      method: Exclude<CheckoutPlacementMethod, 'COD'>;
      destinationId: string;
      destinationRevision?: string;
      operatingPolicyId: string;
    };

/**
 * Dynamic solo-operations lookup: finds the latest APPROVED receiving wallet
 * for bKash or Nagad (bound to an active BDT mobile-wallet Finance account) and
 * the latest approved operating deadline revision.
 */
export async function resolveLatestApprovedWalletSelection(
  tx: Kysely<DatabaseSchema>,
  organizationId: string,
  method: Exclude<CheckoutPlacementMethod, 'COD'>,
): Promise<Extract<CheckoutPaymentSelection, { destinationId: string }> | null> {
  const provider = method === 'BKASH_MANUAL' ? 'BKASH' : 'NAGAD';
  const destinations = await sql<{
    id: string;
    revision: string;
    account_type: MfsAccountType;
    transfer_action: MfsTransferAction;
  }>`
    select d.id, d.revision::text, d.account_type, d.transfer_action
    from payments.receiving_destinations d
    join payments.receiving_destination_history h on h.organization_id=d.organization_id
      and h.destination_id=d.id and h.revision=d.revision
    join finance.financial_accounts a on a.organization_id=d.organization_id and a.id=d.financial_account_id
    where d.organization_id=${organizationId}
      and d.provider=${provider}
      and d.state='APPROVED'
      and d.approved_by is not null and d.approved_at is not null
      and length(btrim(d.provider_evidence_reference))>0
      and d.currency_code='BDT'
      and h.snapshot @> jsonb_build_object(
        'state',d.state,'provider',d.provider,'account_type',d.account_type,
        'receiving_number',d.receiving_number,'recipient_name',d.recipient_name,
        'transfer_action',d.transfer_action,'instructions',d.instructions,
        'financial_account_id',d.financial_account_id,'currency_code',d.currency_code
      )
      and a.status='ACTIVE' and a.currency_code='BDT' and a.account_type='MOBILE_WALLET'
    order by d.approved_at desc, d.revision desc, d.id desc
    limit 10
  `.execute(tx);

  const destination = destinations.rows.find((row) =>
    isValidAccountActionPair(row.account_type, row.transfer_action),
  );
  if (!destination) return null;

  const operatingPolicy = (
    await sql<{ id: string }>`
      select id from payments.operating_policy_revisions
      where organization_id=${organizationId}
        and length(btrim(approval_reference))>0
      order by created_at desc, id desc
      limit 1
    `.execute(tx)
  ).rows[0];
  if (!operatingPolicy) return null;

  return {
    method,
    destinationId: destination.id,
    destinationRevision: destination.revision,
    operatingPolicyId: operatingPolicy.id,
  };
}

/** Check whether a verified active delivery pricing rule accepts the given checkout payment method. */
export async function deliveryRuleAllowsPaymentMethod(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  ruleId: string,
  method: CheckoutPlacementMethod,
): Promise<boolean> {
  const row = (
    await sql<{ allowed: boolean }>`
      select exists (
        select 1 from orders.delivery_pricing_rules
        where organization_id=${organizationId}
          and id=${ruleId}
          and status='ACTIVE'
          and checkout_serviceability='SUPPORTED'
          and allowed_payment_methods @> array[${method}]::text[]
      ) as allowed
    `.execute(db)
  ).rows[0];
  return Boolean(row?.allowed);
}

export async function checkoutPaymentConfiguration(
  tx: Kysely<DatabaseSchema>,
  organizationId: string,
  selection: CheckoutPaymentSelection,
  options?: { allowDisabled: boolean },
) {
  const unavailable = () =>
    new CheckoutError('PAYMENT_METHOD_UNAVAILABLE', 'Review the available payment methods.');
  const method = (
    await sql<{ id: string; revision: string }>`
    select id,version::text revision from payments.payment_methods
    where organization_id=${organizationId} and code=${selection.method}
      and (status='ACTIVE' or ${options?.allowDisabled ?? false})
      and method_type=${selection.method === 'COD' ? 'COD' : 'MOBILE_WALLET'}
  `.execute(tx)
  ).rows[0];
  if (!method) throw unavailable();
  if (selection.method === 'COD') return { method, destination: null, operatingPolicy: null };

  const destination = (
    await sql<{
      id: string;
      revision: string;
      instructions: Record<string, string>;
    }>`select d.id,d.revision::text,jsonb_build_object('provider',d.provider,'accountType',d.account_type,
      'transferAction',d.transfer_action,'accountNumber',d.receiving_number,'accountName',d.recipient_name,
      'text',d.instructions) instructions
    from payments.receiving_destinations d
    join payments.receiving_destination_history h on h.organization_id=d.organization_id
      and h.destination_id=d.id and h.revision=d.revision
    join finance.financial_accounts a on a.organization_id=d.organization_id and a.id=d.financial_account_id
    where d.organization_id=${organizationId} and d.id=${selection.destinationId}
      and h.snapshot @> jsonb_build_object('state',d.state,'provider',d.provider,'account_type',d.account_type,
        'receiving_number',d.receiving_number,'recipient_name',d.recipient_name,'transfer_action',d.transfer_action,
        'instructions',d.instructions,'financial_account_id',d.financial_account_id,'currency_code',d.currency_code)
      and d.state='APPROVED'
      and (${selection.destinationRevision ?? null}::bigint is null
        or d.revision=${selection.destinationRevision ?? null}::bigint)
      and d.approved_by is not null and d.approved_at is not null
      and length(btrim(d.provider_evidence_reference))>0
      and d.provider=${selection.method === 'BKASH_MANUAL' ? 'BKASH' : 'NAGAD'}
      and d.currency_code='BDT'
      and d.account_type in ('PERSONAL','PERSONAL_RETAIL_ACCOUNT','MERCHANT','AGENT')
      and d.transfer_action in ('SEND_MONEY','MERCHANT_PAYMENT','PAYMENT_QR','CASH_OUT')
      and a.status='ACTIVE' and a.currency_code='BDT' and a.account_type='MOBILE_WALLET'
  `.execute(tx)
  ).rows[0];
  const operatingPolicy = (
    await sql<{ id: string; submission_minutes: number; review_minutes: number }>`
    select id,submission_minutes,review_minutes from payments.operating_policy_revisions
    where organization_id=${organizationId} and id=${selection.operatingPolicyId}
      and length(btrim(approval_reference))>0
  `.execute(tx)
  ).rows[0];
  if (
    !destination ||
    !operatingPolicy ||
    !isValidAccountActionPair(
      destination.instructions.accountType as MfsAccountType,
      destination.instructions.transferAction as MfsTransferAction,
    )
  )
    throw unavailable();
  return { method, destination, operatingPolicy };
}

type Configuration = Awaited<ReturnType<typeof checkoutPaymentConfiguration>>;

/** Called only after placement has independently resolved and matched final terms under its fence. */
export async function insertCheckoutObligationInTransaction(
  tx: Tx,
  input: {
    organizationId: string;
    orderId: string;
    method: CheckoutPlacementMethod;
    payable: string;
    config: Configuration;
  },
) {
  const { method, destination, operatingPolicy } = input.config;
  const result = await sql<{ id: string }>`
    insert into payments.payment_intents(organization_id,order_id,order_number_snapshot,payment_method_id,
      currency_code,expected_amount,status,instructions_snapshot,expires_at,review_expires_at,
      destination_id,destination_revision,operating_policy_id)
    select o.organization_id,o.id,o.order_number,${method.id},o.currency_code,o.total_amount,'READY',
      ${JSON.stringify(destination?.instructions ?? {})}::jsonb,
      case when ${operatingPolicy?.submission_minutes ?? null}::integer is not null then
        statement_timestamp()+make_interval(mins=>${operatingPolicy?.submission_minutes ?? null}::integer) end,
      case when ${operatingPolicy?.review_minutes ?? null}::integer is not null then
        statement_timestamp()+make_interval(mins=>${operatingPolicy ? operatingPolicy.submission_minutes + operatingPolicy.review_minutes : null}::integer) end,
      ${destination?.id ?? null},${destination?.revision ?? null}::bigint,${operatingPolicy?.id ?? null}
    from orders.orders o where o.organization_id=${input.organizationId} and o.id=${input.orderId}
      and o.currency_code='BDT' and o.payment_method=${input.method} and o.total_amount=${input.payable}::numeric
    returning id`.execute(tx);
  if (!result.rows[0]) throw new Error('Checkout obligation does not match the Order.');
  return result.rows[0].id;
}
