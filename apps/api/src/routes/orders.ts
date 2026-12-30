import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';

import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  bulkConfirmOrders,
  bulkUpdateOrderTags,
  cancelOrder,
  cancelOrderLine,
  createDeliveryPricingRule,
  getCheckout,
  getAvailableCheckoutPaymentMethods,
  getOrderForAdmin,
  getOrderQueueSummary,
  getOrderWorkspace,
  updateOrderGiftOptions,
  getOrderForCheckout,
  getOrderForCheckoutContext,
  getOrderPublicTracking,
  listDeliveryPricingRules,
  listOrders,
  OrderDomainError,
  placeOrder,
  refreshCheckout,
  simulateDeliveryPricingRuleQuote,
  updateCheckoutAddress,
  updateCheckoutContact,
  updateCheckoutPaymentMethod,
  updateDeliveryPricingRule,
  updateOrderStatus,
  updateOrderDeliveryAddress,
  convertOrderDeliveryMethod,
  getOrderScopedLocationIds,
  updateOrderPickupDetails,
  createManualOrder,
  getManualOrderDeliveryRates,
  listManualOrderLocations,
  searchManualOrderVariants,
  searchManualOrderCustomers,
  validateManualOrderCoupon,
  addOrderNote,
  resumeOrderFromHold,
  completeOrder,
  updateOrderCustomerContact,
  listOrderTags,
  createOrderTag,
  assignTagToOrder,
  removeTagFromOrder,
  getOrderTimeline,
  evaluateOrderDeliveryRisk,
  listOrderVerifications,
  recordOrderVerification,
} from '@maevelle/database/orders';
import {
  getOrderPaymentInstructions,
  listPaymentMethods,
  PaymentDomainError,
  submitManualPayment,
  type PaymentMethodCode,
} from '@maevelle/database/payments';
import {
  DeliveryDomainError,
  getPublicOrderFulfillmentStatus,
  handOverCustomerPickup,
  markPickupReady,
} from '@maevelle/database/delivery';
import { getOrderLinesReviewState } from '@maevelle/database/reviews';
import {
  findActiveAdminContext,
  incrementAuthStorageValue,
  isCheckoutEnabledForToken,
} from '@maevelle/database/platform';
import { resolveStorefrontContext } from '@maevelle/database/storefront';

import type { createAuth } from '../auth/auth.js';
import { rateLimitClientIp } from '../rate-limit-client.js';

import { checkoutCartContext } from './checkout-cart-context.js';
import { containLegacyCheckoutRoutes } from './checkout-legacy.js';
import { maskCustomerEmail, maskCustomerPhone } from './customer-contact-visibility.js';
import { canAccessLocation, locationScopeError, locationScopeIds } from '../authorization/location-scope.js';
import type { CartShopperResolver } from './cart-context.js';
const checkoutCookie = 'maevelle_checkout';
// A nullable UUID must preserve null without coercing it through a string branch.
const deliveryPricingArea = Type.Optional(
  Type.Unsafe<string | null>({ type: ['string', 'null'], format: 'uuid' }),
);
type Auth = ReturnType<typeof createAuth>;
type OrderListQuery = NonNullable<Parameters<typeof listOrders>[2]>;

function token(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const cookie = headers.cookie;
  const source = Array.isArray(cookie) ? cookie[0] : cookie;
  return source
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
function sendError(
  reply: { code(status: number): { send(value: unknown): unknown } },
  caught: unknown,
) {
  if (!(caught instanceof OrderDomainError) && !(caught instanceof PaymentDomainError))
    throw caught;
  const status =
    caught.code === 'NOT_FOUND'
      ? 404
      : [
            'CHECKOUT_CHANGED',
            'CHECKOUT_COMPLETED',
            'STALE_VERSION',
            'IDEMPOTENCY_CONFLICT',
            'PAYMENT_ATTEMPT_ALREADY_REVIEWED',
            'DUPLICATE_EXTERNAL_TRANSACTION',
            'REFUND_ALREADY_COMPLETED',
          ].includes(caught.code)
        ? 409
        : caught.code === 'OUT_OF_STOCK' || caught.code === 'REFUND_EXCEEDS_REFUNDABLE'
          ? 422
          : 422;
  return reply.code(status).send({
    error: {
      code: caught.code,
      message: caught.message,
      ...(caught instanceof OrderDomainError && caught.checkout
        ? { checkout: caught.checkout }
        : {}),
    },
  });
}
function headers(value: Record<string, string | string[] | undefined>): Headers {
  return new Headers(
    Object.entries(value).flatMap(([name, header]) =>
      typeof header === 'string' ? [[name, header]] : [],
    ),
  );
}
function encryptionKey(config?: RuntimeConfig) {
  if (!config?.authEncryptionKey) return undefined;
  return {
    id: 'runtime-auth-key',
    value: Buffer.from(config.authEncryptionKey, 'base64'),
  };
}
async function admin(
  database: DatabaseClient,
  auth: Auth,
  requestHeaders: Record<string, string | string[] | undefined>,
  capability: string,
) {
  const session = await auth.api.getSession({ headers: headers(requestHeaders) });
  if (!session?.user?.id) return undefined;
  const context = await findActiveAdminContext(database.db, session.user.id, {
    requiredCapability: capability,
    ...(typeof requestHeaders['x-organization-id'] === 'string'
      ? { organizationId: requestHeaders['x-organization-id'] }
      : {}),
  });
  return context ? { ...context, actorId: session.user.id } : undefined;
}
const contactSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  phone: Type.String({ minLength: 7 }),
  email: Type.Optional(Type.String()),
});
const addressSchema = Type.Object({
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
});

export function registerOrderRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
  config?: RuntimeConfig,
  resolveShopper?: CartShopperResolver,
): void {
  containLegacyCheckoutRoutes(app, database, config);
  const cartTokens = checkoutCartContext(app, database, config, resolveShopper);
  app.get('/storefront/v1/checkouts/current', async (request, reply) => {
    const checkoutToken = token(request.headers, checkoutCookie);
    const cartToken = cartTokens.get(request);
    if (!checkoutToken || !cartToken)
      return reply
        .code(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
    try {
      return { data: await getCheckout(database.db, { checkoutToken, cartToken }) };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.put(
    '/storefront/v1/checkouts/current/contact',
    {
      schema: {
        body: Type.Intersect([
          contactSchema,
          Type.Object({ version: Type.Integer({ minimum: 1 }) }),
        ]),
      },
    },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const cartToken = cartTokens.get(request);
      if (!checkoutToken || !cartToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
      try {
        const body = request.body as {
          version: number;
          name: string;
          phone: string;
          email?: string;
        };
        return {
          data: await updateCheckoutContact(database.db, {
            checkoutToken,
            cartToken,
            expectedVersion: body.version,
            contact: {
              name: body.name,
              phone: body.phone,
              ...(body.email ? { email: body.email } : {}),
            },
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.put(
    '/storefront/v1/checkouts/current/address',
    {
      schema: {
        body: Type.Intersect([
          addressSchema,
          Type.Object({ version: Type.Integer({ minimum: 1 }) }),
        ]),
      },
    },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const cartToken = cartTokens.get(request);
      if (!checkoutToken || !cartToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
      try {
        const body = request.body as { version: number } & Parameters<
          typeof updateCheckoutAddress
        >[1]['address'];
        return {
          data: await updateCheckoutAddress(database.db, {
            checkoutToken,
            cartToken,
            expectedVersion: body.version,
            address: body,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.get('/storefront/v1/checkouts/current/payment-methods', async (request, reply) => {
    const checkoutToken = token(request.headers, checkoutCookie);
    const cartToken = cartTokens.get(request);
    if (!checkoutToken || !cartToken)
      return reply
        .code(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
    try {
      return {
        data: await getAvailableCheckoutPaymentMethods(database.db, { checkoutToken, cartToken }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.put(
    '/storefront/v1/checkouts/current/payment-method',
    {
      schema: {
        body: Type.Object({
          version: Type.Integer({ minimum: 1 }),
          paymentMethod: Type.Union([
            Type.Literal('COD'),
            Type.Literal('BKASH_MANUAL'),
            Type.Literal('NAGAD_MANUAL'),
          ]),
        }),
      },
    },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const cartToken = cartTokens.get(request);
      if (!checkoutToken || !cartToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
      try {
        const body = request.body as { version: number; paymentMethod: PaymentMethodCode };
        return {
          data: await updateCheckoutPaymentMethod(database.db, {
            checkoutToken,
            cartToken,
            expectedVersion: body.version,
            paymentMethod: body.paymentMethod,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/storefront/v1/checkouts/current/refresh',
    { schema: { body: Type.Object({ version: Type.Integer({ minimum: 1 }) }) } },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const cartToken = cartTokens.get(request);
      if (!checkoutToken || !cartToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
      try {
        return {
          data: await refreshCheckout(database.db, {
            checkoutToken,
            cartToken,
            expectedVersion: (request.body as { version: number }).version,
          }),
        };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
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
    '/storefront/v1/checkouts/current/place-order',
    {
      schema: {
        body: Type.Object({
          calculationVersion: Type.Integer({ minimum: 1 }),
          calculationFingerprint: Type.String({ minLength: 1 }),
        }),
      },
    },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const cartToken = cartTokens.get(request);
      const key = request.headers['idempotency-key'];
      if (!checkoutToken || !cartToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Checkout was not found.' } });
      if (typeof key !== 'string' || !key.trim())
        return reply
          .code(422)
          .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
      if (!(await isCheckoutEnabledForToken(database.db, checkoutToken)))
        return reply.code(503).send({
          error: {
            code: 'CHECKOUT_DISABLED',
            message: 'Checkout is temporarily unavailable. Your Cart remains unchanged.',
          },
        });
      try {
        const body = request.body as { calculationVersion: number; calculationFingerprint: string };
        const result = await placeOrder(database.db, {
          checkoutToken,
          cartToken,
          acceptedCalculationVersion: body.calculationVersion,
          acceptedCalculationFingerprint: body.calculationFingerprint,
          idempotencyKey: key,
        });
        return result.kind === 'CHANGED'
          ? reply.code(409).send({
              error: {
                code: 'CHECKOUT_CHANGED',
                message: 'Order details changed; review the updated total.',
                checkout: result.checkout,
              },
            })
          : reply.code(201).send({ data: result.order });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.get('/storefront/v1/orders/confirmation', async (request, reply) => {
    const checkoutToken = token(request.headers, checkoutCookie);
    if (!checkoutToken)
      return reply
        .code(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Order confirmation was not found.' } });
    try {
      return { data: await getOrderForCheckout(database.db, checkoutToken) };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.get('/storefront/v1/orders/confirmation/payment', async (request, reply) => {
    const checkoutToken = token(request.headers, checkoutCookie);
    if (!checkoutToken)
      return reply
        .code(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Order confirmation was not found.' } });
    try {
      const context = await getOrderForCheckoutContext(database.db, checkoutToken);
      return {
        data: {
          summary: context.order.payment,
          instructions: await getOrderPaymentInstructions(database.db, {
            organizationId: context.organizationId,
            orderId: context.order.id,
          }),
        },
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.get('/storefront/v1/orders/confirmation/fulfillment', async (request, reply) => {
    const checkoutToken = token(request.headers, checkoutCookie);
    if (!checkoutToken)
      return reply
        .code(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Order confirmation was not found.' } });
    try {
      const context = await getOrderForCheckoutContext(database.db, checkoutToken);
      return {
        data: await getPublicOrderFulfillmentStatus(database.db, {
          organizationId: context.organizationId,
          orderId: context.order.id,
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });
  app.post(
    '/storefront/v1/orders/confirmation/payment-attempts',
    {
      schema: {
        body: Type.Object({
          transactionReference: Type.String({ minLength: 4 }),
          payerReference: Type.Optional(Type.String()),
          claimedAmount: Type.Optional(Type.String()),
        }),
      },
    },
    async (request, reply) => {
      const checkoutToken = token(request.headers, checkoutCookie);
      const key = request.headers['idempotency-key'];
      if (!checkoutToken)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Order confirmation was not found.' } });
      if (typeof key !== 'string' || !key.trim())
        return reply
          .code(422)
          .send({ error: { code: 'VALIDATION_FAILED', message: 'Idempotency-Key is required.' } });
      try {
        const context = await getOrderForCheckoutContext(database.db, checkoutToken);
        const body = request.body as {
          transactionReference: string;
          payerReference?: string;
          claimedAmount?: string;
        };
        return reply.code(201).send({
          data: await submitManualPayment(database.db, {
            organizationId: context.organizationId,
            orderId: context.order.id,
            customerReference: body.transactionReference,
            ...(body.payerReference ? { payerReference: body.payerReference } : {}),
            ...(body.claimedAmount ? { claimedAmount: body.claimedAmount } : {}),
            idempotencyKey: key,
          }),
        });
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.post(
    '/storefront/v1/orders/track',
    {
      schema: {
        body: Type.Object({
          orderNumber: Type.String({ minLength: 1, maxLength: 64 }),
          phone: Type.String({ minLength: 6, maxLength: 32 }),
        }),
      },
    },
    async (request, reply) => {
      reply
        .header('cache-control', 'private, no-store')
        .header('referrer-policy', 'no-referrer')
        .header('vary', 'Origin');
      try {
        let organizationId: string | undefined;
        if (config) {
          const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
          if (!ip) {
            return reply.code(503).send({
              error: {
                code: 'UNAVAILABLE',
                message: 'Order tracking is temporarily unavailable. Please try again shortly.',
              },
            });
          }
          const bucket = createHmac('sha256', config.betterAuthSecret)
            .update(`order-track:${config.storefrontOrganizationCode}:${ip}`)
            .digest('hex');
          if ((await incrementAuthStorageValue(database.db, bucket, 60)) > 20) {
            reply.header('retry-after', '60');
            return reply.code(429).send({
              error: {
                code: 'RATE_LIMITED',
                message: 'Too many tracking attempts. Please wait a minute and try again.',
              },
            });
          }
          const context = await resolveStorefrontContext(
            database.db,
            config.storefrontOrganizationCode,
          );
          if (!context) {
            return reply.code(503).send({
              error: {
                code: 'UNAVAILABLE',
                message: 'Order tracking is temporarily unavailable. Please try again shortly.',
              },
            });
          }
          organizationId = context.organizationId;
        }
        const body = request.body as { orderNumber: string; phone: string };
        const tracking = await getOrderPublicTracking(database.db, {
          ...(organizationId ? { organizationId } : {}),
          orderNumber: body.orderNumber,
          phone: body.phone,
        });
        return { data: tracking };
      } catch (caught) {
        return sendError(reply, caught);
      }
    },
  );
  app.get('/admin/orders/delivery-pricing-rules', async (request, reply) => {
    const active =
      (await admin(database, auth, request.headers, 'orders.manage')) ??
      (await admin(database, auth, request.headers, 'orders.view'));
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    return { data: await listDeliveryPricingRules(database.db, active.organizationId) };
  });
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

  app.get('/admin/orders/:orderId', async (request, reply) => {
    const active = await admin(database, auth, request.headers, 'orders.view');
    if (!active) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      return {
        data: await getOrderForAdmin(database.db, {
          organizationId: active.organizationId,
          orderId: (request.params as { orderId: string }).orderId,
        }),
      };
    } catch (caught) {
      return sendError(reply, caught);
    }
  });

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
