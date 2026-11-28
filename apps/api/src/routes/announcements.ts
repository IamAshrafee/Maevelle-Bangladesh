import { announcementLimits, announcementStatuses } from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  AnnouncementError,
  changeAnnouncementSchedule,
  createAnnouncement,
  duplicateAnnouncement,
  getAdminAnnouncement,
  getAnnouncementSchedule,
  listAdminAnnouncements,
  moveAnnouncement,
  publishAnnouncement,
  reorderAnnouncements,
  saveAnnouncementDraft,
  setAnnouncementBarHidden,
  setAnnouncementPaused,
} from '@maevelle/database/announcements';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteGenericInterface } from 'fastify';
import { Type, type Static } from 'typebox';
import { requireCatalogCapability, type CatalogAuth } from './catalog-support.js';

const prefix = '/admin/promotions/announcements';
const uuid = Type.String({ format: 'uuid' });
const version = Type.Integer({ minimum: 1, maximum: 2147483647 });
const dateTime = Type.Union([Type.String({ format: 'date-time' }), Type.Null()]);
const params = Type.Object({ id: uuid }, { additionalProperties: false });
const status = Type.Union(announcementStatuses.map((value) => Type.Literal(value)));
const copy = Type.Object(
  {
    text: Type.String({ minLength: 1, maxLength: announcementLimits.text }),
    link: Type.Union([
      Type.Null(),
      Type.Object(
        {
          label: Type.String({ minLength: 1, maxLength: announcementLimits.linkLabel }),
          href: Type.String({ minLength: 1, maxLength: announcementLimits.href }),
        },
        { additionalProperties: false },
      ),
    ]),
  },
  { additionalProperties: false },
);
const query = Type.Object(
  {
    page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000000 })),
    pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: announcementLimits.pageSize })),
    status: Type.Optional(status),
    sort: Type.Optional(Type.Literal('rotation')),
  },
  { additionalProperties: false },
);
const scheduleQuery = Type.Object(
  {
    date: Type.Optional(Type.String({ format: 'date' })),
    page: query.properties.page,
    pageSize: query.properties.pageSize,
  },
  { additionalProperties: false },
);
const create = Type.Object({ id: uuid, copy }, { additionalProperties: false });
const draft = Type.Object({ version, copy }, { additionalProperties: false });
const duplicate = Type.Object({ version, id: uuid }, { additionalProperties: false });
const publication = Type.Object(
  { version, startsAt: dateTime, endsAt: dateTime },
  { additionalProperties: false },
);
const pause = Type.Object({ version, paused: Type.Boolean() }, { additionalProperties: false });
const schedule = Type.Object(
  { version, startsAt: Type.String({ format: 'date-time' }), endsAt: dateTime },
  { additionalProperties: false },
);
const cancelSchedule = Type.Object({ version }, { additionalProperties: false });
const move = Type.Object(
  {
    version,
    direction: Type.Union([Type.Literal('up'), Type.Literal('down')]),
    status: Type.Optional(status),
  },
  { additionalProperties: false },
);
const visibility = Type.Object(
  {
    version: Type.Integer({ minimum: 0, maximum: 2147483647 }),
    hidden: Type.Boolean(),
  },
  { additionalProperties: false },
);
const reorder = Type.Object(
  {
    items: Type.Array(
      Type.Object(
        {
          id: uuid,
          version,
          order: Type.Integer({ minimum: 0, maximum: 2147483647 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: announcementLimits.pageSize },
    ),
  },
  { additionalProperties: false },
);

type Target = { Params: Static<typeof params> };
type Actor = { organizationId: string; actorId: string };

export function registerAnnouncementRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: CatalogAuth,
) {
  const { db } = database;
  function operation<Route extends RouteGenericInterface>(
    capability: 'view' | 'edit' | 'publish',
    run: (actor: Actor, request: FastifyRequest<Route>) => Promise<unknown>,
    status = 200,
  ) {
    return async (request: FastifyRequest<Route>, reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-store').header('X-Robots-Tag', 'noindex');
      const actor = await requireCatalogCapability(
        database,
        auth,
        request.headers,
        `promotions.announcements.${capability}`,
      );
      if (!actor)
        return reply
          .code(403)
          .send({ error: { code: 'ACCESS_DENIED', message: 'Access denied.' } });
      try {
        return reply.code(status).send({ data: await run(actor, request) });
      } catch (error) {
        if (!(error instanceof AnnouncementError)) throw error;
        const code = error.code === 'NOT_FOUND' ? 404 : error.code === 'STALE_VERSION' ? 409 : 422;
        return reply.code(code).send({ error: { code: error.code, message: error.message } });
      }
    };
  }

  app.get<{ Querystring: Static<typeof query> }>(
    prefix,
    { schema: { querystring: query } },
    operation('view', (actor, request) =>
      listAdminAnnouncements(db, actor.organizationId, {
        ...request.query,
        page: request.query.page ?? 1,
        pageSize: request.query.pageSize ?? 20,
      }),
    ),
  );
  app.get<{ Querystring: Static<typeof scheduleQuery> }>(
    `${prefix}/schedule`,
    { schema: { querystring: scheduleQuery } },
    operation('view', (actor, request) =>
      getAnnouncementSchedule(db, actor.organizationId, {
        ...request.query,
        page: request.query.page ?? 1,
        pageSize: request.query.pageSize ?? 20,
      }),
    ),
  );
  app.get<Target>(
    `${prefix}/:id`,
    { schema: { params } },
    operation('view', async (actor, request) => {
      const item = await getAdminAnnouncement(db, actor.organizationId, request.params.id);
      if (!item) throw new AnnouncementError('NOT_FOUND', 'Announcement not found.');
      return item;
    }),
  );
  app.post<{ Body: Static<typeof create> }>(
    prefix,
    { schema: { body: create } },
    operation('edit', (actor, { body }) => createAnnouncement(db, actor, body.id, body.copy), 201),
  );
  app.patch<Target & { Body: Static<typeof draft> }>(
    `${prefix}/:id`,
    { schema: { params, body: draft } },
    operation('edit', (actor, request) =>
      saveAnnouncementDraft(
        db,
        { ...actor, ...request.params, version: request.body.version },
        request.body.copy,
      ),
    ),
  );
  app.post<Target & { Body: Static<typeof duplicate> }>(
    `${prefix}/:id/duplicate`,
    { schema: { params, body: duplicate } },
    operation(
      'edit',
      (actor, request) =>
        duplicateAnnouncement(
          db,
          { ...actor, ...request.params, version: request.body.version },
          request.body.id,
        ),
      201,
    ),
  );
  app.post<Target & { Body: Static<typeof publication> }>(
    `${prefix}/:id/publication`,
    { schema: { params, body: publication } },
    operation('publish', (actor, request) =>
      publishAnnouncement(
        db,
        { ...actor, ...request.params, version: request.body.version },
        request.body,
      ),
    ),
  );
  app.put<Target & { Body: Static<typeof pause> }>(
    `${prefix}/:id/pause`,
    { schema: { params, body: pause } },
    operation('publish', (actor, request) =>
      setAnnouncementPaused(
        db,
        { ...actor, ...request.params, version: request.body.version },
        request.body.paused,
      ),
    ),
  );
  app.patch<Target & { Body: Static<typeof schedule> }>(
    `${prefix}/:id/schedule`,
    { schema: { params, body: schedule } },
    operation('publish', (actor, { params, body }) =>
      changeAnnouncementSchedule(db, { ...actor, ...params, version: body.version }, body),
    ),
  );
  app.post<Target & { Body: Static<typeof cancelSchedule> }>(
    `${prefix}/:id/schedule/cancel`,
    { schema: { params, body: cancelSchedule } },
    operation('publish', (actor, { params, body }) =>
      changeAnnouncementSchedule(db, { ...actor, ...params, version: body.version }, null),
    ),
  );
  app.post<Target & { Body: Static<typeof move> }>(
    `${prefix}/:id/move`,
    { schema: { params, body: move } },
    operation('publish', (actor, { params, body }) =>
      moveAnnouncement(db, { ...actor, ...params, version: body.version }, body),
    ),
  );
  app.put<{ Body: Static<typeof reorder> }>(
    `${prefix}/order`,
    { schema: { body: reorder } },
    operation('publish', (actor, { body }) => reorderAnnouncements(db, actor, body.items)),
  );
  app.put<{ Body: Static<typeof visibility> }>(
    `${prefix}/settings`,
    { schema: { body: visibility } },
    operation('publish', (actor, { body }) =>
      setAnnouncementBarHidden(db, actor, body.version, body.hidden),
    ),
  );
}
