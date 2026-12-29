import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import * as reviews from '@maevelle/database/reviews';
import { trafficQuota } from '../security/traffic-policy.js';
import type { CartShopperResolver } from './cart-context.js';
import { requireShopperAccount } from './shopper-account-context.js';

const base = '/storefront/v1/account';

function handleReviewError(reply: FastifyReply, error: unknown) {
  if (error instanceof reviews.ReviewDomainError) {
    const status =
      error.code === 'NOT_FOUND'
        ? 404
        : error.code === 'FORBIDDEN'
          ? 403
          : error.code === 'CONFLICT'
            ? 409
            : 422;
    return reply.code(status).send({ error: { code: error.code, message: error.message } });
  }
  throw error;
}

export function registerShopperReviews(
  app: FastifyInstance,
  database: DatabaseClient,
  secret: string,
  resolveShopper: CartShopperResolver,
) {
  app.get(
    `${base}/reviews/pending`,
    {
      schema: {
        querystring: Type.Object(
          {
            limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const query = request.query as { limit?: number };
      try {
        const items = await reviews.listShopperPendingReviews(database.db, owner, {
          ...(query.limit !== undefined ? { limit: query.limit } : {}),
        });
        return { data: items };
      } catch (error) {
        return handleReviewError(reply, error);
      }
    },
  );

  app.get(
    `${base}/orders/:id/review-state`,
    {
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
      },
    },
    async (request, reply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const { id } = request.params as { id: string };
      try {
        const lines = await reviews.getShopperOrderReviewState(database.db, owner, id);
        return { data: lines };
      } catch (error) {
        return handleReviewError(reply, error);
      }
    },
  );

  app.get(
    `${base}/products/:productId/purchase-context`,
    {
      schema: {
        params: Type.Object({ productId: Type.String({ format: 'uuid' }) }),
      },
    },
    async (request, reply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const { productId } = request.params as { productId: string };
      try {
        const context = await reviews.getShopperProductPurchaseContext(
          database.db,
          owner,
          productId,
        );
        return { data: context };
      } catch (error) {
        return handleReviewError(reply, error);
      }
    },
  );

  app.post(
    `${base}/reviews/access`,
    {
      schema: {
        body: Type.Object(
          {
            orderLineId: Type.String({ format: 'uuid' }),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const retry = trafficQuota(`review-access:${owner.accountId}`, 20);
      if (retry) {
        return reply
          .code(429)
          .header('retry-after', String(retry))
          .send({
            error: { code: 'RATE_LIMITED', message: 'Too many review requests. Try again shortly.' },
          });
      }
      const { orderLineId } = request.body as { orderLineId: string };
      try {
        const access = await reviews.issueShopperReviewAccess(database.db, owner, orderLineId);
        return reply.code(201).send({ data: access });
      } catch (error) {
        return handleReviewError(reply, error);
      }
    },
  );
}
