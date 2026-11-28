'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { useAdminCapability } from '@/components/admin-capabilities';
import { useRouter } from 'next/navigation';

import type { InventoryValuationQueueDto } from '@maevelle/contracts';
import { InventoryConditionBadge, InventoryPager } from '@/components/inventory/inventory-page-ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { formatSupplyNumber } from '@/lib/supply/api';
import { useValuationRead } from './use-valuation-read';
import { ValuationHelp } from './valuation-help';

const path = '/costing/needs-valuation';

export function ValuationQueue({ query }: { query: string }) {
  const router = useRouter();
  const canPost = useAdminCapability('costing.valuation.post');
  const [selected, setSelected] = useState<readonly string[]>([]);
  const params = new URLSearchParams(query);
  const historical = params.get('historical') === 'true';
  const otherView = new URLSearchParams(query);
  otherView.delete('page');
  otherView.delete('awaitingFinanceReview');
  if (historical) otherView.delete('historical');
  else otherView.set('historical', 'true');
  const { result, retry } = useValuationRead<InventoryValuationQueueDto>(
    `/admin/costing/valuation-queue?${query}`,
  );
  const queue = result?.data;
  const allItems = new URLSearchParams(query);
  allItems.delete('inventoryItemId');
  allItems.delete('page');

  function goToPage(page: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    router.push(`${path}?${next}`);
  }

  return (
    <AdminPage variant="wide">
      <PageHeader
        title={historical ? 'Valuation history and review' : 'Needs valuation'}
        description={
          historical
            ? 'Find posted valuations and costs that need Finance review.'
            : 'Review stock positions with units awaiting a cost layer.'
        }
        actions={
          <>
            <Button
              variant="outline"
              render={<Link href={`${path}?${otherView}`} />}
              nativeButton={false}
            >
              {historical ? 'Needs valuation' : 'History and Finance review'}
            </Button>
            {canPost && selected.length > 0 && (
              <Button
                render={
                  <Link
                    href={`/costing/needs-valuation/batch?${new URLSearchParams({ positions: selected.join(',') })}`}
                  />
                }
                nativeButton={false}
              >
                Review {selected.length} selected
              </Button>
            )}
            <ValuationHelp page="queue" />
          </>
        }
        breadcrumbs={[
          { label: 'Costing', href: '/costing' },
          { label: historical ? 'Valuation history and review' : 'Needs valuation', current: true },
        ]}
      />
      <PagePanel className="p-4">
        <form
          key={query}
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const next = new URLSearchParams(query);
            next.delete('page');
            for (const name of ['search', 'condition', 'awaitingFinanceReview']) {
              const value = String(fields.get(name) ?? '').trim();
              if (value) next.set(name, value);
              else next.delete(name);
            }
            router.push(`${path}?${next}`);
          }}
        >
          <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5 text-sm">
            Stock search
            <Input
              name="search"
              defaultValue={params.get('search') ?? ''}
              maxLength={100}
              placeholder="SKU, product, or warehouse"
            />
          </label>
          {historical && (
            <label className="flex flex-col gap-1.5 text-sm">
              Review status
              <NativeSelect
                name="awaitingFinanceReview"
                defaultValue={params.get('awaitingFinanceReview') ?? ''}
              >
                <NativeSelectOption value="">All history</NativeSelectOption>
                <NativeSelectOption value="true">Awaiting Finance review</NativeSelectOption>
              </NativeSelect>
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-sm">
            Condition
            <NativeSelect name="condition" defaultValue={params.get('condition') ?? ''}>
              <NativeSelectOption value="">All conditions</NativeSelectOption>
              <NativeSelectOption value="SELLABLE">Sellable</NativeSelectOption>
              <NativeSelectOption value="DAMAGED">Damaged</NativeSelectOption>
              <NativeSelectOption value="QUARANTINE">Quarantine</NativeSelectOption>
              <NativeSelectOption value="INSPECTION">Inspection</NativeSelectOption>
            </NativeSelect>
          </label>
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {query && (
            <Link className="self-center text-sm text-primary underline" href={path}>
              Clear filters
            </Link>
          )}
        </form>
        {params.has('inventoryItemId') && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            Showing one inventory item.
            <Link className="text-primary underline" href={`${path}?${allItems}`}>
              Search all stock
            </Link>
          </p>
        )}
      </PagePanel>
      {!result && <LoadingState message="Loading stock positions…" />}
      {result?.error && (
        <ErrorState title="Stock positions unavailable" message={result.error} onRetry={retry} />
      )}
      {queue && queue.items.length === 0 && (
        <EmptyState
          title={query ? 'No stock positions on this page' : 'No on-hand valuation gaps found'}
        />
      )}
      {queue && queue.items.length > 0 && (
        <PagePanel>
          <ul className="divide-y divide-border">
            {queue.items.map((position) => (
              <li
                className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                key={position.positionId}
              >
                <div className="flex min-w-0 items-start gap-3">
                  {canPost && Number(position.unvaluedQuantity) > 0 && (
                    <Checkbox
                      aria-label={`Select ${position.sku} at ${position.locationName}, ${position.condition.toLowerCase()}`}
                      className="mt-1"
                      checked={selected.includes(position.positionId)}
                      disabled={selected.length >= 50 && !selected.includes(position.positionId)}
                      onCheckedChange={(checked) =>
                        setSelected((current) =>
                          checked
                            ? current.length < 50
                              ? [...new Set([...current, position.positionId])]
                              : current
                            : current.filter((id) => id !== position.positionId),
                        )
                      }
                    />
                  )}
                  <div className="min-w-0">
                    <Link
                      className="font-medium text-primary hover:underline"
                      href={{
                        pathname: `${path}/${position.positionId}`,
                        query: query ? { queue: query } : {},
                      }}
                    >
                      {position.productTitle}
                      <span className="sr-only">
                        , {position.sku}, {position.locationName},{' '}
                        {position.condition.toLowerCase()}
                      </span>
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span className="font-mono tabular-nums">{position.sku}</span>
                      <span>{position.locationName}</span>
                      <InventoryConditionBadge condition={position.condition} />
                    </div>
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-3 text-sm sm:min-w-64 sm:text-right">
                  {[
                    { label: 'On hand', value: position.onHandQuantity },
                    { label: 'Valued', value: position.valuedQuantity },
                    { label: 'Unvalued', value: position.unvaluedQuantity },
                  ].map(({ label, value }) => (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="font-mono tabular-nums">{formatSupplyNumber(value)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </PagePanel>
      )}
      {queue && queue.totalCount > 0 && (
        <InventoryPager
          page={queue.page}
          hasNext={queue.page * queue.pageSize < queue.totalCount}
          onPageChange={goToPage}
        />
      )}
    </AdminPage>
  );
}
