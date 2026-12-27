import { maskCustomerEmail, maskCustomerPhone } from './customer-contact-visibility.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import {
  EMAIL_GMAIL_CLIP_LIMIT_BYTES,
  evaluateEmailPreviewQaWarnings,
  extractPreheaderFromHtml,
  measureEmailHtmlBytes,
} from '@maevelle/contracts';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import * as notifications from '@maevelle/database/notifications';
import { shopperEmailReady } from '../auth/shopper-email.js';
import { resolveEmailSettings, resolveOrganizationEmailSender, resolveStorefrontSettings } from '@maevelle/database/settings';
import { findActiveAdminContext } from '@maevelle/database/platform';
import type { createAuth } from '../auth/auth.js';
import { Resend } from 'resend';

type Auth = ReturnType<typeof createAuth>;
function headers(input: Record<string, string | string[] | undefined>) {
  return new Headers(
    Object.entries(input).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  );
}
async function admin(
  database: DatabaseClient,
  auth: Auth,
  source: Record<string, string | string[] | undefined>,
  capability: string,
) {
  const session = await auth.api.getSession({ headers: headers(source) }).catch(() => null);
  if (!session?.user?.id) return;
  const context = await findActiveAdminContext(database.db, session.user.id, {
    requiredCapability: capability,
    ...(typeof source['x-organization-id'] === 'string'
      ? { organizationId: source['x-organization-id'] }
      : {}),
  });
  return context && { ...context, actorId: session.user.id };
}
function failure(
  reply: { code: (n: number) => { send: (v: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof notifications.ChannelPolicyError)
    return reply.code(error.code === 'NOT_FOUND' ? 404 : 422).send({ error: { code: error.code, message: error.message } });
  if (error instanceof notifications.EmailTemplateVersionError)
    return reply.code(error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 422).send({ error: { code: error.code, message: error.message } });
  if (error instanceof notifications.NotificationDomainError)
    return reply
      .code(error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 422)
      .send({ error: { code: error.code, message: error.message } });
  if (error instanceof notifications.EmailNotificationError)
    return reply
      .code(
        error.code === 'NOT_FOUND'
          ? 404
          : error.code === 'CONFLICT'
            ? 409
            : error.code === 'FORBIDDEN'
              ? 403
              : 422,
      )
      .send({ error: { code: error.code, message: error.message } });
  if (error instanceof notifications.SmsNotificationError)
    return reply
      .code(
        error.code === 'NOT_FOUND'
          ? 404
          : error.code === 'CONFLICT'
            ? 409
            : error.code === 'FORBIDDEN'
              ? 403
              : 422,
      )
      .send({ error: { code: error.code, message: error.message } });
  throw error;
}

export function registerNotificationRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
  config: RuntimeConfig,
) {
  const emailEnvironment = config.emailEnvironment ?? config.nodeEnv;
  const smsProvider =
    config.smsProvider === 'mock' ? notifications.createMockSmsProvider() : undefined;
  const smsRegistry = new notifications.SmsProviderRegistry();
  if (smsProvider) smsRegistry.register(smsProvider);
  const smsRuntime: notifications.SmsRuntimeOptions = {
    enabled: config.smsEnabled,
    providerConfigured: Boolean(smsProvider),
    providerName: config.smsProvider,
    storefrontBaseUrl: config.storefrontBaseUrl,
    senderType: config.smsSenderType,
    ...(config.smsSenderId ? { senderId: config.smsSenderId } : {}),
    ...(config.smsRecipientOverride ? { recipientOverride: config.smsRecipientOverride } : {}),
    allowedTestRecipients: config.smsAllowedTestRecipients,
    environment: config.smsEnvironment,
  };
  app.get('/admin/notifications', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
    return { data: await notifications.listNotifications(database.db, a.organizationId) };
  });
  app.get(
    '/admin/notifications/inbox',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          unreadOnly: Type.Optional(Type.Boolean()),
          search: Type.Optional(Type.String({ maxLength: 120 })),
          category: Type.Optional(
            Type.Union([
              Type.Literal('TRANSACTIONAL'),
              Type.Literal('OPERATIONAL'),
              Type.Literal('SECURITY'),
              Type.Literal('MARKETING'),
              Type.Literal('SYSTEM'),
            ]),
          ),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const query = req.query as {
        page?: number;
        pageSize?: number;
        unreadOnly?: boolean;
        search?: string;
        category?: notifications.NotificationCategory;
      };
      return notifications.listRecipientInboxPage(database.db, {
        organizationId: a.organizationId,
        membershipId: a.membershipId,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        ...(query.unreadOnly !== undefined ? { unreadOnly: query.unreadOnly } : {}),
        ...(query.category ? { category: query.category } : {}),
        ...(query.search?.trim() ? { search: query.search.trim() } : {}),
      });
    },
  );
  app.get('/admin/notifications/inbox/unread-count', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: {
        unreadCount: await notifications.getRecipientUnreadCount(database.db, {
          organizationId: a.organizationId,
          membershipId: a.membershipId,
        }),
      },
    };
  });
  app.post('/admin/notifications/inbox/read-all', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: {
        updated: await notifications.markAllNotificationsRead(database.db, {
          organizationId: a.organizationId,
          membershipId: a.membershipId,
        }),
      },
    };
  });
  app.get(
    '/admin/notifications/history',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          channel: Type.Optional(
            Type.Union([Type.Literal('IN_APP'), Type.Literal('EMAIL'), Type.Literal('SMS')]),
          ),
          status: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
          notificationType: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
          category: Type.Optional(
            Type.Union([
              Type.Literal('TRANSACTIONAL'),
              Type.Literal('OPERATIONAL'),
              Type.Literal('SECURITY'),
              Type.Literal('MARKETING'),
              Type.Literal('SYSTEM'),
            ]),
          ),
          sourceId: Type.Optional(Type.String({ format: 'uuid' })),
          search: Type.Optional(Type.String({ maxLength: 120 })),
          issuesOnly: Type.Optional(Type.Boolean()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const query = req.query as {
        page?: number;
        pageSize?: number;
        channel?: 'IN_APP' | 'EMAIL' | 'SMS';
        status?: string;
        notificationType?: string;
        category?: notifications.NotificationCategory;
        sourceId?: string;
        search?: string;
        issuesOnly?: boolean;
      };
      return notifications.listNotificationHistory(database.db, {
        organizationId: a.organizationId,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.notificationType ? { notificationType: query.notificationType } : {}),
        ...(query.category ? { category: query.category } : {}),
        ...(query.sourceId ? { sourceId: query.sourceId } : {}),
        ...(query.search?.trim() ? { search: query.search.trim() } : {}),
        ...(query.issuesOnly ? { issuesOnly: true } : {}),
      });
    },
  );
  app.get(
    '/admin/notifications/history/:notificationId',
    { schema: { params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const data = await notifications.getNotificationDetail(
            database.db,
            a.organizationId,
            (req.params as { notificationId: string }).notificationId,
          );
        reply.header('cache-control', 'private, no-store');
        if (data.source_domain !== 'shopper_auth' || a.capabilities.includes('customers.sensitive.view')) return { data };
        return { data: { ...data, intended_recipient: maskCustomerEmail(data.intended_recipient),
          effective_recipient: maskCustomerEmail(data.effective_recipient), customer_email: maskCustomerEmail(data.customer_email),
          customer_phone: maskCustomerPhone(data.customer_phone), timeline: data.timeline.map((event) => ({ ...event, metadata: {} })) } };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/history/:notificationId/retry',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({ reason: Type.String({ minLength: 3, maxLength: 500 }) }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.retry');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const notificationId = (req.params as { notificationId: string }).notificationId;
      const body = req.body as { reason: string };
      try {
        const item = await notifications.getNotificationDetail(
          database.db,
          a.organizationId,
          notificationId,
        );
        if (item.channel === 'EMAIL') {
          await notifications.retryEmailNotification(database.db, {
            organizationId: a.organizationId,
            notificationId,
            actorId: a.actorId,
            reason: body.reason,
          });
          return reply.code(204).send();
        }
        if (item.channel === 'SMS') {
          await notifications.retrySmsNotification(database.db, {
            organizationId: a.organizationId,
            notificationId,
            actorId: a.actorId,
            reason: body.reason,
          });
          return reply.code(204).send();
        }
        return reply.code(422).send({
          error: {
            code: 'UNRETRYABLE_CHANNEL',
            message: 'In-app notifications cannot be retried via delivery provider.',
          },
        });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/notifications/catalog', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: notifications.notificationEventCatalog.map((definition) => ({
        eventType: definition.eventType,
        notificationType: definition.notificationType,
        audience: definition.audience,
        category: definition.category,
        priority: definition.priority,
        ...(definition.audience === 'CUSTOMER'
          ? { required: definition.required }
          : { requiredCapability: definition.requiredCapability }),
      })),
    };
  });
  app.get('/admin/notifications/diagnostics', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: await notifications.notificationOperationalHealth(database.db, a.organizationId),
    };
  });
  app.get(
    '/admin/notifications/templates',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          channel: Type.Optional(
            Type.Union([Type.Literal('IN_APP'), Type.Literal('EMAIL'), Type.Literal('SMS')]),
          ),
          status: Type.Optional(
            Type.Union([Type.Literal('DRAFT'), Type.Literal('ACTIVE'), Type.Literal('ARCHIVED')]),
          ),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const query = req.query as {
        page?: number;
        pageSize?: number;
        channel?: 'IN_APP' | 'EMAIL' | 'SMS';
        status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
      };
      return notifications.listNotificationTemplates(database.db, {
        organizationId: a.organizationId,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.status ? { status: query.status } : {}),
      });
    },
  );
  app.post(
    '/admin/notifications/templates',
    {
      schema: {
        body: Type.Object({
          notificationType: Type.String({ minLength: 1, maxLength: 120 }),
          channel: Type.Union([Type.Literal('IN_APP'), Type.Literal('EMAIL'), Type.Literal('SMS')]),
          name: Type.String({ minLength: 1, maxLength: 160 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const body = req.body as {
          notificationType: string;
          channel: 'IN_APP' | 'EMAIL' | 'SMS';
          name: string;
        };
        return reply.code(201).send({
          data: await notifications.createNotificationTemplate(database.db, {
            organizationId: a.organizationId,
            ...body,
          }),
        });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/templates/:templateId/revisions',
    {
      schema: {
        params: Type.Object({ templateId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          subjectTemplate: Type.Optional(Type.String({ maxLength: 300 })),
          bodyTemplate: Type.String({ minLength: 1, maxLength: 20_000 }),
          variableSchema: Type.Record(
            Type.String({ pattern: '^[a-zA-Z][a-zA-Z0-9_]*$' }),
            Type.Object({
              required: Type.Optional(Type.Boolean()),
              maxLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 10_000 })),
            }),
          ),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as {
        subjectTemplate?: string;
        bodyTemplate: string;
        variableSchema: notifications.TemplateVariableSchema;
      };
      try {
        return reply.code(201).send({
          data: await notifications.createTemplateRevision(database.db, {
            organizationId: a.organizationId,
            templateId: (req.params as { templateId: string }).templateId,
            bodyTemplate: body.bodyTemplate,
            variableSchema: body.variableSchema,
            ...(body.subjectTemplate !== undefined
              ? { subjectTemplate: body.subjectTemplate }
              : {}),
          }),
        });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/templates/:templateId/revisions/:revisionId/publish',
    {
      schema: {
        params: Type.Object({
          templateId: Type.String({ format: 'uuid' }),
          revisionId: Type.String({ format: 'uuid' }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const params = req.params as { templateId: string; revisionId: string };
      try {
        await notifications.publishTemplateRevision(
          database.db,
          a.organizationId,
          params.templateId,
          params.revisionId,
        );
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/template-revisions/:revisionId/preview',
    {
      schema: {
        params: Type.Object({ revisionId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          variables: Type.Record(
            Type.String(),
            Type.Union([Type.String(), Type.Number(), Type.Boolean()]),
          ),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        return {
          data: await notifications.previewNotificationTemplate(database.db, {
            organizationId: a.organizationId,
            revisionId: (req.params as { revisionId: string }).revisionId,
            variables: (req.body as { variables: notifications.TemplateVariables }).variables,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/intents/:intentId/cancel',
    {
      schema: {
        params: Type.Object({ intentId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({ reason: Type.String({ minLength: 1, maxLength: 500 }) }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        return {
          data: await notifications.cancelNotificationIntent(database.db, {
            organizationId: a.organizationId,
            intentId: (req.params as { intentId: string }).intentId,
            actorId: a.actorId,
            reason: (req.body as { reason: string }).reason,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/deliveries/:notificationId/schedule',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          scheduledFor: Type.String({ format: 'date-time' }),
          expiresAt: Type.Optional(Type.String({ format: 'date-time' })),
          reason: Type.String({ minLength: 1, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as { scheduledFor: string; expiresAt?: string; reason: string };
      try {
        return {
          data: await notifications.scheduleNotificationDelivery(database.db, {
            organizationId: a.organizationId,
            notificationId: (req.params as { notificationId: string }).notificationId,
            actorId: a.actorId,
            scheduledFor: new Date(body.scheduledFor),
            reason: body.reason,
            ...(body.expiresAt ? { expiresAt: new Date(body.expiresAt) } : {}),
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/:notificationId/read',
    { schema: { params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        await notifications.markNotificationRead(database.db, {
          organizationId: a.organizationId,
          recipientType: 'MEMBERSHIP',
          recipientId: a.membershipId,
          notificationId: (req.params as { notificationId: string }).notificationId,
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/notifications/preferences/me', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await notifications.listNotificationPreferences(database.db, {
        organizationId: a.organizationId,
        recipientType: 'MEMBERSHIP',
        recipientId: a.membershipId,
      }),
    };
  });
  app.get('/admin/notifications/preferences/me/policies', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: await notifications.listStaffPreferencePolicies(database.db) };
  });
  app.post(
    '/admin/notifications/preferences/me',
    {
      schema: {
        body: Type.Object({
          notificationType: Type.String({ minLength: 1, maxLength: 120 }),
          channel: Type.Union([Type.Literal('IN_APP'), Type.Literal('EMAIL')]),
          enabled: Type.Boolean(),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = req.body as { notificationType: string; channel: 'IN_APP' | 'EMAIL'; enabled: boolean };
        if (body.channel !== 'IN_APP' || !notifications.notificationEventCatalog.some((definition) => definition.audience === 'STAFF' && definition.notificationType === body.notificationType))
          return reply.code(422).send({ error: { code: 'VALIDATION_FAILED', message: 'Personal preferences are available only for supported staff inbox alerts.' } });
        await notifications.setNotificationPreference(database.db, {
          organizationId: a.organizationId,
          recipientType: 'MEMBERSHIP',
          recipientId: a.membershipId,
          ...body,
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/notifications/preferences',
    {
      schema: {
        body: Type.Object({
          recipientType: Type.Union([Type.Literal('MEMBERSHIP'), Type.Literal('CUSTOMER')]),
          recipientId: Type.String({ format: 'uuid' }),
          notificationType: Type.String({ minLength: 1, maxLength: 120 }),
          channel: Type.Union([Type.Literal('IN_APP'), Type.Literal('EMAIL')]),
          enabled: Type.Boolean(),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
      const body = req.body as {
        recipientType: 'MEMBERSHIP' | 'CUSTOMER';
        recipientId: string;
        notificationType: string;
        channel: 'IN_APP' | 'EMAIL';
        enabled: boolean;
      };
      try {
        await notifications.setNotificationPreference(database.db, {
          organizationId: a.organizationId,
          ...body,
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/integrations', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'integrations.view');
    if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
    const [health, operations] = await Promise.all([
      notifications.integrationHealth(database.db, a.organizationId),
      notifications.integrationOperations(database.db, a.organizationId),
    ]);
    return { data: { health, ...operations } };
  });
  app.get('/admin/integrations/integrity', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'integrations.view');
    if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
    return {
      data: await notifications.verifyNotificationIntegrationIntegrity(
        database.db,
        a.organizationId,
      ),
    };
  });
  app.post(
    '/admin/integrations/operations/:operationId/reconcile',
    {
      schema: {
        params: Type.Object({ operationId: Type.String() }),
        body: Type.Object({
          outcome: Type.Union([
            Type.Literal('CONFIRMED_SUCCESS'),
            Type.Literal('CONFIRMED_FAILURE'),
            Type.Literal('RECONCILIATION_REQUIRED'),
          ]),
          externalReference: Type.Optional(Type.String()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'integrations.manage');
      if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        await notifications.reconcileIntegrationOperation(database.db, {
          organizationId: a.organizationId,
          operationId: (req.params as { operationId: string }).operationId,
          ...(req.body as {
            outcome: 'CONFIRMED_SUCCESS' | 'CONFIRMED_FAILURE' | 'RECONCILIATION_REQUIRED';
            externalReference?: string;
          }),
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/integrations/webhooks',
    {
      schema: {
        body: Type.Object({
          name: Type.String({ minLength: 1, maxLength: 160 }),
          endpointUrl: Type.String(),
          eventTypes: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'webhooks.manage');
      if (!a) return reply.code(403).send({ error: 'FORBIDDEN' });
      try {
        const body = req.body as { name: string; endpointUrl: string; eventTypes: string[] };
        return reply.code(201).send({
          data: await notifications.createWebhookEndpoint(database.db, {
            organizationId: a.organizationId,
            actorId: a.actorId,
            ...body,
            encryptionKey: {
              id: 'runtime-auth-key',
              value: Buffer.from(config.authEncryptionKey, 'base64'),
            },
          }),
        });
      } catch (e) {
        return failure(reply, e);
      }
    },
  );

  async function getRenderOptions(organizationId: string, identity: 'accounts' | 'orders' | 'team' | 'support' = 'orders') {
    const emailRes = await resolveEmailSettings(database.db, organizationId, config);
    const storefront = await resolveStorefrontSettings(database.db, organizationId, config);
    const sender = await resolveOrganizationEmailSender(database.db, organizationId, { fromName: config.emailFromName, fromAddress: config.emailFromAddress, replyTo: config.emailReplyTo }, identity);
    return {
      storefrontBaseUrl: storefront.publicBaseUrl,
      supportEmail: sender.replyTo,
      senderFrom: sender.senderFrom,
      ...(emailRes.readiness.environment !== 'production'
        ? { environmentLabel: emailRes.readiness.environment.toUpperCase() }
        : {}),
    };
  }

  app.get(
    '/admin/email/operations',
    {
      schema: {
        querystring: Type.Object({
          page: Type.Optional(Type.Integer({ minimum: 1 })),
          pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
          status: Type.Optional(Type.String()),
          notificationType: Type.Optional(Type.String()),
          search: Type.Optional(Type.String({ maxLength: 200 })),
          sourceId: Type.Optional(Type.String({ format: 'uuid' })),
          customerId: Type.Optional(Type.String({ format: 'uuid' })),
          recipient: Type.Optional(Type.String({ maxLength: 200 })),
          triggerType: Type.Optional(Type.String({ maxLength: 40 })),
          provider: Type.Optional(Type.String({ maxLength: 80 })),
          createdAfter: Type.Optional(Type.String({ format: 'date-time' })),
          createdBefore: Type.Optional(Type.String({ format: 'date-time' })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const query = req.query as {
        page?: number;
        pageSize?: number;
        status?: string;
        notificationType?: string;
        search?: string;
        sourceId?: string;
        customerId?: string;
        recipient?: string;
        triggerType?: string;
        provider?: string;
        createdAfter?: string;
        createdBefore?: string;
      };
      const canSeeShopperContact = a.capabilities.includes('customers.sensitive.view');
      const result = await notifications.listEmailNotifications(database.db, {
        canSearchShopperRecipient: canSeeShopperContact,
        organizationId: a.organizationId,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        ...(query.status ? { status: query.status } : {}),
        ...(query.notificationType ? { notificationType: query.notificationType } : {}),
        ...(query.search ? { search: query.search } : {}),
        ...(query.sourceId ? { sourceId: query.sourceId } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.recipient ? { recipient: query.recipient } : {}),
        ...(query.triggerType ? { triggerType: query.triggerType } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.createdAfter ? { createdAfter: query.createdAfter } : {}),
        ...(query.createdBefore ? { createdBefore: query.createdBefore } : {}),
      });
      reply.header('cache-control', 'private, no-store');
      if (canSeeShopperContact) return result;
      return {
        ...result,
        data: result.data.map((item) =>
          item.source_domain === 'shopper_auth'
            ? {
                ...item,
                intended_recipient: maskCustomerEmail(
                  typeof item.intended_recipient === 'string' ? item.intended_recipient : null,
                ),
                effective_recipient: maskCustomerEmail(
                  typeof item.effective_recipient === 'string' ? item.effective_recipient : null,
                ),
                failure_message: null,
              }
            : item,
        ),
      };
    },
  );
  app.get(
    '/admin/email/operations/:notificationId',
    { schema: { params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const data = await notifications.getEmailNotification(
          database.db,
          a.organizationId,
          (req.params as { notificationId: string }).notificationId,
        );
        reply.header('cache-control', 'private, no-store');
        if (
          data.source_domain !== 'shopper_auth' ||
          a.capabilities.includes('customers.sensitive.view')
        )
          return { data };
        return {
          data: {
            ...data,
            intended_recipient: maskCustomerEmail(data.intended_recipient),
            effective_recipient: maskCustomerEmail(data.effective_recipient),
            failure_message: null,
            timeline: data.timeline.map((event) => ({ ...event, metadata: {} })),
          },
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/email/policies', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: await notifications.listEmailPolicies(database.db, a.organizationId) };
  });
  app.patch('/admin/email/policies/:notificationType/enabled', {
    schema: { params: Type.Object({ notificationType: Type.String() }), body: Type.Object({ enabled: Type.Boolean(), reason: Type.String({ minLength: 3, maxLength: 500 }) }) },
  }, async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.manage');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    try {
      const body = req.body as { enabled: boolean; reason: string };
      return { data: await notifications.updateNotificationChannelEnabled(database.db, { organizationId: a.organizationId, actorId: a.actorId, notificationType: (req.params as { notificationType: string }).notificationType, channel: 'EMAIL', ...body }) };
    } catch (error) { return failure(reply, error); }
  });
  app.patch(
    '/admin/email/policies/:notificationType',
    {
      schema: {
        params: Type.Object({ notificationType: Type.String() }),
        body: Type.Object({
          enabled: Type.Boolean(),
          automaticEnabled: Type.Boolean(),
          manualAllowed: Type.Boolean(),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.updateEmailPolicy(database.db, {
          organizationId: a.organizationId,
          notificationType: (req.params as { notificationType: string }).notificationType,
          actorId: a.actorId,
          ...(req.body as {
            enabled: boolean;
            automaticEnabled: boolean;
            manualAllowed: boolean;
            reason: string;
          }),
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/email/templates', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: [
        ...(await notifications.listOrderEmailTemplateSummaries(database.db, a.organizationId)),
        ...(await notifications.listSecurityEmailTemplateSummaries(database.db, a.organizationId, [...notifications.shopperEmailTemplates, ...notifications.staffVerificationEmailTemplates, notifications.staffSecurityNoticeTemplate, notifications.reviewInvitationEmailTemplate, notifications.reviewResponseEmailTemplate])),
      ],
    };
  });
  app.get('/admin/email/templates/:key/versions', {
    schema: { params: Type.Object({ key: Type.String({ maxLength: 80 }) }), querystring: Type.Object({ page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) }) },
  }, async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    try { return { data: await notifications.listOrderEmailTemplateVersions(database.db, a.organizationId, (req.params as { key: string }).key, (req.query as { page?: number }).page ?? 1) }; }
    catch (error) { return failure(reply, error); }
  });
  app.post('/admin/email/templates/:key/versions', {
    schema: { params: Type.Object({ key: Type.String({ maxLength: 80 }) }), body: Type.Object({
      subject: Type.String({ minLength: 1, maxLength: 180 }), heading: Type.String({ minLength: 1, maxLength: 160 }),
      message: Type.String({ minLength: 1, maxLength: 2000 }), cta: Type.String({ minLength: 1, maxLength: 80 }),
    }, { additionalProperties: false }) },
  }, async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.manage');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    if (notifications.isSecurityEmailKey((req.params as { key: string }).key) && a.membershipType !== 'OWNER') return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Only an owner can edit security email templates.' } });
    try { return { data: await notifications.createOrderEmailTemplateDraft(database.db, { organizationId: a.organizationId, actorId: a.actorId, key: (req.params as { key: string }).key, copy: req.body as { subject: string; heading: string; message: string; cta: string } }) }; }
    catch (error) { return failure(reply, error); }
  });
  app.post('/admin/email/templates/:key/versions/:versionId/publish', {
    schema: { params: Type.Object({ key: Type.String({ maxLength: 80 }), versionId: Type.String({ format: 'uuid' }) }), body: Type.Object({ reason: Type.String({ minLength: 3, maxLength: 500 }) }, { additionalProperties: false }) },
  }, async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.manage');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    if (notifications.isSecurityEmailKey((req.params as { key: string }).key) && a.membershipType !== 'OWNER') return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Only an owner can publish security email templates.' } });
    try { return { data: await notifications.publishOrderEmailTemplateVersion(database.db, { organizationId: a.organizationId, actorId: a.actorId, ...(req.params as { key: string; versionId: string }), ...(req.body as { reason: string }) }) }; }
    catch (error) { return failure(reply, error); }
  });
  const buildPreviewQa = (
    notificationType: string,
    payload: { readonly subject: string; readonly html: string; readonly text: string },
  ) => {
    const htmlByteLength = measureEmailHtmlBytes(payload.html);
    const gmailClipLimitBytes = EMAIL_GMAIL_CLIP_LIMIT_BYTES;
    const preheader = extractPreheaderFromHtml(payload.html);
    const isSecurity =
      notificationType.startsWith('IAM_') ||
      notificationType.startsWith('SHOPPER_') ||
      notificationType === 'STAFF_SECURITY_NOTICE_PREVIEW';
    const isOptionalPolicy =
      notificationType === 'REVIEW_REQUEST' ||
      notificationType === 'REVIEW_RESPONSE' ||
      notificationType === 'ORDER_CANCELLED' ||
      notificationType === 'DELIVERY_ATTEMPT_FAILED';
    const unsubscribeEligible = notifications.isUnsubscribableNotificationPolicy({
      notificationType,
      deliveryRequirement: isOptionalPolicy ? 'OPTIONAL' : 'REQUIRED_OPERATIONAL',
      category: isSecurity ? 'SECURITY' : 'TRANSACTIONAL',
    });
    const category = notifications.emailCategoryTagForNotification({
      notificationType,
      category: isSecurity ? 'SECURITY' : 'TRANSACTIONAL',
    });
    const unsubscribeBase =
      config.emailUnsubscribeBaseUrl ??
      (new URL(config.authBaseUrl).protocol === 'https:'
        ? new URL(config.authBaseUrl).origin
        : 'https://api.example.invalid');
    const headersPreview: Record<string, string> = unsubscribeEligible
      ? {
          'List-Unsubscribe': `<${new URL('/public/email/unsubscribe?token=<signed-token>', unsubscribeBase).toString()}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        }
      : {};
    const warnings = evaluateEmailPreviewQaWarnings({
      subject: payload.subject,
      preheader,
      htmlByteLength,
      text: payload.text,
    });
    return {
      preheader,
      htmlByteLength,
      gmailClipLimitBytes,
      category,
      unsubscribeEligible,
      headersPreview,
      warnings,
    };
  };

  app.post(
    '/admin/email/templates/:notificationType/preview',
    {
      schema: {
        params: Type.Object({ notificationType: Type.String() }),
        body: Type.Object({
          orderId: Type.Optional(Type.String({ maxLength: 80 })),
          fixtureKey: Type.Optional(Type.String({ maxLength: 80 })),
          previewVersionId: Type.Optional(Type.String({ format: 'uuid' })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = (req.body ?? {}) as { orderId?: string; fixtureKey?: string; previewVersionId?: string };
      const reqOrderId = body.orderId?.trim();
      const reqFixtureKey = body.fixtureKey?.trim();
      const notificationType = (req.params as { notificationType: string }).notificationType;
      try {
        if (notificationType === 'REVIEW_RESPONSE') {
          const version = await notifications.securityEmailVersion(database.db, a.organizationId, 'review-response', body.previewVersionId);
          const renderOpts = await getRenderOptions(a.organizationId);
          const rendered = notifications.renderReviewResponseEmail('https://example.test/products/sample-product', version.copy, {
            productTitle: 'Embroidered Silk Kurti',
            responseBody: 'Thank you so much for sharing your experience! We are delighted the fit and embroidery met your expectations.',
            supportEmail: renderOpts.supportEmail,
            unsubscribeUrl: 'https://api.example.invalid/public/email/unsubscribe?token=preview',
          });
          return {
            data: {
              ...rendered,
              templateKey: 'review-response',
              templateVersion: version.version,
              intendedRecipient: null,
              isSampleFixture: true,
              qa: buildPreviewQa(notificationType, rendered),
            },
          };
        }
        if (notificationType === 'STAFF_SECURITY_NOTICE_PREVIEW') {
          const version = await notifications.securityEmailVersion(database.db, a.organizationId, 'staff-security-notice', body.previewVersionId);
          const rendered = notifications.renderStaffSecurityNotice(
            'Security Alert: Password updated',
            'Your account password was updated. Other active sessions were signed out.',
            version.copy,
            { organizationName: 'Maevelle', occurredAt: new Date().toISOString() },
          );
          return {
            data: {
              ...rendered,
              templateKey: 'staff-security-notice',
              templateVersion: version.version,
              intendedRecipient: null,
              isSampleFixture: true,
              qa: buildPreviewQa(notificationType, rendered),
            },
          };
        }
        if (notificationType === 'REVIEW_REQUEST') {
          const version = await notifications.securityEmailVersion(database.db, a.organizationId, 'review-invitation', body.previewVersionId);
          const renderOpts = await getRenderOptions(a.organizationId);
          const rendered = notifications.renderReviewInvitationEmail(undefined, version.copy, {
            supportEmail: renderOpts.supportEmail,
            unsubscribeUrl: 'https://api.example.invalid/public/email/unsubscribe?token=preview',
          });
          return {
            data: {
              ...rendered,
              templateKey: 'review-invitation',
              templateVersion: version.version,
              intendedRecipient: null,
              isSampleFixture: true,
              qa: buildPreviewQa(notificationType, rendered),
            },
          };
        }
        if (notifications.isStaffVerificationEmailType(notificationType)) {
          const key = notifications.staffVerificationTemplateKey(notificationType);
          const version = await notifications.securityEmailVersion(database.db, a.organizationId, key, body.previewVersionId);
          const rendered = notifications.renderStaffVerificationEmail(notificationType, undefined, version.copy);
          return {
            data: {
              ...rendered,
              templateKey: key,
              templateVersion: version.version,
              intendedRecipient: null,
              isSampleFixture: true,
              qa: buildPreviewQa(notificationType, rendered),
            },
          };
        }
        if (notifications.isShopperEmailType(notificationType)) {
          const key = notifications.shopperEmailTemplateKey(notificationType);
          const version = await notifications.securityEmailVersion(database.db, a.organizationId, key, body.previewVersionId);
          const renderOpts = await getRenderOptions(a.organizationId);
          const rendered = notifications.renderShopperAuthEmail(notificationType, undefined, version.copy, {
            supportEmail: renderOpts.supportEmail,
            storefrontUrl: renderOpts.storefrontBaseUrl,
          });
          return {
            data: {
              ...rendered,
              templateVersion: version.version,
              intendedRecipient: null,
              isSampleFixture: true,
              qa: buildPreviewQa(notificationType, rendered),
            },
          };
        }
        const previewData = await notifications.previewOrderEmail(database.db, {
          organizationId: a.organizationId,
          ...(reqOrderId ? { orderId: reqOrderId } : {}),
          ...(reqFixtureKey ? { fixtureKey: reqFixtureKey } : {}),
          ...(body.previewVersionId ? { previewVersionId: body.previewVersionId } : {}),
          notificationType: (req.params as { notificationType: string }).notificationType,
          options: await getRenderOptions(a.organizationId),
        });
        return {
          data: {
            ...previewData,
            qa: buildPreviewQa(notificationType, previewData),
          },
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get(
    '/admin/email/orders/:orderId/eligibility',
    { schema: { params: Type.Object({ orderId: Type.String({ minLength: 1, maxLength: 80 }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const emailRes = await resolveEmailSettings(database.db, a.organizationId, config);
      try {
        return {
          data: await notifications.getOrderEmailEligibility(database.db, {
            organizationId: a.organizationId,
            orderId: (req.params as { orderId: string }).orderId,
            globalEnabled: emailRes.settings.enabled,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/email/test-send',
    {
      schema: {
        body: Type.Object({
          notificationType: Type.String(),
          testRecipient: Type.String(),
          senderIdentity: Type.Optional(Type.Union([Type.Literal('accounts'), Type.Literal('orders'), Type.Literal('team'), Type.Literal('support')])),
          orderId: Type.Optional(Type.String({ maxLength: 80 })),
          fixtureKey: Type.Optional(Type.String({ maxLength: 80 })),
          reason: Type.Optional(Type.String({ maxLength: 500 })),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.send');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as {
        notificationType: string;
        testRecipient: string;
        senderIdentity?: 'accounts' | 'orders' | 'team' | 'support';
        orderId?: string;
        fixtureKey?: string;
        reason?: string;
      };
      const emailRes = await resolveEmailSettings(database.db, a.organizationId, config);
      const testRecipient = body.testRecipient.trim().toLowerCase();
      const allowedRecipients =
        emailRes.readiness.environment === 'production'
          ? (config.emailAllowedTestRecipients ?? [])
          : emailRes.settings.allowedTestRecipients.length > 0
            ? emailRes.settings.allowedTestRecipients
            : (config.emailAllowedTestRecipients ?? []);
      if (emailRes.readiness.environment === 'production' && body.orderId?.trim()) {
        return reply.code(422).send({
          error: { code: 'UNSAFE_TEST_DATA', message: 'Production test emails must use sample data.' },
        });
      }
      if (!allowedRecipients.includes(testRecipient)) {
        return reply.code(422).send({
          error: {
            code: 'UNSAFE_TEST_RECIPIENT',
            message: 'The test recipient is not in the deployment allow-list.',
          },
        });
      }
      if (emailRes.readiness.environment === 'production' && !body.reason?.trim()) {
        return reply.code(400).send({
          error: { code: 'INVALID_REQUEST', message: 'A reason is required for a production test email.' },
        });
      }
      if (!config.emailEnabled || !emailRes.settings.enabled || emailRes.readiness.status !== 'ready') {
        return reply.code(409).send({
          error: { code: 'EMAIL_NOT_READY', message: 'Email delivery is not ready. Check Email Settings before sending a test.' },
        });
      }
      try {
        const result = await notifications.sendTestEmail(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          notificationType: body.notificationType,
          ...(body.orderId?.trim() ? { orderId: body.orderId.trim() } : {}),
          ...(body.fixtureKey?.trim() ? { fixtureKey: body.fixtureKey.trim() } : {}),
          testRecipient,
          ...(body.reason?.trim() ? { reason: body.reason.trim() } : {}),
          options: await getRenderOptions(a.organizationId, body.senderIdentity ?? 'orders'),
        });
        return reply.code(201).send({ data: result });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/email/orders/:orderId/send',
    {
      schema: {
        params: Type.Object({ orderId: Type.String({ minLength: 1, maxLength: 80 }) }),
        body: Type.Object({
          notificationType: Type.String(),
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
          testRecipient: Type.Optional(Type.String()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.send');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as {
        notificationType: string;
        idempotencyKey: string;
        reason: string;
        testRecipient?: string;
      };
      const testRecipient = body.testRecipient?.trim().toLowerCase();
      if (
        testRecipient &&
        (emailEnvironment === 'production' ||
          !(config.emailAllowedTestRecipients ?? []).includes(testRecipient))
      )
        return reply.code(422).send({
          error: {
            code: 'UNSAFE_TEST_RECIPIENT',
            message: 'The test recipient is not in the deployment allow-list.',
          },
        });
      try {
        const result = await notifications.createManualOrderEmail(database.db, {
          organizationId: a.organizationId,
          orderId: (req.params as { orderId: string }).orderId,
          notificationType: body.notificationType,
          actorId: a.actorId,
          idempotencyKey: body.idempotencyKey,
          reason: body.reason,
          triggerType: testRecipient ? 'TEST' : 'MANUAL',
          ...(testRecipient ? { recipientOverride: testRecipient } : {}),
          options: await getRenderOptions(a.organizationId),
        });
        return reply.code(result.created ? 201 : 200).send({ data: result });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/email/operations/:notificationId/retry',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({ reason: Type.String({ minLength: 3, maxLength: 500 }) }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.retry');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.retryEmailNotification(database.db, {
          organizationId: a.organizationId,
          notificationId: (req.params as { notificationId: string }).notificationId,
          actorId: a.actorId,
          reason: (req.body as { reason: string }).reason,
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.post(
    '/admin/email/operations/:notificationId/resend',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.send');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const notificationId = (req.params as { notificationId: string }).notificationId;
        const original = (await notifications.getEmailNotification(
          database.db,
          a.organizationId,
          notificationId,
        )) as { source_id: string; notification_type: string };
        const body = req.body as { idempotencyKey: string; reason: string };
        const result = await notifications.createManualOrderEmail(database.db, {
          organizationId: a.organizationId,
          orderId: original.source_id,
          notificationType: original.notification_type,
          actorId: a.actorId,
          idempotencyKey: body.idempotencyKey,
          reason: body.reason,
          triggerType: 'RESEND',
          parentNotificationId: notificationId,
          options: await getRenderOptions(a.organizationId),
        });
        return reply.code(result.created ? 201 : 200).send({ data: result });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/email/suppressions', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: await notifications.listEmailSuppressions(database.db, a.organizationId) };
  });
  app.post(
    '/admin/email/suppressions',
    {
      schema: {
        body: Type.Object({
          email: Type.String(),
          active: Type.Boolean(),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.suppressions.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.setEmailSuppression(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          ...(req.body as { email: string; active: boolean; reason: string }),
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );
  app.get('/admin/email/diagnostics', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    const emailRes = await resolveEmailSettings(database.db, a.organizationId, config);
    return {
      data: {
        provider: emailRes.settings.provider,
        shopperEmailReady: await shopperEmailReady(config, database, a.organizationId),
        environment: emailRes.readiness.environment,
        enabled: emailRes.readiness.effectiveEnabled,
        from: `${emailRes.settings.fromName} <${emailRes.settings.fromAddress}>`,
        replyTo: emailRes.settings.replyTo,
        providerConfigured: emailRes.readiness.providerConfigured,
        webhookConfigured: emailRes.readiness.webhookConfigured,
        testRecipientOverride: emailRes.settings.testRecipientOverride,
        allowedTestRecipients:
          emailRes.readiness.environment === 'production'
            ? (config.emailAllowedTestRecipients ?? [])
            : emailRes.settings.allowedTestRecipients.length > 0
              ? emailRes.settings.allowedTestRecipients
              : (config.emailAllowedTestRecipients ?? []),
        ...(await notifications.emailOperationalSummary(database.db, a.organizationId)),
      },
    };
  });

  app.get('/admin/sms/operations', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    const query = req.query as {
      status?: string;
      sourceId?: string;
      customerId?: string;
      notificationType?: string;
      templateKey?: string;
      triggerType?: string;
      encoding?: string;
      provider?: string;
      search?: string;
      createdFrom?: string;
      createdTo?: string;
      page?: string;
      pageSize?: string;
    };
    return {
      data: await notifications.listSmsNotifications(database.db, {
        organizationId: a.organizationId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.sourceId ? { sourceId: query.sourceId } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.notificationType ? { notificationType: query.notificationType } : {}),
        ...(query.templateKey ? { templateKey: query.templateKey } : {}),
        ...(query.triggerType ? { triggerType: query.triggerType } : {}),
        ...(query.encoding ? { encoding: query.encoding } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.search ? { search: query.search } : {}),
        ...(query.createdFrom ? { createdFrom: query.createdFrom } : {}),
        ...(query.createdTo ? { createdTo: query.createdTo } : {}),
        ...(query.page ? { page: Number(query.page) } : {}),
        ...(query.pageSize ? { pageSize: Number(query.pageSize) } : {}),
      }),
    };
  });

  app.get(
    '/admin/sms/operations/:notificationId',
    { schema: { params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const detail = await notifications.getSmsNotification(
          database.db,
          a.organizationId,
          (req.params as { notificationId: string }).notificationId,
        );
        const capabilities = new Set(a.capabilities);
        const stateActions = detail.availableActions;
        return {
          data: {
            ...detail,
            permissions: {
              canRetry: capabilities.has('notifications.sms.retry'),
              canResend: capabilities.has('notifications.sms.resend'),
              canPreview: capabilities.has('notifications.sms.preview'),
            },
            availableActions: {
              ...stateActions,
              canRetry: stateActions.canRetry && capabilities.has('notifications.sms.retry'),
              canResend: stateActions.canResend && capabilities.has('notifications.sms.resend'),
              canPreview: stateActions.canPreview && capabilities.has('notifications.sms.preview'),
            },
          },
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.get('/admin/sms/policies', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: await notifications.listSmsPolicies(database.db, a.organizationId) };
  });

  app.patch('/admin/sms/policies/:notificationType/enabled', {
    schema: { params: Type.Object({ notificationType: Type.String() }), body: Type.Object({ enabled: Type.Boolean(), reason: Type.String({ minLength: 3, maxLength: 500 }) }) },
  }, async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.configure_policy');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    try {
      const body = req.body as { enabled: boolean; reason: string };
      return { data: await notifications.updateNotificationChannelEnabled(database.db, { organizationId: a.organizationId, actorId: a.actorId, notificationType: (req.params as { notificationType: string }).notificationType, channel: 'SMS', ...body }) };
    } catch (error) { return failure(reply, error); }
  });
  app.patch(
    '/admin/sms/policies/:notificationType',
    {
      schema: {
        params: Type.Object({ notificationType: Type.String() }),
        body: Type.Object({
          enabled: Type.Boolean(),
          automaticEnabled: Type.Boolean(),
          manualAllowed: Type.Boolean(),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.configure_policy');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.updateSmsPolicy(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          notificationType: (req.params as { notificationType: string }).notificationType,
          ...(req.body as {
            enabled: boolean;
            automaticEnabled: boolean;
            manualAllowed: boolean;
            reason: string;
          }),
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.get('/admin/sms/templates', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: [...notifications.listTransactionalSmsTemplates(), { key: 'review-request', version: 1, event: 'REVIEW_REQUEST', description: 'Review invitation with a protected link; sample previews omit the link.' }] };
  });

  app.post(
    '/admin/sms/templates/:notificationType/preview',
    {
      schema: {
        params: Type.Object({ notificationType: Type.String() }),
        body: Type.Object({
          orderId: Type.Optional(Type.String()),
          orderNumber: Type.Optional(Type.String()),
          totalAmount: Type.Optional(Type.String()),
          phone: Type.Optional(Type.String()),
          customerName: Type.Optional(Type.String()),
          trackingUrl: Type.Optional(Type.String()),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.preview');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as {
        orderId?: string;
        orderNumber?: string;
        totalAmount?: string;
        phone?: string;
        customerName?: string;
        trackingUrl?: string;
      };
      try {
        if ((req.params as { notificationType: string }).notificationType === 'REVIEW_REQUEST') {
          const rendered = notifications.renderReviewInvitationSms();
          const segmentCapacity = rendered.perSegmentLimit * rendered.segmentCount;
          return { data: { ...rendered, segmentCapacity, unitsRemainingInSegment: Math.max(0, segmentCapacity-rendered.encodingUnitCount), intendedRecipient: null, normalizedRecipient: null, phoneValidation: 'MISSING', isSampleFixture: true } };
        }
        return {
          data: await notifications.previewOrderSms(database.db, {
            organizationId: a.organizationId,
            notificationType: (req.params as { notificationType: string }).notificationType,
            ...(body.orderId ? { orderId: body.orderId } : {}),
            fixture: body,
            storefrontBaseUrl: config.storefrontBaseUrl,
          }),
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.get(
    '/admin/sms/orders/:orderId/eligibility',
    { schema: { params: Type.Object({ orderId: Type.String() }) } },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.view');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const eligibility = await notifications.getOrderSmsEligibility(database.db, {
          organizationId: a.organizationId,
          orderId: (req.params as { orderId: string }).orderId,
          runtime: smsRuntime,
        });
        const capabilities = new Set(a.capabilities);
        return {
          data: {
            ...eligibility,
            permissions: {
              canManualSend: capabilities.has('notifications.sms.manual_send'),
              canPreview: capabilities.has('notifications.sms.preview'),
              canRetry: capabilities.has('notifications.sms.retry'),
              canResend: capabilities.has('notifications.sms.resend'),
            },
            events: eligibility.events.map((event) => ({
              ...event,
              canSendManually:
                event.canSendManually && capabilities.has('notifications.sms.manual_send'),
            })),
          },
        };
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  const sendSms = async (
    req: FastifyRequest,
    reply: FastifyReply,
    capability: string,
    triggerType: 'MANUAL' | 'TEST' | 'RESEND' = 'MANUAL',
  ) => {
    const a = await admin(database, auth, req.headers, capability);
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    const body = req.body as {
      notificationType: string;
      idempotencyKey: string;
      reason: string;
      testRecipient?: string;
      parentNotificationId?: string;
    };
    if (
      body.testRecipient &&
      (!config.smsTestMode || !config.smsAllowedTestRecipients.includes(body.testRecipient))
    )
      return reply.code(422).send({
        error: {
          code: 'UNSAFE_TEST_RECIPIENT',
          message: 'The SMS test recipient is not in the deployment allow-list.',
        },
      });
    try {
      const result = await notifications.createManualOrderSms(database.db, {
        organizationId: a.organizationId,
        actorId: a.actorId,
        orderId: (req.params as { orderId: string }).orderId,
        notificationType: body.notificationType,
        idempotencyKey: body.idempotencyKey,
        reason: body.reason,
        triggerType,
        ...(body.testRecipient ? { recipientOverride: body.testRecipient } : {}),
        ...(body.parentNotificationId ? { parentNotificationId: body.parentNotificationId } : {}),
        runtime: smsRuntime,
      });
      return reply.code(result.created ? 201 : 200).send({ data: result });
    } catch (error) {
      return failure(reply, error);
    }
  };

  app.post(
    '/admin/sms/orders/:orderId/send',
    {
      schema: {
        params: Type.Object({ orderId: Type.String() }),
        body: Type.Object({
          notificationType: Type.String(),
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    (req, reply) => sendSms(req, reply, 'notifications.sms.manual_send'),
  );
  app.post(
    '/admin/sms/orders/:orderId/test',
    {
      schema: {
        params: Type.Object({ orderId: Type.String() }),
        body: Type.Object({
          notificationType: Type.String(),
          testRecipient: Type.String(),
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    (req, reply) => sendSms(req, reply, 'notifications.sms.test_send', 'TEST'),
  );

  app.post(
    '/admin/sms/test-lab',
    {
      schema: {
        body: Type.Object({
          orderId: Type.String(),
          notificationType: Type.String(),
          testRecipient: Type.String(),
          scenario: Type.Union([
            Type.Literal('ACCEPTED'),
            Type.Literal('DELIVERED'),
            Type.Literal('DELAYED'),
            Type.Literal('TRANSIENT_FAILURE'),
            Type.Literal('PERMANENT_FAILURE'),
            Type.Literal('RATE_LIMITED'),
            Type.Literal('UNKNOWN_OUTCOME'),
            Type.Literal('UNDELIVERABLE'),
          ]),
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.test_send');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      const body = req.body as {
        orderId: string;
        notificationType: string;
        testRecipient: string;
        scenario: notifications.MockSmsMode;
        idempotencyKey: string;
        reason: string;
      };
      const normalized = notifications.normalizeBangladeshPhone(body.testRecipient);
      if (
        config.smsEnvironment === 'production' ||
        !config.smsTestMode ||
        config.smsProvider !== 'mock'
      )
        return reply.code(409).send({
          error: {
            code: 'MOCK_LAB_UNAVAILABLE',
            message:
              'Mock lifecycle scenarios are available only with SMS_PROVIDER=mock in a non-production test environment.',
          },
        });
      if (!normalized.valid || !config.smsAllowedTestRecipients.includes(normalized.normalized))
        return reply.code(422).send({
          error: {
            code: 'UNSAFE_TEST_RECIPIENT',
            message:
              'Choose a valid Bangladesh mobile from the deployment test-recipient allow-list.',
          },
        });
      try {
        const result = await notifications.createManualOrderSms(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          orderId: body.orderId,
          notificationType: body.notificationType,
          idempotencyKey: body.idempotencyKey,
          reason: body.reason,
          triggerType: 'TEST',
          recipientOverride: normalized.normalized,
          runtime: smsRuntime,
        });
        if (result.created)
          await notifications.runSmsTestScenario(database.db, {
            organizationId: a.organizationId,
            notificationId: result.id,
            scenario: body.scenario,
          });
        const detail = await notifications.getSmsNotification(
          database.db,
          a.organizationId,
          result.id,
        );
        const capabilities = new Set(a.capabilities);
        return reply.code(result.created ? 201 : 200).send({
          data: {
            ...detail,
            permissions: {
              canRetry: capabilities.has('notifications.sms.retry'),
              canResend: capabilities.has('notifications.sms.resend'),
              canPreview: capabilities.has('notifications.sms.preview'),
            },
            availableActions: {
              ...detail.availableActions,
              canRetry:
                detail.availableActions.canRetry && capabilities.has('notifications.sms.retry'),
              canResend:
                detail.availableActions.canResend && capabilities.has('notifications.sms.resend'),
              canPreview:
                detail.availableActions.canPreview && capabilities.has('notifications.sms.preview'),
            },
          },
        });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.post(
    '/admin/sms/operations/:notificationId/retry',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({ reason: Type.String({ minLength: 3, maxLength: 500 }) }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.retry');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.retrySmsNotification(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          notificationId: (req.params as { notificationId: string }).notificationId,
          reason: (req.body as { reason: string }).reason,
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.post(
    '/admin/sms/operations/:notificationId/resend',
    {
      schema: {
        params: Type.Object({ notificationId: Type.String({ format: 'uuid' }) }),
        body: Type.Object({
          idempotencyKey: Type.String({ minLength: 8, maxLength: 200 }),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.resend');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        const id = (req.params as { notificationId: string }).notificationId;
        const original = (await notifications.getSmsNotification(
          database.db,
          a.organizationId,
          id,
        )) as unknown as { source_id: string; notification_type: string };
        const body = req.body as { idempotencyKey: string; reason: string };
        const result = await notifications.createManualOrderSms(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          orderId: original.source_id,
          notificationType: original.notification_type,
          idempotencyKey: body.idempotencyKey,
          reason: body.reason,
          triggerType: 'RESEND',
          parentNotificationId: id,
          runtime: smsRuntime,
        });
        return reply.code(result.created ? 201 : 200).send({ data: result });
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.get('/admin/sms/suppressions', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.suppression.view');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return { data: await notifications.listSmsSuppressions(database.db, a.organizationId) };
  });
  app.post(
    '/admin/sms/suppressions',
    {
      schema: {
        body: Type.Object({
          phone: Type.String(),
          active: Type.Boolean(),
          reason: Type.String({ minLength: 3, maxLength: 500 }),
        }),
      },
    },
    async (req, reply) => {
      const a = await admin(database, auth, req.headers, 'notifications.sms.suppression.manage');
      if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      try {
        await notifications.setSmsSuppression(database.db, {
          organizationId: a.organizationId,
          actorId: a.actorId,
          ...(req.body as { phone: string; active: boolean; reason: string }),
        });
        return reply.code(204).send();
      } catch (error) {
        return failure(reply, error);
      }
    },
  );

  app.get('/admin/sms/diagnostics', async (req, reply) => {
    const a = await admin(database, auth, req.headers, 'notifications.sms.diagnostics');
    if (!a) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    return {
      data: await notifications.smsOperationalSummary(
        database.db,
        a.organizationId,
        smsRuntime,
        smsProvider,
      ),
    };
  });

  app.post(
    '/webhooks/sms/:provider',
    { schema: { params: Type.Object({ provider: Type.String({ maxLength: 80 }) }) } },
    async (req, reply) => {
      const provider = smsRegistry.get((req.params as { provider: string }).provider);
      if (
        !provider ||
        !provider.capabilities.has('DELIVERY_CALLBACK') ||
        !provider.verifyAndParseWebhook
      )
        return reply.code(404).send({
          error: {
            code: 'SMS_WEBHOOK_UNAVAILABLE',
            message: 'This SMS provider has no registered callback handler.',
          },
        });
      const rawBody = (req as typeof req & { rawBody?: string }).rawBody;
      if (!rawBody)
        return reply.code(400).send({
          error: { code: 'INVALID_WEBHOOK', message: 'A raw callback body is required.' },
        });
      try {
        const parsed = await provider.verifyAndParseWebhook({
          rawBody,
          headers: Object.fromEntries(
            Object.entries(req.headers).map(([key, value]) => [
              key,
              typeof value === 'string' ? value : undefined,
            ]),
          ),
        });
        for (const event of parsed)
          await notifications.applySmsDeliveryEvent(database.db, provider.name, event);
        return reply.code(204).send();
      } catch {
        return reply.code(400).send({
          error: {
            code: 'INVALID_WEBHOOK',
            message: 'SMS callback authentication or payload validation failed.',
          },
        });
      }
    },
  );

  app.post('/webhooks/resend', async (req, reply) => {
    if (!config.resendWebhookSecret)
      return reply
        .code(503)
        .send({ error: { code: 'WEBHOOK_NOT_CONFIGURED', message: 'Webhook is not configured.' } });
    const rawBody = (req as typeof req & { rawBody?: string }).rawBody;
    const id = req.headers['svix-id'];
    const timestamp = req.headers['svix-timestamp'];
    const signature = req.headers['svix-signature'];
    if (
      !rawBody ||
      typeof id !== 'string' ||
      typeof timestamp !== 'string' ||
      typeof signature !== 'string'
    )
      return reply.code(400).send({
        error: { code: 'INVALID_WEBHOOK', message: 'Webhook signature headers are missing.' },
      });
    let event: { type: string; created_at?: string; data: Record<string, unknown> };
    try {
      const resend = new Resend(config.resendApiKey ?? 're_webhook_verification_only');
      event = resend.webhooks.verify({
        payload: rawBody,
        headers: { id, timestamp, signature },
        webhookSecret: config.resendWebhookSecret,
      }) as unknown as { type: string; created_at?: string; data: Record<string, unknown> };
    } catch {
      return reply
        .code(400)
        .send({ error: { code: 'INVALID_WEBHOOK', message: 'Webhook signature is invalid.' } });
    }
    if (event.type === 'email.clicked' || event.type === 'email.opened')
      return reply.code(204).send();
    try {
      await notifications.ingestResendWebhook(database.db, {
        providerEventId: id,
        type: event.type,
        ...(event.created_at ? { createdAt: event.created_at } : {}),
        data: event.data,
        rawPayload: JSON.parse(rawBody) as Record<string, unknown>,
      });
      return reply.code(204).send();
    } catch (error) {
      req.log.error(
        { err: error, providerEventId: id },
        'Verified Resend webhook could not be persisted.',
      );
      return reply.code(500).send({
        error: { code: 'WEBHOOK_PROCESSING_FAILED', message: 'Webhook could not be processed.' },
      });
    }
  });

  const unsubscribeSecret = config.emailUnsubscribeSecret ?? config.betterAuthSecret;
  const extractUnsubscribeToken = (req: FastifyRequest): string | undefined => {
    const query = (req.query ?? {}) as { token?: unknown };
    if (typeof query.token === 'string' && query.token.trim()) return query.token.trim();
    const body = req.body;
    if (Buffer.isBuffer(body)) {
      const params = new URLSearchParams(body.toString('utf8'));
      const candidate = params.get('token')?.trim();
      if (candidate) return candidate;
    } else if (body && typeof body === 'object' && typeof (body as { token?: unknown }).token === 'string') {
      const candidate = (body as { token: string }).token.trim();
      if (candidate) return candidate;
    }
    return undefined;
  };
  const wantsHtmlResponse = (req: FastifyRequest): boolean => {
    const accept = typeof req.headers.accept === 'string' ? req.headers.accept : '';
    return accept.includes('text/html');
  };
  const sendUnsubscribeHtml = (reply: FastifyReply, statusCode: number, html: string) =>
    reply
      .code(statusCode)
      .header('cache-control', 'private, no-store')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
      .type('text/html; charset=utf-8')
      .send(html);

  // Scanner-safe GET: never mutates state on prefetch/link-scanner crawl.
  app.get('/public/email/unsubscribe', async (req, reply) => {
    const token = extractUnsubscribeToken(req);
    const verified = notifications.verifyEmailUnsubscribeToken(token, unsubscribeSecret);
    if (!verified || !token) {
      return sendUnsubscribeHtml(
        reply,
        400,
        notifications.renderUnsubscribePageHtml({
          state: 'invalid',
          supportEmail: config.emailReplyTo,
          storefrontUrl: config.storefrontBaseUrl,
        }),
      );
    }
    const base =
      config.emailUnsubscribeBaseUrl ??
      (new URL(config.authBaseUrl).protocol === 'https:'
        ? new URL(config.authBaseUrl).origin
        : config.authBaseUrl);
    const actionUrl = `${new URL('/public/email/unsubscribe', base).toString()}?token=${encodeURIComponent(token)}`;
    return sendUnsubscribeHtml(
      reply,
      200,
      notifications.renderUnsubscribePageHtml({
        state: 'confirm',
        notificationType: verified.notificationType,
        actionUrl,
        supportEmail: config.emailReplyTo,
        storefrontUrl: config.storefrontBaseUrl,
      }),
    );
  });

  // RFC 8058 One-Click POST (unauthenticated, idempotent, accepts form-urlencoded or JSON).
  app.post('/public/email/unsubscribe', async (req, reply) => {
    const token = extractUnsubscribeToken(req);
    const verified = notifications.verifyEmailUnsubscribeToken(token, unsubscribeSecret);
    if (!verified) {
      if (wantsHtmlResponse(req)) {
        return sendUnsubscribeHtml(
          reply,
          400,
          notifications.renderUnsubscribePageHtml({
            state: 'invalid',
            supportEmail: config.emailReplyTo,
            storefrontUrl: config.storefrontBaseUrl,
          }),
        );
      }
      return reply
        .code(400)
        .header('cache-control', 'private, no-store')
        .send({ error: { code: 'INVALID_TOKEN', message: 'Unsubscribe token is invalid or expired.' } });
    }
    await notifications.unsubscribeCustomerFromEmailNotification(database.db, {
      organizationId: verified.organizationId,
      customerId: verified.customerId,
      notificationType: verified.notificationType,
    });
    if (wantsHtmlResponse(req)) {
      return sendUnsubscribeHtml(
        reply,
        200,
        notifications.renderUnsubscribePageHtml({
          state: 'unsubscribed',
          notificationType: verified.notificationType,
          supportEmail: config.emailReplyTo,
          storefrontUrl: config.storefrontBaseUrl,
        }),
      );
    }
    return reply
      .code(200)
      .header('cache-control', 'private, no-store')
      .send({ ok: true, unsubscribed: true, notificationType: verified.notificationType });
  });
}
