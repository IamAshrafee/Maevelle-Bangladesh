import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

const tables = [
  ['orders', 'orders', 'ORD'],
  ['customers', 'customers', 'CUS'],
  ['catalog', 'products', 'PRD'],
  ['payments', 'payments', 'PAY'],
  ['payments', 'refunds', 'RFD'],
] as const;

/** Additive expansion. Existing rows are filled by the separate bounded backfill. */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table platform.display_reference_reservations (
      organization_id uuid not null references platform.organizations(id),
      entity_type text not null check (entity_type in ('ORD','CUS','PRD','PAY','RFD')),
      entity_id uuid not null,
      reference text not null check (reference ~ '^(ORD|CUS|PRD|PAY|RFD)-[BCDFGHJKMNPQRTVWXY346789]{12}$'),
      primary key (organization_id, entity_type, reference),
      unique (organization_id, entity_type, entity_id),
      check (left(reference,3) = entity_type)
    );
    create function platform.generate_display_reference(prefix text) returns text language plpgsql volatile as $generator$
    declare
      alphabet constant text := 'BCDFGHJKMNPQRTVWXY346789';
      bytes bytea;
      suffix text := '';
      i integer;
    begin
      while length(suffix) < 12 loop
        bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
        for i in 0..15 loop
          -- UUID version and variant bytes are not uniformly random.
          if i not in (6,8) and pg_catalog.get_byte(bytes,i) < 240 then
            suffix := suffix || pg_catalog.substr(alphabet, (pg_catalog.get_byte(bytes,i) % 24) + 1, 1);
            exit when length(suffix) = 12;
          end if;
        end loop;
      end loop;
      return prefix || '-' || suffix;
    end $generator$;
    create function platform.assign_display_reference() returns trigger language plpgsql as $body$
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
  for (const [schema, table, prefix] of tables) {
    await sql`alter table ${sql.table(`${schema}.${table}`)} add column display_reference text`.execute(
      db,
    );
    await sql`create unique index ${sql.id(`${table}_display_reference_unique`)} on ${sql.table(`${schema}.${table}`)} (organization_id,display_reference)`.execute(
      db,
    );
    await sql`create trigger display_reference_assignment before insert or update on ${sql.table(`${schema}.${table}`)} for each row execute function platform.assign_display_reference(${sql.lit(prefix)})`.execute(
      db,
    );
  }
}

export async function down(): Promise<void> {
  throw new Error('Display references are durable; use a forward repair.');
}
