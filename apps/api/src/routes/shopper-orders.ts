import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { OrderStatusDto } from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import { CheckoutError, getShopperOrder, listShopperOrders } from '@maevelle/database/checkout';
import { resolveStorefrontSettings } from '@maevelle/database/settings';
import type { ShopperPrincipal } from '@maevelle/database/shopper';
import { shopperPartition } from '../auth/shopper-partition.js';

const base = '/storefront/v1/account/orders';
const orderStatus = Type.Union([
  Type.Literal('PENDING'),
  Type.Literal('CONFIRMED'),
  Type.Literal('ON_HOLD'),
  Type.Literal('COMPLETED'),
  Type.Literal('CANCELLED'),
]);

export function registerShopperOrders(
  app: FastifyInstance,
  database: DatabaseClient,
  secret: string,
  resolve: (request: FastifyRequest, strict?: boolean) => Promise<ShopperPrincipal | null>,
) {
  async function read<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    run: (owner: ShopperPrincipal & { kind: 'ACCOUNT'; sessionKeyHash: string }) => Promise<T>,
  ) {
    const owner = await resolve(request, true).catch(() => undefined);
    if (owner === undefined)
      return reply
        .code(503)
        .send({ error: { code: 'UNAVAILABLE', message: 'Orders are temporarily unavailable.' } });
    if (!owner?.sessionKeyHash)
      return reply
        .code(401)
        .send({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to see your orders.' } });
    if (request.headers['x-shopper-partition'] !== shopperPartition(secret, owner))
      return reply
        .code(409)
        .send({
          error: { code: 'SHOPPER_SCOPE_CHANGED', message: 'Your account session changed.' },
        });
    try {
      return {
        data: await run({ ...owner, kind: 'ACCOUNT', sessionKeyHash: owner.sessionKeyHash }),
      };
    } catch (error) {
      if (!(error instanceof CheckoutError)) throw error;
      const status =
        error.code === 'NOT_FOUND' ? 404 : error.code === 'INVALID_REQUEST' ? 400 : 401;
      return reply
        .code(status)
        .send({
          error: {
            code: error.code,
            message: status === 401 ? 'Sign in again to see your orders.' : error.message,
          },
        });
    }
  }

  app.get(
    base,
    {
      schema: {
        querystring: Type.Object(
          {
            status: Type.Optional(orderStatus),
            reference: Type.Optional(Type.String({ maxLength: 64 })),
            cursor: Type.Optional(Type.String({ maxLength: 128 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    (request, reply) =>
      read(request, reply, (owner) =>
        listShopperOrders(
          database.db,
          owner,
          request.query as { status?: OrderStatusDto; reference?: string; cursor?: string },
        ),
      ),
  );
  app.get(
    `${base}/:id`,
    { schema: { params: Type.Object({ id: Type.String({ format: 'uuid' }) }) } },
    (request, reply) =>
      read(request, reply, async (owner) => {
        const order = await getShopperOrder(
          database.db,
          owner,
          (request.params as { id: string }).id,
        );
        const settings = await resolveStorefrontSettings(database.db, owner.organizationId);
        const supportEmail = /^[^\s?&#@\\%/:]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(settings.supportEmail)
          ? settings.supportEmail
          : null;
        const supportPhone = settings.supportPhone?.trim() || null;
        const merchant = {
          name: settings.storeName,
          supportEmail,
          supportPhone,
        };
        return {
          ...order,
          merchant,
          ...(supportEmail ? { supportEmail } : {}),
        };
      }),
  );
}
