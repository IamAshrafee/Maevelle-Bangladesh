import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { recordShopperAuthActivity } from '../auth/shopper-auth-activity.js';
import { registerShopperProfileRoutes } from './shopper-profile.js';
import { hasShopperSessionCookie, shopperPartition } from '../auth/shopper-partition.js';
import type { RuntimeConfig } from '@maevelle/config';
import { sql, type DatabaseClient } from '@maevelle/database';
import {
  deleteAuthStorageValue,
  incrementAuthStorageValueWithTtl,
} from '@maevelle/database/platform';
import { formTrap } from '../security/traffic-policy.js';
import { trafficMonitor } from '../security/traffic-monitor.js';
import { verifyTrafficChallenge } from '../security/turnstile.js';
import { rateLimitClientIp, verifiedAuthHeaders } from '../rate-limit-client.js';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import {
  normalizeVerificationCode,
  recordShopperFunnelEvent,
  recordShopperKnownDevice,
  resolveOrEnrollShopper,
  SHOPPER_OTP_LENGTH,
  verifyShopperEmailCode,
  type ShopperPrincipal,
} from '@maevelle/database/shopper';
import {
  createShopperAuth,
  shopperOtpSecret,
  shopperSessionStorageHash,
  shopperResetIdentifier,
  shopperVerificationEmail,
  type ShopperAuthEmailSender,
  type ShopperLoginObservation,
} from '../auth/shopper-auth.js';
import { dispatchShopperSecurityNotice } from '../auth/shopper-email.js';
import { parseUserAgent } from '../auth/user-agent.js';

function coarseIpPrefix(ip: string | undefined): string | undefined {
  if (!ip) return undefined;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : undefined;
  }
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    return parts.length >= 3 ? `${parts.slice(0, 3).join(':')}::/48` : undefined;
  }
  return undefined;
}

const RESEND_COOLDOWN_SECONDS = 60;
const emailActions = new Set([
  '/sign-up/email',
  '/send-verification-email',
  '/request-password-reset',
]);
const resendActions = new Set(['/send-verification-email', '/request-password-reset']);
const mutations = new Set([
  ...emailActions,
  '/sign-in/email',
  '/sign-out',
  '/verify-email',
  '/verify-email-code',
  '/reset-password',
]);
const emailAccepted = { data: { accepted: true, cooldownSeconds: RESEND_COOLDOWN_SECONDS } };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
    const foreignOrigin =
      request.headers.origin !== undefined && request.headers.origin !== publicOrigin;
    if (foreignOrigin || request.headers['sec-fetch-site'] === 'cross-site') {
      return reply.code(403).send({
        error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not trusted.' },
      });
    }
    const contentType = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
    if (path !== '/sign-out' && contentType !== 'application/json') {
      return reply.code(415).send({
        error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'JSON is required.' },
      });
    }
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
    if (path === '/sign-in/email') {
      if (!await verifyTrafficChallenge(request, reply, config, 'shopper_sign_in')) return reply;
    }

    // Validate request fields BEFORE consuming durable rate-limit quota so typos do not lock shoppers out.
    delete body.callbackURL;
    delete body.redirectTo;
    delete body.image;
    if (typeof body.email === 'string') {
      const email = body.email.trim().toLowerCase();
      body.email = email;
      if (!email || email.length > 254 || !emailPattern.test(email))
        return reply
          .code(400)
          .send({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid email address.' } });
    }
    if (path === '/sign-up/email') {
      const normalizedName = typeof body.name === 'string' ? body.name.trim() : '';
      if (!normalizedName || normalizedName.length > 120)
        return reply.code(400).send({
          error: { code: 'INVALID_NAME', message: 'Enter a name between 1 and 120 characters.' },
        });
      body.name = normalizedName;
      if (
        typeof body.password !== 'string' ||
        body.password.length < 12 ||
        body.password.length > 128
      )
        return reply.code(400).send({
          error: {
            code: 'INVALID_PASSWORD',
            message: 'Enter a password between 12 and 128 characters.',
          },
        });
    }
    if (
      path === '/reset-password' &&
      (typeof body.newPassword !== 'string' ||
        body.newPassword.length < 12 ||
        body.newPassword.length > 128)
    ) {
      return reply.code(400).send({
        error: {
          code: 'INVALID_PASSWORD',
          message: 'Enter a password between 12 and 128 characters.',
        },
      });
    }

    const isPostCheckoutSignup =
      path === '/sign-up/email' && body.source === 'POST_CHECKOUT';
    delete body.source;
    if (path === '/verify-email-code') {
      const code =
        typeof body.code === 'string' ? normalizeVerificationCode(body.code) : '';
      if (typeof body.email !== 'string' || !body.email || code.length !== SHOPPER_OTP_LENGTH) {
        return reply.code(400).send({
          error: {
            code: 'INVALID_CODE',
            message: 'Enter a valid email address and 6-digit verification code.',
          },
        });
      }
      body.code = code;
    }

    const rateKey = (scope: string) =>
      createHmac('sha256', config.betterAuthSecret)
        .update(`shopper-account-limit:v1:${scope}`)
        .digest('hex');
    const recordFunnelSafe = (
      orgId: string | undefined,
      kind: Parameters<typeof recordShopperFunnelEvent>[2],
      verifySeconds?: number,
    ) => {
      if (!orgId) return;
      void recordShopperFunnelEvent(
        database.db,
        orgId,
        kind,
        verifySeconds !== undefined ? { verifySeconds } : undefined,
      ).catch(() => undefined);
    };
    const resolveOrgId = async () =>
      (await resolveStorefrontContext(database.db, config.storefrontOrganizationCode).catch(() => null))
        ?.organizationId;
    const enforceLimit = async (
      scope: string,
      max: number,
      windowSeconds: number,
      message = 'Too many attempts. Try again later.',
    ) => {
      const result = await incrementAuthStorageValueWithTtl(
        database.db,
        rateKey(scope),
        windowSeconds,
      ).catch(() => null);
      if (result === null) {
        void reply.code(503).send(unavailable);
        return false;
      }
      if (result.count > max) {
        void resolveOrgId().then((orgId) => recordFunnelSafe(orgId, 'RATE_LIMITED_429'));
        void reply
          .code(429)
          .header('retry-after', String(result.retryAfterSeconds))
          .send({ error: { code: 'RATE_LIMITED', message } });
        return false;
      }
      return true;
    };

    const clientIp = rateLimitClientIp(request, config.apiTrustedGatewayIp);
    const isSignIn = path === '/sign-in/email';
    if (path === '/verify-email-code') {
      if (clientIp && !(await enforceLimit(`ip:verify-code:${clientIp}`, 20, 900))) return reply;
      if (
        !(await enforceLimit(
          `verify-code:${clientIp ?? 'anon'}:${String(body.email)}`,
          10,
          900,
        ))
      )
        return reply;
      const context = await resolveStorefrontContext(
        database.db,
        config.storefrontOrganizationCode,
      );
      if (!context) return reply.code(503).send(unavailable);
      const result = await verifyShopperEmailCode(database.db, {
        organizationId: context.organizationId,
        email: String(body.email),
        code: String(body.code),
        secret: shopperOtpSecret(config.betterAuthSecret),
      });
      if (result.status === 'VERIFIED') {
        recordFunnelSafe(context.organizationId, 'VERIFIED_OTP', result.verifySeconds);
        return { data: { success: true } };
      }
      if (result.status === 'ALREADY_VERIFIED') {
        return { data: { success: true, alreadyVerified: true } };
      }
      if (result.status === 'LOCKED') {
        return reply.code(429).send({
          error: {
            code: 'CODE_LOCKED',
            message: 'Too many incorrect codes. Request a new verification code.',
          },
        });
      }
      if (result.status === 'INVALID_CODE') {
        return reply.code(400).send({
          error: {
            code: 'INVALID_CODE',
            message: `Incorrect code. ${result.attemptsRemaining} ${result.attemptsRemaining === 1 ? 'attempt' : 'attempts'} left.`,
            details: { attemptsRemaining: result.attemptsRemaining },
          },
        });
      }
      return reply.code(400).send({
        error: {
          code: 'INVALID_CODE',
          message: 'This verification code is invalid or expired. Request a new code.',
        },
      });
    }
    let loginIpEmailKey: string | undefined;
    let login: ShopperLoginObservation | null | undefined;
    if (clientIp && (emailActions.has(path) || isSignIn)) {
      if (
        !(await enforceLimit(
          `ip:${emailActions.has(path) ? 'email-action' : 'sign-in'}:${clientIp}`,
          emailActions.has(path) ? 15 : 60,
          900,
        ))
      )
        return reply;
    }
    if (typeof body.email === 'string') {
      const email = body.email;
      if (emailActions.has(path)) {
        if (resendActions.has(path)) {
          if (
            !(await enforceLimit(
              `cooldown:${path}:${email}`,
              1,
              RESEND_COOLDOWN_SECONDS,
              'Please wait before requesting another link.',
            ))
          )
            return reply;
        }
        if (!(await enforceLimit(`${path}:${email}`, 5, 3600))) return reply;
      } else if (isSignIn) {
        if (clientIp) {
          loginIpEmailKey = rateKey(`sign-in-pair:${clientIp}:${email}`);
          const pair = await incrementAuthStorageValueWithTtl(
            database.db,
            loginIpEmailKey,
            900,
          ).catch(() => null);
          if (pair === null) return reply.code(503).send(unavailable);
          if (pair.count > 10)
            return reply
              .code(429)
              .header('retry-after', String(pair.retryAfterSeconds))
              .send({
                error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
              });
        }
        if (!(await enforceLimit(`${path}:${email}`, 40, 900))) return reply;
        const observation =
          await sql<ShopperLoginObservation>`select id::text,shopper_session_version as version
          from iam.shopper_login_users where email_normalized=${email}`.execute(database.db);
        login = observation.rows[0] ?? null;
      }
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
              email_verified: boolean;
            }>`select id,email_verified from iam.shopper_login_users where shopper_organization_id=${context.organizationId}::uuid
          and email_normalized=${email} and status='ACTIVE'`.execute(database.db)
          : await sql<{
              id: string;
              email_verified: boolean;
            }>`select shopper.id,shopper.email_verified from iam.shopper_auth_verifications v join iam.shopper_login_users shopper on shopper.id::text=v.value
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
      if (kind === 'verify' && scoped.rows[0]!.email_verified) {
        reply.header('set-cookie', consumedCookie);
        return { data: { success: true, alreadyVerified: true } };
      }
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
      if (isSignIn && loginIpEmailKey) {
        await deleteAuthStorageValue(database.db, loginIpEmailKey).catch(() => undefined);
      }
      try {
        const scope = await resolveStorefrontContext(
          database.db,
          config.storefrontOrganizationCode,
        );
        if (scope) {
          if (path === '/sign-up/email') {
            recordFunnelSafe(scope.organizationId, 'SIGNUP_CREATED');
            recordFunnelSafe(scope.organizationId, 'VERIFICATION_SENT');
            if (isPostCheckoutSignup) {
              recordFunnelSafe(scope.organizationId, 'POST_CHECKOUT_SIGNUP');
            }
          } else if (path === '/send-verification-email') {
            recordFunnelSafe(scope.organizationId, 'VERIFICATION_RESENT');
          }
          if (verifiedAction) {
            await recordShopperAuthActivity(database, verifiedAction.identity, verifiedAction.kind);
            if (verifiedAction.kind === 'email_verified') {
              const userRow = (
                await sql<{ created_at: Date }>`
                  select created_at from iam.users where id = ${verifiedAction.identity.id}::uuid
                `.execute(database.db)
              ).rows[0];
              const verifySeconds = userRow
                ? Math.max(0, Math.round((Date.now() - userRow.created_at.getTime()) / 1000))
                : undefined;
              recordFunnelSafe(scope.organizationId, 'VERIFIED_LINK', verifySeconds);
            } else if (verifiedAction.kind === 'password_reset') {
              void dispatchShopperSecurityNotice(config, database, {
                organizationId: scope.organizationId,
                userId: verifiedAction.identity.id,
                type: 'SHOPPER_PASSWORD_CHANGED_NOTICE',
                methodLabel: 'Password reset via email link',
                dedupeKey: `pwd-reset:${randomUUID()}`,
              }).catch(() => undefined);
            }
          }
          if (path === '/sign-in/email' && login?.id) {
            await recordShopperAuthActivity(
              database,
              { id: login.id, organizationId: scope.organizationId },
              'signed_in',
            );
            const parsedUa = parseUserAgent(
              typeof request.headers['user-agent'] === 'string'
                ? request.headers['user-agent']
                : undefined,
            );
            const deviceState = await recordShopperKnownDevice(database.db, {
              organizationId: scope.organizationId,
              userId: login.id,
              secret: config.betterAuthSecret,
              browser: parsedUa.browser,
              os: parsedUa.os,
              deviceLabel: parsedUa.label,
              ipPrefix: coarseIpPrefix(clientIp),
            }).catch(() => null);
            if (deviceState?.isFirstSignIn) {
              recordFunnelSafe(scope.organizationId, 'FIRST_SIGN_IN');
            } else if (deviceState?.isNewDevice) {
              const hourBucket = Math.floor(Date.now() / 3_600_000);
              void dispatchShopperSecurityNotice(config, database, {
                organizationId: scope.organizationId,
                userId: login.id,
                type: 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE',
                deviceLabel: parsedUa.label,
                dedupeKey: `new-device:${login.id}:${hourBucket}`,
              }).catch(() => undefined);
            }
          }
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
