import { afterAll, beforeAll, expect, it } from 'vitest';
import Fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import {
  createOrganization,
  createOwnerMembership,
  createStandardMembership,
} from '@maevelle/database/platform';
import { createAuth } from './auth/auth.js';
import { registerAnnouncementRoutes } from './routes/announcements.js';
import { registerPublicCatalogRoutes } from './routes/public-catalog.js';

const databaseUrl = process.env.TEST_DATABASE_URL!;
const database = createDatabase({ connectionString: databaseUrl, maxConnections: 4 });
const code = `announcements-${crypto.randomUUID().slice(0, 8)}`;
const config = parseConfig({
  NODE_ENV: 'test',
  BETTER_AUTH_URL: 'http://localhost:3000',
  DATABASE_URL: databaseUrl,
  TEST_DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: 'synthetic-announcements-test-secret-with-enough-length',
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 27).toString('base64'),
  STOREFRONT_ORGANIZATION_CODE: code,
});
const auth = createAuth(config, database, true);
const app = Fastify();
registerAnnouncementRoutes(app, database, auth);
registerPublicCatalogRoutes(app, database, code);

let organizationId: string;
let owner: string;
let editor: string;
const base = '/admin/promotions/announcements';

async function adminUser(isOwner: boolean) {
  const email = `announcement-${crypto.randomUUID()}@test.local`;
  const password = 'synthetic-announcements-password';
  const { user } = await auth.api.signUpEmail({ body: { email, password, name: 'Test operator' } });
  if (isOwner) await createOwnerMembership(database.db, organizationId, user.id, 'Owner');
  else {
    await createStandardMembership(database.db, organizationId, user.id, 'Editor');
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      select id, 'promotions.announcements.edit' from iam.organization_memberships
      where organization_id = ${organizationId} and user_id = ${user.id}
    `.execute(database.db);
  }
  const response = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  expect(response.status).toBe(200);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

beforeAll(async () => {
  const organization = await createOrganization(database.db, {
    code,
    displayName: 'Announcements',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  organizationId = organization.id;
  owner = await adminUser(true);
  editor = await adminUser(false);
});

afterAll(async () => {
  await app.close();
  await database.close();
});

async function publicMessages() {
  const result = await app.inject('/storefront/v1/context');
  expect(result.statusCode, result.body).toBe(200);
  return result.json().data.announcements;
}

function admin(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  path: string,
  payload?: object,
  cookie = owner,
) {
  return app.inject({
    method,
    url: base + path,
    headers: { cookie, 'x-organization-id': organizationId },
    ...(payload ? { payload } : {}),
  });
}

it('keeps drafts private, protects publication, and resolves scheduled replacements and expiry', async () => {
  const id = crypto.randomUUID();
  const first = { text: 'First announcement', link: { label: 'Shop', href: '/collections' } };
  const replacement = { text: 'Scheduled announcement', link: null };
  const created = await admin('POST', '', { id, copy: first }, editor);
  expect(created.statusCode, created.body).toBe(201);
  expect(await publicMessages()).toEqual([]);
  expect(
    (
      await admin(
        'POST',
        `/${id}/publication`,
        {
          version: 1,
          startsAt: null,
          endsAt: null,
        },
        editor,
      )
    ).statusCode,
  ).toBe(403);

  const publish = await admin('POST', `/${id}/publication`, {
    version: 1,
    startsAt: null,
    endsAt: null,
  });
  expect(publish.statusCode, publish.body).toBe(200);
  expect(await publicMessages()).toEqual([{ id, ...first, endsAt: null }]);

  const draft = await admin('PATCH', `/${id}`, { version: 2, copy: replacement });
  expect(draft.statusCode, draft.body).toBe(200);
  expect((await admin('PATCH', `/${id}`, { version: 2, copy: first })).statusCode).toBe(409);
  const startsAt = new Date(Date.now() + 3600000).toISOString();
  const schedule = await admin('POST', `/${id}/publication`, {
    version: 3,
    startsAt,
    endsAt: null,
  });
  expect(schedule.statusCode, schedule.body).toBe(200);
  const [visible] = await publicMessages();
  expect(visible).toMatchObject({ id, ...first });
  expect(new Date(visible.endsAt).toISOString()).toBe(startsAt);
  const list = await admin('GET', '?status=LIVE');
  expect(list.statusCode, list.body).toBe(200);
  expect(list.json().data.items[0].scheduledPublication.copy).toEqual(replacement);
  expect(list.json().data.items[0].updatedByName).toBe('Test operator');

  await sql`update promotions.storefront_announcements
    set scheduled_starts_at = now() - interval '2 hours'
    where organization_id = ${organizationId} and id = ${id}`.execute(database.db);
  expect(await publicMessages()).toEqual([{ id, ...replacement, endsAt: null }]);

  const pause = await admin('PUT', `/${id}/pause`, { version: 4, paused: true });
  expect(pause.statusCode, pause.body).toBe(200);
  expect(await publicMessages()).toEqual([]);
  const resume = await admin('PUT', `/${id}/pause`, { version: 5, paused: false });
  expect(resume.statusCode, resume.body).toBe(200);
  const hide = await admin('PUT', '/settings', { version: 0, hidden: true });
  expect(hide.statusCode, hide.body).toBe(200);
  expect(await publicMessages()).toEqual([]);
  const show = await admin('PUT', '/settings', { version: 1, hidden: false });
  expect(show.statusCode, show.body).toBe(200);
  expect(await publicMessages()).toEqual([{ id, ...replacement, endsAt: null }]);

  await sql`update promotions.storefront_announcements
    set scheduled_ends_at = now() - interval '1 hour'
    where organization_id = ${organizationId} and id = ${id}`.execute(database.db);
  expect(await publicMessages()).toEqual([]);
});
