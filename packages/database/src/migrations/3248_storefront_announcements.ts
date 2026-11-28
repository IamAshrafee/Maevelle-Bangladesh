import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    create table promotions.storefront_announcements (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references platform.organizations(id) on delete cascade,
      draft jsonb not null check (jsonb_typeof(draft) = 'object'),
      published jsonb check (jsonb_typeof(published) = 'object'),
      starts_at timestamptz,
      ends_at timestamptz,
      scheduled jsonb check (jsonb_typeof(scheduled) = 'object'),
      scheduled_starts_at timestamptz,
      scheduled_ends_at timestamptz,
      paused boolean not null default false,
      display_order integer not null default 0 check (display_order >= 0),
      version integer not null default 1 check (version >= 1),
      updated_at timestamptz not null default now(),
      updated_by text,
      check ((published is null) = (starts_at is null)),
      check (ends_at is null or (starts_at is not null and ends_at > starts_at)),
      check ((scheduled is null) = (scheduled_starts_at is null)),
      check (scheduled_ends_at is null or
        (scheduled_starts_at is not null and scheduled_ends_at > scheduled_starts_at)),
      check (not paused or published is not null or scheduled is not null)
    );
    create index storefront_announcements_admin on promotions.storefront_announcements
      (organization_id, updated_at desc, id);
    create index storefront_announcements_public on promotions.storefront_announcements
      (organization_id, display_order, id)
      where (published is not null or scheduled is not null) and not paused;
    create table promotions.storefront_announcement_bars (
      organization_id uuid primary key references platform.organizations(id) on delete cascade,
      hidden boolean not null,
      version integer not null check (version >= 1)
    );

    insert into iam.capability_definitions (capability_code, domain, description, sensitivity)
    values
      ('promotions.announcements.view', 'promotions', 'View storefront announcements.', 'INTERNAL'),
      ('promotions.announcements.edit', 'promotions', 'Create and edit storefront announcement drafts.', 'INTERNAL'),
      ('promotions.announcements.publish', 'promotions', 'Publish and control storefront announcements.', 'HIGH');

    with legacy as (
      select organization_id,
        jsonb_build_object('text', btrim(storefront_profile->>'announcement'), 'link', null) as copy
      from settings.organization_profiles
      where jsonb_typeof(storefront_profile->'announcement') = 'string'
        and btrim(storefront_profile->>'announcement') <> ''
    )
    insert into promotions.storefront_announcements (organization_id, draft, published, starts_at)
    select organization_id, copy, copy, now() from legacy;

    insert into promotions.storefront_announcements (organization_id, draft, display_order)
    select organization.id, jsonb_build_object('text', message.copy, 'link', null), message.position
    from platform.organizations organization
    cross join (values
      ('Complimentary Express Delivery across Bangladesh on orders over ৳3,000', 1),
      ('Fast Delivery · Dhaka Next-Day & Nationwide within 2–3 Days', 2),
      ('Cash on Delivery & Instant bKash / Nagad with zero extra fees', 3)
    ) message(copy, position)
    where organization.status = 'ACTIVE';
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve published announcements and drafts.');
}
