import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase } from './index.js';
import { listTeamLocations } from './iam-memberships.js';
import { createOrganization } from './platform.js';
import { configureSteadfastAccount, getActiveSteadfastCredentials } from './steadfast.js';
import { createLocation } from './warehouse.js';

const database = createDatabase({ connectionString: process.env.TEST_DATABASE_URL! });
afterAll(async () => database.close());

describe('operational queries against the current schema', () => {
  it('reads team locations and the active courier credentials within their organization', async () => {
    const organization = await createOrganization(database.db, {
      code: `query-${crypto.randomUUID().slice(0, 10)}`,
      displayName: 'Query regression',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const actorId = crypto.randomUUID();
    const key = { id: 'test-key', value: Buffer.alloc(32, 7) };
    const location = await createLocation(database.db, {
      organizationId: organization.id,
      actorId,
      code: 'MAIN',
      name: 'Main',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    expect(await listTeamLocations(database.db, organization.id)).toContainEqual(
      expect.objectContaining({ id: location.id, type: 'WAREHOUSE' }),
    );
    expect(await getActiveSteadfastCredentials(database.db, organization.id, key)).toBeNull();
    const configured = await configureSteadfastAccount(database.db, key, {
      organizationId: organization.id,
      actorId,
      environment: 'PRODUCTION',
      credentials: { apiKey: 'test-api', secretKey: 'test-secret' },
    });
    expect(await getActiveSteadfastCredentials(database.db, organization.id, key)).toMatchObject({
      accountId: configured.accountId,
      config: { environment: 'PRODUCTION' },
      credentials: { apiKey: 'test-api', secretKey: 'test-secret' },
    });
    expect(
      await getActiveSteadfastCredentials(database.db, organization.id, { ...key, id: 'other' }),
    ).toBeNull();
    expect(await getActiveSteadfastCredentials(database.db, crypto.randomUUID(), key)).toBeNull();
  });
});
