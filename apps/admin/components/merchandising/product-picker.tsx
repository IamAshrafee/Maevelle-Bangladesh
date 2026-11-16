'use client';

import { useDeferredValue, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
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
import { EmptyState } from '@/components/ui/page-shell';
import type { MerchandisingApi } from '@/lib/merchandising/api';
import { EditorSkeleton, Pager, ReadError } from './feedback';
import { ProductIdentity, pickerLabel, type ProductLabel } from './product-presentation';
import { useMerchandisingRead } from './use-merchandising-read';

export function ProductPicker({
  api,
  selected,
  limit,
  disabled,
  toggle,
  category,
}: {
  api: MerchandisingApi;
  selected: readonly string[];
  limit: number;
  disabled: boolean;
  toggle: (product: ProductLabel) => void;
  category?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="outline" />} disabled={disabled}>
        <Plus aria-hidden="true" />
        Choose products
      </SheetTrigger>
      <SheetContent
        className="gap-0 max-sm:h-[92dvh] sm:max-w-xl"
        initialFocus={title}
        showCloseButton={false}
      >
        <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
          <SheetTitle ref={title} tabIndex={-1}>
            Choose products
          </SheetTitle>
          <SheetDescription>
            {category
              ? 'Search the catalog. Preview checks eligibility for the selected category.'
              : 'You can include unpublished products in a draft. Preview shows which products can appear publicly.'}
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <PickerResults api={api} selected={selected} limit={limit} toggle={toggle} />
        ) : null}
        <SheetFooter className="shrink-0 flex-row items-center justify-between border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p aria-live="polite" className="min-w-0 text-sm font-mono tabular-nums">
            {selected.length} / {limit} selected
          </p>
          <SheetClose render={<Button />}>Done</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function PickerResults({
  api,
  selected,
  limit,
  toggle,
}: {
  api: MerchandisingApi;
  selected: readonly string[];
  limit: number;
  toggle: (product: ProductLabel) => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const q = useDeferredValue(search.trim());
  const activePage = q === search.trim() ? page : 1;
  const { state, retry } = useMerchandisingRead(JSON.stringify([q, status, activePage]), (signal) =>
    api.productSearch({ q, status, page: activePage }, signal),
  );
  const ids = new Set(selected);
  return (
    <SheetBody className="space-y-3 px-4 py-3">
      <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <SearchInput
          label="Search products"
          placeholder="Product name or SKU"
          maxLength={120}
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
        />
        <NativeSelect
          aria-label="Product status"
          className="w-full"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <NativeSelectOption value="ALL">All products</NativeSelectOption>
          <NativeSelectOption value="PUBLISHED">Published</NativeSelectOption>
          <NativeSelectOption value="DRAFT">Draft products</NativeSelectOption>
          <NativeSelectOption value="ACTIVE">Active products</NativeSelectOption>
          <NativeSelectOption value="ARCHIVED">Archived products</NativeSelectOption>
        </NativeSelect>
      </div>
      {state.kind === 'loading' ? <EditorSkeleton label="Loading product results" /> : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {state.kind === 'ready' ? (
        <>
          {state.data.items.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {state.data.items.map((item) => {
                const product = pickerLabel(item);
                const picked = ids.has(product.id);
                return (
                  <li
                    key={product.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-2 sm:p-3"
                  >
                    <ProductIdentity product={product} id={product.id} />
                    <Button
                      size="sm"
                      variant={picked ? 'secondary' : 'outline'}
                      aria-pressed={picked}
                      aria-label={`Select ${product.title}`}
                      disabled={!picked && selected.length >= limit}
                      onClick={() => toggle(product)}
                    >
                      {picked ? 'Selected' : 'Select'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              title="No matching products"
              description="Change the search or product status."
            />
          )}
          <Pager
            page={activePage}
            total={state.data.pagination.totalPages}
            onPage={setPage}
            label="Product results pages"
          />
        </>
      ) : null}
    </SheetBody>
  );
}
