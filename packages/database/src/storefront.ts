import { sql, type Kysely } from 'kysely';
import type { PublicAnnouncementDto, StorefrontContextDto } from '@maevelle/contracts';

import { publicAnnouncements } from './announcement-reads.js';
import { catalogProductHasCoherentActiveVariants } from './catalog-variant-integrity.js';
import type { DatabaseSchema } from './index.js';
import { merchandisingRead } from './merchandising/shared.js';
import { categoryTreeSql } from './storefront-categories.js';

export type {
  StorefrontCategoryDto as PublicCategory,
  StorefrontSearchItemDto as StorefrontSearchItem,
  StorefrontSearchResultDto as StorefrontSearchResult,
} from '@maevelle/contracts';
export { listPublicCategories, resolvePublicCategory } from './storefront-categories.js';
export { searchStorefront, searchStorefrontSuggestions, type StorefrontDiscoveryQuery } from './storefront-discovery.js';

export async function resolveStorefrontContext(
  db: Kysely<DatabaseSchema>,
  organizationCode: string,
  includeAnnouncements = false,
): Promise<StorefrontContextDto | undefined> {
  const announcementColumn = includeAnnouncements
    ? sql`, ${publicAnnouncements(sql.ref('organization.id'))} as announcements`
    : sql``;
  const result = await sql<{
    organization_id: string;
    display_name: string;
    default_currency: string;
    default_locale: string;
    storefront_profile: Record<string, unknown> | null;
    announcements?: PublicAnnouncementDto[];
  }>`
    select organization.id::text as organization_id,organization.display_name,
      organization.default_currency,organization.default_locale,profile.storefront_profile
      ${announcementColumn}
    from platform.organizations organization
    left join settings.organization_profiles profile on profile.organization_id=organization.id
    where organization.code=${organizationCode} and organization.status='ACTIVE'
    limit 1
  `.execute(db);
  const row = result.rows[0];
  if (!row) return undefined;
  const profile = row.storefront_profile ?? {};
  const publicStoreName = profile.publicStoreName;
  const announcement = profile.announcement;
  return {
    organizationId: row.organization_id,
    storeName:
      typeof publicStoreName === 'string' && publicStoreName.trim()
        ? publicStoreName.trim()
        : row.display_name,
    currency: row.default_currency,
    locale: row.default_locale,
    ...(includeAnnouncements ? { announcements: row.announcements ?? [] } : {}),
    ...(typeof announcement === 'string' && announcement.trim()
      ? { announcement: announcement.trim() }
      : {}),
  };
}

async function rebuildStorefrontSearchInTransaction(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<number> {
  await sql`delete from search.catalog_documents where organization_id=${organizationId}`.execute(
    db,
  );
  const inserted = await sql<{ product_id: string }>`
      with recursive category_tree as (${categoryTreeSql(organizationId)})
      insert into search.catalog_documents(
        organization_id,product_id,handle,title,description,search_text,category_ids,
        minimum_price,currency_code,available,published_at,projection_version
      )
      select p.organization_id,p.id,p.handle,p.title,p.description,
        normalize(concat_ws(' ',p.title,p.description,string_agg(distinct v.sku,' '),string_agg(distinct c.name,' '))),
        coalesce(array_agg(distinct pc.category_id) filter(where pc.category_id is not null),'{}'),
        min(pd.amount),min(pd.currency_code),
        coalesce(bool_or(level.sellable_quantity-level.reserved_quantity>0),false),p.published_at,1
      from catalog.products p
      left join catalog.product_variants v on v.product_id=p.id and v.status='ACTIVE'
      left join catalog.product_categories pc on pc.product_id=p.id
      left join category_tree c on c.id=pc.category_id and c.visible
      left join pricing.price_definitions pd on pd.variant_id=v.id and pd.organization_id=p.organization_id
        and pd.status='ACTIVE' and pd.effective_from<=now() and (pd.effective_to is null or pd.effective_to>now())
      left join inventory.inventory_items item on item.variant_id=v.id and item.organization_id=p.organization_id
      left join inventory.inventory_levels level on level.inventory_item_id=item.id and level.organization_id=p.organization_id
      where p.organization_id=${organizationId} and p.status='ACTIVE' and p.publication_status='PUBLISHED'
        and ${catalogProductHasCoherentActiveVariants(
          sql.ref('p.organization_id'),
          sql.ref('p.id'),
        )}
      group by p.organization_id,p.id,p.handle,p.title,p.description,p.published_at
      returning product_id
    `.execute(db);
  return inserted.rows.length;
}

/** Rebuild is deterministic and safe to repeat; source domains are never modified. */
export async function rebuildStorefrontSearch(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<number> {
  return db
    .transaction()
    .execute((transaction) => rebuildStorefrontSearchInTransaction(transaction, organizationId));
}

export async function resolveProductRedirect(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  oldHandle: string,
): Promise<string | undefined> {
  const result = await sql<{ handle: string }>`
    select product.handle from catalog.product_handle_history history
    join catalog.products product on product.id=history.product_id and product.organization_id=history.organization_id
    where history.organization_id=${organizationId} and history.old_handle=${oldHandle}
      and product.status='ACTIVE' and product.publication_status='PUBLISHED'
      and ${catalogProductHasCoherentActiveVariants(sql.ref('product.organization_id'), sql.ref('product.id'))}
    limit 1
  `.execute(db);
  return result.rows[0]?.handle;
}

const projectionEvents = sql`(
      event.event_type like 'catalog.product.%'
      or event.event_type = 'catalog.category.updated'
      or event.event_type like 'pricing.price_definition.%'
      or event.event_type in (
        'inventory.adjusted', 'inventory.condition_moved', 'inventory.reservation.created',
        'inventory.reservation.released', 'inventory.stocktake.posted',
        'warehouse.transfer.dispatched', 'warehouse.transfer.partially_received',
        'warehouse.transfer.received', 'receiving.inbound_receipt.posted',
        'fulfillment.dispatched', 'returns.received'
      )
    )`;

export async function readStorefrontSearchBacklog(db: Kysely<DatabaseSchema>) {
  const sampleLimit = 250;
  return merchandisingRead(db, async (tx) => {
    const { rows: [sample] } = await sql<{ count: number; oldest: number }>`
      select count(*)::int count,
        coalesce(greatest(0, extract(epoch from statement_timestamp() - min(occurred_at))), 0)::float8 oldest
      from (
        select event.occurred_at
        from platform.outbox_events event
        left join search.projection_receipts receipt on receipt.source_event_id=event.id
        where receipt.source_event_id is null and ${projectionEvents}
        order by event.occurred_at,event.id limit ${sampleLimit + 1}
      ) pending
    `.execute(tx);
    return {
      pendingInSample: Math.min(sample?.count ?? 0, sampleLimit),
      hasMore: (sample?.count ?? 0) > sampleLimit,
      oldestAgeSeconds: Math.floor(sample?.oldest ?? 0),
    };
  });
}

/** Incremental worker consumption is idempotent; rebuilding remains the recovery path. */
export async function processStorefrontSearchOutbox(
  db: Kysely<DatabaseSchema>,
  limit = 25,
): Promise<number> {
  const pending = await sql<{ id: string; organization_id: string }>`
    select event.id::text,event.organization_id::text
    from platform.outbox_events event
    left join search.projection_receipts receipt on receipt.source_event_id=event.id
    where receipt.source_event_id is null and ${projectionEvents}
    order by event.occurred_at,event.id limit ${limit}
  `.execute(db);
  let processed = 0;
  const byOrganization = new Map<string, string[]>();
  for (const event of pending.rows)
    byOrganization.set(event.organization_id, [
      ...(byOrganization.get(event.organization_id) ?? []),
      event.id,
    ]);
  for (const [organizationId, eventIds] of byOrganization) {
    processed += await db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${organizationId}, 811))`.execute(tx);
      const stillPending = await sql<{
        id: string;
      }>`select event.id::text from platform.outbox_events event left join search.projection_receipts receipt on receipt.source_event_id = event.id where event.organization_id = ${organizationId} and event.id in (${sql.join(eventIds.map((id) => sql`${id}::bigint`))}) and receipt.source_event_id is null order by event.id`.execute(
        tx,
      );
      if (!stillPending.rows.length) return 0;
      await rebuildStorefrontSearchInTransaction(tx, organizationId);
      let claimed = 0;
      for (const event of stillPending.rows) {
        const receipt =
          await sql`insert into search.projection_receipts(source_event_id,organization_id) values(${event.id}::bigint,${organizationId}::uuid) on conflict do nothing`.execute(
            tx,
          );
        claimed += Number(receipt.numAffectedRows ?? 0);
      }
      return claimed;
    });
  }
  return processed;
}
