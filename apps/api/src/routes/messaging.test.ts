import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, sql, type DatabaseClient } from '@maevelle/database';
import {
  acceptInboundMessage,
  createChannelConnection,
  createContactIdentity,
  createConversation,
} from '@maevelle/database/messaging';
import { createOrganization } from '@maevelle/database/platform';
import { registerMessagingRoutes } from './messaging.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 3,
});
let ownerUserId: string;
let standardUserId: string;
let organizationId: string;

beforeAll(async () => {
  organizationId = (
    await createOrganization(database.db, {
      code: `api-msg-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Messaging API Test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'USD',
    })
  ).id;
  const users = await sql<{
    id: string;
    email: string;
  }>`insert into iam.users(name,email,email_normalized,email_verified,status) values
    ('Owner',${`owner-${crypto.randomUUID()}@example.test`},${`owner-normalized-${crypto.randomUUID()}@example.test`},true,'ACTIVE'),
    ('Standard',${`standard-${crypto.randomUUID()}@example.test`},${`standard-normalized-${crypto.randomUUID()}@example.test`},true,'ACTIVE') returning id,email`.execute(
    database.db,
  );
  ownerUserId = users.rows[0]!.id;
  standardUserId = users.rows[1]!.id;
  await sql`insert into iam.organization_memberships(organization_id,user_id,membership_type,status,display_name,activated_at) values
    (${organizationId},${ownerUserId},'OWNER','ACTIVE','Owner',now()),(${organizationId},${standardUserId},'STANDARD','ACTIVE','Standard',now())`.execute(
    database.db,
  );
});

afterAll(async () => database.close());

describe('messaging HTTP authentication boundary', () => {
  it('accepts an inclusive Bangladesh calendar date for messaging reports', async () => {
    const app = Fastify();
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    registerMessagingRoutes(app, database, auth as never);
    try {
      const response = await app.inject({
        url: '/admin/messaging/reports/summary?from=2025-01-02&to=2025-01-02&channelKind=WEBSITE',
        headers: { 'x-organization-id': organizationId },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ data: {
        from: '2025-01-01T18:00:00.000Z',
        to: '2025-01-02T18:00:00.000Z',
        dailyActivity: [{ date: '2025-01-02', inboundMessages: 0, outboundMessages: 0 }],
      } });
    } finally {
      await app.close();
    }
  });

  it('saves the first business-hours schedule and protects it from a second first save', async () => {
    const app = Fastify();
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    registerMessagingRoutes(app, database, auth as never);
    const url = '/admin/messaging/settings/business-hours';
    const headers = { 'x-organization-id': organizationId };
    const payload = {
      connectionId: null,
      timezone: 'Asia/Dhaka',
      weeklySchedule: { mon: [{ start: '09:00', end: '18:00' }] },
      offlineAcceptsMessages: true,
      manualClosureUntil: null,
      exceptions: [{ localDate: '2027-01-01', isClosed: true, intervals: [], label: 'Holiday' }],
    };
    try {
      const initial = await app.inject({ url, headers });
      expect(initial.statusCode, initial.body).toBe(200);
      expect(initial.json()).toEqual({ data: null });
      const save = (version: string, timezone = payload.timezone) => app.inject({
        method: 'PATCH', url, headers: { ...headers, 'if-match': `"${version}"` },
        payload: { ...payload, timezone },
      });
      const firstSaves = await Promise.all([save('0'), save('0')]);
      expect(firstSaves.map((response) => response.statusCode).sort()).toEqual([200, 409]);
      const created = firstSaves.find((response) => response.statusCode === 200)!;
      expect(created.json()).toMatchObject({ data: {
        timezone: 'Asia/Dhaka',
        version: '1',
        weeklySchedule: payload.weeklySchedule,
        exceptions: payload.exceptions,
      } });
      const updated = await save('1', 'UTC');
      expect(updated.statusCode, updated.body).toBe(200);
      const current = await app.inject({ url, headers });
      expect(current.json()).toMatchObject({ data: { timezone: 'UTC', version: '2' } });
    } finally {
      await app.close();
    }
  });

  it('rejects an unauthenticated Admin request before database access', async () => {
    const app = Fastify();
    const auth = { api: { getSession: async () => null } };
    registerMessagingRoutes(app, {} as DatabaseClient, auth as never);
    const response = await app.inject({ method: 'GET', url: '/admin/messaging/conversations' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    await app.close();
  });

  it('denies a member without inbox capability and allows the Owner', async () => {
    let activeUserId = standardUserId;
    const auth = { api: { getSession: async () => ({ user: { id: activeUserId } }) } };
    const app = Fastify();
    registerMessagingRoutes(app, database, auth as never);
    const denied = await app.inject({
      method: 'GET',
      url: '/admin/messaging/conversations',
      headers: { 'x-organization-id': organizationId },
    });
    expect(denied.statusCode).toBe(403);
    activeUserId = ownerUserId;
    const allowed = await app.inject({
      method: 'GET',
      url: '/admin/messaging/conversations',
      headers: { 'x-organization-id': organizationId },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toMatchObject({
      data: [],
      pagination: { hasMore: false, nextCursor: null },
    });
    const filtered = await app.inject({
      method: 'GET',
      url: '/admin/messaging/conversations?scope=mine&status=CLOSED',
      headers: { 'x-organization-id': organizationId },
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json()).toMatchObject({ scopeCounts: { all: 0, mine: 0, unassigned: 0 } });
    const settings = await app.inject({
      method: 'GET',
      url: '/admin/messaging/settings/channels',
      headers: { 'x-organization-id': organizationId },
    });
    expect(settings.statusCode).toBe(200);
    expect(settings.json()).toEqual({ data: [] });
    await app.close();
  });

  it('returns 410 before opening SSE when the replay cursor expired', async () => {
    const membership = await sql<{
      id: string;
    }>`select id from iam.organization_memberships where organization_id=${organizationId} and user_id=${ownerUserId}`.execute(
      database.db,
    );
    await sql`insert into messaging.realtime_streams(organization_id,next_sequence,retained_from_sequence) values(${organizationId},10,7) on conflict(organization_id) do update set next_sequence=10,retained_from_sequence=7`.execute(
      database.db,
    );
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    const app = Fastify();
    registerMessagingRoutes(app, database, auth as never);
    const response = await app.inject({
      method: 'GET',
      url: '/admin/messaging/events?cursor=2',
      headers: { 'x-organization-id': organizationId },
    });
    expect(response.statusCode).toBe(410);
    expect(response.json()).toMatchObject({ error: { code: 'EVENT_CURSOR_EXPIRED' } });
    const ahead = await app.inject({
      method: 'GET',
      url: '/admin/messaging/events?cursor=6',
      headers: { 'x-organization-id': organizationId, 'last-event-id': '10' },
    });
    expect(ahead.statusCode).toBe(410);
    expect(ahead.json()).toMatchObject({ error: { code: 'EVENT_CURSOR_EXPIRED' } });
    expect(membership.rows[0]).toBeDefined();
    await app.close();
  });

  it('moves a claimed conversation to Mine and restricts note and follow-up changes to authorized staff', async () => {
    const channelConnectionId = await createChannelConnection(database.db, {
      organizationId, channelKind: 'WEBSITE', displayName: 'Test Website', status: 'ACTIVE',
    });
    const { contactId, identityId } = await createContactIdentity(database.db, {
      organizationId, channelConnectionId, channelKind: 'WEBSITE',
      externalSubjectId: crypto.randomUUID(),
    });
    const conversationId = await createConversation(database.db, {
      organizationId, channelConnectionId, contactId, contactIdentityId: identityId,
    });
    await acceptInboundMessage(database.db, {
      organizationId, conversationId, contactIdentityId: identityId,
      idempotencyKey: crypto.randomUUID(), externalMessageId: crypto.randomUUID(), text: 'Claim this chat',
    });

    const app = Fastify();
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    registerMessagingRoutes(app, database, auth as never);
    const headers = { 'x-organization-id': organizationId };
    const detailUrl = `/admin/messaging/conversations/${conversationId}`;
    try {
      const before = await app.inject({ url: detailUrl, headers });
      const { version } = before.json().data as { version: string };
      const missingVersion = await app.inject({ method: 'POST', url: `${detailUrl}/claim`, headers });
      expect(missingVersion.statusCode).toBe(400);
      expect(missingVersion.json()).toMatchObject({
        error: { code: 'VALIDATION_FAILED', message: 'If-Match is required.' },
      });
      const claim = () => app.inject({
        method: 'POST', url: `${detailUrl}/claim`, headers: { ...headers, 'if-match': `"${version}"` },
      });
      const claimed = await claim();
      expect(claimed.statusCode, claimed.body).toBe(200);
      expect(claimed.json()).toMatchObject({ data: { id: conversationId, assignee: { displayName: 'Owner' } } });
      expect((await claim()).statusCode).toBe(409);

      const inbox = (scope: 'mine' | 'unassigned') => app.inject({
        url: `/admin/messaging/conversations?scope=${scope}&search=${conversationId}`, headers,
      });
      expect((await inbox('mine')).json().data).toMatchObject([{ id: conversationId }]);
      expect((await inbox('unassigned')).json().data).toEqual([]);

      const note = await app.inject({
        method: 'POST', url: `${detailUrl}/notes`, headers, payload: { body: 'Original internal note' },
      });
      const owner = claimed.json().data.assignee as { membershipId: string };
      const reminder = await app.inject({
        method: 'POST', url: `${detailUrl}/follow-ups`, headers,
        payload: { responsibleMembershipId: owner.membershipId, dueAt: new Date().toISOString() },
      });
      expect(note.statusCode, note.body).toBe(201);
      expect(reminder.statusCode, reminder.body).toBe(201);
      await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
        select membership.id, capability.code from iam.organization_memberships membership
        cross join (values ('messaging.inbox.view_assigned'),('messaging.follow_ups.manage'),
          ('messaging.notes.create'),('messaging.notes.manage_all')) capability(code)
        where membership.organization_id=${organizationId} and membership.user_id=${standardUserId}`.execute(database.db);
      auth.api.getSession = async () => ({ user: { id: standardUserId } });
      const lookup = await app.inject({ url: `/admin/messaging/conversations?search=${conversationId}`, headers });
      expect(lookup.statusCode).toBe(200);
      expect(lookup.json().data).toEqual([]);
      const followUp = reminder.json().data;
      const followUpHeaders = { ...headers, 'if-match': `"${followUp.version}"` };
      const followUpUrl = `/admin/messaging/follow-ups/${followUp.id}`;
      const deniedFollowUp = await app.inject({
        method: 'PATCH', url: `${followUpUrl}/status`, headers: followUpHeaders,
        payload: { status: 'COMPLETED' },
      });
      expect(deniedFollowUp.statusCode).toBe(409);
      const deniedReschedule = await app.inject({
        method: 'PATCH', url: followUpUrl, headers: followUpHeaders,
        payload: { responsibleMembershipId: owner.membershipId, dueAt: new Date().toISOString() },
      });
      expect(deniedReschedule.statusCode).toBe(409);
      const savedNote = note.json().data;
      const deniedNote = await app.inject({
        method: 'PATCH', url: `/admin/messaging/notes/${savedNote.id}`, headers,
        payload: { revision: savedNote.revision, body: 'Change outside inbox access' },
      });
      expect(deniedNote.statusCode).toBe(409);
      const deniedDelete = await app.inject({
        method: 'DELETE', url: `/admin/messaging/notes/${savedNote.id}`, headers,
        payload: { reason: 'Outside inbox access' },
      });
      expect(deniedDelete.statusCode).toBe(404);
      auth.api.getSession = async () => ({ user: { id: ownerUserId } });
      const finished = await app.inject({
        method: 'PATCH', url: `${followUpUrl}/status`, headers: followUpHeaders,
        payload: { status: 'COMPLETED' },
      });
      expect(finished.statusCode, finished.body).toBe(200);
      expect(finished.json()).toMatchObject({ data: { status: 'COMPLETED' } });
    } finally {
      await app.close();
    }
  });

  it('appends and swaps routing rules with version checks on both rules', async () => {
    const app = Fastify();
    const session = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    registerMessagingRoutes(app, database, session as never);
    const headers = { 'x-organization-id': organizationId };
    const url = '/admin/messaging/settings/assignment-rules';
    try {
      const owner = await sql<{ id: string }>`select id from iam.organization_memberships
        where organization_id=${organizationId} and user_id=${ownerUserId}`.execute(database.db);
      const create = (name: string, position?: number) => app.inject({
        method: 'POST', url, headers,
        payload: {
          name,
          ...(position === undefined ? {} : { position }),
          conditions: { channelKind: 'WEBSITE' },
          actions: { assign: 'DEFAULT', membershipId: owner.rows[0]!.id },
        },
      });
      const existing = await create('First rule', 15);
      const appended = await create('Second rule');
      expect(existing.statusCode, existing.body).toBe(201);
      expect(appended.statusCode, appended.body).toBe(201);
      const first = existing.json().data;
      const second = appended.json().data;
      const swap = (otherExpectedVersion: string) => app.inject({
        method: 'PATCH', url: `${url}/${first.id}/order`,
        headers: { ...headers, 'if-match': `"${first.version}"` },
        payload: { otherRuleId: second.id, otherExpectedVersion },
      });
      expect((await swap('999')).statusCode).toBe(409);
      const rules = () => app.inject({ url, headers }).then((response) => response.json().data);
      expect(await rules()).toMatchObject([{ id: first.id, position: 15 }, { id: second.id, position: 16 }]);
      expect((await swap(second.version)).statusCode).toBe(204);
      expect(await rules()).toMatchObject([
        { id: second.id, position: 15, version: '2' },
        { id: first.id, position: 16, version: '2' },
      ]);
      const disable = await app.inject({
        method: 'PATCH', url: `${url}/${first.id}`, headers: { ...headers, 'if-match': '"2"' },
        payload: { isEnabled: false },
      });
      expect(disable.statusCode, disable.body).toBe(200);
      expect(await rules()).toMatchObject([
        { id: second.id, position: 15 },
        { id: first.id, position: 16, isEnabled: false, version: '3' },
      ]);
    } finally {
      await app.close();
    }
  });

  it('validates the archived tag filter and includes archived tags only when requested', async () => {
    const app = Fastify();
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    registerMessagingRoutes(app, database, auth as never);
    const headers = { 'x-organization-id': organizationId };
    const url = '/admin/messaging/tags';
    try {
      const created = await app.inject({ method: 'POST', url, headers, payload: { label: 'Retired tag' } });
      expect(created.statusCode, created.body).toBe(201);
      const tag = created.json().data;
      const archived = await app.inject({
        method: 'PATCH', url: `${url}/${tag.id}`, headers: { ...headers, 'if-match': `"${tag.version}"` },
        payload: { status: 'ARCHIVED' },
      });
      expect(archived.statusCode, archived.body).toBe(200);
      expect((await app.inject({ url: `${url}?includeArchived=false`, headers })).json().data).toEqual([]);
      expect((await app.inject({ url: `${url}?includeArchived=true`, headers })).json().data).toMatchObject([
        { id: tag.id, status: 'ARCHIVED' },
      ]);
      expect((await app.inject({ url: `${url}?includeArchived=invalid`, headers })).statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('handles follow-ups listing with query parameters', async () => {
    const auth = { api: { getSession: async () => ({ user: { id: ownerUserId } }) } };
    const app = Fastify();
    registerMessagingRoutes(app, database, auth as never);
    const response = await app.inject({
      method: 'GET',
      url: '/admin/messaging/follow-ups?status=PENDING&mine=true&limit=200',
      headers: { 'x-organization-id': organizationId },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: [] });
    const invalidLimit = await app.inject({
      method: 'GET',
      url: '/admin/messaging/follow-ups?limit=500',
      headers: { 'x-organization-id': organizationId },
    });
    expect(invalidLimit.statusCode).toBe(400);
    await app.close();
  });
});
