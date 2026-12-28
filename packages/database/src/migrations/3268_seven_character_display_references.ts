import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

const tables = [
  ['orders.orders', 'ORD'],
  ['customers.customers', 'CUS'],
  ['catalog.products', 'PRD'],
  ['payments.payments', 'PAY'],
  ['payments.refunds', 'RFD'],
] as const;

/** Run in the migrator transaction, with writes stopped until all references agree. */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  for (const [table] of tables) {
    await sql`lock table ${sql.table(table)} in access exclusive mode`.execute(db);
  }
  await sql`lock table platform.display_reference_reservations in access exclusive mode`.execute(
    db,
  );
  for (const [table] of tables) {
    await sql`alter table ${sql.table(table)} disable trigger display_reference_assignment`.execute(
      db,
    );
    await sql`update ${sql.table(table)} set display_reference = null where display_reference is not null`.execute(
      db,
    );
  }
  await sql`
    delete from platform.display_reference_reservations;
    alter table platform.display_reference_reservations
      drop constraint display_reference_reservations_reference_check;
    alter table platform.display_reference_reservations
      add constraint display_reference_reservations_reference_check
      check (reference ~ '^(ORD|CUS|PRD|PAY|RFD)-[BCDFGHJKMNPQRTVWXY346789]{7}$');
    create or replace function platform.generate_display_reference(prefix text)
    returns text language plpgsql volatile as $generator$
    declare
      alphabet constant text := 'BCDFGHJKMNPQRTVWXY346789';
      bytes bytea;
      suffix text := '';
      i integer;
    begin
      while length(suffix) < 7 loop
        bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
        for i in 0..15 loop
          if i not in (6,8) and pg_catalog.get_byte(bytes,i) < 240 then
            suffix := suffix || pg_catalog.substr(alphabet, (pg_catalog.get_byte(bytes,i) % 24) + 1, 1);
            exit when length(suffix) = 7;
          end if;
        end loop;
      end loop;
      return prefix || '-' || suffix;
    end $generator$;
    create or replace function platform.assign_display_reference() returns trigger language plpgsql as $body$
    declare
      candidate text;
      attempt integer;
      inserted text;
    begin
      if tg_op = 'UPDATE' and old.display_reference is not null then
        if new.display_reference is distinct from old.display_reference or new.organization_id is distinct from old.organization_id or new.id is distinct from old.id then
          raise exception 'Display references are immutable' using errcode = '23514';
        end if;
        return new;
      end if;
      if new.display_reference is not null then
        raise exception 'Display references are assigned by the database' using errcode = '23514';
      end if;
      for attempt in 1..8 loop
        candidate := platform.generate_display_reference(tg_argv[0]);
        insert into platform.display_reference_reservations (organization_id,entity_type,entity_id,reference)
        values (new.organization_id,tg_argv[0],new.id,candidate)
        on conflict do nothing returning reference into inserted;
        if inserted is not null then
          new.display_reference := inserted;
          return new;
        end if;
        select reference into inserted from platform.display_reference_reservations
          where organization_id=new.organization_id and entity_type=tg_argv[0] and entity_id=new.id;
        if inserted is not null then
          new.display_reference := inserted;
          return new;
        end if;
      end loop;
      raise exception 'Display reference allocation exhausted' using errcode = '23505';
    end $body$;
  `.execute(db);
  for (const [table] of tables) {
    await sql`alter table ${sql.table(table)} enable trigger display_reference_assignment`.execute(
      db,
    );
    await sql`update ${sql.table(table)} set display_reference = null where display_reference is null`.execute(
      db,
    );
  }
}

export async function down(): Promise<void> {
  throw new Error('Display reference conversion requires forward repair or database restore.');
}
