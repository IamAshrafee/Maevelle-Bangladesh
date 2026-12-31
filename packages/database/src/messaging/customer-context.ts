import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import {
  CustomerDomainError,
  getCustomerCrmProfile,
  getCustomerDetail,
  listCustomerIdentityLinks,
  listCustomerOrders,
  listCustomerReturns,
} from '../customers.js';
import {
  createOrResolveCustomerIdentityLink,
  revokeCustomerIdentityLink,
} from '../customers/identities.js';
import { listOrders } from '../orders.js';
import {
  getConversation,
  MessagingDomainError,
  type ConversationAccess,
  type MessagingActorContext,
} from './index.js';

type Db = Kysely<DatabaseSchema>;

function maskedPhone(value: string | null): string | null {
  if (!value) return null;
  return `${'•'.repeat(Math.max(4, value.length - 4))}${value.slice(-4)}`;
}

function maskedEmail(value: string): string {
  const [local = '', domain = ''] = value.split('@');
  return `${local.slice(0, 1) || '•'}•••@${domain || '•••'}`;
}

function extractFacebookReferral(context: Readonly<Record<string, unknown>> | null | undefined) {
  const fb =
    context && typeof context === 'object' && context.facebook && typeof context.facebook === 'object'
      ? (context.facebook as Record<string, unknown>)
      : null;
  const referral =
    fb?.referral && typeof fb.referral === 'object' && !Array.isArray(fb.referral)
      ? (fb.referral as Record<string, unknown>)
      : null;
  if (!referral) return null;
  const ads =
    referral.adsContextData && typeof referral.adsContextData === 'object'
      ? (referral.adsContextData as Record<string, unknown>)
      : null;
  return {
    source: typeof referral.source === 'string' ? referral.source : null,
    providerSource: typeof referral.providerSource === 'string' ? referral.providerSource : null,
    adId: typeof referral.adId === 'string' ? referral.adId : null,
    ref: typeof referral.ref === 'string' ? referral.ref : null,
    adTitle: typeof ads?.ad_title === 'string' ? ads.ad_title : null,
    productId: typeof ads?.product_id === 'string' ? ads.product_id : null,
    occurredAt: typeof referral.occurredAt === 'string' ? referral.occurredAt : null,
  };
}

export async function getConversationCustomerContext(
  db: Db,
  input: { actor: MessagingActorContext; access: ConversationAccess; conversationId: string },
) {
  const conversation = await getConversation(db, {
    organizationId: input.actor.organizationId,
    membershipId: input.actor.membershipId,
    access: input.access,
    conversationId: input.conversationId,
  });
  const canViewSensitive = input.actor.capabilities.includes('customers.sensitive.view');
  const unverifiedContact = await getUnverifiedContactClaims(
    db,
    input.actor.organizationId,
    conversation.id,
    canViewSensitive,
  );
  if (!conversation.contact.customerId) {
    const possibleCustomerMatch = await findPossibleGuestCustomerMatch(
      db,
      input.actor.organizationId,
      conversation.id,
    );
    return {
      conversationId: conversation.id,
      linkStatus: 'UNLINKED' as const,
      customer: null,
      unverifiedContact,
      possibleCustomerMatch,
      liveCart: null,
      buyerSignal: null,
      previousConversations: [],
      orders: [],
      commerceOrders: {
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      },
      returns: [],
      crmProfile: null,
      linkedIdentities: [],
      facebookReferral: extractFacebookReferral(conversation.providerContext),
      productContext: await getProductContext(db, input.actor.organizationId, conversation.id),
    };
  }
  const [
    customer,
    orders,
    commerceOrders,
    returns,
    productContext,
    crmProfile,
    identities,
    previousConversations,
    liveCart,
  ] = await Promise.all([
    getCustomerDetail(db, input.actor.organizationId, conversation.contact.customerId),
    listCustomerOrders(db, input.actor.organizationId, conversation.contact.customerId, 20),
    listOrders(db, input.actor.organizationId, {
      customerId: conversation.contact.customerId,
      page: 1,
      pageSize: 20,
    }),
    listCustomerReturns(db, input.actor.organizationId, conversation.contact.customerId, 10),
    getProductContext(db, input.actor.organizationId, conversation.id),
    getCustomerCrmProfile(db, input.actor.organizationId, conversation.contact.customerId),
    listCustomerIdentityLinks(db, {
      organizationId: input.actor.organizationId,
      customerId: conversation.contact.customerId,
      status: 'LINKED',
      limit: 20,
    }),
    getPreviousCustomerConversations(
      db,
      input.actor.organizationId,
      conversation.contact.customerId,
      conversation.id,
    ),
    getLiveCustomerCartSummary(db, input.actor.organizationId, conversation.contact.customerId),
  ]);
  const totalOrders = customer.commerceMetrics.totalOrders;
  const openReturns = returns.filter((item) => !['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED'].includes(item.status)).length;
  const buyerSignal = {
    tier: totalOrders >= 5 ? ('VIP' as const) : totalOrders >= 2 ? ('REPEAT' as const) : ('NEW' as const),
    totalOrders,
    openReturns,
  };
  return {
    conversationId: conversation.id,
    linkStatus: 'LINKED' as const,
    unverifiedContact,
    possibleCustomerMatch: null,
    liveCart,
    buyerSignal,
    previousConversations,
    customer: canViewSensitive
      ? customer
      : {
          ...customer,
          primaryEmail: customer.primaryEmail ? maskedEmail(customer.primaryEmail) : null,
          primaryPhone: maskedPhone(customer.primaryPhone ?? null),
          ...(customer.account?.user
            ? {
                account: {
                  ...customer.account,
                  user: {
                    ...customer.account.user,
                    email: maskedEmail(customer.account.user.email),
                  },
                },
              }
            : {}),
          phones: customer.phones.map((phone) => ({
            ...phone,
            phone: maskedPhone(phone.phone) ?? '',
          })),
          emails: customer.emails.map((email) => ({ ...email, email: maskedEmail(email.email) })),
          addresses: customer.addresses.map((address) => ({
            ...address,
            phone: maskedPhone(address.phone),
          })),
        },
    orders,
    commerceOrders,
    returns,
    crmProfile,
    linkedIdentities: identities.items,
    facebookReferral: extractFacebookReferral(conversation.providerContext),
    productContext,
  };
}

async function getUnverifiedContactClaims(
  db: Db,
  organizationId: string,
  conversationId: string,
  canViewSensitive: boolean,
) {
  const result = await sql<{
    display_name: string | null;
    profile_metadata: Record<string, unknown>;
  }>`select ci.display_name,ci.profile_metadata
    from messaging.conversations c
    join messaging.contact_identities ci on ci.organization_id=c.organization_id and ci.id=c.contact_identity_id
    where c.organization_id=${organizationId} and c.id=${conversationId}
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) return null;
  const meta = row.profile_metadata ?? {};
  const rawEmail = typeof meta.unverifiedEmail === 'string' ? meta.unverifiedEmail : null;
  const rawPhone = typeof meta.unverifiedPhone === 'string' ? meta.unverifiedPhone : null;
  if (!rawEmail && !rawPhone) return null;
  return {
    name: row.display_name,
    email: rawEmail ? (canViewSensitive ? rawEmail : maskedEmail(rawEmail)) : null,
    phone: rawPhone ? (canViewSensitive ? rawPhone : maskedPhone(rawPhone)) : null,
    emailConsent: meta.emailConsent === true,
    phoneConsent: meta.phoneConsent === true,
  };
}

async function getPreviousCustomerConversations(
  db: Db,
  organizationId: string,
  customerId: string,
  excludeConversationId: string,
) {
  const result = await sql<{
    id: string;
    status: string;
    channel_kind: string;
    preview: string | null;
    last_message_at: Date | null;
    created_at: Date;
  }>`select c.id,c.status,c.channel_kind,left(lm.text_body,100) preview,c.last_message_at,c.created_at
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    left join messaging.messages lm on lm.organization_id=c.organization_id and lm.id=c.last_message_id
    where c.organization_id=${organizationId} and ct.customer_id=${customerId}
      and c.id<>${excludeConversationId}
      and (c.channel_kind<>'WEBSITE' or c.last_message_sequence>0)
    order by coalesce(c.last_message_at,c.created_at) desc,c.id desc
    limit 10`.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    status: row.status,
    channelKind: row.channel_kind,
    preview: row.preview,
    lastMessageAt: row.last_message_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  }));
}

async function getLiveCustomerCartSummary(
  db: Db,
  organizationId: string,
  customerId: string,
) {
  const result = await sql<{
    currency_code: string;
    item_count: string;
    estimated_total: string;
  }>`select cart.currency_code,
      coalesce(sum(line.quantity),0)::int::text item_count,
      coalesce(sum(line.quantity * coalesce(price.amount,line.last_seen_unit_price,0)),0)::numeric(20,2)::text estimated_total
    from cart.carts cart
    join cart.cart_lines line on line.organization_id=cart.organization_id and line.cart_id=cart.id
    left join lateral (
      select pd.amount from pricing.price_definitions pd
      where pd.organization_id=cart.organization_id and pd.variant_id=line.variant_id
        and pd.currency_code=cart.currency_code and pd.status='ACTIVE'
        and pd.effective_from<=now() and (pd.effective_to is null or pd.effective_to>now())
      order by pd.effective_from desc limit 1
    ) price on true
    where cart.organization_id=${organizationId} and cart.customer_id=${customerId}::uuid
      and cart.status='ACTIVE' and cart.expires_at>now()
    group by cart.id,cart.currency_code
    order by cart.updated_at desc limit 1`.execute(db);
  const row = result.rows[0];
  if (!row || Number(row.item_count) <= 0) return null;
  return {
    itemCount: Number(row.item_count),
    estimatedTotal: row.estimated_total,
    currency: row.currency_code,
  };
}

/**
 * Read-only hint for agents when an unlinked guest submits an email or phone
 * that matches an existing verified customer. Never auto-links or exposes PII.
 */
async function findPossibleGuestCustomerMatch(
  db: Db,
  organizationId: string,
  conversationId: string,
) {
  const claims = await sql<{ profile_metadata: Record<string, unknown> }>`
    select ci.profile_metadata from messaging.conversations c
    join messaging.contact_identities ci on ci.organization_id=c.organization_id and ci.id=c.contact_identity_id
    where c.organization_id=${organizationId} and c.id=${conversationId} limit 1`.execute(db);
  const meta = claims.rows[0]?.profile_metadata ?? {};
  const email =
    typeof meta.unverifiedEmail === 'string' ? meta.unverifiedEmail.trim().toLowerCase() : null;
  const phone = typeof meta.unverifiedPhone === 'string' ? meta.unverifiedPhone.trim() : null;
  if (!email && !phone) return null;

  if (email) {
    const match = await sql<{ id: string; customer_number: string; display_name: string }>`
      select cust.id,cust.customer_number,cust.display_name
      from customers.customer_emails ce
      join customers.customers cust on cust.organization_id=ce.organization_id and cust.id=ce.customer_id
      where ce.organization_id=${organizationId} and ce.normalized_value=${email}
        and ce.verification_status='VERIFIED' and cust.status='ACTIVE'
      limit 1`.execute(db);
    if (match.rows[0]) {
      return {
        id: match.rows[0].id,
        customerNumber: match.rows[0].customer_number,
        displayName: match.rows[0].display_name,
        matchedBy: 'EMAIL' as const,
      };
    }
  }
  if (phone) {
    const match = await sql<{ id: string; customer_number: string; display_name: string }>`
      select cust.id,cust.customer_number,cust.display_name
      from customers.customer_phones cp
      join customers.customers cust on cust.organization_id=cp.organization_id and cust.id=cp.customer_id
      where cp.organization_id=${organizationId} and cp.normalized_value=${phone}
        and cp.verification_status='VERIFIED' and cust.status='ACTIVE'
      limit 1`.execute(db);
    if (match.rows[0]) {
      return {
        id: match.rows[0].id,
        customerNumber: match.rows[0].customer_number,
        displayName: match.rows[0].display_name,
        matchedBy: 'PHONE' as const,
      };
    }
  }
  return null;
}

async function getProductContext(db: Db, organizationId: string, conversationId: string) {
  const result = await sql<{
    context_type: string;
    url_path: string;
    product_id: string | null;
    variant_id: string | null;
    product_title: string | null;
    created_at: Date;
  }>`select context_type,url_path,product_id,variant_id,product_title,created_at
    from messaging.conversation_context_events where organization_id=${organizationId} and conversation_id=${conversationId}
    order by created_at desc,id desc limit 10`.execute(db);
  return result.rows.map((row) => ({
    pageType: row.context_type,
    path: row.url_path,
    productId: row.product_id,
    variantId: row.variant_id,
    productTitle: row.product_title,
    capturedAt: row.created_at.toISOString(),
  }));
}

export async function linkMessagingContactToCustomer(
  db: Db,
  input: {
    actor: MessagingActorContext;
    contactId: string;
    customerId: string;
    method: 'VERIFIED_EMAIL' | 'VERIFIED_PHONE' | 'STAFF_REVIEW';
    evidenceReference?: string;
    reason: string;
  },
) {
  const identity = await sql<{ id: string }>`select id from messaging.contact_identities
    where organization_id=${input.actor.organizationId} and contact_id=${input.contactId}
    order by last_seen_at desc,id limit 1`.execute(db);
  if (!identity.rows[0])
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Messaging contact identity was not found.',
    );
  try {
    await createOrResolveCustomerIdentityLink(db, {
      organizationId: input.actor.organizationId,
      actorId: input.actor.actorId,
      customerId: input.customerId,
      contactIdentityId: identity.rows[0].id,
      targetStatus: 'LINKED',
      assurance: input.method === 'STAFF_REVIEW' ? 'LOW' : 'HIGH',
      evidenceMethod: input.method,
      ...(input.evidenceReference ? { evidenceReference: input.evidenceReference } : {}),
      evidenceSummary:
        input.method === 'STAFF_REVIEW'
          ? 'Authorized staff linked this scoped channel identity after reviewing the available evidence.'
          : `The customer relationship was supported by ${input.method.toLowerCase().replaceAll('_', ' ')} evidence.`,
      reason: input.reason,
    });
    return {
      contactId: input.contactId,
      customerId: input.customerId,
      linkStatus: 'LINKED' as const,
    };
  } catch (error) {
    if (error instanceof CustomerDomainError)
      throw new MessagingDomainError(
        error.code === 'NOT_FOUND' ? 'CONVERSATION_NOT_FOUND' : 'VALIDATION_FAILED',
        error.message,
      );
    throw error;
  }
}

export async function unlinkMessagingContactFromCustomer(
  db: Db,
  input: { actor: MessagingActorContext; contactId: string; reason: string },
) {
  const link = await sql<{
    id: string;
    version: string;
  }>`select id,version::text from customers.customer_identity_links
    where organization_id=${input.actor.organizationId} and contact_id=${input.contactId} and status='LINKED'
    order by updated_at desc,id limit 1`.execute(db);
  if (!link.rows[0])
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Active customer identity link was not found.',
    );
  try {
    await revokeCustomerIdentityLink(db, {
      organizationId: input.actor.organizationId,
      actorId: input.actor.actorId,
      linkId: link.rows[0].id,
      expectedVersion: Number(link.rows[0].version),
      reason: input.reason,
    });
    return {
      contactId: input.contactId,
      customerId: null,
      linkStatus: 'UNLINKED_BY_POLICY' as const,
    };
  } catch (error) {
    if (error instanceof CustomerDomainError)
      throw new MessagingDomainError(
        error.code === 'NOT_FOUND' ? 'CONVERSATION_NOT_FOUND' : 'VALIDATION_FAILED',
        error.message,
      );
    throw error;
  }
}

export async function searchMessagingContacts(
  db: Db,
  input: { organizationId: string; query: string; limit?: number },
) {
  const query = input.query.trim();
  if (query.length < 2)
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Search query must contain at least two characters.',
    );
  const limit = Math.min(Math.max(input.limit ?? 30, 1), 100);
  const result = await sql<{
    id: string;
    display_name: string | null;
    customer_id: string | null;
    link_status: string;
    channel_kind: string;
    username: string | null;
    identity_name: string | null;
    last_seen_at: Date;
  }>`select contact.id,contact.display_name,contact.customer_id,contact.link_status,identity.channel_kind,identity.username,identity.display_name identity_name,identity.last_seen_at
    from messaging.contacts contact join messaging.contact_identities identity on identity.organization_id=contact.organization_id and identity.contact_id=contact.id
    where contact.organization_id=${input.organizationId} and (contact.id::text=${query} or contact.display_name ilike ${`%${query}%`} or identity.display_name ilike ${`%${query}%`} or identity.username ilike ${`%${query}%`}
      or exists(select 1 from customers.customer_phones phone where phone.organization_id=contact.organization_id and phone.customer_id=contact.customer_id and phone.verification_status='VERIFIED' and (phone.normalized_value=${query} or phone.raw_value ilike ${`%${query}%`}))
      or exists(select 1 from customers.customer_emails email where email.organization_id=contact.organization_id and email.customer_id=contact.customer_id and email.verification_status='VERIFIED' and email.normalized_value ilike ${`%${query.toLowerCase()}%`}))
    order by identity.last_seen_at desc,contact.id limit ${limit}`.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    displayName: row.display_name,
    customerId: row.customer_id,
    linkStatus: row.link_status,
    identity: {
      channelKind: row.channel_kind,
      displayName: row.identity_name,
      username: row.username,
      lastSeenAt: row.last_seen_at.toISOString(),
    },
  }));
}
