import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`create table finance.bank_statements(
   id uuid primary key default uuidv7(), organization_id uuid not null,account_id uuid not null,
   reference text not null, period_from date not null,period_to date not null, currency_code text not null,
   timezone text not null,opening numeric(20,4) not null,closing numeric(20,4) not null,content_hash text not null,
   created_by uuid not null references iam.users(id),created_at timestamptz not null default now(),
   closed_at timestamptz,closed_by uuid references iam.users(id),check(period_from<=period_to),
   check((closed_at is null)=(closed_by is null)),unique(organization_id,id),
   foreign key(organization_id,account_id) references finance.financial_accounts(organization_id,id)
 );
 create unique index finance_statement_reference on finance.bank_statements(organization_id,account_id,lower(reference));
 create index finance_statement_history on finance.bank_statements(organization_id,account_id,created_at desc,id desc);
 create table finance.bank_statement_lines(
   id uuid primary key default uuidv7(),organization_id uuid not null,statement_id uuid not null,line_number int not null,
   business_date date not null,reference text not null,amount numeric(20,4) not null check(amount<>0),
   entry_id bigint, matched_by uuid references iam.users(id), matched_at timestamptz,
   check((entry_id is null)=(matched_at is null) and (entry_id is null)=(matched_by is null)),
   unique(statement_id,line_number),unique(organization_id,entry_id),
   foreign key(organization_id,statement_id) references finance.bank_statements(organization_id,id),
   foreign key(organization_id,entry_id) references finance.financial_account_entries(organization_id,id)
 );
 create function finance.guard_statement_match() returns trigger language plpgsql as $$
 declare parent finance.bank_statements;
 begin
 select * into strict parent from finance.bank_statements where organization_id=new.organization_id and id=new.statement_id for update;
 if parent.closed_at is not null or new.business_date not between parent.period_from and parent.period_to or
   (tg_op='UPDATE' and (new.id,new.organization_id,new.statement_id,new.line_number,new.business_date,new.reference,new.amount)
   is distinct from (old.id,old.organization_id,old.statement_id,old.line_number,old.business_date,old.reference,old.amount)) then
   raise exception 'Statement line evidence is sealed' using errcode='23514',constraint='finance_statement_evidence'; end if;
 if new.entry_id is not null and not exists(select 1 from finance.financial_account_entries e
   join finance.finance_transactions t on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
   where e.organization_id=new.organization_id and e.id=new.entry_id and e.financial_account_id=parent.account_id
   and e.amount_delta=new.amount and e.currency_code=parent.currency_code
   and (t.occurred_at at time zone parent.timezone)::date between parent.period_from and parent.period_to) then
   raise exception 'Statement match conflicts with ledger' using errcode='23514',constraint='finance_statement_match'; end if;
 return new;end $$;
 create trigger finance_statement_match before insert or update on finance.bank_statement_lines for each row execute function finance.guard_statement_match();
 create trigger finance_statement_lines_no_delete before delete on finance.bank_statement_lines for each row execute function finance.reject_posted_mutation();`.execute(
    db,
  );
}
export async function down(): Promise<void> {
  throw new Error('Use forward repair for bank statement evidence.');
}
