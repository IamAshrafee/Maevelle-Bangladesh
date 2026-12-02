import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { RuntimeConfig } from '@maevelle/config';
import type { ShopperAddressInput } from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  getShopperAddress,
  listShopperAddresses,
  mutateShopperAddress,
} from '@maevelle/database/checkout';
import { CustomerDomainError } from '@maevelle/database/customers';
import { shopperPartition } from '../auth/shopper-partition.js';
import type { CartShopperResolver } from './cart-context.js';
import { checkoutRequestContext } from './checkout-context.js';
import { CheckoutRequestError } from './checkout-errors.js';
import { intentKey } from './checkout-input.js';
import { contact, offset, params, revision, strict } from './delivery-input.js';

const address = Type.Object(
  {
    ...contact,
    label: Type.Optional(Type.Union([Type.String({ maxLength: 60 }), Type.Null()])),
    isDefault: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export function registerShopperAddressRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  config: RuntimeConfig,
  resolveShopper: CartShopperResolver,
  scope: 'checkout' | 'account',
) {
  const base = '/storefront/v1/' + scope + '/addresses';
  const detail = base + '/:id';
  async function context(request: FastifyRequest) {
    if (scope === 'checkout')
      return checkoutRequestContext(database, config, request, resolveShopper);
    const shopper = await resolveShopper(request, true);
    if (!shopper?.sessionKeyHash)
      throw new CheckoutRequestError('SESSION_EXPIRED', 401, 'Sign in to access saved addresses.');
    if (
      request.headers['x-shopper-partition'] !== shopperPartition(config.betterAuthSecret, shopper)
    )
      throw new CheckoutRequestError('OWNER_CHANGED', 409, 'Restore your current shopper session.');
    return {
      owner: { ...shopper, kind: 'ACCOUNT' as const, sessionKeyHash: shopper.sessionKeyHash },
    };
  }
  app.get(
    base,
    {
      schema: { querystring: Type.Object({ offset }, { additionalProperties: false }) },
      preValidation: async (request) => {
        if (Object.keys(request.query as object).some((key) => key !== 'offset'))
          throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Unknown address field.');
      },
    },
    async (request) => {
      const { owner } = await context(request);
      return {
        data: await listShopperAddresses(
          database.db,
          owner,
          Number((request.query as { offset?: string }).offset ?? '0'),
        ),
      };
    },
  );
  if (scope === 'account') {
    app.get(detail, { schema: { params } }, async (request) => {
      const { owner } = await context(request);
      return {
        data: await getShopperAddress(database.db, owner, (request.params as { id: string }).id),
      };
    });
  }
  const addressWrite = async (
    request: FastifyRequest,
    kind: 'CREATE' | 'UPDATE' | 'REMOVE' | 'DEFAULT',
  ) => {
    const { owner } = await context(request);
    const body = request.body as { address: ShopperAddressInput; revision: string };
    const id = (request.params as { id?: string }).id;
    try {
      return {
        data: await mutateShopperAddress(
          database.db,
          owner,
          kind === 'CREATE'
            ? { kind, address: body.address }
            : kind === 'UPDATE'
              ? { kind, id: id!, revision: body.revision, address: body.address }
              : { kind, id: id!, revision: body.revision },
          intentKey(request),
        ),
      };
    } catch (error) {
      if (error instanceof CustomerDomainError)
        throw new CheckoutRequestError(
          error.code,
          error.code === 'NOT_FOUND' ? 404 : 422,
          error.code === 'NOT_FOUND'
            ? 'Saved address was not found.'
            : 'Check the saved address details.',
        );
      throw error;
    }
  };
  app.post(
    base,
    {
      bodyLimit: 8192,
      preValidation: async (request) => strict(request, ['address'], 'address'),
      schema: { body: Type.Object({ address }, { additionalProperties: false }) },
    },
    async (request, reply) => reply.code(201).send(await addressWrite(request, 'CREATE')),
  );
  app.put(
    detail,
    {
      bodyLimit: 8192,
      preValidation: async (request) => strict(request, ['revision', 'address'], 'address'),
      schema: { params, body: Type.Object({ revision, address }, { additionalProperties: false }) },
    },
    (request) => addressWrite(request, 'UPDATE'),
  );
  app.delete(
    detail,
    {
      bodyLimit: 1024,
      preValidation: async (request) => strict(request, ['revision']),
      schema: { params, body: Type.Object({ revision }, { additionalProperties: false }) },
    },
    (request) => addressWrite(request, 'REMOVE'),
  );
  app.put(
    detail + '/default',
    {
      bodyLimit: 1024,
      preValidation: async (request) => strict(request, ['revision']),
      schema: { params, body: Type.Object({ revision }, { additionalProperties: false }) },
    },
    (request) => addressWrite(request, 'DEFAULT'),
  );
}
