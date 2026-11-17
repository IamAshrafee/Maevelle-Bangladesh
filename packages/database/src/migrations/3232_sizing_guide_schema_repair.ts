import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  // Some databases recorded 0300 before the guide and assignment fields were added to it.
  await sql`
    alter table sizing.size_guides
      add column if not exists kind text not null default 'CUSTOM_FIT_GUIDE'
        check (kind in ('APPAREL_SIZE_CHART', 'FOOTWEAR_SIZE_CHART', 'WEARABLE_FIT_GUIDE', 'CUSTOM_FIT_GUIDE')),
      add column if not exists measurement_basis text
        check (measurement_basis in ('BODY', 'GARMENT', 'PRODUCT'));

    update sizing.size_guides guide
    set measurement_basis = domain.subject_type
    from sizing.sizing_domains domain
    where guide.measurement_basis is null and domain.id = guide.sizing_domain_id
      and domain.organization_id = guide.organization_id;

    alter table sizing.size_guides alter column measurement_basis set not null;

    alter table sizing.product_size_configurations
      add column if not exists guide_outcome text check (guide_outcome in ('INHERIT', 'DIRECT', 'NONE')),
      add column if not exists no_guide_reason text,
      add column if not exists assignment_origin text check (assignment_origin in ('MANUAL', 'SUPPLY_PURCHASE')),
      add column if not exists source_purchase_id uuid,
      add column if not exists assigned_by_actor_id uuid references iam.users(id),
      add column if not exists assigned_at timestamptz,
      add column if not exists version bigint not null default 1 check (version >= 1),
      add column if not exists updated_at timestamptz not null default now();

    -- Preserve explicit legacy guides without inventing a purchase, operator, or assignment date.
    update sizing.product_size_configurations
    set guide_outcome = case when size_guide_id is null then 'INHERIT' else 'DIRECT' end,
      assignment_origin = case when size_guide_id is not null then 'MANUAL' end
    where guide_outcome is null;

    alter table sizing.product_size_configurations
      alter column guide_outcome set default 'INHERIT',
      alter column guide_outcome set not null;

    do $repair$
    begin
      if not exists (
        select from pg_constraint
        where conrelid = 'sizing.product_size_configurations'::regclass
          and conname = 'product_size_configurations_organization_id_product_id_key'
      ) then
        alter table sizing.product_size_configurations add unique (organization_id, product_id);
      end if;

      if not exists (
        select from pg_constraint
        where conrelid = 'sizing.product_size_configurations'::regclass
          and conname = 'product_size_configurations_assignment_provenance_check'
      ) then
        alter table sizing.product_size_configurations
          add constraint product_size_configurations_assignment_provenance_check check (
            (guide_outcome in ('INHERIT', 'NONE') and size_guide_id is null
              and assignment_origin is null and source_purchase_id is null)
            or (guide_outcome = 'DIRECT' and size_guide_id is not null and assignment_origin is not null
              and (assignment_origin = 'SUPPLY_PURCHASE') = (source_purchase_id is not null))
          );
      end if;

      if not exists (
        select from pg_constraint
        where conrelid = 'sizing.product_size_configurations'::regclass
          and conname = 'product_size_configurations_no_guide_reason_check'
      ) then
        alter table sizing.product_size_configurations
          add constraint product_size_configurations_no_guide_reason_check check (
            (guide_outcome = 'NONE' and length(trim(no_guide_reason)) > 0)
            or (guide_outcome <> 'NONE' and no_guide_reason is null)
          );
      end if;

      if to_regclass('sizing.size_guide_revision_columns') is null then
        create table sizing.size_guide_revision_columns (
          id uuid primary key default uuidv7(),
          organization_id uuid not null references platform.organizations(id),
          revision_id uuid not null,
          measurement_definition_id uuid not null,
          display_name text not null,
          position integer not null default 0,
          unique (id, organization_id),
          unique (revision_id, measurement_definition_id),
          unique (revision_id, position),
          constraint size_guide_revision_columns_revision_fk
            foreign key (revision_id, organization_id)
            references sizing.size_guide_revisions (id, organization_id) on delete restrict,
          constraint size_guide_revision_columns_definition_fk
            foreign key (measurement_definition_id, organization_id)
            references sizing.measurement_definitions (id, organization_id) on delete restrict
        );

        insert into sizing.size_guide_revision_columns
          (organization_id, revision_id, measurement_definition_id, display_name, position)
        select organization_id, revision_id, definition_id, name,
          (row_number() over (partition by revision_id order by sort_order, name, definition_id) - 1)::integer
        from (
          select distinct row.organization_id, row.revision_id, definition.id as definition_id,
            definition.name, definition.sort_order
          from sizing.size_guide_measurements measurement
          join sizing.size_guide_rows row
            on row.id = measurement.row_id and row.organization_id = measurement.organization_id
          join sizing.measurement_definitions definition
            on definition.id = measurement.measurement_definition_id
            and definition.organization_id = measurement.organization_id
        ) legacy_columns;
      end if;
    end $repair$;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Sizing guide schema repair is forward-only.');
}
