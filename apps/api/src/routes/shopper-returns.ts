import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { ShopperCreateReturnRequestDto } from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  cancelShopperReturnRequest,
  createShopperReturnRequest,
  getShopperReturnEligibility,
  ReturnDomainError,
} from '@maevelle/database/returns';
import { trafficQuota } from '../security/traffic-policy.js';
import type { CartShopperResolver } from './cart-context.js';
import { requireShopperAccount } from './shopper-account-context.js';

const base = '/storefront/v1/account';

function handleReturnError(reply: FastifyReply, error: unknown) {
  if (error instanceof ReturnDomainError) {
    const status =
      error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 422;
    return reply.code(status).send({ error: { code: error.code, message: error.message } });
  }
  throw error;
}

export function registerShopperReturns(
  app: FastifyInstance,
  database: DatabaseClient,
  secret: string,
  resolveShopper: CartShopperResolver,
) {
  app.get(
    `${base}/orders/:id/return-eligibility`,
    {
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
      },
    },
    async (request, reply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const { id } = request.params as { id: string };
      try {
        const data = await getShopperReturnEligibility(database.db, owner, id);
        return { data };
      } catch (error) {
        return handleReturnError(reply, error);
      }
    },
  );

  app.post(
    `${base}/returns`,
    {
      schema: {
        headers: Type.Object({
          'idempotency-key': Type.String({ minLength: 8, maxLength: 128 }),
        }),
        body: Type.Object(
          {
            orderId: Type.String({ format: 'uuid' }),
            reasonCode: Type.Union([
              Type.Literal('WRONG_SIZE'),
              Type.Literal('DAMAGED_ON_ARRIVAL'),
              Type.Literal('DEFECTIVE'),
              Type.Literal('WRONG_ITEM_SENT'),
              Type.Literal('QUALITY_NOT_EXPECTED'),
              Type.Literal('CUSTOMER_CHANGED_MIND'),
              Type.Literal('OTHER'),
            ]),
            preferredResolution: Type.Union([
              Type.Literal('EXCHANGE'),
              Type.Literal('REFUND'),
              Type.Literal('STORE_CREDIT'),
            ]),
            customerNote: Type.Optional(Type.Union([Type.String({ maxLength: 1000 }), Type.Null()])),
            lines: Type.Array(
              Type.Object(
                {
                  orderLineId: Type.String({ format: 'uuid' }),
                  quantity: Type.Integer({ minimum: 1, maximum: 99 }),
                  requestedVariantId: Type.Optional(
                    Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
                  ),
                },
                { additionalProperties: false },
              ),
              { minItems: 1, maxItems: 50 },
            ),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const retry = trafficQuota(`return-create:${owner.accountId}`, 10);
      if (retry) {
        return reply
          .code(429)
          .header('retry-after', String(retry))
          .send({
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many return requests. Please try again later.',
            },
          });
      }
      const idempotencyKey = request.headers['idempotency-key'] as string;
      const body = request.body as ShopperCreateReturnRequestDto;
      try {
        const result = await createShopperReturnRequest(database.db, owner, body, idempotencyKey);
        return reply.code(201).send({ data: result });
      } catch (error) {
        return handleReturnError(reply, error);
      }
    },
  );

  app.post(
    `${base}/returns/:id/cancel`,
    {
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
        body: Type.Object(
          {
            expectedVersion: Type.Integer({ minimum: 1 }),
            reason: Type.Optional(Type.Union([Type.String({ maxLength: 300 }), Type.Null()])),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const owner = await requireShopperAccount(request, resolveShopper, secret);
      const retry = trafficQuota(`return-cancel:${owner.accountId}`, 15);
      if (retry) {
        return reply
          .code(429)
          .header('retry-after', String(retry))
          .send({
            error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again shortly.' },
          });
      }
      const { id } = request.params as { id: string };
      const body = request.body as { expectedVersion: number; reason?: string | null };
      try {
        const result = await cancelShopperReturnRequest(
          database.db,
          owner,
          id,
          body.expectedVersion,
          body.reason,
        );
        return { data: result };
      } catch (error) {
        return handleReturnError(reply, error);
      }
    },
  );
}
