import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  getAvailableCheckoutPaymentMethods,
  getCheckout,
  getOrderForCheckout,
  getOrderForCheckoutContext,
  getOrderPublicTracking,
  placeOrder,
  refreshCheckout,
  updateCheckoutAddress,
  updateCheckoutContact,
  updateCheckoutPaymentMethod,
} from '@maevelle/database/orders';
import {
  getOrderPaymentInstructions,
  submitManualPayment,
  type PaymentMethodCode,
} from '@maevelle/database/payments';
import { getPublicOrderFulfillmentStatus } from '@maevelle/database/delivery';
import {
  incrementAuthStorageValue,
  isCheckoutEnabledForToken,
} from '@maevelle/database/platform';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { rateLimitClientIp } from '../../rate-limit-client.js';
import type { CartShopperResolver } from '../cart-context.js';
import { checkoutCartContext } from '../checkout-cart-context.js';
import { containLegacyCheckoutRoutes } from '../checkout-legacy.js';
import { addressSchema, checkoutCookie, contactSchema, sendError, token } from './shared.js';

export function registerOrderCheckoutRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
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
}
