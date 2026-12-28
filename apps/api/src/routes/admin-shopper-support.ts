import { Type } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import {
  shopperSupportCategories,
  shopperSupportStatuses,
  type AdminShopperDetail,
  type AdminShopperSecurity,
  type ShopperSecurityEmail,
} from '@maevelle/contracts';
import { sql, type DatabaseClient } from '@maevelle/database';
import {
  createShopperSupportCase,
  decideShopperAssociation,
  listShopperSupportCases,
  updateShopperSupportCase,
} from '@maevelle/database/shopper';
import { shopperAuthStorageOptions, type ShopperAuthEmailSender } from '../auth/shopper-auth.js';
import { shopperEmailReady } from '../auth/shopper-email.js';
import { readShopperSessions, shopperDeviceLabel } from '../auth/shopper-security-sessions.js';
import type { MaevelleAuth } from '../auth/auth.js';
import { maskCustomerEmail, maskCustomerPhone } from './customer-contact-visibility.js';
import { customerRouteContext, sendCustomerError } from './customers.js';

export const shopperSecurityView = 'customers.shopper.security.view';
export const shopperAccessManage = 'customers.shopper.access.manage';
const shopperRecoveryReview = 'customers.shopper.recovery.review';
const forbidden = {
  error: { code: 'FORBIDDEN', message: 'You do not have access to shopper support.' },
};
const notFound = {
  error: { code: 'NOT_FOUND', message: 'The customer or shopper account was not found.' },
};
const uuid = Type.String({ format: 'uuid' });
const shopperParams = Type.Object({ id: uuid });
const optionalUuid = Type.Optional(Type.Union([uuid, Type.Null()]));
const fields = {
  assignedMembershipId: optionalUuid,
  conversationId: optionalUuid,
  dueAt: Type.Optional(Type.Union([Type.String({ format: 'date-time' }), Type.Null()])),
};
const pageQuery = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
});
const detailSelect = sql`shopper.id::text, shopper.name, shopper.email,
  case when shopper.status<>'ACTIVE' then 'SUSPENDED' when shopper.email_verified then 'VERIFIED' else 'PENDING_VERIFICATION' end status,
  shopper.version::text,shopper.created_at::text as "createdAt", shopper.shopper_verified_at::text as "verifiedAt",
  account.customer_id::text as "customerId",shopper.shopper_session_version as generation,
  account.status "associationStatus",
  shopper.shopper_last_sign_in_at::text as "lastSignInAt",account.shopper_contact_mobile mobile,
  pending.new_email "pendingAddress",pending.expires_at::text "pendingExpiry"`;
type DetailRow = AdminShopperSecurity & {
  generation: number;
  associationStatus: AdminShopperDetail['associationStatus'];
  lastSignInAt: string | null;
  mobile: string | null;
  pendingAddress: string | null;
  pendingExpiry: string | null;
};

export function registerAdminShopperSupport(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: MaevelleAuth,
  config: RuntimeConfig,
  testSender?: ShopperAuthEmailSender,
) {
  const storage = shopperAuthStorageOptions(config, database);
  async function detail(
    organizationId: string,
    id: string,
    byCustomer: boolean,
    sensitive: boolean,
  ): Promise<AdminShopperDetail> {
    const row = (
      await sql<DetailRow>`select ${detailSelect}
      from iam.users shopper left join customers.customer_accounts account
        on account.organization_id=shopper.shopper_organization_id and account.user_id=shopper.id
      left join iam.shopper_email_changes pending on pending.organization_id=shopper.shopper_organization_id
        and pending.user_id=shopper.id and pending.closed_at is null and pending.expires_at>now()
        and pending.session_version=shopper.shopper_session_version
      where shopper.auth_realm='SHOPPER' and shopper.shopper_organization_id=${organizationId}::uuid
        and ${byCustomer ? sql`account.customer_id=${id}::uuid` : sql`shopper.id=${id}::uuid`}`.execute(
        database.db,
      )
    ).rows[0];
    const emailReady =
      Boolean(testSender) ||
      (await shopperEmailReady(config, database, organizationId).catch(() => false));
    if (!row)
      return {
        account: null,
        associationStatus: null,
        lastSignInAt: null,
        mobile: null,
        pendingEmail: null,
        sessions: [],
        emailReady,
      };
    const known =
      row.status === 'VERIFIED'
        ? await readShopperSessions(storage, {
            userId: row.id,
            sessionVersion: row.generation,
          }).catch(() => null)
        : [];
    return {
      account: {
        id: row.id,
        name: row.name,
        email: sensitive ? row.email : (maskCustomerEmail(row.email) ?? ''),
        status: row.status,
        version: row.version,
        createdAt: row.createdAt,
        verifiedAt: row.verifiedAt,
        customerId: row.customerId,
      },
      associationStatus: row.associationStatus,
      lastSignInAt: row.lastSignInAt,
      mobile: sensitive ? row.mobile : maskCustomerPhone(row.mobile),
      pendingEmail:
        row.pendingAddress && row.pendingExpiry
          ? {
              address: sensitive
                ? row.pendingAddress
                : (maskCustomerEmail(row.pendingAddress) ?? ''),
              expiresAt: row.pendingExpiry,
            }
          : null,
      sessions:
        known?.map(({ session }) => ({
          id: session.id,
          label: shopperDeviceLabel(session.userAgent),
          lastActiveAt: session.updatedAt ?? null,
          expiresAt: session.expiresAt,
        })) ?? null,
      emailReady,
    };
  }
  for (const byCustomer of [true, false]) {
    const path = byCustomer
      ? '/admin/customers/:id/shopper-account'
      : '/admin/shopper-accounts/:id';
    app.get(path, { schema: { params: shopperParams } }, async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, shopperSecurityView);
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      reply.header('cache-control', 'private, no-store');
      if (
        byCustomer &&
        !(
          await sql`select 1 from customers.customers where organization_id=${actor.organizationId}::uuid
        and id=${id}::uuid`.execute(database.db)
        ).rows.length
      )
        return reply.code(404).send(notFound);
      const data = await detail(
        actor.organizationId,
        id,
        byCustomer,
        actor.capabilities.includes('customers.sensitive.view'),
      );
      if (!byCustomer && !data.account) return reply.code(404).send(notFound);
      return { data };
    });
  }
  app.get(
    '/admin/shopper-accounts/:id/security-emails',
    { schema: { params: shopperParams, querystring: pageQuery } },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, shopperSecurityView);
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const { page = 1 } = request.query as { page?: number };
      const result =
        await sql<ShopperSecurityEmail>`select n.id::text,n.notification_type type,n.intended_recipient recipient,
      n.status,n.failure_code "failureCode",n.created_at::text "createdAt"
      from notifications.notifications n where organization_id=${actor.organizationId}::uuid
      and channel='EMAIL' and source_domain='shopper_auth' and source_id=${id}::uuid
      order by created_at desc,id desc limit 21 offset ${(page - 1) * 20}`.execute(database.db);
      reply.header('cache-control', 'private, no-store');
      const sensitive = actor.capabilities.includes('customers.sensitive.view');
      return {
        data: {
          items: result.rows
            .slice(0, 20)
            .map((item) =>
              sensitive ? item : { ...item, recipient: maskCustomerEmail(item.recipient) },
            ),
          hasMore: result.rows.length > 20,
        },
      };
    },
  );

  app.get(
    '/admin/shopper-accounts/:id/support-cases',
    { schema: { params: shopperParams, querystring: pageQuery } },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, 'customers.relationship.manage');
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const { page = 1 } = request.query as { page?: number };
      reply.header('cache-control', 'private, no-store');
      const cases = await listShopperSupportCases(database.db, actor.organizationId, id, page);
      const canReadConversations = actor.capabilities.includes('messaging.inbox.view_all');
      return {
        data: {
          ...cases,
          items: cases.items.map((item) =>
            canReadConversations ? item : { ...item, conversationId: null },
          ),
        },
      };
    },
  );

  app.get(
    '/admin/shopper-accounts/:id/conversations',
    { schema: { params: shopperParams } },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, 'customers.relationship.manage');
      if (!actor?.capabilities.includes('messaging.inbox.view_all'))
        return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const result = await sql<{ id: string; name: string }>`select conversation.id::text,
      conversation.channel_kind || ' · ' || conversation.status || ' · ' || to_char(conversation.created_at at time zone 'Asia/Dhaka','DD Mon YYYY HH24:MI') name
      from messaging.conversations conversation
      join messaging.contacts contact on contact.organization_id=conversation.organization_id and contact.id=conversation.contact_id
      join customers.customer_accounts account on account.organization_id=contact.organization_id and account.customer_id=contact.customer_id
      where account.organization_id=${actor.organizationId}::uuid and account.user_id=${id}::uuid and account.status='ACTIVE'
      order by conversation.created_at desc,conversation.id desc limit 50`.execute(database.db);
      reply.header('cache-control', 'private, no-store');
      return { data: result.rows };
    },
  );

  app.get('/admin/shopper-support/assignees', async (request, reply) => {
    const actor = await customerRouteContext(database, auth, request.headers, 'customers.relationship.manage');
    if (!actor) return reply.code(403).send(forbidden);
    reply.header('cache-control', 'private, no-store');
    const result = await sql<{
      id: string;
      name: string;
    }>`select membership.id::text,coalesce(membership.display_name, operator.name) name
      from iam.organization_memberships membership join iam.users operator on operator.id=membership.user_id
      where membership.organization_id=${actor.organizationId}::uuid and membership.status='ACTIVE' and
        (membership.membership_type='OWNER' or exists(select 1 from iam.membership_capability_grants grant_row
        where grant_row.membership_id=membership.id and grant_row.capability_code='customers.relationship.manage'))
      order by name,id limit 100`.execute(database.db);
    return { data: result.rows };
  });

  app.post(
    '/admin/shopper-accounts/:id/support-cases',
    {
      schema: {
        params: shopperParams,
        body: Type.Object(
          {
            requestId: uuid,
            category: Type.Union(shopperSupportCategories.map((value) => Type.Literal(value))),
            reason: Type.String({ minLength: 3, maxLength: 500 }),
            ...fields,
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, 'customers.relationship.manage');
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const input = request.body as Parameters<typeof createShopperSupportCase>[3];
      if (input.conversationId && !actor.capabilities.includes('messaging.inbox.view_all'))
        return reply.code(403).send(forbidden);
      try {
        return { data: await createShopperSupportCase(database.db, actor, id, input) };
      } catch (error) {
        return sendCustomerError(reply, error);
      }
    },
  );
  app.post(
    '/admin/shopper-accounts/:id/support-cases/:caseId/association-decision',
    {
      schema: {
        params: Type.Object({ id: uuid, caseId: uuid }),
        body: Type.Object(
          {
            version: Type.String({ pattern: '^[1-9][0-9]{0,18}$' }),
            decision: Type.Union([Type.Literal('UNLINK'), Type.Literal('RESTORE_PREVIOUS_LINK')]),
            reason: Type.String({ minLength: 3, maxLength: 500 }),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, shopperRecoveryReview);
      if (!actor?.capabilities.includes(shopperAccessManage))
        return reply.code(403).send(forbidden);
      const { id, caseId } = request.params as { id: string; caseId: string };
      const input = request.body as Pick<
        Parameters<typeof decideShopperAssociation>[1],
        'decision' | 'version' | 'reason'
      >;
      try {
        return {
          data: await decideShopperAssociation(database.db, {
            ...input,
            organizationId: actor.organizationId,
            actorId: actor.actorId,
            shopperId: id,
            caseId,
          }),
        };
      } catch (error) {
        return sendCustomerError(reply, error);
      }
    },
  );

  app.patch(
    '/admin/shopper-accounts/:id/support-cases/:caseId',
    {
      schema: {
        params: Type.Object({ id: uuid, caseId: uuid }),
        body: Type.Object(
          {
            version: Type.String({ pattern: '^[1-9][0-9]{0,18}$' }),
            status: Type.Union(shopperSupportStatuses.map((value) => Type.Literal(value))),
            resolution: Type.Optional(
              Type.Union([Type.String({ minLength: 3, maxLength: 500 }), Type.Null()]),
            ),
            ...fields,
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, 'customers.relationship.manage');
      if (!actor) return reply.code(403).send(forbidden);
      const { id, caseId } = request.params as { id: string; caseId: string };
      const input = request.body as Parameters<typeof updateShopperSupportCase>[4];
      if (
        input.conversationId !== undefined &&
        !actor.capabilities.includes('messaging.inbox.view_all')
      )
        return reply.code(403).send(forbidden);
      try {
        return {
          data: await updateShopperSupportCase(
            database.db,
            actor,
            id,
            caseId,
            input,
            actor.capabilities.includes(shopperRecoveryReview),
          ),
        };
      } catch (error) {
        return sendCustomerError(reply, error);
      }
    },
  );
}
