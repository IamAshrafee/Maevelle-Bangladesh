import type { FastifyInstance, FastifyReply } from 'fastify';
import { Type } from 'typebox';
import {
  normalizeStorefrontSearchTerm,
  storefrontDiscoveryLimits as limits,
} from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import { cartQuantityLimitsForProduct } from '@maevelle/database/cart';
import {
  getStorefrontCatalogProduct,
  listStorefrontCatalogProducts,
} from '@maevelle/database/catalog';
import { resolveVariantPrice } from '@maevelle/database/pricing';
import { getPublicSizeGuideForProductV2 } from '@maevelle/database/sizing-v2';
import {
  listPublicCategories,
  resolveProductRedirect,
  resolvePublicCategory,
  resolveStorefrontContext,
  searchStorefront,
  searchStorefrontSuggestions,
} from '@maevelle/database/storefront';

import { registerStorefrontMerchandisingRoutes } from './merchandising-public.js';
import {
  registerProductDiscoveryRoute,
  categoryPath,
  discoveryNotFound as notFound,
  organizationId,
  queryPattern,
} from './storefront-discovery-transport.js';

type OrganizationQuery = { organizationId?: string; q?: string };

export function registerPublicCatalogRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  storefrontOrganizationCode: string,
): void {
  const db = database.db;
  async function contextFor(
    reply: FastifyReply,
    requestedOrganization?: string,
    includeAnnouncements = false,
  ) {
    const context = await resolveStorefrontContext(
      db,
      storefrontOrganizationCode,
      includeAnnouncements,
    );
    if (!context) {
      reply.header('cache-control', 'no-store');
      void reply.code(503).send({
        error: { code: 'STOREFRONT_UNAVAILABLE', message: 'The Storefront is not configured.' },
      });
      return;
    }
    if (requestedOrganization && context.organizationId !== requestedOrganization.toLowerCase()) {
      reply.header('cache-control', 'no-store');
      void notFound(reply);
      return;
    }
    return context;
  }

  app.get('/storefront/v1/context', async (_request, reply) => {
    const context = await contextFor(reply, undefined, true);
    if (context) return { data: context };
    return reply;
  });

  app.get(
    '/storefront/v1/categories',
    {
      schema: { querystring: Type.Object({ organizationId }) },
    },
    async (request, reply) => {
      const context = await contextFor(reply, (request.query as OrganizationQuery).organizationId);
      if (!context) return reply;
      return { data: await listPublicCategories(db, context.organizationId) };
    },
  );

  app.get(
    '/storefront/v1/categories/resolve',
    {
      schema: { querystring: Type.Object({ organizationId, path: categoryPath }) },
    },
    async (request, reply) => {
      const input = request.query as { organizationId?: string; path: string };
      const context = await contextFor(reply, input.organizationId);
      if (!context) return reply;
      const category = await resolvePublicCategory(db, context.organizationId, {
        path: input.path,
      });
      return category ? { data: category } : notFound(reply);
    },
  );

  registerProductDiscoveryRoute(
    app,
    '/storefront/v1/search',
    contextFor,
    (input) => searchStorefront(db, input),
    { legacySort: true },
  );
  app.get(
    '/storefront/v1/search/suggestions',
    {
      schema: {
        querystring: Type.Object(
          {
            organizationId,
            q: Type.String({ minLength: 2, maxLength: limits.queryLength, pattern: queryPattern }),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const input = request.query as { organizationId?: string; q: string };
      const query = normalizeStorefrontSearchTerm(input.q);
      if ([...query].length < 2)
        return reply
          .code(400)
          .send({
            error: { code: 'VALIDATION_FAILED', message: 'Enter at least two search characters.' },
          });
      const context = await contextFor(reply, input.organizationId);
      if (!context) return reply;
      return { data: await searchStorefrontSuggestions(db, context.organizationId, query) };
    },
  );
  registerStorefrontMerchandisingRoutes(app, db, contextFor);
  app.get(
    '/storefront/v1/products',
    {
      schema: {
        querystring: Type.Object({
          organizationId,
          q: Type.Optional(
            Type.String({ minLength: 2, maxLength: limits.queryLength, pattern: queryPattern }),
          ),
        }),
      },
    },
    async (request, reply) => {
      const input = request.query as OrganizationQuery;
      const context = await contextFor(reply, input.organizationId);
      if (!context) return reply;
      // Compatibility surface for existing summary consumers. Browse pages use /search.
      return { data: await listStorefrontCatalogProducts(db, context.organizationId, input.q) };
    },
  );

  app.get(
    '/storefront/v1/products/:handle',
    {
      schema: {
        querystring: Type.Object({
          organizationId,
          currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
          includeCartQuantity: Type.Optional(Type.Literal('1')),
        }),
      },
    },
    async (request, reply) => {
      const input = request.query as {
        organizationId?: string;
        currency?: string;
        includeCartQuantity?: '1';
      };
      const context = await contextFor(reply, input.organizationId);
      if (!context) return reply;
      if (input.includeCartQuantity) reply.header('cache-control', 'no-store');
      const handle = (request.params as { handle: string }).handle;
      const currency = input.currency ?? context.currency;
      const product = await getStorefrontCatalogProduct(db, context.organizationId, handle);
      if (!product) {
        const redirect = await resolveProductRedirect(db, context.organizationId, handle);
        if (!redirect) return notFound(reply);
        const parameters = new URLSearchParams({
          organizationId: context.organizationId,
          currency,
        });
        if (input.includeCartQuantity)
          parameters.set('includeCartQuantity', input.includeCartQuantity);
        return reply
          .code(308)
          .header(
            'location',
            `/storefront/v1/products/${encodeURIComponent(redirect)}?${parameters}`,
          )
          .send();
      }
      const [quantityLimits, prices] = await Promise.all([
        input.includeCartQuantity
          ? cartQuantityLimitsForProduct(db, context.organizationId, product.id)
          : undefined,
        Promise.all(
          product.variants.map((variant) =>
            resolveVariantPrice(db, {
              organizationId: context.organizationId,
              variantId: variant.id,
              currency,
            }),
          ),
        ),
      ]);
      return {
        data: {
          ...product,
          variants: product.variants.map((variant, index) => {
            const price = prices[index];
            return {
              ...variant,
              ...(quantityLimits ? { cartQuantityLimit: quantityLimits.get(variant.id) ?? 0 } : {}),
              ...(price
                ? {
                    price: {
                      amount: price.amount,
                      compareAtAmount: price.compareAtAmount,
                      currency: price.currency,
                    },
                  }
                : {}),
            };
          }),
        },
      };
    },
  );

  app.get(
    '/storefront/v1/products/:handle/size-guide',
    {
      schema: { querystring: Type.Object({ organizationId }) },
    },
    async (request, reply) => {
      const context = await contextFor(reply, (request.query as OrganizationQuery).organizationId);
      if (!context) return reply;
      const handle = (request.params as { handle: string }).handle;
      const product = await getStorefrontCatalogProduct(db, context.organizationId, handle);
      if (!product) {
        const redirect = await resolveProductRedirect(db, context.organizationId, handle);
        if (!redirect) return notFound(reply);
        const parameters = new URLSearchParams({ organizationId: context.organizationId });
        return reply
          .code(308)
          .header(
            'location',
            `/storefront/v1/products/${encodeURIComponent(redirect)}/size-guide?${parameters}`,
          )
          .send();
      }
      return { data: await getPublicSizeGuideForProductV2(db, context.organizationId, product.id) };
    },
  );
}
