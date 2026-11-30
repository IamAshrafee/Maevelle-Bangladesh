import {
  compareMoneyAmounts,
  storefrontDiscoveryLimits as limits,
  type StorefrontDiscoveryResultDto,
  type StorefrontDiscoverySelectionDto,
  type StorefrontDiscoverySortDto,
} from '@maevelle/contracts';
import type { StorefrontDiscoveryQuery } from '@maevelle/database/storefront';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { Type, type TSchema } from 'typebox';
import { merchandisingId } from './merchandising-schemas.js';

export const organizationId = Type.Optional(merchandisingId);
export const categoryPath = Type.String({
  maxLength: limits.pathLength,
  pattern: '^[a-z0-9]+(?:[-/][a-z0-9]+)*$',
});
export const queryPattern = '^[^\\u0000-\\u001f\\u007f]*$';
const money = Type.String({ pattern: '^\\d{1,16}(?:\\.\\d{1,4})?$' });

const discoveryQuery = Type.Object(
  {
    organizationId,
    q: Type.Optional(Type.String({ maxLength: limits.queryLength, pattern: queryPattern })),
    categoryId: Type.Optional(merchandisingId),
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
      Type.Array(Type.String({ maxLength: 220 }), { maxItems: limits.facetSelections }),
    ),
  },
  { additionalProperties: false },
);

type DiscoveryParameters = Omit<
  StorefrontDiscoveryQuery,
  'organizationId' | 'query' | 'facets' | 'orderedProductIds' | 'featuredProductIds' | 'automaticSource'
> & {
  organizationId?: string;
  q?: string;
  facet?: string[];
};

export type StorefrontContextFor = (
  reply: FastifyReply,
  requestedOrganization?: string,
) => Promise<{ organizationId: string } | undefined>;

export function discoveryNotFound(reply: FastifyReply) {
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

export function registerProductDiscoveryRoute<P = unknown>(
  app: FastifyInstance,
  path: string,
  contextFor: StorefrontContextFor,
  read: (
    input: StorefrontDiscoveryQuery,
    params: P,
  ) => Promise<StorefrontDiscoveryResultDto | null>,
  options: {
    params?: TSchema;
    legacySort?: boolean;
    defaultSort?: StorefrontDiscoverySortDto;
  } = {},
) {
  app.get<{ Params: P; Querystring: DiscoveryParameters }>(
    path,
    {
      schema: {
        querystring: discoveryQuery,
        ...(options.params ? { params: options.params } : {}),
      },
    },
    async (request, reply) => {
      const { organizationId: requestedOrganization, q, facet, ...input } = request.query;
      if (input.categoryId && input.categoryPath)
        return invalid(reply, 'Supply one category selector.');
      if (
        input.minimumPrice &&
        input.maximumPrice &&
        compareMoneyAmounts(input.minimumPrice, input.maximumPrice) > 0
      ) {
        return invalid(reply, 'Minimum price must not exceed maximum price.');
      }
      const facets = parseFacets(facet ?? []);
      if (!facets) return invalid(reply, 'Invalid facet selection.');
      const context = await contextFor(reply, requestedOrganization);
      if (!context) return reply;
      const sort =
        input.sort ??
        (options.legacySort
          ? q?.trim()
            ? 'RELEVANCE'
            : 'NEWEST'
          : (options.defaultSort ?? 'RECOMMENDED'));
      const startedAt = performance.now();
      try {
        const data = await read(
          {
            ...input,
            organizationId: context.organizationId,
            sort,
            ...(q === undefined ? {} : { query: q }),
            facets,
          },
          request.params as P,
        );
        if (!data || ((input.categoryId || input.categoryPath) && !data.category))
          return discoveryNotFound(reply);
        return { data };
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
          request.log.warn({ durationMs, route: path }, 'Slow catalog search.');
      }
    },
  );
}
