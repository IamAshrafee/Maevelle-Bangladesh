import { betterAuth } from 'better-auth';
import { twoFactor } from 'better-auth/plugins';

import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';

import { createAuthSecondaryStorage } from './secondary-storage.js';
import { verifiedAuthIpHeader } from '../rate-limit-client.js';

export interface MaevelleAuth {
  readonly handler: (request: Request) => Promise<Response>;
  readonly api: {
    getSession(input: { headers: Headers }): Promise<{
      user?: {
        id?: string;
        twoFactorEnabled: boolean | null | undefined;
        name?: string;
        email?: string;
        image?: string | null | undefined;
      };
      session?: {
        id?: string;
        createdAt?: Date | string;
        updatedAt?: Date | string;
        expiresAt?: Date | string;
        ipAddress?: string | null | undefined;
        userAgent?: string | null | undefined;
      };
    } | null>;
    signUpEmail(input: {
      body: { email: string; password: string; name: string };
    }): Promise<{ user?: { id?: string } }>;
    generateTOTP(input: { body: { secret: string } }): Promise<{ code: string }>;
    viewBackupCodes(input: { body: { userId: string } }): Promise<{ backupCodes: string[] }>;
  };
}

/**
 * Better Auth establishes authentication only. Maevelle authorization is
 * resolved separately through active organization membership and capabilities.
 */
export function createAuth(
  config: RuntimeConfig,
  database: DatabaseClient,
  allowBootstrapSignUp = false,
): MaevelleAuth {
  const auth = betterAuth({
    appName: 'Maevelle Admin',
    baseURL: config.authBaseUrl,
    basePath: '/auth',
    secret: config.betterAuthSecret,
    trustedOrigins: config.authTrustedOrigins as string[],
    database: {
      db: database.db,
      type: 'postgres',
      casing: 'snake',
    },
    advanced: { database: { generateId: false }, ipAddress: { ipAddressHeaders: [verifiedAuthIpHeader] } },
    user: {
      modelName: 'iam.staff_login_users',
      fields: {
        emailVerified: 'email_verified',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
      additionalFields: {
        // PostgreSQL maintains this required column through the normalization
        // trigger. Declaring it keeps Better Auth's runtime schema validator
        // aware of the column without accepting or returning it through auth.
        emailNormalized: {
          type: 'string',
          fieldName: 'email_normalized',
          required: false,
          input: false,
          returned: false,
        },
      },
    },
    account: {
      modelName: 'iam.auth_accounts',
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
      modelName: 'iam.auth_verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    session: {
      // Authentication secrets live only in encrypted secondary storage. Cookie cache remains disabled.
      modelName: 'iam.sessions',
      expiresIn: 12 * 60 * 60,
      updateAge: 60,
      freshAge: 10 * 60,
      cookieCache: { enabled: false },
      storeSessionInDatabase: false,
      preserveSessionInDatabase: true,
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: !allowBootstrapSignUp,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    secondaryStorage: createAuthSecondaryStorage({
      database,
      hmacSecret: config.betterAuthSecret,
      encryptionKey: Buffer.from(config.authEncryptionKey, 'base64'),
    }),
    plugins: [
      twoFactor({
        issuer: config.authTotpIssuer,
        twoFactorCookieMaxAge: config.authTotpChallengeSeconds,
        // Trusted-device bypass is intentionally disabled for the Admin Portal V1.
        trustDeviceMaxAge: 0,
        accountLockout: {
          enabled: true,
          maxFailedAttempts: config.authTotpMaxFailedAttempts,
          durationSeconds: config.authTotpLockSeconds,
        },
        twoFactorTable: 'iam.auth_two_factor',
        schema: {
          user: {
            fields: {
              twoFactorEnabled: 'two_factor_enabled',
            },
          },
          twoFactor: {
            fields: {
              userId: 'user_id',
              backupCodes: 'backup_codes',
              failedVerificationCount: 'failed_verification_count',
              lockedUntil: 'locked_until',
            },
          },
        },
      }),
    ],
  });

  const originalGetSession = auth.api.getSession.bind(auth.api);
  return {
    ...auth,
    api: {
      ...auth.api,
      // Callers must distinguish service failures from an absent or invalid session.
      getSession: async (input: { headers: Headers }) => originalGetSession(input),
    },
  };
}
