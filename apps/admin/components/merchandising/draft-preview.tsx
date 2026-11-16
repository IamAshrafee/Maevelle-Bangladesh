'use client';

import { useRef, useState } from 'react';
import type { MerchandisingPreviewDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page-shell';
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
import type { Issue } from '@/lib/merchandising/draft';
import { EditorSkeleton, Issues, Pager, ReadError } from './feedback';
import { ProductPicture, previewMedia } from './product-presentation';
import { useMerchandisingRead } from './use-merchandising-read';

export function DraftPreview({
  load,
  dirty,
  resolve,
  paged = true,
  disabled = false,
  label = 'Preview draft',
}: {
  load: (page: number, signal: AbortSignal) => Promise<MerchandisingPreviewDto>;
  dirty: boolean;
  resolve: (issue: Issue) => string | undefined;
  paged?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="outline" />} disabled={disabled}>
        {label}
      </SheetTrigger>
      <SheetContent
        className="gap-0 max-sm:h-[92dvh] sm:max-w-xl"
        initialFocus={title}
        showCloseButton={false}
      >
        <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
          <SheetTitle ref={title} tabIndex={-1}>
            Draft preview
          </SheetTitle>
          <SheetDescription>
            {dirty
              ? 'This preview uses the last saved draft. Save your local changes to include them.'
              : 'Only products eligible for this saved draft appear below.'}
          </SheetDescription>
        </SheetHeader>
        {open ? <PreviewResults load={load} resolve={resolve} paged={paged} /> : null}
        <SheetFooter className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <SheetClose render={<Button variant="outline" />}>Close preview</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function PreviewResults({
  load,
  resolve,
  paged,
}: {
  load: (page: number, signal: AbortSignal) => Promise<MerchandisingPreviewDto>;
  resolve: (issue: Issue) => string | undefined;
  paged: boolean;
}) {
  const [page, setPage] = useState(1);
  const { state, retry } = useMerchandisingRead(String(page), (signal) => load(page, signal));
  const data = state.kind === 'ready' ? state.data : undefined;
  return (
    <SheetBody className="space-y-3 px-4 py-3">
      {state.kind === 'loading' ? <EditorSkeleton label="Loading draft preview" /> : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {data ? (
        <>
          <p className="text-sm text-muted-foreground">
            Saved revision <span className="font-mono tabular-nums">{data.version}</span>
          </p>
          <Issues issues={data.issues} resolve={resolve} />
          {data.products.items.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {data.products.items.map((product) => (
                <li key={product.id} className="flex min-w-0 items-center gap-3 p-3">
                  <ProductPicture
                    src={
                      product.primaryMediaAssetId
                        ? previewMedia(product.primaryMediaAssetId)
                        : undefined
                    }
                  />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{product.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {product.pricing ? (
                        <span className="font-mono tabular-nums">
                          {formatCatalogMoney(product.pricing.amount, product.pricing.currency)}
                        </span>
                      ) : (
                        'No current price'
                      )}{' '}
                      · {product.available ? 'Available' : 'Unavailable'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No eligible products"
              description="Products will appear here when they meet this source’s public eligibility rules."
            />
          )}
          {paged ? (
            <Pager
              page={page}
              total={data.products.pagination.totalPages}
              onPage={setPage}
              label="Preview pages"
            />
          ) : null}
        </>
      ) : null}
    </SheetBody>
  );
}
