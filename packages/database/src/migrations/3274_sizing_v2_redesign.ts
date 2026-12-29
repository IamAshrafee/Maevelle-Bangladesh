import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Sizing V2 redesign — additive, production-safe migration.
 *
 * Introduces the simplified two-table Size Guide model (`sizing.guides` and
 * `sizing.guide_versions`) alongside direct Category and Product assignments.
 * Legacy sizing tables remain intact until a separate follow-up cleanup
 * migration so production data and rollback safety are preserved.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create schema if not exists sizing;

    create table if not exists sizing.guides (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      name text not null check (length(trim(name)) between 1 and 160),
      description text,
      status text not null default 'ACTIVE' check (status in ('ACTIVE', 'ARCHIVED')),
      measurement_basis text not null default 'GARMENT'
        check (measurement_basis in ('GARMENT', 'BODY', 'PRODUCT')),
      default_unit text not null default 'inch'
        check (default_unit in ('inch', 'cm', 'mm', 'm')),
      diagram_media_id uuid,
      current_published_version_id uuid,
      draft_version_id uuid,
      created_by uuid references iam.users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      version bigint not null default 1 check (version >= 1),

      unique (id, organization_id),

      constraint guides_diagram_media_fk
        foreign key (organization_id, diagram_media_id)
        references media.media_assets (organization_id, id)
        on delete set null (diagram_media_id)
    );

    create table if not exists sizing.guide_versions (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      guide_id uuid not null,
      version_number integer not null check (version_number >= 1),
      status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
      lock_version bigint not null default 1 check (lock_version >= 1),
      fit_notes text,
      instructions text,
      content_json jsonb not null default '{"sections":[]}'::jsonb,
      created_by uuid references iam.users(id),
      created_at timestamptz not null default now(),
      published_by uuid references iam.users(id),
      published_at timestamptz,

      unique (guide_id, version_number),
      unique (id, guide_id, organization_id),

      constraint guide_versions_guide_fk
        foreign key (guide_id, organization_id)
        references sizing.guides (id, organization_id)
        on delete restrict,

      constraint guide_versions_publish_state_check
        check (
          (status = 'PUBLISHED' and published_at is not null)
          or status = 'DRAFT'
        )
    );

    create unique index if not exists guide_versions_one_draft_per_guide
      on sizing.guide_versions (guide_id)
      where status = 'DRAFT';

    create index if not exists guides_org_status_updated
      on sizing.guides (organization_id, status, updated_at desc, id);

    create index if not exists guides_org_name_lower
      on sizing.guides (organization_id, lower(name));

    create index if not exists guide_versions_guide_published
      on sizing.guide_versions (organization_id, guide_id, version_number desc, id)
      where status = 'PUBLISHED';

    do $$
    begin
      if not exists (
        select 1 from pg_constraint
        where conrelid = 'sizing.guides'::regclass
          and conname = 'guides_current_published_version_fk'
      ) then
        alter table sizing.guides
          add constraint guides_current_published_version_fk
          foreign key (current_published_version_id, id, organization_id)
          references sizing.guide_versions (id, guide_id, organization_id)
          on delete restrict;
      end if;

      if not exists (
        select 1 from pg_constraint
        where conrelid = 'sizing.guides'::regclass
          and conname = 'guides_draft_version_fk'
      ) then
        alter table sizing.guides
          add constraint guides_draft_version_fk
          foreign key (draft_version_id, id, organization_id)
          references sizing.guide_versions (id, guide_id, organization_id)
          on delete set null (draft_version_id);
      end if;
    end $$;

    -- Immutable guard: published versions cannot be modified or deleted.
    create or replace function sizing.prevent_published_guide_version_mutation()
    returns trigger
    language plpgsql
    as $$
    begin
      if old.status = 'PUBLISHED' then
        raise exception 'Published size guide versions are immutable.'
          using errcode = '22023';
      end if;
      return case when tg_op = 'DELETE' then old else new end;
    end;
    $$;

    drop trigger if exists guide_versions_immutable_trigger on sizing.guide_versions;
    create trigger guide_versions_immutable_trigger
      before update or delete on sizing.guide_versions
      for each row
      execute function sizing.prevent_published_guide_version_mutation();

    -- Additive Category sizing columns
    alter table catalog.categories
      add column if not exists expects_size_guide boolean not null default false,
      add column if not exists default_guide_id uuid;

    do $$
    begin
      if not exists (
        select 1 from pg_constraint
        where conrelid = 'catalog.categories'::regclass
          and conname = 'categories_default_guide_v2_fk'
      ) then
        alter table catalog.categories
          add constraint categories_default_guide_v2_fk
          foreign key (default_guide_id, organization_id)
          references sizing.guides (id, organization_id)
          on delete set null (default_guide_id);
      end if;
    end $$;

    create index if not exists categories_default_guide_v2
      on catalog.categories (organization_id, default_guide_id)
      where default_guide_id is not null;

    -- Additive Product sizing columns
    alter table catalog.products
      add column if not exists size_guide_mode text not null default 'INHERIT',
      add column if not exists size_guide_id uuid,
      add column if not exists size_option_axis_id uuid,
      add column if not exists fit_feedback text,
      add column if not exists model_note text;

    do $$
    begin
      if not exists (
        select 1 from pg_constraint
        where conrelid = 'catalog.products'::regclass
          and conname = 'products_size_guide_mode_check'
      ) then
        alter table catalog.products
          add constraint products_size_guide_mode_check
          check (size_guide_mode in ('INHERIT', 'CUSTOM', 'NONE'));
      end if;

      if not exists (
        select 1 from pg_constraint
        where conrelid = 'catalog.products'::regclass
          and conname = 'products_fit_feedback_check'
      ) then
        alter table catalog.products
          add constraint products_fit_feedback_check
          check (fit_feedback is null or fit_feedback in ('RUNS_SMALL', 'TRUE_TO_SIZE', 'RUNS_LARGE'));
      end if;

      if not exists (
        select 1 from pg_constraint
        where conrelid = 'catalog.products'::regclass
          and conname = 'products_size_guide_v2_fk'
      ) then
        alter table catalog.products
          add constraint products_size_guide_v2_fk
          foreign key (size_guide_id, organization_id)
          references sizing.guides (id, organization_id)
          on delete set null (size_guide_id);
      end if;

      if not exists (
        select 1 from pg_constraint
        where conrelid = 'catalog.products'::regclass
          and conname = 'products_size_guide_consistency_check'
      ) then
        alter table catalog.products
          add constraint products_size_guide_consistency_check
          check (
            (size_guide_mode = 'CUSTOM' and size_guide_id is not null)
            or (size_guide_mode in ('INHERIT', 'NONE') and size_guide_id is null)
          );
      end if;
    end $$;

    create index if not exists products_size_guide_v2
      on catalog.products (organization_id, size_guide_id)
      where size_guide_id is not null;

    create index if not exists products_size_guide_mode_v2
      on catalog.products (organization_id, size_guide_mode, status);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Sizing v2 migration is forward-only to preserve historical guide versions.');
}
