import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createDatabase } from './index.js';
import { completeMediaUploadSession, createMediaUploadSession } from './media.js';
import * as messaging from './messaging/index.js';
import { createOrganization } from './platform.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 12,
});
const digestKey = Buffer.alloc(32, 7);
let organizationId: string;
let actorId: string;
let membershipId: string;

beforeAll(async () => {
  organizationId = (
    await createOrganization(database.db, {
      code: `storefront-chat-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Storefront Chat Test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'USD',
    })
  ).id;
  const email = `storefront-agent-${crypto.randomUUID()}@example.test`;
  const actor = await sql<{ id: string }>`insert into iam.users(name,email,email_normalized,email_verified,status)
    values('Storefront Agent',${email},${email},true,'ACTIVE') returning id`.execute(database.db);
  actorId = actor.rows[0]!.id;
  const membership = await sql<{ id: string }>`insert into iam.organization_memberships(
      organization_id,user_id,membership_type,status,display_name,activated_at
    ) values(${organizationId},${actorId},'OWNER','ACTIVE','Storefront Agent',now()) returning id`.execute(
    database.db,
  );
  membershipId = membership.rows[0]!.id;
});

afterAll(async () => database.close());

const actor = () => ({
  organizationId,
  actorId,
  membershipId,
  capabilities: [
    'messaging.inbox.view_all',
    'messaging.reply',
    'messaging.claim',
    'messaging.status.manage',
  ],
});

async function issueVisitor() {
  const issued = await messaging.createOrResumeVisitorSession(database.db, {
    organizationId,
    digestKey,
    context: { pageType: 'OTHER', path: '/help/contact' },
  });
  const visitor = await messaging.authenticateVisitorCredential(database.db, {
    organizationId,
    credential: issued.credential,
    digestKey,
  });
  return { issued, visitor };
}

describe('storefront website chat', () => {
  it('replays the same product card and rejects changes to the selected variant', async () => {
    const { issued, visitor } = await issueVisitor();
    const input = {
      visitor,
      conversationId: issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      productCard: {
        productId: crypto.randomUUID(), variantId: crypto.randomUUID(), title: 'Test product',
        slug: 'test-product', priceAmount: null, currency: 'BDT', imageUrl: null, inStock: null,
      },
    };
    const send = (request: typeof input) => messaging.sendVisitorMessage(database.db, request);
    const accepted = await send(input);
    expect(accepted.replayed).toBe(false);
    const nextKey = crypto.randomUUID();
    expect(await send({ ...input, idempotencyKey: nextKey })).toMatchObject({
      message: { id: accepted.message.id }, replayed: true,
    });
    const changed = { ...input, productCard: { ...input.productCard, variantId: crypto.randomUUID() } };
    for (const idempotencyKey of [input.idempotencyKey, nextKey, crypto.randomUUID()])
      await expect(send({ ...changed, idempotencyKey })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('applies offline intake policy without hiding existing history or blocking send replay', async () => {
    const { issued, visitor } = await issueVisitor();
    const conversationId = issued.conversation.id;
    const message = {
      visitor,
      conversationId,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Help before support closes',
    };
    await sql`update messaging.channel_connections set configuration=configuration||'{"acceptsOfflineMessages":false}'::jsonb
      where id=${visitor.connectionId}`.execute(database.db);
    try {
      expect(await messaging.getStorefrontChatConfig(database.db, organizationId)).toMatchObject({
        availability: 'AVAILABLE', acceptsMessages: true,
      });
      expect((await messaging.sendVisitorMessage(database.db, message)).replayed).toBe(false);
      await sql`insert into messaging.business_hours(organization_id,connection_id,offline_accepts_messages,manual_closure_until,created_by_membership_id,updated_by_membership_id)
        values(${organizationId},${visitor.connectionId},true,now()+interval '1 hour',${membershipId},${membershipId})`.execute(database.db);
      expect(await messaging.getStorefrontChatConfig(database.db, organizationId)).toMatchObject({
        availability: 'OFFLINE', acceptsMessages: false,
      });
      expect((await messaging.sendVisitorMessage(database.db, message)).replayed).toBe(true);
      await expect(messaging.startVisitorConversation(database.db, visitor)).rejects.toMatchObject({ code: 'CONNECTION_UNAVAILABLE' });
      await expect(messaging.sendVisitorMessage(database.db, {
        ...message, idempotencyKey: crypto.randomUUID(), clientMessageId: crypto.randomUUID(),
      })).rejects.toMatchObject({ code: 'CONNECTION_UNAVAILABLE' });
      const resume = () => messaging.createOrResumeVisitorSession(database.db, {
        organizationId, digestKey, credential: issued.credential,
      });
      expect((await resume()).conversation.id).toBe(conversationId);
      await sql`update messaging.channel_connections set status='DISABLED' where id=${visitor.connectionId}`.execute(database.db);
      expect((await resume()).conversation.id).toBe(conversationId);
      expect((await messaging.listVisitorMessages(database.db, { visitor, conversationId })).data).toHaveLength(1);
    } finally {
      await sql`delete from messaging.business_hours where organization_id=${organizationId} and connection_id=${visitor.connectionId}`.execute(database.db);
      await sql`update messaging.channel_connections set status='ACTIVE',configuration=configuration-'acceptsOfflineMessages'
        where id=${visitor.connectionId}`.execute(database.db);
    }
  });

  it('keeps a closed chat available and queues one actionable customer follow-up across retries', async () => {
    const { issued, visitor } = await issueVisitor();
    const conversationId = issued.conversation.id;
    const readAdmin = () => messaging.getConversation(database.db, { organizationId, membershipId, access: 'ALL', conversationId });
    const thread = await messaging.sendVisitorMessage(database.db, {
      visitor, conversationId, idempotencyKey: crypto.randomUUID(), clientMessageId: crypto.randomUUID(), text: 'My question',
    });
    const feedback = { visitor, conversationId, rating: 'NEEDS_FOLLOW_UP' as const, note: 'Please review the answer again.' };
    await expect(messaging.submitVisitorConversationFeedback(database.db, feedback)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const status = async (next: 'OPEN' | 'CLOSED') => messaging.transitionConversation(database.db, {
      actor: actor(), access: 'ALL', conversationId, status: next, expectedVersion: (await readAdmin()).version,
    });
    await status('CLOSED');
    await expect(status('OPEN')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const resumed = await messaging.createOrResumeVisitorSession(database.db, { organizationId, digestKey, credential: issued.credential });
    expect(resumed.conversation).toMatchObject({ id: conversationId, status: 'CLOSED' });
    expect((await messaging.listVisitorMessages(database.db, { visitor, conversationId })).data[0]?.id).toBe(thread.message.id);
    const [first, duplicate] = await Promise.all([
      messaging.submitVisitorConversationFeedback(database.db, feedback),
      messaging.submitVisitorConversationFeedback(database.db, feedback),
    ]);
    expect(duplicate).toEqual(first);
    expect(await messaging.submitVisitorConversationFeedback(database.db, { ...feedback, rating: 'HELPFUL' })).toEqual(first);
    expect(await messaging.getVisitorConversation(database.db, visitor, conversationId)).toMatchObject({ feedback: first });
    expect(await messaging.listFollowUps(database.db, { actor: actor(), access: 'ALL', conversationId, mine: true })).toMatchObject([
      { source: 'CUSTOMER_FEEDBACK', status: 'PENDING', responsibleMembershipId: membershipId, createdByMembershipId: null, note: feedback.note },
    ]);
    await messaging.processDueMessagingFollowUps(database.db);
    const events = await messaging.listRealtimeEvents(database.db, { organizationId, membershipId, access: 'ALL' });
    expect(events.filter((event) => event.conversationId === conversationId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'messaging.follow_up.created.v1' }),
      expect.objectContaining({ type: 'messaging.follow_up.due.v1' }),
    ]));
    expect(await status('OPEN')).toMatchObject({ status: 'OPEN', customerFollowUpRequested: true });
  });

  it('lists and counts a website conversation in the inbox only after the first visitor message', async () => {
    const inboxContext = { organizationId, membershipId, access: 'ALL' as const };
    const counts = () => messaging.getInboxCounts(database.db, inboxContext);
    const report = (assigneeMembershipId?: string) => messaging.getMessagingReportSummary(database.db, {
      organizationId,
      channelKind: 'WEBSITE',
      from: new Date(Date.now() - 60_000).toISOString(),
      to: new Date(Date.now() + 60_000).toISOString(),
      ...(assigneeMembershipId ? { assigneeMembershipId } : {}),
    });
    const before = await counts();
    const beforeReport = await report();
    const beforeMine = await report(membershipId);
    const { total, inboundMessages } = beforeReport.totals;
    const myInboundMessages = beforeMine.totals.inboundMessages;
    assert.ok(total !== undefined && inboundMessages !== undefined && myInboundMessages !== undefined);
    const { issued, visitor } = await issueVisitor();
    const conversationId = issued.conversation.id;
    const inbox = (scope: 'all' | 'mine' | 'unassigned' = 'all') =>
      messaging.listConversations(database.db, {
        ...inboxContext,
        scope,
        search: conversationId,
        includeScopeCounts: true,
      });

    expect(await inbox()).toMatchObject({
      data: [],
      scopeCounts: { all: 0, mine: 0, unassigned: 0 },
    });
    expect(await counts()).toEqual(before);
    expect(await report()).toMatchObject({
      totals: { total },
      byChannel: beforeReport.byChannel,
    });
    await messaging.sendVisitorMessage(database.db, {
      visitor,
      conversationId,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Hello',
    });
    expect((await inbox()).data).toMatchObject([{ id: conversationId }]);
    expect((await inbox('unassigned')).data).toMatchObject([{ id: conversationId }]);
    expect(await counts()).toMatchObject({
      all: before.all + 1,
      unassigned: before.unassigned + 1,
      mine: before.mine,
    });
    expect(await report()).toMatchObject({
      totals: {
        total: total + 1,
        inboundMessages: inboundMessages + 1,
      },
      byChannel: [{ channelKind: 'WEBSITE', count: total + 1 }],
    });
    expect(await report(membershipId)).toMatchObject({
      totals: { inboundMessages: myInboundMessages },
    });

    const detail = await messaging.getConversation(database.db, { ...inboxContext, conversationId });
    const closed = await messaging.transitionConversation(database.db, {
      actor: actor(),
      access: 'ALL',
      conversationId,
      status: 'CLOSED',
      expectedVersion: detail.version,
    });
    expect((await inbox('unassigned')).data).toMatchObject([{ id: conversationId, status: 'CLOSED' }]);
    expect(await counts()).toMatchObject({ unassigned: before.unassigned + 1 });

    await messaging.assignConversation(database.db, {
      actor: actor(),
      access: 'ALL',
      conversationId,
      assigneeMembershipId: membershipId,
      expectedVersion: closed.version,
    });
    expect(await inbox('mine')).toMatchObject({
      data: [{ id: conversationId }],
      scopeCounts: { all: 1, mine: 1, unassigned: 0 },
    });
    expect(await inbox('unassigned')).toMatchObject({
      data: [],
      scopeCounts: { all: 1, mine: 1, unassigned: 0 },
    });
    expect(await counts()).toMatchObject({
      all: before.all + 1,
      unassigned: before.unassigned,
      mine: before.mine + 1,
    });
    expect(await report(membershipId)).toMatchObject({
      totals: { inboundMessages: myInboundMessages + 1 },
    });
  });

  it('reports Dhaka calendar days and only counts staff replies after they are sent', async () => {
    const { issued, visitor } = await issueVisitor();
    const conversationId = issued.conversation.id;
    const older = await issueVisitor();
    const send = (sender: typeof visitor, threadId: string) => messaging.sendVisitorMessage(database.db, {
      visitor: sender, conversationId: threadId, idempotencyKey: crypto.randomUUID(), clientMessageId: crypto.randomUUID(),
      text: 'Analytics fixture message',
    });
    const first = await send(visitor, conversationId);
    const olderStart = await send(older.visitor, older.issued.conversation.id);
    const finalInRange = await send(older.visitor, older.issued.conversation.id);
    const nextDay = await send(older.visitor, older.issued.conversation.id);
    const outbound = await messaging.prepareOutboundMessage(database.db, {
      actor: actor(), access: 'ALL', conversationId, idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(), text: 'Analytics fixture reply',
    });
    await sql`update messaging.conversations set created_at='2025-01-01T18:00:00Z',
      last_inbound_at='2025-01-01T18:00:45Z',assignee_membership_id=${membershipId}
      where organization_id=${organizationId} and id=${conversationId}`.execute(database.db);
    await sql`update messaging.conversations set created_at='2024-12-20T00:00:00Z',status='CLOSED',
      closed_at='2025-01-02T18:01:00Z',
      last_inbound_at='2025-01-02T18:00:00Z',assignee_membership_id=${membershipId}
      where organization_id=${organizationId} and id=${older.issued.conversation.id}`.execute(database.db);
    for (const [messageId, timestamp] of [
      [first.message.id, '2025-01-01T18:00:45Z'],
      [olderStart.message.id, '2024-12-20T00:00:00Z'],
      [finalInRange.message.id, '2025-01-02T17:59:59.999999Z'],
      [nextDay.message.id, '2025-01-02T18:00:00Z'],
      [outbound.message.id, '2025-01-01T18:01:00Z'],
    ] as const) {
      await sql`update messaging.messages set created_at=${timestamp}::timestamptz
        where organization_id=${organizationId} and id=${messageId}`.execute(database.db);
    }
    const scope = {
      organizationId, from: '2025-01-01', to: '2025-01-02',
      channelKind: 'WEBSITE' as const, assigneeMembershipId: membershipId,
    };
    const queued = await messaging.getMessagingReportSummary(database.db, scope);
    expect(queued).toMatchObject({
      from: '2024-12-31T18:00:00.000Z',
      to: '2025-01-02T18:00:00.000Z',
      totals: { total: 1, inboundMessages: 2, outboundMessages: 0, unanswered: 1 },
      response: { firstResponseCount: 0, averageFirstResponseSeconds: null },
      dailyActivity: [
        { date: '2025-01-01', inboundMessages: 0, outboundMessages: 0 },
        { date: '2025-01-02', inboundMessages: 2, outboundMessages: 0 },
      ],
    });

    const registry = new messaging.ChannelAdapterRegistry();
    registry.register({
      kind: 'WEBSITE',
      deliver: async ({ messageId }) => ({ type: 'ACCEPTED', providerMessageId: `website:${messageId}` }),
    });
    await messaging.processMessagingDeliveries(database.db, registry, 'reporting-fixture', 100);
    await sql`update messaging.messages set sent_at='2025-01-01T18:10:00Z'
      where organization_id=${organizationId} and id=${outbound.message.id}`.execute(database.db);
    await sql`insert into messaging.conversation_events (organization_id,conversation_id,event_type,from_value,to_value,created_at)
      values (${organizationId},${conversationId},'STATUS_CHANGED','"OPEN"'::jsonb,'"RESOLVED"'::jsonb,'2025-01-01T18:20:00Z'),
      (${organizationId},${conversationId},'STATUS_CHANGED','"RESOLVED"'::jsonb,'"OPEN"'::jsonb,'2025-01-01T18:30:00Z'),
      (${organizationId},${conversationId},'STATUS_CHANGED','"RESOLVED"'::jsonb,'"OPEN"'::jsonb,'2025-01-01T18:35:00Z')`.execute(database.db);
    const sent = await messaging.getMessagingReportSummary(database.db, scope);
    expect(sent).toMatchObject({
      totals: { outboundMessages: 1, unanswered: 0, reopened: 1 },
      response: {
        firstResponseCount: 1, averageFirstResponseSeconds: 555,
        resolutionCount: 1, averageResolutionSeconds: 1155,
      },
      byAgent: [{ membershipId, assigned: 1, outboundMessages: 1 }],
    });
    expect(sent.dailyActivity[1]).toMatchObject({ outboundMessages: 1 });
    const otherChannel = await messaging.getMessagingReportSummary(database.db, { ...scope, channelKind: 'FACEBOOK' });
    expect(otherChannel.totals).toMatchObject({ total: 0, inboundMessages: 0, outboundMessages: 0 });
    expect(otherChannel.byAgent).toEqual([]);
    await expect(messaging.getMessagingReportSummary(database.db, { ...scope, from: '2025-02-30' }))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('pages through conversations created or updated within the same millisecond', async () => {
    const { issued, visitor } = await issueVisitor();
    const firstId = issued.conversation.id;
    const text = `Same-millisecond history ${crypto.randomUUID()}`;
    const send = (conversationId: string) => messaging.sendVisitorMessage(database.db, {
      visitor,
      conversationId,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text,
    });
    await send(firstId);
    const context = { organizationId, membershipId, access: 'ALL' as const };
    const first = await messaging.getConversation(database.db, { ...context, conversationId: firstId });
    await messaging.transitionConversation(database.db, {
      actor: actor(), access: 'ALL', conversationId: firstId, status: 'CLOSED', expectedVersion: first.version,
    });
    const second = await messaging.startVisitorConversation(database.db, visitor);
    await send(second.id);

    for (const [id, timestamp, priority] of [
      [firstId, '2026-01-01T00:00:00.000111Z', 'NORMAL'],
      [second.id, '2026-01-01T00:00:00.000222Z', 'HIGH'],
    ] as const) {
      await sql`update messaging.conversations set created_at=${timestamp}::timestamptz,
        last_message_at=${timestamp}::timestamptz,priority=${priority}
        where organization_id=${organizationId} and id=${id}`.execute(database.db);
      const followUp = await messaging.createFollowUp(database.db, {
        actor: actor(),
        access: 'ALL',
        conversationId: id,
        responsibleMembershipId: membershipId,
        dueAt: timestamp,
      });
      await sql`update messaging.conversation_follow_ups set due_at=${timestamp}::timestamptz
        where organization_id=${organizationId} and id=${followUp.id}`.execute(database.db);
    }

    for (const sort of ['newest', 'oldest', 'created_newest', 'created_oldest', 'priority', 'follow_up'] as const) {
      const list = (cursor?: string) => messaging.listConversations(database.db, {
        ...context, search: text, sort, limit: 1, ...(cursor ? { cursor } : {}),
      });
      const ordered = sort.endsWith('newest') || sort === 'priority'
        ? [second.id, firstId]
        : [firstId, second.id];
      const page = await list();
      expect(page.data.map((item) => item.id)).toEqual([ordered[0]]);
      expect(page.pagination.nextCursor).toBeTruthy();
      const next = await list(page.pagination.nextCursor!);
      expect(next.data.map((item) => item.id)).toEqual([ordered[1]]);
      expect(next.pagination.hasMore).toBe(false);
    }

    const history = await messaging.listVisitorConversations(database.db, { visitor, limit: 1 });
    expect(history.data.map((item) => item.id)).toEqual([second.id]);
    expect(history.pagination.nextCursor).toBeTruthy();
    const older = await messaging.listVisitorConversations(database.db, {
      visitor, limit: 1, cursor: history.pagination.nextCursor!,
    });
    expect(older.data.map((item) => item.id)).toEqual([firstId]);
    expect(older.pagination.hasMore).toBe(false);
  });

  it('resumes a durable visitor and converges concurrent starts on one active conversation', async () => {
    const { issued, visitor } = await issueVisitor();
    const resumed = await messaging.createOrResumeVisitorSession(database.db, {
      organizationId,
      credential: issued.credential,
      digestKey,
      context: { pageType: 'OTHER', path: '/returns' },
    });
    expect(resumed.created).toBe(false);
    expect(resumed.session.id).toBe(issued.session.id);
    expect(resumed.conversation.id).toBe(issued.conversation.id);

    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () =>
        messaging.startVisitorConversation(database.db, visitor, {
          pageType: 'OTHER',
          path: '/shipping',
        }),
      ),
    );
    expect(new Set(concurrent.map((item) => item.id))).toEqual(
      new Set([issued.conversation.id]),
    );
    const count = await sql<{ count: string }>`select count(*)::text count from messaging.conversations
      where organization_id=${organizationId} and contact_identity_id=${visitor.contactIdentityId}
        and channel_kind='WEBSITE' and status in ('NEW','OPEN','PENDING','RESOLVED')`.execute(
      database.db,
    );
    expect(count.rows[0]!.count).toBe('1');
  });

  it('keeps history and realtime replay scoped to the authenticated visitor', async () => {
    const first = await issueVisitor();
    const second = await issueVisitor();
    const inbound = await messaging.sendVisitorMessage(database.db, {
      visitor: first.visitor,
      conversationId: first.issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Private visitor message',
    });
    await messaging.markConversationRead(database.db, {
      organizationId,
      conversationId: first.issued.conversation.id,
      membershipId,
      access: 'ALL',
      lastReadSequence: inbound.message.sequence,
    });

    await expect(
      messaging.getVisitorConversation(
        database.db,
        second.visitor,
        first.issued.conversation.id,
      ),
    ).rejects.toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });
    const secondEvents = await messaging.listVisitorRealtimeEvents(database.db, {
      visitor: second.visitor,
      after: '0',
    });
    expect(
      secondEvents.some((event) => event.conversationId === first.issued.conversation.id),
    ).toBe(false);
    const firstEvents = await messaging.listVisitorRealtimeEvents(database.db, {
      visitor: first.visitor,
      after: '0',
    });
    expect(
      firstEvents.some(
        (event) =>
          event.conversationId === first.issued.conversation.id &&
          event.type === 'messaging.message.created.v1',
      ),
    ).toBe(true);
    expect(
      firstEvents.some((event) => event.payload.readerScope === 'MEMBERSHIP'),
    ).toBe(false);
  });

  it('makes visitor sends idempotent and rejects revoked credentials', async () => {
    const { issued, visitor } = await issueVisitor();
    const idempotencyKey = crypto.randomUUID();
    const clientMessageId = crypto.randomUUID();
    const first = await messaging.sendVisitorMessage(database.db, {
      visitor,
      conversationId: issued.conversation.id,
      idempotencyKey,
      clientMessageId,
      text: 'Please help with my order',
    });
    const replay = await messaging.sendVisitorMessage(database.db, {
      visitor,
      conversationId: issued.conversation.id,
      idempotencyKey,
      clientMessageId,
      text: 'Please help with my order',
    });
    expect(replay.replayed).toBe(true);
    expect(replay.message.id).toBe(first.message.id);
    const sameClientRetry = await messaging.sendVisitorMessage(database.db, {
      visitor,
      conversationId: issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId,
      text: 'Please help with my order',
    });
    expect(sameClientRetry).toMatchObject({ replayed: true, message: { id: first.message.id } });
    await expect(
      messaging.sendVisitorMessage(database.db, {
        visitor,
        conversationId: issued.conversation.id,
        idempotencyKey: crypto.randomUUID(),
        clientMessageId,
        text: 'Different input under a new key',
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(
      messaging.sendVisitorMessage(database.db, {
        visitor,
        conversationId: issued.conversation.id,
        idempotencyKey,
        clientMessageId,
        text: 'Different input',
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

    await messaging.revokeVisitorSession(database.db, visitor);
    await expect(
      messaging.authenticateVisitorCredential(database.db, {
        organizationId,
        credential: issued.credential,
        digestKey,
      }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('links only through an authenticated customer account and rotates the visitor credential', async () => {
    const { issued, visitor } = await issueVisitor();
    const customer = await sql<{ id: string }>`insert into customers.customers(
      organization_id,customer_number,display_name,first_source,latest_source
    ) values (${organizationId},${`CUS-${crypto.randomUUID()}`},'Linked Customer','STOREFRONT','STOREFRONT')
      returning id`.execute(database.db);
    await sql`insert into customers.customer_accounts(
      organization_id,customer_id,user_id,link_type,status
    ) values (${organizationId},${customer.rows[0]!.id},${actorId},'VERIFIED_EMAIL','ACTIVE')`.execute(
      database.db,
    );

    const linked = await messaging.linkVisitorToAuthenticatedUser(database.db, {
      visitor,
      userId: actorId,
      digestKey,
    });
    expect(linked.credential).not.toBe('');
    expect(linked.session.isCustomerLinked).toBe(true);
    await expect(
      messaging.authenticateVisitorCredential(database.db, {
        organizationId,
        credential: issued.credential,
        digestKey,
      }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    const rotated = await messaging.authenticateVisitorCredential(database.db, {
      organizationId,
      credential: linked.credential,
      digestKey,
    });
    expect(rotated.customerId).toBe(customer.rows[0]!.id);
    const evidence = await sql<{ count: string }>`select count(*)::text count
      from messaging.contact_customer_link_events where organization_id=${organizationId}
        and contact_id=${visitor.contactId} and customer_id=${customer.rows[0]!.id}
        and action='LINKED' and method='AUTHENTICATED_ACCOUNT'`.execute(database.db);
    expect(evidence.rows[0]!.count).toBe('1');
    const crmLink = await sql<{ count: string }>`select count(*)::text count
      from customers.customer_identity_links where organization_id=${organizationId}
        and contact_identity_id=${visitor.contactIdentityId} and customer_id=${customer.rows[0]!.id}
        and status='LINKED' and assurance='HIGH' and evidence_method='AUTHENTICATED_ACCOUNT'`.execute(
      database.db,
    );
    expect(crmLink.rows[0]!.count).toBe('1');
  });

  it('keeps cross-device customer history, isolates shared-device conflicts, filters inbox, and masks unverified contact claims', async () => {
    const emailA = `shopper-a-${crypto.randomUUID()}@example.test`;
    const emailB = `shopper-b-${crypto.randomUUID()}@example.test`;
    const userA = (
      await sql<{ id: string }>`insert into iam.users(name,email,email_normalized,email_verified,status)
        values('Ayesha Rahman',${emailA},${emailA},true,'ACTIVE') returning id`.execute(
        database.db,
      )
    ).rows[0]!.id;
    const userB = (
      await sql<{ id: string }>`insert into iam.users(name,email,email_normalized,email_verified,status)
        values('Bashir Ahmed',${emailB},${emailB},true,'ACTIVE') returning id`.execute(
        database.db,
      )
    ).rows[0]!.id;
    const customerA = (
      await sql<{ id: string }>`insert into customers.customers(
        organization_id,customer_number,display_name,first_source,latest_source
      ) values (${organizationId},${`CUS-${crypto.randomUUID()}`},'Ayesha Rahman','STOREFRONT','STOREFRONT')
        returning id`.execute(database.db)
    ).rows[0]!.id;
    const customerB = (
      await sql<{ id: string }>`insert into customers.customers(
        organization_id,customer_number,display_name,first_source,latest_source
      ) values (${organizationId},${`CUS-${crypto.randomUUID()}`},'Bashir Ahmed','STOREFRONT','STOREFRONT')
        returning id`.execute(database.db)
    ).rows[0]!.id;
    await sql`insert into customers.customer_accounts(organization_id,customer_id,user_id,link_type,status)
      values (${organizationId},${customerA},${userA},'VERIFIED_EMAIL','ACTIVE'),
             (${organizationId},${customerB},${userB},'VERIFIED_EMAIL','ACTIVE')`.execute(
      database.db,
    );

    // 1. Guest starts chatting, then signs in as Ayesha (Device A).
    const guestStart = await issueVisitor();
    await messaging.sendVisitorMessage(database.db, {
      visitor: guestStart.visitor,
      conversationId: guestStart.issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Do you have size M?',
    });
    const handoffA = await messaging.createOrResumeVisitorSession(database.db, {
      organizationId,
      credential: guestStart.issued.credential,
      digestKey,
      shopper: { userId: userA, customerId: customerA },
    });
    expect(handoffA.session.isCustomerLinked).toBe(true);
    expect(handoffA.customer).toMatchObject({ firstName: 'Ayesha', isVerified: true });
    expect(handoffA.conversation.id).toBe(guestStart.issued.conversation.id);

    // 2. Bashir signs in on the same shared browser holding Ayesha's cookie -> isolated session!
    const handoffB = await messaging.createOrResumeVisitorSession(database.db, {
      organizationId,
      credential: handoffA.credential,
      digestKey,
      shopper: { userId: userB, customerId: customerB },
    });
    expect(handoffB.created).toBe(true);
    expect(handoffB.customer).toMatchObject({ firstName: 'Bashir', isVerified: true });
    expect(handoffB.conversation.id).not.toBe(handoffA.conversation.id);
    // Ayesha's contact must NOT be corrupted to DISPUTED.
    const ayeshaContact = (
      await sql<{ link_status: string }>`select link_status from messaging.contacts
        where organization_id=${organizationId} and id=${guestStart.visitor.contactId}`.execute(
        database.db,
      )
    ).rows[0]!;
    expect(ayeshaContact.link_status).toBe('LINKED');

    // 3. Close Ayesha's first conversation, then open a new session on Device B (no cookie).
    await sql`update messaging.conversations set status='CLOSED',closed_at=now(),updated_at=now()
      where organization_id=${organizationId} and id=${handoffA.conversation.id}`.execute(
      database.db,
    );
    const deviceB = await messaging.createOrResumeVisitorSession(database.db, {
      organizationId,
      digestKey,
      shopper: { userId: userA, customerId: customerA },
    });
    const deviceBVisitor = await messaging.authenticateVisitorCredential(database.db, {
      organizationId,
      credential: deviceB.credential,
      digestKey,
    });
    expect(deviceB.conversation).toMatchObject({ id: handoffA.conversation.id, status: 'CLOSED' });
    const secondConversation = await messaging.startVisitorConversation(database.db, deviceBVisitor);
    await messaging.sendVisitorMessage(database.db, {
      visitor: deviceBVisitor,
      conversationId: secondConversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Second chat from my phone',
    });

    const historyA = await messaging.listVisitorConversations(database.db, {
      visitor: deviceBVisitor,
    });
    expect(historyA.data.map((item) => item.id)).toContain(handoffA.conversation.id);
    expect(historyA.data.map((item) => item.id)).toContain(secondConversation.id);
    expect(historyA.data.map((item) => item.id)).not.toContain(handoffB.conversation.id);

    // 4. Admin filters by customerType and reads previousConversations + masked unverified contact.
    const customerInbox = await messaging.listConversations(database.db, {
      organizationId,
      membershipId,
      access: 'ALL',
      customerType: 'CUSTOMER',
      search: 'Second chat from my phone',
    });
    expect(customerInbox.data).toHaveLength(1);
    expect(customerInbox.data[0]?.contact.customerNumber).toBeTruthy();

    const guestOnly = await messaging.listConversations(database.db, {
      organizationId,
      membershipId,
      access: 'ALL',
      customerType: 'GUEST',
      search: 'Second chat from my phone',
    });
    expect(guestOnly.data).toHaveLength(0);

    const contextView = await messaging.getConversationCustomerContext(database.db, {
      actor: actor(),
      access: 'ALL',
      conversationId: secondConversation.id,
    });
    expect(contextView.previousConversations.map((item) => item.id)).toContain(
      handoffA.conversation.id,
    );

    const unlinkedGuest = await issueVisitor();
    await messaging.sendVisitorMessage(database.db, {
      visitor: unlinkedGuest.visitor,
      conversationId: unlinkedGuest.issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'Guest with email',
    });
    await messaging.updateVisitorContact(database.db, {
      visitor: unlinkedGuest.visitor,
      name: 'Guest One',
      email: 'guest.one@example.test',
      emailConsent: true,
    });
    const maskedContext = await messaging.getConversationCustomerContext(database.db, {
      actor: { ...actor(), capabilities: ['messaging.inbox.view_all', 'messaging.customer_context.view'] },
      access: 'ALL',
      conversationId: unlinkedGuest.issued.conversation.id,
    });
    expect(maskedContext.unverifiedContact?.email).not.toBe('guest.one@example.test');
    expect(maskedContext.unverifiedContact?.email).toContain('•••');

    // 5. Abandoned empty guest conversation > 48h old is closed cleanly by purge.
    const emptyGuest = await issueVisitor();
    await sql`update messaging.conversations set created_at=now()-interval '49 hours'
      where organization_id=${organizationId} and id=${emptyGuest.issued.conversation.id}`.execute(
      database.db,
    );
    await sql`update messaging.visitor_sessions set issued_at=now()-interval '50 hours',
      last_seen_at=now()-interval '49 hours',
      expires_at=now()-interval '1 hour',status='EXPIRED'
      where organization_id=${organizationId} and id=${emptyGuest.visitor.sessionId}`.execute(
      database.db,
    );
    await messaging.purgeExpiredWebsiteVisitorResources(database.db);
    const closedRow = (
      await sql<{ status: string }>`select status from messaging.conversations
        where organization_id=${organizationId} and id=${emptyGuest.issued.conversation.id}`.execute(
        database.db,
      )
    ).rows[0]!;
    expect(closedRow.status).toBe('CLOSED');
  });

  it('delivers staff replies through the website channel and records visitor read evidence', async () => {
    const { issued, visitor } = await issueVisitor();
    const outbound = await messaging.prepareOutboundMessage(database.db, {
      actor: actor(),
      access: 'ALL',
      conversationId: issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      text: 'A support reply',
    });
    const registry = new messaging.ChannelAdapterRegistry();
    registry.register({
      kind: 'WEBSITE',
      deliver: async (command) => ({
        type: 'ACCEPTED',
        providerMessageId: `website:${command.messageId}`,
      }),
    });
    expect(
      await messaging.processMessagingDeliveries(database.db, registry, 'storefront-test', 100),
    ).toBeGreaterThanOrEqual(1);

    const history = await messaging.listVisitorMessages(database.db, {
      visitor,
      conversationId: issued.conversation.id,
    });
    expect(history.data).toEqual([
      expect.objectContaining({
        id: outbound.message.id,
        delivery: expect.objectContaining({ state: 'SENT' }),
      }),
    ]);
    await messaging.markVisitorConversationRead(database.db, {
      visitor,
      conversationId: issued.conversation.id,
      lastReadSequence: outbound.message.sequence,
    });
    const readHistory = await messaging.listVisitorMessages(database.db, {
      visitor,
      conversationId: issued.conversation.id,
    });
    expect(readHistory.data[0]).toMatchObject({
      id: outbound.message.id,
      delivery: { state: 'READ' },
    });
  });

  it('counts unread replies across closed and active chat and preserves a read that beats the Worker', async () => {
    const { issued, visitor } = await issueVisitor();
    const first = issued.conversation.id;
    const reply = (conversationId: string, text: string) => messaging.prepareOutboundMessage(database.db, {
      actor: actor(), access: 'ALL', conversationId, idempotencyKey: crypto.randomUUID(), clientMessageId: crypto.randomUUID(), text,
    });
    await reply(first, 'Reply in the first chat');
    const detail = await messaging.getConversation(database.db, { organizationId, membershipId, access: 'ALL', conversationId: first });
    await messaging.transitionConversation(database.db, { actor: actor(), access: 'ALL', conversationId: first, status: 'CLOSED', expectedVersion: detail.version });
    const second = await messaging.startVisitorConversation(database.db, visitor);
    const early = await reply(second.id, 'Reply the shopper opens immediately');
    const unread = () => messaging.countUnreadWebsiteMessages(database.db, { organizationId, visitorIdentityId: visitor.contactIdentityId });
    expect(await unread()).toBe(2);
    expect(await messaging.countUnreadWebsiteMessages(database.db, { organizationId, visitorIdentityId: crypto.randomUUID() })).toBe(0);
    expect(await messaging.markVisitorConversationRead(database.db, { visitor, conversationId: second.id, lastReadSequence: early.message.sequence })).toEqual({ lastReadSequence: early.message.sequence });
    expect(await messaging.markVisitorConversationRead(database.db, { visitor, conversationId: second.id, lastReadSequence: '0' })).toEqual({ lastReadSequence: early.message.sequence });
    expect(await unread()).toBe(1);

    const registry = new messaging.ChannelAdapterRegistry();
    registry.register({ kind: 'WEBSITE', deliver: async (command) => ({ type: 'ACCEPTED', providerMessageId: `website:${command.messageId}` }) });
    await messaging.processMessagingDeliveries(database.db, registry, 'early-read-test', 100);
    const transcript = await messaging.listVisitorMessages(database.db, { visitor, conversationId: second.id });
    expect(transcript.data[0]).toMatchObject({ id: early.message.id, delivery: { state: 'READ' } });
  });

  it('accepts only ready visitor-owned image uploads and protects attachment access', async () => {
    const owner = await issueVisitor();
    const other = await issueVisitor();
    const ownerHash = messaging.visitorMediaOwnerHash(
      digestKey,
      owner.visitor.contactIdentityId,
    );
    const checksum = 'a'.repeat(64);
    const media = await createMediaUploadSession(database.db, {
      organizationId,
      uploadSource: 'MESSAGING_ATTACHMENT',
      guestOwnerHash: ownerHash,
      originalFilename: 'question.png',
      declaredMimeType: 'image/png',
      declaredByteSize: 68,
      visibility: 'PRIVATE',
      storageProvider: 'local',
      bucket: 'private',
      objectKey: (assetId) => `messaging/${assetId}/question.png`,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      maximumBytes: messaging.WEBSITE_ATTACHMENT_MAX_BYTES,
    });
    await completeMediaUploadSession(database.db, {
      organizationId,
      sessionId: media.id,
      actualByteSize: 68,
      actualContentType: 'image/png',
      checksumSha256: checksum,
      guestOwnerHash: ownerHash,
    });
    const object = await sql<{ id: string }>`select current_object_id id from media.media_assets
      where organization_id=${organizationId} and id=${media.assetId}`.execute(database.db);
    await sql`update media.media_objects set width_px=1,height_px=1,file_format='png'
      where organization_id=${organizationId} and id=${object.rows[0]!.id}`.execute(database.db);
    await sql`insert into media.media_renditions(
      organization_id,asset_id,source_object_id,rendition_key,storage_provider,bucket_name,object_key,
      mime_type,byte_size,checksum_sha256,width_px,height_px,processor_version
    ) values (${organizationId},${media.assetId},${object.rows[0]!.id},'zoom','local','private',
      ${`messaging/${media.assetId}/zoom.webp`},'image/webp',20,${'b'.repeat(64)},1,1,'test-v1')`.execute(
      database.db,
    );
    await sql`update media.media_assets set status='READY',updated_at=now(),version=version+1
      where organization_id=${organizationId} and id=${media.assetId}`.execute(database.db);
    const uploadId = await messaging.registerWebsiteAttachmentUpload(database.db, {
      visitor: owner.visitor,
      conversationId: owner.issued.conversation.id,
      mediaAssetId: media.assetId,
      mediaUploadSessionId: media.id,
      fileName: 'question.png',
      mimeType: 'image/png',
      byteSize: 68,
      sha256: checksum,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    expect(
      await messaging.refreshWebsiteAttachmentUploadStatus(database.db, {
        visitor: owner.visitor,
        uploadId,
      }),
    ).toMatchObject({ status: 'AVAILABLE' });
    const sent = await messaging.sendVisitorMessage(database.db, {
      visitor: owner.visitor,
      conversationId: owner.issued.conversation.id,
      idempotencyKey: crypto.randomUUID(),
      clientMessageId: crypto.randomUUID(),
      attachmentIds: [uploadId],
    });
    expect(sent.message).toMatchObject({ type: 'ATTACHMENT' });
    expect(sent.message.attachments).toHaveLength(1);
    const attachmentId = sent.message.attachments[0]!.id;
    expect(
      await messaging.authorizeVisitorAttachment(database.db, {
        visitor: owner.visitor,
        attachmentId,
      }),
    ).toMatchObject({ assetId: media.assetId, mimeType: 'image/webp' });
    await expect(
      messaging.authorizeVisitorAttachment(database.db, {
        visitor: other.visitor,
        attachmentId,
      }),
    ).rejects.toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });
  });
});
