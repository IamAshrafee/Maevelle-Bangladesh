import type { CheckoutFinalTermsDto } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { paymentMethodLabel } from '../placement-labels';

const isNonZero = (amount: string) => amount !== '0.0000' && amount !== '-0.0000';

export function FinalTermsSummary({
  terms,
  committed = false,
}: {
  terms: CheckoutFinalTermsDto;
  committed?: boolean;
}) {
  const rows: {
    readonly label: string;
    readonly amount: string;
    readonly prefix?: string;
    readonly mode?: 'RETAIL' | 'EXACT';
  }[] = [
    { label: 'Subtotal', amount: terms.merchandiseSubtotal },
    ...(isNonZero(terms.discountTotal)
      ? [{ label: 'Discount', amount: terms.discountTotal, prefix: '−' }]
      : []),
    { label: 'Delivery', amount: terms.shipping },
    ...(terms.taxTreatment === 'ADDITIONAL' || isNonZero(terms.tax)
      ? [{ label: 'Tax', amount: terms.tax }]
      : []),
    ...(isNonZero(terms.paymentFees)
      ? [{ label: 'Payment fee', amount: terms.paymentFees }]
      : []),
    ...(isNonZero(terms.roundingAdjustment)
      ? [
          {
            label: 'Rounding',
            amount: terms.roundingAdjustment,
            prefix: terms.roundingAdjustment.startsWith('-') ? '' : '+',
            mode: 'EXACT' as const,
          },
        ]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-3.5">
      <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-body-sm">
        <dt className="text-on-surface-variant">Payment method</dt>
        <dd className="text-right font-medium text-on-surface">
          {paymentMethodLabel[terms.method]}
        </dd>
        {rows.map((row) => (
          <div className="contents" key={row.label}>
            <dt className="text-on-surface-variant">{row.label}</dt>
            <dd className="text-right font-medium tabular-nums text-on-surface">
              {row.prefix ?? ''}
              <Money amount={row.amount} currency={terms.currency} mode={row.mode ?? 'RETAIL'} />
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-surface-container-low/80 p-4">
        <div>
          <p className="text-body-sm font-semibold text-on-surface">
            {committed ? 'Order total' : 'Total payable'}
          </p>
          {terms.taxTreatment === 'INCLUDED' && (
            <p className="text-caption text-on-surface-variant">Includes applicable taxes</p>
          )}
        </div>
        <Money
          className="text-price-lg font-semibold text-on-surface"
          amount={terms.payable}
          currency={terms.currency}
          mode={terms.payableUnit === 'BDT_1' ? 'WHOLE_BDT' : 'RETAIL'}
        />
      </div>
    </div>
  );
}
