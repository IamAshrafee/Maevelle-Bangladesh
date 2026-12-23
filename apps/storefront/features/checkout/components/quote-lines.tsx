import { memo } from 'react';
import Link from 'next/link';
import type { CheckoutQuoteDto, StorefrontProductDto } from '@maevelle/contracts';
import { formatExactMoney } from '@/lib/format/exact-money';
import type { CatalogReferences } from '../foundation-types';
import { CheckoutItemThumb } from './checkout-item-thumb';
import { resolveVariantOptionLabel } from './variant-label';

export const QuoteLines = memo(function QuoteLines({
  quote,
  handles,
  products,
}: {
  quote: CheckoutQuoteDto;
  handles: CatalogReferences;
  products: Readonly<Record<string, StorefrontProductDto>>;
}) {
  return (
    <ol className="divide-y divide-border-subtle" aria-label="Order items">
      {quote.facts.lines.map((line) => {
        const handle = handles[line.variantId];
        const product = handle ? products[handle] : undefined;
        const matching =
          product?.id === line.productId &&
          product.variants.some((v) => v.id === line.variantId && v.sku === line.sku)
            ? product
            : null;
        const image =
          matching?.media.find((m) => m.variantId === line.variantId) ??
          matching?.media.find((m) => m.variantId === null && m.optionValueId === null);
        const variantLabel = resolveVariantOptionLabel(matching ?? undefined, line.variantId);
        return (
          <li
            key={line.id}
            className="min-w-0 py-3.5 [content-visibility:auto] [contain-intrinsic-size:auto_96px]"
          >
            <div className="flex min-w-0 items-start gap-3">
              <CheckoutItemThumb key={image?.id ?? 'missing'} assetId={image?.id} />
              <div className="min-w-0 flex-1 space-y-0.5 break-words">
                <h3 className="text-body-sm font-semibold text-on-surface">
                  {matching ? (
                    <Link
                      className="underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:underline"
                      href={`/products/${encodeURIComponent(matching.handle)}`}
                    >
                      {line.title}
                    </Link>
                  ) : (
                    line.title
                  )}
                </h3>
                {variantLabel && (
                  <p className="text-caption text-on-surface-variant">{variantLabel}</p>
                )}
                <p className="text-caption tabular-nums text-on-surface-variant">
                  Qty {line.quantity}
                </p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="text-body-sm font-semibold text-on-surface">
                  {formatExactMoney(line.net, quote.facts.currency)}
                </p>
                {line.discount !== '0.0000' && (
                  <p className="text-caption text-on-surface-variant line-through">
                    {formatExactMoney(line.gross, quote.facts.currency)}
                  </p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
});
