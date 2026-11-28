import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`create unique index finance_transfer_reversed_once on finance.finance_transactions(organization_id,source_id)
    where source_domain='finance.transfer_reversal';
    create function finance.check_transfer_reversal() returns trigger language plpgsql as $$
    begin
      if not exists(select 1 from finance.internal_transfers original
        join finance.finance_transactions parent on parent.organization_id=original.organization_id and parent.id=original.finance_transaction_id
        join finance.internal_transfers reversal on reversal.organization_id=original.organization_id and reversal.finance_transaction_id=new.id
        where original.organization_id=new.organization_id and original.finance_transaction_id=new.source_id
          and parent.source_domain is distinct from 'finance.transfer_reversal'
          and new.transaction_type='INTERNAL_TRANSFER' and original.finance_transaction_id<>new.id
          and reversal.source_account_id=original.destination_account_id and reversal.destination_account_id=original.source_account_id
          and reversal.amount=original.amount and reversal.currency_code=original.currency_code) then
        raise exception 'Reversal does not mirror the original transfer' using errcode='23514',constraint='finance_transfer_reversal_evidence';
      end if;
      return null;
    end $$;
    create constraint trigger finance_transfer_reversal_check after insert on finance.finance_transactions
      deferrable initially deferred for each row when (new.source_domain='finance.transfer_reversal') execute function finance.check_transfer_reversal();`.execute(
    db,
  );
}
export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve transfer corrections.');
}
