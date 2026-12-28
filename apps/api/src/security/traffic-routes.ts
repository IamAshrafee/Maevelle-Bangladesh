import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { SecurityView } from '@maevelle/contracts';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  applySecurityAction,
  findActiveAdminContext,
  listSecurityRows,
  readSecuritySummary,
} from '@maevelle/database/platform';
import { canonicalIp } from '@maevelle/security';
import type { MaevelleAuth } from '../auth/auth.js';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { trafficMonitor } from './traffic-monitor.js';

const manage = 'security.center.manage';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const view = Type.Union([
  Type.Literal('paths'),
  Type.Literal('sources'),
  Type.Literal('activity'),
  Type.Literal('blocks'),
  Type.Literal('audit'),
]);
const hours = Type.Union([Type.Literal(24), Type.Literal(168), Type.Literal(720)]);

export function registerTrafficRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: MaevelleAuth,
  config: RuntimeConfig,
) {
  const monitor = trafficMonitor(app);
  if (!monitor) return;
  const trustedOrigins = new Set([
    new URL(config.authBaseUrl).origin,
    ...(config.authTrustedOrigins ?? []),
  ]);
  const denied = {
    error: { code: 'ACCESS_DENIED', message: 'Security Center access is restricted.' },
  };
  const e = (code: string, message: string) => ({ error: { code, message } });
  const context = async (request: FastifyRequest, mutation = false) => {
    const requiredCapability = 'security.center.view';
    const headers = new Headers(
      Object.entries(request.headers).flatMap(([key, value]) =>
        typeof value === 'string' ? [[key, value]] : [],
      ),
    );
    const session = await auth.api.getSession({ headers });
    if (!session?.user?.id) return;
    const org = request.headers['x-organization-id'];
    if (org !== undefined && (typeof org !== 'string' || !uuid.test(org))) return;
    const active = await findActiveAdminContext(database.db, session.user.id, {
      ...(typeof org === 'string' ? { organizationId: org } : {}),
      requiredCapability,
    });
    if (!active || active.organizationId !== monitor.organizationId) return;
    if (mutation && (!active.capabilities.includes(manage) || !session.user.twoFactorEnabled))
      return;
    return { userId: session.user.id, active, hasMfa: Boolean(session.user.twoFactorEnabled) };
  };
  app.get(
    '/admin/security-center/summary',
    {
      schema: { querystring: Type.Object({ hours }) },
    },
    async (request, reply) => {
      const actor = await context(request);
      if (!actor) return reply.code(403).send(denied);
      const query = request.query as { hours: number };
      return {
        data: {
          ...(await readSecuritySummary(database.db, actor.active.organizationId, query.hours)),
          canManage: actor.hasMfa && actor.active.capabilities.includes(manage),
          currentIp: rateLimitClientIp(request, config.apiTrustedGatewayIp) ?? null,
        },
      };
    },
  );

  app.get(
    '/admin/security-center/events',
    {
      schema: {
        querystring: Type.Object({
          hours,
          view,
          search: Type.Optional(Type.String({ maxLength: 240 })),
          classification: Type.Optional(Type.String({ maxLength: 32 })),
          page: Type.Integer({ minimum: 1, maximum: 400 }),
        }),
      },
    },
    async (request, reply) => {
      const actor = await context(request);
      if (!actor) return reply.code(403).send(denied);
      const query = request.query as {
        hours: number;
        view: SecurityView;
        search?: string;
        classification?: string;
        page: number;
      };
      const items = await listSecurityRows(database.db, {
        ...query,
        org: actor.active.organizationId,
        search: query.search ?? '',
        classification: query.classification ?? '',
      });
      return {
        data: { items: items.slice(0, 25), hasNext: items.length > 25 && query.page < 400 },
      };
    },
  );

  app.post(
    '/admin/security-center/actions',
    {
      schema: {
        body: Type.Object(
          {
            action: Type.Union([
              Type.Literal('block'),
              Type.Literal('revoke'),
              Type.Literal('lockdown'),
              Type.Literal('probe_policy'),
            ]),
            value: Type.String({ maxLength: 80 }),
            seconds: Type.Union([
              Type.Literal(3600),
              Type.Literal(900),
              Type.Literal(1800),
              Type.Literal(86400),
              Type.Literal(604800),
              Type.Null(),
            ]),
            reason: Type.String({ minLength: 3, maxLength: 300 }),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      if (!request.headers.origin || !trustedOrigins.has(request.headers.origin))
        return reply.code(403).send(denied);
      const actor = await context(request, true);
      if (!actor) return reply.code(403).send(denied);
      const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
      const input = request.body as {
        action: 'block' | 'revoke' | 'lockdown' | 'probe_policy';
        value: string;
        seconds: number | null;
        reason: string;
      };
      if (
        input.reason.trim().length < 3 ||
        (input.action === 'revoke' && !uuid.test(input.value)) ||
        (input.action === 'block' && ![null, 3600, 86400, 604800].includes(input.seconds)) ||
        (input.action === 'probe_policy' &&
          (!/^(?:[12]\d|30)$/u.test(input.value) ||
            ![900, 1800, 3600].includes(input.seconds ?? 0))) ||
        (input.action === 'lockdown' && input.seconds !== null && input.seconds !== 3600)
      )
        return reply
          .code(422)
          .send(e('INVALID_ACTION', 'Review the target, duration, and reason.'));
      if (input.action === 'block' && (!ip || !monitor.safeToBlock(input.value, ip)))
        return reply
          .code(422)
          .send(
            e(
              'PROTECTED_NETWORK',
              'This network is invalid, too broad, or includes your current address or a protected address.',
            ),
          );
      const saved = await applySecurityAction(
        database.db,
        {
          org: actor.active.organizationId,
          userId: actor.userId,
          membershipId: actor.active.membershipId,
          requestId: request.id,
          ...(ip ? { ip } : {}),
        },
        { ...input, value: input.value.trim(), reason: input.reason.trim() },
      );
      if (!saved)
        return reply
          .code(409)
          .send(
            e('ACTION_CONFLICT', 'The rule already exists, was revoked, or capacity was reached.'),
          );
      monitor.removePendingBlock(input.action, input.value);
      await monitor.refresh();
      return { data: { saved: true } };
    },
  );

  app.post(
    '/internal/security/missing',
    {
      schema: {
        body: Type.Object(
          {
            path: Type.String({ minLength: 1, maxLength: 512, pattern: '^/' }),
            ip: Type.Optional(Type.String({ maxLength: 64 })),
            referrer: Type.Optional(Type.String({ maxLength: 2048 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      if (!monitor.acceptRelay(request))
        return reply.code(404).send(e('NOT_FOUND', 'Resource not found.'));
      const body = request.body as { path: string; ip?: string; referrer?: string };
      const ip = canonicalIp(body.ip);
      monitor.missing({ path: body.path, ...(ip ? { ip } : {}), referrer: body.referrer });
      return reply.code(204).send();
    },
  );
  app.get('/internal/security/blocks', async (request, reply) => {
    if (!monitor.acceptRelay(request))
      return reply.code(404).send(e('NOT_FOUND', 'Resource not found.'));
    return reply.header('cache-control', 'no-store').send(monitor.storefrontBlocks());
  });
  app.post(
    '/internal/security/blocked',
    {
      schema: {
        body: Type.Object({ ip: Type.String({ maxLength: 64 }) }, { additionalProperties: false }),
      },
    },
    async (request, reply) => {
      if (!monitor.acceptRelay(request))
        return reply.code(404).send(e('NOT_FOUND', 'Resource not found.'));
      const ip = canonicalIp((request.body as { ip: string }).ip);
      const block = monitor.blocked(ip);
      if (ip && block) monitor.observe({ path: '/', ip }, 'blocked', { path: block.id });
      return reply.code(204).send();
    },
  );
}
