'use client';

import { ArrowLeft, Gift, Printer } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import type { OrderDetailDto, OrderWorkspaceDto } from '@maevelle/contracts';

import { OrderGiftPackingSlip } from '@/components/orders/order-gift-packing-slip';
import { OrderPrintableInvoice } from '@/components/orders/order-printable-invoice';
import { toLegacyOrderDetailDto } from '@/components/orders/workspace/order-adapter';
import { formatOrderMoney } from '@/components/orders/workspace/order-formatters';
import { Button } from '@/components/ui/button';
import { AdminPage, EmptyState, ErrorState, LoadingState } from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';

const MAX_BATCH_PRINT = 50;

export function BatchOrderPrint() {
  const searchParams = useSearchParams();
  const ids = useMemo(() => {
    const raw = searchParams.get('ids') ?? '';
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).slice(0, MAX_BATCH_PRINT);
  }, [searchParams]);

  const [orders, setOrders] = useState<readonly OrderDetailDto[]>([]);
  const [failedCount, setFailedCount] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [forceGiftSlip, setForceGiftSlip] = useState(false);

  useEffect(() => {
    if (ids.length === 0) {
      setOrders([]);
      setState('ready');
      return;
    }
    const controller = new AbortController();
    setState('loading');
    setFailedCount(0);
    setErrorMessage('');

    void Promise.allSettled(
      ids.map((id) =>
        fetchApiData<OrderWorkspaceDto>(
          `/admin/orders/${encodeURIComponent(id)}/workspace`,
          { signal: controller.signal },
        ),
      ),
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const loaded: OrderDetailDto[] = [];
        let failures = 0;
        for (const result of results) {
          if (result.status === 'fulfilled') {
            loaded.push(toLegacyOrderDetailDto(result.value));
          } else {
            failures += 1;
          }
        }
        setOrders(loaded);
        setFailedCount(failures);
        if (loaded.length === 0 && failures > 0) {
          setErrorMessage('None of the selected orders could be loaded.');
          setState('error');
        } else {
          setState('ready');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load orders for print.');
        setState('error');
      });

    return () => controller.abort();
  }, [ids]);

  if (ids.length === 0) {
    return (
      <AdminPage variant="narrow">
        <EmptyState
          icon={Printer}
          title="No orders selected for printing"
          description="Select one or more orders on the Orders page and click Print."
          action={
            <Button render={<Link href="/orders" />} nativeButton={false} variant="outline">
              <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
              Back to Orders
            </Button>
          }
        />
      </AdminPage>
    );
  }

  return (
    <>
      <AdminPage variant="standard" className="print:hidden space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Button
                render={<Link href="/orders" />}
                nativeButton={false}
                variant="ghost"
                size="sm"
              >
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Orders
              </Button>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Batch Print Queue ({orders.length})
            </h1>
            <p className="text-xs text-muted-foreground">
              Gift orders with hidden parcel prices automatically print a price-redacted gift slip.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={forceGiftSlip ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setForceGiftSlip((prev) => !prev)}
            >
              <Gift className="mr-1.5 size-3.5" aria-hidden="true" />
              {forceGiftSlip ? 'Gift slips for all' : 'Auto gift slips'}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={state !== 'ready' || orders.length === 0}
              onClick={() => window.print()}
            >
              <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
              Print {orders.length} document{orders.length === 1 ? '' : 's'}
            </Button>
          </div>
        </div>

        {state === 'loading' ? (
          <LoadingState message="Preparing printable invoices and slips…" />
        ) : state === 'error' ? (
          <ErrorState title="Could not prepare print batch" message={errorMessage} />
        ) : (
          <div className="space-y-3">
            {failedCount > 0 ? (
              <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-foreground">
                {failedCount} selected order(s) could not be loaded and were skipped.
              </div>
            ) : null}
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {orders.map((order) => {
                const useGiftSlip =
                  forceGiftSlip || Boolean(order.isGift && order.hidePricesOnParcel);
                return (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-mono tabular-nums font-semibold text-foreground">
                        {order.displayReference ?? order.orderNumber}
                      </span>
                      <span className="ml-2 text-muted-foreground">
                        {order.customerName || 'Guest'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-medium">
                        {useGiftSlip ? 'Gift packing slip' : 'Invoice & packing slip'}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-foreground">
                        {useGiftSlip ? 'Prices hidden' : formatOrderMoney(order.total, order.currency)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </AdminPage>

      <div className="hidden print:block">
        {orders.map((order) => {
          const useGiftSlip =
            forceGiftSlip || Boolean(order.isGift && order.hidePricesOnParcel);
          return (
            <div key={order.id} className="print:break-after-page last:print:break-after-auto">
              {useGiftSlip ? (
                <OrderGiftPackingSlip order={order} />
              ) : (
                <OrderPrintableInvoice order={order} />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
