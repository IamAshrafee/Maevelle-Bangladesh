import { Type } from 'typebox';
import { Check } from 'typebox/value';
import type { RuntimeConfig } from '@maevelle/config';
import type { CheckoutPaymentMethodStatusDto, CheckoutPlacementMethod } from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  approvedCheckoutTax,
  CheckoutError,
  checkoutPaymentConfiguration,
  type CheckoutCollectionAuthorization,
  type PlacementPolicy,
} from '@maevelle/database/checkout';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { deliveryServiceability } from '@maevelle/database/checkout';
import { checkoutDeliveryAreas } from '@maevelle/contracts';

const reference = Type.String({ minLength: 1, maxLength: 160, pattern: '\\S' });
const uuid = Type.String({ format: 'uuid' });
const revision = Type.String({ pattern: '^[1-9][0-9]{0,17}$' });
const timestamp = Type.String({ format: 'date-time' });
const strict = { additionalProperties: false };
const wallet = Type.Object(
  {
    approvalReference: reference,
    destinationId: uuid,
    destinationRevision: revision,
    operatingPolicyId: uuid,
  },
  strict,
);
const method = Type.Union([
  Type.Literal('COD'),
  Type.Literal('BKASH_MANUAL'),
  Type.Literal('NAGAD_MANUAL'),
]);
const policySchema = Type.Object(
  {
    organizationId: uuid,
    storefrontOrganizationCode: reference,
    version: reference,
    effectiveFrom: timestamp,
    expiresAt: timestamp,
    approval: Type.Object(
      {
        scope: Type.Literal('BUSINESS'),
        reference,
        approvedBy: reference,
        approvedAt: timestamp,
      },
      strict,
    ),
    invoiceTreatmentReference: reference,
    rounding: Type.Union([Type.Literal('EXACT'), Type.Literal('HALF_UP')]),
    tax: Type.Union([
      Type.Object(
        {
          mode: Type.Union([Type.Literal('INCLUDED'), Type.Literal('NOT_CHARGED')]),
          approvalReference: reference,
        },
        strict,
      ),
      Type.Object(
        {
          mode: Type.Literal('ADDITIONAL'),
          approvalReference: reference,
          basisPoints: Type.Integer({ minimum: 1, maximum: 100000 }),
          base: Type.Union([
            Type.Literal('NET_MERCHANDISE'),
            Type.Literal('NET_MERCHANDISE_AND_DELIVERY'),
          ]),
        },
        strict,
      ),
    ]),
    deliveryRules: Type.Array(
      Type.Object(
        {
          id: uuid,
          revision,
          approvalReference: reference,
          methods: Type.Array(method, { minItems: 1, maxItems: 3 }),
        },
        strict,
      ),
      { minItems: 1, maxItems: 200 },
    ),
    codApprovalReference: Type.Optional(reference),
    bKash: Type.Optional(wallet),
    nagad: Type.Optional(wallet),
  },
  strict,
);

interface CheckoutMethodConfiguration {
  readonly paymentWindowMinutes: number | null;
  readonly deliveryAreas: readonly (keyof typeof checkoutDeliveryAreas)[];
  readonly wallet?: NonNullable<CheckoutPaymentMethodStatusDto['wallet']>;
}

export interface CheckoutCommerce {
  placementPolicy: PlacementPolicy | null;
  collection: CheckoutCollectionAuthorization;
  reviewEnabled(): boolean;
  methods(organizationId: string): CheckoutPlacementMethod[];
  readyMethods?(
    db: DatabaseClient['db'],
    organizationId: string,
  ): Promise<CheckoutPlacementMethod[]>;
  methodConfigurations?(
    db: DatabaseClient['db'],
    organizationId: string,
  ): Promise<ReadonlyMap<CheckoutPlacementMethod, CheckoutMethodConfiguration>>;
}

const disabled: CheckoutCommerce = {
  placementPolicy: null,
  collection: false,
  reviewEnabled: () => false,
  methods: () => [],
  readyMethods: async () => [],
};

/** Operator-supplied business approvals only. Browser inputs cannot supply policy. */
export function checkoutCommerce(config: RuntimeConfig): CheckoutCommerce {
  if (!config.checkoutPurchasePolicy) return disabled;
  let data: unknown;
  try {
    data = JSON.parse(config.checkoutPurchasePolicy);
  } catch {
    return disabled;
  }
  if (!Check(policySchema, data)) return disabled;
  const policy = data;
  if (policy.storefrontOrganizationCode !== config.storefrontOrganizationCode) return disabled;
  const starts = Date.parse(policy.effectiveFrom);
  const ends = Date.parse(policy.expiresAt);
  if (!(Date.parse(policy.approval.approvedAt) <= starts && starts < ends)) return disabled;

  function active(organizationId: string, at: number) {
    return policy.organizationId === organizationId && at >= starts && at < ends;
  }
  const wallets = { BKASH_MANUAL: policy.bKash, NAGAD_MANUAL: policy.nagad };
  const configured: CheckoutPlacementMethod[] = [];
  if (policy.codApprovalReference) configured.push('COD');
  if (policy.bKash) configured.push('BKASH_MANUAL');
  if (policy.nagad) configured.push('NAGAD_MANUAL');
  const methods = configured.filter((candidate) =>
    policy.deliveryRules.some((rule) => rule.methods.includes(candidate)),
  );
  if (!methods.length) return disabled;

  function selectionFor(method: CheckoutPlacementMethod) {
    if (method === 'COD')
      return policy.codApprovalReference
        ? { method, approvalReference: policy.codApprovalReference }
        : null;
    const wallet = wallets[method];
    return wallet ? { ...wallet, method } : null;
  }

  async function eligibleMethods(
    db: DatabaseClient['db'],
    organizationId: string,
    allowDisabled: boolean,
  ) {
    if (!active(organizationId, Date.now())) return [];
    const store = await resolveStorefrontContext(db, config.storefrontOrganizationCode);
    if (store?.organizationId !== organizationId || store.currency !== 'BDT') return [];
    const areaKeys = ['dhaka', 'nationwide'] as const;
    const areas = await Promise.all(
      areaKeys.map(async (area) => ({
        area,
        ...(await deliveryServiceability(db, {
          organizationId,
          currency: 'BDT',
          geographyNodeId: checkoutDeliveryAreas[area].id,
        })),
      })),
    );
    const checked = await Promise.all(
      methods.map(async (method) => {
        const deliveryAreas = areas
          .filter(
            ({ tariff }) =>
              tariff &&
              policy.deliveryRules.some(
                (rule) =>
                  rule.methods.includes(method) &&
                  rule.id === tariff.ruleId &&
                  rule.revision === tariff.revision,
              ),
          )
          .map(({ area }) => area);
        const selection = selectionFor(method);
        if (!selection || !deliveryAreas.length) return null;
        try {
          const configuration = await checkoutPaymentConfiguration(db, organizationId, selection, {
            allowDisabled,
          });
          const receivingNumber = configuration.destination?.instructions.accountNumber;
          return [
            method,
            {
              paymentWindowMinutes: configuration.operatingPolicy?.submission_minutes ?? null,
              deliveryAreas,
              ...(receivingNumber && configuration.operatingPolicy
                ? {
                    wallet: {
                      receivingNumberEnding: receivingNumber.slice(-4),
                      submissionMinutes: configuration.operatingPolicy.submission_minutes,
                      reviewMinutes: configuration.operatingPolicy.review_minutes,
                    },
                  }
                : {}),
            },
          ] as const;
        } catch (error) {
          if (error instanceof CheckoutError && error.code === 'PAYMENT_METHOD_UNAVAILABLE')
            return null;
          throw error;
        }
      }),
    );
    return checked.filter((entry) => entry !== null);
  }
  return {
    reviewEnabled: () => active(policy.organizationId, Date.now()),
    methods: (organizationId) => (active(organizationId, Date.now()) ? methods.slice() : []),
    readyMethods: async (db, organizationId) =>
      (await eligibleMethods(db, organizationId, false)).map(([method]) => method),
    methodConfigurations: async (db, organizationId) =>
      new Map(await eligibleMethods(db, organizationId, true)),
    placementPolicy: async (_tx, { organizationId, method, evaluation }) => {
      if (!active(organizationId, Date.parse(evaluation.at)))
        throw new CheckoutError('POLICY_BLOCKED', 'Final Checkout approval is unavailable.');
      const delivery = policy.deliveryRules.find(
        (rule) =>
          rule.id === evaluation.tariff.ruleId &&
          rule.revision === evaluation.tariff.revision &&
          rule.methods.includes(method),
      );
      const selection = selectionFor(method);
      if (!selection || !delivery)
        throw new CheckoutError(
          'PAYMENT_METHOD_UNAVAILABLE',
          'This method is unavailable for the approved delivery service.',
        );
      return {
        revision: policy.version,
        taxTreatment: policy.tax.mode,
        tax: approvedCheckoutTax(evaluation.facts, policy.tax),
        paymentFees: '0.0000',
        rounding: 'WHOLE_BDT_V1',
        approvalReferences: {
          tax: policy.tax.approvalReference,
          delivery: delivery.approvalReference,
          method: selection.approvalReference,
        },
        wholeTakaPolicy: {
          currency: 'BDT',
          unit: '1.0000',
          version: policy.version,
          mode: policy.rounding,
          boundary: 'AFTER_DISCOUNTS_SHIPPING_TAX_AND_FEES',
          negativeTreatment: 'SYMMETRIC',
          invoiceTreatmentReference: policy.invoiceTreatmentReference,
          approval: policy.approval,
        },
        payment: selection,
      };
    },
    collection: (binding) => {
      const wallet = wallets[binding.method];
      return (
        active(binding.organizationId, Date.now()) &&
        methods.includes(binding.method) &&
        !!wallet &&
        wallet.destinationId === binding.destinationId &&
        wallet.destinationRevision === binding.destinationRevision &&
        wallet.operatingPolicyId === binding.operatingPolicyId
      );
    },
  };
}
