import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { CheckoutOrderControlDto, ChangeCheckoutOrderPauseDto } from '@maevelle/contracts';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import { changeCheckoutOrderPause } from '@maevelle/database/checkout';
import { findActiveAdminContext, isOperationalControlEnabled } from '@maevelle/database/platform';
import type { createAuth } from '../auth/auth.js';
import { checkoutCommerce } from './checkout-commerce.js';

const route = '/admin/settings/checkout';
const organizationHeader = Type.Object({
  'x-organization-id': Type.String({ format: 'uuid' }),
});

function forbidden(reply: FastifyReply) {
  return reply
    .code(403)
    .send({ error: { code: 'FORBIDDEN', message: 'An organization Owner is required.' } });
}

export function registerCheckoutSettingsRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: ReturnType<typeof createAuth>,
  config: RuntimeConfig,
) {
  const commerce = checkoutCommerce(config);
  async function releaseStatus(
    organizationId: string,
  ): Promise<CheckoutOrderControlDto['releaseStatus']> {
    const methods = await commerce.readyMethods?.(database.db, organizationId);
    return methods?.length ? 'READY' : 'BLOCKED';
  }
  async function owner(request: FastifyRequest, capability: string) {
    const session = await auth.api.getSession({
      headers: new Headers(
        Object.entries(request.headers).flatMap(([key, value]) =>
          typeof value === 'string' ? [[key, value]] : [],
        ),
      ),
    });
    if (!session?.user?.id || !session.session?.id) return undefined;
    const organizationId = request.headers['x-organization-id'];
    if (typeof organizationId !== 'string') return undefined;
    const active = await findActiveAdminContext(database.db, session.user.id, {
      organizationId,
      requiredCapability: capability,
    });
    if (active?.membershipType === 'OWNER') return { ...active, actorId: session.user.id };
  }

  app.get(route, { schema: { headers: organizationHeader } }, async (request, reply) => {
    const active = await owner(request, 'settings.view');
    if (!active) return forbidden(reply);
    const data: CheckoutOrderControlDto = {
      paused: !(await isOperationalControlEnabled(
        database.db,
        active.organizationId,
        'checkout_enabled',
      )),
      releaseStatus: await releaseStatus(active.organizationId),
    };
    return { data };
  });

  for (const action of ['pause', 'resume'] as const)
    app.post(
      `${route}/${action}`,
      {
        bodyLimit: 4096,
        schema: {
          headers: organizationHeader,
          body: Type.Object(
            { reason: Type.String({ minLength: 1, maxLength: 240, pattern: '\\S' }) },
            { additionalProperties: false },
          ),
        },
        preValidation: async (request, reply) => {
          if (
            request.body &&
            typeof request.body === 'object' &&
            Object.keys(request.body).some((key) => key !== 'reason')
          )
            return reply.code(400).send({
              error: { code: 'VALIDATION_FAILED', message: 'Only the change reason is accepted.' },
            });
        },
      },
      async (request, reply) => {
        const active = await owner(request, 'settings.storefront.manage');
        if (!active) return forbidden(reply);
        const paused = action === 'pause';
        if (!paused && (await releaseStatus(active.organizationId)) === 'BLOCKED')
          return reply.code(409).send({
            error: {
              code: 'POLICY_BLOCKED',
              message:
                'Checkout needs an active approval and a configured payment and delivery method.',
            },
          });
        const { reason } = request.body as ChangeCheckoutOrderPauseDto;
        const applied = await changeCheckoutOrderPause(database.db, {
          organizationId: active.organizationId,
          membershipId: active.membershipId,
          actorId: active.actorId,
          requestId: request.id,
          reason: reason.trim(),
          paused,
        });
        if (!applied) return forbidden(reply);
        const status = paused
          ? await releaseStatus(active.organizationId).catch(() => 'BLOCKED' as const)
          : 'READY';
        const data: CheckoutOrderControlDto = { paused, releaseStatus: status };
        return { data };
      },
    );
}
