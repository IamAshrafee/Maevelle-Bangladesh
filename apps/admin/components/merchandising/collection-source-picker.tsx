'use client';

import { useDeferredValue, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page-shell';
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
import type { MerchandisingApi } from '@/lib/merchandising/api';
import { EditorSkeleton, Pager, PublicationLabel, ReadError } from './feedback';
import { useMerchandisingRead } from './use-merchandising-read';

export function CollectionSourcePicker({
  api,
  collectionId,
  disabled,
  onSelect,
}: {
  api: MerchandisingApi;
  collectionId: string;
  disabled: boolean;
  onSelect: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const { state, retry } = useMerchandisingRead(collectionId || null, (signal) =>
    api.collectionDetail(collectionId, signal),
  );
  return (
    <div className="space-y-2">
      {collectionId ? (
        state.kind === 'ready' ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words font-medium">{state.data.name}</span>
            <PublicationLabel draft={state.data} status={state.data.status} />
          </div>
        ) : state.kind === 'error' ? (
          <ReadError error={state.error} retry={retry} />
        ) : (
          <p role="status" className="text-sm">
            Loading source collection…
          </p>
        )
      ) : null}
      <p className="text-sm text-muted-foreground">
        A section is hidden whenever its collection has no public release.
      </p>
      {!disabled ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button variant="outline" />}>
            {collectionId ? 'Change collection' : 'Choose collection'}
          </SheetTrigger>
          <SheetContent
            className="gap-0 max-sm:h-[92dvh] sm:max-w-xl"
            initialFocus={title}
            showCloseButton={false}
          >
            <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
              <SheetTitle ref={title} tabIndex={-1}>
                Choose a collection
              </SheetTitle>
              <SheetDescription>
                Collections with a current public release can be selected.
              </SheetDescription>
            </SheetHeader>
            {open ? (
              <CollectionChoices
                api={api}
                select={(id, name) => {
                  onSelect(id, name);
                  setOpen(false);
                }}
              />
            ) : null}
            <SheetFooter className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <SheetClose render={<Button variant="outline" />}>Close</SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}

function CollectionChoices({
  api,
  select,
}: {
  api: MerchandisingApi;
  select: (id: string, name: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDeferredValue(search.trim());
  const activePage = q === search.trim() ? page : 1;
  const { state, retry } = useMerchandisingRead(JSON.stringify([q, activePage]), (signal) =>
    api.collections({ q, page: activePage }, signal),
  );
  return (
    <SheetBody className="space-y-3 px-4 py-3">
      <SearchInput
        label="Search source collections"
        value={search}
        maxLength={120}
        onChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
      />
      {state.kind === 'loading' ? <EditorSkeleton label="Loading source collections" /> : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {state.kind === 'ready' ? (
        <>
          {state.data.items.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {state.data.items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words font-medium">{item.name}</p>
                    <PublicationLabel draft={item} status={item.status} />
                  </div>
                  {item.publication ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Choose ${item.name}`}
                      onClick={() => select(item.id, item.name)}
                    >
                      Choose
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No collections found"
              description="Change the search or create and publish a collection first."
            />
          )}
          <Pager
            page={activePage}
            total={state.data.pagination.totalPages}
            onPage={setPage}
            label="Source collection pages"
          />
        </>
      ) : null}
    </SheetBody>
  );
}
