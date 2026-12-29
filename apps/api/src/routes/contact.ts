import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import {
  contactChallengeModes,
  contactLimits,
  contactMapModes,
  contactSubmissionStatuses,
  type ContactSettingsUpdateInput,
  type PublicContactPageDto,
} from '@maevelle/contracts';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  ContactDomainError,
  generateInquiryReference,
  getContactSettings,
  getContactSubmissionDetail,
  listContactSubmissions,
  replyToContactSubmission,
  retryContactEmailDelivery,
  submitContactInquiry,
  updateContactSettings,
  updateContactSubmission,
} from '@maevelle/database/contact';
import { findActiveAdminContext, findOrganizationByCode } from '@maevelle/database/platform';
import { hmacSha256 } from '@maevelle/security';
import type { MaevelleAuth } from '../auth/auth.js';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { trafficMonitor } from '../security/traffic-monitor.js';
import { FixedTrafficWindows, formTrap } from '../security/traffic-policy.js';
import { verifyTrafficChallenge } from '../security/turnstile.js';

const VIEW_CAP = 'contact.submissions.view';
const MANAGE_CAP = 'contact.submissions.manage';
const SETTINGS_CAP = 'contact.settings.manage';
const CHALLENGE_ACTION = 'contact_submit';
const MIN_SUBMIT_MS = 2_500;
const MAX_TOKEN_AGE_MS = 12 * 60 * 60 * 1_000;

const ipBurstWindows = new FixedTrafficWindows(10_000);
const ipHourlyWindows = new FixedTrafficWindows(10_000);
const emailBurstWindows = new FixedTrafficWindows(10_000);

function signFormToken(secret: string, timestampMs: number): string {
  const payload = String(timestampMs);
  const sig = createHmac('sha256', secret).update(`contact-form:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyFormToken(secret: string, token: string): 'ok' | 'too_fast' | 'invalid' {
  const dot = token.indexOf('.');
  if (dot <= 0) return 'invalid';
  const payload = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!/^\d{13,15}$/.test(payload) || !providedSig) return 'invalid';
  const expectedSig = createHmac('sha256', secret)
    .update(`contact-form:${payload}`)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'invalid';
  const issuedAt = Number(payload);
  const age = Date.now() - issuedAt;
  if (!Number.isFinite(age) || age < 0 || age > MAX_TOKEN_AGE_MS) return 'invalid';
  if (age < MIN_SUBMIT_MS) return 'too_fast';
  return 'ok';
}

function toHeaders(headers: Record<string, string | string[] | undefined>): Headers {
  return new Headers(
    Object.entries(headers).flatMap(([name, value]) =>
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );
}

function sendContactError(reply: FastifyReply, error: unknown) {
  if (!(error instanceof ContactDomainError)) throw error;
  const status =
    error.code === 'NOT_FOUND'
      ? 404
      : error.code === 'CONFLICT'
        ? 409
        : error.code === 'FORBIDDEN'
          ? 403
          : 422;
  return reply.code(status).send({
    error: { code: error.code, message: error.message },
  });
}

function summarizeUserAgent(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\r\n\u0000-\u001F\u007F]/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 180) : null;
}

const uuidParams = Type.Object({ id: Type.String({ format: 'uuid' }) }, { additionalProperties: false });
const deliveryParams = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    deliveryId: Type.String({ format: 'uuid' }),
  },
  { additionalProperties: false },
);

const publicSubmitSchema = Type.Object(
  {
    fullName: Type.String({ minLength: 1, maxLength: contactLimits.fullNameMax }),
    email: Type.String({ minLength: 3, maxLength: contactLimits.emailMax }),
    message: Type.String({ minLength: 1, maxLength: contactLimits.messageMax }),
    topic: Type.Optional(Type.String({ maxLength: contactLimits.topicMax })),
    orderRef: Type.Optional(Type.String({ maxLength: contactLimits.orderRefMax })),
    formToken: Type.String({ minLength: 10, maxLength: 120 }),
    maevelleFax: Type.Optional(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);

const statusLiteral = Type.Union(contactSubmissionStatuses.map((s) => Type.Literal(s)));
const listQuerySchema = Type.Object(
  {
    status: Type.Optional(
      Type.Union([statusLiteral, Type.Literal('ALL'), Type.Literal('EMAIL_FAILED')]),
    ),
    search: Type.Optional(Type.String({ maxLength: 120 })),
    page: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
    pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: contactLimits.pageSizeMax })),
  },
  { additionalProperties: false },
);

const updateSubmissionSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 1, maximum: 2147483647 }),
    status: Type.Optional(statusLiteral),
    internalNote: Type.Optional(Type.String({ maxLength: contactLimits.noteMax })),
  },
  { additionalProperties: false },
);

const replySubmissionSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 1, maximum: 2147483647 }),
    subject: Type.String({ minLength: 1, maxLength: contactLimits.replySubjectMax }),
    body: Type.String({ minLength: contactLimits.replyBodyMin, maxLength: contactLimits.replyBodyMax }),
    markStatus: Type.Optional(Type.Union([Type.Literal('REPLIED'), Type.Literal('RESOLVED')])),
  },
  { additionalProperties: false },
);

const settingsUpdateSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 1, maximum: 2147483647 }),
    eyebrow: Type.String({ maxLength: contactLimits.eyebrowMax }),
    title: Type.String({ minLength: 1, maxLength: contactLimits.titleMax }),
    lead: Type.String({ maxLength: contactLimits.leadMax }),
    responseTimeLabel: Type.String({ maxLength: contactLimits.responseTimeMax }),
    businessHours: Type.Array(
      Type.Object(
        {
          label: Type.String({ maxLength: contactLimits.hoursLabelMax }),
          value: Type.String({ maxLength: contactLimits.hoursValueMax }),
        },
        { additionalProperties: false },
      ),
      { maxItems: contactLimits.maxHoursRows },
    ),
    supportEmail: Type.String({ maxLength: contactLimits.emailMax }),
    supportPhone: Type.String({ maxLength: contactLimits.phoneMax }),
    showLiveChatCta: Type.Boolean(),
    showSelfServiceLinks: Type.Boolean(),
    pickupHeading: Type.String({ maxLength: contactLimits.pickupHeadingMax }),
    pickupAddressLine: Type.String({ maxLength: contactLimits.pickupAddressMax }),
    pickupNote: Type.String({ maxLength: contactLimits.pickupNoteMax }),
    googleMapsUrl: Type.String({ maxLength: contactLimits.urlMax }),
    mapMode: Type.Union(contactMapModes.map((m) => Type.Literal(m))),
    mapImageUrl: Type.String({ maxLength: contactLimits.urlMax }),
    mapEmbedUrl: Type.String({ maxLength: contactLimits.urlMax }),
    socialLinks: Type.Array(
      Type.Object(
        {
          label: Type.String({ maxLength: 48 }),
          url: Type.String({ maxLength: contactLimits.urlMax }),
        },
        { additionalProperties: false },
      ),
      { maxItems: contactLimits.maxSocialLinks },
    ),
    topics: Type.Array(Type.String({ maxLength: contactLimits.topicMax }), {
      maxItems: contactLimits.maxTopics,
    }),
    showTopicField: Type.Boolean(),
    showOrderRefField: Type.Boolean(),
    faqs: Type.Array(
      Type.Object(
        {
          question: Type.String({ maxLength: contactLimits.faqQuestionMax }),
          answer: Type.String({ maxLength: contactLimits.faqAnswerMax }),
        },
        { additionalProperties: false },
      ),
      { maxItems: contactLimits.maxFaqs },
    ),
    formEnabled: Type.Boolean(),
    pausedMessage: Type.String({ maxLength: contactLimits.pausedMessageMax }),
    challengeMode: Type.Union(contactChallengeModes.map((m) => Type.Literal(m))),
    notificationRecipients: Type.Array(Type.String({ maxLength: contactLimits.emailMax }), {
      maxItems: contactLimits.maxRecipients,
    }),
    sendStaffEmail: Type.Boolean(),
    sendCustomerAck: Type.Boolean(),
    customerAckSubject: Type.String({ maxLength: contactLimits.ackSubjectMax }),
    customerAckBody: Type.String({ maxLength: contactLimits.ackBodyMax }),
  },
  { additionalProperties: false },
);

export function registerContactRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: MaevelleAuth,
  config: RuntimeConfig,
): void {
  const resolveOrg = () => findOrganizationByCode(database.db, config.storefrontOrganizationCode);
  const requireAdmin = async (request: FastifyRequest, capability: string) => {
    const session = await auth.api.getSession({ headers: toHeaders(request.headers) }).catch(() => null);
    if (!session?.user?.id) return undefined;
    const orgHeader = request.headers['x-organization-id'];
    const context = await findActiveAdminContext(database.db, session.user.id, {
      requiredCapability: capability,
      ...(typeof orgHeader === 'string' ? { organizationId: orgHeader } : {}),
    });
    if (!context) return undefined;
    return {
      ...context,
      actor: {
        userId: session.user.id,
        name: typeof session.user.name === 'string' ? session.user.name : null,
      },
    };
  };

  // --- Public Storefront Endpoints ---

  app.get('/storefront/v1/contact', async (request, reply) => {
    const org = await resolveOrg();
    if (!org) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Store not found.' } });
    }
    const settings = await getContactSettings(database.db, org.id);
    const siteKey = process.env.SECURITY_TURNSTILE_SITE_KEY || null;
    const secretConfigured = Boolean(process.env.SECURITY_TURNSTILE_SECRET_KEY && siteKey);
    const lockdown = trafficMonitor(request.server)?.lockdown ?? false;
    const challengeRequired =
      secretConfigured &&
      (settings.challengeMode === 'always' ||
        (settings.challengeMode === 'auto' && lockdown));

    const payload: PublicContactPageDto = {
      eyebrow: settings.eyebrow,
      title: settings.title,
      lead: settings.lead,
      responseTimeLabel: settings.responseTimeLabel,
      businessHours: settings.businessHours,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      showLiveChatCta: settings.showLiveChatCta,
      showSelfServiceLinks: settings.showSelfServiceLinks,
      pickupHeading: settings.pickupHeading,
      pickupAddressLine: settings.pickupAddressLine,
      pickupNote: settings.pickupNote,
      googleMapsUrl: settings.googleMapsUrl,
      mapMode: settings.mapMode,
      mapImageUrl: settings.mapImageUrl,
      mapEmbedUrl: settings.mapEmbedUrl,
      socialLinks: settings.socialLinks,
      topics: settings.topics,
      showTopicField: settings.showTopicField,
      showOrderRefField: settings.showOrderRefField,
      faqs: settings.faqs,
      formEnabled: settings.formEnabled,
      pausedMessage: settings.pausedMessage,
      challenge: {
        required: challengeRequired,
        siteKey: challengeRequired ? siteKey : null,
        action: CHALLENGE_ACTION,
      },
      formToken: signFormToken(config.betterAuthSecret, Date.now()),
    };

    reply.header('cache-control', 'no-store');
    return { data: payload };
  });

  app.post(
    '/storefront/v1/contact/submissions',
    {
      bodyLimit: 32_768,
      schema: { body: publicSubmitSchema },
    },
    async (request, reply) => {
      const org = await resolveOrg();
      if (!org) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Store not found.' } });
      }

      // 0. Trusted Origin & Sec-Fetch-Site check blocks blind cross-site form posts.
      const origin = request.headers.origin;
      const expectedStorefrontOrigin = new URL(config.storefrontBaseUrl).origin;
      const trustedOrigins = new Set([
        expectedStorefrontOrigin,
        ...(config.authTrustedOrigins ?? []),
      ]);
      const fetchSite = request.headers['sec-fetch-site'];
      if (
        (typeof origin === 'string' && !trustedOrigins.has(origin)) ||
        (typeof fetchSite === 'string' && !['same-origin', 'same-site', 'none'].includes(fetchSite))
      ) {
        return reply.code(403).send({
          error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' },
        });
      }

      const body = request.body as Record<string, unknown> & {
        fullName: string;
        email: string;
        message: string;
        topic?: string;
        orderRef?: string;
        formToken: string;
      };

      // 1. Silent honeypot drop (synthetic INQ-... ref avoids fingerprinting).
      if (formTrap(body)) {
        return reply.code(202).send({
          data: {
            reference: generateInquiryReference(),
            message: 'Thank you for reaching out. Our team will get back to you soon.',
            acknowledgementQueued: false,
          },
        });
      }

      // 2. Signed submit-time check (bots posting instantaneously are dropped silently).
      const tokenCheck = verifyFormToken(config.betterAuthSecret, body.formToken);
      if (tokenCheck === 'too_fast') {
        return reply.code(202).send({
          data: {
            reference: generateInquiryReference(),
            message: 'Thank you for reaching out. Our team will get back to you soon.',
            acknowledgementQueued: false,
          },
        });
      }
      if (tokenCheck === 'invalid') {
        return reply.code(400).send({
          error: {
            code: 'INVALID_FORM_TOKEN',
            message: 'This form session expired. Please refresh the page and submit again.',
          },
        });
      }

      // 3. Layered IP & email rate limits (HMAC-hashed keys, no raw IP persisted).
      const clientIp = rateLimitClientIp(request, config.apiTrustedGatewayIp) ?? 'unknown';
      const ipKey = hmacSha256(config.betterAuthSecret, `contact-ip:${org.id}:${clientIp}`);
      const emailNorm = body.email.trim().toLowerCase();
      const emailKey = hmacSha256(config.betterAuthSecret, `contact-email:${org.id}:${emailNorm}`);

      const ipBurstRetry = ipBurstWindows.consume(ipKey, 5, 15 * 60);
      const ipHourRetry = ipHourlyWindows.consume(ipKey, 15, 60 * 60);
      const emailRetry = emailBurstWindows.consume(emailKey, 3, 15 * 60);
      const retryAfter = Math.max(ipBurstRetry, ipHourRetry, emailRetry);
      if (retryAfter > 0) {
        return reply
          .code(429)
          .header('retry-after', String(retryAfter))
          .send({
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many messages sent recently. Please wait a few minutes and try again.',
            },
          });
      }

      // 4. Adaptive Cloudflare Turnstile check.
      const settings = await getContactSettings(database.db, org.id);
      const lockdown = trafficMonitor(request.server)?.lockdown ?? false;
      const challengeActive =
        settings.challengeMode === 'always' || (settings.challengeMode === 'auto' && lockdown);
      const challengeOk = await verifyTrafficChallenge(
        request,
        reply,
        config,
        CHALLENGE_ACTION,
        challengeActive,
      );
      if (!challengeOk) return;

      try {
        const result = await submitContactInquiry(database.db, {
          organizationId: org.id,
          fullName: body.fullName,
          email: body.email,
          message: body.message,
          topic: settings.showTopicField ? (body.topic ?? null) : null,
          orderRef: settings.showOrderRefField ? (body.orderRef ?? null) : null,
          sourceIpHash: clientIp === 'unknown' ? null : ipKey.slice(0, 32),
          userAgentSummary: summarizeUserAgent(request.headers['user-agent']),
          storefrontBaseUrl: config.storefrontBaseUrl,
          adminBaseUrl:
            process.env.ADMIN_BASE_URL?.trim() || `${new URL(config.storefrontBaseUrl).origin}/admin`,
          defaultSupportEmail: config.emailReplyTo || null,
        });

        return reply.code(result.duplicate ? 200 : 201).send({
          data: {
            reference: result.reference,
            message: result.duplicate
              ? 'We already received this message a moment ago.'
              : 'Thank you for reaching out. Our team will get back to you soon.',
            acknowledgementQueued: result.acknowledgementQueued,
          },
        });
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );

  // --- Admin Portal Endpoints ---

  app.get(
    '/admin/contact/submissions',
    { schema: { querystring: listQuerySchema } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, VIEW_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const query = request.query as {
        status?: 'ALL' | 'EMAIL_FAILED' | (typeof contactSubmissionStatuses)[number];
        search?: string;
        page?: number;
        pageSize?: number;
      };
      const data = await listContactSubmissions(database.db, ctx.organizationId, query);
      return { data };
    },
  );

  app.get(
    '/admin/contact/submissions/:id',
    { schema: { params: uuidParams } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, VIEW_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const { id } = request.params as { id: string };
      try {
        const data = await getContactSubmissionDetail(database.db, ctx.organizationId, id, ctx.actor);
        return { data };
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );

  app.patch(
    '/admin/contact/submissions/:id',
    { schema: { params: uuidParams, body: updateSubmissionSchema } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, MANAGE_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const { id } = request.params as { id: string };
      const body = request.body as {
        version: number;
        status?: (typeof contactSubmissionStatuses)[number];
        internalNote?: string;
      };
      try {
        const data = await updateContactSubmission(
          database.db,
          ctx.organizationId,
          id,
          ctx.actor,
          body,
        );
        return { data };
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );

  app.post(
    '/admin/contact/submissions/:id/reply',
    { schema: { params: uuidParams, body: replySubmissionSchema } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, MANAGE_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const { id } = request.params as { id: string };
      const body = request.body as {
        version: number;
        subject: string;
        body: string;
        markStatus?: 'REPLIED' | 'RESOLVED';
      };
      try {
        const data = await replyToContactSubmission(
          database.db,
          ctx.organizationId,
          id,
          ctx.actor,
          {
            ...body,
            storefrontBaseUrl: config.storefrontBaseUrl,
            defaultSupportEmail: config.emailReplyTo || null,
          },
        );
        return { data };
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );

  app.post(
    '/admin/contact/submissions/:id/deliveries/:deliveryId/retry',
    { schema: { params: deliveryParams } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, MANAGE_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      const { id, deliveryId } = request.params as { id: string; deliveryId: string };
      try {
        const data = await retryContactEmailDelivery(
          database.db,
          ctx.organizationId,
          id,
          deliveryId,
          ctx.actor,
        );
        return { data };
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );

  app.get('/admin/contact/settings', async (request, reply) => {
    const ctx = await requireAdmin(request, SETTINGS_CAP);
    if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
    const data = await getContactSettings(database.db, ctx.organizationId);
    return { data };
  });

  app.put(
    '/admin/contact/settings',
    { schema: { body: settingsUpdateSchema } },
    async (request, reply) => {
      const ctx = await requireAdmin(request, SETTINGS_CAP);
      if (!ctx) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      try {
        const data = await updateContactSettings(
          database.db,
          ctx.organizationId,
          ctx.actor.userId,
          request.body as ContactSettingsUpdateInput,
        );
        return { data };
      } catch (error) {
        return sendContactError(reply, error);
      }
    },
  );
}
