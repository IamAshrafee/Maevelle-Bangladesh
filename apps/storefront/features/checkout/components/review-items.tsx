'use client';
import Link from 'next/link';
import type { CheckoutDraftDto, StorefrontProductDto } from '@maevelle/contracts';
import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { formatMoney } from '@/lib/format/money';
import type { CatalogReferences } from '../foundation-types';
import { CheckoutItemThumb } from './checkout-item-thumb';
import { resolveVariantOptionLabel } from './variant-label';

/** Public catalog preview before the authoritative server quote is generated. */
export function ReviewItems({
  draft,
  handles,
  products,
  loadingDetails = false,
}: {
  draft: CheckoutDraftDto;
  handles: CatalogReferences;
  products: Readonly<Record<string, StorefrontProductDto>>;
  loadingDetails?: boolean;
}) {
  return (
    <ul className="divide-y divide-border-subtle" aria-label="Selected items">
      {draft.lines.map((line, index) => {
        const handle = handles[line.variantId],
          product = handle ? products[handle] : undefined;
        const variant = product?.variants.find((v) => v.id === line.variantId);
        const variantLabel = resolveVariantOptionLabel(product, line.variantId);
        const media =
          product?.media.find((m) => m.variantId === line.variantId) ??
          product?.media.find((m) => m.variantId === null && m.optionValueId === null);
        const qty = Number(line.quantity) || 0;
        const unitPrice = variant?.price ? Number(variant.price.amount) : NaN;
        const lineEstimate =
          Number.isFinite(unitPrice) && qty > 0 && variant?.price
            ? formatMoney(unitPrice * qty, variant.price.currency)
            : null;
        return (
          <li key={line.id} className="flex items-start gap-3 py-3.5">
            <CheckoutItemThumb key={media?.id ?? 'missing'} assetId={media?.id} />
            <div className="min-w-0 flex-1 space-y-0.5">
              {product ? (
                <Link
                  href={`/products/${product.handle}`}
                  className="text-body-sm font-semibold text-on-surface underline-offset-4 transition-colors hover:text-primary hover:underline"
                >
                  {product.title}
                </Link>
              ) : loadingDetails && handle ? (
                <>
                  <p className="text-body-sm font-semibold text-on-surface">
                    <InlineTokenSkeleton preset="title" widthClassName="w-[78%]" srLabel="Loading product name" />
                  </p>
                  <p className="text-caption text-on-surface-variant">
                    <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" />
                  </p>
                </>
              ) : (
                <p className="text-body-sm font-semibold text-on-surface">
                  Item {index + 1}
                </p>
              )}
              {variantLabel && (
                <p className="text-caption text-on-surface-variant">{variantLabel}</p>
              )}
              <p className="text-caption tabular-nums text-on-surface-variant">
                Qty {qty || line.quantity}
              </p>
            </div>
            {lineEstimate ? (
              <p className="min-w-[8ch] shrink-0 text-right text-body-sm font-semibold tabular-nums text-on-surface">
                {lineEstimate}
              </p>
            ) : loadingDetails && handle ? (
              <span className="shrink-0 text-body-sm font-semibold tabular-nums">
                <NumericValueSlot
                  loading
                  minWidthClassName="min-w-[8ch]"
                  preset="price-sm"
                  srLabel="Loading price"
                />
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
