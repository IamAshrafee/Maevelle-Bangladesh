'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ShopperOrderPage, ShopperOrderSummary } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { Badge } from '@/components/ui/badge';
import { ChevronRightIcon, ReceiptIcon } from '@/components/ui/icons';
import { accountReadCache } from '@/features/account/account-read-cache';
import { orderDetailHref, ordersPath } from '@/features/account/account-routes';
import {
  formatOrderDate,
  isOrderSessionError,
  ordersApi,
  readShopperOrders,
} from '@/features/account/orders/order-api';
import {
  deliveryLabels,
  deliveryStatusBadgeVariant,
  orderStatusBadgeVariant,
} from '@/features/account/orders/order-labels';
import { orderStatusLabel } from '@/features/checkout/placement-labels';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

const MAX_RECENT_ORDERS = 5;
const RECENT_ORDERS_CACHE_KEY = 'orders:recent';

export function AccountRecentOrdersCard({
  onHasOrdersChange,
}: {
  readonly onHasOrdersChange?: ((hasOrders: boolean) => void) | undefined;
}) {
  const { scope, check } = useShopperAuthority();
  const partition = scope.status === 'account' ? scope.partition : null;
  const [entry, setEntry] = useState<{
    partition: string;
    orders: readonly ShopperOrderSummary[];
  } | null>(null);

  useEffect(() => {
    if (!partition) {
      setEntry(null);
      return;
    }
    const cache = accountReadCache();
    cache.authorize(partition);
    // Prefer an already-cached OrderList page (which may hold multiple pages) without
    // ever overwriting 'orders:' with a single page-1 snapshot (#1 cache truncation fix).
    const listCached = cache.read<ShopperOrderPage>(partition, 'orders:');
    const recentCached = cache.read<ShopperOrderPage>(partition, RECENT_ORDERS_CACHE_KEY);
    const cached = listCached ?? recentCached;
    if (cached) {
      setEntry({ partition, orders: cached.orders.slice(0, MAX_RECENT_ORDERS) });
      return;
    }
    const abort = new AbortController();
    const ticket = cache.ticket();
    void readShopperOrders<ShopperOrderPage>(`${ordersApi}?`, partition, abort.signal)
      .then((page) => {
        if (abort.signal.aborted) return;
        cache.write(partition, RECENT_ORDERS_CACHE_KEY, page, ticket);
        setEntry({ partition, orders: page.orders.slice(0, MAX_RECENT_ORDERS) });
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(error)) {
          setEntry(null);
          void check();
        }
        // Otherwise keep the guest lookup form usable without noisy errors.
      });
    return () => abort.abort();
  }, [check, partition]);

  const hasOrders = Boolean(
    partition && entry && entry.partition === partition && entry.orders.length > 0,
  );

  useEffect(() => {
    onHasOrdersChange?.(hasOrders);
  }, [hasOrders, onHasOrdersChange]);

  if (!hasOrders || !entry) {
    return null;
  }

  return (
    <section
      aria-labelledby="track-recent-orders-heading"
      className="w-full rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptIcon aria-hidden="true" className="text-primary" size={18} />
          <h2
            id="track-recent-orders-heading"
            className="font-serif text-lg font-semibold text-on-surface sm:text-xl"
          >
            Your recent orders
          </h2>
        </div>
        <Link
          href={ordersPath}
          className="inline-flex min-h-9 items-center text-caption font-semibold text-primary underline-offset-4 hover:underline"
        >
          View all orders
        </Link>
      </div>

      <ul className="divide-y divide-border-subtle">
        {entry.orders.map((order) => (
          <li key={order.id}>
            <Link
              href={orderDetailHref(order.id)}
              className="group flex min-h-14 items-center justify-between gap-3 py-3 transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="truncate text-body-sm font-semibold tabular-nums text-on-surface group-hover:text-primary">
                    Order {order.displayReference ?? order.number}
                  </p>
                  <Money
                    amount={order.total}
                    currency={order.currency}
                    className="shrink-0 text-body-sm font-semibold tabular-nums text-on-surface"
                  />
                </div>
                <p className="text-caption tabular-nums text-on-surface-variant">
                  {formatOrderDate(order.placedAt)} · {order.itemCount}{' '}
                  {order.itemCount === 1 ? 'item' : 'items'}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <Badge variant={orderStatusBadgeVariant[order.status]}>
                    {orderStatusLabel[order.status]}
                  </Badge>
                  {order.status !== 'CANCELLED' && (
                    <Badge variant={deliveryStatusBadgeVariant[order.deliveryStatus]}>
                      {deliveryLabels[order.deliveryStatus]}
                    </Badge>
                  )}
                  {order.isGift && <Badge variant="brand">Gift</Badge>}
                </div>
              </div>
              <ChevronRightIcon
                aria-hidden="true"
                size={16}
                className="shrink-0 text-on-surface-variant/70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
