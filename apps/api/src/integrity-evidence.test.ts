import assert from 'node:assert/strict';
import { afterAll, expect, it } from 'vitest';
import Fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization, createStandardMembership } from '@maevelle/database/platform';
import { createAuth } from './auth/auth.js';
import { registerAdminOperationsRoutes } from './routes/admin-operations.js';

const connectionString = process.env.TEST_DATABASE_URL!;
const database = createDatabase({ connectionString, maxConnections: 4 });
const origin = 'http://localhost:3000';
const auth = createAuth(
  parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: connectionString,
    TEST_DATABASE_URL: connectionString,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'synthetic-integrity-evidence-test-secret',
    AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString('base64'),
  }),
  database,
  true,
);
const app = Fastify();
registerAdminOperationsRoutes(app, database, auth);

afterAll(async () => {
  await app.close();
  await database.close();
});

it('returns Finance evidence only to operators who also have Finance access', async () => {
  const organization = await createOrganization(database.db, {
    code: `integrity-evidence-${crypto.randomUUID().slice(0, 8)}`,
    displayName: 'Integrity evidence test',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const email = `integrity-evidence-${crypto.randomUUID()}@test.local`;
  const password = 'synthetic-integrity-operator-password';
  const { user } = await auth.api.signUpEmail({ body: { email, password, name: 'Test Operator' } });
  const userId = user?.id;
  assert.ok(userId, 'Expected signup to create the test operator');
  await createStandardMembership(database.db, organization.id, userId, 'Test Operator');
  const grant = (capability: string) =>
    sql`insert into iam.membership_capability_grants (membership_id,capability_code)
    select id,${capability} from iam.organization_memberships where organization_id=${organization.id} and user_id=${userId}`.execute(
      database.db,
    );
  await grant('admin.integrity.view');
  const finding = await sql<{ id: string }>`insert into platform.integrity_issues
    (organization_id,check_id,check_version,fingerprint,domain,category,issue_type,severity,confidence,status,summary,details)
    values(${organization.id},'finance.core',4,'test-evidence','Finance','FINANCIAL','TEST_FINANCE','ERROR','HIGH','OPEN','Test Finance finding',
      '{"observed":"sensitive test balance","metadata":{"evidence":"sensitive test balance"}}'::jsonb) returning id::text`.execute(
    database.db,
  );
  const findingId = finding.rows[0]!.id;
  const signIn = await auth.handler(
    new Request(`${origin}/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email, password }),
    }),
  );
  expect(signIn.status).toBe(200);
  const headers = {
    cookie: signIn.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; '),
    'x-organization-id': organization.id,
  };

  for (const url of [
    '/admin/integrity',
    '/admin/integrity/overview',
    `/admin/integrity/findings/${findingId}`,
  ]) {
    const response = await app.inject({ url, headers });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).toContain('Test Finance finding');
    expect(response.body).toContain('"restricted":true');
    expect(response.body).not.toContain('sensitive test balance');
  }

  await grant('finance.accounts.view');
  const detail = await app.inject({ url: `/admin/integrity/findings/${findingId}`, headers });
  expect(detail.statusCode, detail.body).toBe(200);
  expect(detail.json().data.details).toMatchObject({ observed: 'sensitive test balance' });
});
