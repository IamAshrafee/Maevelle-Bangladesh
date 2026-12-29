import type { FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import { CheckoutError } from '@maevelle/database/checkout';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { trafficQuota } from '../security/traffic-policy.js';
import { CheckoutRequestError, checkoutDomainStatus } from './checkout-errors.js';

/**
 * Shared Fastify plugin protection for authenticated shopper account routes
 * (`shopper-orders`, `shopper-reviews`, `shopper-returns`):
 * - Translates CheckoutRequestError (401/409/403/415/429/503) instead of leaking HTTP 500
 * - Enforces private no-store cache headers, Vary, and no-referrer
 * - Enforces Origin / Sec-Fetch-Site CSRF defense-in-depth and JSON content-type on mutations
 * - Applies secondary IP-based rate limits alongside per-account mutation quotas
 */
export function protectShopperAccountRoutes(app: FastifyInstance, config: RuntimeConfig) {
  const allowedOrigin = new URL(config.storefrontBaseUrl).origin;

  app.addHook('onRequest', async (request, reply) => {
    reply
      .header('cache-control', 'private, no-store')
      .header('vary', 'Cookie, X-Shopper-Partition, Origin')
      .header('referrer-policy', 'no-referrer');

    const mutation = !['GET', 'HEAD'].includes(request.method);
    const originHeader = request.headers.origin;
    const secFetchSite = request.headers['sec-fetch-site'];

    if (!mutation) {
      if (
        secFetchSite === 'cross-site' ||
        (originHeader && originHeader !== allowedOrigin)
      ) {
        throw new CheckoutRequestError('ORIGIN_REJECTED', 403, 'Request origin is not trusted.');
      }
    } else {
      if (
        originHeader !== allowedOrigin ||
        (typeof secFetchSite === 'string' &&
          !['same-origin', 'same-site', 'none'].includes(secFetchSite))
      ) {
        throw new CheckoutRequestError('ORIGIN_REJECTED', 403, 'Request origin is not trusted.');
      }
      if (
        request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
      ) {
        throw new CheckoutRequestError('UNSUPPORTED_MEDIA_TYPE', 415, 'JSON is required.');
      }
    }

    const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
    if (!ip && mutation) {
      throw new CheckoutRequestError('UNAVAILABLE', 503, 'Request protection is unavailable.');
    }
    if (ip) {
      const bucket = mutation ? `shopper-account-write:${ip}` : `shopper-account-read:${ip}`;
      const retry = trafficQuota(bucket, mutation ? 30 : 120);
      if (retry) {
        reply.header('retry-after', String(retry));
        throw new CheckoutRequestError(
          'RATE_LIMITED',
          429,
          'Too many requests. Please try again shortly.',
        );
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const transport = error as { validation?: unknown; code?: unknown };
    const status =
      error instanceof CheckoutRequestError
        ? error.status
        : error instanceof CheckoutError
          ? checkoutDomainStatus(error.code)
          : Array.isArray(transport.validation)
            ? 400
            : transport.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
              ? 400
              : 503;

    if (
      !(error instanceof CheckoutRequestError) &&
      !(error instanceof CheckoutError) &&
      status === 503
    ) {
      request.log.error(
        { requestId: request.id, route: request.routeOptions.url },
        'Shopper account route failed',
      );
    }

    return reply.code(status).send({
      error: {
        code:
          error instanceof CheckoutRequestError || error instanceof CheckoutError
            ? error.code
            : status === 400
              ? 'INVALID_REQUEST'
              : 'UNAVAILABLE',
        message:
          error instanceof CheckoutRequestError || error instanceof CheckoutError
            ? error.message
            : status === 400
              ? 'Request validation failed.'
              : 'Account service is temporarily unavailable.',
      },
    });
  });
}
