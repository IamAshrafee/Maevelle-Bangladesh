import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table catalog.category_path_history (
      organization_id uuid not null,
      old_path text not null,
      category_id uuid not null,
      primary key (organization_id, old_path),
      foreign key (organization_id, category_id)
        references catalog.categories(organization_id, id) on delete cascade
    );
    create index category_path_history_category
      on catalog.category_path_history(organization_id, category_id);

    create function catalog.capture_category_paths() returns trigger language plpgsql as $$
    begin
      if tg_op = 'UPDATE' and
        (old.handle, old.parent_category_id, old.status)
          is not distinct from (new.handle, new.parent_category_id, new.status)
      then
        return new;
      end if;

      -- Serialize topology changes, including writes from the preceding API release.
      perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 3228));
      if tg_op = 'INSERT' then
        return new;
      end if;

      if new.parent_category_id is distinct from old.parent_category_id and exists (
        with recursive lineage as (
          select id, parent_category_id from catalog.categories
          where organization_id = new.organization_id and id = new.parent_category_id
          union
          select parent.id, parent.parent_category_id from catalog.categories parent
          join lineage on lineage.parent_category_id = parent.id
          where parent.organization_id = new.organization_id
        )
        select 1 from lineage where id = old.id
      ) then
        raise check_violation using message = 'Category placement would create a cycle.',
          constraint = 'catalog_category_path_cycle';
      end if;

      if (old.handle, old.parent_category_id) is distinct from (new.handle, new.parent_category_id) then
        with recursive lineage as (
          select id, parent_category_id, handle path, status = 'ACTIVE' visible
          from catalog.categories where organization_id = old.organization_id and id = old.id
          union all
          select parent.id, parent.parent_category_id, parent.handle || '/' || lineage.path,
            lineage.visible and parent.status = 'ACTIVE'
          from lineage join catalog.categories parent on parent.id = lineage.parent_category_id
          where parent.organization_id = old.organization_id
        ), subtree as (
          select old.id id, path from lineage where parent_category_id is null and visible
          union all
          select child.id, subtree.path || '/' || child.handle
          from subtree join catalog.categories child on child.parent_category_id = subtree.id
          where child.organization_id = old.organization_id and child.status = 'ACTIVE'
        )
        insert into catalog.category_path_history (organization_id, old_path, category_id)
        select old.organization_id, path, id from subtree where octet_length(path) <= 2048
        on conflict (organization_id, old_path) do update set category_id = excluded.category_id;
      end if;

      return new;
    end;
    $$;
    create trigger catalog_category_paths
      before insert or update of handle, parent_category_id, status on catalog.categories
      for each row execute function catalog.capture_category_paths();
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Category path history has no automatic down migration.');
}
