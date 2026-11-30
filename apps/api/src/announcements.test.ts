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
  const userId = user?.id;
  if (!userId) throw new Error('Announcement test operator sign-up did not return a user ID.');
  if (isOwner) await createOwnerMembership(database.db, organizationId, userId, 'Owner');
  else {
    await createStandardMembership(database.db, organizationId, userId, 'Editor');
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      select id, 'promotions.announcements.edit' from iam.organization_memberships
      where organization_id = ${organizationId} and user_id = ${userId}
    `.execute(database.db);
  }
  const response = await auth.handler(
    new Request('http://localhost:3000/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ email, password }),
    }),
  );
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

it('reschedules the saved copy and cancels a pending replacement without changing the live copy or draft', async () => {
  const id = crypto.randomUUID();
  const live = { text: 'Live copy', link: null };
  const planned = { text: 'Scheduled copy', link: null };
  const draft = { text: 'New unscheduled draft', link: null };
  const startsAt = new Date(Date.now() + 3600000).toISOString();
  const movedStart = new Date(Date.now() + 7200000).toISOString();
  expect((await admin('POST', '', { id, copy: live })).statusCode).toBe(201);
  expect(
    (await admin('POST', `/${id}/publication`, { version: 1, startsAt: null, endsAt: null }))
      .statusCode,
  ).toBe(200);
  expect((await admin('PATCH', `/${id}`, { version: 2, copy: planned })).statusCode).toBe(200);
  expect(
    (await admin('POST', `/${id}/publication`, { version: 3, startsAt, endsAt: null })).statusCode,
  ).toBe(200);
  expect((await admin('PATCH', `/${id}`, { version: 4, copy: draft })).statusCode).toBe(200);

  const updated = await admin('PATCH', `/${id}/schedule`, {
    version: 5,
    startsAt: movedStart,
    endsAt: null,
  });
  expect(updated.statusCode, updated.body).toBe(200);
  expect(updated.json().data).toMatchObject({
    draft,
    publication: { copy: live },
    scheduledPublication: { copy: planned, startsAt: movedStart },
  });
  expect((await admin('POST', `/${id}/schedule/cancel`, { version: 5 })).statusCode).toBe(409);
  const canceled = await admin('POST', `/${id}/schedule/cancel`, { version: 6 });
  expect(canceled.statusCode, canceled.body).toBe(200);
  expect(canceled.json().data).toMatchObject({
    draft,
    publication: { copy: live },
    scheduledPublication: null,
  });
  expect(await publicMessages()).toEqual([{ id, ...live, endsAt: null }]);

  expect(
    (await admin('POST', `/${id}/publication`, { version: 7, startsAt, endsAt: null })).statusCode,
  ).toBe(200);
  await sql`update promotions.storefront_announcements set scheduled_starts_at = now() - interval '1 hour'
    where id = ${id}`.execute(database.db);
  expect((await admin('POST', `/${id}/schedule/cancel`, { version: 8 })).statusCode).toBe(409);
  expect(await publicMessages()).toEqual([{ id, ...draft, endsAt: null }]);
  expect((await admin('PUT', `/${id}/pause`, { version: 8, paused: true })).statusCode).toBe(200);
});

it('moves eligible messages across the five-item cutoff when positions tie and rejects stale moves', async () => {
  const ids = Array.from({ length: 6 }, () => crypto.randomUUID()).sort();
  for (const [index, id] of ids.entries()) {
    expect(
      (await admin('POST', '', { id, copy: { text: `Rotation item ${index}`, link: null } }))
        .statusCode,
    ).toBe(201);
    expect(
      (await admin('POST', `/${id}/publication`, { version: 1, startsAt: null, endsAt: null }))
        .statusCode,
    ).toBe(200);
  }
  const list = await admin('GET', '?sort=rotation&status=LIVE&pageSize=5&page=2');
  expect(list.statusCode, list.body).toBe(200);
  const [sixth] = list.json().data.items;
  expect(sixth).toMatchObject({ id: ids[5], movement: { up: true, down: false } });
  expect((await publicMessages()).map(({ id }: { id: string }) => id)).toEqual(ids.slice(0, 5));
  const input = { version: sixth.version, direction: 'up', status: 'LIVE' };
  expect((await admin('POST', `/${sixth.id}/move`, input, editor)).statusCode).toBe(403);
  const move = await admin('POST', `/${sixth.id}/move`, input);
  expect(move.statusCode, move.body).toBe(200);
  expect((await publicMessages()).map(({ id }: { id: string }) => id)).toEqual([
    ...ids.slice(0, 4),
    ids[5],
  ]);
  expect((await admin('POST', `/${sixth.id}/move`, input)).statusCode).toBe(409);
});

it('projects the Dhaka schedule with a carry-in, simultaneous replacements and an overflow window', async () => {
  const tomorrow = new Date(Date.now() + 30 * 3600000).toISOString().slice(0, 10);
  const midnight = Date.parse(`${tomorrow}T00:00:00+06:00`);
  const at = (hours: number) => new Date(midnight + hours * 3600000).toISOString();
  const ids = Array.from({ length: 7 }, () => crypto.randomUUID());
  const copy = (text: string) => JSON.stringify({ text, link: null });

  // The other cases use this synthetic tenant. Leave only this case's publications eligible.
  await sql`update promotions.storefront_announcements set paused = true
    where organization_id = ${organizationId} and (published is not null or scheduled is not null)`.execute(
    database.db,
  );
  for (const [order, id] of ids.entries()) {
    const published = copy(`Schedule fixture ${order}`);
    const startsAt = order < 5 ? at(-8) : at(order === 5 ? 2 : 1);
    const endsAt = order === 5 ? at(4) : order === 6 ? at(3) : null;
    await sql`
      insert into promotions.storefront_announcements
        (id, organization_id, draft, published, starts_at, ends_at, scheduled, scheduled_starts_at, paused, display_order)
      values (${id}, ${organizationId}, ${published}::jsonb, ${published}::jsonb, ${startsAt}, ${endsAt},
        ${order === 0 ? copy('Replacement copy') : null}::jsonb, ${order === 0 ? at(3) : null}, ${order === 6}, ${order})
    `.execute(database.db);
  }

  const url = `/schedule?date=${tomorrow}`;
  const result = await admin('GET', url);
  expect(result.statusCode, result.body).toBe(200);
  const data = result.json().data;
  expect(data).toMatchObject({ startDate: tomorrow, hidden: false });
  expect(data.events[0]).toMatchObject({ kind: 'CARRY_IN', eligibleCount: 5 });
  expect(new Date(data.events[0].at).toISOString()).toBe(at(0));
  const starts = data.events.find(
    (event: { announcementId: string; kind: string }) =>
      event.announcementId === ids[5] && event.kind === 'START',
  );
  expect(starts).toMatchObject({ eligibleCount: 6 });
  expect(starts.rotation.map(({ id }: { id: string }) => id)).toEqual(ids.slice(0, 5));
  expect(new Date(starts.nextChangeAt).toISOString()).toBe(at(3));
  const replaced = data.events.filter(
    (event: { at: string; announcementId: string }) =>
      event.announcementId === ids[0] && new Date(event.at).toISOString() === at(3),
  );
  expect(replaced.map(({ kind }: { kind: string }) => kind)).toEqual(['END', 'START']);
  expect(replaced[1]).toMatchObject({ text: 'Replacement copy', eligibleCount: 6 });
  expect(
    data.events.find((event: { announcementId: string }) => event.announcementId === ids[6]),
  ).toMatchObject({ paused: true, eligibleCount: 5 });
  expect(data.events.at(-1)).toMatchObject({
    kind: 'END',
    announcementId: ids[5],
    eligibleCount: 5,
  });

  const nextPage = await admin('GET', `${url}&pageSize=1&page=2`);
  expect(nextPage.json().data).toMatchObject({ total: data.total, events: [data.events[1]] });
  expect((await admin('GET', url, undefined, editor)).statusCode).toBe(403);
  expect((await admin('GET', '/schedule?date=not-a-date')).statusCode).toBe(400);
});
