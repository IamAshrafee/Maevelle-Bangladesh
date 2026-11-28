import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    create unique index finance_adjustment_reversed_once
      on finance.finance_transactions(organization_id, source_id)
      where source_domain = 'finance.adjustment_reversal';

    create function finance.check_adjustment_reversal() returns trigger language plpgsql as $$
    begin
      if not exists (
        select 1
        from finance.finance_transactions original
        join finance.financial_account_entries debit
          on debit.organization_id=original.organization_id and debit.finance_transaction_id=original.id
        join finance.financial_account_entries opposite
          on opposite.organization_id=debit.organization_id and opposite.finance_transaction_id=new.id
          and opposite.financial_account_id=debit.financial_account_id
          and opposite.currency_code=debit.currency_code and opposite.amount_delta=-debit.amount_delta
        where original.organization_id=new.organization_id and original.id=new.source_id
          and original.source_domain is null and original.transaction_type='EXTERNAL_ADJUSTMENT'
          and new.transaction_type='EXTERNAL_ADJUSTMENT' and original.id<>new.id
      ) then
        raise exception 'Adjustment reversal does not mirror the original posting'
          using errcode='23514', constraint='finance_adjustment_reversal_evidence';
      end if;
      return null;
    end $$;
    create constraint trigger finance_adjustment_reversal_check after insert on finance.finance_transactions
      deferrable initially deferred for each row when (new.source_domain='finance.adjustment_reversal')
      execute function finance.check_adjustment_reversal();
  `.execute(db);
}
export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve adjustment corrections.');
}
