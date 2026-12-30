import type { FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import type { createAuth } from '../auth/auth.js';
import type { CartShopperResolver } from './cart-context.js';
import { registerOrderAdminDetailRoutes } from './orders/admin-detail.js';
import { registerOrderAdminListRoutes } from './orders/admin-list.js';
import { registerOrderCheckoutRoutes } from './orders/checkout.js';
import { registerDeliveryPricingRoutes } from './orders/delivery-pricing.js';
import { registerManualOrderRoutes } from './orders/manual.js';
import { registerOrderPickupRoutes } from './orders/pickup.js';

type Auth = ReturnType<typeof createAuth>;

export function registerOrderRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: Auth,
  config?: RuntimeConfig,
  resolveShopper?: CartShopperResolver,
): void {
  registerOrderCheckoutRoutes(app, database, config, resolveShopper);
  registerDeliveryPricingRoutes(app, database, auth);
  registerOrderAdminListRoutes(app, database, auth);
  registerOrderAdminDetailRoutes(app, database, auth, config);
  registerManualOrderRoutes(app, database, auth);
  registerOrderPickupRoutes(app, database, auth);
}
