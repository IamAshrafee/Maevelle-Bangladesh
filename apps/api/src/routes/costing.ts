import type { FastifyInstance } from 'fastify';
import { Type, type Static } from 'typebox';

import type { DatabaseClient } from '@maevelle/database';
import {
  addLandedCostComponent,
  CostingDomainError,
  createLandedCostRevision,
  createLandedCostWorksheet,
  decideHistoricalStockCostReview,
  deleteLandedCostComponent,
  discardLandedCostDraftRevision,
  finalizeLandedCostWorksheet,
  getInventoryValuation,
  getInventoryValuationDetail,
  getLandedCostWorksheet,
  listCogsRecognitions,
  listCostLayers,
  listCostingJournal,
  retryHistoricalCostVerification,
  listInventoryValuationQueue,
  listLandedCostWorksheets,
  listOutboundCostAssignments,
  postExistingStockValuation,
  postHistoricalCost,
  previewHistoricalCostPosting,
  postExistingStockCorrection,
  previewExistingStockCorrection,
  previewExistingStockValuation,
  previewLandedCostWorksheet,
  recoverStockValuationPosting,
  retryStockValuationVerification,
  submitHistoricalStockCostReview,
  type AllocationMethod,
} from '@maevelle/database/costing';
import { findActiveAdminContext } from '@maevelle/database/platform';

import type { createAuth } from '../auth/auth.js';
import { locationScopeIds } from '../authorization/location-scope.js';

type Auth = ReturnType<typeof createAuth>;
const money = Type.String({ pattern: '^-?\\d+(?:\\.\\d{1,4})?$' });
const uuid = Type.String({ pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' });
const valuationQueueQuery = Type.Object({
  inventoryItemId: Type.Optional(uuid),
  locationId: Type.Optional(uuid),
  condition: Type.Optional(
    Type.Union([
      Type.Literal('SELLABLE'),
      Type.Literal('DAMAGED'),
      Type.Literal('QUARANTINE'),
      Type.Literal('INSPECTION'),
    ]),
  ),
  search: Type.Optional(Type.String({ maxLength: 100 })),
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
  historical: Type.Optional(Type.Boolean()),
  awaitingFinanceReview: Type.Optional(Type.Boolean()),
});
const historicalReviewInput = Type.Object({
  sourceId: Type.Optional(uuid),
  valuationId: Type.Optional(uuid),
  historicalPostingId: Type.Optional(uuid),
  requestKey: uuid,
  proposedTotal: Type.String({ maxLength: 25 }),
  evidenceReference: Type.String({ minLength: 1, maxLength: 160 }),
  reason: Type.String({ minLength: 8, maxLength: 500 }),
});
const historicalDecisionInput = Type.Object({
  decision: Type.Union([Type.Literal('ACCOUNTING_RECORDED'), Type.Literal('DISMISSED')]),
  accountingReference: Type.Optional(Type.String({ maxLength: 160 })),
  accountingPeriod: Type.Optional(Type.String({ maxLength: 80 })),
  decisionNote: Type.String({ minLength: 8, maxLength: 500 }),
});
const historicalPostingInput = Type.Object({
  confirmZeroValue: Type.Optional(Type.Boolean()),
  reportingPeriod: Type.String({ pattern: '^[1-9]\\d{3}-(0[1-9]|1[0-2])$' }),
  treatment: Type.Union([
    Type.Literal('CURRENT_PERIOD_EVIDENCE'),
    Type.Literal('PRIOR_PERIOD_CORRECTION'),
  ]),
  decisionNote: Type.String({ minLength: 8, maxLength: 500 }),
});
const historicalPostingCommand = Type.Object({
  posting: historicalPostingInput,
  revision: Type.String({ pattern: '^[0-9a-f]{64}$' }),
});
const costingJournalQuery = Type.Object({
  kind: Type.Optional(Type.Union([Type.Literal('POSTINGS'), Type.Literal('LOSSES')])),
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
  reportingPeriod: Type.Optional(Type.String({ pattern: '^[1-9]\\d{3}-(0[1-9]|1[0-2])$' })),
});
const stockValuationInput = Type.Object({
  sourceId: uuid,
  quantity: Type.String({ maxLength: 21 }),
  amount: Type.String({ maxLength: 20 }),
  amountKind: Type.Union([Type.Literal('UNIT'), Type.Literal('TOTAL')]),
  evidenceType: Type.Union([
    Type.Literal('SUPPLIER_INVOICE'),
    Type.Literal('OPENING_STOCK_SCHEDULE'),
    Type.Literal('DOCUMENTED_ACQUISITION_COST'),
  ]),
  evidenceReference: Type.String({ minLength: 1, maxLength: 160 }),
  evidenceDate: Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
});
const stockValuationPost = Type.Object({
  valuation: stockValuationInput,
  revision: Type.String({ pattern: '^[0-9a-f]{64}$' }),
  idempotencyKey: uuid,
});
const correctionInput = Type.Object({
  correctedTotal: Type.String({ maxLength: 25 }),
  evidenceReference: Type.String({ minLength: 1, maxLength: 160 }),
  reason: Type.String({ minLength: 8, maxLength: 500 }),
});
const correctionPost = Type.Object({
  correction: correctionInput,
  revision: Type.String({ pattern: '^[0-9a-f]{64}$' }),
  idempotencyKey: uuid,
});
const methods = Type.Union(
  [
    'EQUAL',
    'QUANTITY',
    'PURCHASE_VALUE',
    'WEIGHT',
    'VOLUME',
    'CHARGEABLE_WEIGHT',
    'PERCENTAGE',
    'MANUAL',
  ].map((value) => Type.Literal(value)),
);

function headers(value: Record<string, string | string[] | undefined>): Headers {
  return new Headers(
    Object.entries(value).flatMap(([name, item]) =>
      typeof item === 'string' ? [[name, item]] : [],
    ),
  );
}
async function context(
  database: DatabaseClient,
  auth: Auth,
  requestHeaders: Record<string, string | string[] | undefined>,
  capability: string,
) {
  const session = await auth.api.getSession({ headers: headers(requestHeaders) });
  if (!session?.user?.id) return undefined;
  const active = await findActiveAdminContext(database.db, session.user.id, {
    requiredCapability: capability,
    ...(typeof requestHeaders['x-organization-id'] === 'string'
      ? { organizationId: requestHeaders['x-organization-id'] }
      : {}),
  });
  return active ? { ...active, actorId: session.user.id } : undefined;
}
function sendError(
  reply: { code(status: number): { send(value: unknown): unknown } },
  error: unknown,
) {
  if (
    error instanceof CostingDomainError ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      error.name === 'CostingDomainError' &&
      'code' in error &&
      'message' in error)
  ) {
    const err = error as { code: string; message: string };
    return reply
      .code(err.code === 'NOT_FOUND' ? 404 : err.code === 'CONFLICT' ? 409 : 422)
      .send({ error: { code: err.code, message: err.message } });
  }
  throw error;
}

export function registerCostingRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
): void {
  for (const abandon of [false, true]) {
    app.route<{ Params: { positionId: string; requestKey: string } }>({
      method: abandon ? 'POST' : 'GET',
      url: `/admin/costing/valuation-queue/:positionId/posts/:requestKey${abandon ? '/abandon' : ''}`,
      schema: { params: Type.Object({ positionId: uuid, requestKey: uuid }) },
      handler: async (request, reply) => {
        const active = await context(database, auth, request.headers, 'costing.valuation.post');
        if (!active)
          return reply.code(403).send({
            error: { code: 'FORBIDDEN', message: 'Valuation posting access is required.' },
          });
        reply.header('cache-control', 'private, no-store');
        try {
          return {
            data: await recoverStockValuationPosting(
              database.db,
              {
                ...active,
                positionId: request.params.positionId,
                idempotencyKey: request.params.requestKey,
              },
              abandon,
            ),
          };
        } catch (error) {
          return sendError(reply, error);
        }
      },
    });
  }
  app.post<{ Params: { valuationId: string } }>(
    '/admin/costing/existing-valuations/:valuationId/retry-verification',
    { schema: { params: Type.Object({ valuationId: uuid }) } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.post');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Valuation posting access is required.' } });
      reply.header('cache-control', 'private, no-store');
      try {
        return {
          data: await retryStockValuationVerification(database.db, {
            ...active,
            valuationId: request.params.valuationId,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { positionId: string }; Body: Static<typeof historicalReviewInput> }>(
    '/admin/costing/valuation-queue/:positionId/historical-reviews',
    { schema: { params: Type.Object({ positionId: uuid }), body: historicalReviewInput } },
    async (request, reply) => {
      const active = await context(
        database,
        auth,
        request.headers,
        request.body.valuationId || request.body.historicalPostingId
          ? 'costing.valuation.correct'
          : 'costing.valuation.post',
      );
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Stock costing access is required.' } });
      try {
        return {
          data: await submitHistoricalStockCostReview(database.db, {
            ...active,
            positionId: request.params.positionId,
            ...request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.get<{ Querystring: Static<typeof costingJournalQuery> }>(
    '/admin/costing/journal',
    { schema: { querystring: costingJournalQuery } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.view');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Costing access is required.' } });
      try {
        return {
          data: await listCostingJournal(database.db, {
            organizationId: active.organizationId,
            allowedLocationIds: locationScopeIds(active, 'costing.view'),
            page: request.query.page ?? 1,
            kind: request.query.kind ?? 'POSTINGS',
            reportingPeriod: request.query.reportingPeriod,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { postingId: string } }>(
    '/admin/costing/historical-postings/:postingId/retry-verification',
    { schema: { params: Type.Object({ postingId: uuid }) } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.review');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Finance review access is required.' } });
      try {
        return {
          data: await retryHistoricalCostVerification(database.db, {
            ...active,
            postingId: request.params.postingId,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { reviewId: string }; Body: Static<typeof historicalPostingInput> }>(
    '/admin/costing/historical-reviews/:reviewId/posting-preview',
    { schema: { params: Type.Object({ reviewId: uuid }), body: historicalPostingInput } },
    async (request, reply) => {
      const active = await context(
        database,
        auth,
        request.headers,
        'costing.valuation.review.post',
      );
      if (!active)
        return reply
          .code(403)
          .send({
            error: { code: 'FORBIDDEN', message: 'Reviewed cost posting access is required.' },
          });
      try {
        return {
          data: await previewHistoricalCostPosting(database.db, {
            ...active,
            reviewId: request.params.reviewId,
            posting: request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { reviewId: string }; Body: Static<typeof historicalPostingCommand> }>(
    '/admin/costing/historical-reviews/:reviewId/post',
    { schema: { params: Type.Object({ reviewId: uuid }), body: historicalPostingCommand } },
    async (request, reply) => {
      const active = await context(
        database,
        auth,
        request.headers,
        'costing.valuation.review.post',
      );
      if (!active)
        return reply
          .code(403)
          .send({
            error: { code: 'FORBIDDEN', message: 'Reviewed cost posting access is required.' },
          });
      try {
        return {
          data: await postHistoricalCost(database.db, {
            ...active,
            reviewId: request.params.reviewId,
            ...request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { reviewId: string }; Body: Static<typeof historicalDecisionInput> }>(
    '/admin/costing/historical-reviews/:reviewId/decision',
    { schema: { params: Type.Object({ reviewId: uuid }), body: historicalDecisionInput } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.review');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Finance review access is required.' } });
      try {
        return {
          data: await decideHistoricalStockCostReview(database.db, {
            ...active,
            reviewId: request.params.reviewId,
            ...request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { valuationId: string }; Body: Static<typeof correctionInput> }>(
    '/admin/costing/existing-valuations/:valuationId/correction-preview',
    { schema: { params: Type.Object({ valuationId: uuid }), body: correctionInput } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.correct');
      if (!active)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'Valuation correction access is required.' },
        });
      try {
        return {
          data: await previewExistingStockCorrection(database.db, {
            ...active,
            valuationId: request.params.valuationId,
            correction: request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { valuationId: string }; Body: Static<typeof correctionPost> }>(
    '/admin/costing/existing-valuations/:valuationId/corrections',
    { schema: { params: Type.Object({ valuationId: uuid }), body: correctionPost } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.correct');
      if (!active)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'Valuation correction access is required.' },
        });
      try {
        return {
          data: await postExistingStockCorrection(database.db, {
            ...active,
            valuationId: request.params.valuationId,
            ...request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { positionId: string }; Body: Static<typeof stockValuationInput> }>(
    '/admin/costing/valuation-queue/:positionId/preview',
    { schema: { params: Type.Object({ positionId: uuid }), body: stockValuationInput } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.post');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Valuation posting access is required.' } });
      reply.header('cache-control', 'private, no-store');
      try {
        return {
          data: await previewExistingStockValuation(database.db, {
            ...active,
            positionId: request.params.positionId,
            valuation: request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post<{ Params: { positionId: string }; Body: Static<typeof stockValuationPost> }>(
    '/admin/costing/valuation-queue/:positionId/post',
    { schema: { params: Type.Object({ positionId: uuid }), body: stockValuationPost } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.valuation.post');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Valuation posting access is required.' } });
      reply.header('cache-control', 'private, no-store');
      try {
        return {
          data: await postExistingStockValuation(database.db, {
            ...active,
            positionId: request.params.positionId,
            ...request.body,
          }),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.get<{ Querystring: Static<typeof valuationQueueQuery> }>(
    '/admin/costing/valuation-queue',
    { schema: { querystring: valuationQueueQuery } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.view');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Costing access is required.' } });
      reply.header('cache-control', 'private, no-store');
      return {
        data: await listInventoryValuationQueue(database.db, {
          ...request.query,
          allowedLocationIds: locationScopeIds(active, 'costing.view'),
          organizationId: active.organizationId,
          page: request.query.page ?? 1,
          pageSize: 25,
        }),
      };
    },
  );
  app.get<{ Params: { positionId: string } }>(
    '/admin/costing/valuation-queue/:positionId',
    { schema: { params: Type.Object({ positionId: uuid }) } },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'costing.view');
      if (!active)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Costing access is required.' } });
      reply.header('cache-control', 'private, no-store');
      const data = await getInventoryValuationDetail(database.db, {
        organizationId: active.organizationId,
        positionId: request.params.positionId,
        allowedLocationIds: locationScopeIds(active, 'costing.view'),
      });
      if (!data)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Stock position not found.' } });
      return { data };
    },
  );
  app.get('/admin/cost-layers', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'costing.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return { data: await listCostLayers(database.db, active.organizationId) };
  });
  app.get('/admin/costing/cogs', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'costing.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await listCogsRecognitions(
        database.db,
        active.organizationId,
        locationScopeIds(active, 'costing.view'),
      ),
    };
  });
  app.get('/admin/costing/valuation', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'costing.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const query = request.query as { inventoryItemId?: string; locationId?: string };
    return {
      data: await getInventoryValuation(database.db, {
        organizationId: active.organizationId,
        ...query,
      }),
    };
  });
  app.get('/admin/costing/outbound-assignments', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'costing.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await listOutboundCostAssignments(
        database.db,
        active.organizationId,
        locationScopeIds(active, 'costing.view'),
      ),
    };
  });
  app.post(
    '/admin/landed-cost/worksheets',
    {
      schema: {
        body: Type.Object({
          shipmentId: Type.String({ minLength: 1 }),
          baseCurrencyCode: Type.Optional(Type.String({ minLength: 3, maxLength: 3 })),
          notes: Type.Optional(Type.String()),
        }),
      },
    },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'landed_cost.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        return reply.code(201).send({
          data: await createLandedCostWorksheet(database.db, {
            ...active,
            ...(request.body as { shipmentId: string; baseCurrencyCode: string; notes?: string }),
          }),
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.get('/admin/landed-cost/worksheets', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'landed_cost.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await listLandedCostWorksheets(
        database.db,
        active.organizationId,
        request.query as { shipmentId?: string },
      ),
    };
  });
  app.get('/admin/landed-cost/worksheets/:worksheetId', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'landed_cost.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      return {
        data: await getLandedCostWorksheet(database.db, {
          organizationId: active.organizationId,
          worksheetId: (request.params as { worksheetId: string }).worksheetId,
        }),
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });
  app.post(
    '/admin/landed-cost/worksheets/:worksheetId/revisions',
    {
      schema: {
        body: Type.Object({
          kind: Type.Union([Type.Literal('ADJUSTMENT'), Type.Literal('CREDIT')]),
        }),
      },
    },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'landed_cost.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        return reply.code(201).send({
          data: await createLandedCostRevision(database.db, {
            ...active,
            worksheetId: (request.params as { worksheetId: string }).worksheetId,
            ...(request.body as { kind: 'ADJUSTMENT' | 'CREDIT' }),
          }),
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post(
    '/admin/landed-cost/worksheets/:worksheetId/revisions/:revisionId/discard',
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'landed_cost.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        return reply.send({
          data: await discardLandedCostDraftRevision(database.db, {
            ...active,
            worksheetId: (request.params as { worksheetId: string; revisionId: string })
              .worksheetId,
            revisionId: (request.params as { worksheetId: string; revisionId: string }).revisionId,
          }),
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.post(
    '/admin/landed-cost/revisions/:revisionId/components',
    {
      schema: {
        body: Type.Object({
          costType: Type.String({ minLength: 1 }),
          scope: Type.Union([Type.Literal('GLOBAL'), Type.Literal('DIRECT')]),
          directShipmentAllocationId: Type.Optional(Type.String()),
          originalAmount: money,
          originalCurrencyCode: Type.String({ minLength: 3, maxLength: 3 }),
          fxRate: Type.Optional(Type.String({ pattern: '^\\d+(?:\\.\\d{1,12})?$' })),
          fxSource: Type.Optional(Type.String()),
          valueStatus: Type.Union([
            Type.Literal('ESTIMATED'),
            Type.Literal('ACTUAL'),
            Type.Literal('CREDIT'),
          ]),
          allocationMethod: methods,
          reference: Type.Optional(Type.String()),
          financeExpenseId: Type.Optional(Type.String()),
          notes: Type.Optional(Type.String()),
        }),
      },
    },
    async (request, reply) => {
      const active = await context(database, auth, request.headers, 'landed_cost.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        return reply.code(201).send({
          data: await addLandedCostComponent(database.db, {
            ...active,
            revisionId: (request.params as { revisionId: string }).revisionId,
            ...(request.body as Omit<
              Parameters<typeof addLandedCostComponent>[1],
              'organizationId' | 'revisionId'
            > & { allocationMethod: AllocationMethod }),
          }),
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );
  app.get('/admin/landed-cost/revisions/:revisionId/preview', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'landed_cost.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      return {
        data: await previewLandedCostWorksheet(database.db, {
          organizationId: active.organizationId,
          revisionId: (request.params as { revisionId: string }).revisionId,
        }),
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });
  app.post('/admin/landed-cost/revisions/:revisionId/finalize', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'landed_cost.finalize');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      await finalizeLandedCostWorksheet(database.db, {
        ...active,
        revisionId: (request.params as { revisionId: string }).revisionId,
      });
      return reply.code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });
  app.delete('/admin/landed-cost/components/:componentId', async (request, reply) => {
    const active = await context(database, auth, request.headers, 'landed_cost.manage');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      await deleteLandedCostComponent(database.db, {
        ...active,
        componentId: (request.params as { componentId: string }).componentId,
      });
      return reply.code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
