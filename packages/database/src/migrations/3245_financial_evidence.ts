import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    alter table accounting.journals add column reversal_of uuid;
    alter table accounting.journals add foreign key(organization_id,reversal_of)
      references accounting.journals(organization_id,id);
    alter table accounting.journals add constraint finance_accounting_reversal_once
      unique (organization_id,reversal_of);

    create function accounting.check_reversal() returns trigger language plpgsql as $$
    begin
      if not exists (
        select 1 from accounting.journals original
        where original.organization_id=new.organization_id and original.id=new.reversal_of
          and original.id<>new.id and original.reversal_of is null and original.posted_at is not null
          and original.currency_code=new.currency_code and original.accounting_date<=new.accounting_date
      ) or exists (
        select l.position,l.account_id,l.amount from accounting.lines l
        where l.organization_id=new.organization_id and l.journal_id=new.id
        except
        select l.position,l.account_id,-l.amount from accounting.lines l
        where l.organization_id=new.organization_id and l.journal_id=new.reversal_of
      ) or exists (
        select l.position,l.account_id,-l.amount from accounting.lines l
        where l.organization_id=new.organization_id and l.journal_id=new.reversal_of
        except
        select l.position,l.account_id,l.amount from accounting.lines l
        where l.organization_id=new.organization_id and l.journal_id=new.id
      ) then
        raise exception 'A journal reversal must mirror its original lines'
          using errcode='23514',constraint='finance_accounting_reversal_evidence';
      end if;
      return null;
    end $$;
    create constraint trigger accounting_reversal_guard after insert on accounting.journals
      deferrable initially deferred for each row when (new.reversal_of is not null)
      execute function accounting.check_reversal();

    create function finance.guard_statement_header() returns trigger language plpgsql as $$
    declare opening_balance numeric;
    declare closing_balance numeric;
    declare start_at timestamptz;
    declare end_at timestamptz;
    declare unmatched_count integer;
    begin
      if tg_op='INSERT' then
        if new.closed_at is not null or not exists (
          select 1 from finance.financial_accounts a where a.organization_id=new.organization_id and a.id=new.account_id
          and a.currency_code=new.currency_code
        ) then
          raise exception 'Statement must start open in its account currency'
            using errcode='23514',constraint='finance_statement_header';
        end if;
        return new;
      end if;
      if old.closed_at is not null or new.closed_at is null or
        (to_jsonb(new)-'closed_at'-'closed_by')<>(to_jsonb(old)-'closed_at'-'closed_by') then
        raise exception 'Imported statement evidence is immutable'
          using errcode='23514',constraint='finance_statement_header';
      end if;
      perform 1 from finance.financial_accounts a
        where a.organization_id=new.organization_id and a.id=new.account_id for no key update;
      start_at := new.period_from::timestamp at time zone new.timezone;
      end_at := (new.period_to+1)::timestamp at time zone new.timezone;
      select coalesce(sum(e.amount_delta) filter (where t.occurred_at<start_at),0),
        coalesce(sum(e.amount_delta),0),
        count(*) filter (where t.occurred_at>=start_at and l.id is null)
      into opening_balance, closing_balance, unmatched_count
      from finance.financial_account_entries e
      join finance.finance_transactions t on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
      left join finance.bank_statement_lines l
        on l.organization_id=e.organization_id and l.statement_id=new.id and l.entry_id=e.id
      where e.organization_id=new.organization_id and e.financial_account_id=new.account_id and t.occurred_at<end_at;
      if opening_balance<>new.opening or closing_balance<>new.closing or unmatched_count<>0
        or exists (select 1 from finance.bank_statement_lines l
          where l.organization_id=new.organization_id and l.statement_id=new.id and l.entry_id is null) then
        raise exception 'Statement closing requires full ledger agreement'
          using errcode='23514',constraint='finance_statement_close_evidence';
      end if;
      return new;
    end $$;
    create trigger finance_statement_header_guard before insert or update on finance.bank_statements
      for each row execute function finance.guard_statement_header();
    create trigger finance_statement_no_delete before delete on finance.bank_statements
      for each row execute function finance.reject_posted_mutation();
    create trigger finance_statement_no_truncate before truncate on finance.bank_statements
      for each statement execute function finance.reject_posted_mutation();
    create trigger finance_statement_lines_no_truncate before truncate on finance.bank_statement_lines
      for each statement execute function finance.reject_posted_mutation();
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve posted financial evidence.');
}
