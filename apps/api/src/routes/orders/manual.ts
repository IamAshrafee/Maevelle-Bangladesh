import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { DatabaseClient } from '@maevelle/database';
import {
  addOrderNote,
  createManualOrder,
  getManualOrderDeliveryRates,
  listManualOrderLocations,
  searchManualOrderCustomers,
  searchManualOrderVariants,
  validateManualOrderCoupon,
} from '@maevelle/database/orders';
import {
  listPaymentMethods,
  submitManualPayment,
} from '@maevelle/database/payments';
import { locationScopeError, locationScopeIds } from '../../authorization/location-scope.js';
import { maskCustomerEmail, maskCustomerPhone } from '../customer-contact-visibility.js';
import { admin, sendError, type OrderRouteAuth } from './shared.js';

export function registerManualOrderRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: OrderRouteAuth,
): void {
  app.get('/admin/orders/manual/bootstrap', async (request, reply) => {
    const active =
      (await admin(database, auth, request.headers, 'orders.create')) ??
      (await admin(database, auth, request.headers, 'orders.manage'));
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    const allowedLocationIds = locationScopeIds(active, 'orders.create');
    const [locations, paymentMethods, deliveryRates] = await Promise.all([
      listManualOrderLocations(database.db, active.organizationId, allowedLocationIds),
      listPaymentMethods(database.db, active.organizationId, true),
      getManualOrderDeliveryRates(database.db, active.organizationId, 'BDT'),
    ]);
    return {
      data: {
        locations,
        paymentMethods: paymentMethods.map((method) => ({
          ...method,
          instructions: method.instructions ?? {},
        })),
        deliveryRates,
        permissions: {
          canViewSensitiveCustomers: active.capabilities.includes('customers.sensitive.view'),
          canViewCustomerDetails: active.capabilities.includes('customers.view'),
          canViewCosts:
            active.membershipType === 'OWNER' ||
            active.capabilities.includes('costing.view') ||
            active.capabilities.includes('catalog.manage'),
          hasLocationScope: allowedLocationIds !== undefined,
        },
      },
    };
  });

  app.get('/admin/orders/manual/locations', async (request, reply) => {
    const active =
      (await admin(database, auth, request.headers, 'orders.create')) ??
      (await admin(database, auth, request.headers, 'orders.manage'));
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await listManualOrderLocations(
        database.db,
        active.organizationId,
        locationScopeIds(active, 'orders.create'),
      ),
    };
  });

  app.get(
    '/admin/orders/manual/variants',
    {
      schema: {
        querystring: Type.Object({
          locationId: Type.Optional(Type.String({ format: 'uuid' })),
          q: Type.Optional(Type.String({ maxLength: 200 })),
          variantIds: Type.Optional(Type.String({ maxLength: 4000 })),
          currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 6, maximum: 50 })),
        }),
      },
    },
    async (request, reply) => {
      const active =
        (await admin(database, auth, request.headers, 'orders.create')) ??
        (await admin(database, auth, request.headers, 'orders.manage'));
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const query = request.query as {
        locationId?: string;
        q?: string;
        variantIds?: string;
        currency?: string;
        page?: number;
        pageSize?: number;
      };
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const parsedVariantIds = query.variantIds
        ? [
            ...new Set(
              query.variantIds
                .split(',')
                .map((id) => id.trim())
                .filter((id) => uuidPattern.test(id)),
            ),
          ].slice(0, 100)
        : undefined;
      const includeCost =
        active.membershipType === 'OWNER' ||
        active.capabilities.includes('costing.view') ||
        active.capabilities.includes('catalog.manage');
      return {
        data: await searchManualOrderVariants(database.db, {
          organizationId: active.organizationId,
          locationId: query.locationId,
          query: query.q,
          variantIds: parsedVariantIds,
          currency: query.currency,
          includeCost,
          allowedLocationIds: locationScopeIds(active, 'orders.create'),
          page: query.page,
          pageSize: query.pageSize,
        }),
      };
    },
  );

  app.post(
    '/admin/orders/manual/validate-coupon',
    {
      schema: {
        body: Type.Object({
          code: Type.String({ minLength: 1, maxLength: 80 }),
          subtotal: Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          customerId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
        }),
      },
    },
    async (request, reply) => {
      const active =
        (await admin(database, auth, request.headers, 'orders.create')) ??
        (await admin(database, auth, request.headers, 'orders.manage'));
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const body = request.body as {
        code: string;
        subtotal: string;
        customerId?: string | null;
      };
      return {
        data: await validateManualOrderCoupon(database.db, {
          organizationId: active.organizationId,
          code: body.code,
          subtotal: body.subtotal,
          customerId: body.customerId,
        }),
      };
    },
  );

  app.get(
    '/admin/orders/manual/customers',
    {
      schema: {
        querystring: Type.Object({
          q: Type.Optional(Type.String({ maxLength: 160 })),
          mode: Type.Optional(
            Type.Union([
              Type.Literal('search'),
              Type.Literal('duplicate-name'),
              Type.Literal('duplicate-phone'),
            ]),
          ),
          limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 25 })),
        }),
      },
    },
    async (request, reply) => {
      const active =
        (await admin(database, auth, request.headers, 'orders.create')) ??
        (await admin(database, auth, request.headers, 'orders.manage'));
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      const query = request.query as {
        q?: string;
        mode?: 'search' | 'duplicate-name' | 'duplicate-phone';
        limit?: number;
      };
      const canViewSensitive = active.capabilities.includes('customers.sensitive.view');
      const items = await searchManualOrderCustomers(database.db, {
        organizationId: active.organizationId,
        query: query.q,
        mode: query.mode,
        limit: query.limit,
        searchSensitive: canViewSensitive,
      });
      return {
        data: canViewSensitive
          ? items
          : items.map((customer) => ({
              ...customer,
              primaryPhone: maskCustomerPhone(customer.primaryPhone),
              primaryEmail: maskCustomerEmail(customer.primaryEmail),
            })),
      };
    },
  );

  app.post(
    '/admin/orders',
    {
      schema: {
        body: Type.Object({
          customerId: Type.Optional(Type.String({ minLength: 1 })),
          customer: Type.Optional(
            Type.Object({
              name: Type.String({ minLength: 1 }),
              phone: Type.String({ minLength: 1 }),
              email: Type.Optional(Type.String()),
            }),
          ),
          locationId: Type.String({ minLength: 1 }),
          deliveryMethod: Type.Optional(
            Type.Union([Type.Literal('HOME_DELIVERY'), Type.Literal('CUSTOMER_PICKUP')]),
          ),
          pickupLocationId: Type.Optional(Type.String({ minLength: 1 })),
          pickupDetails: Type.Optional(
            Type.Object({
              addressOverride: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
              instructions: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
              recipientName: Type.Optional(Type.Union([Type.String({ maxLength: 160 }), Type.Null()])),
              recipientPhone: Type.Optional(Type.Union([Type.String({ maxLength: 40 }), Type.Null()])),
            }),
          ),
          lines: Type.Array(
            Type.Object({
              variantId: Type.String({ minLength: 1 }),
              quantity: Type.String({
                pattern: '^[1-9]\\d*(?:\\.0{1,4})?$',
              }),
              unitPrice: Type.Optional(
                Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
              ),
              priceOverrideReason: Type.Optional(Type.String({ maxLength: 500 })),
            }),
            { minItems: 1 },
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
              countryCode: Type.String({ pattern: '^[A-Z]{2}$' }),
              saveToCustomer: Type.Optional(Type.Boolean()),
              instructions: Type.Optional(Type.String({ maxLength: 500 })),
            }),
          ),
          deliveryAmount: Type.Optional(
            Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          ),
          deliveryOverrideReason: Type.Optional(Type.String({ maxLength: 500 })),
          discountAmount: Type.Optional(
            Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
          ),
          discountOverrideReason: Type.Optional(Type.String({ maxLength: 500 })),
          discounts: Type.Optional(
            Type.Array(
              Type.Object({
                label: Type.String({ maxLength: 160 }),
                type: Type.Union([Type.Literal('FIXED_AMOUNT'), Type.Literal('PERCENTAGE')]),
                value: Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
                couponCode: Type.Optional(Type.Union([Type.String({ maxLength: 80 }), Type.Null()])),
              }),
              { maxItems: 12 },
            ),
          ),
          initialNote: Type.Optional(Type.String({ maxLength: 4000 })),
          isGift: Type.Optional(Type.Boolean()),
          giftMessage: Type.Optional(Type.String({ maxLength: 300 })),
          hidePricesOnParcel: Type.Optional(Type.Boolean()),
          advancePayment: Type.Optional(
            Type.Object({
              customerReference: Type.String({ minLength: 1, maxLength: 120 }),
              payerReference: Type.Optional(Type.String({ maxLength: 40 })),
              claimedAmount: Type.Optional(
                Type.String({ pattern: '^(?:0|[1-9]\\d*)(?:\\.\\d{1,4})?$' }),
              ),
            }),
          ),
          paymentMethod: Type.Union([
            Type.Literal('COD'),
            Type.Literal('BKASH_MANUAL'),
            Type.Literal('NAGAD_MANUAL'),
          ]),
          salesChannel: Type.Union([
            Type.Literal('ADMIN'),
            Type.Literal('FACEBOOK'),
            Type.Literal('INSTAGRAM'),
            Type.Literal('WHATSAPP'),
            Type.Literal('PHONE'),
            Type.Literal('EXTERNAL_API'),
            Type.Literal('IMPORT'),
          ]),
          currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
        }),
      },
    },
    async (request, reply) => {
      const active = await admin(database, auth, request.headers, 'orders.create');
      const key = request.headers['idempotency-key'];
      if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
      if (typeof key !== 'string' || !key.trim())
        return reply
          .code(422)
          .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
      const allowedLocationIds = locationScopeIds(active, 'orders.create');
      try {
        const body = request.body as Omit<
          Parameters<typeof createManualOrder>[1],
          'organizationId' | 'actorId' | 'idempotencyKey' | 'allowedLocationIds'
        > & {
          advancePayment?: {
            customerReference: string;
            payerReference?: string;
            claimedAmount?: string;
          };
        };
        if (allowedLocationIds !== undefined && !allowedLocationIds.includes(body.locationId)) {
          return reply.code(403).send(locationScopeError());
        }
        if (
          body.deliveryMethod === 'CUSTOMER_PICKUP' &&
          body.pickupLocationId &&
          allowedLocationIds !== undefined &&
          !allowedLocationIds.includes(body.pickupLocationId)
        ) {
          return reply.code(403).send(locationScopeError());
        }
        const { advancePayment, ...orderInput } = body;
        const order = await createManualOrder(database.db, {
          organizationId: active.organizationId,
          actorId: active.actorId,
          ...(allowedLocationIds !== undefined ? { allowedLocationIds } : {}),
          ...orderInput,
          idempotencyKey: key,
        });

        let advancePaymentWarning: string | undefined;
        if (advancePayment?.customerReference.trim()) {
          if (order.paymentMethod === 'COD') {
            const parts = [
              `Ref/TrxID: ${advancePayment.customerReference.trim()}`,
              advancePayment.claimedAmount ? `Amount: ${advancePayment.claimedAmount}` : null,
              advancePayment.payerReference ? `From: ${advancePayment.payerReference.trim()}` : null,
            ].filter(Boolean);
            await addOrderNote(database.db, {
              organizationId: active.organizationId,
              actorId: active.actorId,
              orderId: order.id,
              noteType: 'INTERNAL',
              body: `[Advance Payment Memo - verify manually] ${parts.join(' · ')}`,
            });
          } else {
            try {
              await submitManualPayment(database.db, {
                organizationId: active.organizationId,
                orderId: order.id,
                customerReference: advancePayment.customerReference.trim(),
                ...(advancePayment.payerReference?.trim()
                  ? { payerReference: advancePayment.payerReference.trim() }
                  : {}),
                ...(advancePayment.claimedAmount?.trim()
                  ? { claimedAmount: advancePayment.claimedAmount.trim() }
                  : {}),
                idempotencyKey: `manual-order-advance:${key}`,
              });
            } catch (paymentError) {
              advancePaymentWarning =
                paymentError instanceof Error
                  ? paymentError.message
                  : 'Advance payment claim could not be recorded automatically.';
              await addOrderNote(database.db, {
                organizationId: active.organizationId,
                actorId: active.actorId,
                orderId: order.id,
                noteType: 'INTERNAL',
                body: `[Advance Payment Memo - auto-claim failed: ${advancePaymentWarning}] Ref/TrxID: ${advancePayment.customerReference.trim()}${advancePayment.claimedAmount ? ` · Amount: ${advancePayment.claimedAmount}` : ''}`,
              });
            }
          }
        }

        return reply.code(201).send({
          data: advancePaymentWarning ? { ...order, advancePaymentWarning } : order,
        });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );

}
