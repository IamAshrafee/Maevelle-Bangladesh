import { Type } from 'typebox';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseClient } from '@maevelle/database';
import * as finance from '@maevelle/database/finance';
import type { MaevelleAuth } from '../auth/auth.js';
import { authorizeFinanceAdmin } from './finance-admin-access.js';

const exactRoutes = new Map([
  ['/admin/finance/accounts', 'finance.accounts.manage'],
  ['/admin/finance/movements', 'finance.cash.record_manual'],
  ['/admin/finance/transfers', 'finance.transfers.create'],
  ['/admin/finance/cod-settlements', 'finance.cod_settlements.manage'],
  ['/admin/finance/reconciliations', 'finance.reconciliation.manage'],
  ['/admin/finance/accounting/journals', 'finance.accounting.post'],
]);

const parameterRoutes = [
  [/^\/admin\/finance\/accounts\/[a-f\d-]+\/opening-balance$/i, 'finance.accounts.manage'],
  [/^\/admin\/finance\/transfers\/[a-f\d-]+\/reverse$/i, 'finance.transfers.create'],
  [/^\/admin\/finance\/cash-adjustments\/[a-f\d-]+\/reverse$/i, 'finance.cash.record_manual'],
  [/^\/admin\/finance\/accounting\/journals\/[a-f\d-]+\/reverse$/i, 'finance.accounting.post'],
] as const;

function capabilityFor(path: string): string | undefined {
  return exactRoutes.get(path) ?? parameterRoutes.find(([pattern]) => pattern.test(path))?.[1];
}

type Actor = { organizationId: string; actorId: string };

export function registerFinanceCommandRecovery(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: MaevelleAuth,
  failure: (reply: FastifyReply, error: unknown) => unknown,
) {
  const { db } = database;
  const tracked = new WeakMap<FastifyRequest, { actor: Actor; path: string; key: string }>();
  app.addHook('preHandler', async (req, reply) => {
    if (req.method !== 'POST') return;
    const path = req.url.split('?', 1)[0]!;
    const capability = capabilityFor(path);
    if (!capability || !req.body || typeof req.body !== 'object') return;
    const body = req.body as Record<string, unknown>;
    const key = body.idempotencyKey;
    if (typeof key !== 'string' || key.length < 8 || key.length > 160) return;
    const actor = await authorizeFinanceAdmin(database, auth, req.headers, capability);
    if (!actor) return;
    try {
      await finance.recordPendingAdminFinanceCommand(db, actor, path, key, body);
      tracked.set(req, { actor, path, key });
    } catch (error) {
      return failure(reply, error);
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    const command = tracked.get(req);
    if (command && reply.statusCode >= 200 && reply.statusCode < 500) {
      try {
        await finance.settlePendingAdminFinanceCommand(
          db,
          command.actor,
          command.path,
          command.key,
        );
      } catch {
        req.log.error(
          { requestId: req.id },
          'Unable to clear financial command recovery after a confirmed response',
        );
      }
    }
    return payload;
  });

  app.get(
    '/admin/finance/pending-command/review',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
        }),
      },
    },
    async (req, reply) => {
      const actor = await authorizeFinanceAdmin(
        database,
        auth,
        req.headers,
        'finance.recovery.review',
      );
      if (!actor)
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'Finance recovery review permission is required.' },
        });
      const { page = 1 } = req.query as { page?: number };
      const data = await finance.pendingFinanceReview(db, actor.organizationId, page);
      return {
        data: {
          hasNext: data.hasNext,
          items: data.items.map(({ route, ...entry }) => ({
            ...entry,
            operation: capabilityFor(route) ?? 'finance.operation',
          })),
        },
      };
    },
  );

  app.get('/admin/finance/pending-command', async (req, reply) => {
    const actor = await authorizeFinanceAdmin(database, auth, req.headers);
    if (!actor)
      return reply
        .code(403)
        .send({ error: { code: 'FORBIDDEN', message: 'Finance access is required.' } });
    const pending = await finance.getPendingAdminFinanceCommand(db, actor);
    if (!pending) return { data: { pending: null } };
    const capability = capabilityFor(pending.route);
    const authorizedActor =
      capability && (await authorizeFinanceAdmin(database, auth, req.headers, capability));
    if (!authorizedActor) {
      return reply.code(403).send({
        error: {
          code: 'FORBIDDEN',
          message:
            'A pending financial request requires permissions you no longer have. Contact the finance administrator.',
        },
      });
    }
    return { data: { pending } };
  });
}
