import { beforeAll, afterAll, it, expect } from 'vitest';
import Fastify from 'fastify';
import { sql } from '@maevelle/database';
import type { RuntimeConfig } from '@maevelle/config';
import {
  approvePaymentOperatingPolicy,
  changeReceivingDestination,
  createReceivingDestination,
  proposePaymentOperatingPolicy,
} from '@maevelle/database/payments';
import { isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { runMigrations } from '@maevelle/database/migrate';
import { manualPaymentFixture } from '@maevelle/database/testing/manual-payments';
import { registerPaymentRoutes } from './routes/payments.js';

let isolation: Awaited<ReturnType<typeof isolatedCartDatabase>>;
let f: Awaited<ReturnType<typeof manualPaymentFixture>>;
const app = Fastify();
const auth = {
  api: {
    getSession: async ({ headers }: { headers: Headers }) => {
      const id = headers.get('x-synthetic-user');
      return id ? { user: { id } } : null;
    },
  },
} as never;
beforeAll(async () => {
  isolation = await isolatedCartDatabase();
  await runMigrations(isolation.database.db);
  f = await manualPaymentFixture(isolation.database.db);
  registerPaymentRoutes(app, isolation.database, auth);
  await app.ready();
}, 30000);
afterAll(async () => {
  await app.close();
  await isolation?.close();
});
const headers = (id: string) => ({ 'x-synthetic-user': id, 'x-organization-id': f.organizationId });
it('denies destination viewing/editing to payment viewers and denies anonymous access', async () => {
  expect((await app.inject({ url: '/admin/payments/destinations' })).statusCode).toBe(403);
  expect(
    (await app.inject({ url: '/admin/payments/destinations', headers: headers(f.viewer) }))
      .statusCode,
  ).toBe(403);
  expect(
    (await app.inject({ url: '/admin/payments/checkout-methods', headers: headers(f.viewer) }))
      .statusCode,
  ).toBe(200);
});
it('protects the paged COD queue and validates page numbers', async () => {
  const url = '/admin/payments/cod-collections/queue';
  expect((await app.inject({ url, headers: headers(f.viewer) })).statusCode).toBe(403);
  expect((await app.inject({ url: `${url}?page=0`, headers: headers(f.owner) })).statusCode).toBe(
    400,
  );
  const page = await app.inject({ url: `${url}?page=2`, headers: headers(f.owner) });
  expect(page.statusCode, page.body).toBe(200);
  expect(page.json().data).toEqual({ items: [], page: 2, hasNext: false });
});
it('requires customer viewing access for CRM-scoped payment searches', async () => {
  const url = `/admin/payments?customerId=${crypto.randomUUID()}`;
  expect((await app.inject({ url, headers: headers(f.viewer) })).statusCode).toBe(403);
  const page = await app.inject({ url, headers: headers(f.owner) });
  expect(page.statusCode, page.body).toBe(200);
  expect(page.json().data.items).toEqual([]);
  expect(
    (await app.inject({ url: '/admin/refunds?refundId=invalid', headers: headers(f.owner) }))
      .statusCode,
  ).toBe(400);
});
it('keeps Checkout payment status private and rejects unapproved wallet activation', async () => {
  const path = '/admin/payments/checkout-methods';
  expect((await app.inject({ url: path })).statusCode).toBe(403);
  const r = await app.inject({ url: path, headers: headers(f.owner) });
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.json().data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        method: 'BKASH_MANUAL',
        available: false,
        reason: 'SETUP_REQUIRED',
      }),
    ]),
  );
  const activation = await app.inject({
    method: 'PUT',
    url: `${path}/BKASH_MANUAL`,
    headers: headers(f.owner),
    payload: { status: 'ACTIVE' },
  });
  expect(activation.statusCode).toBe(422);
  expect(activation.json().error.code).toBe('POLICY_BLOCKED');
  const edit = await app.inject({
    method: 'PUT',
    url: '/admin/payments/methods/BKASH_MANUAL',
    headers: headers(f.owner),
    payload: {
      name: 'Injected wallet',
      status: 'ACTIVE',
      displayOrder: 20,
      paymentWindowMinutes: 60,
      instructions: { accountNumber: '01800000000' },
    },
  });
  expect(edit.statusCode).toBe(422);
  expect(edit.json().error.code).toBe('POLICY_BLOCKED');
});
it('enables an approved bKash destination and stops offering it when delivery configuration changes', async () => {
  const { db } = isolation.database;
  const { organizationId, owner, reviewer, accountId } = f;
  const {
    rows: [store],
  } = await sql<{ code: string }>`select code from platform.organizations
    where id=${organizationId}`.execute(db);
  const {
    rows: [tariff],
  } = await sql<{ id: string; revision: string }>`
    update orders.delivery_pricing_rules set checkout_serviceability='SUPPORTED'
    where organization_id=${organizationId} and geography_node_id is null
    returning id,version::text revision`.execute(db);
  await sql`insert into delivery.delivery_methods(organization_id,code,name,method_type)
    values (${organizationId},'HOME_DELIVERY','Test delivery','HOME_DELIVERY')`.execute(db);
  const draft = await createReceivingDestination(db, {
    organizationId,
    actorId: owner,
    provider: 'BKASH',
    accountType: 'PERSONAL_RETAIL_ACCOUNT',
    receivingNumber: '01700000000',
    recipientName: 'Test store',
    transferAction: 'MERCHANT_PAYMENT',
    instructions: 'Synthetic transfer instructions',
    financialAccountId: accountId,
  });
  const destination = await changeReceivingDestination(db, {
    organizationId,
    actorId: reviewer,
    id: draft.id,
    expectedRevision: draft.revision,
    action: 'APPROVE',
    reason: 'Fixture review',
    providerEvidenceReference: 'Fixture evidence',
  });
  const proposal = await proposePaymentOperatingPolicy(db, {
    organizationId,
    actorId: owner,
    submissionMinutes: 60,
    reviewMinutes: 30,
  });
  const deadlines = await approvePaymentOperatingPolicy(db, {
    organizationId,
    actorId: reviewer,
    proposalId: proposal.id,
    approvalReference: 'Fixture evidence',
  });
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();
  const ref = 'Fixture only';
  const policy = {
    organizationId,
    storefrontOrganizationCode: store!.code,
    version: 'fixture-v1',
    effectiveFrom: at(-60_000),
    expiresAt: at(300_000),
    approval: { scope: 'BUSINESS', reference: ref, approvedBy: ref, approvedAt: at(-120_000) },
    invoiceTreatmentReference: ref,
    rounding: 'HALF_UP',
    tax: { mode: 'NOT_CHARGED', approvalReference: ref },
    deliveryRules: [{ ...tariff, approvalReference: ref, methods: ['BKASH_MANUAL'] }],
    bKash: {
      approvalReference: ref,
      destinationId: destination.id,
      destinationRevision: destination.revision,
      operatingPolicyId: deadlines.id,
    },
  };
  const configured = Fastify();
  registerPaymentRoutes(configured, isolation.database, auth, {
    storefrontOrganizationCode: store!.code,
    checkoutPurchasePolicy: JSON.stringify(policy),
  } as RuntimeConfig);
  const path = '/admin/payments/checkout-methods';
  const status = async () =>
    (await configured.inject({ url: path, headers: headers(owner) }))
      .json()
      .data.find((method: { method: string }) => method.method === 'BKASH_MANUAL');
  const change = (next: string, actor = owner) =>
    configured.inject({
      method: 'PUT',
      url: `${path}/BKASH_MANUAL`,
      headers: headers(actor),
      payload: { status: next },
    });
  try {
    expect((await change('DISABLED', f.viewer)).statusCode).toBe(403);
    expect((await change('DISABLED')).statusCode).toBe(204);
    expect(await status()).toMatchObject({
      available: false,
      canEnable: true,
      reason: 'METHOD_DISABLED',
    });
    expect((await change('ACTIVE')).statusCode).toBe(204);
    expect(await status()).toMatchObject({
      available: true,
      reason: null,
      deliveryAreas: ['nationwide'],
      wallet: { receivingNumberEnding: '0000', submissionMinutes: 60, reviewMinutes: 30 },
    });
    const viewerStatus = await configured.inject({ url: path, headers: headers(f.viewer) });
    expect(
      viewerStatus.json().data.find((row: { method: string }) => row.method === 'BKASH_MANUAL'),
    ).not.toHaveProperty('wallet');
    await sql`update orders.delivery_pricing_rules set version=version+1 where id=${tariff!.id}`.execute(
      db,
    );
    expect(await status()).toMatchObject({
      available: false,
      canEnable: false,
      reason: 'SETUP_REQUIRED',
    });
  } finally {
    await configured.close();
  }
});
it('requires independent receipt evidence at the API boundary and enforces live review permissions', async () => {
  const c = await f.order();
  expect(
    (
      await app.inject({
        method: 'POST',
        url: `/admin/payments/attempts/${c.attemptId}/verify`,
        headers: { ...headers(f.owner), 'idempotency-key': crypto.randomUUID() },
        payload: { confirmedAmount: '100' },
      })
    ).statusCode,
  ).toBe(400);
  const denied = await app.inject({
    method: 'POST',
    url: `/admin/payments/attempts/${c.attemptId}/verify`,
    headers: { ...headers(f.viewer), 'idempotency-key': crypto.randomUUID() },
    payload: { confirmedAmount: '100', evidence: c.evidence },
  });
  expect(denied.statusCode).toBe(403);
  const verified = await app.inject({
    method: 'POST',
    url: `/admin/payments/attempts/${c.attemptId}/verify`,
    headers: { ...headers(f.reviewer), 'idempotency-key': crypto.randomUUID() },
    payload: { confirmedAmount: '100', evidence: c.evidence },
  });
  expect(verified.statusCode).toBe(200);
  expect(verified.json().data.amount).toBe('100.0000');
  const detail = await app.inject({
    url: `/admin/payments/${verified.json().data.id}`,
    headers: headers(f.owner),
  });
  expect(detail.statusCode, detail.body).toBe(200);
  expect(detail.json().data.verifiedReceipt).toMatchObject({
    received: '100.0000',
    allocated: '100.0000',
    remainingUnallocated: '0.0000',
  });
});
it('blocks cross-tenant requests even with a valid local reviewer identity', async () => {
  const other = await manualPaymentFixture(isolation.database.db);
  const response = await app.inject({
    url: '/admin/payments/claims',
    headers: { ...headers(f.reviewer), 'x-organization-id': other.organizationId },
  });
  expect(response.statusCode).toBe(403);
});
it('provides authorized claim instructions and balances without creating financial side effects', async () => {
  const c = await f.order();
  const response = await app.inject({
    url: `/admin/payments/attempts/${c.attemptId}/workspace`,
    headers: headers(f.owner),
  });
  expect(response.statusCode).toBe(200);
  expect(response.json().data).toMatchObject({
    receivingNumber: '01700000000',
    receivingFinancialAccountId: null,
    expectedAmount: '100.0000',
    collected: '0.0000',
    outstanding: '100.0000',
    paymentId: null,
  });
  expect(
    (
      await app.inject({
        url: `/admin/payments/attempts/${c.attemptId}/workspace`,
        headers: headers(f.reviewer),
      })
    ).statusCode,
  ).toBe(403);
});
it('lists actual policy proposals and approvals without an ID-paste workflow', async () => {
  const proposal = await app.inject({
    method: 'POST',
    url: '/admin/payments/operating-policy-proposals',
    headers: headers(f.owner),
    payload: { submissionMinutes: 60, reviewMinutes: 30 },
  });
  expect(proposal.statusCode).toBe(201);
  const list = await app.inject({
    url: '/admin/payments/operating-policies?page=1',
    headers: headers(f.owner),
  });
  expect(list.json().data.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: proposal.json().data.id, createdBy: f.owner, policyId: null }),
    ]),
  );
  const approval = await app.inject({
    method: 'POST',
    url: '/admin/payments/operating-policies',
    headers: headers(f.reviewer),
    payload: {
      proposalId: proposal.json().data.id,
      approvalReference: 'Synthetic independent operational approval',
    },
  });
  expect(approval.statusCode).toBe(201);
});
