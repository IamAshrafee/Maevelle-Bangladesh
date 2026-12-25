'use client';

import type { CheckoutQuoteFactsDto } from '@maevelle/contracts';
import { MotionCollapse, RollingNumber } from '@/components/motion/storefront-motion';
import { formatExactMoney } from '@/lib/format/exact-money';

export function QuoteBreakdown({
  facts,
  hideTotalNote = false,
}: {
  facts: CheckoutQuoteFactsDto;
  hideTotalNote?: boolean;
}) {
  const amount = (v: string) => formatExactMoney(v, facts.currency);
  const hasDiscount = facts.discountTotal !== '0.0000';
  return (
    <div className="space-y-3.5 border-t border-border-subtle pt-4">
      <dl className="text-body-sm">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 pb-2">
          <dt className="text-on-surface-variant">Subtotal</dt>
          <dd className="min-w-[8ch] text-right font-medium tabular-nums text-on-surface">
            <RollingNumber
              align="right"
              minWidthClassName="min-w-[8ch]"
              numericValue={Number(facts.merchandiseSubtotal)}
              value={amount(facts.merchandiseSubtotal)}
            />
          </dd>
        </div>
        <MotionCollapse innerClassName="pb-2" open={hasDiscount}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3">
            <dt className="text-on-surface-variant">Discount</dt>
            <dd className="min-w-[8ch] text-right font-medium tabular-nums text-primary">
              <RollingNumber
                align="right"
                minWidthClassName="min-w-[8ch]"
                numericValue={Number(facts.discountTotal)}
                value={`−${amount(facts.discountTotal)}`}
              />
            </dd>
          </div>
        </MotionCollapse>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3">
          <dt className="text-on-surface-variant">Delivery</dt>
          <dd className="min-w-[8ch] text-right font-medium tabular-nums text-on-surface">
            <RollingNumber
              align="right"
              minWidthClassName="min-w-[8ch]"
              numericValue={Number(facts.shipping)}
              value={amount(facts.shipping)}
            />
          </dd>
        </div>
      </dl>
      <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3.5">
        <div>
          <p className="text-body-md font-semibold text-on-surface">Total</p>
          {!hideTotalNote && (
            <p className="text-caption text-on-surface-variant">Taxes included where applicable</p>
          )}
        </div>
        <p className="min-w-[8ch] text-right text-price-lg font-semibold tabular-nums text-on-surface">
          <RollingNumber
            align="right"
            minWidthClassName="min-w-[8ch]"
            numericValue={Number(facts.evaluatedTotal)}
            value={amount(facts.evaluatedTotal)}
          />
        </p>
      </div>
    </div>
  );
}
