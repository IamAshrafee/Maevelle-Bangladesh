import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  checkoutDeliveryAreas,
  type CheckoutDeliveryRatesDto,
  type UpdateCheckoutDeliveryDto,
} from '@maevelle/contracts';
import {
  getCheckoutDelivery,
  updateCheckoutDelivery,
  searchDeliveryAreas,
  deliveryServiceability,
} from '@maevelle/database/checkout';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { checkoutRequestContext } from './checkout-context.js';
import { intentKey } from './checkout-input.js';
import { CheckoutRequestError } from './checkout-errors.js';
import type { CartShopperResolver } from './cart-context.js';

import { contact, offset, params, revision, strict, uuid } from './delivery-input.js';

export function registerCheckoutDeliveryRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  config: RuntimeConfig,
  resolveShopper: CartShopperResolver,
) {
  const context = (request: FastifyRequest) =>
    checkoutRequestContext(database, config, request, resolveShopper);
  app.get('/storefront/v1/checkouts/:id/delivery', { schema: { params } }, async (request) => {
    const { owner } = await context(request);
    return {
      data: await getCheckoutDelivery(database.db, owner, (request.params as { id: string }).id),
    };
  });
  app.put(
    '/storefront/v1/checkouts/:id/delivery',
    {
      bodyLimit: 8192,
      preValidation: async (request) => {
        strict(
          request,
          ['revision', 'delivery', 'savedAddressId', 'savedAddressRevision', 'action'],
          'delivery',
        );
        const body = request.body as Record<string, unknown>;
        const keys = Object.keys(body).sort().join(',');
        if (
          ![
            'delivery,revision',
            'revision,savedAddressId,savedAddressRevision',
            'action,revision',
          ].includes(keys)
        )
          throw new CheckoutRequestError(
            'INVALID_REQUEST',
            400,
            'Supply exactly one delivery change.',
          );
      },
      schema: {
        params,
        body: Type.Object(
          {
            revision,
            delivery: Type.Optional(Type.Object(contact, { additionalProperties: false })),
            savedAddressId: Type.Optional(uuid),
            savedAddressRevision: Type.Optional(revision),
            action: Type.Optional(Type.Literal('REVALIDATE')),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request) => {
      const body = request.body as UpdateCheckoutDeliveryDto;
      const { owner } = await context(request);
      return {
        data: await updateCheckoutDelivery(
          database.db,
          owner,
          (request.params as { id: string }).id,
          body,
          intentKey(request),
        ),
      };
    },
  );
  app.get('/storefront/v1/checkout/delivery-rates', async () => {
    const context = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
    if (!context)
      throw new CheckoutRequestError('UNAVAILABLE', 503, 'Delivery configuration is unavailable.');
    const estimate = async (geographyNodeId: string) => {
      const result = await deliveryServiceability(database.db, { ...context, geographyNodeId });
      return result.tariff
        ? { amount: result.tariff.amount, currency: result.tariff.currency }
        : null;
    };
    const [dhaka, nationwide] = await Promise.all([
      estimate(checkoutDeliveryAreas.dhaka.id),
      estimate(checkoutDeliveryAreas.nationwide.id),
    ]);
    const data: CheckoutDeliveryRatesDto = { dhaka, nationwide };
    return { data };
  });
  app.get(
    '/storefront/v1/checkout/delivery-areas',
    {
      schema: {
        querystring: Type.Object(
          { query: Type.String({ minLength: 2, maxLength: 80 }), offset },
          { additionalProperties: false },
        ),
      },
      preValidation: async (request) => {
        if (Object.keys(request.query as object).some((key) => !['query', 'offset'].includes(key)))
          throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Unknown search field.');
        const query = (request.query as { query?: unknown }).query;
        if (
          typeof query !== 'string' ||
          query.trim().length < 2 ||
          /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(query)
        )
          throw new CheckoutRequestError(
            'INVALID_REQUEST',
            400,
            'Enter at least two characters of an area name.',
          );
      },
    },
    async (request) => {
      const resolved = await resolveStorefrontContext(
        database.db,
        config.storefrontOrganizationCode,
      );
      if (!resolved)
        throw new CheckoutRequestError(
          'UNAVAILABLE',
          503,
          'Delivery configuration is unavailable.',
        );
      const q = request.query as { query: string; offset?: string };
      return {
        data: await searchDeliveryAreas(database.db, {
          ...resolved,
          query: q.query,
          offset: Number(q.offset ?? '0'),
        }),
      };
    },
  );
}
