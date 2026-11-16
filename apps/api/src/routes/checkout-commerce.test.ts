import { expect, it } from 'vitest';
import type { RuntimeConfig } from '@maevelle/config';
import type { PlacementPolicy } from '@maevelle/database/checkout';
import { checkoutCommerce } from './checkout-commerce.js';

it('accepts only scoped and time-bound approval and pins wallet collection to the approved revision', async () => {
  const organizationId = crypto.randomUUID();
  const ruleId = crypto.randomUUID();
  const destinationId = crypto.randomUUID();
  const operatingPolicyId = crypto.randomUUID();
  const now = Date.now();
  const at = (delta: number) => new Date(now + delta).toISOString();
  const policy = {
    organizationId,
    storefrontOrganizationCode: 'fixture-store',
    version: 'test-v1',
    effectiveFrom: at(-60_000),
    expiresAt: at(60_000),
    approval: {
      scope: 'BUSINESS',
      reference: 'parser fixture only',
      approvedBy: 'fixture-owner',
      approvedAt: at(-120_000),
    },
    invoiceTreatmentReference: 'fixture-invoice',
    rounding: 'HALF_UP',
    tax: {
      mode: 'ADDITIONAL',
      approvalReference: 'fixture-tax',
      basisPoints: 500,
      base: 'NET_MERCHANDISE',
    },
    deliveryRules: [
      {
        id: ruleId,
        revision: '3',
        approvalReference: 'fixture-delivery',
        methods: ['COD', 'BKASH_MANUAL'],
      },
    ],
    codApprovalReference: 'fixture-cod',
    bKash: {
      approvalReference: 'fixture-wallet',
      destinationId,
      destinationRevision: '2',
      operatingPolicyId,
    },
  };
  function resolve(value: unknown) {
    return checkoutCommerce({
      storefrontOrganizationCode: policy.storefrontOrganizationCode,
      checkoutPurchasePolicy: JSON.stringify(value),
    } as RuntimeConfig);
  }
  expect(
    resolve({ ...policy, approval: { ...policy.approval, scope: 'SYNTHETIC' } }).placementPolicy,
  ).toBeNull();
  expect(resolve({ ...policy, storefrontOrganizationCode: 'other' }).reviewEnabled()).toBe(false);
  expect(resolve({ ...policy, expiresAt: at(-1000) }).methods(organizationId)).toEqual([]);
  const commerce = resolve(policy);
  expect(commerce.methods(organizationId)).toEqual(['COD', 'BKASH_MANUAL']);
  expect(commerce.methods(crypto.randomUUID())).toEqual([]);
  const evaluation = {
    at: at(0),
    tariff: { ruleId, revision: '3' },
    facts: {
      merchandiseSubtotal: '100.0000',
      discountTotal: '5.0000',
      evaluatedTotal: '105.0000',
    },
  } as Parameters<PlacementPolicy>[1]['evaluation'];
  const tx = {} as Parameters<PlacementPolicy>[0];
  const selection = { organizationId, method: 'COD' as const, evaluation };
  await expect(commerce.placementPolicy!(tx, selection)).resolves.toMatchObject({
    tax: '4.7500',
    paymentFees: '0.0000',
    payment: { method: 'COD' },
    wholeTakaPolicy: { mode: 'HALF_UP' },
  });
  await expect(
    commerce.placementPolicy!(tx, {
      ...selection,
      evaluation: { ...evaluation, tariff: { ...evaluation.tariff, revision: '4' } },
    }),
  ).rejects.toMatchObject({ code: 'PAYMENT_METHOD_UNAVAILABLE' });

  const authorize = commerce.collection;
  if (typeof authorize !== 'function') throw new Error('Expected wallet authorization.');
  const binding = {
    organizationId,
    method: 'BKASH_MANUAL' as const,
    destinationId,
    destinationRevision: '2',
    operatingPolicyId,
  };
  expect(authorize(binding)).toBe(true);
  expect(authorize({ ...binding, destinationRevision: '3' })).toBe(false);
  expect(authorize({ ...binding, method: 'NAGAD_MANUAL' })).toBe(false);
});
