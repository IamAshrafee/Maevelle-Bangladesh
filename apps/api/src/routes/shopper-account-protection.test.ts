import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import { CheckoutRequestError } from './checkout-errors.js';
import { protectShopperAccountRoutes } from './shopper-account-protection.js';

const testConfig = {
  storefrontBaseUrl: 'https://maevelle.bd',
  apiTrustedGatewayIp: undefined,
} as unknown as RuntimeConfig;

async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(async (scope) => {
    protectShopperAccountRoutes(scope, testConfig);
    scope.get('/storefront/v1/account/reviews/pending', async () => {
      throw new CheckoutRequestError('SESSION_EXPIRED', 401, 'Sign in to access your account.');
    });
    scope.post('/storefront/v1/account/returns', async () => ({
      data: { id: 'ret-1' },
    }));
  });
  await app.ready();
  return app;
}

describe('protectShopperAccountRoutes', () => {
  it('translates CheckoutRequestError to 401 and sets private no-store/vary/no-referrer headers', async () => {
    const app = await buildApp();
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/storefront/v1/account/reviews/pending',
        headers: { origin: 'https://maevelle.bd' },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: { code: 'SESSION_EXPIRED' } });
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['vary']).toBe('Cookie, X-Shopper-Partition, Origin');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    } finally {
      await app.close();
    }
  });

  it('rejects cross-site GET and untrusted-origin or non-JSON POST mutations', async () => {
    const app = await buildApp();
    try {
      const crossSiteGet = await app.inject({
        method: 'GET',
        url: '/storefront/v1/account/reviews/pending',
        headers: { 'sec-fetch-site': 'cross-site' },
      });
      expect(crossSiteGet.statusCode).toBe(403);
      expect(crossSiteGet.json()).toMatchObject({ error: { code: 'ORIGIN_REJECTED' } });

      const badOriginPost = await app.inject({
        method: 'POST',
        url: '/storefront/v1/account/returns',
        headers: {
          origin: 'https://evil.example',
          'content-type': 'application/json',
        },
        payload: {},
      });
      expect(badOriginPost.statusCode).toBe(403);

      const nonJsonPost = await app.inject({
        method: 'POST',
        url: '/storefront/v1/account/returns',
        headers: {
          origin: 'https://maevelle.bd',
          'content-type': 'text/plain',
        },
        payload: 'hello',
      });
      expect(nonJsonPost.statusCode).toBe(415);

      const validPost = await app.inject({
        method: 'POST',
        url: '/storefront/v1/account/returns',
        headers: {
          origin: 'https://maevelle.bd',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        payload: {},
      });
      expect(validPost.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
