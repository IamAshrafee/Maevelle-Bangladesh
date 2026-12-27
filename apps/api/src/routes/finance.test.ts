import Fastify from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization, createOwnerMembership } from '@maevelle/database/platform';
import { registerFinanceRoutes } from './finance.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 3,
});
const app = Fastify();
let organizationId: string;
let foreignOrganizationId: string;
let actorId: string | undefined;
let ownerId: string;
beforeAll(async () => {
  const create = (code: string) =>
    createOrganization(database.db, {
      code: `${code}-${crypto.randomUUID()}`,
      displayName: code,
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
  organizationId = (await create('treasury-http')).id;
  foreignOrganizationId = (await create('foreign-treasury-http')).id;
  const user = await sql<{
    id: string;
  }>`insert into iam.users(name,email,email_normalized,email_verified)
    values ('Treasury Owner',${`treasury-${crypto.randomUUID()}@example.test`},${`treasury-${crypto.randomUUID()}@example.test`},true) returning id`.execute(
    database.db,
  );
  ownerId = user.rows[0]!.id;
  await createOwnerMembership(database.db, organizationId, ownerId, 'Treasury Owner');
  actorId = ownerId;
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.headers['x-test-uncertain-response'] === 'true' && reply.statusCode === 201) {
      reply.code(500);
      return JSON.stringify({ error: { code: 'TEST_UNCERTAIN_RESPONSE' } });
    }
    return payload;
  });
  registerFinanceRoutes(app, database, {
    api: { getSession: async () => (actorId ? { user: { id: actorId } } : null) },
  } as unknown as Parameters<typeof registerFinanceRoutes>[2]);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await database.close();
});

it('registers accounting routes on startup and enforces access', async () => {
  const headers = { 'x-organization-id': organizationId };
  for (const path of [
    '/admin/finance/accounting/accounts?page=1',
    '/admin/finance/accounting/periods?page=1',
    '/admin/finance/accounting/journals?page=1',
    '/admin/finance/accounting/trial-balance?from=2026-01-01&to=2026-12-31&currency=BDT',
  ]) {
    const response = await app.inject({ method: 'GET', url: path, headers });
    expect(response.statusCode, `${path}: ${response.body}`).toBe(200);
  }
  actorId = undefined;
  const denied = await app.inject({ method: 'GET', url: '/admin/finance/accounting/accounts', headers });
  expect(denied.statusCode).toBe(403);
  actorId = ownerId;
});

it('enforces account ownership, validates identifiers, and returns paginated balance checks', async () => {
  const headers = { 'x-organization-id': organizationId };
  const create = (accountNumber: string, openingBalance?: string) =>
    app.inject({
      method: 'POST',
      url: '/admin/finance/accounts',
      headers,
      payload: {
        accountNumber,
        name: accountNumber,
        accountType: 'CASH',
        currencyCode: 'BDT',
        openingBalance,
        idempotencyKey: crypto.randomUUID(),
      },
    });
  const sourceResponse = await create('CASH', '1');
  expect(sourceResponse.statusCode, sourceResponse.body).toBe(201);
  const source = sourceResponse.json().data.id;
  const destinationResponse = await create('BANK');
  const destination = destinationResponse.json().data.id;
  const transfer = {
    sourceAccountId: source,
    destinationAccountId: destination,
    amount: '1',
    idempotencyKey: crypto.randomUUID(),
  };
  const first = await app.inject({
    method: 'POST',
    url: '/admin/finance/transfers',
    headers,
    payload: transfer,
  });
  expect(first.statusCode, first.body).toBe(201);
  const replay = await app.inject({
    method: 'POST',
    url: '/admin/finance/transfers',
    headers,
    payload: transfer,
  });
  expect(replay.statusCode, replay.body).toBe(201);
  expect(replay.json()).toEqual(first.json());
  expect(
    (await app.inject({ method: 'GET', url: '/admin/finance/accounts/invalid-id', headers }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        method: 'GET',
        url: `/admin/finance/accounts/${source}`,
        headers: { 'x-organization-id': foreignOrganizationId },
      })
    ).statusCode,
  ).toBe(403);
  const check = await app.inject({
    method: 'POST',
    url: '/admin/finance/reconciliations',
    headers,
    payload: { accountId: source, observedBalance: '0.0001' },
  });
  expect(check.statusCode, check.body).toBe(201);
  const page = await app.inject({
    method: 'GET',
    url: '/admin/finance/reconciliations?status=OPEN&pageSize=1',
    headers,
  });
  expect(page.statusCode, page.body).toBe(200);
  expect(page.json().data).toMatchObject({
    openCount: 1,
    pagination: { page: 1, pageSize: 1, totalItems: 1 },
    items: [{ difference_amount: '0.0001' }],
  });
  actorId = undefined;
  expect(
    (await app.inject({ method: 'GET', url: '/admin/finance/accounts', headers })).statusCode,
  ).toBe(403);
  actorId = ownerId;
});

it('recovers a committed account request in another session without allowing a replacement', async () => {
  const headers = { 'x-organization-id': organizationId };
  const payload = {
    accountNumber: 'RECOVERY-CHAIN',
    name: 'Recovered account',
    accountType: 'CASH',
    currencyCode: 'BDT',
    idempotencyKey: crypto.randomUUID(),
  };
  const pendingUrl = '/admin/finance/pending-command';
  const path = '/admin/finance/accounts';
  const lost = await app.inject({
    method: 'POST',
    url: path,
    headers: { ...headers, 'x-test-uncertain-response': 'true' },
    payload,
  });
  expect(lost.statusCode, lost.body).toBe(500);
  const recovery = await app.inject({ method: 'GET', url: pendingUrl, headers });
  expect(recovery.json().data.pending).toEqual({ route: path, request_body: payload });
  await sql`update finance.pending_admin_commands set created_at=now()-interval '3 minutes'
    where organization_id=${organizationId} and actor_id=${ownerId}`.execute(database.db);
  const reviewUrl = pendingUrl + '/review';
  const worklist = await app.inject({ method: 'GET', url: reviewUrl, headers });
  expect(worklist.json().data.items).toEqual([
    {
      actor_id: ownerId,
      actor_name: 'Treasury Owner',
      operation: 'finance.accounts.manage',
      created_at: expect.any(String),
    },
  ]);
  expect(
    (
      await app.inject({
        method: 'GET',
        url: reviewUrl,
        headers: { 'x-organization-id': foreignOrganizationId },
      })
    ).statusCode,
  ).toBe(403);
  const unrelated = await app.inject({
    method: 'POST',
    url: path,
    headers,
    payload: { ...payload, idempotencyKey: crypto.randomUUID(), accountNumber: 'REPLACEMENT' },
  });
  expect(unrelated.statusCode, unrelated.body).toBe(409);
  const recovered = await app.inject({
    method: 'POST',
    url: path,
    headers,
    payload: recovery.json().data.pending.request_body,
  });
  expect(recovered.statusCode, recovered.body).toBe(201);
  expect(
    (await app.inject({ method: 'GET', url: pendingUrl, headers })).json().data.pending,
  ).toBeNull();
  const { rows } = await sql`select account_number from finance.financial_accounts
    where organization_id=${organizationId} and account_number in ('RECOVERY-CHAIN', 'REPLACEMENT')`.execute(
    database.db,
  );
  expect(rows).toEqual([{ account_number: 'RECOVERY-CHAIN' }]);
});
