import { Type, type Static } from 'typebox';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseClient } from '@maevelle/database';
import * as finance from '@maevelle/database/finance';

const page = Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 }));
const pageQuery = Type.Object({ page });
const date = Type.String({ format: 'date' });
const currency = Type.String({ pattern: '^[A-Z]{3}$' });
const params = Type.Object({ id: Type.String({ format: 'uuid' }) });
const accountQuery = Type.Object({ page, q: Type.Optional(Type.String({ maxLength: 100 })) });
const account = Type.Object({
  code: Type.String({ minLength: 1, maxLength: 32 }),
  name: Type.String({ minLength: 1, maxLength: 160 }),
  class: Type.Union([
    Type.Literal('ASSET'),
    Type.Literal('LIABILITY'),
    Type.Literal('EQUITY'),
    Type.Literal('INCOME'),
    Type.Literal('EXPENSE'),
  ]),
});
const period = Type.Object({
  label: Type.String({ minLength: 1, maxLength: 100 }),
  from: date,
  to: date,
});
const journal = Type.Object({
  date,
  currency,
  description: Type.String({ minLength: 4, maxLength: 500 }),
  idempotencyKey: Type.String({ minLength: 8, maxLength: 120 }),
  lines: Type.Array(
    Type.Object({
      code: Type.String({ minLength: 1, maxLength: 32 }),
      amount: Type.String({ pattern: '^-?(0|[1-9][0-9]{0,15})([.][0-9]{1,4})?$', maxLength: 22 }),
    }),
    { minItems: 2, maxItems: 100 },
  ),
});
const trialQuery = Type.Object({ from: date, to: date, currency, page });

type Actor = { organizationId: string; actorId: string };
type Request = FastifyRequest;
type Reply = FastifyReply;

export function registerAccountingRoutes(
  app: FastifyInstance,
  { db }: DatabaseClient,
  authorize: (request: Request, capability: string) => Promise<Actor | undefined>,
  failure: (reply: Reply, error: unknown) => unknown,
) {
  const secured =
    <T>(
      capability: 'view' | 'post' | 'close',
      handler: (req: Request, actor: Actor) => Promise<T>,
    ) =>
    async (req: Request, reply: Reply) => {
      const actor = await authorize(req, `finance.accounting.${capability}`);
      if (!actor)
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: 'Accounting permission is required.' } });
      try {
        return { data: await handler(req, actor) };
      } catch (error) {
        return failure(reply, error);
      }
    };

  const root = '/admin/finance/accounting';
  app.get(
    root + '/accounts',
    { schema: { querystring: accountQuery } },
    secured('view', (req, actor) => {
      const query = req.query as Static<typeof accountQuery>;
      return finance.ledgerAccounts(
        db,
        actor.organizationId,
        query.page ?? 1,
        query.q?.trim() ?? '',
      );
    }),
  );
  app.post(
    root + '/accounts',
    { schema: { body: account } },
    secured('post', (req, actor) =>
      finance.createLedgerAccount(db, actor, req.body as Static<typeof account>),
    ),
  );
  app.get(
    root + '/periods',
    { schema: { querystring: pageQuery } },
    secured('view', (req, actor) =>
      finance.accountingPeriods(
        db,
        actor.organizationId,
        (req.query as Static<typeof pageQuery>).page ?? 1,
      ),
    ),
  );
  app.post(
    root + '/periods',
    { schema: { body: period } },
    secured('close', (req, actor) =>
      finance.createAccountingPeriod(db, actor, req.body as Static<typeof period>),
    ),
  );
  app.post(
    root + '/periods/:id/close',
    { schema: { params } },
    secured('close', (req, actor) =>
      finance.closeAccountingPeriod(db, actor, (req.params as Static<typeof params>).id),
    ),
  );
  app.get(
    root + '/journals',
    { schema: { querystring: pageQuery } },
    secured('view', (req, actor) =>
      finance.accountingJournals(
        db,
        actor.organizationId,
        (req.query as Static<typeof pageQuery>).page ?? 1,
      ),
    ),
  );
  app.post(
    root + '/journals',
    { schema: { body: journal } },
    secured('post', (req, actor) =>
      finance.postAccountingJournal(db, actor, req.body as Static<typeof journal>),
    ),
  );
  const reverse = Type.Object({
    date,
    reason: Type.String({ minLength: 4, maxLength: 500 }),
    idempotencyKey: Type.String({ minLength: 8, maxLength: 120 }),
  });
  app.post(
    root + '/journals/:id/reverse',
    { schema: { params, body: reverse } },
    secured('post', (req, actor) =>
      finance.reverseAccountingJournal(
        db,
        actor,
        (req.params as Static<typeof params>).id,
        req.body as Static<typeof reverse>,
      ),
    ),
  );
  app.get(
    root + '/journals/:id/lines',
    { schema: { params } },
    secured('view', (req, actor) =>
      finance.accountingJournalLines(
        db,
        actor.organizationId,
        (req.params as Static<typeof params>).id,
      ),
    ),
  );
  app.get(
    root + '/trial-balance',
    { schema: { querystring: trialQuery } },
    secured('view', (req, actor) => {
      const query = req.query as Static<typeof trialQuery>;
      return finance.accountingTrialBalance(
        db,
        actor.organizationId,
        query.from,
        query.to,
        query.currency,
        query.page ?? 1,
      );
    }),
  );
  app.get(
    root + '/management-report',
    { schema: { querystring: trialQuery } },
    secured('view', (req, actor) => {
      const query = req.query as Static<typeof trialQuery>;
      return finance.accountingManagementReport(
        db,
        actor.organizationId,
        query.from,
        query.to,
        query.currency,
      );
    }),
  );
}
