import type { FastifyInstance, FastifyReply } from 'fastify';
import { Type } from 'typebox';
import {
  compareMoneyAmounts,
  storefrontDiscoveryLimits as limits,
  type StorefrontDiscoverySelectionDto,
  type StorefrontDiscoverySortDto,
} from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  getStorefrontCatalogProduct,
  listStorefrontCatalogProducts,
} from '@maevelle/database/catalog';
import { resolveVariantPrice } from '@maevelle/database/pricing';
import { getPublicSizeGuideForProduct } from '@maevelle/database/sizing';
import {
  listPublicCategories,
  resolveProductRedirect,
  resolvePublicCategory,
  resolveStorefrontContext,
  searchStorefront,
} from '@maevelle/database/storefront';

const uuid = Type.String({ pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' });
const organizationId = Type.Optional(uuid);
const categoryPath = Type.String({
  maxLength: limits.pathLength,
  pattern: '^[a-z0-9]+(?:[-/][a-z0-9]+)*$',
});
const money = Type.String({ pattern: '^\\d{1,16}(?:\\.\\d{1,4})?$' });
const queryPattern = '^[^\\u0000-\\u001f\\u007f]*$';
const query = Type.Optional(Type.String({ maxLength: limits.queryLength, pattern: queryPattern }));

function notFound(reply: FastifyReply) {
  return reply
    .code(404)
    .send({ error: { code: 'NOT_FOUND', message: 'Catalog resource not found.' } });
}

function invalid(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: { code: 'VALIDATION_FAILED', message } });
}

function parseFacets(facets: readonly string[]): StorefrontDiscoverySelectionDto[] | null {
  const groups = new Map<string, Set<string>>();
  for (const selection of facets) {
    const separator = selection.indexOf('=');
    const key = selection.slice(0, separator);
    const value = selection.slice(separator + 1).normalize('NFC');
    if (
      separator < 1 ||
      !/^(?:color|(?:option|attribute):[a-z0-9]+(?:-[a-z0-9]+)*)$/u.test(key) ||
      !value.trim() ||
      [...value].length > limits.facetValueLength ||
      /\p{Cc}/u.test(value)
    )
      return null;
    const values = groups.get(key) ?? new Set<string>();
    values.add(value);
    groups.set(key, values);
  }
  if (groups.size > limits.facetGroups) return null;
  return [...groups].map(([key, values]) => ({ key, values: [...values] }));
}

type DiscoveryParameters = {
  organizationId?: string;
  q?: string;
  categoryId?: string;
  categoryPath?: string;
  minimumPrice?: string;
  maximumPrice?: string;
  availability?: 'IN_STOCK' | 'OUT_OF_STOCK';
  sort?: StorefrontDiscoverySortDto;
  page?: number;
  pageSize?: number;
  facet?: string[];
};

export function registerPublicCatalogRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  storefrontOrganizationCode: string,
): void {
  const db = database.db;
  async function contextFor(reply: FastifyReply, requestedOrganization?: string) {
    reply.header('cache-control', 'no-store');
    const context = await resolveStorefrontContext(db, storefrontOrganizationCode);
    if (!context) {
      void reply.code(503).send({
        error: { code: 'STOREFRONT_UNAVAILABLE', message: 'The Storefront is not configured.' },
      });
      return;
    }
    if (requestedOrganization && context.organizationId !== requestedOrganization.toLowerCase()) {
      void notFound(reply);
      return;
    }
    return context;
  }

  app.get('/storefront/v1/context', async (_request, reply) => {
    const context = await contextFor(reply);
    if (context) return { data: context };
    return reply;
  });

  app.get(
    '/storefront/v1/categories',
    {
      schema: { querystring: Type.Object({ organizationId }) },
    },
    async (request, reply) => {
      const context = await contextFor(
        reply,
        (request.query as DiscoveryParameters).organizationId,
      );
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

  app.get(
    '/storefront/v1/search',
    {
      schema: {
        querystring: Type.Object(
          {
            organizationId,
            q: query,
            categoryId: Type.Optional(uuid),
            categoryPath: Type.Optional(categoryPath),
            minimumPrice: Type.Optional(money),
            maximumPrice: Type.Optional(money),
            availability: Type.Optional(
              Type.Union([Type.Literal('IN_STOCK'), Type.Literal('OUT_OF_STOCK')]),
            ),
            sort: Type.Optional(
              Type.Union([
                Type.Literal('RELEVANCE'),
                Type.Literal('RECOMMENDED'),
                Type.Literal('NEWEST'),
                Type.Literal('PRICE_ASC'),
                Type.Literal('PRICE_DESC'),
              ]),
            ),
            page: Type.Optional(Type.Integer({ minimum: 1, maximum: limits.page })),
            pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: limits.pageSize })),
            facet: Type.Optional(
              Type.Array(Type.String({ maxLength: 220 }), {
                maxItems: limits.facetSelections,
              }),
            ),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const {
        organizationId: requestedOrganization,
        q,
        facet,
        ...input
      } = request.query as DiscoveryParameters;
      if (input.categoryId && input.categoryPath)
        return invalid(reply, 'Supply one category selector.');
      if (
        input.minimumPrice &&
        input.maximumPrice &&
        compareMoneyAmounts(input.minimumPrice, input.maximumPrice) > 0
      )
        return invalid(reply, 'Minimum price must not exceed maximum price.');
      const facets = parseFacets(facet ?? []);
      if (!facets) return invalid(reply, 'Invalid facet selection.');
      const context = await contextFor(reply, requestedOrganization);
      if (!context) return reply;
      const startedAt = performance.now();
      try {
        const data = await searchStorefront(db, {
          ...input,
          organizationId: context.organizationId,
          sort: input.sort ?? (q?.trim() ? 'RELEVANCE' : 'NEWEST'),
          ...(q === undefined ? {} : { query: q }),
          facets,
        });
        return (input.categoryId || input.categoryPath) && !data.category
          ? notFound(reply)
          : { data };
      } catch (error) {
        if (!error || typeof error !== 'object' || !('code' in error) || error.code !== '57014')
          throw error;
        return reply
          .header('retry-after', '1')
          .code(503)
          .send({
            error: {
              code: 'CATALOG_TIMEOUT',
              message: 'Catalog search is temporarily unavailable.',
            },
          });
      } finally {
        const durationMs = Math.round(performance.now() - startedAt);
        if (durationMs >= 1000)
          request.log.warn({ durationMs, route: '/storefront/v1/search' }, 'Slow catalog search.');
      }
    },
  );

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
      const input = request.query as DiscoveryParameters;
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
        }),
      },
    },
    async (request, reply) => {
      const input = request.query as { organizationId?: string; currency?: string };
      const context = await contextFor(reply, input.organizationId);
      if (!context) return reply;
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
        return reply
          .code(308)
          .header(
            'location',
            `/storefront/v1/products/${encodeURIComponent(redirect)}?${parameters}`,
          )
          .send();
      }
      return {
        data: {
          ...product,
          variants: await Promise.all(
            product.variants.map(async (variant) => {
              const price = await resolveVariantPrice(db, {
                organizationId: context.organizationId,
                variantId: variant.id,
                currency,
              });
              return {
                ...variant,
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
          ),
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
      const context = await contextFor(
        reply,
        (request.query as DiscoveryParameters).organizationId,
      );
      if (!context) return reply;
      const product = await getStorefrontCatalogProduct(
        db,
        context.organizationId,
        (request.params as { handle: string }).handle,
      );
      if (!product) return notFound(reply);
      return { data: await getPublicSizeGuideForProduct(db, context.organizationId, product.id) };
    },
  );
}
