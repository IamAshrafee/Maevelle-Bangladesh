import type { FastifyRequest } from 'fastify';
import { shopperPartition } from '../auth/shopper-partition.js';
import type { CartShopperResolver } from './cart-context.js';
import { CheckoutRequestError } from './checkout-errors.js';

export async function requireShopperAccount(
  request: FastifyRequest,
  resolveShopper: CartShopperResolver,
  secret: string,
) {
  const shopper = await resolveShopper(request, true);
  if (!shopper?.sessionKeyHash)
    throw new CheckoutRequestError('SESSION_EXPIRED', 401, 'Sign in to access your account.');
  if (request.headers['x-shopper-partition'] !== shopperPartition(secret, shopper))
    throw new CheckoutRequestError('OWNER_CHANGED', 409, 'Restore your current shopper session.');
  return { ...shopper, kind: 'ACCOUNT' as const, sessionKeyHash: shopper.sessionKeyHash };
}
