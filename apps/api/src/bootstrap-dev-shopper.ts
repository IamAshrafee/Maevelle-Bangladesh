import { parseArgs } from 'node:util';
import { loadConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { resolveOrEnrollShopper } from '@maevelle/database/shopper';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { createShopperAuth } from './auth/shopper-auth.js';

/**
 * STRICTLY LOCAL DEVELOPMENT CLI ONLY.
 *
 * This file is NEVER imported by the API server, Worker, Admin, or Storefront.
 * Production email verification, sign-up gates, and shopper-realm isolation remain
 * completely untouched. Refuses to run against non-local hosts or NODE_ENV=production.
 */
function assertLocalDev(hostname: string, label: string): void {
  if (!['localhost', '127.0.0.1'].includes(hostname)) {
    throw new Error(`REFUSED: ${label} host "${hostname}" is not localhost/127.0.0.1.`);
  }
}

if (process.env.NODE_ENV === 'production') {
  throw new Error('REFUSED: bootstrap-dev-shopper cannot run when NODE_ENV=production.');
}

const config = loadConfig();
if (config.nodeEnv === 'production') {
  throw new Error('REFUSED: bootstrap-dev-shopper cannot run when config.nodeEnv=production.');
}
assertLocalDev(new URL(config.databaseUrl).hostname, 'DATABASE_URL');
assertLocalDev(new URL(config.storefrontBaseUrl).hostname, 'STOREFRONT_BASE_URL');

const { values } = parseArgs({
  options: {
    email: { type: 'string', default: 'shopper@maevelle.local' },
    password: { type: 'string', default: 'MaevelleDev1234!' },
    name: { type: 'string', default: 'Nadia Test Shopper' },
  },
  strict: true,
});

const email = values.email.trim().toLowerCase();
const password = values.password;
const name = values.name.trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error('Provide a valid --email address.');
}
if (password.length < 12 || password.length > 128) {
  throw new Error('Provide a --password between 12 and 128 characters.');
}
if (!name || name.length > 120) {
  throw new Error('Provide a --name between 1 and 120 characters.');
}

const database = createDatabase({
  connectionString: config.databaseUrl,
  maxConnections: 2,
});

try {
  const storefront = await resolveStorefrontContext(
    database.db,
    config.storefrontOrganizationCode,
  );
  if (!storefront) {
    throw new Error(`Storefront organization "${config.storefrontOrganizationCode}" not found.`);
  }

  const existing = await sql<{ id: string; email_verified: boolean; status: string }>`
    select id::text, email_verified, status
    from iam.shopper_login_users
    where email_normalized = ${email}
  `.execute(database.db);

  let userId = existing.rows[0]?.id;

  if (!userId) {
    const auth = createShopperAuth(config, database, async () => {
      /* Local dev CLI marks the account verified directly below; no email sent. */
    });
    const created = await auth.api.signUpEmail({
      body: { email, password, name },
    });
    userId = created.user?.id;
    if (!userId) throw new Error('Shopper creation did not return a user id.');
    console.log('Created local SHOPPER account.');
  } else {
    console.log('Local SHOPPER account already exists; ensuring verified status and enrollment.');
  }

  await sql`
    update iam.shopper_login_users
    set email_verified = true,
      shopper_verified_at = coalesce(shopper_verified_at, now()),
      status = 'ACTIVE',
      updated_at = now()
    where id = ${userId}::uuid
      and shopper_organization_id = ${storefront.organizationId}::uuid
  `.execute(database.db);

  const principal = await resolveOrEnrollShopper(
    database.db,
    storefront.organizationId,
    userId,
  );
  if (!principal) {
    throw new Error('Could not enroll local shopper into customers.customer_accounts.');
  }

  console.log('');
  console.log('Ready to sign in locally at: ' + new URL('/account', config.storefrontBaseUrl).href);
  console.log('  Email:    ' + email);
  if (!existing.rows[0]) {
    console.log('  Password: ' + password);
  }
  console.log('  Name:     ' + name);
  console.log('  Org:      ' + config.storefrontOrganizationCode);
  console.log('');
} finally {
  await database.close();
}
