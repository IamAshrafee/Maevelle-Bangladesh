import { createHmac } from 'node:crypto';
import { shopperQueues, type ShopperQueue, type ShopperQueueCounts } from '@maevelle/contracts';
import {
  lockShopperSession,
  revokeShopperStorageValue,
} from '@maevelle/database/shopper-session-fence';
import { maskCustomerEmail } from './customer-contact-visibility.js';
import { shopperAccessManage, shopperSecurityView } from './admin-shopper-support.js';
import { readShopperSessions } from '../auth/shopper-security-sessions.js';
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
import {
  createShopperAuth,
  shopperAuthStorageOptions,
  type ShopperAuthEmailSender,
} from '../auth/shopper-auth.js';
import { createShopperAuthEmailSender, shopperEmailReady } from '../auth/shopper-email.js';
import { getShopperAuthFunnelSummary } from '@maevelle/database/shopper';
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
  Type.Literal('CANCEL_EMAIL_CHANGE'),
  Type.Literal('REVOKE_SESSION'),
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
          queue: Type.Optional(Type.Union(shopperQueues.map((value) => Type.Literal(value)))),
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
        queue,
      } = request.query as {
        page?: number;
        status?: ShopperAccountAdminPage['items'][number]['status'];
        search?: string;
        queue?: ShopperQueue;
      };
      const query = search?.trim() || null;
      const sensitive = actor.capabilities.includes('customers.sensitive.view');
      const security = actor.capabilities.includes(shopperSecurityView);
      const cases = actor.capabilities.includes('customers.relationship.manage');
      if ((queue === 'EMAIL_FAILURE' && !security) || (queue === 'OPEN_CASE' && !cases))
        return reply.code(403).send(forbidden);
      const work = {
        UNVERIFIED: sql`shopper.status='ACTIVE' and not shopper.email_verified`,
        UNLINKED: sql`shopper.status='ACTIVE' and shopper.email_verified and not exists (
          select 1 from customers.customer_accounts a join customers.customers c
            on c.organization_id=a.organization_id and c.id=a.customer_id and c.status='ACTIVE'
          where a.user_id=shopper.id and a.organization_id=shopper.shopper_organization_id and a.status='ACTIVE')`,
        SUSPENDED: sql`shopper.status<>'ACTIVE'`,
        EMAIL_FAILURE: security
          ? sql`exists (select 1 from (
          select distinct on (mail.notification_type) mail.status
          from notifications.notifications mail where mail.organization_id=shopper.shopper_organization_id
            and mail.source_domain='shopper_auth' and mail.source_id=shopper.id and mail.created_at>now()-interval '30 days'
          order by mail.notification_type,mail.created_at desc,mail.id desc
        ) latest where latest.status in ('FAILED','BOUNCED','COMPLAINED','EXPIRED','SUPPRESSED','UNDELIVERABLE','REJECTED','UNKNOWN_PROVIDER_OUTCOME'))`
          : sql`false`,
        OPEN_CASE: cases
          ? sql`exists(select 1 from customers.shopper_support_cases entry where entry.organization_id=shopper.shopper_organization_id
          and entry.shopper_user_id=shopper.id and entry.closed_at is null)`
          : sql`false`,
      };
      const visible = sql`shopper.auth_realm='SHOPPER' and shopper.shopper_organization_id=${actor.organizationId}::uuid`;
      const filters = sql`${visible} and ${queue ? sql`(${work[queue]})` : sql`true`}
      and (${query}::text is null or (${sensitive} and strpos(lower(shopper.email),lower(${query}))>0)
        or strpos(lower(shopper.name),lower(${query}))>0)
      and (${status ?? null}::text is null or ${status ?? null}=
        case when shopper.status<>'ACTIVE' then 'SUSPENDED'
          when shopper.email_verified then 'VERIFIED' else 'PENDING_VERIFICATION' end)`;
      const [list, count, queues] = await Promise.all([
        sql<ShopperAccountAdminPage['items'][number]>`
        select shopper.id::text,shopper.name,shopper.email,
          case when shopper.status<>'ACTIVE' then 'SUSPENDED'
            when shopper.email_verified then 'VERIFIED' else 'PENDING_VERIFICATION' end as status,
          shopper.version::text,shopper.created_at::text as "createdAt",
          shopper.shopper_verified_at::text as "verifiedAt",account.customer_id::text as "customerId",
          shopper.shopper_last_sign_in_at::text as "lastSignInAt",work_case.assignee as "caseAssignee",work_case.due_at::text as "caseDueAt",
          case when mail_issue.status is not null then jsonb_build_object(
            'status', mail_issue.status,
            'failureCode', mail_issue.failure_code,
            'occurredAt', mail_issue.occurred_at::text
          ) else null end as "latestEmailIssue"
        from iam.users shopper
        left join customers.customer_accounts account on account.organization_id=shopper.shopper_organization_id
          and account.user_id=shopper.id and account.status='ACTIVE'
        left join lateral (
          select entry.due_at,member.display_name assignee from customers.shopper_support_cases entry
          left join iam.organization_memberships member on member.organization_id=entry.organization_id and member.id=entry.assigned_membership_id
          where ${cases} and entry.organization_id=shopper.shopper_organization_id and entry.shopper_user_id=shopper.id and entry.closed_at is null
          order by entry.due_at nulls last,entry.created_at,entry.id limit 1
        ) work_case on true
        left join lateral (
          select mail.status, mail.failure_code, mail.updated_at as occurred_at
          from notifications.notifications mail
          where ${security} and mail.organization_id=shopper.shopper_organization_id
            and mail.source_domain='shopper_auth' and mail.source_id=shopper.id
            and mail.created_at>now()-interval '30 days'
            and mail.status in ('FAILED','BOUNCED','COMPLAINED','EXPIRED','SUPPRESSED','UNDELIVERABLE','REJECTED','UNKNOWN_PROVIDER_OUTCOME')
          order by mail.updated_at desc, mail.id desc limit 1
        ) mail_issue on true
        where ${filters}
        order by shopper.created_at desc,shopper.id desc limit 25 offset ${(page - 1) * 25}
      `.execute(database.db),
        sql<{
          total: string;
        }>`select count(*)::text total from iam.users shopper where ${filters}`.execute(
          database.db,
        ),
        sql<ShopperQueueCounts>`select ${sql.join(shopperQueues.map((key) => sql`count(*) filter (where ${work[key]})::int as ${sql.id(key)}`))}
          from iam.users shopper where ${visible}`.execute(database.db),
      ]);
      reply.header('cache-control', 'private, no-store');
      return {
        data: {
          items: list.rows.map((row) =>
            sensitive ? row : { ...row, email: maskCustomerEmail(row.email) ?? '' },
          ),
          queues: queues.rows[0],
          page,
          pageSize: 25,
          totalItems: Number(count.rows[0]?.total ?? 0),
        },
      };
    },
  );

  app.get(
    '/admin/shopper-accounts/funnel',
    {
      schema: {
        querystring: Type.Object({
          days: Type.Optional(Type.Union([Type.Literal(7), Type.Literal(30), Type.Literal(90)])),
        }),
      },
    },
    async (request, reply) => {
      const securityActor = await customerRouteContext(
        database,
        auth,
        request.headers,
        shopperSecurityView,
      );
      const actor =
        securityActor ??
        (await customerRouteContext(database, auth, request.headers, 'analytics.view'));
      if (!actor) return reply.code(403).send(forbidden);
      const { days = 30 } = request.query as { days?: 7 | 30 | 90 };
      const summary = await getShopperAuthFunnelSummary(database.db, actor.organizationId, days);
      reply.header('cache-control', 'private, no-store');
      return { data: summary };
    },
  );

  app.get(
    '/admin/shopper-accounts/:id/activity',
    {
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
          kind: Type.Optional(Type.String({ pattern: '^[A-Z_]{3,40}$' })),
        }),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(
        database,
        auth,
        request.headers,
        shopperSecurityView,
      );
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const account = await sql`select 1 from iam.shopper_login_users
        where id=${id}::uuid and shopper_organization_id=${actor.organizationId}::uuid`.execute(
        database.db,
      );
      if (!account.rows.length) return reply.code(404).send(notFound);
      const { page = 1, kind } = request.query as { page?: number; kind?: string };
      const result = await sql<ShopperAccountAdminEvent>`
        select event.event_id::text as id,upper(replace(event.action,'shopper.account.','')) as action,
          case when event.metadata->>'source'='SHOPPER' then 'Shopper' else operator.name end as "actorName",case when ${actor.capabilities.includes('customers.sensitive.view')} then event.reason end as reason,event.created_at::text as "createdAt"
        from audit.audit_events event left join iam.users operator on operator.id=event.actor_id
        where event.organization_id=${actor.organizationId}::uuid and event.target_type='shopper.account'
          and event.target_id=${id}::uuid
          and (${kind ?? null}::text is null or event.action='shopper.account.'||lower(${kind ?? null}))
        order by event.created_at desc,event.id desc limit 25 offset ${(page - 1) * 25}`.execute(
        database.db,
      );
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
          sessionId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
        }),
      },
    },
    async (request, reply) => {
      const actor = await customerRouteContext(
        database,
        auth,
        request.headers,
        shopperAccessManage,
      );
      if (!actor) return reply.code(403).send(forbidden);
      const { id } = request.params as { id: string };
      const { action, version, reason, sessionId } = request.body as {
        action: ShopperAccountAdminAction;
        version: string;
        reason: string;
        sessionId?: string;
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
      let target: string | undefined;
      if (action === 'REVOKE_SESSION') {
        const generation = (
          await sql<{
            version: number;
          }>`select shopper_session_version version from iam.shopper_login_users
          where id=${id}::uuid and shopper_organization_id=${actor.organizationId}::uuid`.execute(
            database.db,
          )
        ).rows[0];
        if (generation && sessionId)
          target = (
            await readShopperSessions(shopperAuthStorageOptions(config, database), {
              userId: id,
              sessionVersion: generation.version,
            })
          ).find(({ session }) => session.id === sessionId)?.keyHash;
        if (!target) return reply.code(404).send(notFound);
      }
      let auditCustomerId: string | null = null;
      const result = await database.db.transaction().execute(async (tx) => {
        if (target) await lockShopperSession(tx, target, true);
        const shopper = (
          await sql<{ status: string; email: string; verified: boolean; version: string }>`
        select status,email,email_verified as verified,version::text from iam.users
        where id=${id}::uuid and auth_realm='SHOPPER' and shopper_organization_id=${actor.organizationId}::uuid
        for update`.execute(tx)
        ).rows[0];
        if (!shopper) return { status: 404, error: notFound.error };
        auditCustomerId =
          (
            await sql<{ customer_id: string }>`select customer_id from customers.customer_accounts
          where organization_id=${actor.organizationId}::uuid and user_id=${id}::uuid and status='ACTIVE'`.execute(
              tx,
            )
          ).rows[0]?.customer_id ?? null;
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
        if (action === 'CANCEL_EMAIL_CHANGE' || target) {
          if (target) {
            if (!(await revokeShopperStorageValue(tx, target)))
              return { status: 404, error: notFound.error };
          } else {
            const cancelled =
              await sql`update iam.shopper_email_changes set closed_at=clock_timestamp()
              where organization_id=${actor.organizationId}::uuid and user_id=${id}::uuid and closed_at is null and expires_at>now() returning id`.execute(
                tx,
              );
            if (!cancelled.rows.length)
              return {
                status: 409,
                error: { code: 'CONFLICT', message: 'There is no pending email change.' },
              };
          }
          await sql`update iam.users set version=version+1,updated_at=now() where id=${id}::uuid`.execute(
            tx,
          );
          await appendAuditEvent(tx, { ...audit, metadata: { customerId: auditCustomerId } });
          return { status: 200 };
        }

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
        await appendAuditEvent(tx, { ...audit, metadata: { customerId: auditCustomerId } });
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
        await appendAuditEvent(database.db, {
          ...audit,
          metadata: { customerId: auditCustomerId },
        });
      }
      return { data: { success: true } };
    },
  );
}
