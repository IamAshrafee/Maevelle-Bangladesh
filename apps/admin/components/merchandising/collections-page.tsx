'use client';

import { useDeferredValue, useState } from 'react';
import Link from 'next/link';
import type { CollectionSummaryDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { AdminPage, EmptyState, PageHeader } from '@/components/ui/page-shell';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CreateCollection } from './create-collection';
import { EditorSkeleton, Pager, PublicationLabel, ReadError } from './feedback';
import { useMerchandisingRead } from './use-merchandising-read';
import { MerchandisingWorkspace, type WorkspaceAccess } from './workspace';

export function CollectionsPage() {
  return (
    <MerchandisingWorkspace>
      {(access) => <CollectionDirectory {...access} />}
    </MerchandisingWorkspace>
  );
}

const date = new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' });

function CollectionLink({ item }: { item: CollectionSummaryDto }) {
  return (
    <>
      <Link
        className="break-words font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-ring"
        href={`/collections/${item.id}`}
      >
        {item.name}
      </Link>
      <p className="break-all text-xs text-muted-foreground">{item.handle}</p>
    </>
  );
}

function CollectionDirectory({ api, canEdit }: WorkspaceAccess) {
  const [value, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const q = useDeferredValue(value.trim());
  const activePage = q === value.trim() ? page : 1;
  const { state, retry } = useMerchandisingRead(JSON.stringify([q, status, activePage]), (signal) =>
    api.collections({ q, status, page: activePage }, signal),
  );

  return (
    <AdminPage variant="wide">
      <PageHeader
        title="Collections"
        description="Group products, arrange their order, and publish collection releases."
        actions={
          canEdit ? (
            <CreateCollection
              api={api}
              onCreated={() => {
                setNotice('Collection draft created. Opening editor…');
                retry();
              }}
            />
          ) : null
        }
      />
      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-border bg-success-subtle px-3 py-2 text-sm"
        >
          {notice}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <SearchInput
          label="Search collections"
          placeholder="Search by name or handle"
          value={value}
          maxLength={120}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
        />
        <NativeSelect
          aria-label="Draft status"
          className="w-full sm:w-auto"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <NativeSelectOption value="">All draft statuses</NativeSelectOption>
          <NativeSelectOption value="ACTIVE">Active</NativeSelectOption>
          <NativeSelectOption value="INACTIVE">Inactive</NativeSelectOption>
          <NativeSelectOption value="ARCHIVED">Archived</NativeSelectOption>
        </NativeSelect>
      </div>
      {state.kind === 'loading' ? <EditorSkeleton label="Loading collections" /> : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {state.kind === 'ready' ? (
        <>
          {state.data.items.length ? (
            <>
              <div className="hidden min-w-0 rounded-xl border border-border bg-card lg:block">
                <Table density="comfortable">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Collection</TableHead>
                      <TableHead>Draft status</TableHead>
                      <TableHead>Public release</TableHead>
                      <TableHead className="text-right">Products</TableHead>
                      <TableHead className="text-right">Position</TableHead>
                      <TableHead className="text-right">Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {state.data.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-64 whitespace-normal">
                          <CollectionLink item={item} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={item.status} />
                        </TableCell>
                        <TableCell>
                          <PublicationLabel draft={item} status={item.status} />
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {item.productCount}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {item.position}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          <time dateTime={item.updatedAt}>
                            {date.format(new Date(item.updatedAt))}
                          </time>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <ul className="divide-y divide-border rounded-xl border border-border bg-card lg:hidden">
                {state.data.items.map((item) => (
                  <li className="space-y-2 p-3" key={item.id}>
                    <CollectionLink item={item} />
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.status} />
                      <PublicationLabel draft={item} status={item.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-mono tabular-nums">{item.productCount}</span> products ·
                      Position <span className="font-mono tabular-nums">{item.position}</span> ·{' '}
                      <time className="font-mono tabular-nums" dateTime={item.updatedAt}>
                        {date.format(new Date(item.updatedAt))}
                      </time>
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              title={
                q || status ? 'No collections match these filters' : 'No collections on this page'
              }
              description={
                q || status
                  ? 'Try a different search or draft status.'
                  : canEdit
                    ? 'Use New collection to start a draft.'
                    : 'Collections appear here when they are created.'
              }
            />
          )}
          <Pager
            page={activePage}
            total={state.data.pagination.totalPages}
            onPage={setPage}
            label="Collection pages"
          />
        </>
      ) : null}
    </AdminPage>
  );
}
