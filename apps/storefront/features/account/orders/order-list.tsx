'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ShopperOrderPage } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CategoryPill } from '@/components/ui/chip';
import { ChevronRightIcon, ReceiptIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { ScrollRailFades, useScrollRailEdges } from '@/components/ui/scroll-rail-fades';
import { SearchInput } from '@/components/ui/search-input';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { readCurrentViewState, saveCurrentViewState } from '@/lib/navigation/scroll-memory';
import {
  extractAttributionParams,
  formatNormalizedHref,
  mergeSearchParams,
  replaceUrlInPlace,
} from '@/lib/navigation/url-state';
import { AccountEmptyState } from '../account-empty-state';
import { OrderListSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { orderDetailHref, orderFilters, orderHistoryHref } from '../account-routes';
import { AccountSupportButton } from '../account-support-button';
import { ShopperAccountAccess } from '../shopper-account-access';
import {
  formatOrderDate,
  isOrderSessionError,
  ordersApi,
  readShopperOrders,
} from './order-api';
import {
  deliveryLabels,
  deliveryStatusBadgeVariant,
  orderStatusBadgeVariant,
  paymentStatusBadgeVariant,
} from './order-labels';

const statusChips = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'ON_HOLD', label: 'On hold' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

export function OrderList({ reference, status }: { reference: string; status: string }) {
  const [filters, setFilters] = useState(() => orderFilters(reference, status));

  // Keep client filters aligned if initial server props change or browser traverses history.
  useEffect(() => {
    setFilters(orderFilters(reference, status));
  }, [reference, status]);

  useEffect(() => {
    const onPopState = () => {
      const search = new URLSearchParams(window.location.search);
      setFilters(orderFilters(search.get('reference'), search.get('status')));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const params = new URLSearchParams();
  if (filters.reference) params.set('reference', filters.reference);
  if (filters.status) params.set('status', filters.status);
  const query = params.toString();
  const canonicalPath = orderHistoryHref(filters.reference, filters.status);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const canonicalSearch = new URL(canonicalPath, window.location.origin).searchParams;
    const attribution = extractAttributionParams(window.location.search);
    const nextHref = formatNormalizedHref(
      window.location.pathname,
      mergeSearchParams(canonicalSearch, attribution),
      window.location.hash,
    );
    const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currentHref) replaceUrlInPlace(nextHref);
  }, [canonicalPath]);

  return (
    <ShopperAccountAccess
      title="My Orders"
      purpose="see your orders"
      path={canonicalPath}
      section="orders"
    >
      {(partition, recheck) => (
        <Orders
          partition={partition}
          recheck={recheck}
          reference={filters.reference}
          status={filters.status}
          query={query}
          onFilterChange={(nextRef, nextStatus) => setFilters(orderFilters(nextRef, nextStatus))}
        />
      )}
    </ShopperAccountAccess>
  );
}

function Orders({
  partition,
  recheck,
  reference,
  status,
  query,
  onFilterChange,
}: {
  partition: string;
  recheck: () => void;
  reference: string;
  status: string;
  query: string;
  onFilterChange: (reference: string, status: string) => void;
}) {
  const cacheKey = `orders:${query}`;
  const [page, setPage] = useState<ShopperOrderPage | undefined>(() =>
    accountReadCache().read<ShopperOrderPage>(partition, cacheKey),
  );
  const [searchValue, setSearchValue] = useState(reference);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const recheckRef = useRef(recheck);
  const railRef = useRef<HTMLDivElement>(null);
  const { overflow: railOverflow } = useScrollRailEdges(railRef, status);
  const loadedPagesRef = useRef<number | null>(null);

  if (loadedPagesRef.current === null) {
    const saved = readCurrentViewState<{ orderPages?: number; orderQuery?: string }>();
    loadedPagesRef.current =
      saved?.orderQuery === query && typeof saved.orderPages === 'number' && saved.orderPages > 1
        ? Math.min(saved.orderPages, 5)
        : 1;
  }

  useEffect(() => {
    recheckRef.current = recheck;
  }, [recheck]);

  useEffect(() => {
    setSearchValue(reference);
  }, [reference]);

  useEffect(() => {
    const cached = accountReadCache().read<ShopperOrderPage>(partition, cacheKey);
    // Keep already-rendered orders visible while fetching uncached filters to prevent flicker.
    if (cached) setPage(cached);
    setError('');
    setBusy(true);
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    controller.current = abort;
    const savedView = readCurrentViewState<{ orderPages?: number; orderQuery?: string }>();
    const targetPages =
      savedView?.orderQuery === query &&
      typeof savedView.orderPages === 'number' &&
      savedView.orderPages > 1
        ? Math.min(savedView.orderPages, 5)
        : 1;
    // Reset tracked page depth whenever switching filters via client state.
    loadedPagesRef.current = targetPages;

    const hydrateOrders = async () => {
      try {
        const firstPage = await readShopperOrders<ShopperOrderPage>(
          `${ordersApi}?${query}`,
          partition,
          abort.signal,
        );
        if (abort.signal.aborted) return;

        let merged: ShopperOrderPage = firstPage;
        const cached = accountReadCache().read<ShopperOrderPage>(partition, cacheKey);
        if (cached && cached.orders.length > firstPage.orders.length) {
          const freshById = new Map(firstPage.orders.map((order) => [order.id, order]));
          const freshIds = new Set(freshById.keys());
          const tail = cached.orders.filter((order) => !freshIds.has(order.id));
          merged = {
            ...firstPage,
            orders: [...firstPage.orders, ...tail],
            nextCursor: cached.nextCursor,
          };
          loadedPagesRef.current = Math.max(loadedPagesRef.current ?? 1, targetPages);
        } else if (targetPages > 1 && firstPage.nextCursor) {
          let cursor: string | null = firstPage.nextCursor;
          let count = 1;
          const seenIds = new Set(firstPage.orders.map((order) => order.id));
          const orders = [...firstPage.orders];
          while (cursor && count < targetPages && !abort.signal.aborted) {
            const params = new URLSearchParams(query);
            params.set('cursor', cursor);
            const nextPage = await readShopperOrders<ShopperOrderPage>(
              `${ordersApi}?${params}`,
              partition,
              abort.signal,
            );
            if (abort.signal.aborted) return;
            for (const order of nextPage.orders) {
              if (!seenIds.has(order.id)) {
                seenIds.add(order.id);
                orders.push(order);
              }
            }
            cursor = nextPage.nextCursor;
            count += 1;
          }
          merged = { ...firstPage, orders, nextCursor: cursor };
          loadedPagesRef.current = count;
        }

        if (!abort.signal.aborted) {
          accountReadCache().write(partition, 'orders:' + query, merged, ticket);
          setPage(merged);
        }
      } catch (failure: unknown) {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(failure)) recheckRef.current();
        else setError('Your orders could not be loaded.');
      } finally {
        if (!abort.signal.aborted) {
          setBusy(false);
          controller.current = null;
        }
      }
    };

    void hydrateOrders();
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, [partition, query, cacheKey]);

  async function load(cursor?: string) {
    if (controller.current) return;
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    controller.current = abort;
    const params = new URLSearchParams(query);
    if (cursor) params.set('cursor', cursor);
    setError('');
    setBusy(true);
    try {
      const data = await readShopperOrders<ShopperOrderPage>(
        `${ordersApi}?${params}`,
        partition,
        abort.signal,
      );
      if (!abort.signal.aborted) {
        setPage((current) => {
          const next =
            cursor && current ? { ...data, orders: [...current.orders, ...data.orders] } : data;
          accountReadCache().write(partition, cacheKey, next, ticket);
          if (cursor && current) {
            loadedPagesRef.current = Math.min((loadedPagesRef.current ?? 1) + 1, 5);
            saveCurrentViewState({ orderQuery: query, orderPages: loadedPagesRef.current });
          } else {
            loadedPagesRef.current = 1;
          }
          return next;
        });
      }
    } catch (failure) {
      if (abort.signal.aborted) return;
      if (isOrderSessionError(failure)) {
        setPage(undefined);
        recheck();
      } else
        setError(cursor ? 'More orders could not be loaded.' : 'Your orders could not be loaded.');
    } finally {
      if (!abort.signal.aborted) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  function applyFilters(nextReference: string, nextStatus: string) {
    onFilterChange(nextReference, nextStatus);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters(searchValue, status);
  }

  return (
    <>
      <TopProgressActivity active={busy && Boolean(page)} activeLabel="Checking your orders…" />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="hidden font-serif text-headline-lg font-semibold text-on-surface lg:block">
          My Orders
        </h1>
        <div className="hidden" aria-hidden="true" />
      </div>

      {/* Low-profile editorial filter bar: segmented status chips + compact inline search */}
      <div className="mb-5 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1">
            <div
              ref={railRef}
              role="group"
              aria-label="Filter orders by status"
              data-scroll-rail=""
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
            >
              {statusChips.map((chip) => (
                <CategoryPill
                  key={chip.value || 'all'}
                  active={status === chip.value}
                  onClick={() => applyFilters(searchValue, chip.value)}
                >
                  {chip.label}
                </CategoryPill>
              ))}
            </div>
            <ScrollRailFades overflow={railOverflow} />
          </div>

          <form role="search" className="w-full shrink-0 sm:w-60" onSubmit={handleSearchSubmit}>
            <SearchInput
              aria-label="Search by order number"
              autoCapitalize="characters"
              className="tabular-nums"
              maxLength={64}
              name="reference"
              onClear={() => {
                setSearchValue('');
                if (reference) applyFilters('', status);
              }}
              onValueChange={(next) => setSearchValue(next)}
              placeholder="Order number…"
              sizeVariant="sm"
              value={searchValue}
            />
          </form>
        </div>
      </div>

      {/* Order Cards List */}
      <div className="grid gap-3">
        {page?.orders.map((order) => (
          <IntentPrefetchLink
            key={order.id}
            data-scroll-anchor={`order:${order.id}`}
            href={orderDetailHref(order.id, { history: orderHistoryHref(reference, status) })}
            className="group block rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 transition-colors duration-150 press-card hover:border-border focus-visible:outline-2 focus-visible:outline-focus sm:p-5"
          >
            <div className="flex items-start gap-3.5 sm:items-center sm:gap-4">
              {/* Product Thumbnail Stack */}
              <div data-press-media="" className="flex shrink-0 -space-x-2.5" aria-hidden="true">
                {(order.previewItems?.length ? order.previewItems.slice(0, 3) : [null]).map(
                  (item, idx) => (
                    <div
                      key={`${order.id}-thumb-${idx}`}
                      className="size-12 overflow-hidden rounded-xl border-2 border-surface-container-lowest bg-surface-container-low sm:size-13"
                    >
                      {item?.thumbnailUrl ? (
                        <StorefrontImage
                          alt={item.title}
                          className="size-full object-cover"
                          height={52}
                          src={item.thumbnailUrl}
                          width={52}
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-on-surface-variant/60">
                          <ShoppingBagIcon size={16} />
                        </div>
                      )}
                    </div>
                  ),
                )}
              </div>

              {/* Order Meta & Status Badges */}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h2 className="min-w-0 break-words text-body-md font-semibold tabular-nums text-on-surface">
                    Order {order.displayReference ?? order.number}
                  </h2>
                  <Money
                    amount={order.total}
                    currency={order.currency}
                    className="shrink-0 text-body-md font-semibold tabular-nums text-on-surface"
                  />
                </div>
                <p className="mt-0.5 text-caption text-on-surface-variant tabular-nums">
                  {formatOrderDate(order.placedAt)} · {order.itemCount}{' '}
                  {order.itemCount === 1 ? 'item' : 'items'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant={orderStatusBadgeVariant[order.status]}>
                    {orderStatusLabel[order.status]}
                  </Badge>
                  {order.status !== 'CANCELLED' && (
                    <Badge variant={deliveryStatusBadgeVariant[order.deliveryStatus]}>
                      {deliveryLabels[order.deliveryStatus]}
                    </Badge>
                  )}
                  <Badge variant={paymentStatusBadgeVariant(order.paymentStatus)}>
                    {paymentStatusLabel(order.paymentStatus)}
                  </Badge>
                  {order.isGift && <Badge variant="brand">Gift</Badge>}
                </div>
              </div>

              {/* Chevron */}
              <ChevronRightIcon
                size={18}
                className="mt-1 shrink-0 text-on-surface-variant/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary sm:mt-0"
              />
            </div>
          </IntentPrefetchLink>
        ))}

        {busy && !page && <OrderListSkeleton label="Loading your orders…" />}

        {error && (
          <Notice
            variant="danger"
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void load(page?.nextCursor ?? undefined)}
              >
                Try again
              </Button>
            }
          >
            {error}
          </Notice>
        )}

        {page?.orders.length === 0 && !busy && !error && (
          <AccountEmptyState
            icon={<ReceiptIcon size={22} />}
            title={query ? 'No matching orders' : 'No orders yet'}
            description={
              query
                ? 'Try clearing your status filter or checking the order number.'
                : 'When you place an order with Maevelle, it will appear here with live delivery tracking and receipts.'
            }
            actions={
              query ? (
                <Button variant="outline" onClick={() => applyFilters('', '')}>
                  Clear filters
                </Button>
              ) : (
                <IntentPrefetchLink
                  href="/shop"
                  className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-body-sm font-semibold text-on-primary press-cta focus-visible:outline-2 focus-visible:outline-focus"
                >
                  Explore collection
                </IntentPrefetchLink>
              )
            }
          />
        )}

        {page?.nextCursor && !error && (
          <div className="mt-2 flex justify-center">
            <Button
              disabled={busy}
              loading={busy}
              variant="outline"
              className="rounded-full"
              onClick={() => void load(page.nextCursor ?? undefined)}
            >
              Load more orders
            </Button>
          </div>
        )}
      </div>

      <div className="mt-6 lg:hidden">
        <AccountSupportButton />
      </div>
    </>
  );
}
