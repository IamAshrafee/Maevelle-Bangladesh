import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Expand manual MFS support to cover all Bangladesh account categories
 * (Personal/Send Money, PRA/Merchant/Payment, Agent/Cash Out), allow
 * solo-owner approval while retaining audit/evidence invariants, and tag
 * sender-mobile-only payment claims explicitly.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table payments.receiving_destinations
      drop constraint if exists receiving_destinations_account_type_check,
      drop constraint if exists receiving_destinations_transfer_action_check,
      drop constraint if exists receiving_destinations_check;

    alter table payments.receiving_destinations
      add constraint receiving_destinations_account_type_check
        check (account_type in ('PERSONAL', 'PERSONAL_RETAIL_ACCOUNT', 'MERCHANT', 'AGENT')),
      add constraint receiving_destinations_transfer_action_check
        check (transfer_action in ('SEND_MONEY', 'MERCHANT_PAYMENT', 'PAYMENT_QR', 'CASH_OUT', 'UNVERIFIED')),
      add constraint receiving_destinations_check
        check (
          state <> 'APPROVED'
          or (
            approved_by is not null
            and approved_at is not null
            and length(provider_evidence_reference) > 0
            and transfer_action <> 'UNVERIFIED'
          )
        );

    alter table payments.operating_policy_revisions
      drop constraint if exists operating_policy_revisions_check;

    alter table payments.operating_policy_revisions
      add constraint operating_policy_revisions_check
        check (approved_by is not null and length(approval_reference) > 0);

    alter table payments.payment_attempts
      add column if not exists reference_kind text not null default 'TRANSACTION_ID'
        check (reference_kind in ('TRANSACTION_ID', 'SENDER_MOBILE'));
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Payment evidence schema requires forward repair; no automatic down migration.');
}
