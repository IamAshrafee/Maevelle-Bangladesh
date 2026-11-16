import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { parseConfig } from '../packages/config/dist/src/index.js';
import { checkoutDeliveryAreas } from '../packages/contracts/dist/src/index.js';
import { sql } from '../packages/database/dist/src/index.js';
import { runMigrations } from '../packages/database/dist/src/migrate.js';
import { createOwnerMembership } from '../packages/database/dist/src/platform.js';
import { configurePaymentMethod } from '../packages/database/dist/src/payments.js';
import {
  cartFixture,
  isolatedCartDatabase,
} from '../packages/database/dist/src/testing/cart-fixture.js';
import { buildApi } from '../apps/api/dist/src/app.js';
import { createAuth } from '../apps/api/dist/src/auth/auth.js';
import { createShopperAuth } from '../apps/api/dist/src/auth/shopper-auth.js';
import { fixturePassword, fixtureSigningSecret } from './fixtures/browser-credentials.mjs';

const storefront = 'http://127.0.0.1:3100';
const admin = 'http://127.0.0.1:3101';
const apiPort = 3102;
const shopperEmail = 'checkout-shopper@example.test';
const ownerEmail = 'checkout-owner@example.test';
const checkOnly = process.argv.includes('--check');
const target = new URL(process.env.TEST_DATABASE_URL ?? 'invalid:');
if (
  !['localhost', '127.0.0.1'].includes(target.hostname) ||
  target.port !== '5434' ||
  target.pathname !== '/maevelle_test' ||
  target.search ||
  target.hash
) {
  throw new Error('Use the local Compose PostgreSQL test database on loopback port 5434.');
}
target.hostname = '127.0.0.1';
process.env.TEST_DATABASE_URL = target.href;
const fixture = await isolatedCartDatabase();
const { database } = fixture;
const db = database.db;
let api;

try {
  await runMigrations(db);
  const store = await cartFixture(database);
  const product = (
    await sql`select handle from catalog.products where id=${store.productId}`.execute(db)
  ).rows[0];
  await configurePaymentMethod(db, {
    organizationId: store.organizationId,
    actorId: store.actorId,
    code: 'COD',
    name: 'Synthetic cash on delivery',
    status: 'ACTIVE',
    displayOrder: 1,
  });
  const area = checkoutDeliveryAreas.dhaka.id;
  await sql`insert into delivery.delivery_methods(organization_id,code,name,method_type)
    values(${store.organizationId},'HOME_DELIVERY','Fixture home delivery','HOME_DELIVERY')`.execute(
    db,
  );
  await sql`insert into orders.delivery_pricing_rules(organization_id,name,country_code,
      geography_node_id,flat_amount,currency_code,priority,checkout_serviceability)
    values(${store.organizationId},'Fixture Dhaka','BD',${area},60,'BDT',10,'SUPPORTED'),
      (${store.organizationId},'Fixture Nationwide','BD',null,100,'BDT',1,'SUPPORTED')`.execute(db);

  const config = parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: fixture.url,
    TEST_DATABASE_URL: fixture.url,
    BETTER_AUTH_SECRET: fixtureSigningSecret(),
    AUTH_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    BETTER_AUTH_URL: admin,
    AUTH_TRUSTED_ORIGINS: `${admin},${storefront}`,
    STOREFRONT_ORGANIZATION_CODE: store.code,
    STOREFRONT_BASE_URL: storefront,
    EMAIL_ENABLED: 'false',
    SMS_ENABLED: 'false',
  });
  const suppressFixtureEmail = async () => {};
  const auth = createAuth(config, database, true);
  const shopperAuth = createShopperAuth(config, database, suppressFixtureEmail);
  const signedOwner = await auth.api.signUpEmail({
    body: { email: ownerEmail, password: fixturePassword, name: 'Fixture Owner' },
  });
  await createOwnerMembership(db, store.organizationId, signedOwner.user.id, 'Fixture Owner');
  const shopper = await shopperAuth.api.signUpEmail({
    body: { email: shopperEmail, password: fixturePassword, name: 'Fixture Shopper' },
  });
  await sql`update iam.users set email_verified=true where id in
    (${signedOwner.user.id},${shopper.user.id})`.execute(db);

  api = buildApi({
    database,
    config,
    logger: false,
    shopperAuthEmailSender: suppressFixtureEmail,
    testCheckoutCommerce: {
      reviewEnabled: () => true,
      methods: (organizationId) => (organizationId === store.organizationId ? ['COD'] : []),
      collection: false,
      placementPolicy: async (_tx, { organizationId, method }) => {
        if (organizationId !== store.organizationId || method !== 'COD')
          throw new Error('This fixture supports its own synthetic COD only.');
        return {
          revision: 'manual-cod-fixture',
          taxTreatment: 'SYNTHETIC',
          tax: '0',
          paymentFees: '0',
          rounding: 'EXACT_BDT_2',
          payment: { method: 'COD' },
        };
      },
    },
  });

  if (checkOnly) {
    const available = await api.inject('/storefront/v1/checkout/availability');
    const detail = await api.inject(
      `/storefront/v1/products/${product.handle}?organizationId=${store.organizationId}&currency=BDT`,
    );
    if (available.statusCode !== 200 || available.json().data.methods.join() !== 'COD')
      throw new Error(`Fixture Checkout unavailable (${available.statusCode}).`);
    if (detail.statusCode !== 200)
      throw new Error(`Fixture product unavailable (${detail.statusCode}).`);
    let ownerCookie;
    for (const [path, origin, email] of [
      ['/shopper-auth/sign-in/email', storefront, shopperEmail],
      ['/auth/sign-in/email', admin, ownerEmail],
    ]) {
      const response = await api.inject({
        method: 'POST',
        url: path,
        headers: { origin },
        payload: { email, password: fixturePassword },
      });
      if (response.statusCode !== 200 || !response.headers['set-cookie'])
        throw new Error(`Fixture sign-in failed on ${path} (${response.statusCode}).`);
      if (email === ownerEmail)
        ownerCookie = response.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
    }
    const headers = { origin: storefront };
    async function send(method, url, payload, expected) {
      const result = await api.inject({
        method,
        url,
        headers: { ...headers, 'idempotency-key': randomUUID() },
        payload,
      });
      if (result.statusCode !== expected)
        throw new Error(`Fixture ${method} ${url} returned ${result.statusCode}.`);
      return result;
    }
    const session = await send('POST', '/storefront/v1/checkout/guest-sessions', {}, 201);
    headers.cookie = session.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
    headers['x-checkout-context'] = session.json().data.id;
    const root = '/storefront/v1/checkouts';
    const draft = (
      await send(
        'POST',
        root,
        {
          source: { kind: 'BUY_NOW', variantId: store.variantId, quantity: '1' },
        },
        201,
      )
    ).json().data;
    const path = `${root}/${draft.id}`;
    const delivery = (
      await send(
        'PUT',
        `${path}/delivery`,
        {
          revision: draft.revision,
          delivery: {
            recipientName: 'Fixture Shopper',
            mobile: '01700000000',
            geographyNodeId: area,
            addressLine1: '12 Fixture Road',
          },
        },
        200,
      )
    ).json().data;
    const quote = (
      await send('POST', `${path}/quotes`, { revision: delivery.revision }, 201)
    ).json().data;
    await send(
      'POST',
      `${path}/quotes/${quote.id}/acknowledgements`,
      {
        revision: quote.draftRevision,
        fingerprint: quote.fingerprint,
      },
      200,
    );
    const review = {
      revision: quote.draftRevision,
      quoteId: quote.id,
      quoteFingerprint: quote.fingerprint,
      method: 'COD',
    };
    const terms = (await send('POST', `${path}/final-terms`, review, 200)).json().data;
    const placement = await send(
      'POST',
      `${path}/placement`,
      {
        ...review,
        finalTermsFingerprint: terms.fingerprint,
      },
      200,
    );
    const { orderId } = placement.json().data.receipt;
    headers.cookie +=
      '; ' + placement.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
    const confirmation = await api.inject({ url: `${path}/placement`, headers });
    const order = await api.inject({
      url: `/admin/orders/${orderId}`,
      headers: { cookie: ownerCookie },
    });
    if (confirmation.statusCode !== 200 || order.statusCode !== 200 || terms.payable !== '160.0000')
      throw new Error(
        `Fixture confirmation or Admin check failed (${confirmation.statusCode}/${order.statusCode}).`,
      );
    console.log(
      'Synthetic product, shopper and Owner sign-ins, ৳160 COD, confirmation and Admin Order passed.',
    );
  } else {
    await api.listen({ host: '127.0.0.1', port: apiPort });
    console.log(`Fixture product  ${storefront}/products/${product.handle}`);
    console.log(`Admin orders     ${admin}/admin/orders`);
    console.log(`Shopper email    ${shopperEmail}`);
    console.log(`Admin email      ${ownerEmail}`);
    console.log(`Fixture password ${fixturePassword}`);
    console.log('Delivery area    Inside Dhaka City (60 BDT) or Nationwide (100 BDT)');
    console.log('Press Ctrl+C to stop the fixture and discard its disposable database.');
    const shutdown = new globalThis.AbortController();
    await Promise.race(
      ['SIGINT', 'SIGTERM'].map((signal) => once(process, signal, { signal: shutdown.signal })),
    );
    shutdown.abort();
  }
} finally {
  try {
    await api?.close();
  } finally {
    await fixture.close();
  }
}
