import { money, parseMoney } from '../cart/value.js';
import type { Evaluation } from './final-terms.js';

export type CheckoutTaxRule =
  | { mode: 'INCLUDED' | 'NOT_CHARGED'; approvalReference: string }
  | {
      mode: 'ADDITIONAL';
      approvalReference: string;
      basisPoints: number;
      base: 'NET_MERCHANDISE' | 'NET_MERCHANDISE_AND_DELIVERY';
    };

/** Apply the explicit approved flat tax rule at stored money precision. */
export function approvedCheckoutTax(facts: Evaluation['facts'], rule: CheckoutTaxRule) {
  if (rule.mode !== 'ADDITIONAL') return '0.0000';
  const base = parseMoney(
    rule.base === 'NET_MERCHANDISE_AND_DELIVERY' ? facts.evaluatedTotal : facts.merchandiseSubtotal,
  );
  const taxable = rule.base === 'NET_MERCHANDISE' ? base - parseMoney(facts.discountTotal) : base;
  return money((taxable * BigInt(rule.basisPoints) + 5000n) / 10000n);
}
