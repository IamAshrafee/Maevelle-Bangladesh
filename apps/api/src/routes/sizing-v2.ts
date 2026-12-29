import type { FastifyInstance, FastifyReply } from 'fastify';
import { Type } from 'typebox';

import type {
  MeasurementBasis,
  ProductFitFeedback,
  ProductSizeGuideMode,
  SizeGuideContent,
  SizingUnit,
} from '@maevelle/contracts/sizing';
import type { DatabaseClient } from '@maevelle/database';
import { findActiveAdminContext } from '@maevelle/database/platform';
import {
  createGuideV2,
  discardGuideDraftV2,
  duplicateGuideV2,
  getGuideArchiveImpactV2,
  getGuideDetailV2,
  getGuideUsageV2,
  getGuideVersionV2,
  getProductSizeGuideSummaryV2,
  listCategorySizingDefaultsV2,
  listGuidesV2,
  listSizingAttentionV2,
  previewGuidePublishV2,
  publishGuideV2,
  restoreGuideVersionAsDraftV2,
  setGuideStatusV2,
  SizingV2Error,
  updateCategorySizingDefaultV2,
  updateGuideV2,
  updateProductSizeGuideV2,
} from '@maevelle/database/sizing-v2';

import type { createAuth } from '../auth/auth.js';

type Auth = ReturnType<typeof createAuth>;

type SizingCapability =
  | 'sizing.view'
  | 'sizing.manage'
  | 'sizing.guides.manage'
  | 'sizing.guides.publish'
  | 'sizing.assignments.manage';

const uuid = Type.String({ format: 'uuid' });
export const productSizeGuideAssignmentSchema = Type.Object(
  {
    sizeGuideMode: Type.Union([Type.Literal('INHERIT'), Type.Literal('CUSTOM'), Type.Literal('NONE')]),
    sizeGuideId: Type.Optional(Type.Union([uuid, Type.Null()])),
    sizeOptionAxisId: Type.Optional(Type.Union([uuid, Type.Null()])),
    fitFeedback: Type.Optional(
      Type.Union([Type.Literal('RUNS_SMALL'), Type.Literal('TRUE_TO_SIZE'), Type.Literal('RUNS_LARGE'), Type.Null()]),
    ),
    modelNote: Type.Optional(Type.Union([Type.String({ maxLength: 280 }), Type.Null()])),
  },
  { additionalProperties: false },
);
const unitSchema = Type.Union([
  Type.Literal('inch'),
  Type.Literal('cm'),
  Type.Literal('mm'),
  Type.Literal('m'),
]);
const basisSchema = Type.Union([
  Type.Literal('GARMENT'),
  Type.Literal('BODY'),
  Type.Literal('PRODUCT'),
]);
const cellValueSchema = Type.Object(
  {
    exact: Type.Optional(Type.String({ maxLength: 24 })),
    min: Type.Optional(Type.String({ maxLength: 24 })),
    max: Type.Optional(Type.String({ maxLength: 24 })),
    text: Type.Optional(Type.String({ maxLength: 120 })),
    isApproximate: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
const columnSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 80 }),
    name: Type.String({ minLength: 1, maxLength: 80 }),
    type: Type.Union([Type.Literal('MEASURE'), Type.Literal('LABEL')]),
    unit: Type.Optional(unitSchema),
    howToMeasure: Type.Optional(Type.String({ maxLength: 500 })),
  },
  { additionalProperties: false },
);
const rowSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 80 }),
    label: Type.String({ minLength: 1, maxLength: 80 }),
    aliases: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 10 })),
    cells: Type.Record(Type.String(), cellValueSchema),
  },
  { additionalProperties: false },
);
const sectionSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 80 }),
    title: Type.String({ minLength: 1, maxLength: 120 }),
    mode: Type.Union([Type.Literal('PER_SIZE'), Type.Literal('FIXED')]),
    note: Type.Optional(Type.String({ maxLength: 500 })),
    columns: Type.Array(columnSchema, { maxItems: 25 }),
    rows: Type.Array(rowSchema, { maxItems: 60 }),
  },
  { additionalProperties: false },
);
const contentSchema = Type.Object(
  {
    sections: Type.Array(sectionSchema, { maxItems: 10 }),
  },
  { additionalProperties: false },
);

function requestHeaders(headers: Record<string, string | string[] | undefined>): Headers {
  const result = new Headers();
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') result.set(k, v);
    else if (Array.isArray(v)) for (const item of v) result.append(k, item);
  }
  return result;
}

async function authorize(
  database: DatabaseClient,
  auth: Auth,
  headers: Record<string, string | string[] | undefined>,
  capability: SizingCapability,
): Promise<{ organizationId: string; actorId: string } | { status: 401 | 403; code: string; message: string }> {
  const session = await auth.api.getSession({ headers: requestHeaders(headers) });
  if (!session?.user?.id) {
    return { status: 401, code: 'UNAUTHORIZED', message: 'Authentication is required.' };
  }

  const orgId = typeof headers['x-organization-id'] === 'string' ? headers['x-organization-id'] : undefined;
  let context = await findActiveAdminContext(database.db, session.user.id, {
    requiredCapability: capability,
    ...(orgId ? { organizationId: orgId } : {}),
  });

  // Allow legacy umbrella `sizing.manage` capability as well.
  if (!context && capability !== 'sizing.view' && capability !== 'sizing.manage') {
    context = await findActiveAdminContext(database.db, session.user.id, {
      requiredCapability: 'sizing.manage',
      ...(orgId ? { organizationId: orgId } : {}),
    });
  }

  if (!context) {
    return { status: 403, code: 'FORBIDDEN', message: 'You do not have permission to access sizing.' };
  }

  return { organizationId: context.organizationId, actorId: session.user.id };
}

function sendError(reply: FastifyReply, err: unknown) {
  if (!(err instanceof SizingV2Error)) throw err;
  const statusMap: Record<string, number> = {
    NOT_FOUND: 404,
    VALIDATION_ERROR: 422,
    VERSION_CONFLICT: 409,
    CONFLICT: 409,
    INVALID_STATE: 409,
  };
  return reply.code(statusMap[err.code] ?? 422).send({
    error: { code: err.code, message: err.message },
  });
}

function paginationEnvelope(page: number, pageSize: number, totalItems: number) {
  return {
    page,
    pageSize,
    totalItems,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
  };
}

export function registerSizingV2Routes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
): void {
  // ── Guides library ──────────────────────────────────────────────────────────

  app.get(
    '/admin/sizing/v2/guides',
    {
      schema: {
        querystring: Type.Object(
          {
            page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
            pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 25 })),
            status: Type.Optional(
              Type.Union([Type.Literal('ACTIVE'), Type.Literal('ARCHIVED'), Type.Literal('ALL')]),
            ),
            pubState: Type.Optional(
              Type.Union([
                Type.Literal('DRAFT'),
                Type.Literal('PUBLISHED'),
                Type.Literal('UNPUBLISHED_CHANGES'),
                Type.Literal('ALL'),
              ]),
            ),
            sort: Type.Optional(
              Type.Union([
                Type.Literal('UPDATED_DESC'),
                Type.Literal('NAME_ASC'),
                Type.Literal('USAGE_DESC'),
              ]),
            ),
            search: Type.Optional(Type.String({ maxLength: 200 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const q = request.query as {
        page?: number;
        pageSize?: number;
        status?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
        pubState?: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED_CHANGES' | 'ALL';
        sort?: 'UPDATED_DESC' | 'NAME_ASC' | 'USAGE_DESC';
        search?: string;
      };
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 25;
      try {
        const result = await listGuidesV2(database.db, {
          organizationId: ctx.organizationId,
          page,
          pageSize,
          ...(q.status ? { status: q.status } : {}),
          ...(q.pubState ? { pubState: q.pubState } : {}),
          ...(q.sort ? { sort: q.sort } : {}),
          ...(q.search ? { search: q.search } : {}),
        });
        return {
          data: {
            items: result.items,
            pagination: paginationEnvelope(page, pageSize, result.totalItems),
          },
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides',
    {
      schema: {
        body: Type.Object(
          {
            name: Type.String({ minLength: 1, maxLength: 160 }),
            description: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
            measurementBasis: basisSchema,
            defaultUnit: unitSchema,
            templateId: Type.Optional(Type.Union([Type.String({ maxLength: 80 }), Type.Null()])),
            diagramMediaId: Type.Optional(Type.Union([uuid, Type.Null()])),
            fitNotes: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
            instructions: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
            content: Type.Optional(contentSchema),
            idempotencyKey: Type.Optional(Type.String({ minLength: 8, maxLength: 120 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const b = request.body as {
        name: string;
        description?: string | null;
        measurementBasis: MeasurementBasis;
        defaultUnit: SizingUnit;
        templateId?: string | null;
        diagramMediaId?: string | null;
        fitNotes?: string | null;
        instructions?: string | null;
        content?: SizeGuideContent;
        idempotencyKey?: string;
      };
      const headerKey =
        typeof request.headers['idempotency-key'] === 'string'
          ? request.headers['idempotency-key']
          : undefined;
      try {
        const created = await createGuideV2(database.db, {
          organizationId: ctx.organizationId,
          actorId: ctx.actorId,
          name: b.name,
          description: b.description ?? null,
          measurementBasis: b.measurementBasis,
          defaultUnit: b.defaultUnit,
          templateId: b.templateId ?? null,
          diagramMediaId: b.diagramMediaId ?? null,
          fitNotes: b.fitNotes ?? null,
          instructions: b.instructions ?? null,
          ...(b.content ? { content: b.content } : {}),
          ...(b.idempotencyKey || headerKey ? { idempotencyKey: b.idempotencyKey ?? headerKey! } : {}),
        });
        return reply.code(201).send({ data: created });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get(
    '/admin/sizing/v2/guides/:guideId',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        const detail = await getGuideDetailV2(database.db, ctx.organizationId, guideId);
        if (!detail) {
          return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Size guide not found.' } });
        }
        return { data: detail };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.patch(
    '/admin/sizing/v2/guides/:guideId',
    {
      schema: {
        params: Type.Object({ guideId: uuid }),
        body: Type.Object(
          {
            name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
            description: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
            measurementBasis: Type.Optional(basisSchema),
            defaultUnit: Type.Optional(unitSchema),
            diagramMediaId: Type.Optional(Type.Union([uuid, Type.Null()])),
            expectedHeadVersion: Type.Optional(Type.Integer({ minimum: 1 })),
            expectedDraftLockVersion: Type.Optional(Type.Integer({ minimum: 1 })),
            fitNotes: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
            instructions: Type.Optional(Type.Union([Type.String({ maxLength: 4000 }), Type.Null()])),
            content: Type.Optional(contentSchema),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      const body = request.body as Record<string, unknown>;
      try {
        const updated = await updateGuideV2(database.db, {
          ...(body as object),
          organizationId: ctx.organizationId,
          guideId,
          actorId: ctx.actorId,
        });
        return { data: updated };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/publish-preview',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.publish');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        return { data: await previewGuidePublishV2(database.db, ctx.organizationId, guideId) };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/publish',
    {
      schema: {
        params: Type.Object({ guideId: uuid }),
        body: Type.Object(
          { expectedDraftLockVersion: Type.Integer({ minimum: 1 }) },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.publish');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      const { expectedDraftLockVersion } = request.body as { expectedDraftLockVersion: number };
      try {
        return {
          data: await publishGuideV2(database.db, {
            organizationId: ctx.organizationId,
            guideId,
            expectedDraftLockVersion,
            actorId: ctx.actorId,
          }),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/discard-draft',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        return {
          data: await discardGuideDraftV2(database.db, {
            organizationId: ctx.organizationId,
            guideId,
            actorId: ctx.actorId,
          }),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/duplicate',
    {
      schema: {
        params: Type.Object({ guideId: uuid }),
        body: Type.Optional(
          Type.Object(
            { name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })) },
            { additionalProperties: false },
          ),
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      const body = (request.body as { name?: string } | undefined) ?? {};
      try {
        const created = await duplicateGuideV2(database.db, {
          organizationId: ctx.organizationId,
          guideId,
          ...(body.name ? { name: body.name } : {}),
          actorId: ctx.actorId,
        });
        return reply.code(201).send({ data: created });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get(
    '/admin/sizing/v2/guides/:guideId/archive-impact',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        return { data: await getGuideArchiveImpactV2(database.db, ctx.organizationId, guideId) };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/archive',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        await setGuideStatusV2(database.db, {
          organizationId: ctx.organizationId,
          guideId,
          status: 'ARCHIVED',
          actorId: ctx.actorId,
        });
        return { data: { ok: true } };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/restore',
    { schema: { params: Type.Object({ guideId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      try {
        await setGuideStatusV2(database.db, {
          organizationId: ctx.organizationId,
          guideId,
          status: 'ACTIVE',
          actorId: ctx.actorId,
        });
        return { data: { ok: true } };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get(
    '/admin/sizing/v2/guides/:guideId/versions/:versionId',
    { schema: { params: Type.Object({ guideId: uuid, versionId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId, versionId } = request.params as { guideId: string; versionId: string };
      try {
        const version = await getGuideVersionV2(database.db, ctx.organizationId, guideId, versionId);
        if (!version) {
          return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Guide version not found.' } });
        }
        return { data: version };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post(
    '/admin/sizing/v2/guides/:guideId/versions/:versionId/restore-draft',
    { schema: { params: Type.Object({ guideId: uuid, versionId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.guides.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId, versionId } = request.params as { guideId: string; versionId: string };
      try {
        return {
          data: await restoreGuideVersionAsDraftV2(database.db, {
            organizationId: ctx.organizationId,
            guideId,
            versionId,
            actorId: ctx.actorId,
          }),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get(
    '/admin/sizing/v2/guides/:guideId/usage',
    {
      schema: {
        params: Type.Object({ guideId: uuid }),
        querystring: Type.Object(
          {
            page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
            pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 25 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { guideId } = request.params as { guideId: string };
      const q = request.query as { page?: number; pageSize?: number };
      try {
        return {
          data: await getGuideUsageV2(database.db, {
            organizationId: ctx.organizationId,
            guideId,
            page: q.page ?? 1,
            pageSize: q.pageSize ?? 25,
          }),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── Category defaults ───────────────────────────────────────────────────────

  app.get('/admin/sizing/v2/category-defaults', async (request, reply) => {
    const ctx = await authorize(database, auth, request.headers, 'sizing.view');
    if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
    try {
      return { data: await listCategorySizingDefaultsV2(database.db, ctx.organizationId) };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  app.put(
    '/admin/sizing/v2/categories/:categoryId/default',
    {
      schema: {
        params: Type.Object({ categoryId: uuid }),
        body: Type.Object(
          {
            expectsSizeGuide: Type.Optional(Type.Boolean()),
            defaultSizeGuideId: Type.Optional(Type.Union([uuid, Type.Null()])),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.assignments.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { categoryId } = request.params as { categoryId: string };
      const body = request.body as {
        expectsSizeGuide?: boolean;
        defaultSizeGuideId?: string | null;
      };
      try {
        await updateCategorySizingDefaultV2(database.db, {
          organizationId: ctx.organizationId,
          categoryId,
          actorId: ctx.actorId,
          ...(body.expectsSizeGuide !== undefined ? { expectsSizeGuide: body.expectsSizeGuide } : {}),
          ...(body.defaultSizeGuideId !== undefined ? { defaultSizeGuideId: body.defaultSizeGuideId } : {}),
        });
        return { data: { ok: true } };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── Attention worklist ──────────────────────────────────────────────────────

  app.get(
    '/admin/sizing/v2/attention',
    {
      schema: {
        querystring: Type.Object(
          {
            page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
            pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 25 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const q = request.query as { page?: number; pageSize?: number };
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 25;
      try {
        const result = await listSizingAttentionV2(database.db, {
          organizationId: ctx.organizationId,
          page,
          pageSize,
        });
        return {
          data: {
            items: result.items,
            totalItems: result.totalItems,
            pagination: paginationEnvelope(page, pageSize, result.totalItems),
          },
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── Product size guide assignment & summary ─────────────────────────────────

  app.get(
    '/admin/catalog/products/:productId/size-guide',
    { schema: { params: Type.Object({ productId: uuid }) } },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.view');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { productId } = request.params as { productId: string };
      try {
        return { data: await getProductSizeGuideSummaryV2(database.db, ctx.organizationId, productId) };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.put(
    '/admin/catalog/products/:productId/size-guide',
    {
      schema: {
        params: Type.Object({ productId: uuid }),
        body: productSizeGuideAssignmentSchema,
      },
    },
    async (request, reply) => {
      const ctx = await authorize(database, auth, request.headers, 'sizing.assignments.manage');
      if ('status' in ctx) return reply.code(ctx.status).send({ error: { code: ctx.code, message: ctx.message } });
      const { productId } = request.params as { productId: string };
      const body = request.body as {
        sizeGuideMode: ProductSizeGuideMode;
        sizeGuideId?: string | null;
        sizeOptionAxisId?: string | null;
        fitFeedback?: ProductFitFeedback | null;
        modelNote?: string | null;
      };
      try {
        return {
          data: await updateProductSizeGuideV2(database.db, {
            organizationId: ctx.organizationId,
            productId,
            actorId: ctx.actorId,
            sizeGuideMode: body.sizeGuideMode,
            sizeGuideId: body.sizeGuideId ?? null,
            ...(body.sizeOptionAxisId !== undefined ? { sizeOptionAxisId: body.sizeOptionAxisId } : {}),
            ...(body.fitFeedback !== undefined ? { fitFeedback: body.fitFeedback } : {}),
            ...(body.modelNote !== undefined ? { modelNote: body.modelNote } : {}),
          }),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
