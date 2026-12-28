import { registerCheckoutQuoteRoutes } from './checkout-quotes.js';
import { registerCheckoutPlacementRoutes } from './checkout-placement.js';
import { registerCheckoutDeliveryRoutes } from './checkout-delivery.js';
import { registerShopperAccountOverview } from './shopper-account-overview.js';
import { registerShopperAddressRoutes } from './shopper-addresses.js';
import { intentKey, strictBody } from './checkout-input.js';
import { CheckoutRequestError } from './checkout-errors.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import type {
  CreateCheckoutDraftDto,
  UpdateCheckoutDraftDto,
  AdoptCheckoutDraftDto,
  CheckoutAvailabilityDto,
  CheckoutSourceDto,
} from '@maevelle/contracts';
import {
  createCheckoutDraft,
  getCheckoutDraft,
  updateCheckoutDraft,
  adoptCheckoutDraft,
  createCheckoutGuestSession,
  revokeCheckoutGuestSession,
} from '@maevelle/database/checkout';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { isOperationalControlEnabled } from '@maevelle/database/platform';
import {
  singleCartCookieToken,
  type CartShopperResolver,
} from './cart-context.js';
import { hasShopperSessionCookie } from '../auth/shopper-partition.js';
import {
  checkoutRequestContext,
  checkoutGuestAuthority,
  checkoutGuestCookieName,
} from './checkout-context.js';
import { protectCheckoutRoutes } from './checkout-protection.js';
import { trafficMonitor } from '../security/traffic-monitor.js';
import { checkoutCommerce, type CheckoutCommerce } from './checkout-commerce.js';

const uuid = Type.String({ format: 'uuid' });
const revision = Type.String({ pattern: '^[1-9][0-9]{0,18}$', maxLength: 19 });
const source = Type.Union([
  Type.Object(
    { kind: Type.Literal('CART'), cartId: uuid, cartRevision: revision },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Literal('BUY_NOW'),
      variantId: uuid,
      quantity: Type.String({ pattern: '^[1-9][0-9]?$', maxLength: 2 }),
    },
    { additionalProperties: false },
  ),
]);
const params = Type.Object({ id: uuid }, { additionalProperties: false });
export function registerCheckoutRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  config: RuntimeConfig,
  resolveShopper: CartShopperResolver,
  testCommerce?: CheckoutCommerce,
) {
  const commerce =
    config.nodeEnv === 'test' && testCommerce ? testCommerce : checkoutCommerce(config);
  const draftsAllowed = () =>
    commerce.reviewEnabled() ||
    (config.nodeEnv === 'test' && config.checkoutDraftsEnabled === true);
  app.register(async (checkout) => {
    protectCheckoutRoutes(checkout, config, draftsAllowed, () => trafficMonitor(app)?.lockdown ?? false);
    registerCheckoutDeliveryRoutes(checkout, database, config, resolveShopper);
    registerShopperAddressRoutes(checkout, database, config, resolveShopper, 'checkout');
    registerShopperAddressRoutes(checkout, database, config, resolveShopper, 'account');
    registerShopperAccountOverview(
      checkout,
      database,
      config.betterAuthSecret,
      resolveShopper,
      commerce.collection,
    );
    registerCheckoutQuoteRoutes(checkout, database, config, resolveShopper);
    registerCheckoutPlacementRoutes(checkout, database, config, resolveShopper, commerce);
    checkout.get('/storefront/v1/checkout/availability', async () => {
      if (!commerce.reviewEnabled()) return { data: { methods: [], methodDetails: [] } };
      const store = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
      if (
        store?.currency !== 'BDT' ||
        !(await isOperationalControlEnabled(database.db, store.organizationId, 'checkout_enabled'))
      ) {
        return { data: { methods: [], methodDetails: [] } };
      }
      const methods = await (commerce.readyMethods?.(database.db, store.organizationId) ??
        commerce.methods(store.organizationId));
      const configs = await commerce.methodConfigurations?.(database.db, store.organizationId);
      const methodDetails = methods.map((method) => {
        const cfg = configs?.get(method);
        return {
          method,
          ...(cfg?.accountType ? { accountType: cfg.accountType } : {}),
          ...(cfg?.transferAction ? { transferAction: cfg.transferAction } : {}),
          ...(cfg?.paymentWindowMinutes !== undefined
            ? { paymentWindowMinutes: cfg.paymentWindowMinutes }
            : {}),
        };
      });
      const data: CheckoutAvailabilityDto = { methods, methodDetails };
      return { data };
    });
    checkout.post(
      '/storefront/v1/checkout/guest-sessions',
      {
        bodyLimit: 1024,
        preValidation: async (r) => strictBody(r, []),
        schema: { body: Type.Object({}, { additionalProperties: false }) },
      },
      async (request, reply) => {
        if (
          hasShopperSessionCookie(request.headers.cookie) ||
          (await resolveShopper(request, true))
        )
          throw new CheckoutRequestError(
            'OWNER_CHANGED',
            409,
            'Use your account Checkout authority.',
          );
        const context = await resolveStorefrontContext(
          database.db,
          config.storefrontOrganizationCode,
        );
        if (!context)
          throw new CheckoutRequestError(
            'UNAVAILABLE',
            503,
            'Checkout configuration is unavailable.',
          );
        const secure = config.nodeEnv === 'production';
        const guestSlotPattern = new RegExp(
          `^${secure ? '__Host-' : ''}maevelle_checkout_guest_[0-9a-f]{32}$`,
          'i',
        );
        const slots = (request.headers.cookie ?? '')
          .split(';')
          .map((p) => p.trim().split('=')[0] ?? '')
          .filter((name) => guestSlotPattern.test(name));
        if (slots.length >= 16)
          throw new CheckoutRequestError(
            'GUEST_CONTEXT_LIMIT',
            409,
            'Resolve existing Checkout sessions first.',
          );
        const result = await createCheckoutGuestSession(database.db, context);
        reply.header(
          'set-cookie',
          `${checkoutGuestCookieName(result.session.id, secure)}=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure ? '; Secure' : ''}`,
        );
        return reply.code(201).send({ data: result.session });
      },
    );
    // Bulk browser recovery for guest Checkout sessions (e.g., GUEST_CONTEXT_LIMIT).
    // Expires matching cookie slots locally without requiring a live session UUID or adopting authority.
    checkout.delete(
      '/storefront/v1/checkout/guest-sessions',
      {
        bodyLimit: 1024,
        preValidation: async (r) => strictBody(r, []),
        schema: { body: Type.Object({}, { additionalProperties: false }) },
      },
      async (request, reply) => {
        const secure = config.nodeEnv === 'production';
        const names = new Set<string>();
        for (const pair of (request.headers.cookie ?? '').split(';')) {
          const name = (pair.trim().split('=')[0] ?? '').trim();
          if (/^(?:__Host-)?maevelle_checkout_guest_[0-9a-f]{32}$/i.test(name)) {
            names.add(name);
          }
        }
        if (names.size) {
          const cookies = [...names].map(
            (name) =>
              `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${name.startsWith('__Host-') || secure ? '; Secure' : ''}`,
          );
          reply.header('set-cookie', cookies.length === 1 ? cookies[0]! : cookies);
        }
        return { data: { sessionForgotten: true, cleared: names.size } };
      },
    );
    checkout.delete(
      '/storefront/v1/checkout/guest-sessions/:id',
      {
        bodyLimit: 1024,
        preValidation: async (r) => strictBody(r, []),
        schema: { params, body: Type.Object({}, { additionalProperties: false }) },
      },
      async (request, reply) => {
        const { owner } = await checkoutRequestContext(database, config, request, resolveShopper);
        if (owner.kind !== 'GUEST' || owner.sessionId !== (request.params as { id: string }).id)
          throw new CheckoutRequestError('NOT_FOUND', 404, 'Guest session was not found.');
        await revokeCheckoutGuestSession(database.db, owner);
        reply.header(
          'set-cookie',
          `${checkoutGuestCookieName(owner.sessionId, config.nodeEnv === 'production')}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.nodeEnv === 'production' ? '; Secure' : ''}`,
        );
        return { data: { revoked: true } };
      },
    );
    const cartToken = (
      request: FastifyRequest,
      intent: CheckoutSourceDto | undefined,
      guest: boolean,
    ) => {
      if (!guest || intent?.kind !== 'CART') return undefined;
      // Extract only the explicit source cart slot so unrelated malformed or excess
      // cart cookies cannot break Checkout creation, edits, or idempotent replays.
      return singleCartCookieToken(
        request,
        intent.cartId,
        config.nodeEnv === 'production',
      );
    };
    checkout.post(
      '/storefront/v1/checkouts',
      {
        bodyLimit: 4096,
        preValidation: async (r) => strictBody(r, ['source']),
        schema: { body: Type.Object({ source }, { additionalProperties: false }) },
      },
      async (request, reply) => {
        const { owner, context } = await checkoutRequestContext(
          database,
          config,
          request,
          resolveShopper,
        );
        const input = request.body as CreateCheckoutDraftDto;
        const result = await createCheckoutDraft(
          database.db,
          context,
          owner,
          input,
          intentKey(request),
          cartToken(request, input.source, owner.kind === 'GUEST'),
        );
        return reply.code(201).send({ data: result });
      },
    );
    checkout.get('/storefront/v1/checkouts/:id', { schema: { params } }, async (request) => {
      const { owner } = await checkoutRequestContext(database, config, request, resolveShopper);
      const draft = await getCheckoutDraft(
        database.db,
        owner,
        (request.params as { id: string }).id,
      );
      if (!draftsAllowed() && draft.status !== 'COMMITTED')
        throw new CheckoutRequestError('CHECKOUT_DISABLED', 503, 'Checkout is unavailable.');
      return { data: draft };
    });
    checkout.patch(
      '/storefront/v1/checkouts/:id',
      {
        bodyLimit: 4096,
        preValidation: async (r) => strictBody(r, ['revision', 'source', 'action']),
        schema: {
          params,
          body: Type.Object(
            {
              revision,
              source: Type.Optional(source),
              action: Type.Optional(Type.Literal('ABANDON')),
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request) => {
        const { owner, context } = await checkoutRequestContext(
          database,
          config,
          request,
          resolveShopper,
        );
        const input = request.body as UpdateCheckoutDraftDto;
        return {
          data: await updateCheckoutDraft(
            database.db,
            context,
            owner,
            (request.params as { id: string }).id,
            input,
            intentKey(request),
            cartToken(request, input.source, owner.kind === 'GUEST'),
          ),
        };
      },
    );
    checkout.post(
      '/storefront/v1/checkouts/:id/adoptions',
      {
        bodyLimit: 1024,
        preValidation: async (r) => strictBody(r, ['revision']),
        schema: { params, body: Type.Object({ revision }, { additionalProperties: false }) },
      },
      async (request) => {
        const { owner, context } = await checkoutRequestContext(
          database,
          config,
          request,
          resolveShopper,
        );
        if (owner.kind !== 'ACCOUNT')
          throw new CheckoutRequestError(
            'SHOPPER_SESSION_REQUIRED',
            401,
            'Sign in before adopting a draft.',
          );
        let guest: ReturnType<typeof checkoutGuestAuthority> | null = null;
        try {
          guest = checkoutGuestAuthority(request, config, context.organizationId);
        } catch (error) {
          // Exact authenticated replay can succeed even after the guest cookie expired or was cleared.
          if (!(error instanceof CheckoutRequestError)) throw error;
        }
        return {
          data: await adoptCheckoutDraft(
            database.db,
            owner,
            guest,
            (request.params as { id: string }).id,
            (request.body as AdoptCheckoutDraftDto).revision,
            intentKey(request),
          ),
        };
      },
    );
  });
}
