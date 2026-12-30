import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import {
  DeliveryDomainError,
  handOverCustomerPickup,
  markPickupReady,
} from '@maevelle/database/delivery';
import {
  convertOrderDeliveryMethod,
  getOrderScopedLocationIds,
  updateOrderPickupDetails,
} from '@maevelle/database/orders';
import { canAccessLocation, locationScopeError } from '../../authorization/location-scope.js';
import { admin, sendError, type OrderRouteAuth } from './shared.js';

export function registerOrderPickupRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: OrderRouteAuth,
): void {
  app.post(
    '/admin/orders/:orderId/convert-delivery-method',
    {
      schema: {
        body: Type.Object({
          expectedVersion: Type.Integer({ minimum: 1 }),
          targetMethod: Type.Union([
            Type.Literal('HOME_DELIVERY'),
            Type.Literal('CUSTOMER_PICKUP'),
          ]),
          reason: Type.String({ minLength: 1, maxLength: 1000 }),
          pickupLocationId: Type.Optional(Type.String({ minLength: 1 })),
          pickupDetails: Type.Optional(
            Type.Object({
              addressOverride: Type.Optional(
                Type.Union([Type.String({ maxLength: 500 }), Type.Null()]),
              ),
              instructions: Type.Optional(
                Type.Union([Type.String({ maxLength: 500 }), Type.Null()]),
              ),
              recipientName: Type.Optional(
                Type.Union([Type.String({ maxLength: 160 }), Type.Null()]),
              ),
              recipientPhone: Type.Optional(
                Type.Union([Type.String({ maxLength: 40 }), Type.Null()]),
              ),
            }),
          ),
          paidDeliveryHandling: Type.Optional(
            Type.Union([Type.Literal('REFUND_DELIVERY_FEE'), Type.Literal('KEEP_CHARGED')]),
          ),
          deliveryAddress: Type.Optional(
            Type.Object({
              recipientName: Type.String({ minLength: 1 }),
              phone: Type.String({ minLength: 1 }),
              addressLine1: Type.String({ minLength: 1 }),
              addressLine2: Type.Optional(Type.String()),
              geographyNodeId: Type.Optional(Type.String()),
              area: Type.Optional(Type.String()),
              city: Type.Optional(Type.String()),
              district: Type.Optional(Type.String()),
              postalCode: Type.Optional(Type.String()),
              countryCode: Type.String({ minLength: 2, maxLength: 2 }),
            }),
          ),
          deliveryAmount: Type.Optional(
            Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          ),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      const key = request.headers['idempotency-key'];
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      if (typeof key !== 'string' || !key.trim())
        return reply
          .code(422)
          .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
      try {
        const orderId = (request.params as { orderId: string }).orderId;
        const body = request.body as Omit<
          Parameters<typeof convertOrderDeliveryMethod>[1],
          'organizationId' | 'actorId' | 'orderId' | 'idempotencyKey'
        >;
        if (body.pickupLocationId && !canAccessLocation(active, 'orders.manage', body.pickupLocationId)) {
          return reply.code(403).send(locationScopeError());
        }
        const scopedLocations = await getOrderScopedLocationIds(database.db, {
          organizationId: active.organizationId,
          orderId,
        });
        if (scopedLocations.some((locId) => !canAccessLocation(active, 'orders.manage', locId))) {
          return reply.code(403).send(locationScopeError());
        }
        const result = await convertOrderDeliveryMethod(database.db, {
          organizationId: active.organizationId,
          actorId: active.actorId,
          orderId,
          idempotencyKey: key,
          ...body,
        });
        return { data: result };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.patch(
    '/admin/orders/:orderId/pickup-details',
    {
      schema: {
        body: Type.Object({
          expectedVersion: Type.Integer({ minimum: 1 }),
          pickupLocationId: Type.Optional(Type.String({ minLength: 1 })),
          addressOverride: Type.Optional(
            Type.Union([Type.String({ maxLength: 500 }), Type.Null()]),
          ),
          instructions: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
          recipientName: Type.Optional(Type.Union([Type.String({ maxLength: 160 }), Type.Null()])),
          recipientPhone: Type.Optional(Type.Union([Type.String({ maxLength: 40 }), Type.Null()])),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const orderId = (request.params as { orderId: string }).orderId;
        const body = request.body as Omit<
          Parameters<typeof updateOrderPickupDetails>[1],
          'organizationId' | 'actorId' | 'orderId'
        >;
        if (body.pickupLocationId && !canAccessLocation(active, 'orders.manage', body.pickupLocationId)) {
          return reply.code(403).send(locationScopeError());
        }
        const scopedLocations = await getOrderScopedLocationIds(database.db, {
          organizationId: active.organizationId,
          orderId,
        });
        if (scopedLocations.some((locId) => !canAccessLocation(active, 'orders.manage', locId))) {
          return reply.code(403).send(locationScopeError());
        }
        return {
          data: await updateOrderPickupDetails(database.db, {
            organizationId: active.organizationId,
            actorId: active.actorId,
            orderId,
            ...body,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.post('/admin/orders/:orderId/pickup-ready', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'fulfillment.manage');
    const key = request.headers['idempotency-key'];
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    if (typeof key !== 'string' || !key.trim())
      return reply
        .code(422)
        .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
    try {
      const orderId = (request.params as { orderId: string }).orderId;
      const scopedLocations = await getOrderScopedLocationIds(database.db, {
        organizationId: active.organizationId,
        orderId,
      });
      if (scopedLocations.some((locId) => !canAccessLocation(active, 'fulfillment.manage', locId))) {
        return reply.code(403).send(locationScopeError());
      }
      return {
        data: await markPickupReady(database.db, {
          organizationId: active.organizationId,
          actorId: active.actorId,
          orderId,
          idempotencyKey: key,
        }),
      };
    } catch (caught) {
      if (caught instanceof DeliveryDomainError) {
        const status =
          caught.code === 'NOT_FOUND' ? 404 : caught.code === 'VALIDATION_FAILED' ? 422 : 409;
        return reply.code(status).send({ error: { code: caught.code, message: caught.message } });
      }
      return sendError(reply, caught);
    }
  });

  app.post(
    '/admin/orders/:orderId/pickup-handover',
    {
      schema: {
        body: Type.Object({
          expectedOrderVersion: Type.Optional(Type.Integer({ minimum: 1 })),
          collectedByName: Type.Optional(Type.String({ maxLength: 160 })),
          collectedByPhone: Type.Optional(Type.String({ maxLength: 40 })),
          note: Type.Optional(Type.String({ maxLength: 500 })),
          collectPaymentNow: Type.Optional(Type.Boolean()),
          collectedAmount: Type.Optional(
            Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          ),
          paymentReference: Type.Optional(Type.String({ maxLength: 120 })),
          financialAccountId: Type.Optional(Type.String({ minLength: 1 })),
        }),
      },
    },
    async (request, reply) => {
      const deliveryAuth = await admin(database, auth, request.headers, 'delivery.dispatch');
      const authCapability = deliveryAuth ? 'delivery.dispatch' : 'fulfillment.dispatch';
      const active =
        deliveryAuth ?? (await admin(database, auth, request.headers, 'fulfillment.dispatch'));
      const key = request.headers['idempotency-key'];
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      if (typeof key !== 'string' || !key.trim())
        return reply
          .code(422)
          .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
      try {
        const orderId = (request.params as { orderId: string }).orderId;
        const scopedLocations = await getOrderScopedLocationIds(database.db, {
          organizationId: active.organizationId,
          orderId,
        });
        if (scopedLocations.some((locId) => !canAccessLocation(active, authCapability, locId))) {
          return reply.code(403).send(locationScopeError());
        }
        const body = request.body as Omit<
          Parameters<typeof handOverCustomerPickup>[1],
          'organizationId' | 'actorId' | 'orderId' | 'idempotencyKey'
        >;
        if (body.collectPaymentNow) {
          const canCollect = await admin(database, auth, request.headers, 'payments.verify');
          if (!canCollect) {
            return reply.code(403).send({
              error: {
                code: 'FORBIDDEN',
                message: 'payments.verify capability is required to collect payment during handover.',
              },
            });
          }
          if (body.financialAccountId) {
            const canPost = await admin(
              database,
              auth,
              request.headers,
              'finance.cash.record_manual',
            );
            if (!canPost) {
              return reply.code(403).send({
                error: {
                  code: 'FORBIDDEN',
                  message:
                    'finance.cash.record_manual capability is required to post pickup cash to a financial account.',
                },
              });
            }
          }
        }
        return {
          data: await handOverCustomerPickup(database.db, {
            organizationId: active.organizationId,
            actorId: active.actorId,
            orderId: (request.params as { orderId: string }).orderId,
            idempotencyKey: key,
            ...body,
          }),
        };
      } catch (caught) {
        if (caught instanceof DeliveryDomainError) {
          const status =
            caught.code === 'NOT_FOUND' ? 404 : caught.code === 'VALIDATION_FAILED' ? 422 : 409;
          return reply.code(status).send({ error: { code: caught.code, message: caught.message } });
        }
        return sendError(reply, caught);
      }
    },
  );
}

