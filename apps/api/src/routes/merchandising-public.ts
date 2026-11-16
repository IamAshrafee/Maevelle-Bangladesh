import {
  storefrontDiscoveryLimits as limits,
  type AutomaticMerchandisingSource,
} from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  getPublicHomepage,
  listPublicCollections,
  resolvePublicCollection,
  searchPublicCollection,
  searchPublicFeatured,
  searchPublicHomepageSection,
} from '@maevelle/database/merchandising';
import { searchStorefront } from '@maevelle/database/storefront';
import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import { collectionHandle, merchandisingId, merchandisingPage } from './merchandising-schemas.js';
import {
  discoveryNotFound,
  organizationId,
  registerProductDiscoveryRoute,
  type StorefrontContextFor,
} from './storefront-discovery-transport.js';

type OrganizationQuery = { organizationId?: string };
const collectionParams = Type.Object({ handle: collectionHandle });
const organizationQuery = Type.Object({ organizationId }, { additionalProperties: false });
const automaticSourceBySlug = new Map<string, AutomaticMerchandisingSource>([
  ['new-arrivals', 'NEW_ARRIVALS'],
  ['sale', 'SALE'],
]);

export function registerStorefrontMerchandisingRoutes(
  app: FastifyInstance,
  db: DatabaseClient['db'],
  contextFor: StorefrontContextFor,
) {
  app.get<{ Querystring: OrganizationQuery & { page?: number; pageSize?: number } }>(
    '/storefront/v1/collections',
    {
      schema: {
        querystring: Type.Object(
          { organizationId, ...merchandisingPage },
          { additionalProperties: false },
        ),
      },
    },
    async ({ query }, reply) => {
      const context = await contextFor(reply, query.organizationId);
      if (!context) return reply;
      return {
        data: await listPublicCollections(
          db,
          context.organizationId,
          query.page ?? 1,
          query.pageSize ?? limits.defaultPageSize,
        ),
      };
    },
  );
  app.get<{ Params: { handle: string }; Querystring: OrganizationQuery }>(
    '/storefront/v1/collections/:handle',
    { schema: { params: collectionParams, querystring: organizationQuery } },
    async ({ params, query }, reply) => {
      const context = await contextFor(reply, query.organizationId);
      if (!context) return reply;
      const data = await resolvePublicCollection(db, context.organizationId, params.handle);
      return data ? { data } : discoveryNotFound(reply);
    },
  );
  registerProductDiscoveryRoute<{ handle: string }>(
    app,
    '/storefront/v1/collections/:handle/products',
    contextFor,
    (input, { handle }) => searchPublicCollection(db, handle, input),
    { params: collectionParams },
  );
  registerProductDiscoveryRoute(app, '/storefront/v1/merchandising/featured', contextFor, (input) =>
    searchPublicFeatured(db, input),
  );
  registerProductDiscoveryRoute<{ source: string }>(
    app,
    '/storefront/v1/merchandising/sources/:source',
    contextFor,
    async (input, { source }) => {
      const automaticSource = automaticSourceBySlug.get(source);
      return automaticSource ? searchStorefront(db, { ...input, automaticSource }) : null;
    },
    { params: Type.Object({ source: collectionHandle }), defaultSort: 'NEWEST' },
  );
  app.get<{ Querystring: OrganizationQuery }>(
    '/storefront/v1/merchandising/homepage',
    { schema: { querystring: organizationQuery } },
    async ({ query }, reply) => {
      const context = await contextFor(reply, query.organizationId);
      if (!context) return reply;
      return { data: await getPublicHomepage(db, context.organizationId) };
    },
  );
  app.get<{ Params: { sectionId: string }; Querystring: OrganizationQuery }>(
    '/storefront/v1/merchandising/homepage/sections/:sectionId/products',
    {
      schema: {
        params: Type.Object({ sectionId: merchandisingId }),
        querystring: organizationQuery,
      },
    },
    async ({ params, query }, reply) => {
      const context = await contextFor(reply, query.organizationId);
      if (!context) return reply;
      const data = await searchPublicHomepageSection(
        db,
        context.organizationId,
        params.sectionId.toLowerCase(),
      );
      return data ? { data } : discoveryNotFound(reply);
    },
  );
}
