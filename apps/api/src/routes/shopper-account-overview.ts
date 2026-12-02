import type { FastifyInstance } from 'fastify';
import type { DatabaseClient } from '@maevelle/database';
import { getShopperAccountOverview } from '@maevelle/database/checkout';
import type { CartShopperResolver } from './cart-context.js';
import type { CheckoutCommerce } from './checkout-commerce.js';
import { requireShopperAccount } from './shopper-account-context.js';

export const shopperAccountOverviewPath = '/storefront/v1/account/overview';

export function registerShopperAccountOverview(
  app: FastifyInstance,
  database: DatabaseClient,
  secret: string,
  resolveShopper: CartShopperResolver,
  collection: CheckoutCommerce['collection'],
) {
  app.get(shopperAccountOverviewPath, async (request) => {
    const owner = await requireShopperAccount(request, resolveShopper, secret);
    return { data: await getShopperAccountOverview(database.db, owner, collection) };
  });
}
