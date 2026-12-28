import { createHash } from 'node:crypto';
import { setTimeout as waitForPoll } from 'node:timers/promises';
import { CheckoutError, getShopperOrder } from '@maevelle/database/checkout';
import { consumeRateLimit } from '@maevelle/database/platform';
import { recordShopperSupportConversation } from '@maevelle/database/shopper';
import type { CartShopperResolver } from './cart-context.js';
import { requireShopperAccount } from './shopper-account-context.js';
import { CheckoutRequestError, checkoutDomainStatus } from './checkout-errors.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import * as messaging from '@maevelle/database/messaging';
import {
  completeMediaUploadSession,
  createMediaUploadSession,
  getMediaUploadSession,
  MediaDomainError,
} from '@maevelle/database/media';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { createMediaObjectKey, type ObjectStoragePort } from '@maevelle/media';

import { hasShopperSessionCookie } from '../auth/shopper-partition.js';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { storeLocalMediaUpload } from './media-upload-stream.js';
import { messagingTypingBus } from './messaging-typing-bus.js';

const UUID = Type.String({ format: 'uuid' });
const COOKIE_NAME = 'maevelle_chat';
const contextSchema = Type.Object({
  pageType: Type.Union(
    ['HOME', 'PRODUCT', 'CATEGORY', 'CART', 'CHECKOUT', 'OTHER'].map((value) =>
      Type.Literal(value),
    ),
  ),
  path: Type.String({ minLength: 1, maxLength: 500, pattern: '^/' }),
  productId: Type.Optional(UUID),
  variantId: Type.Optional(UUID),
});

function cookieValue(request: FastifyRequest): string | undefined {
  const cookie = request.headers.cookie;
  if (!cookie) return undefined;
  for (const segment of cookie.split(';')) {
    const [name, ...value] = segment.trim().split('=');
    if (name === COOKIE_NAME) {
      try {
        return decodeURIComponent(value.join('='));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function setVisitorCookie(
  reply: FastifyReply,
  config: RuntimeConfig,
  credential: string,
  expiresAt: string,
): void {
  const secure = config.nodeEnv === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${COOKIE_NAME}=${encodeURIComponent(credential)}; Path=/api/storefront/v1/chat; HttpOnly; SameSite=Lax${secure}; Expires=${new Date(expiresAt).toUTCString()}`,
  );
}

function clearVisitorCookie(reply: FastifyReply, config: RuntimeConfig): void {
  const secure = config.nodeEnv === 'production' ? '; Secure' : '';
  reply.header(
    'set-cookie',
    `${COOKIE_NAME}=; Path=/api/storefront/v1/chat; HttpOnly; SameSite=Lax${secure}; Max-Age=0`,
  );
}

function fail(reply: FastifyReply, error: unknown, requestId: string) {
  if (error instanceof MediaDomainError) {
    const status = error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : 422;
    return reply.code(status).send({
      error: { code: error.code, message: error.message, requestId },
    });
  }
  if (!(error instanceof messaging.MessagingDomainError)) throw error;
  const status =
    error.code === 'UNAUTHENTICATED'
      ? 401
      : error.code === 'SESSION_EXPIRED'
        ? 401
        : error.code === 'CONVERSATION_NOT_FOUND'
          ? 404
          : error.code === 'EVENT_CURSOR_EXPIRED'
            ? 410
            : ['CONVERSATION_CLOSED', 'IDEMPOTENCY_IN_PROGRESS', 'IDEMPOTENCY_KEY_REUSED'].includes(
                  error.code,
                )
              ? 409
              : error.code === 'CONNECTION_UNAVAILABLE'
                ? 503
                : error.code === 'VALIDATION_FAILED'
                  ? 400
                  : 422;
  return reply.code(status).send({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
      requestId,
    },
  });
}

export function registerStorefrontMessagingRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  config: RuntimeConfig,
  storage: ObjectStoragePort,
  shopper: CartShopperResolver,
): void {
  const digestKey = Buffer.from(config.authEncryptionKey, 'base64');
  const activeStreams = new Map<string, number>();
  const streamControllers = new Set<AbortController>();
  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/storefront/v1/chat/'))
      reply.header('cache-control', 'private, no-store');
  });
  app.addHook('preClose', async () => {
    for (const controller of streamControllers) controller.abort();
  });

  const storefront = async () => {
    const result = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
    if (!result)
      throw new messaging.MessagingDomainError(
        'CONNECTION_UNAVAILABLE',
        'Storefront chat is unavailable.',
      );
    return result;
  };
  async function requireSupportShopper(
    request: FastifyRequest,
    principal: messaging.VisitorCredentialContext,
  ) {
    const bound = await messaging.findWebsiteSupportShopper(database.db, principal);
    if (!bound) return;
    const owner = hasShopperSessionCookie(request.headers.cookie)
      ? await shopper(request, true)
      : null;
    if (!owner || owner.userId !== bound || owner.organizationId !== principal.organizationId)
      throw new messaging.MessagingDomainError(
        'UNAUTHENTICATED',
        'Sign in to the account that opened this support conversation.',
      );
  }
  const visitor = async (request: FastifyRequest, touch = true) => {
    const context = await storefront();
    const principal = await messaging.authenticateVisitorCredential(database.db, {
      organizationId: context.organizationId,
      ...(cookieValue(request) ? { credential: cookieValue(request)! } : {}),
      digestKey,
      touch,
    });
    await requireSupportShopper(request, principal);
    return principal;
  };
  const limited = async (
    reply: FastifyReply,
    key: string,
    maximum: number,
    windowMs: number,
    requestId: string,
  ): Promise<boolean> => {
    const result = await consumeRateLimit(database.db, {
      key: `chat:${key}`,
      maximum,
      windowMs,
    });
    if (result.allowed) return false;
    reply.header('retry-after', String(result.retryAfterSeconds));
    reply.code(429).send({
      error: { code: 'RATE_LIMITED', message: 'Too many chat requests.', requestId },
    });
    return true;
  };
  const hashIp = (ip: string) =>
    createHash('sha256').update(ip).digest('hex').slice(0, 24);

  app.get('/storefront/v1/chat/config', async (_request, reply) => {
    try {
      const context = await storefront();
      return { data: await messaging.getStorefrontChatConfig(database.db, context.organizationId) };
    } catch (error) {
      return fail(reply, error, _request.id);
    }
  });

  app.get('/storefront/v1/chat/unread', async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const hasVisitor = Boolean(cookieValue(request));
    const hasShopper = hasShopperSessionCookie(request.headers.cookie);
    if (!hasVisitor && !hasShopper) return { data: { unreadCount: 0 } };
    try {
      const context = await storefront();
      const owner = hasShopper ? await shopper(request, true) : null;
      let visitorIdentityId: string | undefined;
      if (hasVisitor) {
        try {
          const principal = await messaging.authenticateVisitorCredential(database.db, {
            organizationId: context.organizationId, credential: cookieValue(request)!, digestKey, touch: false,
          });
          const bound = await messaging.findWebsiteSupportShopper(database.db, principal);
          if (!bound || (owner?.organizationId === context.organizationId && owner.userId === bound)) {
            visitorIdentityId = principal.contactIdentityId;
          }
        } catch (error) {
          if (!(error instanceof messaging.MessagingDomainError) || !['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(error.code)) throw error;
        }
      }
      const unreadCount = await messaging.countUnreadWebsiteMessages(database.db, {
        organizationId: context.organizationId,
        ...(visitorIdentityId ? { visitorIdentityId } : {}),
        ...(owner?.organizationId === context.organizationId ? { customerId: owner.customerId } : {}),
      });
      return { data: { unreadCount } };
    } catch (error) {
      return fail(reply, error, request.id);
    }
  });

  app.post(
    '/storefront/v1/chat/session',
    { schema: { body: Type.Optional(Type.Object({ context: Type.Optional(contextSchema) })) } },
    async (request, reply) => {
      const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
      if (!ip) return reply.code(503).send({
        error: { code: 'UNAVAILABLE', message: 'Chat protection is temporarily unavailable.', requestId: request.id },
      });
      if (await limited(reply, 'session:' + hashIp(ip), 10, 60 * 60_000, request.id))
        return;
      try {
        const context = await storefront();
        let verifiedShopper: { userId: string; customerId: string } | undefined;
        if (hasShopperSessionCookie(request.headers.cookie)) {
          try {
            const owner = await shopper(request, true);
            if (owner && owner.organizationId === context.organizationId) {
              verifiedShopper = { userId: owner.userId, customerId: owner.customerId };
            }
          } catch {
            // Invalid or expired shopper auth must never grant account chat access;
            // fall back cleanly to unauthenticated guest chat handling.
            verifiedShopper = undefined;
          }
        }
        let credential = cookieValue(request);
        if (credential) {
          try {
            await visitor(request, false);
          } catch (error) {
            if (
              !(error instanceof messaging.MessagingDomainError) ||
              !['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(error.code)
            )
              throw error;
            credential = undefined;
          }
        }
        const result = await messaging.createOrResumeVisitorSession(database.db, {
          organizationId: context.organizationId,
          ...(credential ? { credential } : {}),
          digestKey,
          ...(verifiedShopper ? { shopper: verifiedShopper } : {}),
          ...((request.body as { context?: messaging.StorefrontContextInput } | undefined)?.context
            ? { context: (request.body as { context: messaging.StorefrontContextInput }).context }
            : {}),
        });
        setVisitorCookie(reply, config, result.credential, result.session.expiresAt);
        return reply.code(result.created ? 201 : 200).send({
          data: {
            config: await messaging.getStorefrontChatConfig(database.db, context.organizationId),
            session: result.session,
            conversation: result.conversation,
            customer: result.customer,
          },
        });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.delete('/storefront/v1/chat/session', async (request, reply) => {
    try {
      const credential = cookieValue(request);
      if (credential) {
        try {
          const context = await storefront();
          // Revoke by raw visitor credential so logout teardown succeeds even after
          // the shopper auth cookie has already been cleared.
          const principal = await messaging.authenticateVisitorCredential(database.db, {
            organizationId: context.organizationId,
            credential,
            digestKey,
            touch: false,
          });
          await messaging.revokeVisitorSession(database.db, principal);
        } catch (error) {
          if (
            !(error instanceof messaging.MessagingDomainError) ||
            !['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(error.code)
          )
            throw error;
        }
      }
      clearVisitorCookie(reply, config);
      return reply.code(204).send();
    } catch (error) {
      return fail(reply, error, request.id);
    }
  });

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/account-support',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        body: Type.Object({ orderId: Type.Optional(UUID) }, { additionalProperties: false }),
      },
    },
    async (request, reply) => {
      const origin = new URL(config.storefrontBaseUrl).origin;
      if (request.headers.origin !== origin || request.headers['sec-fetch-site'] === 'cross-site')
        return reply
          .code(403)
          .send({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' } });
      try {
        const principal = await visitor(request, false);
        if (await limited(reply, 'account-support:' + principal.sessionId, 10, 60_000, request.id))
          return;
        const { conversationId } = request.params as { conversationId: string };
        await messaging.getVisitorConversation(database.db, principal, conversationId);
        const owner = await requireShopperAccount(request, shopper, config.betterAuthSecret);
        const { orderId } = request.body as { orderId?: string };
        if (orderId) await getShopperOrder(database.db, owner, orderId);
        await recordShopperSupportConversation(database.db, owner, conversationId, orderId);
        return { data: { accepted: true } };
      } catch (error) {
        if (error instanceof CheckoutError || error instanceof CheckoutRequestError)
          return reply
            .code(error instanceof CheckoutError ? checkoutDomainStatus(error.code) : error.status)
            .send({
              error: {
                code: error.code,
                message: 'Account support context could not be attached.',
              },
            });
        return fail(reply, error, request.id);
      }
    },
  );

  app.get('/storefront/v1/chat/orders', async (request, reply) => {
    try {
      const principal = await visitor(request, false);
      if (await limited(reply, `orders:${principal.sessionId}`, 20, 60_000, request.id)) return;
      if (!principal.customerId) return { data: [] };
      const orders = await messaging.listVisitorOrders(database.db, {
        visitor: principal,
        limit: 5,
      });
      return { data: orders };
    } catch (error) {
      return fail(reply, error, request.id);
    }
  });

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/typing',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        body: Type.Object({ active: Type.Boolean() }, { additionalProperties: false }),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request, false);
        if (await limited(reply, `typing:${principal.sessionId}`, 30, 60_000, request.id)) return;
        const { conversationId } = request.params as { conversationId: string };
        const audience = await messaging.getVisitorTypingAudience(database.db, principal, conversationId);
        if (audience.status === 'CLOSED') return reply.code(204).send();
        messagingTypingBus.emit({
          organizationId: principal.organizationId,
          conversationId,
          sender: 'CONTACT',
          assigneeMembershipId: audience.assigneeMembershipId,
          active: (request.body as { active: boolean }).active,
        });
        return reply.code(204).send();
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/feedback',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        body: Type.Object(
          {
            rating: Type.Union([
              Type.Literal('HELPFUL'),
              Type.Literal('NEEDS_FOLLOW_UP'),
              Type.Literal('UNHELPFUL'),
            ]),
            note: Type.Optional(Type.String({ maxLength: 500 })),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        if (await limited(reply, `feedback:${principal.sessionId}`, 15, 60_000, request.id)) return;
        const { conversationId } = request.params as { conversationId: string };
        const body = request.body as {
          rating: 'HELPFUL' | 'NEEDS_FOLLOW_UP' | 'UNHELPFUL';
          note?: string;
        };
        const saved = await messaging.submitVisitorConversationFeedback(database.db, {
          visitor: principal,
          conversationId,
          rating: body.rating,
          ...(body.note ? { note: body.note } : {}),
        });
        return { data: saved };
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.get('/storefront/v1/chat/conversations/current', async (request, reply) => {
    try {
      const principal = await visitor(request);
      return { data: await messaging.getVisitorConversation(database.db, principal) };
    } catch (error) {
      return fail(reply, error, request.id);
    }
  });

  app.get(
    '/storefront/v1/chat/conversations/:conversationId',
    { schema: { params: Type.Object({ conversationId: UUID }) } },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        const { conversationId } = request.params as { conversationId: string };
        return { data: await messaging.getVisitorConversation(database.db, principal, conversationId) };
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.get(
    '/storefront/v1/chat/conversations',
    {
      schema: {
        querystring: Type.Object({
          cursor: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
          limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
        }),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        if (await limited(reply, `history:${principal.sessionId}`, 30, 60_000, request.id)) return;
        const query = request.query as { cursor?: string; limit?: number };
        return await messaging.listVisitorConversations(database.db, {
          visitor: principal,
          ...query,
        });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/conversations',
    { schema: { body: Type.Optional(Type.Object({ context: Type.Optional(contextSchema) })) } },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        const conversation = await messaging.startVisitorConversation(
          database.db,
          principal,
          (request.body as { context?: messaging.StorefrontContextInput } | undefined)?.context,
        );
        return reply.code(200).send({ data: conversation });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.get(
    '/storefront/v1/chat/conversations/:conversationId/messages',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        querystring: Type.Object({
          before: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
          limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        }),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        const query = request.query as { before?: string; limit?: number };
        return await messaging.listVisitorMessages(database.db, {
          visitor: principal,
          conversationId: (request.params as { conversationId: string }).conversationId,
          ...query,
        });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/messages',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        body: Type.Object({
          clientMessageId: Type.String({ minLength: 1, maxLength: 160 }),
          text: Type.Optional(Type.String({ maxLength: 10_000 })),
          productId: Type.Optional(UUID),
          variantId: Type.Optional(UUID),
          attachmentIds: Type.Optional(Type.Array(UUID, { maxItems: 5, uniqueItems: true })),
          context: Type.Optional(contextSchema),
        }),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        if (await limited(reply, `message:${principal.sessionId}`, 30, 60_000, request.id)) return;
        const key = request.headers['idempotency-key'];
        if (typeof key !== 'string' || key.length < 8 || key.length > 200)
          throw new messaging.MessagingDomainError(
            'VALIDATION_FAILED',
            'A valid Idempotency-Key header is required.',
          );
        const body = request.body as {
          clientMessageId: string;
          text?: string;
          productId?: string;
          variantId?: string;
          attachmentIds?: string[];
          context?: messaging.StorefrontContextInput;
        };
        const productCard = body.productId
          ? await messaging.lookupChatProductCard(
              database.db,
              principal.organizationId,
              body.productId,
              body.variantId,
            )
          : null;
        if (body.productId && !productCard) {
          throw new messaging.MessagingDomainError(
            'VALIDATION_FAILED',
            'Product is unavailable to share right now.',
          );
        }
        const result = await messaging.sendVisitorMessage(database.db, {
          visitor: principal,
          conversationId: (request.params as { conversationId: string }).conversationId,
          idempotencyKey: key,
          clientMessageId: body.clientMessageId,
          ...(body.text !== undefined ? { text: body.text } : {}),
          ...(productCard ? { productCard } : {}),
          ...(body.attachmentIds ? { attachmentIds: body.attachmentIds } : {}),
          ...(body.context ? { context: body.context } : {}),
        });
        return reply.code(result.replayed ? 200 : 202).send({ data: result.message });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/read',
    {
      schema: {
        params: Type.Object({ conversationId: UUID }),
        body: Type.Object({ lastReadSequence: Type.String({ pattern: '^[0-9]{1,19}$' }) }),
      },
    },
    async (request, reply) => {
      try {
        return {
          data: await messaging.markVisitorConversationRead(database.db, {
            visitor: await visitor(request),
            conversationId: (request.params as { conversationId: string }).conversationId,
            lastReadSequence: (request.body as { lastReadSequence: string }).lastReadSequence,
          }),
        };
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/conversations/:conversationId/reopen',
    { schema: { params: Type.Object({ conversationId: UUID }) } },
    async (request, reply) => {
      try {
        return {
          data: await messaging.reopenVisitorConversation(database.db, {
            visitor: await visitor(request),
            conversationId: (request.params as { conversationId: string }).conversationId,
          }),
        };
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.patch(
    '/storefront/v1/chat/contact',
    {
      schema: {
        body: Type.Object({
          name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
          email: Type.Optional(Type.String({ maxLength: 254 })),
          phone: Type.Optional(Type.String({ maxLength: 16 })),
          emailConsent: Type.Optional(Type.Boolean()),
          phoneConsent: Type.Optional(Type.Boolean()),
        }),
      },
    },
    async (request, reply) => {
      try {
        return {
          data: await messaging.updateVisitorContact(database.db, {
            visitor: await visitor(request),
            ...(request.body as Omit<Parameters<typeof messaging.updateVisitorContact>[1], 'visitor'>),
          }),
        };
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/uploads',
    {
      schema: {
        body: Type.Object({
          conversationId: UUID,
          fileName: Type.String({ minLength: 1, maxLength: 255 }),
          mimeType: Type.Union(messaging.WEBSITE_ATTACHMENT_MIME_TYPES.map((value) => Type.Literal(value))),
          byteSize: Type.Integer({ minimum: 1, maximum: messaging.WEBSITE_ATTACHMENT_MAX_BYTES }),
          sha256: Type.String({ pattern: '^[0-9a-f]{64}$' }),
        }),
      },
    },
    async (request, reply) => {
      try {
        const principal = await visitor(request);
        if (await limited(reply, `upload:${principal.sessionId}`, 10, 60 * 60_000, request.id))
          return;
        const body = request.body as {
          conversationId: string;
          fileName: string;
          mimeType: (typeof messaging.WEBSITE_ATTACHMENT_MIME_TYPES)[number];
          byteSize: number;
          sha256: string;
        };
        const conversation = await messaging.getVisitorConversation(database.db, principal, body.conversationId);
        if (conversation.status === 'CLOSED') {
          throw new messaging.MessagingDomainError('CONVERSATION_CLOSED', 'Closed conversations cannot receive attachments.');
        }
        await messaging.requireWebsiteMessageIntake(database.db, principal.organizationId, principal.connectionId);
        const expiresAt = new Date(Date.now() + config.mediaUploadExpirySeconds * 1000);
        const ownerHash = messaging.visitorMediaOwnerHash(digestKey, principal.contactIdentityId);
        const mediaSession = await createMediaUploadSession(database.db, {
          organizationId: principal.organizationId,
          uploadSource: 'MESSAGING_ATTACHMENT',
          guestOwnerHash: ownerHash,
          originalFilename: body.fileName,
          declaredMimeType: body.mimeType,
          declaredByteSize: body.byteSize,
          visibility: 'PRIVATE',
          storageProvider: storage.provider,
          bucket: storage.privateBucket,
          objectKey: (assetId, extension) =>
            createMediaObjectKey({
              organizationId: principal.organizationId,
              assetId,
              extension,
              purpose: 'original',
            }),
          expiresAt,
          maximumBytes: messaging.WEBSITE_ATTACHMENT_MAX_BYTES,
        });
        const uploadId = await messaging.registerWebsiteAttachmentUpload(database.db, {
          visitor: principal,
          ...body,
          mediaAssetId: mediaSession.assetId,
          mediaUploadSessionId: mediaSession.id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        });
        const authorization = await storage.createSignedUpload(
          { provider: mediaSession.provider, bucket: mediaSession.bucket, key: mediaSession.objectKey },
          {
            contentType: mediaSession.mimeType,
            expiresInSeconds: config.mediaUploadExpirySeconds,
            checksumSha256: body.sha256,
          },
        );
        return reply.code(201).send({
          data: {
            id: uploadId,
            assetId: mediaSession.assetId,
            upload: {
              ...authorization,
              ...(authorization.strategy === 'API_PROXY'
                ? { url: `/api/storefront/v1/chat/uploads/${uploadId}/content`,
                    headers: { 'content-type': 'application/x-maevelle-media-upload' } }
                : {}),
            },
          },
        });
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.put(
    '/storefront/v1/chat/uploads/:uploadId/content',
    {
      bodyLimit: messaging.WEBSITE_ATTACHMENT_MAX_BYTES,
      schema: { params: Type.Object({ uploadId: UUID }) },
    },
    async (request, reply) => {
      if (storage.provider !== 'local')
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
      try {
        const principal = await visitor(request);
        const ownerHash = messaging.visitorMediaOwnerHash(digestKey, principal.contactIdentityId);
        const upload = await messaging.getWebsiteAttachmentUploadAuthorization(database.db, {
          visitor: principal,
          uploadId: (request.params as { uploadId: string }).uploadId,
        });
        if (!upload) throw new messaging.MessagingDomainError('CONVERSATION_NOT_FOUND', 'Upload was not found.');
        const session = await getMediaUploadSession(database.db, {
          organizationId: principal.organizationId,
          sessionId: upload.mediaUploadSessionId,
          guestOwnerHash: ownerHash,
        });
        if (!session || session.status !== 'PENDING')
          throw new MediaDomainError('CONFLICT', 'Upload session is not open.');
        await storeLocalMediaUpload(storage, request.body, session, upload.expectedSha256);
        return reply.code(204).send();
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );

  app.post(
    '/storefront/v1/chat/uploads/:uploadId/complete',
    { schema: { params: Type.Object({ uploadId: UUID }) } },
    async (request, reply) => {
    try {
      const principal = await visitor(request);
      const ownerHash = messaging.visitorMediaOwnerHash(digestKey, principal.contactIdentityId);
      const uploadId = (request.params as { uploadId: string }).uploadId;
      const upload = await messaging.getWebsiteAttachmentUploadAuthorization(database.db, {
        visitor: principal,
        uploadId,
      });
      if (!upload) throw new messaging.MessagingDomainError('CONVERSATION_NOT_FOUND', 'Upload was not found.');
      const session = await getMediaUploadSession(database.db, {
        organizationId: principal.organizationId,
        sessionId: upload.mediaUploadSessionId,
        guestOwnerHash: ownerHash,
      });
      if (!session) throw new MediaDomainError('NOT_FOUND', 'Upload session was not found.');
      const object = await storage.head({
        provider: session.provider,
        bucket: session.bucket,
        key: session.objectKey,
      });
      if (!object || object.byteSize !== session.declaredByteSize ||
        (storage.provider !== 'local' && object.checksumSha256 !== upload.expectedSha256) ||
        (storage.provider === 'local' && object.checksumSha256 !== null &&
          object.checksumSha256 !== upload.expectedSha256))
        throw new MediaDomainError('UPLOAD_INCOMPLETE', 'Uploaded object is incomplete.');
      await completeMediaUploadSession(database.db, {
        organizationId: principal.organizationId,
        sessionId: session.id,
        actualByteSize: object.byteSize,
        actualContentType: object.contentType,
        checksumSha256: object.checksumSha256 ?? upload.expectedSha256,
        guestOwnerHash: ownerHash,
      });
      await messaging.markWebsiteAttachmentProcessing(database.db, { visitor: principal, uploadId });
      return reply.code(202).send({
        data: await messaging.refreshWebsiteAttachmentUploadStatus(database.db, {
          visitor: principal,
          uploadId,
        }),
      });
    } catch (error) {
      return fail(reply, error, request.id);
    }
    },
  );

  app.get(
    '/storefront/v1/chat/uploads/:uploadId',
    { schema: { params: Type.Object({ uploadId: UUID }) } },
    async (request, reply) => {
    try {
      return {
        data: await messaging.refreshWebsiteAttachmentUploadStatus(database.db, {
          visitor: await visitor(request),
          uploadId: (request.params as { uploadId: string }).uploadId,
        }),
      };
    } catch (error) {
      return fail(reply, error, request.id);
    }
    },
  );

  app.get(
    '/storefront/v1/chat/attachments/:attachmentId',
    { schema: { params: Type.Object({ attachmentId: UUID }) } },
    async (request, reply) => {
    try {
      const attachment = await messaging.authorizeVisitorAttachment(database.db, {
        visitor: await visitor(request),
        attachmentId: (request.params as { attachmentId: string }).attachmentId,
      });
      const locator = {
        provider: attachment.provider,
        bucket: attachment.bucket,
        key: attachment.objectKey,
      };
      if (storage.provider !== 'local') {
        const url = await storage.createSignedRead(locator, { expiresInSeconds: 300 });
        if (url) return reply.redirect(url, 302);
      }
      const content = await storage.get(locator);
      if (!content)
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Attachment was not found.' } });
      return reply
        .header('content-type', attachment.mimeType)
        .header('content-length', String(content.length))
        .header('cache-control', 'private, no-store')
        .header('content-disposition', 'inline')
        .send(content);
    } catch (error) {
      return fail(reply, error, request.id);
    }
    },
  );

  app.get(
    '/storefront/v1/chat/events',
    {
      schema: {
        querystring: Type.Object({
          cursor: Type.Optional(Type.String({ pattern: '^[0-9]{1,19}$' })),
        }),
      },
    },
    async (request, reply) => {
      try {
        let principal = await visitor(request, false);
        const active = activeStreams.get(principal.sessionId) ?? 0;
        if (active >= 1)
          return reply.code(429).send({
            error: {
              code: 'RATE_LIMITED',
              message: 'A chat event stream is already active.',
              requestId: request.id,
            },
          });
        const query = request.query as { cursor?: string };
        let cursor =
          (typeof request.headers['last-event-id'] === 'string'
            ? request.headers['last-event-id']
            : query.cursor) ?? '0';
        await messaging.listVisitorRealtimeEvents(database.db, {
          visitor: principal,
          after: cursor,
          limit: 1,
        });
        const streamKey = principal.sessionId;
        const activeCount = activeStreams.get(streamKey) ?? 0;
        if (activeCount >= 1)
          return reply.code(429).send({
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many active chat event streams.',
              requestId: request.id,
            },
          });
        const controller = new AbortController();
        streamControllers.add(controller);
        activeStreams.set(streamKey, activeCount + 1);
        reply.raw.once('close', () => controller.abort());
        reply.hijack();
        reply.raw.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
        reply.raw.write('retry: 3000\n\n');
        const started = Date.now();
        let heartbeat = 0;
        let revalidate = Date.now() + 30_000;
        let subscribedConversationId: string | null = null;
        let unsubscribeTyping: (() => void) | undefined;
        try {
          const initialConversation = await messaging
            .getVisitorConversation(database.db, principal)
            .catch(() => null);
          if (initialConversation) {
            subscribedConversationId = initialConversation.id;
            unsubscribeTyping = messagingTypingBus.subscribeConversation(
              initialConversation.id,
              (typingEvent) => {
                if (controller.signal.aborted || reply.raw.destroyed) return;
                reply.raw.write(
                  `event: messaging.typing.v1\ndata: ${JSON.stringify(typingEvent)}\n\n`,
                );
              },
            );
          }
          while (!controller.signal.aborted && Date.now() - started < 30 * 60_000) {
            if (Date.now() >= revalidate) {
              principal = await visitor(request, false);
              const latestConversation = await messaging
                .getVisitorConversation(database.db, principal)
                .catch(() => null);
              if (latestConversation && latestConversation.id !== subscribedConversationId) {
                unsubscribeTyping?.();
                subscribedConversationId = latestConversation.id;
                unsubscribeTyping = messagingTypingBus.subscribeConversation(
                  latestConversation.id,
                  (typingEvent) => {
                    if (controller.signal.aborted || reply.raw.destroyed) return;
                    reply.raw.write(
                      `event: messaging.typing.v1\ndata: ${JSON.stringify(typingEvent)}\n\n`,
                    );
                  },
                );
              }
              revalidate = Date.now() + 30_000;
            }
            const events = await messaging.listVisitorRealtimeEvents(database.db, {
              visitor: principal,
              after: cursor,
              limit: 100,
            });
            if (events.length) await requireSupportShopper(request, principal);
            for (const event of events) {
              if (
                !reply.raw.write(
                  `id: ${event.cursor}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
                )
              ) {
                controller.abort();
                break;
              }
              cursor = event.cursor;
            }
            if (Date.now() - heartbeat >= 15_000) {
              reply.raw.write(': keepalive\n\n');
              heartbeat = Date.now();
            }
            await waitForPoll(1000, undefined, { signal: controller.signal }).catch(
              (error: unknown) => {
                if (!controller.signal.aborted) throw error;
              },
            );
          }
        } catch {
          if (!controller.signal.aborted)
            request.log.warn('Website chat stream closed before the next event.');
        } finally {
          unsubscribeTyping?.();
          streamControllers.delete(controller);
          const remaining = (activeStreams.get(streamKey) ?? 1) - 1;
          if (remaining > 0) activeStreams.set(streamKey, remaining);
          else activeStreams.delete(streamKey);
          if (!reply.raw.destroyed) reply.raw.end();
        }
      } catch (error) {
        return fail(reply, error, request.id);
      }
    },
  );
}
