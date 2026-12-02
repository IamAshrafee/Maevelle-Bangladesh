import { createHmac } from 'node:crypto';
import { Type } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import type {
  ShopperAccountAdminAction,
  ShopperAccountAdminEvent,
  ShopperAccountAdminPage,
} from '@maevelle/contracts';
import { sql, type DatabaseClient } from '@maevelle/database';
import { appendAuditEvent, incrementAuthStorageValue } from '@maevelle/database/platform';
import type { MaevelleAuth } from '../auth/auth.js';
import { createShopperAuth, type ShopperAuthEmailSender } from '../auth/shopper-auth.js';
import { createShopperAuthEmailSender, shopperEmailReady } from '../auth/shopper-email.js';
import { customerRouteContext } from './customers.js';

const state = Type.Union([
  Type.Literal('PENDING_VERIFICATION'),
  Type.Literal('VERIFIED'),
  Type.Literal('SUSPENDED'),
]);
const actions = Type.Union([
  Type.Literal('SUSPEND'),
  Type.Literal('RESTORE'),
  Type.Literal('REVOKE_SESSIONS'),
  Type.Literal('SEND_VERIFICATION'),
  Type.Literal('SEND_RESET'),
]);
const forbidden = {
  error: { code: 'FORBIDDEN', message: 'You do not have access to shopper accounts.' },
};
const notFound = { error: { code: 'NOT_FOUND', message: 'Shopper account was not found.' } };

export function registerAdminShopperAccounts(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: MaevelleAuth,
  config: RuntimeConfig,
  testSender?: ShopperAuthEmailSender,
) {
  app.get(
    '/admin/shopper-accounts',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
          status: Type.Optional(state),
          search: Type.Optional(Type.String({ maxLength: 254 })),
        }),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(database, auth, request.headers, 'customers.view');
      if (!actor) return reply.code(403).send(forbidden);
      const {
        page = 1,
        status,
        search,
      } = request.query as {
        page?: number;
        status?: ShopperAccountAdminPage['items'][number]['status'];
        search?: string;
      };
      const query = search?.trim() || null;
      const filters = sql`shopper.auth_realm='SHOPPER' and shopper.shopper_organization_id=${actor.organizationId}::uuid
      and (${query}::text is null or strpos(lower(shopper.email),lower(${query}))>0
        or strpos(lower(shopper.name),lower(${query}))>0)
      and (${status ?? null}::text is null or ${status ?? null}=
        case when shopper.status<>'ACTIVE' then 'SUSPENDED'
          when shopper.email_verified then 'VERIFIED' else 'PENDING_VERIFICATION' end)`;
      const [list, count] = await Promise.all([
        sql<ShopperAccountAdminPage['items'][number]>`
        select shopper.id::text,shopper.name,shopper.email,
          case when shopper.status<>'ACTIVE' then 'SUSPENDED'
            when shopper.email_verified then 'VERIFIED' else 'PENDING_VERIFICATION' end as status,
          shopper.version::text,shopper.created_at::text as "createdAt",
          shopper.shopper_verified_at::text as "verifiedAt",account.customer_id::text as "customerId"
        from iam.users shopper
        left join customers.customer_accounts account on account.organization_id=shopper.shopper_organization_id
          and account.user_id=shopper.id and account.status='ACTIVE'
        where ${filters}
        order by shopper.created_at desc,shopper.id desc limit 25 offset ${(page - 1) * 25}
      `.execute(database.db),
        sql<{
          total: string;
        }>`select count(*)::text total from iam.users shopper where ${filters}`.execute(
          database.db,
        ),
      ]);
      reply.header('cache-control', 'private, no-store');
      return {
        data: {
          items: list.rows,
          page,
          pageSize: 25,
          totalItems: Number(count.rows[0]?.total ?? 0),
        },
      };
    },
  );

  app.get(
    '/admin/shopper-accounts/:id/activity',
    { schema: { params: Type.Object({ id: Type.String({ format: 'uuid' }) }) } },
    async (request, reply) => {
      const actor = await customerRouteContext(
        database,
        auth,
        request.headers,
        'customers.identity.manage',
      );
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const account = await sql`select 1 from iam.shopper_login_users
        where id=${id}::uuid and shopper_organization_id=${actor.organizationId}::uuid`.execute(
        database.db,
      );
      if (!account.rows.length) return reply.code(404).send(notFound);
      const result = await sql<ShopperAccountAdminEvent>`
        select event.event_id::text as id,upper(replace(event.action,'shopper.account.','')) as action,
          case when event.metadata->>'source'='SHOPPER' then 'Shopper' else operator.name end as "actorName",event.reason,event.created_at::text as "createdAt"
        from audit.audit_events event left join iam.users operator on operator.id=event.actor_id
        where event.organization_id=${actor.organizationId}::uuid and event.target_type='shopper.account'
          and event.target_id=${id}::uuid
        order by event.created_at desc,event.id desc limit 10`.execute(database.db);
      reply.header('cache-control', 'private, no-store');
      return { data: result.rows };
    },
  );

  app.post(
    '/admin/shopper-accounts/:id/actions',
    {
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          action: actions,
          version: Type.String({ pattern: '^[0-9]{1,18}$' }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(
        database,
        auth,
        request.headers,
        'customers.identity.manage',
      );
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const { action, version, reason } = request.body as {
        action: ShopperAccountAdminAction;
        version: string;
        reason: string;
      };
      if (reason.trim().length < 3)
        return reply
          .code(400)
          .send({ error: { code: 'INVALID_REASON', message: 'Enter a reason for this action.' } });
      const send = action === 'SEND_RESET' || action === 'SEND_VERIFICATION';
      const audit = {
        organizationId: actor.organizationId,
        actorType: 'USER' as const,
        actorId: actor.actorId,
        action: `shopper.account.${action.toLowerCase()}`,
        targetType: 'shopper.account',
        targetId: id,
        reason: reason.trim(),
      };
      const result = await database.db.transaction().execute(async (tx) => {
        const shopper = (
          await sql<{ status: string; email: string; verified: boolean; version: string }>`
        select status,email,email_verified as verified,version::text from iam.users
        where id=${id}::uuid and auth_realm='SHOPPER' and shopper_organization_id=${actor.organizationId}::uuid
        for update`.execute(tx)
        ).rows[0];
        if (!shopper) return { status: 404, error: notFound.error };
        if (
          shopper.version !== version ||
          (action === 'RESTORE' && shopper.status !== 'DISABLED') ||
          (action === 'SUSPEND' && shopper.status !== 'ACTIVE') ||
          (send && (shopper.status !== 'ACTIVE' || shopper.verified !== (action === 'SEND_RESET')))
        )
          return {
            status: 409,
            error: {
              code: 'CONFLICT',
              message: 'The shopper account changed. Refresh and try again.',
            },
          };
        if (send) return { status: 200, email: shopper.email };

        await sql`update iam.users set status=${action === 'SUSPEND' ? 'DISABLED' : action === 'RESTORE' ? 'ACTIVE' : shopper.status},
          shopper_session_version=shopper_session_version+1,updated_at=now(),version=version+1
        where id=${id}::uuid`.execute(tx);
        if (action === 'SUSPEND')
          await sql`delete from iam.shopper_auth_verifications where value=${id}`.execute(tx);
        if (action === 'SUSPEND' || action === 'REVOKE_SESSIONS')
          await sql`update iam.shopper_email_changes set closed_at=clock_timestamp()
            where organization_id=${actor.organizationId} and user_id=${id} and closed_at is null`.execute(
            tx,
          );
        await appendAuditEvent(tx, audit);
        return { status: 200 };
      });
      if (result.error) return reply.code(result.status).send({ error: result.error });
      if (result.email) {
        if (!testSender && !(await shopperEmailReady(config, database)))
          return reply.code(503).send({
            error: { code: 'AUTH_UNAVAILABLE', message: 'Hosted shopper email is unavailable.' },
          });
        const path =
          action === 'SEND_RESET' ? '/request-password-reset' : '/send-verification-email';
        const quota = createHmac('sha256', config.betterAuthSecret)
          .update(`shopper-account-limit:v1:${path}:${result.email.toLowerCase()}`)
          .digest('hex');
        if ((await incrementAuthStorageValue(database.db, quota, 3600)) > 5)
          return reply
            .code(429)
            .header('retry-after', '3600')
            .send({
              error: {
                code: 'RATE_LIMITED',
                message: 'This address has reached its account email limit.',
              },
            });
        const shopperAuth = createShopperAuth(
          config,
          database,
          testSender ?? createShopperAuthEmailSender(config, database, actor.actorId),
        );
        if (action === 'SEND_RESET') {
          await shopperAuth.api.requestPasswordReset({
            body: {
              email: result.email,
              redirectTo: new URL('/account/reset-password', config.storefrontBaseUrl).href,
            },
          });
        } else {
          await shopperAuth.api.sendVerificationEmail({
            body: {
              email: result.email,
              callbackURL: new URL('/account/verify', config.storefrontBaseUrl).href,
            },
          });
        }
        await appendAuditEvent(database.db, audit);
      }
      return { data: { success: true } };
    },
  );
}
