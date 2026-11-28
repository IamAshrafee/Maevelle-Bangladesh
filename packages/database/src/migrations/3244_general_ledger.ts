import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    create schema accounting;
    create table accounting.accounts (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      code text not null check (code ~ '^[A-Z0-9][A-Z0-9.-]{0,31}$'),
      name text not null check (length(btrim(name)) between 1 and 160),
      class text not null check (class in ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
      created_at timestamptz not null default now(),
      unique (organization_id,id), unique (organization_id,code)
    );
    create table accounting.periods (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      label text not null check (length(btrim(label)) between 1 and 100),
      starts_on date not null,
      ends_on date not null check (ends_on>=starts_on),
      closed_at timestamptz,
      closed_by uuid references iam.users(id),
      check ((closed_at is null) = (closed_by is null)),
      unique (organization_id,id)
    );
    create index accounting_period_ranges on accounting.periods(organization_id,starts_on,ends_on);
    create table accounting.journals (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      period_id uuid not null,
      accounting_date date not null,
      currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
      description text not null check (length(btrim(description)) between 4 and 500),
      created_by uuid not null references iam.users(id),
      posted_at timestamptz,
      created_at timestamptz not null default now(),
      unique (organization_id,id),
      foreign key (organization_id,period_id) references accounting.periods(organization_id,id)
    );
    create index accounting_journal_history on accounting.journals(organization_id,accounting_date desc,id desc);
    create table accounting.lines (
      organization_id uuid not null,
      journal_id uuid not null,
      position smallint not null check (position between 1 and 100),
      account_id uuid not null,
      amount numeric(20,4) not null check (amount <> 0),
      primary key (organization_id,journal_id,position),
      foreign key (organization_id,journal_id) references accounting.journals(organization_id,id),
      foreign key (organization_id,account_id) references accounting.accounts(organization_id,id)
    );

    create function accounting.reject_change() returns trigger language plpgsql as $$
    begin
      raise exception 'Accounting evidence is immutable' using errcode='23514',constraint='finance_accounting_immutable';
    end $$;
    create trigger accounting_account_history before update or delete on accounting.accounts
      for each row execute function accounting.reject_change();
    create trigger accounting_line_history before update or delete on accounting.lines
      for each row execute function accounting.reject_change();
    create trigger accounting_period_history before delete on accounting.periods
      for each row execute function accounting.reject_change();
    create trigger accounting_journal_history before delete on accounting.journals
      for each row execute function accounting.reject_change();
    create trigger accounting_no_truncate before truncate on accounting.accounts
      for each statement execute function accounting.reject_change();
    create trigger accounting_no_truncate before truncate on accounting.periods
      for each statement execute function accounting.reject_change();
    create trigger accounting_no_truncate before truncate on accounting.journals
      for each statement execute function accounting.reject_change();
    create trigger accounting_no_truncate before truncate on accounting.lines
      for each statement execute function accounting.reject_change();

    create function accounting.guard_period() returns trigger language plpgsql as $$
    begin
      if tg_op='INSERT' then
        perform pg_advisory_xact_lock(hashtextextended('accounting.period.' || new.organization_id,0));
        if new.closed_at is not null or exists (
          select 1 from accounting.periods p where p.organization_id=new.organization_id
            and p.starts_on<=new.ends_on and p.ends_on>=new.starts_on
        ) then
          raise exception 'Overlapping or already closed accounting period'
            using errcode='23514',constraint='finance_accounting_period_overlap';
        end if;
      elsif old.closed_at is not null or new.closed_at is null
        or (to_jsonb(old)-'closed_at'-'closed_by')<>(to_jsonb(new)-'closed_at'-'closed_by') then
        raise exception 'Only open periods can be closed'
          using errcode='23514',constraint='finance_accounting_period_immutable';
      end if;
      return new;
    end $$;
    create trigger accounting_period_guard before insert or update on accounting.periods
      for each row execute function accounting.guard_period();

    create function accounting.guard_journal() returns trigger language plpgsql as $$
    declare period accounting.periods%rowtype;
    begin
      if tg_op='INSERT' then
        select * into period from accounting.periods p
          where p.organization_id=new.organization_id and p.id=new.period_id for share;
        if not found or period.closed_at is not null or new.posted_at is not null or
          new.accounting_date not between period.starts_on and period.ends_on then
          raise exception 'An open accounting period must contain the journal date'
            using errcode='23514',constraint='finance_accounting_period_closed';
        end if;
      elsif old.posted_at is not null or new.posted_at is null
        or (to_jsonb(old)-'posted_at')<>(to_jsonb(new)-'posted_at') then
        raise exception 'Posted journal evidence is immutable'
          using errcode='23514',constraint='finance_accounting_journal_immutable';
      end if;
      return new;
    end $$;
    create trigger accounting_journal_guard before insert or update on accounting.journals
      for each row execute function accounting.guard_journal();

    create function accounting.guard_line_insert() returns trigger language plpgsql as $$
    begin
      if not exists (select 1 from accounting.journals journal
        where journal.organization_id=new.organization_id and journal.id=new.journal_id
        and journal.posted_at is null for update) then
        raise exception 'A posted journal cannot accept additional lines'
          using errcode='23514',constraint='finance_accounting_posted_lines';
      end if;
      return new;
    end $$;
    create trigger accounting_line_insert before insert on accounting.lines
      for each row execute function accounting.guard_line_insert();

    create function accounting.assert_posted_balance() returns trigger language plpgsql as $$
    declare total numeric;
    declare accounts integer;
    begin
      select sum(amount),count(distinct account_id) into total,accounts
        from accounting.lines where organization_id=new.organization_id and journal_id=new.id;
      if accounts<2 or total<>0 or not exists (select 1 from accounting.journals
        where organization_id=new.organization_id and id=new.id and posted_at is not null) then
        raise exception 'A journal must be posted with equal debits and credits across distinct accounts'
          using errcode='23514',constraint='finance_accounting_journal_balance';
      end if;
      return null;
    end $$;
    create constraint trigger accounting_journal_balanced after insert on accounting.journals
      deferrable initially deferred for each row execute function accounting.assert_posted_balance();

    insert into iam.capability_definitions(capability_code,domain,description,sensitivity) values
      ('finance.accounting.view','finance','View chart of accounts, manual journals and trial balance.','RESTRICTED'),
      ('finance.accounting.post','finance','Maintain the chart of accounts and post manual journals.','HIGH'),
      ('finance.accounting.close','finance','Configure and close accounting periods.','HIGH')
    on conflict do nothing;
    insert into iam.membership_capability_grants(membership_id,capability_code)
      select id, capability from iam.organization_memberships
      cross join (values ('finance.accounting.view'),('finance.accounting.post'),('finance.accounting.close')) as c(capability)
      where membership_type='OWNER' and status='ACTIVE' on conflict do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve accounting records.');
}
