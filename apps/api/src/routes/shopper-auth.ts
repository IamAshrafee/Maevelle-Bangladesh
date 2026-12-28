import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { recordShopperAuthActivity } from '../auth/shopper-auth-activity.js';
import { registerShopperProfileRoutes } from './shopper-profile.js';
import { hasShopperSessionCookie, shopperPartition } from '../auth/shopper-partition.js';
import type { RuntimeConfig } from '@maevelle/config';
import { sql, type DatabaseClient } from '@maevelle/database';
import { incrementAuthStorageValue } from '@maevelle/database/platform';
import { formTrap } from '../security/traffic-policy.js';
import { trafficMonitor } from '../security/traffic-monitor.js';
import { verifyTrafficChallenge } from '../security/turnstile.js';
import { verifiedAuthHeaders } from '../rate-limit-client.js';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { resolveOrEnrollShopper, type ShopperPrincipal } from '@maevelle/database/shopper';
import {
  createShopperAuth,
  shopperSessionStorageHash,
  shopperResetIdentifier,
  shopperVerificationEmail,
  type ShopperAuthEmailSender,
  type ShopperLoginObservation,
} from '../auth/shopper-auth.js';

const emailActions = new Set([
  '/sign-up/email',
  '/send-verification-email',
  '/request-password-reset',
]);
const mutations = new Set([
  ...emailActions,
  '/sign-in/email',
  '/sign-out',
  '/verify-email',
  '/reset-password',
]);
const emailAccepted = { data: { accepted: true } };
const notFound = { error: { code: 'NOT_FOUND', message: 'Authentication route not found.' } };
const unavailable = {
  error: {
    code: 'AUTH_UNAVAILABLE',
    message: 'Account email is temporarily unavailable. Try again later.',
  },
};
const validToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[A-Za-z0-9._-]{16,4096}$/.test(token);

function readCookie(request: FastifyRequest, name: string) {
  return request.headers.cookie
    ?.split(/;\s*/)
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function registerShopperAuthRoutes(
  app: FastifyInstance,
  config: RuntimeConfig,
  database: DatabaseClient,
  sendEmail: ShopperAuthEmailSender | null,
  emailReady: () => Promise<boolean> = async () => Boolean(sendEmail),
  profileCapture?: ShopperAuthEmailSender,
): (request: FastifyRequest, strict?: boolean) => Promise<ShopperPrincipal | null> {
  const publicOrigin = new URL(config.storefrontBaseUrl).origin;
  const secure = publicOrigin.startsWith('https://');
  const cookieName = (kind: 'verify' | 'reset') =>
    `${secure ? '__Secure-' : ''}maevelle-shopper-${kind}-link`;
  const linkCookie = (kind: 'verify' | 'reset', token: string, age: number) =>
    `${cookieName(kind)}=${token}; Path=/api/shopper-auth; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  const auth = createShopperAuth(config, database, sendEmail ?? (async () => {}));

  const resolveSession = async (request: FastifyRequest, strict = false) => {
    const lookup = auth.api.getSession({ headers: verifiedAuthHeaders(request, config.apiTrustedGatewayIp) });
    const session = strict ? await lookup : await lookup.catch(() => null);
    if (!session?.user?.id || !session.user.emailVerified) return null;
    const context = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
    if (!context) {
      if (strict) throw new Error('Shopper storefront context unavailable.');
      return null;
    }
    const sessionVersion = session.session.shopperSessionVersion;
    if (!sessionVersion) return null;
    const principal = await resolveOrEnrollShopper(
      database.db,
      context.organizationId,
      session.user.id,
      sessionVersion,
    );
    if (!principal) {
      if (strict) {
        const authorized =
          await sql`select 1 from iam.shopper_login_users where id=${session.user.id}::uuid
          and shopper_organization_id=${context.organizationId}::uuid and shopper_session_version=${sessionVersion}
          and email_verified and status='ACTIVE'`.execute(database.db);
        if (authorized.rows.length) throw new Error('Verified shopper mapping unavailable.');
      }
      return null;
    }
    return {
      principal: {
        ...principal,
        sessionKeyHash: shopperSessionStorageHash(config.betterAuthSecret, session.session.token),
      },
      partition: shopperPartition(config.betterAuthSecret, principal),
    };
  };
  const resolve = async (
    request: FastifyRequest,
    strict = false,
  ): Promise<ShopperPrincipal | null> => (await resolveSession(request, strict))?.principal ?? null;

  registerShopperProfileRoutes(app, config, database, resolve, auth, emailReady, profileCapture);

  app.all('/shopper-auth/*', async (request, reply) => {
    reply.header('cache-control', 'private, no-store').header('referrer-policy', 'no-referrer');
    const url = new URL(request.url, config.authBaseUrl);
    const path = url.pathname.slice('/shopper-auth'.length);
    const verify = path === '/verify-email';
    const reset = path.startsWith('/reset-password/');
    if (request.method === 'GET' && (verify || reset)) {
      const kind = verify ? 'verify' : 'reset';
      const token = verify ? url.searchParams.get('token') : path.slice('/reset-password/'.length);
      const destination = new URL(
        verify ? '/account/verify' : '/account/reset-password',
        publicOrigin,
      );
      if (validToken(token)) {
        const requestId = randomUUID();
        reply.header('set-cookie', linkCookie(kind, `${requestId}.${token}`, 900));
        destination.searchParams.set('request', requestId);
      } else destination.searchParams.set('error', 'invalid-link');
      return reply.redirect(destination.href, 303);
    }

    if (request.method !== 'POST' || !mutations.has(path)) return reply.code(404).send(notFound);
    const body =
      request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? { ...(request.body as Record<string, unknown>) }
        : {};
    if (emailActions.has(path)) {
      if (formTrap(body)) {
        const monitor = trafficMonitor(app);
        monitor?.observe(monitor.context(request), 'form_honeypot');
        return reply.code(202).send(emailAccepted);
      }
      if (!await verifyTrafficChallenge(request, reply, config, 'shopper_email')) return reply;
      if (!(await emailReady().catch(() => false))) return reply.code(503).send(unavailable);
    }
    let login: ShopperLoginObservation | null | undefined;
    if (typeof body.email === 'string') {
      const email = body.email.trim().toLowerCase();
      body.email = email;
      if (email.length > 254)
        return reply
          .code(400)
          .send({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid email address.' } });
      const isSignIn = path === '/sign-in/email';
      if (emailActions.has(path) || isSignIn) {
        const key = createHmac('sha256', config.betterAuthSecret)
          .update(`shopper-account-limit:v1:${path}:${email}`)
          .digest('hex');
        const seconds = isSignIn ? 900 : 3600;
        const attempts = await incrementAuthStorageValue(database.db, key, seconds).catch(
          () => null,
        );
        if (attempts === null) return reply.code(503).send(unavailable);
        if (attempts > (isSignIn ? 20 : 5))
          return reply
            .code(429)
            .header('retry-after', String(seconds))
            .send({
              error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
            });
        if (isSignIn) {
          const observation =
            await sql<ShopperLoginObservation>`select id::text,shopper_session_version as version
            from iam.shopper_login_users where email_normalized=${email}`.execute(database.db);
          login = observation.rows[0] ?? null;
        }
      }
    }
    delete body.callbackURL;
    delete body.redirectTo;
    delete body.image;
    if (path === '/sign-up/email' && typeof body.name === 'string') {
      body.name = body.name.trim();
      if (!body.name || (body.name as string).length > 120)
        return reply.code(400).send({
          error: { code: 'INVALID_NAME', message: 'Enter a name between 1 and 120 characters.' },
        });
    }
    const authHeaders = verifiedAuthHeaders(request, config.apiTrustedGatewayIp);
    authHeaders.delete('content-length');
    const authUrl = new URL(`/shopper-auth${path}`, config.authBaseUrl);
    let consumedCookie: string | undefined;
    let verifiedAction:
      | {
          identity: { id: string; organizationId: string };
          kind: 'email_verified' | 'password_reset';
        }
      | undefined;
    if (path === '/verify-email' || path === '/reset-password') {
      const kind = path === '/verify-email' ? 'verify' : 'reset';
      const value = readCookie(request, cookieName(kind));
      const requestId =
        typeof body.request === 'string' && /^[0-9a-f-]{36}$/.test(body.request)
          ? body.request
          : null;
      const cookieToken = requestId && value?.startsWith(`${requestId}.`) ? value.slice(37) : null;
      const token = body.token ?? cookieToken;
      delete body.request;
      if (!validToken(token))
        return reply.code(400).send({
          error: {
            code: 'INVALID_TOKEN',
            message: 'This link is invalid or expired. Request a new one.',
          },
        });
      const context = await resolveStorefrontContext(
        database.db,
        config.storefrontOrganizationCode,
      );
      const email =
        kind === 'verify' ? await shopperVerificationEmail(config.betterAuthSecret, token) : null;
      const scoped = !context
        ? undefined
        : kind === 'verify'
          ? await sql<{
              id: string;
            }>`select id from iam.shopper_login_users where shopper_organization_id=${context.organizationId}::uuid
          and email_normalized=${email} and status='ACTIVE'`.execute(database.db)
          : await sql<{
              id: string;
            }>`select shopper.id from iam.shopper_auth_verifications v join iam.shopper_login_users shopper on shopper.id::text=v.value
          where v.identifier=${shopperResetIdentifier(config.betterAuthSecret, `reset-password:${token}`)} and v.expires_at>now()
            and shopper.shopper_organization_id=${context.organizationId}::uuid and shopper.status='ACTIVE' and shopper.email_verified`.execute(
              database.db,
            );
      if (!scoped?.rows.length)
        return reply
          .code(400)
          .header('set-cookie', linkCookie(kind, '', 0))
          .send({
            error: {
              code: 'INVALID_TOKEN',
              message: 'This link is invalid or expired. Request a new one.',
            },
          });
      consumedCookie = linkCookie(kind, '', 0);
      if (context && scoped.rows[0])
        verifiedAction = {
          identity: { id: scoped.rows[0].id, organizationId: context.organizationId },
          kind: kind === 'verify' ? 'email_verified' : 'password_reset',
        };
      if (kind === 'verify') authUrl.searchParams.set('token', token);
      else body.token = token;
    }
    if (path === '/sign-up/email' || path === '/send-verification-email')
      body.callbackURL = new URL('/account/verify', publicOrigin).href;
    if (path === '/request-password-reset')
      body.redirectTo = new URL('/account/reset-password', publicOrigin).href;

    const method = verify ? 'GET' : 'POST';
    const response = await auth.handler(
      new Request(authUrl, {
        method,
        headers: authHeaders,
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
      }),
      login,
    );
    const cookies = response.headers.getSetCookie();
    if (response.ok && consumedCookie) cookies.push(consumedCookie);
    if (cookies.length) reply.header('set-cookie', cookies);
    if (response.ok) {
      try {
        if (verifiedAction)
          await recordShopperAuthActivity(database, verifiedAction.identity, verifiedAction.kind);
        if (path === '/sign-in/email' && login?.id) {
          const scope = await resolveStorefrontContext(
            database.db,
            config.storefrontOrganizationCode,
          );
          if (scope)
            await recordShopperAuthActivity(
              database,
              { id: login.id, organizationId: scope.organizationId },
              'signed_in',
            );
        }
      } catch {
        request.log.warn('Shopper authentication activity could not be recorded');
      }
      return emailActions.has(path) ? emailAccepted : { data: { success: true } };
    }
    const error = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    const status = response.status >= 500 ? 503 : response.status;
    if (status === 503) return reply.code(status).send(unavailable);
    return reply.code(status).send({
      error: {
        code: error.code ?? 'AUTH_FAILED',
        message: error.message ?? 'The request could not be completed.',
      },
    });
  });

  app.get('/storefront/v1/shopper/session', async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const session = await resolveSession(request, true).catch(() => undefined);
    if (session === undefined)
      return reply.code(503).send({
        error: {
          code: 'AUTH_UNAVAILABLE',
          message: 'Your account could not be checked. Try again.',
        },
      });
    if (!session)
      return reply.code(401).send({
        error: {
          code: hasShopperSessionCookie(request.headers.cookie)
            ? 'SESSION_EXPIRED'
            : 'UNAUTHENTICATED',
          message: 'Sign in to your Maevelle account.',
        },
      });
    return { data: { authenticated: true, partition: session.partition } };
  });
  return resolve;
}
