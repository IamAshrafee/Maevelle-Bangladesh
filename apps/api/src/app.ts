import { registerCommerceObservability } from './commerce-observability.js';
import { registerWishlistObservability } from './wishlist-observability.js';
import Fastify, { LogController } from 'fastify';
import { createHash, createHmac } from 'node:crypto';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { FastifyBaseLogger } from 'fastify';

import type { DatabaseClient } from '@maevelle/database';
import type { RuntimeConfig } from '@maevelle/config';
import { resolveCorrelationId } from '@maevelle/observability';
import { incrementAuthStorageValue } from '@maevelle/database/platform';
import { isFinanceWriteGuardError } from '@maevelle/database/finance';
import type { ShopperAuthEmailSender } from './auth/shopper-auth.js';

import { rateLimitClientIp } from './rate-limit-client.js';
import { registerTrafficMonitor, trafficMonitor } from './security/traffic-monitor.js';
import { FixedTrafficWindows, trafficQuota } from './security/traffic-policy.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerStorefrontRevalidationHook } from './storefront-revalidation.js';
import type { CheckoutCommerce } from './routes/checkout-commerce.js';

export interface BuildApiOptions {
  readonly database: DatabaseClient;
  readonly config?: RuntimeConfig;
  readonly logger?: FastifyBaseLogger | false;
  /** Local test mailbox; production uses configured Resend delivery. */
  readonly shopperAuthEmailSender?: ShopperAuthEmailSender;
  /** In-process test composition, accepted only by Checkout in test runtime. */
  readonly testCheckoutCommerce?: CheckoutCommerce;
}

/**
 * Public Cache-Control policy for strictly anonymous catalog/context GET endpoints.
 * INVARIANT: Never match routes that read shopper cookies, session headers, or
 * user-specific pricing/discounts — proxies/CDNs may serve `public` responses
 * across shoppers. Keep `includeCartQuantity=1` excluded as `no-store`.
 */
function publicCacheControl(method: string, path: string, query: string): string | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (query.includes('includeCartQuantity=1')) return null;
  if (path === '/storefront/v1/context') {
    return 'public, max-age=30, stale-while-revalidate=60';
  }
  if (/^\/storefront\/v1\/categories(?:\/resolve)?$/.test(path)) {
    return 'public, max-age=60, stale-while-revalidate=120';
  }
  const merchandisingPath = path
    .replace(/^\/storefront\/v1\/collections\/[^/]+/u, '/storefront/v1/collections/:handle')
    .replace(
      /^\/storefront\/v1\/merchandising\/sources\/[^/]+$/u,
      '/storefront/v1/merchandising/sources/:source',
    )
    .replace(
      /^\/storefront\/v1\/merchandising\/homepage\/sections\/[^/]+\/products$/u,
      '/storefront/v1/merchandising/homepage/sections/:id/products',
    );
  const publicMerchandising =
    /^\/storefront\/v1\/(?:collections(?:\/:handle(?:\/products)?)?|merchandising\/(?:featured|sources\/:source|homepage(?:\/sections\/:id\/products)?))$/u.test(
      merchandisingPath,
    );
  const publicDiscovery =
    path === '/storefront/v1/search/suggestions' ||
    publicMerchandising ||
    /^\/storefront\/v1\/(?:search|products(?:\/[^/]+)?)$/.test(path);
  return publicDiscovery ? 'public, max-age=30, stale-while-revalidate=120' : null;
}

function matchesExpectedOrigin(origin: string, trustedOrigins: readonly string[]): boolean {
  try {
    const originUrl = new URL(origin);
    // Host and forwarded headers are routing metadata, never CSRF trust authority.
    return origin === originUrl.origin && trustedOrigins.includes(originUrl.origin);
  } catch {
    return false;
  }
}

const shopperAuthPrefix = '/shopper-auth/';
function templateTrafficPath(path: string) {
  if (path.startsWith('/shopper-auth/reset-password/')) return '/shopper-auth/reset-password/:token';
  if (path.startsWith('/storefront/v1/wishlist/shares/'))
    return path.endsWith('/open') ? 'wishlist-share-open' : 'wishlist-share';
  return path.split('/').slice(0, 5).join('/');
}
// Include bare namespaces and query variants, not only registered slash routes.
// Authentication callbacks/reset links and invitations may contain bearer tokens.
const sensitiveRequestPath = (url: string) =>
  /^\/(?:auth|shopper-auth|invitations|storefront\/v1\/(?:account|analytics|checkout|checkouts|orders))(?:[/?]|$)/.test(
    url,
  ) || /^\/storefront\/v1\/(?:search|products)(?:\?|$)/.test(url) ||
  /^\/(?:admin\/security-center|internal\/security|reviews|storefront\/v1\/contact\/submissions)(?:[/?]|$)/.test(url) ||
  /^\/integrations\/messaging\/(?:facebook|instagram)\/oauth\/callback(?:[/?]|$)/.test(url);

export function buildApi(options: BuildApiOptions) {
  const compatibilityWindows = new FixedTrafficWindows();
  const loggerOptions =
    options.logger === false
      ? { logger: false }
      : options.logger
        ? { loggerInstance: options.logger }
        : { logger: true };
  const app = Fastify({
    ...loggerOptions,
    // Cart and Shopper Auth URLs can contain coupon codes and bearer secrets.
    logController: new LogController({
      disableRequestLogging: (request) =>
        sensitiveRequestPath(request.url) ||
        request.url.startsWith('/storefront/v1/analytics/') ||
        request.url.startsWith('/admin/analytics/commerce') ||
        /^\/admin\/(?:payments|refunds)(?:[/?]|$)/.test(request.url) ||
        /^\/storefront\/v1\/(?:carts|checkout|checkouts|orders)(?:[/?]|$)/.test(request.url),
    }),
    bodyLimit: 1_048_576,
    routerOptions: { maxParamLength: 160 },
    genReqId: (request) => resolveCorrelationId(request.headers['x-correlation-id']),
  }).withTypeProvider<TypeBoxTypeProvider>();
  if (options.config) registerTrafficMonitor(app, options.database, options.config);

  registerCommerceObservability(
    app,
    options.database,
    options.config?.storefrontOrganizationCode ?? 'maevelle',
  );
  registerWishlistObservability(
    app,
    options.database,
    options.config?.storefrontOrganizationCode ?? 'maevelle',
  );

  // Auth is bridged through Better Auth's Fetch handler; retaining JSON as text
  // prevents Fastify from consuming and reserializing credential payloads.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const rawBody = String(body);
    (request as typeof request & { rawBody?: string }).rawBody = rawBody;
    try {
      done(null, rawBody.trim() ? JSON.parse(rawBody) : undefined);
    } catch {
      done(Object.assign(new Error('Request body must be valid JSON.'), { statusCode: 400 }));
    }
  });
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });
  // The dedicated local Media proxy is streamed; other binary endpoints retain their parser.
  app.addContentTypeParser('application/x-maevelle-media-upload', (_request, payload, done) => {
    done(null, payload);
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    reply.headers({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    });
    const method = request.method.toUpperCase();
    const origin = request.headers.origin;
    const [path = '', rawQuery = ''] = request.url.split('?', 2);
    const merchandisingPath = path
      .replace(/^\/storefront\/v1\/collections\/[^/]+/u, '/storefront/v1/collections/:handle')
      .replace(
        /^\/storefront\/v1\/merchandising\/sources\/[^/]+$/u,
        '/storefront/v1/merchandising/sources/:source',
      )
      .replace(
        /^\/storefront\/v1\/merchandising\/homepage\/sections\/[^/]+\/products$/u,
        '/storefront/v1/merchandising/homepage/sections/:id/products',
      );
    const publicMerchandising =
      /^\/storefront\/v1\/(?:collections(?:\/:handle(?:\/products)?)?|merchandising\/(?:featured|sources\/:source|homepage(?:\/sections\/:id\/products)?))$/u.test(
        merchandisingPath,
      );
    const publicSuggestions = path === '/storefront/v1/search/suggestions';
    const publicDiscovery =
      publicSuggestions ||
      publicMerchandising ||
      /^\/storefront\/v1\/(?:search|products|categories(?:\/resolve)?)$/.test(path);
    const cachePolicy = publicCacheControl(method, path, rawQuery);
    if (cachePolicy) reply.header('cache-control', cachePolicy);
    else if (publicDiscovery) reply.header('cache-control', 'no-store');
    if (options.config && path === '/storefront/v1/analytics/events') {
      reply.header('cache-control', 'private, no-store');
      if (
        origin !== new URL(options.config.storefrontBaseUrl).origin ||
        (request.headers['sec-fetch-site'] &&
          !['same-origin', 'same-site', 'none'].includes(request.headers['sec-fetch-site']))
      )
        return reply
          .code(403)
          .send({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' } });
    }
    const shopperAuth = path.startsWith(shopperAuthPrefix);
    const shopperOrders = /^\/storefront\/v1\/account\/orders(?:\/|$)/.test(path);
    if (shopperOrders) reply.header('referrer-policy', 'no-referrer').header('vary', 'Cookie, X-Shopper-Partition, Origin');
    if (shopperAuth || shopperOrders) reply.header('cache-control', 'private, no-store');
    const shopperPrivate =
      shopperAuth || shopperOrders ||
      path === '/storefront/v1/wishlist' ||
      path === '/storefront/v1/wishlist/saved-state' ||
      path === '/storefront/v1/wishlist/merges' ||
      path.startsWith('/storefront/v1/wishlist/account-shares') ||
      path.startsWith('/storefront/v1/wishlist/items/');
    const sharePath = path.startsWith('/storefront/v1/wishlist/shares');
    if (options.config && shopperPrivate && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      if (
        !origin ||
        origin !== new URL(options.config.storefrontBaseUrl).origin ||
        (request.headers['sec-fetch-site'] &&
          !['same-origin', 'same-site', 'none'].includes(request.headers['sec-fetch-site']))
      )
        return reply.code(403).send({
          error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' },
        });
      if (!request.headers['content-type']?.startsWith('application/json'))
        return reply.code(415).send({
          error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'JSON is required.' },
        });
    }
    if (
      options.config &&
      sharePath &&
      method === 'POST' &&
      path !== '/storefront/v1/wishlist/shares/open'
    ) {
      if (request.headers.origin !== new URL(options.config.storefrontBaseUrl).origin)
        return reply
          .code(403)
          .send({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' } });
      if (!request.headers['content-type']?.startsWith('application/json'))
        return reply
          .code(415)
          .send({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'JSON is required.' } });
    }
    if (options.config && (shopperPrivate || sharePath || publicDiscovery)) {
      // Server-rendered storefront traffic can share an internal caller address.
      const policy = path.startsWith('/shopper-auth/sign-up/')
        ? { maximum: 5, seconds: 3600 }
        : path.startsWith('/shopper-auth/sign-in/')
          ? { maximum: 12, seconds: 900 }
          : path.startsWith('/shopper-auth/send-verification-email') ||
              path.startsWith('/shopper-auth/request-password-reset')
            ? { maximum: 5, seconds: 3600 }
            : sharePath
              ? { maximum: path.endsWith('/open') ? 120 : 30, seconds: 3600 }
              : { maximum: publicSuggestions ? 180 : publicDiscovery ? 600 : 120, seconds: 60 };
      const ip = rateLimitClientIp(request, options.config.apiTrustedGatewayIp);
      const routeKey = publicSuggestions ? 'catalog-suggestions' : publicDiscovery
        ? 'catalog' : templateTrafficPath(path);
      const maximum = shopperAuth && trafficMonitor(app)?.lockdown
        ? Math.max(2, Math.ceil(policy.maximum / 2)) : policy.maximum;
      const key = ['shopper', ip, routeKey].join(':');
      let retry = 0;
      if (sharePath) {
        // A guest-sharing bearer is a capability. Preserve its durable abuse boundary.
        const unavailable = {
          error: { code: 'UNAVAILABLE', message: 'Request protection is temporarily unavailable.' },
        };
        if (!ip) return reply.code(503).send(unavailable);
        const hash = createHmac('sha256', options.config.betterAuthSecret)
          .update(['shopper-rate:v1', ip, path.replace(/\/[0-9a-f-]{36}$/iu, '/:id')].join(':')).digest('hex');
        try {
          if ((await incrementAuthStorageValue(options.database.db, hash, policy.seconds)) > maximum)
            retry = policy.seconds;
        } catch {
          request.log.warn({ component: 'traffic-security', route: 'wishlist-share' }, 'Guest capability quota unavailable');
          return reply.code(503).send(unavailable);
        }
      } else if (ip && shopperAuth) {
        if (compatibilityWindows.consume(key, maximum, policy.seconds)) retry = policy.seconds;
      } else if (ip) {
        retry = trafficQuota(key, maximum, policy.seconds);
      }
      if (retry) return reply.code(429).header('retry-after', String(retry)).send({
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try later.' },
      });
    }
    if (
      options.config &&
      origin &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
      (request.url.startsWith('/admin/') || request.url.startsWith('/invitations/'))
    ) {
      const trustedOrigins = [
        new URL(options.config.authBaseUrl).origin,
        ...(options.config.authTrustedOrigins ?? []),
      ];
      if (!matchesExpectedOrigin(origin, trustedOrigins))
        return reply.code(403).send({
          error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' },
        });
    }
    if (
      options.config &&
      origin &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
      request.url.startsWith('/storefront/v1/chat/')
    ) {
      const trustedOrigins = [
        new URL(options.config.storefrontBaseUrl).origin,
        ...(options.config.authTrustedOrigins ?? []),
      ];
      if (!matchesExpectedOrigin(origin, trustedOrigins))
        return reply.code(403).send({
          error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' },
        });
    }
    const limits = [
      { prefix: '/auth/', maximum: 20 },
      { prefix: '/invitations/', maximum: 12 },
      { prefix: '/admin/team/owner-transfer', maximum: 8 },
      { prefix: '/storefront/v1/reviews', maximum: 15 },
      { prefix: '/storefront/v1/analytics/events', maximum: 120 },
      { prefix: '/storefront/v1/orders/confirmation', maximum: 60 },
      { prefix: '/integrations/', maximum: 120 },
      { prefix: '/webhooks/resend', maximum: 240 },
      { prefix: '/webhooks/meta/', maximum: 600 },
      { prefix: '/admin/email/', maximum: 120 },
      { prefix: '/admin/sms/', maximum: 60 },
      { prefix: '/admin/integrity/', maximum: 30 },
      { prefix: '/admin/messaging/', maximum: 180 },
      { prefix: '/storefront/v1/chat/', maximum: 120 },
      { prefix: '/webhooks/sms/', maximum: 240 },
    ];
    const policy = limits.find((candidate) => request.url.startsWith(candidate.prefix));
    if (!policy) return;
    const ip = rateLimitClientIp(request, options.config?.apiTrustedGatewayIp);
    const maximum = policy.prefix === '/auth/' && trafficMonitor(app)?.lockdown ? 10 : policy.maximum;
    const retry = ip ? compatibilityWindows.consume(['api', ip, policy.prefix].join(':'), maximum, 60) : 0;
    if (retry) {
      reply.header('retry-after', String(retry));
      return reply
        .code(429)
        .send({ error: { code: 'RATE_LIMITED', message: 'Too many attempts.' } });
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const method = request.method.toUpperCase();
    const [path = '', rawQuery = ''] = request.url.split('?', 2);
    const cachePolicy = publicCacheControl(method, path, rawQuery);
    if (!cachePolicy || reply.statusCode !== 200) return payload;
    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
    const etag = `W/"${createHash('sha256').update(payload).digest('hex').slice(0, 24)}"`;
    reply.header('etag', etag);
    if (reply.getHeader('cache-control') === undefined) {
      reply.header('cache-control', cachePolicy);
    }
    const ifNoneMatch = request.headers['if-none-match'];
    if (ifNoneMatch === etag) {
      reply.code(304);
      reply.removeHeader('content-length');
      return '';
    }
    return payload;
  });

  registerStorefrontRevalidationHook(app, options.config);

  app.setErrorHandler((error, request, reply) => {
    if (isFinanceWriteGuardError(error)) {
      request.log.error(
        {
          requestId: request.id,
          route: request.routeOptions.url,
          code: 'FINANCIAL_SAFETY_BLOCKED',
        },
        'Financial database guard rejected a write.',
      );
      return reply.status(409).send({
        error: {
          code: 'FINANCIAL_SAFETY_BLOCKED',
          message:
            'A financial safety check blocked this operation. Refresh the record and review System Integrity before trying another change.',
          requestId: request.id,
        },
      });
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'validation' in error &&
      Array.isArray(error.validation)
    )
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed.',
          requestId: request.id,
        },
      });
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
    )
      return reply.status(400).send({
        error: {
          code: 'EMPTY_BODY',
          message: 'Request body cannot be empty.',
          requestId: request.id,
        },
      });
    const diagnostics =
      sensitiveRequestPath(request.url) ||
      request.url.startsWith('/storefront/v1/analytics/') ||
      request.url.startsWith('/admin/analytics/commerce') ||
      /^\/admin\/(?:payments|refunds)(?:[/?]|$)/.test(request.url) ||
      /^\/admin\/(?:finance|assets)(?:[/?]|$)/.test(request.url) ||
      /^\/storefront\/v1\/(?:checkout|checkouts|orders)(?:[/?]|$)/.test(request.url)
        ? { requestId: request.id, route: request.routeOptions.url }
        : { err: error, requestId: request.id };
    request.log.error(diagnostics, 'Unhandled API request error.');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId: request.id,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method}:${request.url} was not found.`,
        requestId: request.id,
      },
    });
  });

  registerHealthRoutes(app, options.database);
  if (options.config) {
    registerAuthRoutes(
      app,
      options.config,
      options.database,
      options.shopperAuthEmailSender,
      options.testCheckoutCommerce,
    );
  }

  return app;
}
