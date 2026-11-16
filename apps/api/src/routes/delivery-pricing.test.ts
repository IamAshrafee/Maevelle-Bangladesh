import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { sql } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization, createOwnerMembership } from '@maevelle/database/platform';
import { isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { registerOrderRoutes } from './orders.js';

it('accepts a null nationwide area and returns an actionable duplicate error', async () => {
  const fixture = await isolatedCartDatabase();
  const { db } = fixture.database;
  const app = Fastify();
  try {
    await runMigrations(db);
    const org = await createOrganization(db, {
      code: 'delivery-pricing-test',
      displayName: 'Delivery pricing test',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const { rows } = await sql<{ id: string }>`
      insert into iam.users (name,email,email_normalized,email_verified)
      values ('Test Owner','delivery-pricing@example.test','delivery-pricing@example.test',true)
      returning id`.execute(db);
    const ownerId = rows[0]!.id;
    await createOwnerMembership(db, org.id, ownerId, 'Test Owner');
    registerOrderRoutes(app, fixture.database, {
      api: { getSession: async () => ({ user: { id: ownerId } }) },
    } as unknown as Parameters<typeof registerOrderRoutes>[2]);

    const url = '/admin/orders/delivery-pricing-rules';
    const headers = { 'x-organization-id': org.id };
    const payload = {
      name: 'Nationwide rate',
      countryCode: 'BD',
      geographyNodeId: null,
      flatAmount: '100.00',
      currency: 'BDT',
      priority: 0,
      checkoutServiceability: 'SUPPORTED',
    };
    const duplicate = await app.inject({ method: 'POST', url, headers, payload });
    expect(duplicate.statusCode, duplicate.body).toBe(422);
    expect(duplicate.json().error.message).toContain('Edit the existing rule');
    const created = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { ...payload, priority: 5 },
    });
    expect(created.statusCode, created.body).toBe(201);
    const { id, version } = created.json().data;
    const updated = await app.inject({
      method: 'PATCH',
      url: `${url}/${id}`,
      headers,
      payload: { ...payload, priority: 5, flatAmount: '105.00', version, status: 'ACTIVE' },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    const malformed = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { ...payload, geographyNodeId: 'invalid' },
    });
    expect(malformed.statusCode, malformed.body).toBe(400);
  } finally {
    await app.close();
    await fixture.close();
  }
}, 30_000);
