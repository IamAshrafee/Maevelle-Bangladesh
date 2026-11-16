import type { MerchandisingPublicationDto, MerchandisingPreviewDto } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { CatalogDomainError } from '../catalog.js';
import { catalogProductHasCoherentActiveVariants } from '../catalog-variant-integrity.js';
import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent } from '../platform.js';
import { categoryTreeSql } from '../storefront-categories.js';

export type MerchandisingDb = Kysely<DatabaseSchema>;
export type MerchandisingActor = { organizationId: string; actorId: string };
export type PublicationAction = 'publish' | 'unpublish';
type PreviewIssue = MerchandisingPreviewDto['issues'][number];

export const publicProductEligibility = sql`
  product.status = 'ACTIVE' and product.publication_status = 'PUBLISHED'
  and coalesce(${catalogProductHasCoherentActiveVariants(sql.ref('product.organization_id'), sql.ref('product.id'))}, false)
`;

export function withinMerchandisingTransaction<T>(
  db: MerchandisingDb,
  run: (tx: MerchandisingDb) => Promise<T>,
): Promise<T> {
  return db.isTransaction ? run(db) : db.transaction().execute(run);
}

export async function merchandisingRead<T>(
  db: MerchandisingDb,
  run: (tx: MerchandisingDb) => Promise<T>,
) {
  if (db.isTransaction) return run(db);
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(async (tx) => {
      await sql`select set_config('statement_timeout', '4s', true), set_config('jit', 'off', true)`.execute(
        tx,
      );
      return run(tx);
    });
}

export function publicationDto(
  version: string | null,
  at: Date | null,
): MerchandisingPublicationDto | null {
  return version !== null && at !== null
    ? { version: Number(version), publishedAt: at.toISOString() }
    : null;
}

export function expectVersion(version: number, expected: number) {
  if (version !== expected) {
    throw new CatalogDomainError('STALE_VERSION', 'Reload the draft before saving or publishing.', {
      version,
    });
  }
}

export function isPublishReplay(
  version: number,
  publishedVersion: string | null,
  expected: number,
) {
  return (
    publishedVersion !== null &&
    Number(publishedVersion) === version &&
    (expected === version || expected === version - 1)
  );
}

export function validateProductOrder(ids: readonly string[], limit: number, field = 'productIds') {
  const normalized = ids.map((id) => id.toLowerCase());
  if (normalized.length > limit || new Set(normalized).size !== normalized.length) {
    throw new CatalogDomainError('VALIDATION_FAILED', `Choose up to ${limit} distinct products.`, {
      field,
    });
  }
  return normalized;
}

export async function lockProducts(
  db: MerchandisingDb,
  organizationId: string,
  ids: readonly string[],
  mode: 'draft' | 'publish' | 'reference',
) {
  if (!ids.length) return;
  const lock = { draft: sql`for update`, publish: sql`for share`, reference: sql`for key share` }[
    mode
  ];
  await sql`select id from catalog.products where organization_id = ${organizationId}
    and id = any(${ids}::uuid[]) order by id ${lock}`.execute(db);
}

export async function requireOwnedProducts(
  db: MerchandisingDb,
  organizationId: string,
  ids: readonly string[],
) {
  if (!ids.length) return;
  const { rows } = await sql<{ id: string }>`
    select id from catalog.products where organization_id = ${organizationId} and id = any(${ids}::uuid[])
  `.execute(db);
  const owned = new Set(rows.map(({ id }) => id));
  const invalid = ids.filter((id) => !owned.has(id));
  if (invalid.length) {
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Some products were not found in this organization.',
      {
        field: 'productIds',
        productIds: invalid,
      },
    );
  }
}

export async function productIssues(
  db: MerchandisingDb,
  organizationId: string,
  ids: readonly string[],
  categoryId: string | null = null,
  field = 'productIds',
): Promise<PreviewIssue[]> {
  const { rows } = await sql<{ id: string; category_visible: boolean }>`
    with recursive category_tree as (${categoryTreeSql(organizationId)}),
    visible_scope as (
      select id from category_tree where visible and ${categoryId}::uuid = any(lineage)
    ),
    valid as (
      select product.id from catalog.products product
      where product.organization_id = ${organizationId} and product.id = any(${ids}::uuid[])
        and ${publicProductEligibility}
        and exists (select 1 from platform.organizations where id = ${organizationId} and status = 'ACTIVE')
        and (${categoryId}::uuid is null or exists (
          select 1 from catalog.product_categories assignment join visible_scope on visible_scope.id = assignment.category_id
          where assignment.organization_id = ${organizationId} and assignment.product_id = product.id
        ))
    )
    select valid.id, true category_visible from valid
    union all
    select ${categoryId}::uuid, false
    where ${categoryId}::uuid is not null and not exists (
      select 1 from visible_scope where id = ${categoryId}::uuid
    )
  `.execute(db);
  const valid = new Set(rows.filter((row) => row.category_visible).map(({ id }) => id));
  const issues: PreviewIssue[] = ids
    .filter((id) => !valid.has(id))
    .map((id) => ({ field, code: 'INELIGIBLE_PRODUCT', id }));
  if (categoryId && rows.some((row) => !row.category_visible)) {
    issues.unshift({ field: 'categoryId', code: 'HIDDEN_CATEGORY', id: categoryId });
  }
  return issues;
}

export function requireNoIssues(issues: readonly PreviewIssue[]) {
  if (issues.length) {
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Resolve the ineligible selections before publishing.',
      { issues },
    );
  }
}

export async function recordMerchandisingEvent(
  db: MerchandisingDb,
  input: MerchandisingActor & {
    action: string;
    target: 'collection' | 'ranking' | 'homepage';
    targetId: string;
    version: number;
    summary?: Record<string, unknown>;
    release?: boolean;
  },
) {
  const targetType = `catalog.merchandising.${input.target}`;
  const action = `${targetType}.${input.action}`;
  const metadata = { version: input.version, ...input.summary };
  await appendAuditEvent(db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorType: 'USER',
    action,
    targetType,
    targetId: input.targetId,
    metadata,
  });
  if (!input.release) return;
  // Public reads consult released rows directly. This event is a post-commit invalidation boundary.
  await sql`
    insert into platform.outbox_events
      (organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at)
    values (${input.organizationId}, ${action}, 1, ${targetType}, ${input.targetId}, ${input.version},
      ${JSON.stringify({ id: input.targetId, ...metadata })}::jsonb, now())
  `.execute(db);
}

export function paginated<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
  totalItems: number,
) {
  return {
    items,
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
  };
}
