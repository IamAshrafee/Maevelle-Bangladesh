import { randomBytes, randomUUID } from 'node:crypto';
import { Type } from 'typebox';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import { CheckoutError } from '@maevelle/database/checkout';
import {
  getShopperProfile,
  updateShopperProfile,
  requestShopperEmailChange,
  cancelShopperEmailChange,
  confirmShopperEmailChange,
  type ShopperSecurityOwner,
} from '@maevelle/database/shopper';
import { incrementAuthStorageValue } from '@maevelle/database/platform';
import { hmacSha256 } from '@maevelle/security';
import type { ShopperProfileInput } from '@maevelle/contracts';
import {
  shopperAuthStorageOptions,
  type ShopperAuth,
  type ShopperAuthEmailSender,
} from '../auth/shopper-auth.js';
import {
  changeShopperProfilePassword,
  verifyShopperProfilePassword,
} from '../auth/shopper-profile-password.js';
import {
  listShopperSecuritySessions,
  revokeOtherShopperSecuritySessions,
  revokeShopperSecuritySession,
} from '../auth/shopper-security-sessions.js';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { dispatchShopperSecurityNotice } from '../auth/shopper-email.js';
import type { CartShopperResolver } from './cart-context.js';
import { checkoutDomainStatus, CheckoutRequestError } from './checkout-errors.js';
import { requireShopperAccount } from './shopper-account-context.js';

const base = '/storefront/v1/account/profile';
const landing = '/shopper-auth/email-change';
const secretBody = Type.String({ minLength: 1, maxLength: 128 });
const authId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tokenPattern = /^[a-f0-9]{64}$/;

class ProfileRateLimitError extends CheckoutRequestError {
  constructor(readonly retryAfter: number) {
    super('RATE_LIMITED', 429, 'Too many attempts. Wait and try again.');
  }
}

export function registerShopperProfileRoutes(
  app: FastifyInstance,
  config: RuntimeConfig,
  database: DatabaseClient,
  resolve: CartShopperResolver,
  auth: ShopperAuth,
  mailReady: () => Promise<boolean>,
  capture?: ShopperAuthEmailSender,
) {
  const origin = new URL(config.storefrontBaseUrl).origin;
  const secure = origin.startsWith('https:');
  const cookieName = `${secure ? '__Secure-' : ''}maevelle-shopper-change-link`;
  const linkCookie = (value: string, age: number) =>
    `${cookieName}=${value}; Path=/api/storefront/v1/account/profile/email-change/confirmation; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const options = shopperAuthStorageOptions(config, database);
  const digest = (token: string) => hmacSha256(options.hmacSecret, 'shopper-email-change:' + token);
  const delivery = {
    idempotencySecret: options.hmacSecret,
    key: { id: 'runtime-auth-key', value: options.encryptionKey },
  };
  async function limit(scope: string, limit: number, seconds: number) {
    const attempts = await incrementAuthStorageValue(
      database.db,
      hmacSha256(options.hmacSecret, scope),
      seconds,
    );
    if (attempts > limit) throw new ProfileRateLimitError(seconds);
  }
  function authenticated(request: FastifyRequest) {
    return requireShopperAccount(request, resolve, config.betterAuthSecret);
  }
  async function protectSecret(owner: ShopperSecurityOwner) {
    await limit('profile-credential:' + owner.userId, 10, 900);
  }
  async function captureMail(details: Parameters<ShopperAuthEmailSender>[0]) {
    if (capture && config.nodeEnv === 'test') await capture(details);
  }

  app.register(async (profile) => {
    profile.addHook('onRequest', async (request, reply) => {
      reply.headers({
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
        vary: 'Cookie, X-Shopper-Partition, Origin',
      });
      const mutation = !['GET', 'HEAD'].includes(request.method);
      const foreignOrigin =
        request.headers.origin !== undefined && request.headers.origin !== origin;
      if (
        request.routeOptions.url !== landing &&
        (foreignOrigin ||
          request.headers['sec-fetch-site'] === 'cross-site' ||
          (mutation && request.headers.origin !== origin))
      )
        throw new CheckoutRequestError('ORIGIN_REJECTED', 403, 'Request origin is not trusted.');
      if (mutation) {
        if (
          request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
          'application/json'
        )
          throw new CheckoutRequestError('UNSUPPORTED_MEDIA_TYPE', 415, 'JSON is required.');
      }
      const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
      if (!ip)
        throw new CheckoutRequestError('UNAVAILABLE', 503, 'Account security is unavailable.');
      await limit(
        'profile-network:' + (mutation ? 'write:' : 'read:') + ip,
        mutation ? 40 : 120,
        60,
      );
    });
    profile.setErrorHandler((error, request, reply) => {
      const status =
        error instanceof CheckoutRequestError
          ? error.status
          : error instanceof CheckoutError
            ? checkoutDomainStatus(error.code)
            : (error as { validation?: unknown }).validation
              ? 400
              : 503;
      if (error instanceof ProfileRateLimitError) reply.header('retry-after', error.retryAfter);
      if (
        !(error instanceof CheckoutRequestError) &&
        !(error instanceof CheckoutError) &&
        status === 503
      ) {
        const failure = error as { code?: unknown };
        request.log.error(
          {
            code:
              typeof failure.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(failure.code)
                ? failure.code
                : undefined,
          },
          'Shopper profile operation failed',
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
                ? 'Check the account fields and try again.'
                : 'Account security is temporarily unavailable.',
        },
      });
    });

    profile.get(base, async (request) => {
      const owner = await authenticated(request);
      return {
        data: await getShopperProfile(database.db, owner, await mailReady().catch(() => false)),
      };
    });
    profile.patch(
      base,
      {
        bodyLimit: 2048,
        schema: {
          body: Type.Object(
            {
              name: Type.String({ minLength: 1, maxLength: 120 }),
              contactMobile: Type.Union([Type.String({ maxLength: 40 }), Type.Null()]),
              revision: Type.String({ pattern: '^[1-9][0-9]{0,18}$' }),
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request) => {
        const owner = await authenticated(request);
        return {
          data: await updateShopperProfile(
            database.db,
            owner,
            request.body as ShopperProfileInput,
            await mailReady().catch(() => false),
          ),
        };
      },
    );
    profile.post(
      base + '/password',
      {
        bodyLimit: 2048,
        schema: {
          body: Type.Object(
            {
              currentPassword: secretBody,
              newPassword: Type.String({ minLength: 12, maxLength: 128 }),
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request, reply) => {
        const owner = await authenticated(request);
        await protectSecret(owner);
        const input = request.body as { currentPassword: string; newPassword: string };
        const changed = await changeShopperProfilePassword(database, owner, input);
        void dispatchShopperSecurityNotice(config, database, {
          organizationId: owner.organizationId,
          userId: owner.userId,
          type: 'SHOPPER_PASSWORD_CHANGED_NOTICE',
          methodLabel: 'Changed from Profile & Security',
          dedupeKey: `pwd-change:${randomUUID()}`,
        }).catch(() => undefined);
        let signedIn = false;
        try {
          const headers = new Headers({ origin, 'content-type': 'application/json' });
          if (request.headers['user-agent'])
            headers.set('user-agent', request.headers['user-agent']);
          const response = await auth.handler(
            new Request(new URL('/shopper-auth/sign-in/email', config.authBaseUrl), {
              method: 'POST',
              headers,
              body: JSON.stringify({ email: changed.email, password: input.newPassword }),
            }),
            { id: owner.userId, version: changed.version },
          );
          const cookies = response.headers.getSetCookie();
          if (response.ok && cookies.length) {
            reply.header('set-cookie', cookies);
            signedIn = true;
          }
        } catch {
          // The credential is already committed. The old session remains invalid.
        }
        return { data: { signedIn } };
      },
    );
    profile.get(base + '/sessions', async (request) => ({
      data: await listShopperSecuritySessions(options, await authenticated(request)),
    }));
    profile.delete(base + '/sessions/others', async (request) => {
      await revokeOtherShopperSecuritySessions(database, options, await authenticated(request));
      return { data: { success: true } };
    });
    profile.delete(
      base + '/sessions/:id',
      {
        schema: {
          params: Type.Object({
            id: Type.String({ minLength: 1, maxLength: 128 }),
          }),
        },
      },
      async (request) => {
        await revokeShopperSecuritySession(
          options,
          await authenticated(request),
          (request.params as { id: string }).id,
        );
        return { data: { success: true } };
      },
    );
    profile.post(
      base + '/email-change',
      {
        bodyLimit: 2048,
        schema: {
          body: Type.Object(
            {
              email: Type.String({ minLength: 3, maxLength: 254 }),
              currentPassword: secretBody,
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request) => {
        const owner = await authenticated(request);
        if (!(await mailReady()))
          throw new CheckoutRequestError(
            'AUTH_UNAVAILABLE',
            503,
            'Email changes are temporarily unavailable.',
          );
        const input = request.body as { email: string; currentPassword: string };
        const email = input.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email) || /[\p{Cc}]/u.test(email))
          throw new CheckoutRequestError('INVALID_EMAIL', 400, 'Enter a valid email address.');
        await protectSecret(owner);
        await limit('profile-email:' + owner.userId, 5, 3600);
        await limit('profile-recipient:' + email, 5, 3600);
        const expectedPassword = await verifyShopperProfilePassword(
          database,
          owner,
          input.currentPassword,
        );
        if (
          config.nodeEnv !== 'test' &&
          config.emailEnvironment !== 'production' &&
          !config.emailAllowedTestRecipients.includes(email)
        )
          throw new CheckoutRequestError(
            'INVALID_EMAIL',
            400,
            'This address cannot receive verification in this environment.',
          );
        const id = randomUUID();
        const token = randomBytes(32).toString('hex');
        const url = new URL('/api' + landing, origin);
        url.searchParams.set('request', id);
        url.searchParams.set('token', token);
        const change = await requestShopperEmailChange(database.db, owner, {
          id,
          email,
          tokenHash: digest(token),
          expectedPassword,
          delivery: { ...delivery, link: url.href },
        });
        await captureMail({
          to: email,
          subject: 'Confirm your new Maevelle sign-in email',
          text: url.href,
          organizationId: owner.organizationId,
          userId: owner.userId,
          kind: 'email-change',
          url: url.href,
        });
        return { data: { email: change.newEmail, expiresAt: change.expiresAt.toISOString() } };
      },
    );
    profile.delete(base + '/email-change', async (request) => {
      await cancelShopperEmailChange(database.db, await authenticated(request));
      return { data: { success: true } };
    });
    profile.get(landing, async (request, reply) => {
      const { request: id, token } = request.query as { request?: unknown; token?: unknown };
      const destination = new URL('/account/profile/email', origin);
      if (
        typeof id === 'string' &&
        authId.test(id) &&
        typeof token === 'string' &&
        tokenPattern.test(token)
      ) {
        reply.header('set-cookie', linkCookie(id + '.' + token, 900));
        destination.searchParams.set('request', id);
      }
      return reply.code(303).header('location', destination.href).send();
    });
    profile.post(
      base + '/email-change/confirmation',
      {
        bodyLimit: 1024,
        schema: {
          body: Type.Object(
            {
              request: Type.String({ format: 'uuid' }),
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request, reply) => {
        const owner = await authenticated(request);
        const { request: id } = request.body as { request: string };
        const value = request.headers.cookie
          ?.split(/;\s*/)
          .find((part) => part.startsWith(cookieName + '='))
          ?.slice(cookieName.length + 1);
        const token = value?.startsWith(id + '.') ? value.slice(id.length + 1) : '';
        if (!tokenPattern.test(token))
          throw new CheckoutRequestError(
            'NOT_FOUND',
            404,
            'Open the verification link from your new inbox.',
          );
        const change = await confirmShopperEmailChange(database.db, owner, {
          id,
          tokenHash: digest(token),
          delivery,
        });
        reply.header('set-cookie', linkCookie('', 0));
        await captureMail({
          to: change.oldEmail,
          subject: 'Your Maevelle sign-in email changed',
          text: 'Your sign-in email changed.',
          organizationId: owner.organizationId,
          userId: owner.userId,
          kind: 'email-changed',
          url: origin,
        });
        return { data: { email: change.newEmail } };
      },
    );
  });
}
