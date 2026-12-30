import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceUnitEconomics } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { decimal4Minor, decimal4Text } from '../types.js';

function roundToDecimal4Minor(raw: string): bigint {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole = '0', frac = ''] = unsigned.split('.');
  const frac4 = frac.slice(0, 4).padEnd(4, '0');
  const nextDigit = Number(frac[4] ?? '0');
  let minor = BigInt(whole) * 10_000n + BigInt(frac4);
  if (nextDigit >= 5) minor += 1n;
  return negative ? -minor : minor;
}

export interface RawUnitEconomicsData {
  readonly cogsRows: readonly { status: string; total_cost: string; currency_code: string }[];
  readonly adjustmentRows: readonly { amount: string; currency_code: string }[];
  readonly pendingCount: number;
  readonly chargeRows: readonly {
    id: string;
    delivery_number: string;
    charge_type: string;
    currency_code: string;
    amount: string;
    occurred_at: Date;
  }[];
}

export async function fetchOrderUnitEconomicsData(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
): Promise<RawUnitEconomicsData> {
  const [cogsRes, adjRes, pendingRes, chargesRes] = await Promise.all([
    sql<{ status: string; total_cost: string; currency_code: string }>`
      select oca.status, oca.total_cost::text, oca.currency_code
      from costing.outbound_cost_assignments oca
      join fulfillment.fulfillments f
        on f.organization_id = oca.organization_id and f.id = oca.fulfillment_id
      where f.organization_id = ${input.organizationId}
        and f.order_id = ${input.orderId}
        and f.status <> 'CANCELLED'
    `.execute(db),
    sql<{ amount: string; currency_code: string }>`
      select ca.amount::text, cr.currency_code
      from costing.cogs_adjustments ca
      join costing.cogs_recognitions cr
        on cr.organization_id = ca.organization_id and cr.id = ca.cogs_recognition_id
      join costing.outbound_cost_assignments oca
        on oca.organization_id = cr.organization_id and oca.id = cr.outbound_cost_assignment_id
      join fulfillment.fulfillments f
        on f.organization_id = oca.organization_id and f.id = oca.fulfillment_id
      where f.organization_id = ${input.organizationId}
        and f.order_id = ${input.orderId}
        and f.status <> 'CANCELLED'
    `.execute(db),
    sql<{ cnt: string }>`
      select count(*)::text as cnt
      from costing.pending_fulfillment_cost_facts p
      join fulfillment.fulfillment_lines fl
        on fl.organization_id = p.organization_id and fl.id = p.fulfillment_line_id
      join fulfillment.fulfillments f
        on f.organization_id = fl.organization_id and f.id = fl.fulfillment_id
      where p.organization_id = ${input.organizationId}
        and f.order_id = ${input.orderId}
        and f.status <> 'CANCELLED'
    `.execute(db),
    sql<{
      id: string;
      delivery_number: string;
      charge_type: string;
      currency_code: string;
      amount: string;
      occurred_at: Date;
    }>`
      select pc.id, d.delivery_number, pc.charge_type, pc.currency_code, pc.amount::text, pc.occurred_at
      from delivery.provider_charges pc
      join delivery.deliveries d
        on d.organization_id = pc.organization_id and d.id = pc.delivery_id
      where pc.organization_id = ${input.organizationId} and d.order_id = ${input.orderId}
      order by pc.occurred_at desc
    `.execute(db),
  ]);

  return {
    cogsRows: cogsRes.rows,
    adjustmentRows: adjRes.rows,
    pendingCount: Number(pendingRes.rows[0]?.cnt ?? 0),
    chargeRows: chargesRes.rows,
  };
}

export function computeOrderUnitEconomics(
  raw: RawUnitEconomicsData,
  input: {
    readonly currency: string;
    readonly merchandiseGross: string;
    readonly discountTotal: string;
    readonly merchandiseNet: string;
    readonly deliveryCharged: string;
    readonly paymentFees: string;
    readonly refundedTotal: string;
  },
): OrderWorkspaceUnitEconomics {
  const cogsMismatch =
    raw.cogsRows.some((r) => r.currency_code !== input.currency) ||
    raw.adjustmentRows.some((r) => r.currency_code !== input.currency);
  const chargeMismatch = raw.chargeRows.some((r) => r.currency_code !== input.currency);
  const currencyMismatch = cogsMismatch || chargeMismatch;

  const baseCogsMinor = cogsMismatch
    ? 0n
    : raw.cogsRows.reduce((sum, r) => sum + roundToDecimal4Minor(r.total_cost), 0n);
  const adjMinor = cogsMismatch
    ? 0n
    : raw.adjustmentRows.reduce((sum, r) => sum + roundToDecimal4Minor(r.amount), 0n);
  const totalCogsMinor = baseCogsMinor + adjMinor;

  const hasAnyCogs = raw.cogsRows.length > 0;
  const cogsAssignmentStatus: OrderWorkspaceUnitEconomics['cogsAssignmentStatus'] =
    !hasAnyCogs && raw.pendingCount === 0
      ? 'NONE'
      : !hasAnyCogs && raw.pendingCount > 0
        ? 'PENDING'
        : hasAnyCogs && raw.pendingCount > 0
          ? 'PARTIAL'
          : 'RECOGNIZED';

  const deliveryChargedMinor = decimal4Minor(input.deliveryCharged);
  const actualCourierMinor =
    raw.chargeRows.length > 0 && !chargeMismatch
      ? raw.chargeRows.reduce((sum, c) => sum + roundToDecimal4Minor(c.amount), 0n)
      : null;
  const deliveryVarianceMinor =
    actualCourierMinor !== null ? deliveryChargedMinor - actualCourierMinor : null;

  const revenueNetMinor =
    decimal4Minor(input.merchandiseNet) +
    deliveryChargedMinor +
    decimal4Minor(input.paymentFees) -
    decimal4Minor(input.refundedTotal);

  const canComputeProfit = hasAnyCogs && raw.pendingCount === 0 && !currencyMismatch;
  const grossProfitMinor = canComputeProfit
    ? revenueNetMinor - totalCogsMinor - (actualCourierMinor ?? 0n)
    : null;
  const grossMarginPercent =
    grossProfitMinor !== null && revenueNetMinor > 0n
      ? (Number((grossProfitMinor * 1000n) / revenueNetMinor) / 10).toFixed(1)
      : null;

  const formatSigned = (minor: bigint) =>
    minor < 0n ? `-${decimal4Text(-minor)}` : decimal4Text(minor);

  return {
    currency: input.currency,
    merchandiseGross: input.merchandiseGross,
    discountTotal: input.discountTotal,
    merchandiseNet: input.merchandiseNet,
    deliveryCharged: input.deliveryCharged,
    actualCourierCharge: actualCourierMinor !== null ? formatSigned(actualCourierMinor) : null,
    deliveryVariance: deliveryVarianceMinor !== null ? formatSigned(deliveryVarianceMinor) : null,
    paymentFees: input.paymentFees,
    refundedTotal: input.refundedTotal,
    recognizedCogs: formatSigned(totalCogsMinor),
    cogsAdjustments: formatSigned(adjMinor),
    currencyMismatch,
    hasPendingCogs: raw.pendingCount > 0,
    pendingCogsLineCount: raw.pendingCount,
    grossProfit: grossProfitMinor !== null ? formatSigned(grossProfitMinor) : null,
    grossMarginPercent,
    cogsAssignmentStatus,
    providerCharges: raw.chargeRows.map((c) => ({
      id: c.id,
      deliveryNumber: c.delivery_number,
      chargeType: c.charge_type,
      amount: c.amount,
      occurredAt: c.occurred_at.toISOString(),
    })),
  };
}
