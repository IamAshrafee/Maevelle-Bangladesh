'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import type { ShopPreviewProductDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { formatCatalogMoney } from '@/lib/catalog/api';
import type { MerchandisingApi } from '@/lib/merchandising/api';
import { EditorSkeleton, Issues, PublicationStatus, ReadError } from './feedback';
import { ProductPicture, previewMedia } from './product-presentation';
import { useMerchandisingRead } from './use-merchandising-read';

export function ShopRankingComparison({
  api,
  dirty,
  disabled,
}: {
  api: MerchandisingApi;
  dirty: boolean;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="outline" />} disabled={disabled}>
        Compare live and draft Shop
      </SheetTrigger>
      <SheetContent
        className="gap-0 max-sm:h-[92dvh] sm:max-w-4xl"
        initialFocus={title}
        showCloseButton={false}
      >
        <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
          <SheetTitle ref={title} tabIndex={-1}>
            Shop first page
          </SheetTitle>
          <SheetDescription>
            {dirty
              ? 'This comparison uses the saved draft. Save your changes to include them.'
              : 'The comparison includes products placed automatically by the Recommended sort.'}
          </SheetDescription>
        </SheetHeader>
        {open && <ComparisonResults api={api} />}
        <SheetFooter className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <SheetClose render={<Button variant="outline" />}>Close comparison</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ComparisonResults({ api }: { api: MerchandisingApi }) {
  const { state, retry } = useMerchandisingRead('shop-comparison', api.compareShopRanking);
  return (
    <SheetBody className="space-y-4 px-4 py-3">
      {state.kind === 'loading' && <EditorSkeleton label="Loading Shop comparison" />}
      {state.kind === 'error' && <ReadError error={state.error} retry={retry} />}
      {state.kind === 'ready' && (
        <>
          <PublicationStatus draft={state.data} dirty={false} withdrew={false} />
          <Issues
            issues={state.data.issues}
            resolve={(issue) =>
              [...state.data.live, ...state.data.draft].find((item) => item.id === issue.id)?.title
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
            <ComparisonColumn
              title="Live Shop"
              comparisonLabel="Draft"
              items={state.data.live}
              other={state.data.draft}
            />
            <ComparisonColumn
              title="Saved draft"
              comparisonLabel="Live"
              items={state.data.draft}
              other={state.data.live}
            />
          </div>
        </>
      )}
    </SheetBody>
  );
}

function ComparisonColumn({
  title,
  comparisonLabel,
  items,
  other,
}: {
  title: string;
  comparisonLabel: string;
  items: readonly ShopPreviewProductDto[];
  other: readonly ShopPreviewProductDto[];
}) {
  const comparison = new Map(other.map((product, index) => [product.id, index + 1]));
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length ? (
        <ol className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((product, index) => (
            <li key={product.id} className="flex min-w-0 items-start gap-2 p-2">
              <span className="mt-1 w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                {index + 1}
              </span>
              <ProductPicture
                src={
                  product.primaryMediaAssetId
                    ? previewMedia(product.primaryMediaAssetId)
                    : undefined
                }
              />
              <div className="min-w-0 flex-1 space-y-1">
                <Link
                  href={`/products/${product.id}`}
                  className="block break-words text-sm font-medium text-primary hover:underline"
                >
                  {product.title}
                </Link>
                <p className="font-mono text-xs tabular-nums text-muted-foreground">
                  {product.pricing
                    ? formatCatalogMoney(product.pricing.amount, product.pricing.currency)
                    : 'Price unavailable'}
                </p>
                <div className="flex flex-wrap gap-1">
                  {!product.available && <StatusBadge status="Unavailable" tone="warning" />}
                  {!product.primaryMediaAssetId && (
                    <StatusBadge status="No public image" tone="warning" />
                  )}
                  {!comparison.has(product.id) && <StatusBadge status="Only in this first page" />}
                </div>
                {comparison.has(product.id) && comparison.get(product.id) !== index + 1 && (
                  <p className="font-mono text-xs tabular-nums text-muted-foreground">
                    {comparisonLabel} position {comparison.get(product.id)}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
          No products on the first page.
        </p>
      )}
    </section>
  );
}
