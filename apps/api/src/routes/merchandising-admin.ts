import {
  merchandisingLimits,
  storefrontDiscoveryLimits,
  type CollectionMetadataInput,
  type CollectionMetadataPatch,
  type CollectionSummaryDto,
  type HomepageMerchandisingInput,
  type MerchandisingProductsInput,
  type MerchandisingVersionInput,
} from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  changeCollectionPublication,
  changeHomepagePublication,
  changeRankingPublication,
  compareShopRanking,
  createMerchandisingCollection,
  getFeaturedRanking,
  getHomepageMerchandising,
  getMerchandisingCollection,
  listMerchandisingCollections,
  previewCollection,
  previewHomepageSection,
  previewRanking,
  saveCollectionMetadata,
  saveCollectionProducts,
  saveFeaturedRanking,
  saveHomepageMerchandising,
} from '@maevelle/database/merchandising';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteGenericInterface } from 'fastify';
import { Type } from 'typebox';
import {
  requireCatalogCapability,
  sendCatalogDomainError,
  type CatalogAuth,
} from './catalog-support.js';
import {
  collectionBody,
  collectionPatch,
  collectionStatus,
  homepageBody,
  merchandisingId,
  merchandisingPage,
  productsBody,
  publicationBody,
} from './merchandising-schemas.js';

type Capability = 'catalog.view' | 'catalog.manage' | 'catalog.publish';
type Actor = { organizationId: string; actorId: string };
type CollectionParams = { collectionId: string };
type PageQuery = { page?: number; pageSize?: number };
type RankingQuery = { categoryId?: string };
type SectionParams = { sectionId: string };

const collectionParams = Type.Object({ collectionId: merchandisingId });
const sectionParams = Type.Object({ sectionId: merchandisingId });
const rankingScope = { categoryId: Type.Optional(merchandisingId) };
const rankingQuery = Type.Object(rankingScope, { additionalProperties: false });
const prefix = '/admin/catalog/merchandising';

export function registerMerchandisingAdminRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: CatalogAuth,
) {
  const { db } = database;
  function operation<R extends RouteGenericInterface>(
    capability: Capability,
    run: (actor: Actor, request: FastifyRequest<R>) => Promise<unknown>,
    status = 200,
  ) {
    return async (request: FastifyRequest<R>, reply: FastifyReply) => {
      reply
        .header('Cache-Control', 'private, no-store, max-age=0')
        .header('X-Robots-Tag', 'noindex');
      const actor = await requireCatalogCapability(database, auth, request.headers, capability);
      if (!actor) {
        return reply
          .code(403)
          .send({ error: { code: 'ACCESS_DENIED', message: 'Access denied.' } });
      }
      try {
        const data = await run(actor, request);
        return reply.code(status).send({ data });
      } catch (error) {
        return sendCatalogDomainError(reply, error);
      }
    };
  }

  app.get<{ Querystring: PageQuery & { q?: string; status?: CollectionSummaryDto['status'] } }>(
    `${prefix}/collections`,
    {
      schema: {
        querystring: Type.Object(
          {
            ...merchandisingPage,
            q: Type.Optional(
              Type.String({
                maxLength: storefrontDiscoveryLimits.queryLength,
                pattern: '^[^\\u0000]*$',
              }),
            ),
            status: Type.Optional(Type.Union([collectionStatus, Type.Literal('ARCHIVED')])),
          },
          { additionalProperties: false },
        ),
      },
    },
    operation('catalog.view', ({ organizationId }, { query }) =>
      listMerchandisingCollections(db, {
        ...query,
        organizationId,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? storefrontDiscoveryLimits.defaultPageSize,
      }),
    ),
  );
  app.post<{ Body: CollectionMetadataInput }>(
    `${prefix}/collections`,
    { schema: { body: collectionBody } },
    operation(
      'catalog.manage',
      (actor, { body }) => createMerchandisingCollection(db, { ...body, ...actor }),
      201,
    ),
  );
  app.get<{ Params: CollectionParams; Querystring: { memberPage?: number } }>(
    `${prefix}/collections/:collectionId`,
    {
      schema: {
        params: collectionParams,
        querystring: Type.Object(
          { memberPage: merchandisingPage.page },
          { additionalProperties: false },
        ),
      },
    },
    operation('catalog.view', ({ organizationId }, { params, query }) =>
      getMerchandisingCollection(db, organizationId, params.collectionId, query.memberPage),
    ),
  );
  app.patch<{ Params: CollectionParams; Body: CollectionMetadataPatch }>(
    `${prefix}/collections/:collectionId`,
    { schema: { params: collectionParams, body: collectionPatch } },
    operation('catalog.manage', (actor, { params, body }) =>
      saveCollectionMetadata(db, { ...body, ...params, ...actor }),
    ),
  );
  app.put<{ Params: CollectionParams; Body: MerchandisingProductsInput }>(
    `${prefix}/collections/:collectionId/products`,
    {
      schema: {
        params: collectionParams,
        body: productsBody(merchandisingLimits.collectionProducts),
      },
    },
    operation('catalog.manage', (actor, { body, params }) =>
      saveCollectionProducts(db, { ...body, ...params, ...actor }),
    ),
  );
  app.get<{ Params: CollectionParams; Querystring: PageQuery }>(
    `${prefix}/collections/:collectionId/preview`,
    {
      schema: {
        params: collectionParams,
        querystring: Type.Object(merchandisingPage, { additionalProperties: false }),
      },
    },
    operation('catalog.view', ({ organizationId }, { params, query }) =>
      previewCollection(db, organizationId, params.collectionId, query),
    ),
  );
  for (const action of ['publish', 'unpublish', 'archive'] as const) {
    app.post<{ Params: CollectionParams; Body: MerchandisingVersionInput }>(
      `${prefix}/collections/:collectionId/${action}`,
      { schema: { params: collectionParams, body: publicationBody } },
      operation('catalog.publish', (actor, { params, body }) =>
        changeCollectionPublication(db, { ...body, ...params, ...actor, action }),
      ),
    );
  }

  app.get<{ Querystring: RankingQuery }>(
    `${prefix}/ranking`,
    { schema: { querystring: rankingQuery } },
    operation('catalog.view', ({ organizationId }, { query }) =>
      getFeaturedRanking(db, {
        organizationId,
        categoryId: query.categoryId?.toLowerCase() ?? null,
      }),
    ),
  );
  app.put<{ Querystring: RankingQuery; Body: MerchandisingProductsInput }>(
    `${prefix}/ranking`,
    {
      schema: {
        querystring: rankingQuery,
        body: productsBody(merchandisingLimits.featuredProducts),
      },
    },
    operation('catalog.manage', (actor, { query, body }) =>
      saveFeaturedRanking(db, {
        ...body,
        ...actor,
        categoryId: query.categoryId?.toLowerCase() ?? null,
      }),
    ),
  );
  app.get<{ Querystring: RankingQuery & PageQuery }>(
    `${prefix}/ranking/preview`,
    {
      schema: {
        querystring: Type.Object(
          { ...rankingScope, ...merchandisingPage },
          { additionalProperties: false },
        ),
      },
    },
    operation('catalog.view', ({ organizationId }, { query: { categoryId, ...page } }) =>
      previewRanking(db, organizationId, categoryId?.toLowerCase() ?? null, page),
    ),
  );
  app.get(
    `${prefix}/ranking/shop-comparison`,
    operation('catalog.view', ({ organizationId }) => compareShopRanking(db, organizationId)),
  );
  for (const action of ['publish', 'unpublish'] as const) {
    app.post<{ Querystring: RankingQuery; Body: MerchandisingVersionInput }>(
      `${prefix}/ranking/${action}`,
      { schema: { querystring: rankingQuery, body: publicationBody } },
      operation('catalog.publish', (actor, { query, body }) =>
        changeRankingPublication(db, {
          ...body,
          ...actor,
          categoryId: query.categoryId?.toLowerCase() ?? null,
          action,
        }),
      ),
    );
    app.post<{ Body: MerchandisingVersionInput }>(
      `${prefix}/homepage/${action}`,
      { schema: { body: publicationBody } },
      operation('catalog.publish', (actor, { body }) =>
        changeHomepagePublication(db, { ...body, ...actor, action }),
      ),
    );
  }
  app.get(
    `${prefix}/homepage`,
    operation('catalog.view', ({ organizationId }) => getHomepageMerchandising(db, organizationId)),
  );
  app.put<{ Body: HomepageMerchandisingInput }>(
    `${prefix}/homepage`,
    { schema: { body: homepageBody } },
    operation('catalog.manage', (actor, { body }) =>
      saveHomepageMerchandising(db, { ...body, ...actor }),
    ),
  );
  app.get<{ Params: SectionParams }>(
    `${prefix}/homepage/sections/:sectionId/preview`,
    { schema: { params: sectionParams } },
    operation('catalog.view', ({ organizationId }, { params }) =>
      previewHomepageSection(db, organizationId, params.sectionId.toLowerCase()),
    ),
  );
}
