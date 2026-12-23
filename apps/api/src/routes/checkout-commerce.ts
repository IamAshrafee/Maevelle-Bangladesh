import { Type } from 'typebox';
import { Check } from 'typebox/value';
import type { RuntimeConfig } from '@maevelle/config';
import type {
  CheckoutPaymentMethodStatusDto,
  CheckoutPlacementMethod,
  MfsAccountType,
  MfsResolvedTransferAction,
} from '@maevelle/contracts';
import type { DatabaseClient } from '@maevelle/database';
import {
  approvedCheckoutTax,
  CheckoutError,
  checkoutPaymentConfiguration,
  deliveryRuleAllowsPaymentMethod,
  deliveryServiceability,
  resolveLatestApprovedWalletSelection,
  type CheckoutCollectionAuthorization,
  type PlacementPolicy,
} from '@maevelle/database/checkout';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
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
  readonly accountType?: MfsAccountType;
  readonly transferAction?: MfsResolvedTransferAction;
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

const allMethods: readonly CheckoutPlacementMethod[] = ['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL'];

const disabled: CheckoutCommerce = {
  placementPolicy: null,
  collection: false,
  reviewEnabled: () => false,
  methods: () => [],
  readyMethods: async () => [],
};

/**
 * Operator-supplied global policy (tax/rounding/validity).
 * When bKash/nagad are NOT explicitly pinned in CHECKOUT_PURCHASE_POLICY,
 * wallets, deadlines, and per-delivery-rule allowed payment methods are
 * resolved dynamically from PostgreSQL so solo operators never have to edit
 * env JSON or restart the API to add or rotate numbers.
 */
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
  const hasPinnedWallets = Boolean(policy.bKash || policy.nagad);

  const configuredPinned: CheckoutPlacementMethod[] = [];
  if (policy.codApprovalReference) configuredPinned.push('COD');
  if (policy.bKash) configuredPinned.push('BKASH_MANUAL');
  if (policy.nagad) configuredPinned.push('NAGAD_MANUAL');
  const pinnedMethods = configuredPinned.filter((candidate) =>
    policy.deliveryRules.some((rule) => rule.methods.includes(candidate)),
  );
  if (hasPinnedWallets && !pinnedMethods.length) return disabled;

  const candidateMethods: readonly CheckoutPlacementMethod[] = hasPinnedWallets
    ? pinnedMethods
    : allMethods;

  function pinnedSelectionFor(m: CheckoutPlacementMethod) {
    if (m === 'COD')
      return policy.codApprovalReference
        ? { method: m, approvalReference: policy.codApprovalReference }
        : null;
    const pinned = wallets[m];
    return pinned ? { ...pinned, method: m } : null;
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
      candidateMethods.map(async (m) => {
        const deliveryAreas: (keyof typeof checkoutDeliveryAreas)[] = [];
        for (const { area, tariff } of areas) {
          if (!tariff) continue;
          if (hasPinnedWallets) {
            const matched = policy.deliveryRules.some(
              (rule) =>
                rule.methods.includes(m) &&
                rule.id === tariff.ruleId &&
                rule.revision === tariff.revision,
            );
            if (matched) deliveryAreas.push(area);
          } else {
            const allowed = await deliveryRuleAllowsPaymentMethod(
              db,
              organizationId,
              tariff.ruleId,
              m,
            );
            if (allowed) deliveryAreas.push(area);
          }
        }
        if (!deliveryAreas.length) return null;

        const selection = hasPinnedWallets
          ? pinnedSelectionFor(m)
          : m === 'COD'
            ? { method: 'COD' as const, approvalReference: policy.codApprovalReference ?? 'DB_RULE' }
            : await resolveLatestApprovedWalletSelection(db, organizationId, m);
        if (!selection) return null;

        try {
          const configuration = await checkoutPaymentConfiguration(db, organizationId, selection, {
            allowDisabled,
          });
          const receivingNumber = configuration.destination?.instructions.accountNumber;
          const accountType = configuration.destination?.instructions.accountType as
            | MfsAccountType
            | undefined;
          const transferAction = configuration.destination?.instructions.transferAction as
            | MfsResolvedTransferAction
            | undefined;
          return [
            m,
            {
              paymentWindowMinutes: configuration.operatingPolicy?.submission_minutes ?? null,
              deliveryAreas,
              ...(accountType ? { accountType } : {}),
              ...(transferAction ? { transferAction } : {}),
              ...(receivingNumber && configuration.operatingPolicy
                ? {
                    wallet: {
                      receivingNumberEnding: receivingNumber.slice(-4),
                      ...(accountType ? { accountType } : {}),
                      ...(transferAction ? { transferAction } : {}),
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
    methods: (organizationId) =>
      active(organizationId, Date.now()) ? candidateMethods.slice() : [],
    readyMethods: async (db, organizationId) =>
      (await eligibleMethods(db, organizationId, false)).map(([m]) => m),
    methodConfigurations: async (db, organizationId) =>
      new Map(await eligibleMethods(db, organizationId, true)),
    placementPolicy: async (tx, { organizationId, method: chosenMethod, evaluation }) => {
      if (!active(organizationId, Date.parse(evaluation.at)))
        throw new CheckoutError('POLICY_BLOCKED', 'Final Checkout approval is unavailable.');

      if (hasPinnedWallets) {
        const delivery = policy.deliveryRules.find(
          (rule) =>
            rule.id === evaluation.tariff.ruleId &&
            rule.revision === evaluation.tariff.revision &&
            rule.methods.includes(chosenMethod),
        );
        const selection = pinnedSelectionFor(chosenMethod);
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
      }

      // Dynamic solo-ops mode: check DB delivery rule + latest APPROVED wallet/deadlines.
      const allowedByRule = await deliveryRuleAllowsPaymentMethod(
        tx,
        organizationId,
        evaluation.tariff.ruleId,
        chosenMethod,
      );
      if (!allowedByRule) {
        throw new CheckoutError(
          'PAYMENT_METHOD_UNAVAILABLE',
          'This payment method is not enabled for the selected delivery area.',
        );
      }

      const selection =
        chosenMethod === 'COD'
          ? { method: 'COD' as const }
          : await resolveLatestApprovedWalletSelection(tx, organizationId, chosenMethod);
      if (!selection) {
        throw new CheckoutError(
          'PAYMENT_METHOD_UNAVAILABLE',
          'No approved receiving wallet or deadline policy is active for this payment method.',
        );
      }

      return {
        revision: policy.version,
        taxTreatment: policy.tax.mode,
        tax: approvedCheckoutTax(evaluation.facts, policy.tax),
        paymentFees: '0.0000',
        rounding: 'WHOLE_BDT_V1',
        approvalReferences: {
          tax: policy.tax.approvalReference,
          delivery: `DB_RULE:${evaluation.tariff.ruleId}:v${evaluation.tariff.revision}`,
          method:
            selection.method === 'COD'
              ? (policy.codApprovalReference ?? 'DB_ACTIVE_METHOD')
              : `DB_WALLET:${selection.destinationId}:v${selection.destinationRevision}`,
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
    collection: hasPinnedWallets
      ? (binding) => {
          const pinned = wallets[binding.method];
          return (
            active(binding.organizationId, Date.now()) &&
            pinnedMethods.includes(binding.method) &&
            !!pinned &&
            pinned.destinationId === binding.destinationId &&
            pinned.destinationRevision === binding.destinationRevision &&
            pinned.operatingPolicyId === binding.operatingPolicyId
          );
        }
      : 'DYNAMIC',
  };
}
