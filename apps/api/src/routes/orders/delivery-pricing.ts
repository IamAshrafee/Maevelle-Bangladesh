import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import {
  createDeliveryPricingRule,
  listDeliveryPricingRules,
  simulateDeliveryPricingRuleQuote,
  updateDeliveryPricingRule,
} from '@maevelle/database/orders';
import { admin, deliveryPricingArea, sendError, type OrderRouteAuth } from './shared.js';

export function registerDeliveryPricingRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: OrderRouteAuth,
): void {
  app.get('/admin/orders/delivery-pricing-rules', async (request, reply) => {
    const active =
      (await admin(database, auth, request.headers, 'orders.manage')) ??
      (await admin(database, auth, request.headers, 'orders.view'));
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return { data: await listDeliveryPricingRules(database.db, active.organizationId) };
  });
  app.patch(
    '/admin/orders/delivery-pricing-rules/:ruleId',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          name: Type.String({ minLength: 1, maxLength: 160 }),
          countryCode: Type.String({ pattern: '^[A-Z]{2}$' }),
          geographyNodeId: deliveryPricingArea,
          flatAmount: Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          currency: Type.String({ pattern: '^[A-Z]{3}$' }),
          priority: Type.Integer(),
          status: Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]),
          checkoutServiceability: Type.Optional(
            Type.Union([
              Type.Literal('UNVERIFIED'),
              Type.Literal('SUPPORTED'),
              Type.Literal('UNSUPPORTED'),
            ]),
          ),
          allowedPaymentMethods: Type.Optional(
            Type.Array(
              Type.Union([
                Type.Literal('COD'),
                Type.Literal('BKASH_MANUAL'),
                Type.Literal('NAGAD_MANUAL'),
              ]),
              { minItems: 1, maxItems: 3 },
            ),
          ),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = request.body as {
          version: number;
          name: string;
          countryCode: string;
          geographyNodeId?: string | null;
          flatAmount: string;
          currency: string;
          priority: number;
          status: 'ACTIVE' | 'INACTIVE';
          checkoutServiceability?: 'UNVERIFIED' | 'SUPPORTED' | 'UNSUPPORTED';
          allowedPaymentMethods?: readonly ('COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL')[];
        };
        return {
          data: await updateDeliveryPricingRule(database.db, {
            organizationId: active.organizationId,
            actorId: active.actorId,
            ruleId: (request.params as { ruleId: string }).ruleId,
            expectedVersion: body.version,
            name: body.name,
            countryCode: body.countryCode,
            ...(body.geographyNodeId ? { geographyNodeId: body.geographyNodeId } : {}),
            flatAmount: body.flatAmount,
            currency: body.currency,
            priority: body.priority,
            status: body.status,
            ...(body.checkoutServiceability === undefined
              ? {}
              : { checkoutServiceability: body.checkoutServiceability }),
            ...(body.allowedPaymentMethods === undefined
              ? {}
              : { allowedPaymentMethods: body.allowedPaymentMethods }),
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/delivery-pricing-rules/simulate',
    {
      schema: {
        body: Type.Object({
          countryCode: Type.String({ pattern: '^[A-Z]{2}$' }),
          currency: Type.String({ pattern: '^[A-Z]{3}$' }),
          geographyNodeId: deliveryPricingArea,
        }),
      },
    },
    async (request, reply) => {
      const active =
        (await admin(database, auth, request.headers, 'orders.view')) ??
        (await admin(database, auth, request.headers, 'orders.create')) ??
        (await admin(database, auth, request.headers, 'orders.manage'));
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = request.body as {
          countryCode: string;
          currency: string;
          geographyNodeId?: string | null;
        };
        const result = await simulateDeliveryPricingRuleQuote(database.db, {
          organizationId: active.organizationId,
          currency: body.currency,
          countryCode: body.countryCode,
          ...(body.geographyNodeId ? { geographyNodeId: body.geographyNodeId } : {}),
        });
        return { data: result };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/delivery-pricing-rules',
    {
      schema: {
        body: Type.Object({
          name: Type.String({ minLength: 1, maxLength: 160 }),
          countryCode: Type.String({ pattern: '^[A-Z]{2}$' }),
          geographyNodeId: deliveryPricingArea,
          flatAmount: Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          currency: Type.String({ pattern: '^[A-Z]{3}$' }),
          priority: Type.Optional(Type.Integer()),
          checkoutServiceability: Type.Optional(
            Type.Union([
              Type.Literal('UNVERIFIED'),
              Type.Literal('SUPPORTED'),
              Type.Literal('UNSUPPORTED'),
            ]),
          ),
          allowedPaymentMethods: Type.Optional(
            Type.Array(
              Type.Union([
                Type.Literal('COD'),
                Type.Literal('BKASH_MANUAL'),
                Type.Literal('NAGAD_MANUAL'),
              ]),
              { minItems: 1, maxItems: 3 },
            ),
          ),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const data = await createDeliveryPricingRule(database.db, {
          ...(request.body as Omit<
            Parameters<typeof createDeliveryPricingRule>[1],
            'organizationId' | 'actorId'
          >),
          organizationId: active.organizationId,
          actorId: active.actorId,
        });
        return reply.code(201).send({ data });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
}
