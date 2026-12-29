import { createHmac } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { hmacSha256 } from '@maevelle/security';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { verifyJWT } from 'better-auth/crypto';

import type { RuntimeConfig } from '@maevelle/config';
import { sql, type DatabaseClient } from '@maevelle/database';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { issueShopperVerificationCode } from '@maevelle/database/shopper';
import { createAuthSecondaryStorage, type AuthStorageOptions } from './secondary-storage.js';
import { verifiedAuthIpHeader } from '../rate-limit-client.js';

export const SHOPPER_AUTH_LINK_TTL_SECONDS = 900;
export const SHOPPER_AUTH_LINK_COPY_MINUTES = 14;
export const SHOPPER_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SHOPPER_SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60;

export interface ShopperAuthEmail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly kind: 'verification' | 'reset' | 'email-change' | 'email-changed';
  readonly url: string;
  readonly verificationCode?: string;
}

export type ShopperAuthEmailSender = (message: ShopperAuthEmail) => Promise<void>;

function realmSecret(secret: string): string {
  return createHmac('sha256', secret).update('maevelle:shopper-auth:v1').digest('hex');
}

export function shopperOtpSecret(secret: string): string {
  return realmSecret(secret);
}

export function shopperAuthStorageOptions(
  config: RuntimeConfig,
  database: DatabaseClient,
): AuthStorageOptions {
  return {
    database,
    fenceShopperSessions: true,
    hmacSecret: realmSecret(config.betterAuthSecret),
    encryptionKey: Buffer.from(config.authEncryptionKey, 'base64'),
  };
}

/** Internal proof tied to the actual encrypted secondary-storage session key. */
export function shopperSessionStorageHash(secret: string, token: string): string {
  return hmacSha256(realmSecret(secret), token);
}

export function shopperResetIdentifier(secret: string, raw: string): string {
  return hmacSha256(realmSecret(secret), raw);
}

export async function shopperVerificationEmail(
  secret: string,
  token: string,
): Promise<string | null> {
  const payload = await verifyJWT(token, realmSecret(secret));
  return typeof payload?.email === 'string' && !payload.updateTo ? payload.email : null;
}

export interface ShopperLoginObservation {
  readonly id: string;
  readonly version: number;
}

export interface ShopperAuth {
  handler(request: Request, login?: ShopperLoginObservation | null): Promise<Response>;
  readonly api: {
    getSession(input: { headers: Headers }): Promise<{
      user: { id: string; emailVerified: boolean };
      session: { token: string; shopperSessionVersion?: number | null | undefined };
    } | null>;
    signUpEmail(input: {
      body: { email: string; password: string; name: string };
    }): Promise<{ user: { id: string } }>;
    requestPasswordReset(input: { body: { email: string; redirectTo: string } }): Promise<unknown>;
    sendVerificationEmail(input: {
      body: { email: string; callbackURL: string };
    }): Promise<unknown>;
  };
}

export function createShopperAuth(
  config: RuntimeConfig,
  database: DatabaseClient,
  sendEmail: ShopperAuthEmailSender,
): ShopperAuth {
  const secret = realmSecret(config.betterAuthSecret);
  const organization = async () =>
    (await resolveStorefrontContext(database.db, config.storefrontOrganizationCode))
      ?.organizationId;
  const identity = async (userId: string) =>
    (
      await sql<{
        shopper_organization_id: string;
        shopper_session_version: number;
        status: string;
      }>`
      select shopper_organization_id::text,shopper_session_version,status
      from iam.shopper_login_users where id=${userId}::uuid
    `.execute(database.db)
    ).rows[0];

  const requestScope = new AsyncLocalStorage<{
    pending: Array<() => Promise<void>>;
    login: ShopperLoginObservation | null | undefined;
  }>();
  async function deliver(
    kind: 'verification' | 'reset',
    user: { id: string; email: string },
    url: string,
  ) {
    const queue = requestScope.getStore()?.pending;
    if (queue) {
      queue.push(() => deliver(kind, user, url));
      return;
    }
    const [shopper, organizationId] = await Promise.all([identity(user.id), organization()]);
    if (
      !organizationId ||
      shopper?.shopper_organization_id !== organizationId ||
      shopper.status !== 'ACTIVE'
    )
      return;
    let verificationCode: string | undefined;
    if (kind === 'verification') {
      const issued = await issueShopperVerificationCode(database.db, {
        organizationId,
        userId: user.id,
        secret,
        ttlMinutes: SHOPPER_AUTH_LINK_COPY_MINUTES,
      });
      verificationCode = issued.code;
    }
    const subject =
      kind === 'verification' ? 'Your Maevelle verification code' : 'Reset your Maevelle password';
    await sendEmail({
      to: user.email,
      subject,
      text: `${subject}. This ${verificationCode ? 'code and link expire' : 'link expires'} in ${SHOPPER_AUTH_LINK_COPY_MINUTES} minutes:${verificationCode ? `\nCode: ${verificationCode}` : ''}\n${url}`,
      organizationId,
      userId: user.id,
      kind,
      url,
      ...(verificationCode ? { verificationCode } : {}),
    });
  }

  const auth = betterAuth({
    appName: 'Maevelle Storefront',
    logger: { disabled: true },
    baseURL: new URL(config.authBaseUrl).origin,
    basePath: '/shopper-auth',
    secret,
    trustedOrigins: [new URL(config.storefrontBaseUrl).origin],
    database: { db: database.db, type: 'postgres', casing: 'snake', transaction: true },
    advanced: { cookiePrefix: 'maevelle-shopper', database: { generateId: false },
      ipAddress: { ipAddressHeaders: [verifiedAuthIpHeader] } },
    user: {
      modelName: 'iam.shopper_login_users',
      fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
      additionalFields: {
        emailNormalized: {
          type: 'string',
          fieldName: 'email_normalized',
          required: false,
          input: false,
          returned: false,
        },
        shopperOrganizationId: {
          type: 'string',
          fieldName: 'shopper_organization_id',
          required: false,
          input: false,
          returned: false,
        },
        shopperVerifiedAt: {
          type: 'date',
          fieldName: 'shopper_verified_at',
          required: false,
          input: false,
          returned: false,
        },
      },
    },
    account: {
      modelName: 'iam.shopper_auth_accounts',
      fields: {
        accountId: 'account_id',
        providerId: 'provider_id',
        userId: 'user_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'iam.shopper_auth_verifications',
      storeInDatabase: true,
      storeIdentifier: {
        hash: async (identifier) => shopperResetIdentifier(config.betterAuthSecret, identifier),
      },
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    session: {
      modelName: 'iam.sessions',
      expiresIn: SHOPPER_SESSION_TTL_SECONDS,
      updateAge: SHOPPER_SESSION_UPDATE_AGE_SECONDS,
      cookieCache: { enabled: false },
      storeSessionInDatabase: false,
      preserveSessionInDatabase: false,
      additionalFields: {
        shopperSessionVersion: { type: 'number', required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            const organizationId = await organization();
            if (!organizationId) throw new APIError('SERVICE_UNAVAILABLE');
            return { data: { shopperOrganizationId: organizationId } };
          },
        },
        update: {
          before: async (user) =>
            user.emailVerified === true ? { data: { shopperVerifiedAt: new Date() } } : undefined,
        },
      },
      session: {
        create: {
          before: async ({ userId }) => {
            const [shopper, organizationId] = await Promise.all([identity(userId), organization()]);
            const observed = requestScope.getStore()?.login;
            if (
              !organizationId ||
              shopper?.shopper_organization_id !== organizationId ||
              shopper.status !== 'ACTIVE' ||
              (observed !== undefined &&
                (observed?.id !== userId || observed.version !== shopper.shopper_session_version))
            )
              throw new APIError('UNAUTHORIZED', { message: 'Email or password is incorrect.' });
            return { data: { shopperSessionVersion: shopper.shopper_session_version } };
          },
        },
      },
    },
    secondaryStorage: createAuthSecondaryStorage(shopperAuthStorageOptions(config, database)),
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: SHOPPER_AUTH_LINK_TTL_SECONDS,
      sendVerificationEmail: ({ user, url }) => deliver('verification', user, url),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: SHOPPER_AUTH_LINK_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) => deliver('reset', user, url),
    },
  });

  return {
    api: auth.api,
    async handler(request: Request, login?: ShopperLoginObservation | null) {
      const pending: Array<() => Promise<void>> = [];
      // Signup invokes the callback inside Better Auth's transaction. The
      // durable email queue reads that user after the write commits.
      const response = await requestScope.run({ pending, login }, () => auth.handler(request));
      if (response.ok) for (const send of pending) await send();
      return response;
    },
  };
}
