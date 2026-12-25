'use client';

import { AccountSupportButton } from '../account-support-button';
import { OrderListSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ShopperOrderPage } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { orderDetailHref, orderHistoryHref } from '../account-routes';
import { ShopperAccountAccess } from '../shopper-account-access';
import {
  formatOrderDate,
  isOrderSessionError,
  ordersApi,
  ordersPath,
  readShopperOrders,
} from './order-api';
import { deliveryLabels } from './order-labels';
import { readCurrentViewState, saveCurrentViewState } from '@/lib/navigation/scroll-memory';
import {
  extractAttributionParams,
  formatNormalizedHref,
  mergeSearchParams,
  replaceUrlInPlace,
} from '@/lib/navigation/url-state';

export function OrderList({ reference, status }: { reference: string; status: string }) {
  const params = new URLSearchParams();
  if (reference) params.set('reference', reference);
  if (status) params.set('status', status);
  const query = params.toString();
  const canonicalPath = orderHistoryHref(reference, status);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.search) return;
    const canonicalSearch = new URL(canonicalPath, window.location.origin).searchParams;
    const attribution = extractAttributionParams(window.location.search);
    replaceUrlInPlace(
      formatNormalizedHref(
        window.location.pathname,
        mergeSearchParams(canonicalSearch, attribution),
        window.location.hash,
      ),
    );
  }, [canonicalPath]);
  return (
    <ShopperAccountAccess
      title="My Orders"
      purpose="see your orders"
      path={canonicalPath}
      section="orders"
    >
      {(partition, recheck) => (
        <Orders key={query} {...{ partition, recheck, reference, status, query }} />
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
}: {
  partition: string;
  recheck: () => void;
  reference: string;
  status: string;
  query: string;
}) {
  const router = useRouter();
  const cacheKey = `orders:${query}`;
  const [page, setPage] = useState<ShopperOrderPage | undefined>(() =>
    accountReadCache().read<ShopperOrderPage>(partition, cacheKey),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const recheckRef = useRef(recheck);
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

    const hydrateOrders = async () => {
      try {
        const firstPage = await readShopperOrders<ShopperOrderPage>(
          `${ordersApi}?${query}`,
          partition,
          abort.signal,
        );
        if (abort.signal.aborted) return;

        // If the cache already holds additional loaded pages for this query,
        // refresh page 1 metadata/statuses without collapsing the user's scroll height.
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
          accountReadCache().write(partition, cacheKey, merged, ticket);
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

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    router.push(orderHistoryHref(form.get('reference'), form.get('status')));
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-4xl font-semibold">My Orders</h1>
        <AccountSupportButton />
      </div>
      <form
        className="mt-6 grid gap-3 sm:grid-cols-[1fr_13rem_auto] sm:items-end"
        onSubmit={filter}
      >
        <label className="grid gap-1 text-sm font-medium">
          Order reference
          <Input
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            defaultValue={reference}
            enterKeyHint="search"
            inputMode="search"
            maxLength={64}
            name="reference"
            spellCheck={false}
            type="search"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Order status
          <Select name="status" defaultValue={status} sizeVariant="lg">
            <option value="">All statuses</option>
            {Object.entries(orderStatusLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="outline">
          Search orders
        </Button>
      </form>
      <div className="mt-6 grid gap-3">
        {page?.orders.map((order) => (
          <article
            key={order.id}
            data-scroll-anchor={`order:${order.id}`}
            className="grid min-w-0 gap-3 rounded-xl border border-border bg-surface-container-lowest p-4 sm:grid-cols-[1.2fr_1fr_auto] sm:items-center sm:gap-5"
          >
            <div className="min-w-0">
              <h2 className="break-words font-semibold">Order {order.number}</h2>
              <p className="text-sm text-on-surface-variant">
                {formatOrderDate(order.placedAt)} · {order.itemCount}{' '}
                {order.itemCount === 1 ? 'item' : 'items'}
              </p>
            </div>
            <div className="text-sm">
              <p className="font-medium">{orderStatusLabel[order.status]}</p>
              <p className="text-on-surface-variant">
                {paymentStatusLabel(order.paymentStatus)} · {deliveryLabels[order.deliveryStatus]}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
              <Money amount={order.total} currency={order.currency} className="font-semibold" />
              <Link
                href={orderDetailHref(order.id, { history: orderHistoryHref(reference, status) })}
                prefetch={false}
                className="inline-flex min-h-12 items-center font-semibold text-primary underline"
                aria-label={`View order ${order.number}`}
              >
                View order
              </Link>
            </div>
          </article>
        ))}
        {busy &&
          (page ? (
            <p role="status">Checking your orders…</p>
          ) : (
            <OrderListSkeleton label="Loading your orders…" />
          ))}
        {error && (
          <div role="alert" className="space-y-2">
            <p>{error}</p>
            <Button variant="outline" onClick={() => void load(page?.nextCursor ?? undefined)}>
              Try again
            </Button>
          </div>
        )}
        {page?.orders.length === 0 && !busy && !error && (
          <div className="rounded-xl border border-border p-6">
            <h2 className="font-semibold">
              {query ? 'No orders match your search' : 'No orders yet'}
            </h2>
            {query ? (
              <Link
                href={ordersPath}
                className="inline-flex min-h-12 items-center text-primary underline"
              >
                Clear filters
              </Link>
            ) : (
              <Link
                href="/shop"
                className="inline-flex min-h-12 items-center text-primary underline"
              >
                Browse the shop
              </Link>
            )}
          </div>
        )}
        {page?.nextCursor && !error && (
          <div>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => void load(page.nextCursor ?? undefined)}
            >
              Load more
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
