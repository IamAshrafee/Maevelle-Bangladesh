import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import { purgeExpiredRateLimitBuckets } from '../rate-limit.js';

import type {
  ChatOrderSummaryItem,
  ChatProductCardPayload,
  ConversationFeedbackRating,
  ConversationFeedbackView,
  CursorPage,
  MessageDirection,
  MessageView,
  MessagingEvent,
  StorefrontChatConfig,
  StorefrontChatCustomerSummary,
  StorefrontConversationContext,
  StorefrontConversationListItem,
  StorefrontConversationView,
  StorefrontVisitorSessionView,
} from '@maevelle/contracts/messaging';
import type { DatabaseSchema } from '../index.js';
import { isConversationCursorId, isTimestampCursor, timestampCursorSql } from './inbox-query.js';
import {
  acceptInboundMessage,
  appendRealtimeEvent,
  getConversation,
  listMessages,
  MessagingDomainError,
  validateRealtimeCursor,
} from './index.js';
import { evaluateBusinessHours } from './settings.js';
import { queueCustomerFeedbackFollowUp } from './customer-feedback-follow-up.js';

type Db = Kysely<DatabaseSchema>;
type Tx = Transaction<DatabaseSchema>;

const SESSION_IDLE_DAYS = 180;
const SESSION_ABSOLUTE_DAYS = 365;
export const WEBSITE_ATTACHMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const WEBSITE_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const WEBSITE_ATTACHMENT_MAX_COUNT = 5;

export interface VisitorCredentialContext {
  readonly sessionId: string;
  readonly organizationId: string;
  readonly connectionId: string;
  readonly contactId: string;
  readonly contactIdentityId: string;
  readonly customerId: string | null;
  readonly expiresAt: Date;
}

export interface StorefrontContextInput {
  readonly pageType: StorefrontConversationContext['pageType'];
  readonly path: string;
  readonly productId?: string;
  readonly variantId?: string;
}

export function visitorMediaOwnerHash(digestKey: Buffer, contactIdentityId: string): string {
  return createHmac('sha256', digestKey)
    .update('maevelle.website-chat.media.v1\0')
    .update(contactIdentityId)
    .digest('hex');
}

function credentialDigest(key: Buffer, sessionId: string, secret: string): Buffer {
  return createHmac('sha256', key)
    .update('maevelle.website-chat.v1\0')
    .update(sessionId)
    .update('\0')
    .update(secret)
    .digest();
}

function parseCredential(
  value: string | undefined,
): { sessionId: string; secret: string } | undefined {
  if (!value || value.length > 200) return undefined;
  const [sessionId, secret, extra] = value.split('.');
  if (extra || !sessionId || !secret) return undefined;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return undefined;
  return { sessionId, secret };
}

function sessionView(input: VisitorCredentialContext): StorefrontVisitorSessionView {
  return {
    id: input.sessionId,
    status: 'ACTIVE',
    expiresAt: input.expiresAt.toISOString(),
    isCustomerLinked: input.customerId !== null,
  };
}

function buildCustomerSummary(displayName: string | null | undefined): StorefrontChatCustomerSummary {
  const cleaned = displayName?.trim() || 'Customer';
  const firstName = cleaned.split(/\s+/)[0] || cleaned;
  return {
    firstName: firstName.slice(0, 60),
    displayName: cleaned.slice(0, 120),
    isVerified: true,
  };
}

export async function resolveShopperCustomerSummary(
  db: Db,
  organizationId: string,
  userId: string,
): Promise<(StorefrontChatCustomerSummary & { customerId: string; accountId: string }) | null> {
  const result = await sql<{
    customer_id: string;
    account_id: string;
    display_name: string | null;
    user_name: string | null;
  }>`select coalesce(a.canonical_customer_id,ca.customer_id) customer_id,ca.id account_id,
      cust.display_name,u.name user_name
    from customers.customer_accounts ca
    left join customers.customer_aliases a
      on a.organization_id=ca.organization_id and a.alias_customer_id=ca.customer_id
    join customers.customers cust
      on cust.organization_id=ca.organization_id and cust.id=coalesce(a.canonical_customer_id,ca.customer_id)
    join iam.users u on u.id=ca.user_id
    where ca.organization_id=${organizationId} and ca.user_id=${userId} and ca.status='ACTIVE'
      and cust.status='ACTIVE'
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) return null;
  return {
    customerId: row.customer_id,
    accountId: row.account_id,
    ...buildCustomerSummary(row.display_name ?? row.user_name),
  };
}

async function syncAuthenticatedIdentityLink(
  tx: Tx,
  input: {
    organizationId: string;
    connectionId: string;
    contactId: string;
    contactIdentityId: string;
    customerId: string;
    accountId: string;
    userId: string;
  },
): Promise<void> {
  const identity = await sql<{ external_subject_id: string }>`
    select external_subject_id from messaging.contact_identities
    where organization_id=${input.organizationId} and id=${input.contactIdentityId}
    limit 1`.execute(tx);
  const externalSubjectId = identity.rows[0]?.external_subject_id;
  if (!externalSubjectId) return;
  const existing = await sql<{ id: string; status: string; customer_id: string }>`
    select id,status,customer_id from customers.customer_identity_links
    where organization_id=${input.organizationId}
      and (contact_identity_id=${input.contactIdentityId} or contact_id=${input.contactId})
      and status='LINKED'
    limit 1`.execute(tx);
  if (existing.rows[0]) return;
  const inserted = await sql<{ id: string }>`
    insert into customers.customer_identity_links(
      organization_id,customer_id,contact_id,contact_identity_id,provider,
      channel_connection_id,external_subject_id,status,assurance,evidence_method,
      evidence_reference,evidence_summary,linked_by_actor_id,linked_at
    ) values (
      ${input.organizationId},${input.customerId},${input.contactId},${input.contactIdentityId},'WEBSITE',
      ${input.connectionId},${externalSubjectId},'LINKED','HIGH','AUTHENTICATED_ACCOUNT',
      ${input.accountId},'Linked via verified storefront shopper account session.',${input.userId},now()
    ) on conflict do nothing returning id`.execute(tx);
  const linkId = inserted.rows[0]?.id;
  if (linkId) {
    await sql`insert into customers.customer_identity_link_events(
      organization_id,identity_link_id,customer_id,contact_identity_id,
      action,previous_status,new_status,assurance,evidence_method,evidence_reference,reason,actor_type,actor_id
    ) values (
      ${input.organizationId},${linkId},${input.customerId},${input.contactIdentityId},
      'LINKED',null,'LINKED','HIGH','AUTHENTICATED_ACCOUNT',${input.accountId},
      'Storefront chat linked to authenticated shopper account.','CUSTOMER',${input.userId}
    )`.execute(tx);
  }
}

function visitorConversationOwnerSql(visitor: VisitorCredentialContext) {
  return visitor.customerId
    ? sql`(c.contact_identity_id=${visitor.contactIdentityId}::uuid or (ct.customer_id=${visitor.customerId}::uuid and c.channel_kind='WEBSITE'))`
    : sql`c.contact_identity_id=${visitor.contactIdentityId}::uuid`;
}

export async function ensureWebsiteChannel(db: Db, organizationId: string): Promise<string> {
  const result = await sql<{ id: string }>`insert into messaging.channel_connections(
      organization_id,channel_kind,display_name,status,capability_snapshot,configuration
    ) values (
      ${organizationId},'WEBSITE','Storefront live chat','ACTIVE',
      ${JSON.stringify({ text: true, attachments: true, replies: true, readReceipts: true, maximumTextLength: 10_000 })}::jsonb,
      ${JSON.stringify({ enabled: true, acceptsOfflineMessages: true, greeting: 'How can we help?', offlineMessage: 'Send us a message and our team will reply as soon as possible.' })}::jsonb
    ) on conflict (organization_id,channel_kind) where channel_kind='WEBSITE'
    do nothing
    returning id`.execute(db);
  if (result.rows[0]) return result.rows[0].id;
  const existing = await sql<{ id: string }>`select id from messaging.channel_connections
    where organization_id=${organizationId} and channel_kind='WEBSITE'`.execute(db);
  return existing.rows[0]!.id;
}

export async function getStorefrontChatConfig(
  db: Db,
  organizationId: string,
  existingConnectionId?: string,
): Promise<StorefrontChatConfig> {
  const connectionId = existingConnectionId ?? (await ensureWebsiteChannel(db, organizationId));
  const result = await sql<{
    status: string;
    capability_snapshot: Record<string, unknown>;
    configuration: Record<string, unknown>;
  }>`select status,capability_snapshot,configuration from messaging.channel_connections
      where organization_id=${organizationId} and id=${connectionId} and channel_kind='WEBSITE'`.execute(db);
  const row = result.rows[0]!;
  const enabled = row.status === 'ACTIVE' || row.status === 'DEGRADED';
  const hours = await evaluateBusinessHours(db, { organizationId, connectionId });
  const acceptsMessages =
    enabled && (hours.isOpen || (hours.acceptsMessages && row.configuration.acceptsOfflineMessages !== false));
  return {
    enabled,
    availability: !enabled ? 'DISABLED' : hours.isOpen ? 'AVAILABLE' : 'OFFLINE',
    acceptsMessages,
    responseExpectation: hours.responseExpectation,
    greeting:
      typeof row.configuration.greeting === 'string'
        ? row.configuration.greeting.slice(0, 240)
        : 'How can we help?',
    offlineMessage:
      typeof row.configuration.offlineMessage === 'string'
        ? row.configuration.offlineMessage.slice(0, 500)
        : 'Send us a message and our team will reply as soon as possible.',
    capabilities: {
      text: row.capability_snapshot.text !== false,
      attachments: row.capability_snapshot.attachments === true,
      replies: row.capability_snapshot.replies !== false,
      readReceipts: row.capability_snapshot.readReceipts === true,
      maximumTextLength:
        typeof row.capability_snapshot.maximumTextLength === 'number'
          ? row.capability_snapshot.maximumTextLength
          : 10_000,
    },
    attachmentPolicy: {
      mimeTypes: WEBSITE_ATTACHMENT_MIME_TYPES,
      maximumBytes: WEBSITE_ATTACHMENT_MAX_BYTES,
      maximumCount: WEBSITE_ATTACHMENT_MAX_COUNT,
    },
  };
}

export async function requireWebsiteMessageIntake(db: Db, organizationId: string, connectionId: string) {
  const config = await getStorefrontChatConfig(db, organizationId, connectionId);
  if (!config.acceptsMessages) {
    throw new MessagingDomainError(
      'CONNECTION_UNAVAILABLE',
      config.enabled ? 'Chat is outside support hours and is not accepting new messages.' : 'Storefront chat is unavailable.',
    );
  }
}

async function validateContext(
  db: Db,
  organizationId: string,
  context: StorefrontContextInput | undefined,
): Promise<(StorefrontContextInput & { productTitle?: string }) | undefined> {
  if (!context) return undefined;
  if (!context.path.startsWith('/') || context.path.length > 500 || /[\r\n\0]/.test(context.path))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Page context path is invalid.');
  if (!context.productId) {
    if (context.variantId)
      throw new MessagingDomainError('VALIDATION_FAILED', 'A variant requires a product.');
    return context;
  }
  const product = await sql<{ title: string }>`select p.title from catalog.products p
      where p.organization_id=${organizationId} and p.id=${context.productId}::uuid
        and p.status='ACTIVE' and p.publication_status='PUBLISHED'
        and (${context.variantId ?? null}::uuid is null or exists(
          select 1 from catalog.product_variants v where v.organization_id=p.organization_id
            and v.product_id=p.id and v.id=${context.variantId ?? null}::uuid and v.status='ACTIVE'
        ))`.execute(db);
  if (!product.rows[0])
    throw new MessagingDomainError('VALIDATION_FAILED', 'Product context is unavailable.');
  return { ...context, productTitle: product.rows[0].title };
}

export async function appendWebsiteConversationContext(
  tx: Tx,
  input: {
    organizationId: string;
    conversationId: string;
    contactIdentityId: string;
    context?: StorefrontContextInput & { productTitle?: string };
  },
): Promise<void> {
  if (!input.context) return;
  await sql`insert into messaging.conversation_context_events(
      organization_id,conversation_id,contact_identity_id,context_type,url_path,product_id,variant_id,product_title
    ) values (${input.organizationId},${input.conversationId},${input.contactIdentityId},${input.context.pageType},
      ${input.context.path},${input.context.productId ?? null},${input.context.variantId ?? null},${input.context.productTitle ?? null})`.execute(
    tx,
  );
}

async function createOrResumeConversation(
  tx: Tx,
  input: {
    organizationId: string;
    connectionId: string;
    contactId: string;
    contactIdentityId: string;
    context?: StorefrontContextInput & { productTitle?: string };
  },
): Promise<string> {
  await sql`select id from messaging.contact_identities where organization_id=${input.organizationId}
      and id=${input.contactIdentityId} for update`.execute(tx);
  const existing = await sql<{ id: string }>`select id from messaging.conversations
      where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}
        and contact_identity_id=${input.contactIdentityId} and channel_kind='WEBSITE'
        and status in ('NEW','OPEN','PENDING','RESOLVED') order by created_at desc limit 1`.execute(
    tx,
  );
  let conversationId = existing.rows[0]?.id;
  if (!conversationId) {
    const created = await sql<{ id: string; version: string }>`insert into messaging.conversations(
        organization_id,channel_connection_id,channel_kind,contact_id,contact_identity_id,context
      ) values (${input.organizationId},${input.connectionId},'WEBSITE',${input.contactId},${input.contactIdentityId},
        ${JSON.stringify(input.context ? { pageType: input.context.pageType, path: input.context.path, productId: input.context.productId ?? null, variantId: input.context.variantId ?? null } : {})}::jsonb)
      returning id,version::text`.execute(tx);
    conversationId = created.rows[0]!.id;
    await appendRealtimeEvent(tx as unknown as Db, {
      organizationId: input.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId,
      eventType: 'messaging.conversation.created.v1',
      aggregateId: conversationId,
      aggregateVersion: created.rows[0]!.version,
      payload: { conversationId, version: created.rows[0]!.version },
    });
    await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values(${input.organizationId},'messaging.conversation.created.v1',1,'messaging.conversation',${conversationId},${created.rows[0]!.version}::bigint,
        ${JSON.stringify({ conversationId, version: created.rows[0]!.version })}::jsonb,now())`.execute(
      tx,
    );
  }
  await appendWebsiteConversationContext(tx, { ...input, conversationId });
  return conversationId;
}

async function bootstrapWebsiteConversation(
  tx: Tx,
  visitor: VisitorCredentialContext,
  context: Awaited<ReturnType<typeof validateContext>>,
): Promise<string> {
  const existing = await getVisitorConversation(tx, visitor, undefined, true).catch((error: unknown) => {
    if (error instanceof MessagingDomainError && error.code === 'CONVERSATION_NOT_FOUND') return null;
    throw error;
  });
  if (existing) {
    if (existing.status !== 'CLOSED' && context) {
      await appendWebsiteConversationContext(tx, {
        ...visitor,
        conversationId: existing.id,
        contactIdentityId: await resolveAuthorizedContactIdentityId(tx, visitor, existing.id),
        context,
      });
    }
    return existing.id;
  }
  await requireWebsiteMessageIntake(tx, visitor.organizationId, visitor.connectionId);
  return createOrResumeConversation(tx, { ...visitor, ...(context ? { context } : {}) });
}

export async function authenticateVisitorCredential(
  db: Db,
  input: { organizationId: string; credential?: string; digestKey: Buffer; touch?: boolean },
): Promise<VisitorCredentialContext> {
  const parsed = parseCredential(input.credential);
  if (!parsed) throw new MessagingDomainError('UNAUTHENTICATED', 'Visitor session is invalid.');
  const result = await sql<{
    id: string;
    organization_id: string;
    channel_connection_id: string;
    contact_identity_id: string;
    contact_id: string;
    customer_id: string | null;
    credential_digest: Buffer;
    status: string;
    expires_at: Date;
    absolute_expires_at: Date;
    last_seen_at: Date;
  }>`select s.id,s.organization_id,s.channel_connection_id,s.contact_identity_id,ci.contact_id,c.customer_id,
      s.credential_digest,s.status,s.expires_at,s.absolute_expires_at,s.last_seen_at
      from messaging.visitor_sessions s
      join messaging.contact_identities ci on ci.organization_id=s.organization_id and ci.id=s.contact_identity_id
      join messaging.contacts c on c.organization_id=ci.organization_id and c.id=ci.contact_id
      where s.organization_id=${input.organizationId} and s.id=${parsed.sessionId}::uuid`.execute(
    db,
  );
  const row = result.rows[0];
  const supplied = credentialDigest(input.digestKey, parsed.sessionId, parsed.secret);
  if (
    !row ||
    row.credential_digest.length !== supplied.length ||
    !timingSafeEqual(row.credential_digest, supplied)
  )
    throw new MessagingDomainError('UNAUTHENTICATED', 'Visitor session is invalid.');
  if (
    row.status !== 'ACTIVE' ||
    row.expires_at <= new Date() ||
    row.absolute_expires_at <= new Date()
  ) {
    if (row.status === 'ACTIVE')
      await sql`update messaging.visitor_sessions set status='EXPIRED' where organization_id=${input.organizationId} and id=${row.id}`.execute(
        db,
      );
    throw new MessagingDomainError('SESSION_EXPIRED', 'Visitor session has expired.');
  }
  let expiresAt = row.expires_at;
  if (input.touch !== false && row.last_seen_at.getTime() < Date.now() - 15 * 60_000) {
    expiresAt = new Date(
      Math.min(row.absolute_expires_at.getTime(), Date.now() + SESSION_IDLE_DAYS * 86_400_000),
    );
    await sql`update messaging.visitor_sessions set last_seen_at=now(),expires_at=${expiresAt}
      where organization_id=${input.organizationId} and id=${row.id} and status='ACTIVE'`.execute(
      db,
    );
  }
  return {
    sessionId: row.id,
    organizationId: row.organization_id,
    connectionId: row.channel_connection_id,
    contactIdentityId: row.contact_identity_id,
    contactId: row.contact_id,
    customerId: row.customer_id,
    expiresAt,
  };
}

export async function createOrResumeVisitorSession(
  db: Db,
  input: {
    organizationId: string;
    credential?: string;
    digestKey: Buffer;
    context?: StorefrontContextInput;
    shopper?: { readonly userId: string; readonly customerId: string };
  },
): Promise<{
  credential: string;
  session: StorefrontVisitorSessionView;
  conversation: StorefrontConversationView;
  customer: StorefrontChatCustomerSummary | null;
  created: boolean;
}> {
  const context = await validateContext(db, input.organizationId, input.context);
  const customerSummary = input.shopper
    ? await resolveShopperCustomerSummary(db, input.organizationId, input.shopper.userId)
    : null;
  const resolvedShopper =
    input.shopper && customerSummary
      ? {
          userId: input.shopper.userId,
          customerId: customerSummary.customerId,
          accountId: customerSummary.accountId,
          displayName: customerSummary.displayName,
        }
      : null;

  if (input.credential) {
    try {
      const authenticated = await authenticateVisitorCredential(db, {
        organizationId: input.organizationId,
        credential: input.credential,
        digestKey: input.digestKey,
      });
      if (resolvedShopper) {
        if (authenticated.customerId === resolvedShopper.customerId) {
          const conversationId = await db.transaction().execute((tx) =>
            bootstrapWebsiteConversation(tx, authenticated, context),
          );
          return {
            credential: input.credential,
            session: sessionView(authenticated),
            conversation: await getVisitorConversation(db, authenticated, conversationId),
            customer: customerSummary
              ? {
                  firstName: customerSummary.firstName,
                  displayName: customerSummary.displayName,
                  isVerified: true,
                }
              : null,
            created: false,
          };
        }
        if (authenticated.customerId === null) {
          const linked = await linkVisitorToAuthenticatedUser(db, {
            visitor: authenticated,
            userId: resolvedShopper.userId,
            digestKey: input.digestKey,
            preserveExistingOnConflict: true,
          });
          if (!linked.conflict && linked.credential) {
            const nextVisitor = await authenticateVisitorCredential(db, {
              organizationId: input.organizationId,
              credential: linked.credential,
              digestKey: input.digestKey,
              touch: false,
            });
            const conversationId = await db.transaction().execute((tx) =>
              bootstrapWebsiteConversation(tx, nextVisitor, context),
            );
            return {
              credential: linked.credential,
              session: linked.session,
              conversation: await getVisitorConversation(db, nextVisitor, conversationId),
              customer: customerSummary
                ? {
                    firstName: customerSummary.firstName,
                    displayName: customerSummary.displayName,
                    isVerified: true,
                  }
                : null,
              created: false,
            };
          }
        }
        // Conflicting customer cookie on a shared device: fall through to create/resume
        // a clean session belonging strictly to the signed-in shopper.
      } else {
        const conversationId = await db.transaction().execute((tx) =>
          bootstrapWebsiteConversation(tx, authenticated, context),
        );
        return {
          credential: input.credential,
          session: sessionView(authenticated),
          conversation: await getVisitorConversation(db, authenticated, conversationId),
          customer: null,
          created: false,
        };
      }
    } catch (error) {
      if (
        !(error instanceof MessagingDomainError) ||
        !['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(error.code)
      )
        throw error;
    }
  }
  const connectionId = await ensureWebsiteChannel(db, input.organizationId);
  const secret = randomBytes(32).toString('base64url');
  const issued = await db.transaction().execute(async (tx) => {
    let contactId: string;
    let contactIdentityId: string;
    let linkedCustomerId: string | null = null;
    if (resolvedShopper) {
      const existingIdentity = await sql<{ contact_id: string; id: string }>`
        select ci.contact_id,ci.id
        from messaging.contact_identities ci
        join messaging.contacts ct on ct.organization_id=ci.organization_id and ct.id=ci.contact_id
        where ci.organization_id=${input.organizationId} and ci.channel_connection_id=${connectionId}
          and ci.channel_kind='WEBSITE' and ct.customer_id=${resolvedShopper.customerId}::uuid
          and ct.link_status='LINKED'
        order by ci.last_seen_at desc,ci.id desc limit 1`.execute(tx);
      if (existingIdentity.rows[0]) {
        contactId = existingIdentity.rows[0].contact_id;
        contactIdentityId = existingIdentity.rows[0].id;
        linkedCustomerId = resolvedShopper.customerId;
        await sql`update messaging.contact_identities set last_seen_at=now(),updated_at=now(),
          verification_status='MAEVELLE_VERIFIED',
          display_name=coalesce(display_name,${resolvedShopper.displayName})
          where organization_id=${input.organizationId} and id=${contactIdentityId}`.execute(tx);
      } else {
        const contact = await sql<{ id: string }>`insert into messaging.contacts(
          organization_id,display_name,customer_id,link_status,linked_at,linked_by_actor_id
        ) values(
          ${input.organizationId},${resolvedShopper.displayName},${resolvedShopper.customerId},'LINKED',now(),${resolvedShopper.userId}
        ) returning id`.execute(tx);
        contactId = contact.rows[0]!.id;
        const identity = await sql<{ id: string }>`insert into messaging.contact_identities(
          organization_id,contact_id,channel_kind,channel_connection_id,external_subject_id,display_name,verification_status
        ) values (
          ${input.organizationId},${contactId},'WEBSITE',${connectionId},${crypto.randomUUID()},
          ${resolvedShopper.displayName},'MAEVELLE_VERIFIED'
        ) returning id`.execute(tx);
        contactIdentityId = identity.rows[0]!.id;
        linkedCustomerId = resolvedShopper.customerId;
        await sql`insert into messaging.contact_customer_link_events(
          organization_id,contact_id,customer_id,action,method,actor_type,actor_id
        ) values(
          ${input.organizationId},${contactId},${resolvedShopper.customerId},'LINKED','AUTHENTICATED_ACCOUNT','USER',${resolvedShopper.userId}
        )`.execute(tx);
      }
      await syncAuthenticatedIdentityLink(tx, {
        organizationId: input.organizationId,
        connectionId,
        contactId,
        contactIdentityId,
        customerId: resolvedShopper.customerId,
        accountId: resolvedShopper.accountId,
        userId: resolvedShopper.userId,
      });
    } else {
      const contact = await sql<{ id: string }>`insert into messaging.contacts(organization_id)
        values(${input.organizationId}) returning id`.execute(tx);
      contactId = contact.rows[0]!.id;
      const identity = await sql<{ id: string }>`insert into messaging.contact_identities(
        organization_id,contact_id,channel_kind,channel_connection_id,external_subject_id,verification_status
      ) values (${input.organizationId},${contactId},'WEBSITE',${connectionId},${crypto.randomUUID()},'CHANNEL_ASSERTED') returning id`.execute(
        tx,
      );
      contactIdentityId = identity.rows[0]!.id;
    }
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + SESSION_IDLE_DAYS * 86_400_000);
    const absoluteExpiresAt = new Date(Date.now() + SESSION_ABSOLUTE_DAYS * 86_400_000);
    await sql`insert into messaging.visitor_sessions(
      id,organization_id,channel_connection_id,contact_identity_id,credential_digest,expires_at,absolute_expires_at
    ) values (${sessionId},${input.organizationId},${connectionId},${contactIdentityId},
      ${credentialDigest(input.digestKey, sessionId, secret)},${expiresAt},${absoluteExpiresAt})`.execute(
      tx,
    );
    const auth = {
      sessionId,
      organizationId: input.organizationId,
      connectionId,
      contactId,
      contactIdentityId,
      customerId: linkedCustomerId,
      expiresAt,
    } satisfies VisitorCredentialContext;
    return { auth, conversationId: await bootstrapWebsiteConversation(tx, auth, context) };
  });
  return {
    credential: `${issued.auth.sessionId}.${secret}`,
    session: sessionView(issued.auth),
    conversation: await getVisitorConversation(db, issued.auth, issued.conversationId),
    customer: customerSummary
      ? {
          firstName: customerSummary.firstName,
          displayName: customerSummary.displayName,
          isVerified: true,
        }
      : null,
    created: true,
  };
}

export async function lookupChatProductCard(
  db: Db,
  organizationId: string,
  productId: string,
  variantId?: string | null,
  currency = 'BDT',
): Promise<ChatProductCardPayload | null> {
  const result = await sql<{
    product_id: string;
    handle: string;
    title: string;
    variant_id: string | null;
    variant_title: string | null;
    amount: string | null;
    currency_code: string | null;
    asset_id: string | null;
    available_qty: string | null;
  }>`select p.id product_id,p.handle,p.title,
      v.id variant_id,v.title variant_title,
      price.amount::text,price.currency_code,
      media.asset_id,
      stock.available_qty::text
    from catalog.products p
    left join lateral (
      select pv.id,pv.title from catalog.product_variants pv
      where pv.organization_id=p.organization_id and pv.product_id=p.id and pv.status='ACTIVE'
        and (${variantId ?? null}::uuid is null or pv.id=${variantId ?? null}::uuid)
      order by case when pv.id=${variantId ?? null}::uuid then 0 else 1 end,pv.created_at asc
      limit 1
    ) v on true
    left join lateral (
      select pd.amount,pd.currency_code from pricing.price_definitions pd
      where pd.organization_id=p.organization_id and pd.variant_id=v.id
        and pd.status='ACTIVE' and pd.effective_from<=now()
        and (pd.effective_to is null or pd.effective_to>now())
      order by case when pd.currency_code=${currency} then 0 else 1 end,pd.effective_from desc
      limit 1
    ) price on true
    left join lateral (
      select pm.asset_id from catalog.product_media pm
      join media.media_assets ma on ma.organization_id=pm.organization_id and ma.id=pm.asset_id
        and ma.status='READY' and ma.visibility_class='PUBLIC'
      where pm.organization_id=p.organization_id and pm.product_id=p.id
      order by case when pm.variant_id=v.id then 0 else 1 end,
        pm.is_primary desc,pm.position asc
      limit 1
    ) media on true
    left join lateral (
      select coalesce(sum(il.sellable_quantity - il.reserved_quantity),0) available_qty
      from inventory.inventory_items ii
      join inventory.inventory_levels il on il.organization_id=ii.organization_id and il.inventory_item_id=ii.id
      where ii.organization_id=p.organization_id and ii.variant_id=v.id
    ) stock on true
    where p.organization_id=${organizationId} and p.id=${productId}::uuid
      and p.status='ACTIVE' and p.publication_status='PUBLISHED'
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) return null;
  return {
    productId: row.product_id,
    slug: row.handle,
    title: row.title,
    variantId: row.variant_id,
    variantLabel: row.variant_title,
    priceAmount: row.amount,
    currency: row.currency_code ?? currency,
    imageUrl: row.asset_id ? `/api/media/public/${row.asset_id}?rendition=thumbnail` : null,
    inStock: row.available_qty !== null ? Number(row.available_qty) > 0 : null,
  };
}

export async function searchChatProductCards(
  db: Db,
  organizationId: string,
  query: string,
  limit = 10,
): Promise<readonly ChatProductCardPayload[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const matches = await sql<{ id: string }>`
    select id from catalog.products
    where organization_id=${organizationId} and status='ACTIVE' and publication_status='PUBLISHED'
      and (title ilike ${`%${trimmed}%`} or handle ilike ${`%${trimmed}%`})
    order by updated_at desc limit ${Math.min(Math.max(limit, 1), 20)}`.execute(db);
  const cards = await Promise.all(
    matches.rows.map((row) => lookupChatProductCard(db, organizationId, row.id)),
  );
  return cards.filter((card): card is ChatProductCardPayload => card !== null);
}

export async function listVisitorOrders(
  db: Db,
  input: { visitor: VisitorCredentialContext; limit?: number },
): Promise<readonly ChatOrderSummaryItem[]> {
  if (!input.visitor.customerId) return [];
  const result = await sql<{
    id: string;
    order_number: string;
    status: string;
    payment_status: string;
    delivery_status: string;
    total_amount: string;
    currency_code: string;
    created_at: Date;
  }>`select id,order_number,status,payment_status,delivery_status,
      total_amount::text,currency_code,created_at
    from orders.orders
    where organization_id=${input.visitor.organizationId}
      and customer_id=${input.visitor.customerId}::uuid
    order by created_at desc,id desc
    limit ${Math.min(Math.max(input.limit ?? 5, 1), 10)}`.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    paymentStatus: row.payment_status,
    deliveryStatus: row.delivery_status,
    totalAmount: row.total_amount,
    currency: row.currency_code,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function submitVisitorConversationFeedback(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    conversationId: string;
    rating: ConversationFeedbackRating;
    note?: string;
  },
): Promise<ConversationFeedbackView> {
  const cleanNote = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
  const saved = await db.transaction().execute(async (tx) => {
    const { visitor, conversationId } = input;
    const conversation = await sql<{ status: StorefrontConversationView['status'] }>`
      select c.status from messaging.conversations c
      join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
      where c.organization_id=${visitor.organizationId} and c.channel_connection_id=${visitor.connectionId}
        and c.id=${conversationId} and ${visitorConversationOwnerSql(visitor)} for update of c`.execute(tx);
    const status = conversation.rows[0]?.status;
    if (!status) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Conversation was not found.');
    type FeedbackRow = { rating: ConversationFeedbackRating; note: string | null; created_at: Date; updated_at: Date };
    const existing = await sql<FeedbackRow>`select rating,note,created_at,updated_at
      from messaging.conversation_feedback where organization_id=${visitor.organizationId} and conversation_id=${conversationId}`.execute(tx);
    if (existing.rows[0]) return existing.rows[0];
    if (status !== 'RESOLVED' && status !== 'CLOSED') {
      throw new MessagingDomainError('VALIDATION_FAILED', 'Feedback can be shared after a conversation is resolved or closed.');
    }
    const row = (await sql<FeedbackRow>`insert into messaging.conversation_feedback(
          organization_id,conversation_id,rating,note
        ) values (${visitor.organizationId},${conversationId},${input.rating},${cleanNote})
        returning rating,note,created_at,updated_at`.execute(tx)
    ).rows[0]!;
    if (row.rating === 'NEEDS_FOLLOW_UP') {
      await queueCustomerFeedbackFollowUp(tx, { organizationId: visitor.organizationId, conversationId, note: row.note });
    }
    await appendRealtimeEvent(tx as unknown as Db, {
      organizationId: input.visitor.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: input.conversationId,
      eventType: 'messaging.inbox.invalidated.v1',
      aggregateId: input.conversationId,
      aggregateVersion: '1',
      payload: {
        conversationId: input.conversationId,
        reason: 'FEEDBACK_SUBMITTED',
        rating: row.rating,
      },
    });
    return row;
  });
  return {
    rating: saved.rating,
    note: saved.note,
    createdAt: saved.created_at.toISOString(),
    updatedAt: saved.updated_at.toISOString(),
  };
}

export async function getVisitorConversation(
  db: Db,
  visitor: VisitorCredentialContext,
  conversationId?: string,
  includeClosed = false,
): Promise<StorefrontConversationView> {
  const result = await sql<{
    id: string;
    status: StorefrontConversationView['status'];
    last_message_sequence: string;
    last_read_sequence: string;
    capability_snapshot: Record<string, unknown>;
    assignee_name: string | null;
    feedback_rating: ConversationFeedbackRating | null;
    feedback_note: string | null;
    feedback_created_at: Date | null;
    feedback_updated_at: Date | null;
    created_at: Date;
    updated_at: Date;
    context_type: StorefrontConversationContext['pageType'] | null;
    url_path: string | null;
    product_id: string | null;
    variant_id: string | null;
    product_title: string | null;
    context_created_at: Date | null;
  }>`select c.id,c.status,c.last_message_sequence::text,coalesce(rc.last_read_sequence,0)::text last_read_sequence,
      cc.capability_snapshot,am.display_name assignee_name,
      fb.rating feedback_rating,fb.note feedback_note,fb.created_at feedback_created_at,fb.updated_at feedback_updated_at,
      c.created_at,c.updated_at,ctx.context_type,ctx.url_path,ctx.product_id,ctx.variant_id,ctx.product_title,ctx.created_at context_created_at
      from messaging.conversations c
      join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
      join messaging.channel_connections cc on cc.organization_id=c.organization_id and cc.id=c.channel_connection_id
      left join iam.organization_memberships am on am.organization_id=c.organization_id and am.id=c.assignee_membership_id
      left join messaging.conversation_feedback fb on fb.organization_id=c.organization_id and fb.conversation_id=c.id
      left join messaging.conversation_read_cursors rc on rc.organization_id=c.organization_id and rc.conversation_id=c.id
        and rc.reader_type='CONTACT_IDENTITY' and rc.reader_id=c.contact_identity_id
      left join lateral (select * from messaging.conversation_context_events e where e.organization_id=c.organization_id and e.conversation_id=c.id order by e.created_at desc,e.id desc limit 1) ctx on true
      where c.organization_id=${visitor.organizationId} and c.channel_connection_id=${visitor.connectionId}
        and ${visitorConversationOwnerSql(visitor)}
        and (${conversationId ?? null}::uuid is null or c.id=${conversationId ?? null}::uuid)
        and (${Boolean(conversationId)} or c.status <> 'CLOSED' or (${includeClosed} and c.last_message_sequence > 0))
      order by (c.status = 'CLOSED'),c.created_at desc,c.id desc limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Conversation was not found.');
  const product =
    row.product_id
      ? await lookupChatProductCard(db, visitor.organizationId, row.product_id, row.variant_id)
      : null;
  const assigneeFirstName = row.assignee_name?.trim()
    ? (row.assignee_name.trim().split(/\s+/)[0] ?? null)
    : null;
  return {
    id: row.id,
    status: row.status,
    lastMessageSequence: row.last_message_sequence,
    lastReadSequence: row.last_read_sequence,
    assigneeFirstName,
    feedback:
      row.feedback_rating && row.feedback_created_at && row.feedback_updated_at
        ? {
            rating: row.feedback_rating,
            note: row.feedback_note,
            createdAt: row.feedback_created_at.toISOString(),
            updatedAt: row.feedback_updated_at.toISOString(),
          }
        : null,
    capabilities: {
      text: row.capability_snapshot.text !== false,
      attachments: row.capability_snapshot.attachments === true,
      replies: row.capability_snapshot.replies !== false,
      readReceipts: row.capability_snapshot.readReceipts === true,
      maximumTextLength:
        typeof row.capability_snapshot.maximumTextLength === 'number'
          ? row.capability_snapshot.maximumTextLength
          : 10_000,
    },
    context:
      row.context_type && row.url_path && row.context_created_at
        ? {
            pageType: row.context_type,
            path: row.url_path,
            productId: row.product_id,
            variantId: row.variant_id,
            productTitle: row.product_title,
            product,
            capturedAt: row.context_created_at.toISOString(),
          }
        : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function getVisitorTypingAudience(db: Db, visitor: VisitorCredentialContext, conversationId: string) {
  const result = await sql<{ status: StorefrontConversationView['status']; assigneeMembershipId: string | null }>`
    select c.status,c.assignee_membership_id as "assigneeMembershipId"
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    where c.organization_id=${visitor.organizationId} and c.channel_connection_id=${visitor.connectionId}
      and c.id=${conversationId} and ${visitorConversationOwnerSql(visitor)}`.execute(db);
  if (!result.rows[0]) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Conversation was not found.');
  return result.rows[0];
}

export async function listVisitorConversations(
  db: Db,
  input: { visitor: VisitorCredentialContext; cursor?: string; limit?: number },
): Promise<CursorPage<StorefrontConversationListItem>> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  let decodedCursor: { at: string; id: string } | undefined;
  if (input.cursor) {
    try {
      const parsed = JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8')) as {
        at?: string;
        id?: string;
      };
      if (isTimestampCursor(parsed?.at) && isConversationCursorId(parsed?.id)) {
        decodedCursor = { at: parsed.at, id: parsed.id };
      } else {
        throw new Error('Invalid cursor');
      }
    } catch {
      throw new MessagingDomainError('VALIDATION_FAILED', 'History cursor is invalid.');
    }
  }
  const result = await sql<{
    id: string;
    status: StorefrontConversationListItem['status'];
    last_message_preview: string | null;
    last_message_direction: MessageDirection | null;
    last_message_at: Date | null;
    activity_cursor: string;
    unread_count: string;
    context_type: StorefrontConversationContext['pageType'] | null;
    url_path: string | null;
    product_id: string | null;
    variant_id: string | null;
    product_title: string | null;
    context_created_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>`select c.id,c.status,left(lm.text_body,120) last_message_preview,lm.direction last_message_direction,
      c.last_message_at,${timestampCursorSql(sql`coalesce(c.last_message_at,c.created_at)`)} activity_cursor,
      (select count(*)::text from messaging.messages unread
        where unread.organization_id=c.organization_id and unread.conversation_id=c.id
          and unread.direction='OUTBOUND' and unread.sequence>coalesce(rc.last_read_sequence,0)) unread_count,
      ctx.context_type,ctx.url_path,ctx.product_id,ctx.variant_id,ctx.product_title,ctx.created_at context_created_at,
      c.created_at,c.updated_at
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    left join messaging.messages lm on lm.organization_id=c.organization_id and lm.id=c.last_message_id
    left join messaging.conversation_read_cursors rc on rc.organization_id=c.organization_id and rc.conversation_id=c.id
      and rc.reader_type='CONTACT_IDENTITY' and rc.reader_id=c.contact_identity_id
    left join lateral (
      select * from messaging.conversation_context_events e
      where e.organization_id=c.organization_id and e.conversation_id=c.id
      order by e.created_at desc,e.id desc limit 1
    ) ctx on true
    where c.organization_id=${input.visitor.organizationId}
      and c.channel_connection_id=${input.visitor.connectionId}
      and c.channel_kind='WEBSITE'
      and ${visitorConversationOwnerSql(input.visitor)}
      and (c.last_message_sequence>0 or c.status in ('NEW','OPEN','PENDING','RESOLVED'))
      and (${decodedCursor?.at ?? null}::timestamptz is null or (coalesce(c.last_message_at,c.created_at),c.id)<(${decodedCursor?.at ?? null}::timestamptz,${decodedCursor?.id ?? null}::uuid))
    order by coalesce(c.last_message_at,c.created_at) desc,c.id desc
    limit ${limit + 1}`.execute(db);
  const hasMore = result.rows.length > limit;
  const rows = result.rows.slice(0, limit);
  const last = rows.at(-1);
  return {
    data: rows.map((row) => ({
      id: row.id,
      status: row.status,
      lastMessagePreview: row.last_message_preview,
      lastMessageDirection: row.last_message_direction,
      lastMessageAt: row.last_message_at?.toISOString() ?? null,
      unreadCount: Number(row.unread_count),
      context:
        row.context_type && row.url_path && row.context_created_at
          ? {
              pageType: row.context_type,
              path: row.url_path,
              productId: row.product_id,
              variantId: row.variant_id,
              productTitle: row.product_title,
              capturedAt: row.context_created_at.toISOString(),
            }
          : null,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    })),
    pagination: {
      hasMore,
      nextCursor:
        hasMore && last
          ? Buffer.from(
              JSON.stringify({ at: last.activity_cursor, id: last.id }),
              'utf8',
            ).toString('base64url')
          : null,
    },
  };
}

export async function countUnreadWebsiteMessages(
  db: Db,
  input: { organizationId: string; visitorIdentityId?: string; customerId?: string },
): Promise<number> {
  if (!input.visitorIdentityId && !input.customerId) return 0;
  const result = await sql<{ count: string }>`select count(*)::text count
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    left join messaging.conversation_read_cursors rc on rc.organization_id=c.organization_id and rc.conversation_id=c.id
      and rc.reader_type='CONTACT_IDENTITY' and rc.reader_id=c.contact_identity_id
    join messaging.messages m on m.organization_id=c.organization_id and m.conversation_id=c.id
      and m.direction='OUTBOUND' and m.sequence>coalesce(rc.last_read_sequence,0)
    where c.organization_id=${input.organizationId} and c.channel_kind='WEBSITE'
      and (c.contact_identity_id=${input.visitorIdentityId ?? null}::uuid
        or (ct.link_status='LINKED' and ct.customer_id=${input.customerId ?? null}::uuid))`.execute(db);
  return Number(result.rows[0]?.count ?? 0);
}

export async function startVisitorConversation(
  db: Db,
  visitor: VisitorCredentialContext,
  context?: StorefrontContextInput,
): Promise<StorefrontConversationView> {
  const validated = await validateContext(db, visitor.organizationId, context);
  const conversationId = await db
    .transaction()
    .execute(async (tx) => {
      await requireWebsiteMessageIntake(tx, visitor.organizationId, visitor.connectionId);
      return createOrResumeConversation(tx, { ...visitor, ...(validated ? { context: validated } : {}) });
    });
  return getVisitorConversation(db, visitor, conversationId);
}

export async function reopenVisitorConversation(
  db: Db,
  input: { visitor: VisitorCredentialContext; conversationId: string },
): Promise<StorefrontConversationView> {
  const current = await getVisitorConversation(db, input.visitor, input.conversationId);
  if (current.status === 'CLOSED')
    throw new MessagingDomainError(
      'CONVERSATION_CLOSED',
      'Closed conversations cannot be reopened; start a new conversation.',
    );
  if (current.status === 'RESOLVED') {
    await db.transaction().execute(async (tx) => {
      await requireWebsiteMessageIntake(tx, input.visitor.organizationId, input.visitor.connectionId);
      const updated = await sql<{
        version: string;
      }>`update messaging.conversations set status='OPEN',resolved_at=null,
        updated_at=now(),version=version+1 where organization_id=${input.visitor.organizationId}
          and id=${input.conversationId}
          and status='RESOLVED' returning version::text`.execute(tx);
      if (updated.rows[0])
        await appendRealtimeEvent(tx as unknown as Db, {
          organizationId: input.visitor.organizationId,
          audienceType: 'ORGANIZATION',
          conversationId: input.conversationId,
          eventType: 'messaging.conversation.status_changed.v1',
          aggregateId: input.conversationId,
          aggregateVersion: updated.rows[0].version,
          payload: {
            conversationId: input.conversationId,
            from: 'RESOLVED',
            to: 'OPEN',
            version: updated.rows[0].version,
          },
        });
    });
  }
  return getVisitorConversation(db, input.visitor, input.conversationId);
}

export async function listVisitorMessages(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    conversationId: string;
    before?: string;
    limit?: number;
  },
): Promise<CursorPage<MessageView>> {
  await getVisitorConversation(db, input.visitor, input.conversationId);
  const page = await listMessages(db, {
    organizationId: input.visitor.organizationId,
    conversationId: input.conversationId,
    membershipId: input.visitor.contactIdentityId,
    access: 'ALL',
    ...(input.before ? { before: input.before } : {}),
    ...(input.limit ? { limit: input.limit } : {}),
  });
  return { ...page, data: page.data.map(withStorefrontAttachmentPaths) };
}

function withStorefrontAttachmentPaths(message: MessageView): MessageView {
  return {
    ...message,
    attachments: message.attachments.map((attachment) => ({
      ...attachment,
      downloadPath:
        attachment.securityStatus === 'AVAILABLE'
          ? `/api/storefront/v1/chat/attachments/${attachment.id}`
          : null,
    })),
  };
}

async function resolveAuthorizedContactIdentityId(
  db: Db,
  visitor: VisitorCredentialContext,
  conversationId: string,
): Promise<string> {
  const result = await sql<{ contact_identity_id: string }>`
    select c.contact_identity_id
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    where c.organization_id=${visitor.organizationId} and c.id=${conversationId}
      and c.channel_connection_id=${visitor.connectionId}
      and ${visitorConversationOwnerSql(visitor)}
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Conversation was not found.');
  return row.contact_identity_id;
}

export async function sendVisitorMessage(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    conversationId: string;
    idempotencyKey: string;
    clientMessageId: string;
    text?: string;
    productCard?: ChatProductCardPayload;
    attachmentIds?: readonly string[];
    context?: StorefrontContextInput;
  },
): Promise<{ message: MessageView; replayed: boolean }> {
  const ownerIdentityId = await resolveAuthorizedContactIdentityId(
    db,
    input.visitor,
    input.conversationId,
  );
  const context = await validateContext(db, input.visitor.organizationId, input.context);
  const accepted = await acceptInboundMessage(db, {
    organizationId: input.visitor.organizationId,
    conversationId: input.conversationId,
    contactIdentityId: ownerIdentityId,
    idempotencyKey: input.idempotencyKey,
    externalMessageId: input.clientMessageId,
    ...(input.text !== undefined ? { text: input.text } : {}),
    ...(input.productCard ? { structuredPayload: { productCard: input.productCard } } : {}),
    ...(input.attachmentIds ? { attachmentIds: input.attachmentIds } : {}),
    ...(context ? { websiteContext: context } : {}),
  });
  return { ...accepted, message: withStorefrontAttachmentPaths(accepted.message) };
}

export async function markVisitorConversationRead(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    conversationId: string;
    lastReadSequence: string;
  },
): Promise<{ lastReadSequence: string }> {
  if (!/^\d{1,19}$/.test(input.lastReadSequence))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Read sequence is invalid.');
  await getVisitorConversation(db, input.visitor, input.conversationId);
  return db.transaction().execute(async (tx) => {
    const current = await sql<{
      last_message_sequence: string;
      version: string;
      contact_identity_id: string;
    }>`select last_message_sequence::text,version::text,contact_identity_id
      from messaging.conversations where organization_id=${input.visitor.organizationId} and id=${input.conversationId} for update`.execute(
      tx,
    );
    const bounded = String(
      BigInt(input.lastReadSequence) < BigInt(current.rows[0]!.last_message_sequence)
        ? BigInt(input.lastReadSequence)
        : BigInt(current.rows[0]!.last_message_sequence),
    );
    const advanced = await sql<{ sequence: string }>`insert into messaging.conversation_read_cursors(organization_id,conversation_id,reader_type,reader_id,last_read_sequence)
      values(${input.visitor.organizationId},${input.conversationId},'CONTACT_IDENTITY',${current.rows[0]!.contact_identity_id},${bounded}::bigint)
      on conflict(organization_id,conversation_id,reader_type,reader_id) do update set
        last_read_sequence=excluded.last_read_sequence,updated_at=now()
        where messaging.conversation_read_cursors.last_read_sequence<excluded.last_read_sequence
      returning last_read_sequence::text sequence`.execute(
      tx,
    );
    const sequence = advanced.rows[0]?.sequence ?? (await sql<{ sequence: string }>`
      select last_read_sequence::text sequence from messaging.conversation_read_cursors
      where organization_id=${input.visitor.organizationId} and conversation_id=${input.conversationId}
        and reader_type='CONTACT_IDENTITY' and reader_id=${current.rows[0]!.contact_identity_id}`.execute(tx)).rows[0]!.sequence;
    const changed = await sql<{
      id: string;
      sequence: string;
    }>`update messaging.messages set delivery_state='READ',read_at=coalesce(read_at,now()),
      delivered_at=coalesce(delivered_at,now()),updated_at=now()
      where organization_id=${input.visitor.organizationId} and conversation_id=${input.conversationId}
        and direction='OUTBOUND' and sequence<=${sequence}::bigint and delivery_state in ('SENT','DELIVERED')
      returning id,sequence::text`.execute(tx);
    if (advanced.rows.length) await appendRealtimeEvent(tx, {
      organizationId: input.visitor.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: input.conversationId,
      eventType: 'messaging.read_cursor.advanced.v1',
      aggregateId: input.conversationId,
      aggregateVersion: current.rows[0]!.version,
      payload: {
        conversationId: input.conversationId,
        readerScope: 'CONTACT_IDENTITY',
        sequence,
      },
    });
    for (const message of changed.rows)
      await appendRealtimeEvent(tx as unknown as Db, {
        organizationId: input.visitor.organizationId,
        audienceType: 'ORGANIZATION',
        conversationId: input.conversationId,
        eventType: 'messaging.message.delivery_changed.v1',
        aggregateId: message.id,
        aggregateVersion: message.sequence,
        payload: {
          conversationId: input.conversationId,
          messageId: message.id,
          sequence: message.sequence,
          state: 'READ',
        },
      });
    return { lastReadSequence: sequence };
  });
}

const VISITOR_EVENT_TYPES = [
  'messaging.conversation.created.v1',
  'messaging.conversation.status_changed.v1',
  'messaging.message.created.v1',
  'messaging.message.delivery_changed.v1',
  'messaging.read_cursor.advanced.v1',
] as const;

export async function findWebsiteSupportShopper(
  db: Db,
  visitor: VisitorCredentialContext,
): Promise<string | null> {
  const bound = (
    await sql<{ shopper_user_id: string }>`select support.shopper_user_id
    from messaging.conversations conversation join customers.shopper_support_cases support
      on support.organization_id=conversation.organization_id and support.conversation_id=conversation.id
    where conversation.organization_id=${visitor.organizationId}::uuid and conversation.contact_identity_id=${visitor.contactIdentityId}::uuid
      and support.category in ('ACCOUNT_SUPPORT','ORDER_SUPPORT')
    order by support.created_at,support.id limit 1`.execute(db)
  ).rows[0];
  if (bound?.shopper_user_id) return bound.shopper_user_id;
  // Conversations linked through an authenticated storefront login also require the
  // matching active shopper session so shared-device logout or expiry fails closed.
  const linked = (
    await sql<{ user_id: string }>`select ca.user_id
    from customers.customer_identity_links link
    join customers.customer_accounts ca
      on ca.organization_id=link.organization_id and ca.customer_id=link.customer_id and ca.status='ACTIVE'
    where link.organization_id=${visitor.organizationId}::uuid
      and link.contact_identity_id=${visitor.contactIdentityId}::uuid
      and link.provider='WEBSITE' and link.status='LINKED'
      and link.evidence_method='AUTHENTICATED_ACCOUNT'
    limit 1`.execute(db)
  ).rows[0];
  return linked?.user_id ?? null;
}

export async function listVisitorRealtimeEvents(
  db: Db,
  input: { visitor: VisitorCredentialContext; after?: string; limit?: number },
): Promise<readonly MessagingEvent[]> {
  const after = await validateRealtimeCursor(db, input.visitor.organizationId, input.after);
  const result = await sql<{
    event_id: string;
    stream_sequence: string;
    event_type: string;
    conversation_id: string;
    aggregate_id: string;
    aggregate_version: string;
    payload: Record<string, unknown>;
    created_at: Date;
  }>`select e.event_id,e.stream_sequence::text,e.event_type,e.conversation_id,e.aggregate_id,e.aggregate_version::text,e.payload,e.created_at
      from messaging.realtime_events e
      join messaging.conversations c on c.organization_id=e.organization_id and c.id=e.conversation_id
      join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
      where e.organization_id=${input.visitor.organizationId} and e.stream_sequence>${after}::bigint and e.expires_at>now()
        and c.channel_connection_id=${input.visitor.connectionId}
        and ${visitorConversationOwnerSql(input.visitor)}
        and (e.audience_type in ('ORGANIZATION','CONVERSATION') or
          (e.audience_type='VISITOR' and e.audience_id in (${input.visitor.contactIdentityId},${input.visitor.sessionId})))
        and e.event_type in (${sql.join(VISITOR_EVENT_TYPES.map((type) => sql`${type}`))})
      order by e.stream_sequence limit ${Math.min(input.limit ?? 100, 200)}`.execute(db);
  return result.rows.map((row) => ({
    eventId: row.event_id,
    cursor: row.stream_sequence,
    type: row.event_type,
    conversationId: row.conversation_id,
    aggregateId: row.aggregate_id,
    aggregateVersion: row.aggregate_version,
    payload: row.payload,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function updateVisitorContact(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    name?: string;
    email?: string;
    phone?: string;
    emailConsent?: boolean;
    phoneConsent?: boolean;
  },
): Promise<{ updated: true }> {
  const name = input.name?.trim();
  const email = input.email?.trim().toLowerCase();
  const phone = input.phone?.trim();
  if (name && name.length > 160)
    throw new MessagingDomainError('VALIDATION_FAILED', 'Name is too long.');
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Email address is invalid.');
  if (phone && (!/^\+?[0-9]{7,15}$/.test(phone) || phone.length > 16))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Phone number is invalid.');
  await db.transaction().execute(async (tx) => {
    if (name)
      await sql`update messaging.contacts set display_name=${name},updated_at=now(),version=version+1
        where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactId}`.execute(
        tx,
      );
    await sql`update messaging.contact_identities set display_name=coalesce(${name ?? null},display_name),
      profile_metadata=profile_metadata || ${JSON.stringify({ ...(email ? { unverifiedEmail: email, emailConsent: input.emailConsent === true } : {}), ...(phone ? { unverifiedPhone: phone, phoneConsent: input.phoneConsent === true } : {}) })}::jsonb,
      updated_at=now(),last_seen_at=now() where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactIdentityId}`.execute(
      tx,
    );
  });
  return { updated: true };
}

export async function linkVisitorToAuthenticatedUser(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    userId: string;
    digestKey: Buffer;
    preserveExistingOnConflict?: boolean;
  },
): Promise<{ credential: string; session: StorefrontVisitorSessionView; conflict?: boolean }> {
  const account = await sql<{
    id: string;
    customer_id: string;
    display_name: string | null;
  }>`select ca.id,coalesce(a.canonical_customer_id,ca.customer_id) customer_id,cust.display_name
    from customers.customer_accounts ca left join customers.customer_aliases a
      on a.organization_id=ca.organization_id and a.alias_customer_id=ca.customer_id
    join customers.customers cust
      on cust.organization_id=ca.organization_id and cust.id=coalesce(a.canonical_customer_id,ca.customer_id)
    where ca.organization_id=${input.visitor.organizationId} and ca.user_id=${input.userId} and ca.status='ACTIVE' limit 1`.execute(
    db,
  );
  if (!account.rows[0]) return { credential: '', session: sessionView(input.visitor) };
  const customerId = account.rows[0].customer_id;
  const accountId = account.rows[0].id;
  const customerName = account.rows[0].display_name?.trim() || null;
  if (input.visitor.customerId === customerId)
    return { credential: '', session: sessionView(input.visitor) };
  const secret = randomBytes(32).toString('base64url');
  const nextId = crypto.randomUUID();
  const rotated = await db.transaction().execute(async (tx) => {
    const session = await sql<{ status: string }>`select status from messaging.visitor_sessions
      where organization_id=${input.visitor.organizationId} and id=${input.visitor.sessionId}
      for update`.execute(tx);
    if (session.rows[0]?.status !== 'ACTIVE')
      throw new MessagingDomainError('SESSION_EXPIRED', 'Visitor session has expired.');
    const current = await sql<{
      customer_id: string | null;
    }>`select customer_id from messaging.contacts
      where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactId} for update`.execute(
      tx,
    );
    if (current.rows[0]?.customer_id && current.rows[0].customer_id !== customerId) {
      if (input.preserveExistingOnConflict) {
        return { expiresAt: input.visitor.expiresAt, linked: false, conflict: true };
      }
      await sql`update messaging.contacts set link_status='DISPUTED',updated_at=now(),version=version+1
        where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactId}`.execute(
        tx,
      );
    } else if (current.rows[0]?.customer_id !== customerId) {
      await sql`update messaging.contacts
        set customer_id=${customerId},link_status='LINKED',linked_at=now(),linked_by_actor_id=${input.userId},
          display_name=coalesce(display_name,${customerName}),
          updated_at=now(),version=version+1
        where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactId}`.execute(
        tx,
      );
      await sql`update messaging.contact_identities
        set verification_status='MAEVELLE_VERIFIED',
          display_name=coalesce(display_name,${customerName}),
          updated_at=now(),last_seen_at=now()
        where organization_id=${input.visitor.organizationId} and id=${input.visitor.contactIdentityId}`.execute(
        tx,
      );
      await sql`insert into messaging.contact_customer_link_events(organization_id,contact_id,customer_id,action,method,actor_type,actor_id)
        values(${input.visitor.organizationId},${input.visitor.contactId},${customerId},'LINKED','AUTHENTICATED_ACCOUNT','USER',${input.userId})`.execute(
        tx,
      );
      await syncAuthenticatedIdentityLink(tx, {
        organizationId: input.visitor.organizationId,
        connectionId: input.visitor.connectionId,
        contactId: input.visitor.contactId,
        contactIdentityId: input.visitor.contactIdentityId,
        customerId,
        accountId,
        userId: input.userId,
      });
      const convos = await sql<{ id: string; version: string }>`
        select id,version::text from messaging.conversations
        where organization_id=${input.visitor.organizationId} and contact_id=${input.visitor.contactId}
        order by updated_at desc limit 20`.execute(tx);
      for (const convo of convos.rows) {
        await appendRealtimeEvent(tx as unknown as Db, {
          organizationId: input.visitor.organizationId,
          audienceType: 'ORGANIZATION',
          conversationId: convo.id,
          eventType: 'messaging.inbox.invalidated.v1',
          aggregateId: convo.id,
          aggregateVersion: convo.version,
          payload: { conversationId: convo.id, reason: 'CUSTOMER_LINKED', customerId },
        });
      }
    }
    const expiresAt = new Date(Date.now() + SESSION_IDLE_DAYS * 86_400_000);
    const absoluteExpiresAt = new Date(Date.now() + SESSION_ABSOLUTE_DAYS * 86_400_000);
    await sql`insert into messaging.visitor_sessions(id,organization_id,channel_connection_id,contact_identity_id,credential_digest,expires_at,absolute_expires_at)
      values(${nextId},${input.visitor.organizationId},${input.visitor.connectionId},${input.visitor.contactIdentityId},${credentialDigest(input.digestKey, nextId, secret)},${expiresAt},${absoluteExpiresAt})`.execute(
      tx,
    );
    await sql`update messaging.visitor_sessions set status='ROTATED',rotated_to_session_id=${nextId},revoked_at=now(),revocation_reason='AUTHENTICATED_CUSTOMER_LINK'
      where organization_id=${input.visitor.organizationId} and id=${input.visitor.sessionId} and status='ACTIVE'`.execute(
      tx,
    );
    return {
      expiresAt,
      linked: current.rows[0]?.customer_id === customerId || !current.rows[0]?.customer_id,
      conflict: false,
    };
  });
  if (rotated.conflict) {
    return { credential: '', session: sessionView(input.visitor), conflict: true };
  }
  return {
    credential: `${nextId}.${secret}`,
    session: {
      id: nextId,
      status: 'ACTIVE',
      expiresAt: rotated.expiresAt.toISOString(),
      isCustomerLinked: rotated.linked,
    },
  };
}

export async function revokeVisitorSession(
  db: Db,
  visitor: VisitorCredentialContext,
): Promise<void> {
  await sql`update messaging.visitor_sessions set status='REVOKED',revoked_at=now(),revocation_reason='VISITOR_ENDED'
    where organization_id=${visitor.organizationId} and id=${visitor.sessionId} and status='ACTIVE'`.execute(
    db,
  );
}

export async function refreshWebsiteAttachmentUploadStatus(
  db: Db,
  input: { visitor: VisitorCredentialContext; uploadId: string },
) {
  const result = await sql<{
    id: string;
    media_asset_id: string;
    conversation_id: string;
    status: string;
    asset_status: string;
    file_name: string;
    mime_type: (typeof WEBSITE_ATTACHMENT_MIME_TYPES)[number];
    byte_size: string;
    expires_at: Date;
  }>`select u.id,u.media_asset_id,u.conversation_id,u.status,a.status asset_status,u.file_name,u.mime_type,u.byte_size::text,u.expires_at
      from messaging.website_attachment_uploads u join media.media_assets a on a.organization_id=u.organization_id and a.id=u.media_asset_id
      where u.organization_id=${input.visitor.organizationId} and u.id=${input.uploadId}
        and u.contact_identity_id=${input.visitor.contactIdentityId}`.execute(db);
  const row = result.rows[0];
  if (!row) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Upload was not found.');
  const status =
    row.status === 'ATTACHED' || row.status === 'EXPIRED'
      ? row.status
      : row.asset_status === 'READY'
        ? 'AVAILABLE'
        : ['FAILED', 'QUARANTINED', 'TRASHED', 'PURGING'].includes(row.asset_status)
          ? 'REJECTED'
          : row.status === 'PENDING'
            ? 'PENDING'
            : 'PROCESSING';
  if (status !== row.status)
    await sql`update messaging.website_attachment_uploads set status=${status},updated_at=now()
      where organization_id=${input.visitor.organizationId} and id=${input.uploadId}`.execute(db);
  return {
    id: row.id,
    assetId: row.media_asset_id,
    conversationId: row.conversation_id,
    status,
    fileName: row.file_name,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function registerWebsiteAttachmentUpload(
  db: Db,
  input: {
    visitor: VisitorCredentialContext;
    conversationId: string;
    mediaAssetId: string;
    mediaUploadSessionId: string;
    fileName: string;
    mimeType: (typeof WEBSITE_ATTACHMENT_MIME_TYPES)[number];
    byteSize: number;
    sha256: string;
    expiresAt: Date;
  },
): Promise<string> {
  await getVisitorConversation(db, input.visitor, input.conversationId);
  const result = await sql<{ id: string }>`insert into messaging.website_attachment_uploads(
      organization_id,conversation_id,contact_identity_id,media_asset_id,media_upload_session_id,
      file_name,mime_type,byte_size,sha256,expires_at
    ) values (${input.visitor.organizationId},${input.conversationId},${input.visitor.contactIdentityId},
      ${input.mediaAssetId},${input.mediaUploadSessionId},${input.fileName},${input.mimeType},${input.byteSize},${input.sha256},${input.expiresAt})
    returning id`.execute(db);
  return result.rows[0]!.id;
}

export async function getWebsiteAttachmentUploadAuthorization(
  db: Db,
  input: { visitor: VisitorCredentialContext; uploadId: string },
): Promise<
  | {
      id: string;
      mediaUploadSessionId: string;
      expectedSha256: string;
      status: string;
    }
  | undefined
> {
  const result = await sql<{
    id: string;
    media_upload_session_id: string;
    sha256: string;
    status: string;
  }>`select id,media_upload_session_id,sha256,status from messaging.website_attachment_uploads
    where organization_id=${input.visitor.organizationId} and id=${input.uploadId}
      and contact_identity_id=${input.visitor.contactIdentityId}`.execute(db);
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        mediaUploadSessionId: row.media_upload_session_id,
        expectedSha256: row.sha256,
        status: row.status,
      }
    : undefined;
}

export async function markWebsiteAttachmentProcessing(
  db: Db,
  input: { visitor: VisitorCredentialContext; uploadId: string },
): Promise<void> {
  await sql`update messaging.website_attachment_uploads set status='PROCESSING',updated_at=now()
    where organization_id=${input.visitor.organizationId} and id=${input.uploadId}
      and contact_identity_id=${input.visitor.contactIdentityId} and status='PENDING'`.execute(db);
}

export async function authorizeVisitorAttachment(
  db: Db,
  input: { visitor: VisitorCredentialContext; attachmentId: string },
) {
  const result = await sql<{
    asset_id: string;
    original_filename: string;
    provider: string;
    bucket: string;
    object_key: string;
    mime_type: string;
  }>`select a.media_asset_id asset_id,ma.original_filename,r.storage_provider provider,r.bucket_name bucket,
      r.object_key,r.mime_type from messaging.message_attachments a
      join messaging.messages m on m.organization_id=a.organization_id and m.id=a.message_id
      join messaging.conversations c on c.organization_id=m.organization_id and c.id=m.conversation_id
      join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
      join media.media_assets ma on ma.organization_id=a.organization_id and ma.id=a.media_asset_id
      join media.media_renditions r on r.organization_id=ma.organization_id and r.asset_id=ma.id and r.rendition_key='zoom'
      where a.organization_id=${input.visitor.organizationId} and a.id=${input.attachmentId}
        and a.security_status='AVAILABLE' and ma.status='READY'
        and c.channel_connection_id=${input.visitor.connectionId}
        and ${visitorConversationOwnerSql(input.visitor)}
      order by r.created_at desc limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Attachment was not found.');
  return {
    assetId: row.asset_id,
    originalFilename: row.original_filename,
    provider: row.provider,
    bucket: row.bucket,
    objectKey: row.object_key,
    mimeType: row.mime_type,
  };
}

export async function authorizeStaffMessagingAttachment(
  db: Db,
  input: {
    organizationId: string;
    membershipId: string;
    access: 'ALL' | 'ASSIGNED';
    attachmentId: string;
  },
) {
  const target = await sql<{
    conversation_id: string;
  }>`select m.conversation_id from messaging.message_attachments a
    join messaging.messages m on m.organization_id=a.organization_id and m.id=a.message_id
    where a.organization_id=${input.organizationId} and a.id=${input.attachmentId}`.execute(db);
  if (!target.rows[0])
    throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Attachment was not found.');
  await getConversation(db, {
    organizationId: input.organizationId,
    conversationId: target.rows[0]!.conversation_id,
    membershipId: input.membershipId,
    access: input.access,
  });
  const result = await sql<{
    original_filename: string;
    provider: string;
    bucket: string;
    object_key: string;
    mime_type: string;
  }>`select
      coalesce(ma.original_filename, a.filename, 'attachment') original_filename,
      coalesce(r.storage_provider, a.provider_metadata->'storage'->>'provider') provider,
      coalesce(r.bucket_name, a.provider_metadata->'storage'->>'bucket') bucket,
      coalesce(r.object_key, a.provider_metadata->'storage'->>'key') object_key,
      coalesce(r.mime_type, a.mime_type, 'application/octet-stream') mime_type
    from messaging.message_attachments a
    left join media.media_assets ma
      on ma.organization_id=a.organization_id and ma.id=a.media_asset_id
    left join lateral (
      select r2.storage_provider, r2.bucket_name, r2.object_key, r2.mime_type, r2.created_at
      from media.media_renditions r2
      where r2.organization_id=ma.organization_id and r2.asset_id=ma.id and r2.rendition_key='zoom'
      order by r2.created_at desc limit 1
    ) r on true
    where a.organization_id=${input.organizationId} and a.id=${input.attachmentId}
      and a.security_status='AVAILABLE'
      and (
        (a.media_asset_id is not null and ma.status='READY' and r.object_key is not null)
        or (a.media_asset_id is null
          and jsonb_typeof(a.provider_metadata->'storage')='object'
          and length(coalesce(a.provider_metadata->'storage'->>'provider',''))>0
          and length(coalesce(a.provider_metadata->'storage'->>'bucket',''))>0
          and length(coalesce(a.provider_metadata->'storage'->>'key',''))>0)
      )
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Attachment was not found.');
  return {
    originalFilename: row.original_filename,
    provider: row.provider,
    bucket: row.bucket,
    objectKey: row.object_key,
    mimeType: row.mime_type,
  };
}

export async function purgeExpiredWebsiteVisitorResources(db: Db): Promise<number> {
  const result = await sql<{ media_asset_id: string }>`with expired as (
      update messaging.website_attachment_uploads set status='EXPIRED',updated_at=now()
      where status in ('PENDING','PROCESSING','AVAILABLE') and expires_at<=now()
      returning organization_id,media_asset_id
    ), trashed as (
      update media.media_assets a set status='TRASHED',trashed_at=now(),purge_after=now()+interval '1 day',updated_at=now(),version=version+1
      from expired e where a.organization_id=e.organization_id and a.id=e.media_asset_id
        and not exists(select 1 from messaging.message_attachments ma where ma.organization_id=a.organization_id and ma.media_asset_id=a.id)
      returning a.id media_asset_id
    ) select media_asset_id from trashed`.execute(db);
  await sql`update messaging.visitor_sessions set status='EXPIRED'
    where status='ACTIVE' and (expires_at<=now() or absolute_expires_at<=now())`.execute(db);
  await purgeExpiredRateLimitBuckets(db, 500);
  // Close abandoned empty guest conversations after 48h without deleting FK-referenced audit history.
  await sql`with stale as (
      select c.organization_id,c.id from messaging.conversations c
      join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
      where c.channel_kind='WEBSITE' and c.status='NEW' and c.last_message_sequence=0
        and ct.customer_id is null and c.created_at<=now()-interval '48 hours'
        and not exists(
          select 1 from messaging.visitor_sessions s
          where s.organization_id=c.organization_id and s.contact_identity_id=c.contact_identity_id
            and s.status='ACTIVE' and s.last_seen_at>now()-interval '48 hours'
        )
        and not exists(
          select 1 from customers.shopper_support_cases sc
          where sc.organization_id=c.organization_id and sc.conversation_id=c.id
        )
      limit 200
    )
    update messaging.conversations c set status='CLOSED',closed_at=now(),updated_at=now(),version=version+1
    from stale where c.organization_id=stale.organization_id and c.id=stale.id`.execute(db);
  return result.rows.length;
}
