import { registerPrivacyPreferencesRoutes } from './privacy-preferences.js';
import { registerTrafficRoutes } from '../security/traffic-routes.js';
import { trafficMonitor } from '../security/traffic-monitor.js';
import { rateLimitClientIp, verifiedAuthHeaders } from '../rate-limit-client.js';
import { accountQuota, requestBodyRecord } from '../security/traffic-policy.js';
import { registerShopperOrders } from './shopper-orders.js';
import { registerShopperReviews } from './shopper-reviews.js';
import { registerShopperReturns } from './shopper-returns.js';
import { protectShopperAccountRoutes } from './shopper-account-protection.js';
import { registerCheckoutRoutes } from './checkout.js';
import type { CheckoutCommerce } from './checkout-commerce.js';
import { assertShareRecoveryKeysAvailable } from '@maevelle/database/wishlist-share-lifecycle';
import { shareKeyRing } from '@maevelle/database/wishlist-share-crypto';
import type { FastifyInstance } from 'fastify';

import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import { createObjectStorage } from '@maevelle/media';

import { createAuth } from '../auth/auth.js';
import { registerAdminAccessGuard } from '../auth/admin-access-guard.js';
import { recordUserTwoFactorEvent } from '@maevelle/database/iam';
import { registerTwoFactorSecurityRoutes } from './two-factor-security.js';
import { registerAdminContextRoute } from './admin-context.js';
import { registerAccountRoutes } from './account.js';
import { registerCatalogRoutes } from './catalog.js';
import { registerMediaRoutes } from './media.js';
import { registerSizingRoutes } from './sizing.js';
import { registerSizingV2Routes } from './sizing-v2.js';
import { registerInventoryRoutes } from './inventory.js';
import { registerInventoryUnitRoutes } from './inventory-units.js';
import { registerWarehouseRoutes } from './warehouse.js';
import { registerCustomerRoutes } from './customers.js';
import { registerCrmRoutes } from './crm.js';
import { registerPricingRoutes } from './pricing.js';
import { registerPromotionRoutes } from './promotions.js';
import { registerAnnouncementRoutes } from './announcements.js';
import { registerContactRoutes } from './contact.js';
import { registerCartRoutes } from './cart.js';
import { registerOrderRoutes } from './orders.js';
import { registerPaymentRoutes } from './payments.js';
import { registerFulfillmentDeliveryRoutes } from './fulfillment-delivery.js';
import { registerProcurementRoutes } from './procurement.js';
import { registerCostingRoutes } from './costing.js';
import { registerReturnRoutes } from './returns.js';
import { registerFinanceRoutes } from './finance.js';
import { registerCapitalRoutes } from './capital.js';
import { registerReviewRoutes } from './reviews.js';
import { registerNotificationRoutes } from './notifications.js';
import { registerAnalyticsRoutes } from './analytics.js';
import { registerAdminOperationsRoutes } from './admin-operations.js';
import { registerPathaoRoutes } from './pathao.js';
import { registerSteadfastRoutes } from './steadfast.js';
import { registerCourierWebhookRoutes } from './courier-webhooks.js';
import { registerTeamAccessRoutes } from './team-access.js';
import { registerAssetRoutes } from './assets.js';
import { registerSettingsRoutes } from './settings.js';
import { registerInventoryReplenishmentRoutes } from './inventory-replenishment.js';
import { registerMessagingRoutes } from './messaging.js';
import { registerStorefrontMessagingRoutes } from './storefront-messaging.js';
import { registerRecommendationRoutes } from './recommendations.js';
import { registerWishlistRoutes } from './wishlist.js';
import { registerAccountWishlistRoutes } from './account-wishlist.js';
import { registerAccountWishlistShareRoutes } from './account-wishlist-shares.js';
import { registerAdminShopperSupport } from './admin-shopper-support.js';
import { registerAdminShopperAccounts } from './admin-shopper-accounts.js';
import { registerShopperAuthRoutes } from './shopper-auth.js';
import type { ShopperAuthEmailSender } from '../auth/shopper-auth.js';
import { createShopperAuthEmailSender, shopperEmailReady } from '../auth/shopper-email.js';
import { registerFacebookMessagingRoutes } from './facebook-messaging.js';
import { registerInstagramMessagingRoutes } from './instagram-messaging.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  config: RuntimeConfig,
  database: DatabaseClient,
  shopperAuthEmailSender?: ShopperAuthEmailSender,
  testCheckoutCommerce?: CheckoutCommerce,
): void {
  const auth = createAuth(config, database);
  registerAdminAccessGuard(app, database, auth);
  registerTrafficRoutes(app, database, auth, config);

  app.all('/auth/*', async (request, reply) => {
    const authPath = request.raw.url?.split('?', 1)[0] ?? request.url.split('?', 1)[0] ?? '';
    const email = requestBodyRecord(request)?.email;
    if (request.method === 'POST' && typeof email === 'string' && email.length <= 254 &&
      ['/auth/sign-in/email', '/auth/request-password-reset', '/auth/send-verification-email'].includes(authPath)) {
      const retry = accountQuota(config.betterAuthSecret, authPath, email.trim().toLowerCase(), 8, 900);
      if (retry) return reply.code(429).header('retry-after', String(retry)).send({
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
      });
    }
    if (
      request.method === 'POST' &&
      [
        '/auth/two-factor/enable',
        '/auth/two-factor/disable',
        '/auth/two-factor/generate-backup-codes',
      ].includes(authPath)
    )
      return reply.code(404).send({
        error: {
          code: 'USE_MAEVELLE_SECURITY_API',
          message: 'Use the Maevelle Account Security workflow for this operation.',
        },
      });
    const host = request.headers.host ?? 'localhost';
    const requestBody =
      request.body === undefined
        ? undefined
        : typeof request.body === 'string'
          ? JSON.parse(request.body)
          : Buffer.isBuffer(request.body)
            ? JSON.parse(request.body.toString('utf8'))
            : request.body;
    const hardenedBody =
      request.method === 'POST' &&
      ['/auth/two-factor/verify-totp', '/auth/two-factor/verify-backup-code'].includes(authPath) &&
      requestBody &&
      typeof requestBody === 'object'
        ? { ...(requestBody as Record<string, unknown>), trustDevice: false }
        : requestBody;
    const body = hardenedBody === undefined ? undefined : JSON.stringify(hardenedBody);
    const response = await auth.handler(
      new Request(`${request.protocol}://${host}${request.raw.url}`, {
        method: request.method,
        headers: verifiedAuthHeaders(request, config.apiTrustedGatewayIp),
        ...(body ? { body } : {}),
      }),
    );
    for (const [name, value] of response.headers) reply.header(name, value);
    reply.header('cache-control', 'no-store, private');
    const responseText = await response.text();
    if (response.ok && request.method === 'POST' &&
      ['/auth/sign-in/email', '/auth/two-factor/verify-totp', '/auth/two-factor/verify-backup-code'].includes(authPath)) {
      const payload = JSON.parse(responseText) as { user?: { id?: string }; twoFactorRedirect?: boolean };
      if (payload.user?.id && !payload.twoFactorRedirect) trafficMonitor(app)?.staffSignIn(request, payload.user.id);
    }
    if (
      response.ok &&
      request.method === 'POST' &&
      authPath === '/auth/two-factor/verify-backup-code'
    ) {
      const payload = JSON.parse(responseText) as { user?: { id?: string } };
      if (payload.user?.id) {
        try {
          await recordUserTwoFactorEvent(database.db, {
            userId: payload.user.id,
            event: 'recovery_code_used',
            requestId: request.id,
            ipAddress: rateLimitClientIp(request, config.apiTrustedGatewayIp) ?? request.ip,
            ...(request.headers['user-agent'] ? { userAgent: request.headers['user-agent'] } : {}),
          });
        } catch (error) {
          request.log.error(
            { err: error, securityEvent: 'recovery_code_used' },
            'Failed to persist two-factor audit and notification side effects',
          );
        }
      }
    }
    return reply.code(response.status).send(responseText);
  });

  const objectStorage = createObjectStorage(
    config.mediaStorageProvider === 'local'
      ? { provider: 'local', rootDirectory: config.mediaStoragePath }
      : {
          provider: 's3',
          endpoint: config.mediaStorageEndpoint!,
          region: config.mediaStorageRegion,
          accessKeyId: config.mediaStorageAccessKeyId!,
          secretAccessKey: config.mediaStorageSecretAccessKey!,
          privateBucket: config.mediaPrivateBucket,
          publicBucket: config.mediaPublicBucket,
          forcePathStyle: config.mediaStorageForcePathStyle,
        },
  );

  registerTwoFactorSecurityRoutes(app, database, auth, config);
  registerAdminContextRoute(app, database, auth);
  registerAccountRoutes(app, database, auth, config, objectStorage);
  registerCatalogRoutes(app, database, auth, config.storefrontOrganizationCode);
  registerRecommendationRoutes(app, database, auth, config.storefrontOrganizationCode);
  const recovery = config.wishlistShareRecovery;
  const wishlistKey = recovery
    ? shareKeyRing(
        recovery.activeId,
        recovery.roots,
        recovery.readLegacy ? config.authEncryptionKey : undefined,
        recovery.writeLegacy ?? false,
      )
    : config.authEncryptionKey;
  if (typeof wishlistKey !== 'string')
    app.addHook('onReady', async () => {
      await assertShareRecoveryKeysAvailable(database.db, wishlistKey);
    });
  registerWishlistRoutes(app, database, config.storefrontOrganizationCode, wishlistKey);
  const shopperSender = shopperAuthEmailSender ?? createShopperAuthEmailSender(config, database);
  const resolveShopper = registerShopperAuthRoutes(
    app,
    config,
    database,
    shopperSender,
    shopperAuthEmailSender ? async () => true : () => shopperEmailReady(config, database),
    shopperAuthEmailSender,
  );
  registerAdminShopperAccounts(app, database, auth, config, shopperAuthEmailSender);
  registerAdminShopperSupport(app, database, auth, config, shopperAuthEmailSender);
  registerAccountWishlistRoutes(app, database, resolveShopper);
  registerAccountWishlistShareRoutes(
    app,
    database,
    resolveShopper,
    wishlistKey,
    config.betterAuthSecret,
  );
  registerMediaRoutes(app, database, auth, objectStorage, {
    maxUploadBytes: config.mediaMaxUploadBytes,
    uploadExpirySeconds: config.mediaUploadExpirySeconds,
  });
  registerSizingRoutes(app, database, auth);
  registerSizingV2Routes(app, database, auth);
  registerInventoryRoutes(app, database, auth);
  registerInventoryReplenishmentRoutes(app, database, auth);
  registerInventoryUnitRoutes(app, database, auth);
  registerWarehouseRoutes(app, database, auth);
  registerCustomerRoutes(app, database, auth);
  registerCrmRoutes(app, database, auth);
  registerPricingRoutes(app, database, auth);
  registerPromotionRoutes(app, database, auth);
  registerAnnouncementRoutes(app, database, auth);
  registerContactRoutes(app, database, auth, config);
  registerCartRoutes(app, database, config, resolveShopper);
  registerCheckoutRoutes(app, database, config, resolveShopper, testCheckoutCommerce);
  void app.register(async (shopperAccount) => {
    protectShopperAccountRoutes(shopperAccount, config);
    registerShopperOrders(shopperAccount, database, config.betterAuthSecret, resolveShopper);
    registerShopperReviews(shopperAccount, database, config.betterAuthSecret, resolveShopper);
    registerShopperReturns(shopperAccount, database, config.betterAuthSecret, resolveShopper);
  });
  registerOrderRoutes(app, database, auth, config, resolveShopper);
  registerPaymentRoutes(app, database, auth, config);
  registerFulfillmentDeliveryRoutes(app, database, auth, config);
  registerProcurementRoutes(app, database, auth);
  registerCostingRoutes(app, database, auth);
  registerReturnRoutes(app, database, auth);
  registerFinanceRoutes(app, database, auth);
  registerCapitalRoutes(app, database, auth);
  registerReviewRoutes(app, database, auth, config);
  registerNotificationRoutes(app, database, auth, config);
  registerPathaoRoutes(app, database, auth, config);
  registerSteadfastRoutes(app, database, auth, config);
  registerCourierWebhookRoutes(app, database);
  const authorizeObservation = registerPrivacyPreferencesRoutes(
    app,
    database,
    config,
    resolveShopper,
  );
  registerAnalyticsRoutes(
    app,
    database,
    auth,
    config.storefrontOrganizationCode,
    authorizeObservation,
  );
  registerAdminOperationsRoutes(app, database, auth);
  registerTeamAccessRoutes(app, database, auth, config);
  registerAssetRoutes(app, database, auth);
  registerSettingsRoutes(app, database, auth, config);
  registerMessagingRoutes(app, database, auth, objectStorage);
  registerFacebookMessagingRoutes(app, database, auth, config);
  registerInstagramMessagingRoutes(app, database, auth, config);
  registerStorefrontMessagingRoutes(app, database, config, objectStorage, resolveShopper);
}
