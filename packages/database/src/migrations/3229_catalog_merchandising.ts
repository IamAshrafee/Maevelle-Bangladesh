import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table catalog.products
      add column first_publication_known boolean not null default false,
      add column first_published_at timestamptz,
      add check (first_publication_known or first_published_at is null);
    alter table catalog.products alter column first_publication_known set default true;
    create function catalog.capture_first_publication() returns trigger language plpgsql as $$
    begin
      if new.first_publication_known and new.first_published_at is null
          and new.status = 'ACTIVE' and new.publication_status = 'PUBLISHED' then
        new.first_published_at := clock_timestamp();
      end if;
      return new;
    end;
    $$;
    create trigger capture_first_publication before insert or update of status, publication_status
      on catalog.products for each row execute function catalog.capture_first_publication();

    create table catalog.collection_publications (
      organization_id uuid not null,
      collection_id uuid not null,
      handle text not null,
      name text not null,
      description text,
      position integer not null check (position >= 0),
      version bigint,
      published_at timestamptz,
      primary key (organization_id, collection_id),
      check ((version is null) = (published_at is null)),
      foreign key (organization_id, collection_id)
        references catalog.collections(organization_id, id)
    );
    create unique index collection_publications_handle on catalog.collection_publications (organization_id, handle) where version is not null;
    create index collection_publications_directory
      on catalog.collection_publications (organization_id, position, name, collection_id)
      where version is not null;

    create table catalog.collection_publication_products (
      organization_id uuid not null,
      collection_id uuid not null,
      product_id uuid not null,
      position integer not null check (position >= 0),
      primary key (organization_id, collection_id, product_id),
      unique (organization_id, collection_id, position),
      foreign key (organization_id, collection_id)
        references catalog.collection_publications(organization_id, collection_id) on delete cascade,
      foreign key (organization_id, product_id)
        references catalog.products(organization_id, id)
    );
    create index collection_publication_products_product
      on catalog.collection_publication_products (organization_id, product_id, collection_id);

    create table catalog.collection_public_handles (
      organization_id uuid not null,
      handle text not null,
      collection_id uuid not null,
      primary key (organization_id, handle),
      foreign key (organization_id, collection_id)
        references catalog.collections(organization_id, id)
    );
    create index collection_public_handles_collection
      on catalog.collection_public_handles (organization_id, collection_id);

    -- Preserve existing PDP matching as a baseline without granting collection publication.
    insert into catalog.collection_publications
      (organization_id, collection_id, handle, name, description, position)
    select organization_id, id, handle, name, description, position
    from catalog.collections where status = 'ACTIVE';
    insert into catalog.collection_publication_products
      (organization_id, collection_id, product_id, position)
    select item.organization_id, item.collection_id, item.product_id,
      row_number() over (partition by item.organization_id, item.collection_id
        order by item.position, item.product_id) - 1
    from catalog.product_collections item join catalog.collection_publications publication
      using (organization_id, collection_id);

    create table catalog.merchandising_rankings (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      category_id uuid,
      version bigint not null default 0 check (version >= 0),
      published_version bigint,
      published_at timestamptz,
      unique (organization_id, id),
      unique nulls not distinct (organization_id, category_id),
      check ((published_version is null) = (published_at is null)),
      check (published_version <= version),
      foreign key (organization_id, category_id) references catalog.categories(organization_id, id)
    );
    create table catalog.merchandising_ranking_products (
      organization_id uuid not null,
      ranking_id uuid not null,
      released boolean not null,
      product_id uuid not null,
      position integer not null check (position between 0 and 49),
      primary key (organization_id, ranking_id, released, product_id),
      unique (organization_id, ranking_id, released, position),
      foreign key (organization_id, ranking_id)
        references catalog.merchandising_rankings(organization_id, id) on delete cascade,
      foreign key (organization_id, product_id) references catalog.products(organization_id, id)
    );
    create index merchandising_ranking_products_product
      on catalog.merchandising_ranking_products (organization_id, product_id);

    create table catalog.homepage_merchandising (
      organization_id uuid primary key references platform.organizations(id),
      version bigint not null default 0 check (version >= 0),
      published_version bigint,
      published_at timestamptz,
      check ((published_version is null) = (published_at is null)),
      check (published_version <= version)
    );
    create table catalog.homepage_merchandising_sections (
      organization_id uuid not null references catalog.homepage_merchandising(organization_id),
      released boolean not null,
      id uuid not null,
      position integer not null check (position between 0 and 11),
      title text not null check (length(trim(title)) between 1 and 160),
      description text check (length(description) <= 1000),
      enabled boolean not null,
      product_limit integer not null check (product_limit between 1 and 24),
      source_type text not null check (source_type in ('COLLECTION', 'AUTOMATIC', 'FEATURED')),
      collection_id uuid,
      automatic_source text check (automatic_source in ('NEW_ARRIVALS', 'SALE')),
      primary key (organization_id, released, id),
      unique (organization_id, released, position),
      check ((source_type = 'COLLECTION') = (collection_id is not null)),
      check ((source_type = 'AUTOMATIC') = (automatic_source is not null)),
      foreign key (organization_id, collection_id) references catalog.collections(organization_id, id)
    );
    create index homepage_merchandising_sections_collection
      on catalog.homepage_merchandising_sections (organization_id, collection_id)
      where collection_id is not null;
    create table catalog.homepage_merchandising_products (
      organization_id uuid not null,
      released boolean not null,
      section_id uuid not null,
      product_id uuid not null,
      position integer not null check (position between 0 and 49),
      primary key (organization_id, released, section_id, product_id),
      unique (organization_id, released, section_id, position),
      foreign key (organization_id, released, section_id)
        references catalog.homepage_merchandising_sections(organization_id, released, id) on delete cascade,
      foreign key (organization_id, product_id) references catalog.products(organization_id, id)
    );
    create index homepage_merchandising_products_product
      on catalog.homepage_merchandising_products (organization_id, product_id);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Merchandising publication history requires a forward repair or backup restore.');
}
