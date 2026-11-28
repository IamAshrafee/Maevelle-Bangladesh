import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/** Independent enforcement for new financial facts; historical anomalies remain evidence. */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table finance.finance_transactions add column posting_xid xid8 not null default pg_current_xact_id();

    create function finance.reject_posted_mutation() returns trigger language plpgsql as $$
    begin
      raise exception 'Posted financial evidence cannot be changed or removed'
        using errcode='23514', constraint='finance_posted_evidence_immutable';
    end $$;

    create function finance.prepare_transaction() returns trigger language plpgsql as $$
    begin
      new.posting_xid := pg_current_xact_id();
      return new;
    end $$;
    create trigger finance_transaction_identity before insert on finance.finance_transactions
      for each row execute function finance.prepare_transaction();

    create function finance.guard_account_identity() returns trigger language plpgsql as $$
    begin
      if (new.organization_id,new.id,new.account_number,new.account_type,new.currency_code)
        is distinct from (old.organization_id,old.id,old.account_number,old.account_type,old.currency_code) then
        raise exception 'Financial account identity cannot be rewritten'
          using errcode='23514',constraint='finance_account_identity_immutable';
      end if;
      return new;
    end $$;
    create trigger finance_account_identity before update on finance.financial_accounts
      for each row execute function finance.guard_account_identity();

    create function finance.guard_entry() returns trigger language plpgsql as $$
    declare account_row finance.financial_accounts; owner_xid xid8; transaction_kind text; origin text; available numeric;
    begin
      select posting_xid,transaction_type,source_domain into owner_xid,transaction_kind,origin from finance.finance_transactions
        where organization_id=new.organization_id and id=new.finance_transaction_id;
      if owner_xid is distinct from pg_current_xact_id() then
        raise exception 'Entries must be recorded atomically with their transaction'
          using errcode='23514',constraint='finance_transaction_sealed';
      end if;
      select * into account_row from finance.financial_accounts
        where organization_id=new.organization_id and id=new.financial_account_id for no key update;
      if not found or account_row.currency_code<>new.currency_code or account_row.status<>'ACTIVE' then
        raise exception 'Entry requires an active same-organization account in its currency'
          using errcode='23514',constraint='finance_entry_account_compatible';
      end if;
      if new.amount_delta<0 and transaction_kind<>'OPENING_BALANCE'
        and origin is distinct from 'payments.receipt_reversal' then
        select coalesce(sum(amount_delta),0) into available from finance.financial_account_entries
          where organization_id=new.organization_id and financial_account_id=new.financial_account_id;
        if available+new.amount_delta<0 then
          raise exception 'Financial account does not have enough recorded funds'
            using errcode='23514',constraint='finance_account_funds_available';
        end if;
      end if;
      return new;
    end $$;
    create trigger finance_entry_compatible before insert on finance.financial_account_entries
      for each row execute function finance.guard_entry();

    create function finance.check_transaction_conservation() returns trigger language plpgsql as $$
    declare entry_count bigint; entry_sum numeric; linked_count bigint; expected_amount numeric; expected_currency text;
      transfer_row finance.internal_transfers; settlement_row finance.cod_settlements;
    begin
      select count(*),coalesce(sum(amount_delta),0) into entry_count,entry_sum
        from finance.financial_account_entries where organization_id=new.organization_id and finance_transaction_id=new.id;

      if new.transaction_type='INTERNAL_TRANSFER' then
        select * into transfer_row from finance.internal_transfers
          where organization_id=new.organization_id and finance_transaction_id=new.id;
        if not found or entry_count<>2 or entry_sum<>0 or not exists(
          select 1 from finance.financial_account_entries where organization_id=new.organization_id
            and finance_transaction_id=new.id and financial_account_id=transfer_row.source_account_id
            and amount_delta=-transfer_row.amount and currency_code=transfer_row.currency_code
        ) or not exists(
          select 1 from finance.financial_account_entries where organization_id=new.organization_id
            and finance_transaction_id=new.id and financial_account_id=transfer_row.destination_account_id
            and amount_delta=transfer_row.amount and currency_code=transfer_row.currency_code
        ) then
          raise exception 'Transfer entries do not match the transfer document'
            using errcode='23514',constraint='finance_transfer_conservation';
        end if;
      elsif new.transaction_type='COD_SETTLEMENT' then
        select * into settlement_row from finance.cod_settlements
          where organization_id=new.organization_id and finance_transaction_id=new.id;
        if not found or entry_count<>2 or entry_sum<>-settlement_row.deduction_amount
          or not exists(select 1 from finance.financial_account_entries where organization_id=new.organization_id
            and finance_transaction_id=new.id and financial_account_id=settlement_row.source_account_id
            and amount_delta=-settlement_row.gross_amount and currency_code=settlement_row.currency_code)
          or not exists(select 1 from finance.financial_account_entries where organization_id=new.organization_id
            and finance_transaction_id=new.id and financial_account_id=settlement_row.destination_account_id
            and amount_delta=settlement_row.net_amount and currency_code=settlement_row.currency_code)
          or (select coalesce(sum(amount),0) from finance.cod_settlement_allocations
            where organization_id=new.organization_id and settlement_id=settlement_row.id)<>settlement_row.gross_amount then
          raise exception 'Settlement entries or allocations do not match the remittance'
            using errcode='23514',constraint='finance_cod_conservation';
        end if;
      elsif new.transaction_type in ('CUSTOMER_BALANCE_WAIVER','CUSTOMER_BALANCE_WAIVER_REVERSAL') then
        if entry_count<>0 or not (
          (new.transaction_type='CUSTOMER_BALANCE_WAIVER' and new.source_domain='payments.cash_shortfall' and exists(
            select 1 from payments.cash_shortfall_adjustments a where a.organization_id=new.organization_id
              and a.id=new.source_id and a.finance_transaction_id=new.id))
          or (new.transaction_type='CUSTOMER_BALANCE_WAIVER_REVERSAL' and new.source_domain='payments.cash_shortfall' and exists(
            select 1 from payments.cash_shortfall_reversals r where r.organization_id=new.organization_id
              and r.adjustment_id=new.source_id and r.finance_transaction_id=new.id))
        ) then
          raise exception 'Cash waiver must have its source evidence and no cash movement'
            using errcode='23514',constraint='finance_cash_waiver_conservation';
        end if;
      elsif new.transaction_type='OWNER_FUNDED_EXPENSE' then
        if entry_count<>0 then
          raise exception 'Owner-funded expense cannot create business account cash'
            using errcode='23514',constraint='finance_owner_funding_no_cash';
        end if;
      elsif new.transaction_type='CAPITAL_REVERSAL' then
        if entry_count>1 then
          raise exception 'Capital reversal has unexpected account entries'
            using errcode='23514',constraint='finance_capital_entry_shape';
        end if;
      elsif entry_count<>1 then
        raise exception 'Financial transaction requires exactly one account entry'
          using errcode='23514',constraint='finance_transaction_entry_shape';
      end if;

      if new.transaction_type='PAYMENT_SOURCE_POSTING' then
        select amount,currency_code into expected_amount,expected_currency from payments.payments
          where organization_id=new.organization_id and id=new.source_id and status='CONFIRMED';
        if new.source_domain is distinct from 'payments.payment' or expected_amount is null or entry_sum<>expected_amount
          or exists(select 1 from finance.financial_account_entries where organization_id=new.organization_id and finance_transaction_id=new.id and currency_code<>expected_currency) then
          raise exception 'Account receipt does not match its confirmed Payment'
            using errcode='23514',constraint='finance_payment_source_conservation';
        end if;
      elsif new.transaction_type='REFUND_SOURCE_POSTING' then
        select amount,currency_code into expected_amount,expected_currency from payments.refunds
          where organization_id=new.organization_id and id=new.source_id and status='COMPLETED';
        if new.source_domain is distinct from 'payments.refund' or expected_amount is null or entry_sum<>-expected_amount
          or exists(select 1 from finance.financial_account_entries where organization_id=new.organization_id and finance_transaction_id=new.id and currency_code<>expected_currency) then
          raise exception 'Account refund does not match its completed Refund'
            using errcode='23514',constraint='finance_refund_source_conservation';
        end if;
      elsif new.transaction_type='EXPENSE_PAYMENT' then
        select count(*),coalesce(sum(amount),0) into linked_count,expected_amount from finance.expense_payments
          where organization_id=new.organization_id and finance_transaction_id=new.id and payment_source='BUSINESS_ACCOUNT';
        if linked_count=0 or entry_sum<>-expected_amount or entry_sum>=0 or exists(
          select 1 from finance.expense_payments payment join finance.expenses expense
            on expense.organization_id=payment.organization_id and expense.id=payment.expense_id
          join finance.financial_account_entries entry on entry.organization_id=payment.organization_id and entry.finance_transaction_id=payment.finance_transaction_id
          where payment.organization_id=new.organization_id and payment.finance_transaction_id=new.id and expense.currency_code<>entry.currency_code
        ) then
          raise exception 'Account expense debit does not match expense payments'
            using errcode='23514',constraint='finance_expense_source_conservation';
        end if;
      elsif new.transaction_type='OPENING_BALANCE' then
        if new.source_domain is distinct from 'finance.account' or not exists(
          select 1 from finance.financial_account_entries e where e.organization_id=new.organization_id
            and e.finance_transaction_id=new.id and e.financial_account_id=new.source_id
        ) or exists(select 1 from finance.financial_account_entries e where e.organization_id=new.organization_id
          and e.financial_account_id=new.source_id and e.finance_transaction_id<>new.id) then
          raise exception 'Opening balance requires an unused account'
            using errcode='23514',constraint='finance_opening_before_activity';
        end if;
      end if;
      if new.transaction_type in ('CAPITAL_CONTRIBUTION','CAPITAL_WITHDRAWAL','OWNER_FUNDED_EXPENSE','CAPITAL_REVERSAL') then
        select count(*) into linked_count from finance.capital_events c
          where c.organization_id=new.organization_id and c.finance_transaction_id=new.id
            and ((new.transaction_type='CAPITAL_CONTRIBUTION' and c.event_type='CONTRIBUTION')
              or (new.transaction_type='CAPITAL_WITHDRAWAL' and c.event_type='WITHDRAWAL')
              or (new.transaction_type='OWNER_FUNDED_EXPENSE' and c.event_type='OWNER_FUNDED_EXPENSE')
              or (new.transaction_type='CAPITAL_REVERSAL' and c.event_type='REVERSAL'))
            and ((c.financial_account_id is null and entry_count=0) or (entry_count=1 and exists(
              select 1 from finance.financial_account_entries e where e.organization_id=c.organization_id
                and e.finance_transaction_id=new.id and e.financial_account_id=c.financial_account_id
                and e.amount_delta=c.amount_delta and e.currency_code=c.currency_code)));
        if linked_count<>1 then
          raise exception 'Owner capital evidence does not match its account movement'
            using errcode='23514',constraint='finance_capital_source_conservation';
        end if;
      elsif new.transaction_type='ASSET_SALE' then
        if entry_sum<=0 or new.source_domain is distinct from 'assets.asset' or not exists(
          select 1 from assets.assets a where a.organization_id=new.organization_id and a.id=new.source_id
            and a.status='SOLD' and a.sale_finance_transaction_id=new.id) then
          raise exception 'Sale proceeds require their sold Asset'
            using errcode='23514',constraint='finance_asset_sale_conservation';
        end if;
      end if;
      if new.source_domain='payments.receipt_reversal' then
        if new.transaction_type<>'EXTERNAL_ADJUSTMENT' or not exists(
          select 1 from payments.payments p
          join payments.verified_receipt_evidence evidence on evidence.organization_id=p.organization_id and evidence.payment_id=p.id
          join payments.receipt_corrections correction on correction.organization_id=p.organization_id and correction.payment_id=p.id
          join finance.financial_account_entries entry on entry.organization_id=p.organization_id and entry.finance_transaction_id=new.id
          where p.organization_id=new.organization_id and p.id=new.source_id and p.status='REVERSED'
            and entry.financial_account_id=evidence.financial_account_id and entry.amount_delta=-p.amount
            and entry.currency_code=p.currency_code and correction.actor_id=new.created_by
            and correction.actor_id<>evidence.reviewer_id
        ) then
          raise exception 'Receipt reversal requires matching independent correction evidence'
            using errcode='23514',constraint='finance_receipt_reversal_conservation';
        end if;
      end if;
      -- Commit evidence is produced by the database even if an application
      -- command forgets its domain audit/outbox call. Failure rolls money back.
      insert into audit.audit_events(organization_id,actor_type,actor_id,action,target_type,target_id,metadata)
        values(new.organization_id,case when new.created_by is null then 'SYSTEM' else 'USER' end,
          new.created_by,'finance.transaction.recorded','finance.finance_transaction',new.id,
          jsonb_build_object('transactionType',new.transaction_type,'entryCount',entry_count,'netAmount',entry_sum::text));
      insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
        values(new.organization_id,'finance.transaction.recorded',1,'finance.finance_transaction',new.id,1,
          jsonb_build_object('financeTransactionId',new.id,'transactionType',new.transaction_type),now());
      return null;
    end $$;
    create constraint trigger finance_transaction_conservation after insert on finance.finance_transactions
      deferrable initially deferred for each row execute function finance.check_transaction_conservation();

    create function finance.guard_source_document() returns trigger language plpgsql as $$
    declare owner_xid xid8; paid numeric; obligation numeric; payment_amount numeric;
      payment_currency text; settlement_currency text;
    begin
      if tg_table_name='cod_settlement_allocations' then
        select t.posting_xid,s.currency_code into owner_xid,settlement_currency
          from finance.cod_settlements s join finance.finance_transactions t
            on t.organization_id=s.organization_id and t.id=s.finance_transaction_id
          where s.organization_id=new.organization_id and s.id=new.settlement_id;
        select p.amount,p.currency_code into payment_amount,payment_currency from payments.payments p
          join payments.payment_methods m on m.id=p.payment_method_id and m.code='COD'
          where p.organization_id=new.organization_id and p.id=new.payment_id and p.status='CONFIRMED'
          for no key update of p;
        select coalesce(sum(amount),0) into paid from finance.cod_settlement_allocations
          where organization_id=new.organization_id and payment_id=new.payment_id;
        if payment_amount is null or payment_currency is distinct from settlement_currency or paid+new.amount>payment_amount then
          raise exception 'Courier allocation exceeds or does not match its Payment'
            using errcode='23514',constraint='finance_cod_allocation_limit';
        end if;
      else
        if tg_table_name='expense_adjustments' then
          select amount into obligation from finance.expenses
            where organization_id=new.organization_id and id=new.expense_id and status='RECORDED' for no key update;
          obligation := obligation + (select coalesce(sum(amount),0) from finance.expense_adjustments
            where organization_id=new.organization_id and expense_id=new.expense_id) + new.amount;
          select coalesce(sum(amount),0) into paid from finance.expense_payments
            where organization_id=new.organization_id and expense_id=new.expense_id;
          if obligation is null or obligation<=0 or obligation<paid then
            raise exception 'Expense adjustment would invalidate the paid obligation'
              using errcode='23514',constraint='finance_expense_adjustment_limit';
          end if;
          if new.finance_transaction_id is null then return new; end if;
        end if;
        select posting_xid into owner_xid from finance.finance_transactions
          where organization_id=new.organization_id and id=new.finance_transaction_id;
      end if;
      if owner_xid is distinct from pg_current_xact_id() then
        raise exception 'Financial documents must be recorded with their transaction'
          using errcode='23514',constraint='finance_source_document_sealed';
      end if;
      if tg_table_name='expense_payments' then
       if new.amount>0 then
        select amount into obligation from finance.expenses
          where organization_id=new.organization_id and id=new.expense_id and status='RECORDED'
          for no key update;
        select coalesce(sum(amount),0) into paid from finance.expense_payments
          where organization_id=new.organization_id and expense_id=new.expense_id;
        obligation := obligation + (select coalesce(sum(amount),0) from finance.expense_adjustments
          where organization_id=new.organization_id and expense_id=new.expense_id);
        if obligation is null or paid+new.amount>obligation then
          raise exception 'Expense payment exceeds the recorded obligation'
            using errcode='23514',constraint='finance_expense_payment_limit';
        end if;
       end if;
      end if;
      return new;
    end $$;
  `.execute(db);

  for (const table of [
    'finance_transactions',
    'financial_account_entries',
    'internal_transfers',
    'cod_settlements',
    'cod_settlement_allocations',
    'expense_payments',
    'expense_adjustments',
    'expense_settlements',
    'capital_events',
  ]) {
    await sql`create trigger finance_evidence_immutable before update or delete on ${sql.id('finance', table)}
      for each row execute function finance.reject_posted_mutation()`.execute(db);
    await sql`create trigger finance_evidence_no_truncate before truncate on ${sql.id('finance', table)}
      for each statement execute function finance.reject_posted_mutation()`.execute(db);
    if (!['finance_transactions', 'financial_account_entries'].includes(table)) {
      await sql`create trigger finance_source_atomic before insert on ${sql.id('finance', table)}
        for each row execute function finance.guard_source_document()`.execute(db);
    }
  }
}

export async function down(): Promise<void> {
  throw new Error('Financial write guards require a reviewed forward migration.');
}
