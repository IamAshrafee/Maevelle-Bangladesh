'use client';

import {
  Archive,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  FileText,
  ImageIcon,
  Package,
  PackagePlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import type {
  CatalogProductWorkItemDto,
  CatalogProductWorklistDto,
  CatalogProductWorklistSort,
  CatalogProductTypeDefinitionDto,
} from '@maevelle/contracts';

import { ProductTypeManager } from '@/components/product-types';
import { PageActions, PageHeader } from '@/components/ui/page-shell';
import { ListWorkspace } from '@/components/workspaces/list-workspace';
import { RefreshButton } from '@/components/ui/refresh-button';
import { productReadinessResolutionHref } from '@/components/products/product-workspace-links';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectContent, SelectItem } from '@/components/ui/select';
import { SearchInput } from '@/components/ui/search-input';
import { Stats, StatsCard, StatsTitle, StatsValue, StatsDescription } from '@/components/ui/stats';
import { Skeleton } from '@/components/ui/skeleton';
import { TableSkeletonRows, CardSkeletonStack } from '@/components/ui/table-skeleton';
import { cn } from '@/lib/utils';
import { catalogData, formatCatalogMoney } from '@/lib/catalog/api';
import { getAdminMediaUrl } from '@/lib/media/api';
import { formatQuantity } from '@/lib/format/numbers';

const statuses = ['ALL', 'DRAFT', 'ACTIVE', 'PUBLISHED', 'ARCHIVED'] as const;
const readinessStates = ['ALL', 'READY', 'BLOCKED', 'ATTENTION'] as const;
const worklistSorts = ['UPDATED_DESC', 'ATTENTION_FIRST', 'UPDATED_ASC', 'TITLE_ASC'] as const;

const worklistSortLabels: Record<CatalogProductWorklistSort, string> = {
  UPDATED_DESC: 'Recently updated',
  ATTENTION_FIRST: 'Needs attention first',
  UPDATED_ASC: 'Oldest updated',
  TITLE_ASC: 'Product name A–Z',
};

function productDate(value?: string): string {
  return value
    ? new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium' }).format(new Date(value))
    : '—';
}

function productPrice(product: CatalogProductWorkItemDto): string {
  if (!product.priceRange) return 'Not priced';
  const { minimum, maximum, currency } = product.priceRange;
  return minimum === maximum
    ? formatCatalogMoney(minimum, currency)
    : `${formatCatalogMoney(minimum, currency)}–${formatCatalogMoney(maximum, currency)}`;
}

export function ProductList() {
  const router = useRouter();
  const searchParameters = useSearchParams();
  const [query, setQuery] = useState(searchParameters.get('q') ?? '');
  const deferredQuery = useDeferredValue(query.trim());
  const [worklist, setWorklist] = useState<CatalogProductWorklistDto>();
  const [types, setTypes] = useState<readonly CatalogProductTypeDefinitionDto[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const status = statuses.includes(searchParameters.get('status') as (typeof statuses)[number])
    ? (searchParameters.get('status') as (typeof statuses)[number])
    : 'ALL';
  const readiness = readinessStates.includes(
    searchParameters.get('readiness') as (typeof readinessStates)[number],
  )
    ? (searchParameters.get('readiness') as (typeof readinessStates)[number])
    : 'ALL';
  const productTypeId = searchParameters.get('type') ?? 'ALL';
  const sort = worklistSorts.includes(searchParameters.get('sort') as CatalogProductWorklistSort)
    ? (searchParameters.get('sort') as CatalogProductWorklistSort)
    : 'UPDATED_DESC';
  const page = Math.max(1, Number(searchParameters.get('page') ?? 1) || 1);

  const productTypeItems = useMemo(() => {
    const map: Record<string, string> = { ALL: 'All Product Types' };
    for (const t of types) {
      map[t.id] = t.name;
    }
    return map;
  }, [types]);

  const statusItems = useMemo(() => {
    const map: Record<string, string> = { ALL: 'Any Catalog State' };
    for (const s of statuses) {
      if (s !== 'ALL') map[s] = s.replaceAll('_', ' ');
    }
    return map;
  }, []);

  const readinessItems = useMemo(() => {
    const map: Record<string, string> = { ALL: 'Any Readiness' };
    for (const r of readinessStates) {
      if (r !== 'ALL') map[r] = r.replaceAll('_', ' ');
    }
    return map;
  }, []);

  function replaceQuery(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(searchParameters.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (!value || value === 'ALL' || (key === 'page' && value === '1')) next.delete(key);
      else next.set(key, value);
    }
    router.replace(next.size ? `/products?${next.toString()}` : '/products', { scroll: false });
  }

  useEffect(() => {
    const current = searchParameters.get('q') ?? '';
    if (current !== deferredQuery) replaceQuery({ q: deferredQuery || undefined, page: '1' });
  }, [deferredQuery]);

  async function load(signal?: AbortSignal, reloadTypes = false) {
    setState('loading');
    const parameters = new URLSearchParams({
      status,
      readiness,
      page: String(page),
      pageSize: '25',
      sort,
    });
    if (deferredQuery) parameters.set('q', deferredQuery);
    if (productTypeId !== 'ALL') parameters.set('productTypeId', productTypeId);
    try {
      const [products, productTypes] = await Promise.all([
        catalogData<CatalogProductWorklistDto>(
          `/admin/catalog/product-work-items?${parameters.toString()}`,
          signal ? { signal } : undefined,
        ),
        reloadTypes || types.length === 0
          ? catalogData<readonly CatalogProductTypeDefinitionDto[]>(
              '/admin/catalog/product-type-definitions',
              signal ? { signal } : undefined,
            )
          : Promise.resolve(types),
      ]);
      setWorklist(products);
      setTypes(productTypes);
      setSelected(new Set());
      setMessage('');
      setState('ready');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage(error instanceof Error ? error.message : 'Products could not be loaded.');
      setState('error');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [deferredQuery, status, readiness, productTypeId, sort, page]);

  const visibleIds = useMemo(() => worklist?.items.map((product) => product.id) ?? [], [worklist]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((productId) => selected.has(productId));

  function toggleProduct(productId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  async function bulkAction(action: 'publish' | 'archive') {
    const products = worklist?.items.filter((product) => selected.has(product.id)) ?? [];
    if (products.length === 0 || busy) return;
    if (
      action === 'archive' &&
      !window.confirm(
        `Archive ${products.length} selected Product${products.length === 1 ? '' : 's'}? Published Products will leave the Storefront. Historical records remain available.`,
      )
    )
      return;
    setBusy(true);
    setMessage('');
    const results = await Promise.allSettled(
      products.map((product) =>
        catalogData(`/admin/catalog/products/${product.id}/${action}`, {
          method: 'POST',
          body: JSON.stringify({ version: product.version }),
        }),
      ),
    );
    const failures = results.filter((result) => result.status === 'rejected').length;
    setMessage(
      failures === 0
        ? `${products.length} Product${products.length === 1 ? '' : 's'} ${action === 'publish' ? 'published' : 'archived'}.`
        : `${products.length - failures} updated; ${failures} need individual review.`,
    );
    setBusy(false);
    await load();
  }

  const hasFilters =
    Boolean(deferredQuery) ||
    status !== 'ALL' ||
    readiness !== 'ALL' ||
    productTypeId !== 'ALL' ||
    sort !== 'UPDATED_DESC';
  const summary = worklist?.summary;

  return (
    <ListWorkspace
      widthVariant="wide"
      header={
        <PageHeader
          eyebrow="Catalog"
          title="Products"
          description="Create, prepare, publish, and maintain every sellable item from one catalog."
          actions={
            <PageActions>
              <ProductTypeManager compact onChanged={() => load(undefined, true)} />
              <RefreshButton
                loading={state === 'loading'}
                onRefresh={() => void load()}
                tooltip="Refresh products"
              />
              <Button render={<Link href="/products/new" />} nativeButton={false}>
                <PackagePlus aria-hidden="true" /> Create Product
              </Button>
            </PageActions>
          }
        />
      }
      banner={
        message ? (
          <div
            className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"
            role="status"
            aria-live="polite"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        ) : null
      }
      kpiStrip={
        <Stats aria-label="Catalog summary">
          {[
            {
              label: 'All Products',
              value: summary?.total ?? '—',
              description: 'Total catalog records',
              icon: Package,
              iconClass: 'text-muted-foreground',
              valueClass: undefined,
            },
            {
              label: 'Published',
              value: summary?.published ?? '—',
              description: 'Live on storefront',
              icon: CheckCircle2,
              iconClass: 'text-success',
              valueClass: 'text-success',
            },
            {
              label: 'Drafts',
              value: summary?.drafts ?? '—',
              description: 'Unpublished in progress',
              icon: FileText,
              iconClass: 'text-warning',
              valueClass: 'text-warning',
            },
            {
              label: 'Archived',
              value: summary?.archived ?? '—',
              description: 'Historical records',
              icon: Archive,
              iconClass: 'text-muted-foreground',
              valueClass: undefined,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <StatsCard key={card.label} className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <StatsTitle>{card.label}</StatsTitle>
                  <StatsValue
                    className={cn(
                      card.valueClass,
                      state === 'loading' && worklist && 'opacity-60 transition-opacity',
                    )}
                  >
                    {state === 'loading' && !worklist ? (
                      <Skeleton className="h-7 w-12" />
                    ) : (
                      card.value
                    )}
                  </StatsValue>
                  <StatsDescription>{card.description}</StatsDescription>
                </div>
                <Icon className={cn('h-4 w-4 shrink-0 mt-0.5', card.iconClass)} />
              </StatsCard>
            );
          })}
        </Stats>
      }
      filters={
        <section className="space-y-3" aria-label="Product filters">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
            {/* ── Search input ── */}
            <div className="flex-1 min-w-0">
              <SearchInput
                name="productSearch"
                autoComplete="off"
                placeholder="Search name, handle, SKU, or Product Type…"
                value={query}
                onChange={(val) => setQuery(val.slice(0, 120))}
                onClear={() => setQuery('')}
                shortcut="/"
                isLoading={deferredQuery !== query}
                aria-label="Search Products"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {/* ── Product Type — Select ── */}
              <Select
                value={productTypeId}
                onValueChange={(val: string | null) =>
                  replaceQuery({ type: val ?? 'ALL', page: '1' })
                }
                items={productTypeItems}
              >
                <SelectTrigger
                  aria-label="Filter by Product Type"
                  className="h-9 min-w-44 rounded-lg border bg-card"
                />
                <SelectContent>
                  <SelectItem value="ALL">All Product Types</SelectItem>
                  {types.map((type) => (
                    <SelectItem key={type.id} value={type.id} label={type.name}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={sort}
                onValueChange={(value: string | null) =>
                  replaceQuery({ sort: value ?? 'UPDATED_DESC', page: '1' })
                }
                items={worklistSortLabels}
              >
                <SelectTrigger
                  aria-label="Sort Products"
                  className="h-9 min-w-44 rounded-lg border bg-card"
                />
                <SelectContent>
                  {worklistSorts.map((value) => (
                    <SelectItem key={value} value={value}>
                      {worklistSortLabels[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* ── Catalog Status — Select ── */}
              <Select
                value={status}
                onValueChange={(val: string | null) =>
                  replaceQuery({ status: val ?? 'ALL', page: '1' })
                }
                items={statusItems}
              >
                <SelectTrigger
                  aria-label="Filter by Catalog State"
                  className="h-9 w-44 rounded-lg border bg-card"
                />
                <SelectContent>
                  {statuses.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s === 'ALL' ? 'Any Catalog State' : s.replaceAll('_', ' ')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* ── Readiness — Select ── */}
              <Select
                value={readiness}
                onValueChange={(val: string | null) =>
                  replaceQuery({ readiness: val ?? 'ALL', page: '1' })
                }
                items={readinessItems}
              >
                <SelectTrigger
                  aria-label="Filter by Readiness"
                  className="h-9 w-36 rounded-lg border bg-card"
                />
                <SelectContent>
                  {readinessStates.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r === 'ALL' ? 'Any Readiness' : r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasFilters ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setQuery('');
                    router.replace('/products');
                  }}
                >
                  Clear Filters
                </Button>
              ) : null}
            </div>
          </div>
        </section>
      }
      bulkActions={
        selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
            <strong className="mr-auto tabular-nums">{selected.size} selected on this page</strong>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void bulkAction('publish')}
            >
              <CheckCircle2 aria-hidden="true" /> Publish Selected
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void bulkAction('archive')}
            >
              <Archive aria-hidden="true" /> Archive Selected
            </Button>
          </div>
        ) : null
      }
    >
      <section
        className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"
        aria-busy={state === 'loading'}
      >
        {/* Desktop Table View */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead className="border-b bg-muted/55 text-xs text-muted-foreground">
              <tr>
                <th className="w-11 px-3 py-2.5">
                  <input
                    aria-label="Select all Products on this page"
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={(event) =>
                      setSelected(event.target.checked ? new Set(visibleIds) : new Set())
                    }
                  />
                </th>
                <th className="px-3 py-2.5 font-medium">Product</th>
                <th className="px-3 py-2.5 font-medium">Variants</th>
                <th className="px-3 py-2.5 font-medium">Price</th>
                <th className="px-3 py-2.5 font-medium">Available</th>
                <th className="px-3 py-2.5 font-medium">Readiness</th>
                <th className="px-3 py-2.5 font-medium">Catalog State</th>
                <th className="px-3 py-2.5 font-medium">Updated</th>
                <th className="w-12 px-3 py-2.5">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody
              className={cn(
                'divide-y',
                state === 'loading' && worklist && 'opacity-60 transition-opacity',
              )}
            >
              {state === 'loading' && !worklist ? (
                <TableSkeletonRows
                  columns={9}
                  rows={6}
                  columnWidths={[
                    'w-4',
                    'w-48',
                    'w-12',
                    'w-20',
                    'w-14',
                    'w-28',
                    'w-24',
                    'w-20',
                    'w-6 ml-auto',
                  ]}
                />
              ) : (
                worklist?.items.map((product) => (
                  <tr className="group hover:bg-muted/35" key={product.id}>
                    <td className="px-3 py-2.5">
                      <input
                        aria-label={`Select ${product.title}`}
                        type="checkbox"
                        checked={selected.has(product.id)}
                        onChange={() => toggleProduct(product.id)}
                      />
                    </td>
                    <td className="max-w-sm px-3 py-2.5">
                      <Link
                        className="flex min-w-0 items-center gap-3 rounded focus-visible:ring-3 focus-visible:ring-ring/40"
                        href={`/products/${product.id}`}
                      >
                        <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10">
                          {product.primaryMediaId ? (
                            <img
                              alt=""
                              className="size-full object-cover"
                              height={44}
                              loading="lazy"
                              src={getAdminMediaUrl(product.primaryMediaId, {
                                rendition: 'thumbnail',
                              })}
                              width={44}
                            />
                          ) : (
                            <ImageIcon
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate font-medium text-foreground">
                            {product.title}
                          </strong>
                          <small className="block truncate text-xs text-muted-foreground">
                            {product.displayReference && (
                              <span className="font-mono tabular-nums">
                                {product.displayReference} ·{' '}
                              </span>
                            )}
                            {product.productTypeName ?? 'No Product Type'} · /{product.handle}
                          </small>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{product.variantCount ?? 0}</td>
                    <td className="px-3 py-2.5 font-medium tabular-nums">
                      {productPrice(product)}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatQuantity(product.availableQuantity)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="space-y-1">
                        <StatusBadge status={product.readinessState} />
                        {product.attention ? (
                          <Link
                            className="line-clamp-3 block max-w-52 text-xs leading-relaxed text-muted-foreground hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/30"
                            href={productReadinessResolutionHref(
                              product.id,
                              product.attention.code,
                            )}
                          >
                            <span className="font-medium text-foreground">
                              Fix {product.attention.label}:
                            </span>{' '}
                            {product.attention.message}
                          </Link>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Ready to review or publish.
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge status={product.status} />
                        <StatusBadge status={product.publicationStatus} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                      {productDate(product.updatedAt)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Button
                        aria-label={`Open ${product.title}`}
                        size="icon-sm"
                        variant="ghost"
                        render={<Link href={`/products/${product.id}`} />}
                      >
                        <ArrowRight aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Card Stack View */}
        <div
          className={cn(
            'divide-y divide-border/60 md:hidden',
            state === 'loading' && worklist && 'opacity-60 transition-opacity',
          )}
        >
          {state === 'loading' && !worklist ? (
            <CardSkeletonStack count={4} />
          ) : (
            worklist?.items.map((product) => {
              const isChecked = selected.has(product.id);
              return (
                <div
                  key={product.id}
                  className={cn(
                    'flex items-start gap-3 p-4 transition-colors',
                    isChecked && 'bg-primary/5',
                  )}
                >
                  <div className="pt-1">
                    <input
                      aria-label={`Select ${product.title}`}
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleProduct(product.id)}
                      className="size-4.5 rounded border-border"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start gap-3">
                      <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10">
                        {product.primaryMediaId ? (
                          <img
                            alt=""
                            className="size-full object-cover"
                            height={48}
                            loading="lazy"
                            src={getAdminMediaUrl(product.primaryMediaId, {
                              rendition: 'thumbnail',
                            })}
                            width={48}
                          />
                        ) : (
                          <ImageIcon className="size-5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/products/${product.id}`}
                          className="block truncate font-semibold text-sm text-foreground hover:text-primary hover:underline"
                        >
                          {product.title}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {product.displayReference && (
                            <span className="font-mono tabular-nums">
                              {product.displayReference} ·{' '}
                            </span>
                          )}
                          {product.productTypeName ?? 'No Product Type'} · /{product.handle}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <StatusBadge status={product.readinessState} />
                      <StatusBadge status={product.status} />
                      <StatusBadge status={product.publicationStatus} />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                      <span className="font-semibold text-foreground tabular-nums">
                        {productPrice(product)}
                      </span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        <span className="text-foreground font-medium">
                          {formatQuantity(product.availableQuantity)}
                        </span>{' '}
                        available · {product.variantCount ?? 0}{' '}
                        {product.variantCount === 1 ? 'variant' : 'variants'}
                      </span>
                    </div>

                    {product.attention ? (
                      <Link
                        className="block rounded-md bg-warning/10 p-2 text-xs text-warning hover:underline"
                        href={productReadinessResolutionHref(product.id, product.attention.code)}
                      >
                        <span className="font-semibold">Action needed: </span>
                        {product.attention.label} — {product.attention.message}
                      </Link>
                    ) : null}
                  </div>

                  <div className="pt-1">
                    <Button
                      aria-label={`Open ${product.title}`}
                      size="icon-sm"
                      variant="ghost"
                      render={<Link href={`/products/${product.id}`} />}
                    >
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {state === 'ready' && worklist?.items.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center px-5 py-14 text-center">
            <PackagePlus className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
            <h2 className="font-semibold">
              {hasFilters ? 'No Products Match' : 'Create Your First Product'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {hasFilters
                ? 'Clear or change the filters to see more of the catalog.'
                : 'The guided builder covers identity, variants, images, prices, inventory, and publishing.'}
            </p>
            <Button
              className="mt-4"
              render={hasFilters ? undefined : <Link href="/products/new" />}
              onClick={hasFilters ? () => router.replace('/products') : undefined}
            >
              {hasFilters ? 'Clear Filters' : 'Create Product'}
            </Button>
          </div>
        ) : null}
        {state === 'error' ? (
          <div className="px-5 py-14 text-center">
            <p className="font-medium">Products could not be loaded.</p>
            <Button className="mt-3" variant="outline" onClick={() => void load()}>
              Try Again
            </Button>
          </div>
        ) : null}
      </section>
      {worklist && worklist.pagination.totalPages > 1 ? (
        <footer className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {worklist.pagination.totalItems} Products · Page {worklist.pagination.page} of{' '}
            {worklist.pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={page <= 1}
              onClick={() => replaceQuery({ page: String(page - 1) })}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page >= worklist.pagination.totalPages}
              onClick={() => replaceQuery({ page: String(page + 1) })}
            >
              Next
            </Button>
          </div>
        </footer>
      ) : null}
    </ListWorkspace>
  );
}
