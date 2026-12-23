import type { CheckoutQuoteDto } from '@maevelle/contracts';
import { formatExactMoney } from '@/lib/format/exact-money';

const labels = {
  SOURCE: 'Your selection',
  DELIVERY: 'Delivery details',
  MERCHANDISE: 'Item details or prices',
  DISCOUNTS: 'Discounts',
  SHIPPING: 'Delivery charge',
  CONFIGURATION: 'Checkout settings',
};
export function QuoteComparison({
  current,
  previous,
}: {
  current: CheckoutQuoteDto;
  previous: CheckoutQuoteDto;
}) {
  if (current.previousQuoteId !== previous.id || current.draftId !== previous.draftId) return null;
  const sameCurrency = current.facts.currency === previous.facts.currency;
  return (
    <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-container-lowest p-4">
      <h3 className="text-body-sm font-semibold text-on-surface">What changed</h3>
      <p className="text-caption text-on-surface-variant">
        Your total updated based on the latest details.
      </p>
      {current.changes.length > 0 && (
        <p className="text-caption text-on-surface-variant">
          Updated: {current.changes.map((c) => labels[c]).join(' · ')}
        </p>
      )}
      {sameCurrency && (
        <dl className="space-y-2 text-body-sm">
          {(['merchandiseSubtotal', 'discountTotal', 'shipping', 'evaluatedTotal'] as const)
            .filter((k) => previous.facts[k] !== current.facts[k])
            .map((key) => (
              <div className="flex flex-wrap items-baseline justify-between gap-2" key={key}>
                <dt className="text-on-surface-variant">
                  {
                    {
                      merchandiseSubtotal: 'Subtotal',
                      discountTotal: 'Discount',
                      shipping: 'Delivery',
                      evaluatedTotal: 'Total',
                    }[key]
                  }
                </dt>
                <dd className="flex items-center gap-1.5 text-caption tabular-nums">
                  <span className="text-on-surface-variant line-through">
                    {formatExactMoney(previous.facts[key], previous.facts.currency)}
                  </span>
                  <span aria-hidden="true" className="text-on-surface-variant">
                    →
                  </span>
                  <span className="font-semibold text-on-surface">
                    {formatExactMoney(current.facts[key], current.facts.currency)}
                  </span>
                </dd>
              </div>
            ))}
        </dl>
      )}
      <ul className="space-y-1.5 text-caption text-on-surface-variant">
        {current.facts.lines.map((line) => {
          const old = previous.facts.lines.find((p) => p.variantId === line.variantId);
          if (
            old &&
            old.quantity === line.quantity &&
            old.unitPrice === line.unitPrice &&
            old.net === line.net
          )
            return null;
          return (
            <li className="break-words" key={line.id}>
              <strong className="text-on-surface">{line.title}</strong>
              {old ? (
                <>
                  {old.quantity !== line.quantity && (
                    <p>
                      Qty {old.quantity} → {line.quantity}
                    </p>
                  )}
                  {old.unitPrice !== line.unitPrice && (
                    <p>
                      Price {formatExactMoney(old.unitPrice, previous.facts.currency)} →{' '}
                      {formatExactMoney(line.unitPrice, current.facts.currency)}
                    </p>
                  )}
                  {old.net !== line.net && (
                    <p>
                      Line total {formatExactMoney(old.net, previous.facts.currency)} →{' '}
                      {formatExactMoney(line.net, current.facts.currency)}
                    </p>
                  )}
                </>
              ) : (
                <p>Added to your order</p>
              )}
            </li>
          );
        })}
        {previous.facts.lines
          .filter((old) => !current.facts.lines.some((l) => l.variantId === old.variantId))
          .map((old) => (
            <li className="break-words" key={old.id}>
              {old.title} · Removed
            </li>
          ))}
      </ul>
      {current.changes.length === 0 && (
        <p className="text-caption text-on-surface-variant">
          The amounts stayed the same. Review the updated summary before continuing.
        </p>
      )}
    </div>
  );
}
