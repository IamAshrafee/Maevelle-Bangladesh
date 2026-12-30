import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import {
  bulkConfirmOrders,
  bulkUpdateOrderTags,
  getOrderQueueSummary,
  listOrders,
} from '@maevelle/database/orders';
import { maskCustomerEmail, maskCustomerPhone } from '../customer-contact-visibility.js';
import { admin, sendError, type OrderListQuery, type OrderRouteAuth } from './shared.js';

export function registerOrderAdminListRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: OrderRouteAuth,
): void {
  app.get(
    '/admin/orders',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          q: Type.Optional(Type.String()),
          status: Type.Optional(
            Type.Union([
              Type.Literal('PENDING'),
              Type.Literal('CONFIRMED'),
              Type.Literal('ON_HOLD'),
              Type.Literal('COMPLETED'),
              Type.Literal('CANCELLED'),
            ]),
          ),
          paymentStatus: Type.Optional(
            Type.Union([
              Type.Literal('UNPAID'),
              Type.Literal('PAYMENT_PENDING'),
              Type.Literal('PARTIALLY_PAID'),
              Type.Literal('PAID'),
              Type.Literal('PARTIALLY_REFUNDED'),
              Type.Literal('REFUNDED'),
              Type.Literal('EXPIRED'),
              Type.Literal('CANCELLED'),
            ]),
          ),
          fulfillmentStatus: Type.Optional(
            Type.Union([
              Type.Literal('UNFULFILLED'),
              Type.Literal('PARTIALLY_FULFILLED'),
              Type.Literal('IN_PROGRESS'),
              Type.Literal('FULFILLED'),
              Type.Literal('CANCELLED'),
            ]),
          ),
          deliveryStatus: Type.Optional(
            Type.Union([
              Type.Literal('NOT_STARTED'),
              Type.Literal('PENDING'),
              Type.Literal('READY_FOR_PICKUP'),
              Type.Literal('IN_TRANSIT'),
              Type.Literal('PARTIALLY_DELIVERED'),
              Type.Literal('DELIVERED'),
              Type.Literal('FAILED'),
              Type.Literal('CANCELLED'),
            ]),
          ),
          deliveryMethod: Type.Optional(
            Type.Union([Type.Literal('HOME_DELIVERY'), Type.Literal('CUSTOMER_PICKUP')]),
          ),
          paymentMethod: Type.Optional(
            Type.Union([
              Type.Literal('COD'),
              Type.Literal('BKASH_MANUAL'),
              Type.Literal('NAGAD_MANUAL'),
            ]),
          ),
          salesChannel: Type.Optional(
            Type.Union([
              Type.Literal('STOREFRONT'),
              Type.Literal('ADMIN'),
              Type.Literal('FACEBOOK'),
              Type.Literal('INSTAGRAM'),
              Type.Literal('WHATSAPP'),
              Type.Literal('PHONE'),
              Type.Literal('EXTERNAL_API'),
              Type.Literal('IMPORT'),
            ]),
          ),
          source: Type.Optional(Type.Union([Type.Literal('STOREFRONT'), Type.Literal('MANUAL')])),
          isGift: Type.Optional(Type.Union([Type.Boolean(), Type.Literal('true'), Type.Literal('false')])),
          unpaidOnly: Type.Optional(Type.Union([Type.Boolean(), Type.Literal('true'), Type.Literal('false')])),
          pickupLocationId: Type.Optional(Type.String({ format: 'uuid' })),
          sort: Type.Optional(
            Type.Union([
              Type.Literal('newest'),
              Type.Literal('oldest'),
              Type.Literal('total_desc'),
              Type.Literal('total_asc'),
            ]),
          ),
          from: Type.Optional(Type.String({ format: 'date-time' })),
          to: Type.Optional(Type.String({ format: 'date-time' })),
          customerId: Type.Optional(Type.String()),
          tagId: Type.Optional(Type.String({ format: 'uuid' })),
          riskLevel: Type.Optional(
            Type.Union([
              Type.Literal('INSUFFICIENT_HISTORY'),
              Type.Literal('LOW'),
              Type.Literal('MODERATE'),
              Type.Literal('ELEVATED'),
            ]),
          ),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.view');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const { isGift: rawIsGift, unpaidOnly: rawUnpaidOnly, ...restQuery } = request.query as Omit<
        OrderListQuery,
        'isGift' | 'unpaidOnly'
      > & {
        isGift?: boolean | 'true' | 'false';
        unpaidOnly?: boolean | 'true' | 'false';
      };
      const isGift =
        rawIsGift === true || rawIsGift === 'true'
          ? true
          : rawIsGift === false || rawIsGift === 'false'
            ? false
            : undefined;
      const unpaidOnly =
        rawUnpaidOnly === true || rawUnpaidOnly === 'true' ? true : undefined;
      const canViewSensitive =
        active.membershipType === 'OWNER' ||
        active.capabilities.includes('customers.sensitive.view');
      const query: OrderListQuery = {
        ...restQuery,
        ...(isGift !== undefined ? { isGift } : {}),
        ...(unpaidOnly !== undefined ? { unpaidOnly } : {}),
        searchSensitive: canViewSensitive,
      };
      const result = await listOrders(database.db, active.organizationId, query);
      const items = canViewSensitive
        ? result.data.map((item) => ({ ...item, piiMasked: false }))
        : result.data.map((item) => ({
            ...item,
            customerPhone: maskCustomerPhone(item.customerPhone) ?? 'Hidden',
            customerEmail: maskCustomerEmail(item.customerEmail),
            piiMasked: true,
          }));
      return {
        data: {
          items,
          totalCount: result.pagination.totalItems,
          pagination: result.pagination,
        },
      };
    },
  );
  app.get('/admin/orders/summary', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const summary = await getOrderQueueSummary(database.db, active.organizationId);
    return { data: summary };
  });
  app.post(
    '/admin/orders/bulk/confirm',
    {
      schema: {
        body: Type.Object({
          orders: Type.Array(
            Type.Object({
              orderId: Type.String({ format: 'uuid' }),
              expectedVersion: Type.Integer({ minimum: 1 }),
            }),
            { minItems: 1, maxItems: 50 },
          ),
          reason: Type.Optional(Type.String({ maxLength: 500 })),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const body = request.body as {
        orders: { orderId: string; expectedVersion: number }[];
        reason?: string;
      };
      try {
        const result = await bulkConfirmOrders(database.db, {
          organizationId: active.organizationId,
          actorId: active.actorId,
          orders: body.orders,
          ...(body.reason ? { reason: body.reason } : {}),
        });
        return { data: result };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/admin/orders/bulk/tags',
    {
      schema: {
        body: Type.Object({
          orderIds: Type.Array(Type.String({ format: 'uuid' }), { minItems: 1, maxItems: 100 }),
          tagId: Type.String({ format: 'uuid' }),
          operation: Type.Union([Type.Literal('ASSIGN'), Type.Literal('REMOVE')]),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.manage');
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const body = request.body as {
        orderIds: string[];
        tagId: string;
        operation: 'ASSIGN' | 'REMOVE';
      };
      try {
        const result = await bulkUpdateOrderTags(database.db, {
          organizationId: active.organizationId,
          actorId: active.actorId,
          orderIds: body.orderIds,
          tagId: body.tagId,
          operation: body.operation,
        });
        return { data: result };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
}
