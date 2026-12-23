import type { CheckoutQuoteFactsDto } from '@maevelle/contracts';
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
      <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-body-sm">
        <dt className="text-on-surface-variant">Subtotal</dt>
        <dd className="text-right font-medium tabular-nums text-on-surface">
          {amount(facts.merchandiseSubtotal)}
        </dd>
        {hasDiscount && (
          <>
            <dt className="text-on-surface-variant">Discount</dt>
            <dd className="text-right font-medium tabular-nums text-primary">
              −{amount(facts.discountTotal)}
            </dd>
          </>
        )}
        <dt className="text-on-surface-variant">Delivery</dt>
        <dd className="text-right font-medium tabular-nums text-on-surface">
          {amount(facts.shipping)}
        </dd>
      </dl>
      <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3.5">
        <div>
          <p className="text-body-md font-semibold text-on-surface">Total</p>
          {!hideTotalNote && (
            <p className="text-caption text-on-surface-variant">Taxes included where applicable</p>
          )}
        </div>
        <p className="text-price-lg font-semibold tabular-nums text-on-surface">
          {amount(facts.evaluatedTotal)}
        </p>
      </div>
    </div>
  );
}
