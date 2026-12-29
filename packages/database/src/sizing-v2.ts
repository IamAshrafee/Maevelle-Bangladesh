import { createHash } from 'node:crypto';

import { sql, type Kysely } from 'kysely';

import {
  detectSizeOptionAxis,
  instantiateTemplateContent,
  matchProductOptionsToGuide,
  summarizeGuideCoverage,
  validateSizeGuideContent,
  type CategorySizingDefaultRowDto,
  type CreateSizeGuideV2Input,
  type GuidePublicationState,
  type GuideStatus,
  type MeasurementBasis,
  type ProductFitFeedback,
  type ProductSizeGuideMode,
  type ProductSizeGuideSummaryDto,
  type PublicSizeGuideV2Dto,
  type SizeGuideArchiveImpactDto,
  type SizeGuideContent,
  type SizeGuideDetailV2Dto,
  type SizeGuidePublishConflictDto,
  type SizeGuidePublishPreviewV2Dto,
  type SizeGuideSummaryV2Dto,
  type SizeGuideUsageDto,
  type SizeGuideVersionDetailDto,
  type SizeGuideVersionSummaryDto,
  type SizingAttentionItemV2Dto,
  type SizingUnit,
  type UpdateCategorySizingDefaultInput,
  type UpdateProductSizeGuideInput,
  type UpdateSizeGuideV2Input,
} from '@maevelle/contracts/sizing';

import type { DatabaseSchema } from './index.js';
import { claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';

export type SizingV2ErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'VERSION_CONFLICT'
  | 'CONFLICT'
  | 'INVALID_STATE';

export class SizingV2Error extends Error {
  public readonly code: SizingV2ErrorCode;

  public constructor(code: SizingV2ErrorCode, message: string) {
    super(message);
    this.name = 'SizingV2Error';
    this.code = code;
  }
}

function withTx<T>(
  db: Kysely<DatabaseSchema>,
  fn: (trx: Kysely<DatabaseSchema>) => Promise<T>,
): Promise<T> {
  if ('isTransaction' in db && (db as { isTransaction?: boolean }).isTransaction) {
    return fn(db);
  }
  return db.transaction().execute(fn);
}

function num(value: string | number): number {
  return typeof value === 'number' ? value : Number(value);
}

function derivePublicationState(
  publishedId: string | null,
  draftId: string | null,
): GuidePublicationState {
  if (publishedId && draftId) return 'UNPUBLISHED_CHANGES';
  if (publishedId) return 'PUBLISHED';
  return 'DRAFT';
}

function parseContentJson(raw: unknown): SizeGuideContent {
  if (raw && typeof raw === 'object' && 'sections' in raw && Array.isArray((raw as SizeGuideContent).sections)) {
    return raw as SizeGuideContent;
  }
  return { sections: [] };
}

async function resolveActorId(db: Kysely<DatabaseSchema>, actorId?: string | null): Promise<string | null> {
  if (!actorId || actorId === '00000000-0000-0000-0000-000000000000') return null;
  const result = await sql<{ id: string }>`
    select id::text from iam.users where id = ${actorId}::uuid limit 1
  `.execute(db);
  return result.rows[0]?.id ?? null;
}

async function audit(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await sql`
    insert into audit.audit_events (
      organization_id, actor_type, actor_id, action, target_type, target_id, metadata
    ) values (
      ${input.organizationId},
      ${input.actorId ? 'USER' : 'SYSTEM'},
      ${input.actorId},
      ${input.action},
      ${input.targetType},
      ${input.targetId}::uuid,
      ${input.metadata ? JSON.stringify(input.metadata) : null}
    )
  `.execute(db);
}

async function assertDiagramMedia(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  mediaId: string | null | undefined,
): Promise<void> {
  if (!mediaId) return;
  const result = await sql<{ id: string }>`
    select id::text from media.media_assets
    where organization_id = ${organizationId}
      and id = ${mediaId}::uuid
      and asset_type = 'IMAGE'
      and visibility_class = 'PUBLIC'
      and status <> 'DELETED'
    limit 1
  `.execute(db);
  if (!result.rows[0]) {
    throw new SizingV2Error(
      'VALIDATION_ERROR',
      'Selected diagram must be a public image asset in your Media Library.',
    );
  }
}

function diagramUrlFor(mediaId: string | null): string | null {
  return mediaId ? `/api/media/public/${encodeURIComponent(mediaId)}?rendition=pdp` : null;
}

// ─── Category inheritance helper ──────────────────────────────────────────────

interface CategoryNodeRow {
  id: string;
  name: string;
  handle: string;
  parent_category_id: string | null;
  status: string;
  expects_size_guide: boolean;
  default_guide_id: string | null;
  default_guide_name: string | null;
  default_guide_status: GuideStatus | null;
  default_guide_published_id: string | null;
  product_count: string | number;
}

async function loadCategoryNodes(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly CategoryNodeRow[]> {
  const result = await sql<CategoryNodeRow>`
    select
      c.id::text,
      c.name,
      c.handle,
      c.parent_category_id::text,
      c.status,
      c.expects_size_guide,
      c.default_guide_id::text,
      g.name as default_guide_name,
      g.status as default_guide_status,
      g.current_published_version_id::text as default_guide_published_id,
      coalesce(pc.cnt, 0) as product_count
    from catalog.categories c
    left join sizing.guides g
      on g.id = c.default_guide_id and g.organization_id = c.organization_id
    left join (
      select primary_category_id as category_id, count(*)::integer as cnt
      from catalog.products
      where organization_id = ${organizationId}
        and status <> 'ARCHIVED'
        and primary_category_id is not null
      group by primary_category_id
    ) pc on pc.category_id = c.id
    where c.organization_id = ${organizationId}
      and c.status <> 'ARCHIVED'
    order by c.name asc, c.id asc
  `.execute(db);
  return result.rows;
}

function buildCategoryIndex(nodes: readonly CategoryNodeRow[]) {
  return new Map(nodes.map((n) => [n.id, n]));
}

function resolveCategoryDefaultGuide(
  categoryId: string | null,
  categoryMap: ReadonlyMap<string, CategoryNodeRow>,
): {
  categoryId: string | null;
  categoryName: string | null;
  expectsSizeGuide: boolean;
  guideId: string | null;
  guideName: string | null;
  guidePublished: boolean;
  inheritedFromId: string | null;
  inheritedFromName: string | null;
} {
  if (!categoryId) {
    return {
      categoryId: null,
      categoryName: null,
      expectsSizeGuide: false,
      guideId: null,
      guideName: null,
      guidePublished: false,
      inheritedFromId: null,
      inheritedFromName: null,
    };
  }

  const visited = new Set<string>();
  let cursor = categoryMap.get(categoryId) ?? null;
  let expectsSizeGuide = false;
  let isAncestor = false;

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    if (cursor.expects_size_guide) expectsSizeGuide = true;

    if (cursor.default_guide_id) {
      const published =
        cursor.default_guide_status === 'ACTIVE' && Boolean(cursor.default_guide_published_id);
      return {
        categoryId: cursor.id,
        categoryName: cursor.name,
        expectsSizeGuide,
        guideId: cursor.default_guide_id,
        guideName: cursor.default_guide_name,
        guidePublished: published,
        inheritedFromId: isAncestor ? cursor.id : null,
        inheritedFromName: isAncestor ? cursor.name : null,
      };
    }
    cursor = cursor.parent_category_id ? (categoryMap.get(cursor.parent_category_id) ?? null) : null;
    isAncestor = true;
  }

  const direct = categoryMap.get(categoryId);
  return {
    categoryId: direct?.id ?? null,
    categoryName: direct?.name ?? null,
    expectsSizeGuide,
    guideId: null,
    guideName: null,
    guidePublished: false,
    inheritedFromId: null,
    inheritedFromName: null,
  };
}

function buildCategoryPath(
  node: CategoryNodeRow,
  categoryMap: ReadonlyMap<string, CategoryNodeRow>,
): { path: string; depth: number } {
  const parts: string[] = [];
  const visited = new Set<string>();
  let cursor: CategoryNodeRow | null = node;
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = cursor.parent_category_id ? (categoryMap.get(cursor.parent_category_id) ?? null) : null;
  }
  return { path: parts.join(' / '), depth: Math.max(0, parts.length - 1) };
}

// ─── Product axes loader ──────────────────────────────────────────────────────

interface ProductAxisData {
  productId: string;
  axes: {
    id: string;
    code: string;
    name: string;
    values: { id: string; label: string }[];
  }[];
}

async function loadProductAxesMap(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productIds: readonly string[],
): Promise<Map<string, ProductAxisData['axes']>> {
  const result = new Map<string, ProductAxisData['axes']>();
  if (productIds.length === 0) return result;

  const rows = await sql<{
    product_id: string;
    axis_id: string;
    axis_code: string;
    axis_name: string;
    value_id: string;
    value_label: string;
  }>`
    select
      a.product_id::text,
      a.id::text as axis_id,
      a.code as axis_code,
      a.name as axis_name,
      v.id::text as value_id,
      v.display_value as value_label
    from catalog.product_option_axes a
    join catalog.product_option_values v
      on v.option_axis_id = a.id
     and v.organization_id = a.organization_id
     and v.status = 'ACTIVE'
    where a.organization_id = ${organizationId}
      and a.product_id = any(${productIds}::uuid[])
    order by a.position asc, a.id asc, v.position asc, v.id asc
  `.execute(db);

  for (const row of rows.rows) {
    let axes = result.get(row.product_id);
    if (!axes) {
      axes = [];
      result.set(row.product_id, axes);
    }
    let axis = axes.find((a) => a.id === row.axis_id);
    if (!axis) {
      axis = { id: row.axis_id, code: row.axis_code, name: row.axis_name, values: [] };
      axes.push(axis);
    }
    axis.values.push({ id: row.value_id, label: row.value_label });
  }

  return result;
}

// ─── Guide queries & mutations ────────────────────────────────────────────────

export async function listGuidesV2(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    page?: number;
    pageSize?: number;
    status?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
    pubState?: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED_CHANGES' | 'ALL';
    search?: string;
    sort?: 'UPDATED_DESC' | 'NAME_ASC' | 'USAGE_DESC';
  },
): Promise<{ items: readonly SizeGuideSummaryV2Dto[]; totalItems: number }> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));
  const offset = (page - 1) * pageSize;
  const status = input.status ?? 'ACTIVE';
  const pubState = input.pubState ?? 'ALL';
  const search = input.search?.trim() ? `%${input.search.trim()}%` : null;

  const orderClause =
    input.sort === 'NAME_ASC'
      ? sql`lower(g.name) asc, g.id asc`
      : input.sort === 'USAGE_DESC'
        ? sql`(coalesce(pc.cnt, 0) + coalesce(cc.cnt, 0)) desc, g.updated_at desc, g.id asc`
        : sql`g.updated_at desc, g.id asc`;

  const whereParts = [sql`g.organization_id = ${input.organizationId}`];
  if (status !== 'ALL') whereParts.push(sql`g.status = ${status}`);
  if (search) whereParts.push(sql`(g.name ilike ${search} or coalesce(g.description, '') ilike ${search})`);
  if (pubState === 'DRAFT') {
    whereParts.push(sql`g.current_published_version_id is null`);
  } else if (pubState === 'PUBLISHED') {
    whereParts.push(sql`g.current_published_version_id is not null and g.draft_version_id is null`);
  } else if (pubState === 'UNPUBLISHED_CHANGES') {
    whereParts.push(sql`g.current_published_version_id is not null and g.draft_version_id is not null`);
  }

  const whereSql = sql.join(whereParts, sql` and `);

  const countRes = await sql<{ total: string | number }>`
    select count(*)::integer as total from sizing.guides g where ${whereSql}
  `.execute(db);
  const totalItems = num(countRes.rows[0]?.total ?? 0);

  const rows = await sql<{
    id: string;
    name: string;
    description: string | null;
    status: GuideStatus;
    measurement_basis: MeasurementBasis;
    default_unit: SizingUnit;
    diagram_media_id: string | null;
    current_published_version_id: string | null;
    draft_version_id: string | null;
    content_json: unknown;
    product_count: string | number;
    category_count: string | number;
    updated_at: Date | string;
  }>`
    select
      g.id::text,
      g.name,
      g.description,
      g.status,
      g.measurement_basis,
      g.default_unit,
      g.diagram_media_id::text,
      g.current_published_version_id::text,
      g.draft_version_id::text,
      coalesce(draft.content_json, pub.content_json, '{"sections":[]}'::jsonb) as content_json,
      coalesce(pc.cnt, 0) as product_count,
      coalesce(cc.cnt, 0) as category_count,
      g.updated_at
    from sizing.guides g
    left join sizing.guide_versions draft on draft.id = g.draft_version_id
    left join sizing.guide_versions pub on pub.id = g.current_published_version_id
    left join (
      select size_guide_id, count(*)::integer as cnt
      from catalog.products
      where organization_id = ${input.organizationId}
        and status <> 'ARCHIVED'
        and size_guide_mode = 'CUSTOM'
        and size_guide_id is not null
      group by size_guide_id
    ) pc on pc.size_guide_id = g.id
    left join (
      select default_guide_id, count(*)::integer as cnt
      from catalog.categories
      where organization_id = ${input.organizationId}
        and status <> 'ARCHIVED'
        and default_guide_id is not null
      group by default_guide_id
    ) cc on cc.default_guide_id = g.id
    where ${whereSql}
    order by ${orderClause}
    limit ${pageSize} offset ${offset}
  `.execute(db);

  const items: SizeGuideSummaryV2Dto[] = rows.rows.map((row) => {
    const content = parseContentJson(row.content_json);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      status: row.status,
      measurementBasis: row.measurement_basis,
      defaultUnit: row.default_unit,
      diagramMediaId: row.diagram_media_id,
      diagramImageUrl: diagramUrlFor(row.diagram_media_id),
      publicationState: derivePublicationState(
        row.current_published_version_id,
        row.draft_version_id,
      ),
      sectionCount: content.sections.length,
      sizeSummary: summarizeGuideCoverage(content),
      productCount: num(row.product_count),
      categoryCount: num(row.category_count),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  });

  return { items, totalItems };
}

async function fetchGuideVersionDetail(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  versionId: string | null,
): Promise<SizeGuideVersionDetailDto | null> {
  if (!versionId) return null;
  const res = await sql<{
    id: string;
    version_number: number;
    status: 'DRAFT' | 'PUBLISHED';
    lock_version: string | number;
    fit_notes: string | null;
    instructions: string | null;
    content_json: unknown;
    published_at: Date | string | null;
    published_by_name: string | null;
    created_at: Date | string;
  }>`
    select
      v.id::text,
      v.version_number,
      v.status,
      v.lock_version,
      v.fit_notes,
      v.instructions,
      v.content_json,
      v.published_at,
      u.name as published_by_name,
      v.created_at
    from sizing.guide_versions v
    left join iam.users u on u.id = v.published_by
    where v.organization_id = ${organizationId}
      and v.id = ${versionId}::uuid
    limit 1
  `.execute(db);
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    versionNumber: num(row.version_number),
    status: row.status,
    lockVersion: num(row.lock_version),
    fitNotes: row.fit_notes,
    instructions: row.instructions,
    content: parseContentJson(row.content_json),
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    publishedByName: row.published_by_name,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function getGuideDetailV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  guideId: string,
): Promise<SizeGuideDetailV2Dto | null> {
  const headRes = await sql<{
    id: string;
    name: string;
    description: string | null;
    status: GuideStatus;
    measurement_basis: MeasurementBasis;
    default_unit: SizingUnit;
    diagram_media_id: string | null;
    current_published_version_id: string | null;
    draft_version_id: string | null;
    version: string | number;
    created_at: Date | string;
    updated_at: Date | string;
  }>`
    select
      id::text,
      name,
      description,
      status,
      measurement_basis,
      default_unit,
      diagram_media_id::text,
      current_published_version_id::text,
      draft_version_id::text,
      version,
      created_at,
      updated_at
    from sizing.guides
    where organization_id = ${organizationId}
      and id = ${guideId}::uuid
    limit 1
  `.execute(db);

  const head = headRes.rows[0];
  if (!head) return null;

  const [published, draft, historyRes, usageCounts] = await Promise.all([
    fetchGuideVersionDetail(db, organizationId, head.current_published_version_id),
    fetchGuideVersionDetail(db, organizationId, head.draft_version_id),
    sql<{
      id: string;
      version_number: number;
      status: 'DRAFT' | 'PUBLISHED';
      lock_version: string | number;
      fit_notes: string | null;
      instructions: string | null;
      content_json: unknown;
      published_at: Date | string | null;
      published_by_name: string | null;
      created_at: Date | string;
    }>`
      select
        v.id::text,
        v.version_number,
        v.status,
        v.lock_version,
        v.fit_notes,
        v.instructions,
        v.content_json,
        v.published_at,
        u.name as published_by_name,
        v.created_at
      from sizing.guide_versions v
      left join iam.users u on u.id = v.published_by
      where v.organization_id = ${organizationId}
        and v.guide_id = ${guideId}::uuid
      order by v.version_number desc
      limit 50
    `.execute(db),
    countGuideUsage(db, organizationId, guideId),
  ]);

  const history: SizeGuideVersionSummaryDto[] = historyRes.rows.map((row) => {
    const content = parseContentJson(row.content_json);
    const rowCount = content.sections.reduce((sum, s) => sum + s.rows.length, 0);
    return {
      id: row.id,
      versionNumber: num(row.version_number),
      status: row.status,
      lockVersion: num(row.lock_version),
      fitNotes: row.fit_notes,
      instructions: row.instructions,
      sectionCount: content.sections.length,
      rowCount,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
      publishedByName: row.published_by_name,
      createdAt: new Date(row.created_at).toISOString(),
    };
  });

  return {
    id: head.id,
    name: head.name,
    description: head.description,
    status: head.status,
    measurementBasis: head.measurement_basis,
    defaultUnit: head.default_unit,
    diagramMediaId: head.diagram_media_id,
    diagramImageUrl: diagramUrlFor(head.diagram_media_id),
    publicationState: derivePublicationState(
      head.current_published_version_id,
      head.draft_version_id,
    ),
    version: num(head.version),
    currentPublishedVersion: published,
    draftVersion: draft,
    history,
    directProductCount: usageCounts.directProductCount,
    inheritedProductCount: usageCounts.inheritedProductCount,
    categoryCount: usageCounts.categoryCount,
    createdAt: new Date(head.created_at).toISOString(),
    updatedAt: new Date(head.updated_at).toISOString(),
  };
}

async function countGuideUsage(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  guideId: string,
): Promise<{
  directProductCount: number;
  inheritedProductCount: number;
  categoryCount: number;
  inheritedCategoryIds: readonly string[];
}> {
  const [catNodes, directRes, inheritRes] = await Promise.all([
    loadCategoryNodes(db, organizationId),
    sql<{ cnt: string | number }>`
      select count(*)::integer as cnt
      from catalog.products
      where organization_id = ${organizationId}
        and status <> 'ARCHIVED'
        and size_guide_mode = 'CUSTOM'
        and size_guide_id = ${guideId}::uuid
    `.execute(db),
    sql<{ primary_category_id: string | null }>`
      select primary_category_id::text
      from catalog.products
      where organization_id = ${organizationId}
        and status <> 'ARCHIVED'
        and size_guide_mode = 'INHERIT'
        and primary_category_id is not null
    `.execute(db),
  ]);

  const catMap = buildCategoryIndex(catNodes);
  const directCategoryIds = catNodes
    .filter((c) => c.default_guide_id === guideId)
    .map((c) => c.id);

  let inheritedProductCount = 0;
  for (const prod of inheritRes.rows) {
    const resolved = resolveCategoryDefaultGuide(prod.primary_category_id, catMap);
    if (resolved.guideId === guideId) inheritedProductCount += 1;
  }

  return {
    directProductCount: num(directRes.rows[0]?.cnt ?? 0),
    inheritedProductCount,
    categoryCount: directCategoryIds.length,
    inheritedCategoryIds: directCategoryIds,
  };
}

export async function createGuideV2(
  db: Kysely<DatabaseSchema>,
  input: CreateSizeGuideV2Input & {
    organizationId: string;
    actorId: string;
  },
): Promise<{ id: string; draftVersionId: string }> {
  const name = input.name.trim();
  if (!name) throw new SizingV2Error('VALIDATION_ERROR', 'Guide name is required.');

  const resolvedFromTemplate = input.templateId
    ? instantiateTemplateContent(input.templateId)
    : null;

  const content = input.content ?? resolvedFromTemplate?.content ?? { sections: [] };
  const measurementBasis =
    input.measurementBasis ?? resolvedFromTemplate?.measurementBasis ?? 'GARMENT';
  const defaultUnit = input.defaultUnit ?? resolvedFromTemplate?.defaultUnit ?? 'inch';

  const validationErrors = validateSizeGuideContent(content, { requirePublishable: false });
  if (validationErrors.length > 0) {
    throw new SizingV2Error('VALIDATION_ERROR', validationErrors[0]!);
  }

  return withTx(db, async (trx) => {
    let idempotencyRecordId: string | undefined;
    if (input.idempotencyKey) {
      const fingerprint = createHash('sha256')
        .update(JSON.stringify([name, measurementBasis, defaultUnit, input.templateId ?? null]))
        .digest('hex');
      try {
        const claim = await claimIdempotencyRecord(trx, {
          organizationId: input.organizationId,
          principalType: 'USER',
          principalId: input.actorId,
          operationType: 'sizing.v2.guide.create',
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: fingerprint,
        });
        if (!claim.created) {
          const replay = await sql<{ safe_response: { id: string; draftVersionId: string } }>`
            select safe_response from platform.idempotency_records
            where id = ${claim.id} and status = 'SUCCEEDED'
          `.execute(trx);
          if (replay.rows[0]?.safe_response) return replay.rows[0].safe_response;
          throw new SizingV2Error('CONFLICT', 'This guide creation is already in progress.');
        }
        idempotencyRecordId = claim.id;
      } catch (err) {
        if (err instanceof IdempotencyKeyReuseError) {
          throw new SizingV2Error('CONFLICT', err.message);
        }
        throw err;
      }
    }

    await assertDiagramMedia(trx, input.organizationId, input.diagramMediaId);
    const actor = await resolveActorId(trx, input.actorId);

    const guideRes = await sql<{ id: string }>`
      insert into sizing.guides (
        organization_id, name, description, measurement_basis, default_unit, diagram_media_id, created_by
      ) values (
        ${input.organizationId},
        ${name},
        ${input.description?.trim() || null},
        ${measurementBasis},
        ${defaultUnit},
        ${input.diagramMediaId ?? null}::uuid,
        ${actor}
      )
      returning id::text
    `.execute(trx);
    const guideId = guideRes.rows[0]!.id;

    const versionRes = await sql<{ id: string }>`
      insert into sizing.guide_versions (
        organization_id, guide_id, version_number, status, lock_version, fit_notes, instructions, content_json, created_by
      ) values (
        ${input.organizationId},
        ${guideId}::uuid,
        1,
        'DRAFT',
        1,
        ${input.fitNotes?.trim() || null},
        ${input.instructions?.trim() || null},
        ${JSON.stringify(content)}::jsonb,
        ${actor}
      )
      returning id::text
    `.execute(trx);
    const draftVersionId = versionRes.rows[0]!.id;

    await sql`
      update sizing.guides
      set draft_version_id = ${draftVersionId}::uuid
      where id = ${guideId}::uuid and organization_id = ${input.organizationId}
    `.execute(trx);

    await audit(trx, {
      organizationId: input.organizationId,
      actorId: actor,
      action: 'SIZING_GUIDE_CREATED',
      targetType: 'SIZE_GUIDE_V2',
      targetId: guideId,
      metadata: { name, measurementBasis, defaultUnit, templateId: input.templateId ?? null },
    });

    const response = { id: guideId, draftVersionId };
    if (idempotencyRecordId) {
      await sql`
        update platform.idempotency_records
        set status = 'SUCCEEDED',
            safe_response = ${JSON.stringify(response)}::jsonb,
            result_entity_type = 'sizing.guide',
            result_entity_id = ${guideId}::uuid,
            completed_at = now()
        where id = ${idempotencyRecordId}
      `.execute(trx);
    }
    return response;
  });
}

export async function updateGuideV2(
  db: Kysely<DatabaseSchema>,
  input: UpdateSizeGuideV2Input & {
    organizationId: string;
    guideId: string;
    actorId: string;
  },
): Promise<SizeGuideDetailV2Dto> {
  if (input.content) {
    const errors = validateSizeGuideContent(input.content, { requirePublishable: false });
    if (errors.length > 0) throw new SizingV2Error('VALIDATION_ERROR', errors[0]!);
  }

  await withTx(db, async (trx) => {
    const headRes = await sql<{
      id: string;
      status: GuideStatus;
      version: string | number;
      current_published_version_id: string | null;
      draft_version_id: string | null;
    }>`
      select
        id::text,
        status,
        version,
        current_published_version_id::text,
        draft_version_id::text
      from sizing.guides
      where organization_id = ${input.organizationId}
        and id = ${input.guideId}::uuid
      for update
    `.execute(trx);

    const head = headRes.rows[0];
    if (!head) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
    if (head.status !== 'ACTIVE') {
      throw new SizingV2Error('INVALID_STATE', 'Restore this guide before making changes.');
    }
    if (
      input.expectedHeadVersion !== undefined &&
      num(head.version) !== input.expectedHeadVersion
    ) {
      throw new SizingV2Error(
        'VERSION_CONFLICT',
        'This guide was updated in another tab. Reload to get the latest changes.',
      );
    }

    if (input.diagramMediaId !== undefined) {
      await assertDiagramMedia(trx, input.organizationId, input.diagramMediaId);
    }

    const metaChanged =
      input.name !== undefined ||
      input.description !== undefined ||
      input.measurementBasis !== undefined ||
      input.defaultUnit !== undefined ||
      input.diagramMediaId !== undefined;

    if (input.name !== undefined && !input.name.trim()) {
      throw new SizingV2Error('VALIDATION_ERROR', 'Guide name cannot be empty.');
    }

    const draftTouched =
      input.content !== undefined ||
      input.fitNotes !== undefined ||
      input.instructions !== undefined;

    let draftVersionId = head.draft_version_id;
    const actor = await resolveActorId(trx, input.actorId);

    if (draftTouched) {
      if (!draftVersionId) {
        // Clone current published version into a new working draft
        const source = head.current_published_version_id
          ? await fetchGuideVersionDetail(trx, input.organizationId, head.current_published_version_id)
          : null;
        const maxRes = await sql<{ max_v: number }>`
          select coalesce(max(version_number), 0)::integer as max_v
          from sizing.guide_versions
          where organization_id = ${input.organizationId} and guide_id = ${input.guideId}::uuid
        `.execute(trx);
        const nextVersionNumber = (maxRes.rows[0]?.max_v ?? 0) + 1;

        const createdDraft = await sql<{ id: string }>`
          insert into sizing.guide_versions (
            organization_id, guide_id, version_number, status, lock_version,
            fit_notes, instructions, content_json, created_by
          ) values (
            ${input.organizationId},
            ${input.guideId}::uuid,
            ${nextVersionNumber},
            'DRAFT',
            1,
            ${input.fitNotes !== undefined ? (input.fitNotes?.trim() || null) : (source?.fitNotes ?? null)},
            ${input.instructions !== undefined ? (input.instructions?.trim() || null) : (source?.instructions ?? null)},
            ${JSON.stringify(input.content ?? source?.content ?? { sections: [] })}::jsonb,
            ${actor}
          )
          returning id::text
        `.execute(trx);
        draftVersionId = createdDraft.rows[0]!.id;
      } else {
        const draftRes = await sql<{ lock_version: string | number }>`
          select lock_version
          from sizing.guide_versions
          where organization_id = ${input.organizationId}
            and id = ${draftVersionId}::uuid
            and status = 'DRAFT'
          for update
        `.execute(trx);
        const draft = draftRes.rows[0];
        if (!draft) throw new SizingV2Error('CONFLICT', 'Working draft is no longer editable.');
        if (
          input.expectedDraftLockVersion !== undefined &&
          num(draft.lock_version) !== input.expectedDraftLockVersion
        ) {
          throw new SizingV2Error(
            'VERSION_CONFLICT',
            'Someone updated this draft in another tab. Reload to get the latest changes.',
          );
        }

        await sql`
          update sizing.guide_versions
          set
            fit_notes = case when ${input.fitNotes !== undefined} then ${input.fitNotes?.trim() || null} else fit_notes end,
            instructions = case when ${input.instructions !== undefined} then ${input.instructions?.trim() || null} else instructions end,
            content_json = case when ${input.content !== undefined} then ${JSON.stringify(input.content ?? { sections: [] })}::jsonb else content_json end,
            lock_version = lock_version + 1
          where organization_id = ${input.organizationId}
            and id = ${draftVersionId}::uuid
        `.execute(trx);
      }
    }

    if (metaChanged || draftVersionId !== head.draft_version_id || draftTouched) {
      await sql`
        update sizing.guides
        set
          name = case when ${input.name !== undefined} then ${input.name?.trim() ?? null} else name end,
          description = case when ${input.description !== undefined} then ${input.description?.trim() || null} else description end,
          measurement_basis = case when ${input.measurementBasis !== undefined} then ${input.measurementBasis ?? null} else measurement_basis end,
          default_unit = case when ${input.defaultUnit !== undefined} then ${input.defaultUnit ?? null} else default_unit end,
          diagram_media_id = case when ${input.diagramMediaId !== undefined} then ${input.diagramMediaId ?? null}::uuid else diagram_media_id end,
          draft_version_id = ${draftVersionId}::uuid,
          updated_at = now(),
          version = version + 1
        where organization_id = ${input.organizationId}
          and id = ${input.guideId}::uuid
      `.execute(trx);
    }
  });

  const detail = await getGuideDetailV2(db, input.organizationId, input.guideId);
  if (!detail) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
  return detail;
}

export async function previewGuidePublishV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  guideId: string,
): Promise<SizeGuidePublishPreviewV2Dto> {
  const detail = await getGuideDetailV2(db, organizationId, guideId);
  if (!detail) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
  if (!detail.draftVersion) {
    throw new SizingV2Error('INVALID_STATE', 'There are no unpublished changes to review.');
  }

  const draft = detail.draftVersion;
  const published = detail.currentPublishedVersion;
  const validationErrors = validateSizeGuideContent(draft.content, { requirePublishable: true });

  const oldRowLabels = new Set(
    (published?.content.sections ?? []).flatMap((s) => s.rows.map((r) => `${s.id}:${r.label}`)),
  );
  const newRowLabels = new Set(
    draft.content.sections.flatMap((s) => s.rows.map((r) => `${s.id}:${r.label}`)),
  );

  let addedRows = 0;
  let removedRows = 0;
  for (const k of newRowLabels) if (!oldRowLabels.has(k)) addedRows += 1;
  for (const k of oldRowLabels) if (!newRowLabels.has(k)) removedRows += 1;

  const changedSections = draft.content.sections.filter((sec) => {
    const prev = published?.content.sections.find((p) => p.id === sec.id);
    return !prev || JSON.stringify(prev) !== JSON.stringify(sec);
  }).length;

  const guidanceChanged =
    (draft.fitNotes ?? '') !== (published?.fitNotes ?? '') ||
    (draft.instructions ?? '') !== (published?.instructions ?? '');

  // Check product-level match conflicts against the draft content
  const catNodes = await loadCategoryNodes(db, organizationId);
  const catMap = buildCategoryIndex(catNodes);

  const productsRes = await sql<{
    id: string;
    title: string;
    size_guide_mode: ProductSizeGuideMode;
    size_guide_id: string | null;
    primary_category_id: string | null;
    size_option_axis_id: string | null;
  }>`
    select
      id::text,
      title,
      size_guide_mode,
      size_guide_id::text,
      primary_category_id::text,
      size_option_axis_id::text
    from catalog.products
    where organization_id = ${organizationId}
      and status <> 'ARCHIVED'
      and size_guide_mode <> 'NONE'
  `.execute(db);

  const affectedProductsList = productsRes.rows.filter((p) => {
    if (p.size_guide_mode === 'CUSTOM') return p.size_guide_id === guideId;
    const inherited = resolveCategoryDefaultGuide(p.primary_category_id, catMap);
    return inherited.guideId === guideId;
  });

  const axesMap = await loadProductAxesMap(
    db,
    organizationId,
    affectedProductsList.map((p) => p.id),
  );

  const conflicts: SizeGuidePublishConflictDto[] = [];
  for (const product of affectedProductsList) {
    const axes = axesMap.get(product.id) ?? [];
    const sizeAxis = detectSizeOptionAxis(axes, product.size_option_axis_id);
    if (!sizeAxis || sizeAxis.values.length === 0) continue;
    const hasPerSize = draft.content.sections.some((s) => s.mode === 'PER_SIZE');
    if (!hasPerSize) continue;

    const match = matchProductOptionsToGuide(draft.content.sections, sizeAxis.values);
    if (match.missingLabels.length > 0 || match.ambiguousLabels.length > 0) {
      conflicts.push({
        productId: product.id,
        productTitle: product.title,
        missingSizes: match.missingLabels,
        ambiguousSizes: match.ambiguousLabels,
      });
    }
  }

  return {
    guideId: detail.id,
    draftVersionId: draft.id,
    draftLockVersion: draft.lockVersion,
    draftVersionNumber: draft.versionNumber,
    currentPublishedVersionNumber: published?.versionNumber ?? null,
    affectedCategories: detail.categoryCount,
    affectedProducts: affectedProductsList.length,
    addedRows,
    removedRows,
    changedSections,
    guidanceChanged,
    validationErrors,
    conflicts: conflicts.slice(0, 25),
    totalConflictProducts: conflicts.length,
  };
}

export async function publishGuideV2(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    guideId: string;
    expectedDraftLockVersion: number;
    actorId: string;
  },
): Promise<SizeGuideDetailV2Dto> {
  await withTx(db, async (trx) => {
    const headRes = await sql<{
      id: string;
      status: GuideStatus;
      draft_version_id: string | null;
    }>`
      select id::text, status, draft_version_id::text
      from sizing.guides
      where organization_id = ${input.organizationId}
        and id = ${input.guideId}::uuid
      for update
    `.execute(trx);

    const head = headRes.rows[0];
    if (!head) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
    if (head.status !== 'ACTIVE') {
      throw new SizingV2Error('INVALID_STATE', 'Restore this guide before publishing.');
    }
    if (!head.draft_version_id) {
      throw new SizingV2Error('INVALID_STATE', 'There is no working draft to publish.');
    }

    const draftRes = await sql<{
      id: string;
      lock_version: string | number;
      content_json: unknown;
      version_number: number;
    }>`
      select id::text, lock_version, content_json, version_number
      from sizing.guide_versions
      where organization_id = ${input.organizationId}
        and id = ${head.draft_version_id}::uuid
        and status = 'DRAFT'
      for update
    `.execute(trx);

    const draft = draftRes.rows[0];
    if (!draft) throw new SizingV2Error('INVALID_STATE', 'Working draft was not found.');
    if (num(draft.lock_version) !== input.expectedDraftLockVersion) {
      throw new SizingV2Error(
        'VERSION_CONFLICT',
        'This draft changed before publishing. Review the latest changes and publish again.',
      );
    }

    const validationErrors = validateSizeGuideContent(parseContentJson(draft.content_json), {
      requirePublishable: true,
    });
    if (validationErrors.length > 0) {
      throw new SizingV2Error('VALIDATION_ERROR', validationErrors[0]!);
    }

    const actor = await resolveActorId(trx, input.actorId);

    await sql`
      update sizing.guide_versions
      set status = 'PUBLISHED',
          published_at = now(),
          published_by = ${actor},
          lock_version = lock_version + 1
      where organization_id = ${input.organizationId}
        and id = ${draft.id}::uuid
    `.execute(trx);

    await sql`
      update sizing.guides
      set current_published_version_id = ${draft.id}::uuid,
          draft_version_id = null,
          updated_at = now(),
          version = version + 1
      where organization_id = ${input.organizationId}
        and id = ${input.guideId}::uuid
    `.execute(trx);

    await audit(trx, {
      organizationId: input.organizationId,
      actorId: actor,
      action: 'SIZING_GUIDE_PUBLISHED',
      targetType: 'SIZE_GUIDE_V2',
      targetId: input.guideId,
      metadata: { versionId: draft.id, versionNumber: draft.version_number },
    });
  });

  const detail = await getGuideDetailV2(db, input.organizationId, input.guideId);
  if (!detail) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
  return detail;
}

export async function discardGuideDraftV2(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    guideId: string;
    actorId: string;
  },
): Promise<SizeGuideDetailV2Dto> {
  await withTx(db, async (trx) => {
    const headRes = await sql<{
      draft_version_id: string | null;
      current_published_version_id: string | null;
    }>`
      select draft_version_id::text, current_published_version_id::text
      from sizing.guides
      where organization_id = ${input.organizationId} and id = ${input.guideId}::uuid
      for update
    `.execute(trx);
    const head = headRes.rows[0];
    if (!head) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
    if (!head.draft_version_id) return;
    if (!head.current_published_version_id) {
      throw new SizingV2Error(
        'INVALID_STATE',
        'A draft-only guide has no published version to fall back to. Archive it instead.',
      );
    }

    const oldDraftId = head.draft_version_id;
    await sql`
      update sizing.guides
      set draft_version_id = null, updated_at = now(), version = version + 1
      where organization_id = ${input.organizationId} and id = ${input.guideId}::uuid
    `.execute(trx);
    await sql`
      delete from sizing.guide_versions
      where organization_id = ${input.organizationId} and id = ${oldDraftId}::uuid and status = 'DRAFT'
    `.execute(trx);

    await audit(trx, {
      organizationId: input.organizationId,
      actorId: await resolveActorId(trx, input.actorId),
      action: 'SIZING_GUIDE_DRAFT_DISCARDED',
      targetType: 'SIZE_GUIDE_V2',
      targetId: input.guideId,
      metadata: { discardedVersionId: oldDraftId },
    });
  });

  const detail = await getGuideDetailV2(db, input.organizationId, input.guideId);
  if (!detail) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
  return detail;
}

export async function getGuideVersionV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  guideId: string,
  versionId: string,
): Promise<SizeGuideVersionDetailDto | null> {
  const res = await sql<{ id: string }>`
    select id::text from sizing.guide_versions
    where organization_id = ${organizationId}
      and guide_id = ${guideId}::uuid
      and id = ${versionId}::uuid
    limit 1
  `.execute(db);
  if (!res.rows[0]) return null;
  return fetchGuideVersionDetail(db, organizationId, versionId);
}

export async function restoreGuideVersionAsDraftV2(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    guideId: string;
    versionId: string;
    actorId: string;
  },
): Promise<SizeGuideDetailV2Dto> {
  const source = await getGuideVersionV2(
    db,
    input.organizationId,
    input.guideId,
    input.versionId,
  );
  if (!source) {
    throw new SizingV2Error('NOT_FOUND', 'Historical size guide version was not found.');
  }

  const updated = await updateGuideV2(db, {
    organizationId: input.organizationId,
    guideId: input.guideId,
    actorId: input.actorId,
    fitNotes: source.fitNotes,
    instructions: source.instructions,
    content: source.content,
  });

  await audit(db, {
    organizationId: input.organizationId,
    actorId: await resolveActorId(db, input.actorId),
    action: 'SIZING_GUIDE_VERSION_RESTORED',
    targetType: 'SIZE_GUIDE_V2',
    targetId: input.guideId,
    metadata: { sourceVersionId: source.id, sourceVersionNumber: source.versionNumber },
  });

  return updated;
}

export async function duplicateGuideV2(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; guideId: string; name?: string; actorId: string },
): Promise<{ id: string; draftVersionId: string }> {
  const source = await getGuideDetailV2(db, input.organizationId, input.guideId);
  if (!source) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');
  const baseVersion = source.draftVersion ?? source.currentPublishedVersion;

  return createGuideV2(db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    name: input.name?.trim() || `${source.name} (Copy)`,
    description: source.description,
    measurementBasis: source.measurementBasis,
    defaultUnit: source.defaultUnit,
    diagramMediaId: source.diagramMediaId,
    fitNotes: baseVersion?.fitNotes ?? null,
    instructions: baseVersion?.instructions ?? null,
    content: baseVersion?.content ?? { sections: [] },
  });
}

export async function getGuideArchiveImpactV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  guideId: string,
): Promise<SizeGuideArchiveImpactDto> {
  const headRes = await sql<{ id: string; name: string }>`
    select id::text, name from sizing.guides
    where organization_id = ${organizationId} and id = ${guideId}::uuid
  `.execute(db);
  const head = headRes.rows[0];
  if (!head) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');

  const usage = await countGuideUsage(db, organizationId, guideId);
  const [cats, prods] = await Promise.all([
    sql<{ id: string; name: string }>`
      select id::text, name from catalog.categories
      where organization_id = ${organizationId} and status <> 'ARCHIVED' and default_guide_id = ${guideId}::uuid
      order by name asc limit 25
    `.execute(db),
    sql<{ id: string; title: string }>`
      select id::text, title from catalog.products
      where organization_id = ${organizationId} and status <> 'ARCHIVED'
        and size_guide_mode = 'CUSTOM' and size_guide_id = ${guideId}::uuid
      order by title asc limit 25
    `.execute(db),
  ]);

  return {
    guideId: head.id,
    guideName: head.name,
    categoryCount: usage.categoryCount,
    directProductCount: usage.directProductCount,
    inheritedProductCount: usage.inheritedProductCount,
    categories: cats.rows,
    products: prods.rows,
  };
}

export async function setGuideStatusV2(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; guideId: string; status: GuideStatus; actorId: string },
): Promise<void> {
  const actor = await resolveActorId(db, input.actorId);
  const res = await sql`
    update sizing.guides
    set status = ${input.status}, updated_at = now(), version = version + 1
    where organization_id = ${input.organizationId} and id = ${input.guideId}::uuid
  `.execute(db);
  if (Number(res.numAffectedRows) !== 1) throw new SizingV2Error('NOT_FOUND', 'Size guide not found.');

  await audit(db, {
    organizationId: input.organizationId,
    actorId: actor,
    action: input.status === 'ARCHIVED' ? 'SIZING_GUIDE_ARCHIVED' : 'SIZING_GUIDE_RESTORED',
    targetType: 'SIZE_GUIDE_V2',
    targetId: input.guideId,
  });
}

export async function getGuideUsageV2(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; guideId: string; page?: number; pageSize?: number },
): Promise<SizeGuideUsageDto> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));

  const catNodes = await loadCategoryNodes(db, input.organizationId);
  const catMap = buildCategoryIndex(catNodes);

  const categories = catNodes
    .filter((c) => c.default_guide_id === input.guideId)
    .map((c) => ({
      id: c.id,
      name: c.name,
      path: buildCategoryPath(c, catMap).path,
      expectsSizeGuide: c.expects_size_guide,
    }));

  const prodRes = await sql<{
    id: string;
    title: string;
    handle: string;
    size_guide_mode: ProductSizeGuideMode;
    size_guide_id: string | null;
    primary_category_id: string | null;
  }>`
    select id::text, title, handle, size_guide_mode, size_guide_id::text, primary_category_id::text
    from catalog.products
    where organization_id = ${input.organizationId}
      and status <> 'ARCHIVED'
      and size_guide_mode <> 'NONE'
    order by title asc, id asc
  `.execute(db);

  const allMatching = prodRes.rows.flatMap<SizeGuideUsageDto['products'][number]>((p) => {
    if (p.size_guide_mode === 'CUSTOM' && p.size_guide_id === input.guideId) {
      return [
        {
          id: p.id,
          title: p.title,
          handle: p.handle,
          source: 'CUSTOM' as const,
          categoryName: p.primary_category_id ? (catMap.get(p.primary_category_id)?.name ?? null) : null,
        },
      ];
    }
    if (p.size_guide_mode === 'INHERIT') {
      const inherited = resolveCategoryDefaultGuide(p.primary_category_id, catMap);
      if (inherited.guideId === input.guideId) {
        return [
          {
            id: p.id,
            title: p.title,
            handle: p.handle,
            source: 'INHERITED' as const,
            categoryName: inherited.categoryName,
          },
        ];
      }
    }
    return [];
  });

  const totalItems = allMatching.length;
  const start = (page - 1) * pageSize;

  return {
    categories,
    products: allMatching.slice(start, start + pageSize),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
    },
  };
}

// ─── Category defaults ────────────────────────────────────────────────────────

export async function listCategorySizingDefaultsV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly CategorySizingDefaultRowDto[]> {
  const nodes = await loadCategoryNodes(db, organizationId);
  const catMap = buildCategoryIndex(nodes);

  return nodes
    .map((node) => {
      const { path, depth } = buildCategoryPath(node, catMap);
      const effective = resolveCategoryDefaultGuide(node.id, catMap);
      return {
        id: node.id,
        name: node.name,
        path,
        parentCategoryId: node.parent_category_id,
        depth,
        expectsSizeGuide: node.expects_size_guide,
        defaultSizeGuideId: node.default_guide_id,
        defaultSizeGuideName: node.default_guide_name,
        defaultSizeGuideStatus: node.default_guide_status,
        defaultSizeGuidePublished:
          node.default_guide_status === 'ACTIVE' && Boolean(node.default_guide_published_id),
        effectiveGuideId: effective.guideId,
        effectiveGuideName: effective.guideName,
        inheritedFromCategoryId: effective.inheritedFromId,
        inheritedFromCategoryName: effective.inheritedFromName,
        productCount: num(node.product_count),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function updateCategorySizingDefaultV2(
  db: Kysely<DatabaseSchema>,
  input: UpdateCategorySizingDefaultInput & {
    organizationId: string;
    categoryId: string;
    actorId: string;
  },
): Promise<void> {
  if (input.defaultSizeGuideId) {
    const guideRes = await sql<{ id: string; status: GuideStatus }>`
      select id::text, status from sizing.guides
      where organization_id = ${input.organizationId} and id = ${input.defaultSizeGuideId}::uuid
    `.execute(db);
    if (!guideRes.rows[0]) throw new SizingV2Error('NOT_FOUND', 'Selected size guide was not found.');
    if (guideRes.rows[0].status !== 'ACTIVE') {
      throw new SizingV2Error('VALIDATION_ERROR', 'Archived guides cannot be assigned as defaults.');
    }
  }

  const res = await sql`
    update catalog.categories
    set
      expects_size_guide = case when ${input.expectsSizeGuide !== undefined} then ${input.expectsSizeGuide ?? false} else expects_size_guide end,
      default_guide_id = case when ${input.defaultSizeGuideId !== undefined} then ${input.defaultSizeGuideId ?? null}::uuid else default_guide_id end,
      updated_at = now(),
      version = version + 1
    where organization_id = ${input.organizationId} and id = ${input.categoryId}::uuid
  `.execute(db);
  if (Number(res.numAffectedRows) !== 1) throw new SizingV2Error('NOT_FOUND', 'Category not found.');

  const actor = await resolveActorId(db, input.actorId);
  await audit(db, {
    organizationId: input.organizationId,
    actorId: actor,
    action: 'CATEGORY_SIZE_GUIDE_UPDATED',
    targetType: 'CATEGORY',
    targetId: input.categoryId,
    metadata: {
      expectsSizeGuide: input.expectsSizeGuide,
      defaultSizeGuideId: input.defaultSizeGuideId,
    },
  });
}

// ─── Product sizing summary & update ─────────────────────────────────────────

export async function getProductSizeGuideSummaryV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<ProductSizeGuideSummaryDto> {
  const prodRes = await sql<{
    id: string;
    primary_category_id: string | null;
    size_guide_mode: ProductSizeGuideMode;
    size_guide_id: string | null;
    size_option_axis_id: string | null;
    fit_feedback: ProductFitFeedback | null;
    model_note: string | null;
    direct_guide_name: string | null;
    direct_guide_status: GuideStatus | null;
    direct_published_id: string | null;
  }>`
    select
      p.id::text,
      p.primary_category_id::text,
      p.size_guide_mode,
      p.size_guide_id::text,
      p.size_option_axis_id::text,
      p.fit_feedback,
      p.model_note,
      g.name as direct_guide_name,
      g.status as direct_guide_status,
      g.current_published_version_id::text as direct_published_id
    from catalog.products p
    left join sizing.guides g
      on g.id = p.size_guide_id and g.organization_id = p.organization_id
    where p.organization_id = ${organizationId} and p.id = ${productId}::uuid
    limit 1
  `.execute(db);

  const prod = prodRes.rows[0];
  if (!prod) throw new SizingV2Error('NOT_FOUND', 'Product not found.');

  const [catNodes, axesMap] = await Promise.all([
    loadCategoryNodes(db, organizationId),
    loadProductAxesMap(db, organizationId, [productId]),
  ]);
  const catMap = buildCategoryIndex(catNodes);
  const categoryResolved = resolveCategoryDefaultGuide(prod.primary_category_id, catMap);
  const axes = axesMap.get(productId) ?? [];
  const sizeAxis = detectSizeOptionAxis(axes, prod.size_option_axis_id);

  let effectiveSource: 'CUSTOM' | 'CATEGORY' | 'NONE' = 'NONE';
  let effectiveGuideId: string | null = null;
  let effectiveGuideName: string | null = null;
  let effectiveGuidePublished = false;

  if (prod.size_guide_mode === 'CUSTOM' && prod.size_guide_id) {
    effectiveSource = 'CUSTOM';
    effectiveGuideId = prod.size_guide_id;
    effectiveGuideName = prod.direct_guide_name;
    effectiveGuidePublished =
      prod.direct_guide_status === 'ACTIVE' && Boolean(prod.direct_published_id);
  } else if (prod.size_guide_mode === 'INHERIT' && categoryResolved.guideId) {
    effectiveSource = 'CATEGORY';
    effectiveGuideId = categoryResolved.guideId;
    effectiveGuideName = categoryResolved.guideName;
    effectiveGuidePublished = categoryResolved.guidePublished;
  }

  let content: SizeGuideContent | null = null;
  if (effectiveGuideId && effectiveGuidePublished) {
    const versionRes = await sql<{ content_json: unknown }>`
      select v.content_json
      from sizing.guides g
      join sizing.guide_versions v on v.id = g.current_published_version_id
      where g.organization_id = ${organizationId} and g.id = ${effectiveGuideId}::uuid
      limit 1
    `.execute(db);
    if (versionRes.rows[0]) content = parseContentJson(versionRes.rows[0].content_json);
  }

  const hasPerSize = content?.sections.some((s) => s.mode === 'PER_SIZE') ?? false;
  const match =
    content && hasPerSize && sizeAxis && sizeAxis.values.length > 0
      ? matchProductOptionsToGuide(content.sections, sizeAxis.values)
      : null;

  return {
    productId: prod.id,
    sizeGuideMode: prod.size_guide_mode,
    sizeGuideId: prod.size_guide_id,
    sizeOptionAxisId: prod.size_option_axis_id,
    detectedSizeAxisId: sizeAxis?.id ?? null,
    detectedSizeAxisName: sizeAxis?.name ?? null,
    availableAxes: axes.map((axis) => ({
      id: axis.id,
      name: axis.name,
      valueCount: axis.values.length,
    })),
    fitFeedback: prod.fit_feedback,
    modelNote: prod.model_note,
    effectiveSource,
    effectiveCategoryId: categoryResolved.categoryId,
    effectiveCategoryName: categoryResolved.categoryName,
    effectiveGuideId,
    effectiveGuideName,
    effectiveGuidePublished,
    expectsSizeGuide: categoryResolved.expectsSizeGuide,
    totalSizes: hasPerSize && sizeAxis ? sizeAxis.values.length : 0,
    matchedSizes: match?.matchedCount ?? 0,
    missingSizes: match?.missingLabels ?? [],
    ambiguousSizes: match?.ambiguousLabels ?? [],
    matches: match?.items ?? [],
  };
}

export async function updateProductSizeGuideV2(
  db: Kysely<DatabaseSchema>,
  input: UpdateProductSizeGuideInput & {
    organizationId: string;
    productId: string;
    actorId: string;
  },
): Promise<ProductSizeGuideSummaryDto> {
  if (input.sizeGuideMode === 'CUSTOM') {
    if (!input.sizeGuideId) {
      throw new SizingV2Error('VALIDATION_ERROR', 'Choose a size guide when using a custom override.');
    }
    const gRes = await sql<{ status: GuideStatus }>`
      select status from sizing.guides
      where organization_id = ${input.organizationId} and id = ${input.sizeGuideId}::uuid
    `.execute(db);
    if (!gRes.rows[0]) throw new SizingV2Error('NOT_FOUND', 'Size guide was not found.');
    if (gRes.rows[0].status !== 'ACTIVE') {
      throw new SizingV2Error('VALIDATION_ERROR', 'Archived guides cannot be assigned to products.');
    }
  }

  const nextGuideId = input.sizeGuideMode === 'CUSTOM' ? (input.sizeGuideId ?? null) : null;

  if (input.sizeOptionAxisId) {
    const axisRes = await sql<{ id: string }>`
      select id::text from catalog.product_option_axes
      where organization_id = ${input.organizationId}
        and product_id = ${input.productId}::uuid
        and id = ${input.sizeOptionAxisId}::uuid
      limit 1
    `.execute(db);
    if (!axisRes.rows[0]) {
      throw new SizingV2Error(
        'VALIDATION_ERROR',
        'Selected option axis does not belong to this product.',
      );
    }
  }

  const res = await sql`
    update catalog.products
    set
      size_guide_mode = ${input.sizeGuideMode},
      size_guide_id = ${nextGuideId}::uuid,
      size_option_axis_id = case when ${input.sizeOptionAxisId !== undefined} then ${input.sizeOptionAxisId ?? null}::uuid else size_option_axis_id end,
      fit_feedback = case when ${input.fitFeedback !== undefined} then ${input.fitFeedback ?? null} else fit_feedback end,
      model_note = case when ${input.modelNote !== undefined} then ${input.modelNote?.trim() || null} else model_note end,
      updated_at = now(),
      version = version + 1
    where organization_id = ${input.organizationId} and id = ${input.productId}::uuid
  `.execute(db);
  if (Number(res.numAffectedRows) !== 1) throw new SizingV2Error('NOT_FOUND', 'Product not found.');

  const actor = await resolveActorId(db, input.actorId);
  await audit(db, {
    organizationId: input.organizationId,
    actorId: actor,
    action: 'PRODUCT_SIZE_GUIDE_UPDATED',
    targetType: 'PRODUCT',
    targetId: input.productId,
    metadata: { sizeGuideMode: input.sizeGuideMode, sizeGuideId: nextGuideId },
  });

  return getProductSizeGuideSummaryV2(db, input.organizationId, input.productId);
}

// ─── Needs Attention worklist ─────────────────────────────────────────────────

export async function listSizingAttentionV2(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; page?: number; pageSize?: number },
): Promise<{ items: readonly SizingAttentionItemV2Dto[]; totalItems: number }> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));

  const items: SizingAttentionItemV2Dto[] = [];

  // 1. Live guides with unpublished working changes or empty published sections
  const guidesRes = await sql<{
    id: string;
    name: string;
    current_published_version_id: string | null;
    draft_version_id: string | null;
    pub_content: unknown;
    updated_at: Date | string;
  }>`
    select
      g.id::text,
      g.name,
      g.current_published_version_id::text,
      g.draft_version_id::text,
      pub.content_json as pub_content,
      g.updated_at
    from sizing.guides g
    left join sizing.guide_versions pub on pub.id = g.current_published_version_id
    where g.organization_id = ${input.organizationId}
      and g.status = 'ACTIVE'
    order by g.updated_at desc
  `.execute(db);

  const guideContentMap = new Map<string, { name: string; content: SizeGuideContent }>();
  for (const g of guidesRes.rows) {
    if (g.current_published_version_id) {
      const content = parseContentJson(g.pub_content);
      guideContentMap.set(g.id, { name: g.name, content });

      const hasEmptySection =
        content.sections.length === 0 ||
        content.sections.some((s) => s.columns.length === 0 || s.rows.length === 0);
      if (hasEmptySection) {
        items.push({
          id: `empty-section:${g.id}`,
          code: 'EMPTY_SECTION',
          severity: 'BLOCKING',
          resourceType: 'GUIDE',
          resourceId: g.id,
          resourceLabel: g.name,
          message: 'This live guide has an empty chart section with no columns or rows.',
          actionLabel: 'Fix guide',
          actionHref: `/sizing/${g.id}`,
          updatedAt: new Date(g.updated_at).toISOString(),
        });
      }

      if (g.draft_version_id) {
        items.push({
          id: `unpublished:${g.id}`,
          code: 'UNPUBLISHED_CHANGES',
          severity: 'WARNING',
          resourceType: 'GUIDE',
          resourceId: g.id,
          resourceLabel: g.name,
          message: 'Unpublished edits exist. Customers still see the previous version.',
          actionLabel: 'Review & publish',
          actionHref: `/sizing/${g.id}`,
          updatedAt: new Date(g.updated_at).toISOString(),
        });
      }
    }
  }

  // 2. Products expecting a guide or having unmatched/ambiguous sizes
  const catNodes = await loadCategoryNodes(db, input.organizationId);
  const catMap = buildCategoryIndex(catNodes);

  const prodRes = await sql<{
    id: string;
    title: string;
    primary_category_id: string | null;
    size_guide_mode: ProductSizeGuideMode;
    size_guide_id: string | null;
    size_option_axis_id: string | null;
    updated_at: Date | string;
  }>`
    select
      id::text,
      title,
      primary_category_id::text,
      size_guide_mode,
      size_guide_id::text,
      size_option_axis_id::text,
      updated_at
    from catalog.products
    where organization_id = ${input.organizationId}
      and status <> 'ARCHIVED'
      and size_guide_mode <> 'NONE'
    order by updated_at desc
  `.execute(db);

  const axesMap = await loadProductAxesMap(
    db,
    input.organizationId,
    prodRes.rows.map((p) => p.id),
  );

  for (const prod of prodRes.rows) {
    const cat = resolveCategoryDefaultGuide(prod.primary_category_id, catMap);
    const effectiveGuideId =
      prod.size_guide_mode === 'CUSTOM' ? prod.size_guide_id : cat.guideId;
    const liveGuide = effectiveGuideId ? guideContentMap.get(effectiveGuideId) : undefined;

    if (!liveGuide) {
      if (cat.expectsSizeGuide || prod.size_guide_mode === 'CUSTOM') {
        items.push({
          id: `missing-guide:${prod.id}`,
          code: 'MISSING_GUIDE',
          severity: 'BLOCKING',
          resourceType: 'PRODUCT',
          resourceId: prod.id,
          resourceLabel: prod.title,
          message: prod.size_guide_mode === 'CUSTOM'
            ? 'Assigned size guide is archived or unpublished.'
            : `In "${cat.categoryName ?? 'this category'}", which expects a size guide, but none reaches the storefront.`,
          actionLabel: 'Assign guide',
          actionHref: `/products/${prod.id}`,
          updatedAt: new Date(prod.updated_at).toISOString(),
        });
      }
      continue;
    }

    const hasPerSize = liveGuide.content.sections.some((s) => s.mode === 'PER_SIZE');
    if (!hasPerSize) continue;
    const sizeAxis = detectSizeOptionAxis(axesMap.get(prod.id) ?? [], prod.size_option_axis_id);
    if (!sizeAxis || sizeAxis.values.length === 0) continue;

    const match = matchProductOptionsToGuide(liveGuide.content.sections, sizeAxis.values);
    if (match.ambiguousLabels.length > 0) {
      items.push({
        id: `ambiguous:${prod.id}`,
        code: 'AMBIGUOUS_MATCH',
        severity: 'BLOCKING',
        resourceType: 'PRODUCT',
        resourceId: prod.id,
        resourceLabel: prod.title,
        message: `Sizes (${match.ambiguousLabels.join(', ')}) match more than one row in "${liveGuide.name}".`,
        actionLabel: 'Resolve',
        actionHref: `/sizing/${effectiveGuideId}`,
        updatedAt: new Date(prod.updated_at).toISOString(),
      });
    } else if (match.missingLabels.length > 0) {
      items.push({
        id: `unmatched:${prod.id}`,
        code: 'UNMATCHED_SIZE',
        severity: 'WARNING',
        resourceType: 'PRODUCT',
        resourceId: prod.id,
        resourceLabel: prod.title,
        message: `Missing from "${liveGuide.name}": ${match.missingLabels.join(', ')}.`,
        actionLabel: 'Update guide',
        actionHref: `/sizing/${effectiveGuideId}`,
        updatedAt: new Date(prod.updated_at).toISOString(),
      });
    }
  }

  const totalItems = items.length;
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), totalItems };
}

// ─── Public Storefront Resolver ───────────────────────────────────────────────

export async function getPublicSizeGuideForProductV2(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<PublicSizeGuideV2Dto | null> {
  const prodRes = await sql<{
    id: string;
    primary_category_id: string | null;
    size_guide_mode: ProductSizeGuideMode;
    size_guide_id: string | null;
    size_option_axis_id: string | null;
    fit_feedback: ProductFitFeedback | null;
    model_note: string | null;
  }>`
    select
      id::text,
      primary_category_id::text,
      size_guide_mode,
      size_guide_id::text,
      size_option_axis_id::text,
      fit_feedback,
      model_note
    from catalog.products
    where organization_id = ${organizationId}
      and id = ${productId}::uuid
      and status = 'ACTIVE'
    limit 1
  `.execute(db);

  const prod = prodRes.rows[0];
  if (!prod || prod.size_guide_mode === 'NONE') return null;

  let guideId: string | null = prod.size_guide_id;
  if (prod.size_guide_mode === 'INHERIT') {
    const catNodes = await loadCategoryNodes(db, organizationId);
    const resolved = resolveCategoryDefaultGuide(
      prod.primary_category_id,
      buildCategoryIndex(catNodes),
    );
    guideId = resolved.guidePublished ? resolved.guideId : null;
  }

  if (!guideId) return null;

  const guideRes = await sql<{
    id: string;
    name: string;
    measurement_basis: MeasurementBasis;
    default_unit: SizingUnit;
    diagram_media_id: string | null;
    version_number: number;
    fit_notes: string | null;
    instructions: string | null;
    content_json: unknown;
  }>`
    select
      g.id::text,
      g.name,
      g.measurement_basis,
      g.default_unit,
      g.diagram_media_id::text,
      v.version_number,
      v.fit_notes,
      v.instructions,
      v.content_json
    from sizing.guides g
    join sizing.guide_versions v
      on v.id = g.current_published_version_id
     and v.organization_id = g.organization_id
    where g.organization_id = ${organizationId}
      and g.id = ${guideId}::uuid
      and g.status = 'ACTIVE'
      and v.status = 'PUBLISHED'
    limit 1
  `.execute(db);

  const g = guideRes.rows[0];
  if (!g) return null;

  const content = parseContentJson(g.content_json);
  if (content.sections.length === 0) return null;

  const axesMap = await loadProductAxesMap(db, organizationId, [productId]);
  const sizeAxis = detectSizeOptionAxis(axesMap.get(productId) ?? [], prod.size_option_axis_id);
  const match =
    sizeAxis && sizeAxis.values.length > 0
      ? matchProductOptionsToGuide(content.sections, sizeAxis.values)
      : null;

  return {
    id: g.id,
    name: g.name,
    versionNumber: num(g.version_number),
    measurementBasis: g.measurement_basis,
    defaultUnit: g.default_unit,
    diagramImageUrl: diagramUrlFor(g.diagram_media_id),
    fitNotes: g.fit_notes,
    instructions: g.instructions,
    productFitFeedback: prod.fit_feedback,
    productModelNote: prod.model_note,
    matchedOptionAxisId: sizeAxis?.id ?? null,
    sections: content.sections.map((section) => {
      const rowMap = match?.sectionRowMaps.get(section.id);
      return {
        id: section.id,
        title: section.title,
        mode: section.mode,
        note: section.note ?? null,
        columns: section.columns,
        rows: section.rows.map((row) => {
          if (section.mode === 'FIXED') {
            return {
              id: row.id,
              label: row.label,
              productOptionValueId: null,
              matchStatus: 'FIXED' as const,
              cells: row.cells,
            };
          }
          const matchedOptionId = rowMap?.get(row.id) ?? null;
          return {
            id: row.id,
            label: row.label,
            productOptionValueId: matchedOptionId,
            matchStatus: matchedOptionId ? ('MATCHED' as const) : ('UNCARRIED' as const),
            cells: row.cells,
          };
        }),
      };
    }),
  };
}
