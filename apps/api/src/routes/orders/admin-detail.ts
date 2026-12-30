import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  addOrderNote,
  assignTagToOrder,
  cancelOrder,
  cancelOrderLine,
  completeOrder,
  createOrderTag,
  evaluateOrderDeliveryRisk,
  getOrderTimeline,
  getOrderWorkspace,
  listOrderTags,
  listOrderVerifications,
  recordOrderVerification,
  removeTagFromOrder,
  resumeOrderFromHold,
  updateOrderCustomerContact,
  updateOrderDeliveryAddress,
  updateOrderGiftOptions,
  updateOrderStatus,
} from '@maevelle/database/orders';
import { getOrderLinesReviewState } from '@maevelle/database/reviews';
import { maskCustomerEmail, maskCustomerPhone } from '../customer-contact-visibility.js';
import { admin, encryptionKey, sendError, type OrderRouteAuth } from './shared.js';

export function registerOrderAdminDetailRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: OrderRouteAuth,
  config?: RuntimeConfig,
): void {
  app.get('/admin/orders/:orderId/workspace', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const caps = new Set(active.capabilities);
    const isOwner = active.membershipType === 'OWNER';
    const permissions = {
      canManageOrders: isOwner || caps.has('orders.manage'),
      canViewSensitiveCustomers: isOwner || caps.has('customers.sensitive.view'),
      canViewCustomers: isOwner || caps.has('customers.view'),
      canViewUnitEconomics: isOwner || caps.has('costing.view'),
      canViewPayments: isOwner || caps.has('payments.view') || caps.has('payments.manage'),
      canVerifyPayments: isOwner || caps.has('payments.verify'),
      canViewRefunds: isOwner || caps.has('refunds.view') || caps.has('refunds.manage'),
      canManageRefunds: isOwner || caps.has('refunds.manage'),
      canViewInventory: isOwner || caps.has('inventory.view'),
      canManageFulfillment: isOwner || caps.has('fulfillment.manage'),
      canDispatchFulfillment: isOwner || caps.has('fulfillment.dispatch'),
      canDispatchDelivery: isOwner || caps.has('delivery.dispatch'),
      canRecordCash: isOwner || caps.has('finance.cash.record_manual'),
      canViewReturns: isOwner || caps.has('returns.view') || caps.has('returns.manage'),
      canManageReturns: isOwner || caps.has('returns.manage'),
      canViewNotifications: isOwner || caps.has('notifications.view'),
      canSendNotifications: isOwner || caps.has('notifications.send'),
    };
    try {
      return {
        data: await getOrderWorkspace(database.db, {
          organizationId: active.organizationId,
          orderId: (request.params as { orderId: string }).orderId,
          permissions,
          maskPhone: (value) => maskCustomerPhone(value) ?? 'Hidden',
          maskEmail: maskCustomerEmail,
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.patch(
    '/admin/orders/:orderId/gift',
    {
      schema: {
        body: Type.Object({
          expectedVersion: Type.Integer({ minimum: 1 }),
          isGift: Type.Boolean(),
          giftMessage: Type.Optional(Type.Union([Type.String({ maxLength: 300 }), Type.Null()])),
          hidePricesOnParcel: Type.Optional(Type.Boolean()),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const body = request.body as {
        expectedVersion: number;
        isGift: boolean;
        giftMessage?: string | null;
        hidePricesOnParcel?: boolean;
      };
      try {
        return {
          data: await updateOrderGiftOptions(database.db, {
            organizationId: active.organizationId,
            orderId: (request.params as { orderId: string }).orderId,
            actorId: active.actorId,
            expectedVersion: body.expectedVersion,
            isGift: body.isGift,
            ...(body.giftMessage !== undefined ? { giftMessage: body.giftMessage } : {}),
            ...(body.hidePricesOnParcel !== undefined
              ? { hidePricesOnParcel: body.hidePricesOnParcel }
              : {}),
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.get('/admin/orders/:orderId/review-state', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      return {
        data: await getOrderLinesReviewState(
          database.db,
          active.organizationId,
          (request.params as { orderId: string }).orderId,
        ),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.get(
    '/admin/orders/:orderId/timeline',
    {
      schema: {
        querystring: Type.Object({
          category: Type.Optional(Type.String({ maxLength: 32 })),
          q: Type.Optional(Type.String({ maxLength: 120 })),
          sort: Type.Optional(Type.Union([Type.Literal('asc'), Type.Literal('desc')])),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.view');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const params = request.params as { orderId: string };
        const query = request.query as { category?: string; q?: string; sort?: 'asc' | 'desc' };
        let events = [
          ...(await getOrderTimeline(database.db, {
            organizationId: active.organizationId,
            orderId: params.orderId,
          })),
        ];
        if (query.category && query.category !== 'ALL') {
          events = events.filter((e) => e.category === query.category);
        }
        const search = query.q?.trim().toLowerCase();
        if (search) {
          events = events.filter(
            (e) =>
              e.title.toLowerCase().includes(search) ||
              (e.description?.toLowerCase().includes(search) ?? false) ||
              (e.actorName?.toLowerCase().includes(search) ?? false) ||
              e.eventType.toLowerCase().includes(search),
          );
        }
        if (query.sort === 'desc') {
          events.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
        }
        return { data: events };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.get('/admin/orders/:orderId/risk-assessment', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      const params = request.params as { orderId: string };
      const encKey = encryptionKey(config);
      return {
        data: await evaluateOrderDeliveryRisk(database.db, {
          organizationId: active.organizationId,
          orderId: params.orderId,
          ...(encKey ? { encryptionKey: encKey } : {}),
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.post('/admin/orders/:orderId/risk-assessment/refresh', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.manage');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      const params = request.params as { orderId: string };
      const encKey = encryptionKey(config);
      return {
        data: await evaluateOrderDeliveryRisk(database.db, {
          organizationId: active.organizationId,
          orderId: params.orderId,
          forceRefresh: true,
          ...(encKey ? { encryptionKey: encKey } : {}),
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.get('/admin/orders/:orderId/verifications', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      const params = request.params as { orderId: string };
      return {
        data: await listOrderVerifications(database.db, {
          organizationId: active.organizationId,
          orderId: params.orderId,
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.post(
    '/admin/orders/:orderId/verifications',
    {
      schema: {
        body: Type.Object({
          verificationType: Type.Union([
            Type.Literal('PHONE_CALL'),
            Type.Literal('WHATSAPP_MESSAGE'),
            Type.Literal('SMS_CONFIRMATION'),
            Type.Literal('FRAUD_RISK_REVIEW'),
            Type.Literal('MANUAL_APPROVAL'),
          ]),
          outcome: Type.Union([
            Type.Literal('CONFIRMED'),
            Type.Literal('UNREACHABLE'),
            Type.Literal('WRONG_NUMBER'),
            Type.Literal('CANCEL_REQUESTED'),
            Type.Literal('ADDRESS_CORRECTION_REQUESTED'),
            Type.Literal('FLAGGED_SUSPICIOUS'),
            Type.Literal('APPROVED_OVERRIDE'),
          ]),
          notes: Type.Optional(Type.String({ maxLength: 2000 })),
          riskSnapshot: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const params = request.params as { orderId: string };
        const body = request.body as Parameters<typeof recordOrderVerification>[1] & {
          verificationType: Parameters<typeof recordOrderVerification>[1]['verificationType'];
          outcome: Parameters<typeof recordOrderVerification>[1]['outcome'];
          notes?: string;
          riskSnapshot?: Record<string, unknown>;
        };
        const verification = await recordOrderVerification(database.db, {
          organizationId: active.organizationId,
          orderId: params.orderId,
          actorId: active.actorId,
          verificationType: body.verificationType,
          outcome: body.outcome,
          ...(body.notes ? { notes: body.notes } : {}),
          ...(body.riskSnapshot ? { riskSnapshot: body.riskSnapshot } : {}),
        });
        return reply.code(201).send({ data: verification });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/:orderId/status',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          status: Type.Union([Type.Literal('CONFIRMED'), Type.Literal('ON_HOLD')]),
          reason: Type.Optional(Type.String()),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = request.body as {
          version: number;
          status: 'CONFIRMED' | 'ON_HOLD';
          reason?: string;
        };
        return {
          data: await updateOrderStatus(database.db, {
            ...active,
            orderId: (request.params as { orderId: string }).orderId,
            expectedVersion: body.version,
            nextStatus: body.status,
            ...(body.reason ? { reason: body.reason } : {}),
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/:orderId/delivery-address',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          reason: Type.String({ minLength: 1, maxLength: 1000 }),
          address: Type.Object({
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
        const body = request.body as {
          version: number;
          reason: string;
          address: Parameters<typeof updateOrderDeliveryAddress>[1]['address'];
        };
        return {
          data: await updateOrderDeliveryAddress(database.db, {
            ...active,
            orderId: (request.params as { orderId: string }).orderId,
            expectedVersion: body.version,
            reason: body.reason,
            address: body.address,
            idempotencyKey: key,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/:orderId/lines/:orderLineId/cancel',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          reasonCode: Type.String({ minLength: 1, maxLength: 100 }),
          reasonText: Type.Optional(Type.String({ maxLength: 1000 })),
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
        const params = request.params as { orderId: string; orderLineId: string };
        const body = request.body as {
          version: number;
          reasonCode: string;
          reasonText?: string;
        };
        return {
          data: await cancelOrderLine(database.db, {
            ...active,
            orderId: params.orderId,
            orderLineId: params.orderLineId,
            expectedVersion: body.version,
            reasonCode: body.reasonCode,
            ...(body.reasonText ? { reasonText: body.reasonText } : {}),
            idempotencyKey: key,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/:orderId/cancel',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          reasonCode: Type.String({ minLength: 1 }),
          reasonText: Type.Optional(Type.String()),
          initiatedBy: Type.Optional(
            Type.Union([
              Type.Literal('CUSTOMER'),
              Type.Literal('MERCHANT'),
              Type.Literal('SYSTEM'),
            ]),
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
        const body = request.body as {
          version: number;
          reasonCode: string;
          reasonText?: string;
          initiatedBy?: 'CUSTOMER' | 'MERCHANT' | 'SYSTEM';
        };
        return {
          data: await cancelOrder(database.db, {
            ...active,
            orderId: (request.params as { orderId: string }).orderId,
            expectedVersion: body.version,
            reasonCode: body.reasonCode,
            ...(body.reasonText ? { reasonText: body.reasonText } : {}),
            ...(body.initiatedBy ? { initiatedBy: body.initiatedBy } : {}),
            idempotencyKey: key,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/:orderId/resume',
    {
      schema: { body: Type.Object({ version: Type.Integer({ minimum: 1 }) }) },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active)
        return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      try {
        return {
          data: await resumeOrderFromHold(database.db, {
            ...active,
            orderId: (request.params as { orderId: string }).orderId,
            expectedVersion: (request.body as { version: number }).version,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.post(
    '/admin/orders/:orderId/complete',
    {
      schema: {
        body: Type.Optional(
          Type.Object({
            manualReason: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })),
          }),
        ),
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
        const body = (request.body as { manualReason?: string } | undefined) ?? {};
        return {
          data: await completeOrder(database.db, {
            organizationId: active.organizationId,
            orderId: (request.params as { orderId: string }).orderId,
            actorId: active.actorId,
            idempotencyKey: key,
            manualReason: body.manualReason,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.post(
    '/admin/orders/:orderId/customer-contact',
    {
      schema: {
        body: Type.Object({
          displayName: Type.String({ minLength: 1 }),
          phone: Type.String({ minLength: 1 }),
          email: Type.Optional(Type.String()),
          reason: Type.String({ minLength: 1, maxLength: 1000 }),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      const key = request.headers['idempotency-key'];
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = request.body as {
          displayName: string;
          phone: string;
          email?: string;
          reason: string;
        };
        return {
          data: await updateOrderCustomerContact(database.db, {
            organizationId: active.organizationId,
            orderId: (request.params as { orderId: string }).orderId,
            actorId: active.actorId,
            displayName: body.displayName,
            phone: body.phone,
            email: body.email,
            reason: body.reason,
            ...(typeof key === 'string' && key.trim() ? { idempotencyKey: key } : {}),
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.get('/admin/orders/tags', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return { data: await listOrderTags(database.db, active.organizationId) };
  });

  app.post(
    '/admin/orders/tags',
    {
      schema: {
        body: Type.Object({
          label: Type.String({ minLength: 1 }),
          color: Type.Optional(Type.String()),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        return reply.code(201).send({
          data: await createOrderTag(database.db, {
            organizationId: active.organizationId,
            ...(request.body as { label: string; color?: string }),
          }),
        });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

  app.post('/admin/orders/:orderId/tags/:tagId', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.manage');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = request.params as { orderId: string; tagId: string };
    try {
      await assignTagToOrder(database.db, {
        organizationId: active.organizationId,
        orderId: params.orderId,
        tagId: params.tagId,
        actorId: active.actorId,
      });
      return reply.code(204).send();
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

  app.delete('/admin/orders/:orderId/tags/:tagId', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.manage');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = request.params as { orderId: string; tagId: string };
    try {
      await removeTagFromOrder(database.db, {
        organizationId: active.organizationId,
        orderId: params.orderId,
        tagId: params.tagId,
        actorId: active.actorId,
      });
      return reply.code(204).send();
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.post(
    '/admin/orders/:orderId/notes',
    {
      schema: {
        body: Type.Object({
          noteType: Type.Union([Type.Literal('INTERNAL'), Type.Literal('CUSTOMER_VISIBLE')]),
          body: Type.String({ minLength: 1, maxLength: 4000 }),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active)
        return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      try {
        return reply.code(201).send({
          data: await addOrderNote(database.db, {
            ...active,
            orderId: (request.params as { orderId: string }).orderId,
            ...(request.body as { noteType: 'INTERNAL' | 'CUSTOMER_VISIBLE'; body: string }),
          }),
        });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

}
