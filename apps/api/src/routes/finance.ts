import { registerFinanceCommandRecovery } from './finance-command-recovery.js';
import { registerAccountingRoutes } from './accounting.js';
import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import * as finance from '@maevelle/database/finance';
import { authorizeFinanceAdmin as admin } from './finance-admin-access.js';
import type { createAuth } from '../auth/auth.js';

type Auth = ReturnType<typeof createAuth>;
const body = <T>(value: unknown) => value as T;
function failure(
  reply: { code(value: number): { send(value: unknown): unknown } },
  error: unknown,
) {
  if (error instanceof finance.FinanceDomainError)
    return reply
      .code(error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 422)
      .send({ error: { code: error.code, message: error.message } });
  throw error;
}
const key = Type.String({ minLength: 8 });
const accountParams = Type.Object({ id: Type.String({ format: 'uuid' }) });

export function registerFinanceRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
): void {
  registerFinanceCommandRecovery(app, database, auth, failure);
  app.get(
    '/admin/finance/accounts/:id/statement.csv',
    {
      schema: {
        params: accountParams,
        querystring: Type.Object({
          from: Type.String({ format: 'date' }),
          to: Type.String({ format: 'date' }),
        }),
      },
    },
    async (req, reply) => {
      const actor = await admin(database, auth, req.headers, 'finance.cash.view');
      if (!actor)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Ledger access is required.' } });
      const { id } = req.params as { id: string };
      const { from, to } = req.query as { from: string; to: string };
      try {
        const csv = await finance.exportAccountStatement(
          database.db,
          actor.organizationId,
          id,
          from,
          to,
        );
        return reply
          .type('text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="statement-${from}-${to}.csv"`)
          .send(csv);
      } catch (error) {
        registerAccountingRoutes(
          app,
          database,
          (req, capability) => admin(database, auth, req.headers, capability),
          failure,
        );
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/finance/cash-adjustments/:id/reverse',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          reason: Type.String({ minLength: 4, maxLength: 500 }),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.record_manual');
      if (!a)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'Manual cash adjustment permission is required.' },
        });
      const { id } = body<{ id: string }>(req.params);
      const input = body<{ reason: string; idempotencyKey: string }>(req.body);
      try {
        return {
          data: await finance.reverseCashAdjustment(database.db, {
            organizationId: a.organizationId,
            actorId: a.actorId,
            transactionId: id,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/finance/transfers/:id/reverse',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          reason: Type.String({ minLength: 4, maxLength: 500 }),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const actor = await admin(database, auth, req.headers, 'finance.transfers.create');
      if (!actor)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Transfer permission is required.' } });
      const input = body<{ reason: string; idempotencyKey: string }>(req.body);
      try {
        return {
          data: await finance.reverseInternalTransfer(database.db, {
            organizationId: actor.organizationId,
            actorId: actor.actorId,
            transactionId: (req.params as { id: string }).id,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  const statementPage = Type.Object({
    page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
  });
  const statementAmount = Type.String({ minLength: 1, maxLength: 22 });
  const statementLine = Type.Object({
    date: Type.String({ format: 'date' }),
    reference: Type.String({ minLength: 1, maxLength: 300 }),
    amount: statementAmount,
  });
  app.get(
    '/admin/finance/accounts/:id/statements',
    { schema: { params: accountParams, querystring: statementPage } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.view');
      if (!a)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Statement access is required.' } });
      return {
        data: await finance.listStatements(
          database.db,
          a.organizationId,
          (req.params as { id: string }).id,
          (req.query as { page?: number }).page ?? 1,
        ),
      };
    },
  );
  app.post(
    '/admin/finance/accounts/:id/statements',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          reference: Type.String({ minLength: 1, maxLength: 160 }),
          currency: Type.String({ pattern: '^[A-Z]{3}$' }),
          from: Type.String({ format: 'date' }),
          to: Type.String({ format: 'date' }),
          opening: statementAmount,
          closing: statementAmount,
          lines: Type.Array(statementLine, { maxItems: 5000 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Reconciliation management permission is required.',
          },
        });
      try {
        return {
          data: await finance.importStatement(database.db, a, {
            ...body<Parameters<typeof finance.importStatement>[2]>(req.body),
            accountId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/statements/:id',
    { schema: { params: accountParams, querystring: statementPage } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.view');
      if (!a)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Statement access is required.' } });
      try {
        return {
          data: await finance.getStatement(
            database.db,
            a.organizationId,
            (req.params as { id: string }).id,
            (req.query as { page?: number }).page ?? 1,
          ),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/statements/:id/lines/:lineId/candidates',
    {
      schema: {
        params: Type.Object({
          id: Type.String({ format: 'uuid' }),
          lineId: Type.String({ format: 'uuid' }),
        }),
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
          q: Type.Optional(Type.String({ maxLength: 120 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Reconciliation management permission is required.',
          },
        });
      const { id, lineId } = body<{ id: string; lineId: string }>(req.params);
      const { page = 1, q = '' } = body<{ page?: number; q?: string }>(req.query);
      try {
        return {
          data: await finance.statementMatchCandidates(
            database.db,
            a.organizationId,
            id,
            lineId,
            page,
            q.trim(),
          ),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/finance/statements/:id/lines/:lineId/match',
    {
      schema: {
        params: Type.Object({
          id: Type.String({ format: 'uuid' }),
          lineId: Type.String({ format: 'uuid' }),
        }),
        body: Type.Object({
          transactionNumber: Type.Union([
            Type.Null(),
            Type.String({ minLength: 1, maxLength: 160 }),
          ]),
          expectedTransactionNumber: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Reconciliation management permission is required.',
          },
        });
      const { id, lineId } = req.params as { id: string; lineId: string };
      try {
        const input = body<{
          transactionNumber: string | null;
          expectedTransactionNumber?: string;
        }>(req.body);
        return {
          data: await finance.matchStatementLine(
            database.db,
            a,
            id,
            lineId,
            input.transactionNumber,
            input.expectedTransactionNumber,
          ),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/statements/:id/close',
    { schema: { params: accountParams } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Reconciliation management permission is required.',
          },
        });
      try {
        return {
          data: await finance.closeStatement(database.db, a, (req.params as { id: string }).id),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/treasury-receipts',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.view');
      if (!a)
        return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const { page = 1 } = body<{ page?: number }>(req.query);
      return {
        data: await finance.listTreasuryReceipts(database.db, a.organizationId, a.actorId, page),
      };
    },
  );
  app.get('/admin/finance/safety', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.accounts.view');
    if (!a)
      return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
    return { data: await finance.getFinanceSafetyStatus(database.db, a.organizationId) };
  });
  app.get('/admin/finance/overview', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.cash.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    return { data: await finance.getFinanceOverview(database.db, a.organizationId) };
  });
  app.get(
    '/admin/finance/trends',
    {
      schema: {
        querystring: Type.Object({
          range: Type.Optional(
            Type.Union([
              Type.Literal('LAST_7_DAYS'),
              Type.Literal('LAST_30_DAYS'),
              Type.Literal('LAST_90_DAYS'),
              Type.Literal('THIS_MONTH'),
            ]),
          ),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      const range = (req.query as { range?: finance.FinanceTrendRange }).range ?? 'LAST_30_DAYS';
      return { data: await finance.getFinanceTrends(database.db, a.organizationId, range) };
    },
  );
  app.get('/admin/finance/accounts', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.accounts.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    return { data: await finance.listFinancialAccounts(database.db, a.organizationId) };
  });
  app.get(
    '/admin/finance/accounts/options',
    {
      schema: {
        querystring: Type.Object({
          q: Type.Optional(Type.String({ maxLength: 120 })),
          currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
          status: Type.Optional(Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')])),
          excludeId: Type.Optional(Type.String({ format: 'uuid' })),
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.view');
      if (!a)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'You do not have permission to view accounts.' },
        });
      return {
        data: await finance.searchAccountOptions(database.db, a.organizationId, body(req.query)),
      };
    },
  );
  app.get(
    '/admin/finance/accounts/directory',
    {
      schema: {
        querystring: Type.Object({
          q: Type.Optional(Type.String({ maxLength: 120 })),
          type: Type.Optional(
            Type.Union([
              Type.Literal('BANK'),
              Type.Literal('CASH'),
              Type.Literal('MOBILE_WALLET'),
              Type.Literal('OTHER'),
            ]),
          ),
          status: Type.Optional(Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')])),
          currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
          sort: Type.Optional(
            Type.Union([Type.Literal('balance'), Type.Literal('name'), Type.Literal('activity')]),
          ),
          order: Type.Optional(Type.Union([Type.Literal('asc'), Type.Literal('desc')])),
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.view');
      if (!a)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'You do not have permission to view accounts.' },
        });
      return {
        data: await finance.listAccountDirectory(database.db, a.organizationId, body(req.query)),
      };
    },
  );
  app.get(
    '/admin/finance/ledger',
    {
      schema: {
        querystring: Type.Object({
          accountId: Type.Optional(Type.String({ format: 'uuid' })),
          q: Type.Optional(Type.String()),
          transactionType: Type.Optional(
            Type.Union([
              Type.Literal('ALL'),
              Type.Literal('OPENING_BALANCE'),
              Type.Literal('EXPENSE_PAYMENT'),
              Type.Literal('INTERNAL_TRANSFER'),
              Type.Literal('EXTERNAL_ADJUSTMENT'),
              Type.Literal('PAYMENT_SOURCE_POSTING'),
              Type.Literal('REFUND_SOURCE_POSTING'),
              Type.Literal('COD_SETTLEMENT'),
              Type.Literal('CAPITAL_CONTRIBUTION'),
              Type.Literal('OWNER_FUNDED_EXPENSE'),
              Type.Literal('CAPITAL_WITHDRAWAL'),
              Type.Literal('CAPITAL_REVERSAL'),
              Type.Literal('ASSET_SALE'),
            ]),
          ),
          direction: Type.Optional(
            Type.Union([Type.Literal('ALL'), Type.Literal('IN'), Type.Literal('OUT')]),
          ),
          from: Type.Optional(Type.String({ format: 'date' })),
          to: Type.Optional(Type.String({ format: 'date' })),
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      const query = req.query as {
        accountId?: string;
        q?: string;
        transactionType?: finance.FinanceTransactionType | 'ALL';
        direction?: 'ALL' | 'IN' | 'OUT';
        from?: string;
        to?: string;
        page?: number;
        pageSize?: number;
      };
      const { q, ...filters } = query;
      return {
        data: await finance.listLedger(database.db, a.organizationId, {
          ...filters,
          ...(q ? { query: q } : {}),
        }),
      };
    },
  );
  app.get(
    '/admin/finance/accounts/:id',
    { schema: { params: accountParams } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        return {
          data: await finance.getFinancialAccountDetail(
            database.db,
            a.organizationId,
            (req.params as { id: string }).id,
          ),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/accounts/:id/status',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          status: Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]),
          expectedVersion: Type.Integer({ minimum: 1 }),
          reason: Type.String({ minLength: 4, maxLength: 1000 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          status: 'ACTIVE' | 'INACTIVE';
          expectedVersion: number;
          reason: string;
        }>(req.body);
        return {
          data: await finance.changeFinancialAccountStatus(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            accountId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.patch(
    '/admin/finance/accounts/:id',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
          referenceLabel: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
          expectedVersion: Type.Integer({ minimum: 1 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          name?: string;
          referenceLabel?: string | null;
          expectedVersion: number;
        }>(req.body);
        return {
          data: await finance.updateFinancialAccount(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            accountId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/accounts/:id/opening-balance',
    {
      schema: {
        params: accountParams,
        body: Type.Object({
          amount: Type.String({ minLength: 1, maxLength: 30 }),
          description: Type.Optional(Type.String({ maxLength: 500 })),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          amount: string;
          description?: string;
          idempotencyKey: string;
        }>(req.body);
        return reply.code(201).send({
          data: await finance.setFinancialAccountOpeningBalance(database.db, {
            organizationId: a.organizationId,
            actorId: a.actorId,
            accountId: (req.params as { id: string }).id,
            amount: p.amount,
            ...(p.description ? { description: p.description } : {}),
            idempotencyKey: p.idempotencyKey,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/accounts',
    {
      schema: {
        body: Type.Object({
          accountNumber: Type.String({ minLength: 1, maxLength: 50 }),
          name: Type.String({ minLength: 1, maxLength: 100 }),
          accountType: Type.Union([
            Type.Literal('CASH'),
            Type.Literal('BANK'),
            Type.Literal('MOBILE_WALLET'),
            Type.Literal('OTHER'),
          ]),
          currencyCode: Type.String({ minLength: 3, maxLength: 3 }),
          referenceLabel: Type.Optional(Type.String({ maxLength: 200 })),
          openingBalance: Type.Optional(Type.String({ maxLength: 30 })),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.accounts.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.createFinancialAccount>[1], 'organizationId' | 'actorId'>
        >(req.body);
        return reply.code(201).send({
          data: await finance.createFinancialAccount(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get('/admin/finance/categories', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.expenses.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    return { data: await finance.listExpenseCategories(database.db, a.organizationId) };
  });
  app.post(
    '/admin/finance/categories',
    {
      schema: {
        body: Type.Object({
          code: Type.String(),
          name: Type.String(),
          classification: Type.Optional(Type.String()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.categories.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        return reply.code(201).send({
          data: await finance.createExpenseCategory(database.db, {
            ...body<Omit<Parameters<typeof finance.createExpenseCategory>[1], 'organizationId'>>(
              req.body,
            ),
            organizationId: a.organizationId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.patch(
    '/admin/finance/categories/:id',
    {
      schema: {
        body: Type.Object({
          name: Type.Optional(Type.String({ minLength: 1 })),
          code: Type.Optional(Type.String({ minLength: 1 })),
          status: Type.Optional(Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')])),
          classification: Type.Optional(Type.String()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.categories.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          name?: string;
          code?: string;
          status?: 'ACTIVE' | 'INACTIVE';
          classification?: string;
        }>(req.body);
        return reply.send({
          data: await finance.updateExpenseCategory(database.db, {
            ...p,
            organizationId: a.organizationId,
            categoryId: (req.params as { id: string }).id,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/expenses',
    {
      schema: {
        querystring: Type.Object({
          q: Type.Optional(Type.String()),
          categoryId: Type.Optional(Type.String({ format: 'uuid' })),
          accountId: Type.Optional(Type.String({ format: 'uuid' })),
          status: Type.Optional(
            Type.Union([Type.Literal('ALL'), Type.Literal('RECORDED'), Type.Literal('CANCELLED')]),
          ),
          paymentState: Type.Optional(
            Type.Union([Type.Literal('ALL'), Type.Literal('OUTSTANDING'), Type.Literal('PAID')]),
          ),
          from: Type.Optional(Type.String({ format: 'date' })),
          to: Type.Optional(Type.String({ format: 'date' })),
          sourceDomain: Type.Optional(
            Type.Union([
              Type.Literal('procurement.purchase'),
              Type.Literal('inbound_shipment.shipment'),
            ]),
          ),
          sourceId: Type.Optional(Type.String({ format: 'uuid' })),
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      const query = req.query as {
        q?: string;
        categoryId?: string;
        accountId?: string;
        status?: 'ALL' | 'RECORDED' | 'CANCELLED';
        paymentState?: 'ALL' | 'OUTSTANDING' | 'PAID';
        from?: string;
        to?: string;
        sourceDomain?: 'procurement.purchase' | 'inbound_shipment.shipment';
        sourceId?: string;
        page?: number;
        pageSize?: number;
      };
      const { q, ...filters } = query;
      return {
        data: await finance.listExpenses(database.db, a.organizationId, {
          ...filters,
          ...(q ? { query: q } : {}),
        }),
      };
    },
  );
  app.get('/admin/finance/expenses/summary', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.expenses.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    return {
      data: await finance.getExpensesSummary(database.db, a.organizationId),
    };
  });
  app.get('/admin/finance/expenses/:id', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.expenses.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    try {
      return {
        data: await finance.getExpenseDetail(
          database.db,
          a.organizationId,
          (req.params as { id: string }).id,
        ),
      };
    } catch (e) {
      return failure(reply, e);
    }
  });
  app.post(
    '/admin/finance/expenses',
    {
      schema: {
        body: Type.Object({
          categoryId: Type.String(),
          amount: Type.String(),
          currencyCode: Type.String(),
          description: Type.String(),
          expenseDate: Type.String(),
          payeeName: Type.Optional(Type.String({ maxLength: 200 })),
          externalReference: Type.Optional(Type.String({ maxLength: 200 })),
          notes: Type.Optional(Type.String({ maxLength: 2000 })),
          accountId: Type.Optional(Type.String({ format: 'uuid' })),
          capitalContributorId: Type.Optional(Type.String({ format: 'uuid' })),
          paymentReference: Type.Optional(Type.String({ maxLength: 200 })),
          sourceDomain: Type.Optional(
            Type.Union([
              Type.Literal('procurement.purchase'),
              Type.Literal('inbound_shipment.shipment'),
            ]),
          ),
          sourceId: Type.Optional(Type.String()),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.create');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.createExpense>[1], 'organizationId' | 'actorId'>
        >(req.body);
        if (p.capitalContributorId) {
          const capitalAdmin = await admin(database, auth, req.headers, 'finance.capital.manage');
          if (!capitalAdmin)
            return reply.code(403).send({
              error: {
                code: 'FORBIDDEN',
                message: 'You do not have permission for this finance operation.',
              },
            });
        }
        return reply.code(201).send({
          data: await finance.createExpense(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.patch(
    '/admin/finance/expenses/:id',
    {
      schema: {
        body: Type.Object({
          payeeName: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
          externalReference: Type.Optional(
            Type.Union([Type.String({ maxLength: 200 }), Type.Null()]),
          ),
          notes: Type.Optional(Type.Union([Type.String({ maxLength: 2000 }), Type.Null()])),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.create');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          payeeName?: string | null;
          externalReference?: string | null;
          notes?: string | null;
        }>(req.body);
        return reply.send({
          data: await finance.updateExpense(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            expenseId: (req.params as { id: string }).id,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/expenses/:id/pay',
    {
      schema: {
        body: Type.Object({
          accountId: Type.String(),
          amount: Type.String(),
          reference: Type.Optional(Type.String({ maxLength: 200 })),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.pay');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.payExpense>[1], 'organizationId' | 'actorId' | 'expenseId'>
        >(req.body);
        return {
          data: await finance.payExpense(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            expenseId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/expense-settlements',
    {
      schema: {
        body: Type.Object({
          accountId: Type.String({ format: 'uuid' }),
          allocations: Type.Array(
            Type.Object({
              expenseId: Type.String({ format: 'uuid' }),
              amount: Type.String({ minLength: 1, maxLength: 30 }),
            }),
            { minItems: 2, maxItems: 100 },
          ),
          reference: Type.Optional(Type.String({ maxLength: 200 })),
          paidAt: Type.Optional(Type.String({ format: 'date-time' })),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.pay');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.settleExpenses>[1], 'organizationId' | 'actorId'>
        >(req.body);
        return reply.code(201).send({
          data: await finance.settleExpenses(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/expenses/:id/cancel',
    {
      schema: {
        body: Type.Object({
          expectedVersion: Type.Integer({ minimum: 1 }),
          reason: Type.String({ minLength: 4, maxLength: 1000 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.create');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{ expectedVersion: number; reason: string }>(req.body);
        return {
          data: await finance.cancelExpense(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            expenseId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/expenses/:id/adjustments',
    {
      schema: {
        body: Type.Object({
          amount: Type.String({ pattern: '^-?(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          adjustmentType: Type.Union([
            Type.Literal('CREDIT'),
            Type.Literal('CORRECTION'),
            Type.Literal('REVERSAL'),
          ]),
          reason: Type.String({ minLength: 4, maxLength: 1000 }),
          expectedVersion: Type.Integer({ minimum: 1 }),
          idempotencyKey: Type.String({ minLength: 1, maxLength: 200 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.expenses.create');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<
            Parameters<typeof finance.adjustExpense>[1],
            'organizationId' | 'actorId' | 'expenseId'
          >
        >(req.body);
        return reply.code(201).send({
          data: await finance.adjustExpense(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            expenseId: (req.params as { id: string }).id,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/transfers',
    {
      schema: {
        body: Type.Object({
          sourceAccountId: Type.String({ format: 'uuid' }),
          destinationAccountId: Type.String({ format: 'uuid' }),
          amount: Type.String({ minLength: 1, maxLength: 30 }),
          reference: Type.Optional(Type.String({ maxLength: 200 })),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.transfers.create');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.createInternalTransfer>[1], 'organizationId' | 'actorId'>
        >(req.body);
        return reply.code(201).send({
          data: await finance.createInternalTransfer(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/movements',
    {
      schema: {
        body: Type.Object({
          accountId: Type.String({ format: 'uuid' }),
          amount: Type.String({ minLength: 1, maxLength: 30 }),
          description: Type.String({ minLength: 4, maxLength: 1000 }),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.record_manual');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.createExternalMovement>[1], 'organizationId' | 'actorId'>
        >(req.body);
        return reply.code(201).send({
          data: await finance.createExternalMovement(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/cod-settlements/outstanding',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cod_settlements.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      return {
        data: await finance.listOutstandingCodSettlementPayments(
          database.db,
          a.organizationId,
          req.query as { page?: number; pageSize?: number },
        ),
      };
    },
  );
  app.get(
    '/admin/finance/cod-settlements',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cod_settlements.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      const query = req.query as { page?: number; pageSize?: number };
      return {
        data: await finance.listCodSettlements(database.db, a.organizationId, query),
      };
    },
  );
  app.post(
    '/admin/finance/cod-settlements',
    {
      schema: {
        body: Type.Object({
          destinationAccountId: Type.String({ minLength: 1 }),
          remittanceReference: Type.String({ minLength: 1, maxLength: 200 }),
          deductionAmount: Type.Optional(Type.String()),
          deductionNote: Type.Optional(Type.String({ maxLength: 1000 })),
          settledAt: Type.Optional(Type.String()),
          allocations: Type.Array(
            Type.Object({
              paymentId: Type.String({ minLength: 1 }),
              amount: Type.String({ minLength: 1 }),
            }),
            { minItems: 1, maxItems: 5000 },
          ),
          idempotencyKey: key,
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cod_settlements.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<Parameters<typeof finance.createCodSettlement>[1], 'organizationId' | 'actorId'>
        >(req.body);
        return reply.code(201).send({
          data: await finance.createCodSettlement(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get(
    '/admin/finance/reconciliations',
    {
      schema: {
        querystring: Type.Object({
          accountId: Type.Optional(Type.String({ format: 'uuid' })),
          status: Type.Optional(
            Type.Union([Type.Literal('ALL'), Type.Literal('OPEN'), Type.Literal('CLOSED')]),
          ),
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.view');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      const query = req.query as {
        accountId?: string;
        status?: 'ALL' | 'OPEN' | 'CLOSED';
        page?: number;
        pageSize?: number;
      };
      return {
        data: await finance.listReconciliations(database.db, a.organizationId, query),
      };
    },
  );
  app.post(
    '/admin/finance/reconciliations',
    {
      schema: {
        body: Type.Object({
          accountId: Type.String({ format: 'uuid' }),
          idempotencyKey: Type.Optional(key),
          statementDate: Type.Optional(Type.String({ format: 'date' })),
          observedBalance: Type.String({ minLength: 1, maxLength: 30 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<
            Parameters<typeof finance.reconcileFinancialAccount>[1],
            'organizationId' | 'actorId'
          >
        >(req.body);
        return reply.code(201).send({
          data: await finance.reconcileFinancialAccount(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/reconciliations/:id/resolve',
    {
      schema: {
        body: Type.Object({
          resolutionCode: Type.Union([
            Type.Literal('EXPLAINED_DIFFERENCE'),
            Type.Literal('EXTERNAL_BALANCE_CORRECTED'),
          ]),
          note: Type.String({ minLength: 4, maxLength: 1000 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<{
          resolutionCode: finance.ReconciliationResolutionCode;
          note: string;
        }>(req.body);
        return {
          data: await finance.resolveReconciliation(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            reconciliationId: (req.params as { id: string }).id,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/reconciliations/:id/reopen',
    { schema: { body: Type.Object({ note: Type.String({ minLength: 4, maxLength: 1000 }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.reconciliation.manage');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        return {
          data: await finance.reopenReconciliation(database.db, {
            organizationId: a.organizationId,
            actorId: a.actorId,
            reconciliationId: (req.params as { id: string }).id,
            note: body<{ note: string }>(req.body).note,
          }),
        };
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/payments/:id/posting',
    {
      schema: {
        params: accountParams,
        body: Type.Object({ accountId: Type.String({ format: 'uuid' }), idempotencyKey: key }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.record_manual');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<
            Parameters<typeof finance.postPaymentToFinancialAccount>[1],
            'organizationId' | 'actorId' | 'paymentId'
          >
        >(req.body);
        return reply.code(201).send({
          data: await finance.postPaymentToFinancialAccount(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            paymentId: (req.params as { id: string }).id,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.post(
    '/admin/finance/refunds/:id/posting',
    {
      schema: {
        params: accountParams,
        body: Type.Object({ accountId: Type.String({ format: 'uuid' }), idempotencyKey: key }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'finance.cash.record_manual');
      if (!a)
        return reply.code(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission for this finance operation.',
          },
        });
      try {
        const p = body<
          Omit<
            Parameters<typeof finance.postRefundToFinancialAccount>[1],
            'organizationId' | 'actorId' | 'refundId'
          >
        >(req.body);
        return reply.code(201).send({
          data: await finance.postRefundToFinancialAccount(database.db, {
            ...p,
            organizationId: a.organizationId,
            actorId: a.actorId,
            refundId: (req.params as { id: string }).id,
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );
  app.get('/admin/finance/integrity', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'finance.cash.view');
    if (!a)
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission for this finance operation.',
        },
      });
    return { data: await finance.verifyFinanceIntegrity(database.db, a.organizationId) };
  });
}
