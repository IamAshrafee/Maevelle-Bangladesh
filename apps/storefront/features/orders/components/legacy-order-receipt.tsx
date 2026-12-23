'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { LegacyOrderReceiptDto } from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { ClockIcon, PackageCheckIcon, RefreshCwIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import { orderStatusLabel, paymentStatusLabel } from '@/features/checkout/placement-labels';
import { formatMoney } from '@/lib/format/money';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import {
  SHOPPER_TRANSITION_EVENT,
  SHOPPER_TRANSITION_STORAGE,
  SHOPPER_AUTH_STORAGE,
} from '@/lib/auth/shopper-transitions';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';
import { CopyOrderButton } from './copy-order-button';

function formatOrderStatus(value: string): string {
  return Object.hasOwn(orderStatusLabel, value)
    ? orderStatusLabel[value as keyof typeof orderStatusLabel]
    : value;
}

export function LegacyOrderReceipt() {
  const [receipt, setReceipt] = useState<LegacyOrderReceiptDto | null>(null),
    [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  const reload = useRef<() => void>(() => undefined);
  useEffect(() => {
    let generation = 0,
      active: AbortController | undefined,
      hold = false,
      hasReceipt = false;
    async function load(silent = false) {
      const epoch = ++generation;
      active?.abort();
      active = new AbortController();
      if (!silent || !hasReceipt) {
        setReceipt(null);
        setLoading(true);
      }
      setFailed(false);
      if (hold || document.visibilityState === 'hidden') {
        setLoading(false);
        return;
      }
      try {
        const result = await requestWithDeadline<LegacyOrderReceiptDto>(
          '/api/storefront/v1/orders/confirmation',
          { signal: active.signal, cache: 'no-store' },
        );
        if (epoch !== generation) return;
        if (
          !result ||
          typeof result.orderNumber !== 'string' ||
          typeof result.total !== 'string' ||
          !/^\d+(?:\.\d{1,4})?$/.test(result.total) ||
          typeof result.currency !== 'string' ||
          !/^[A-Z]{3}$/.test(result.currency) ||
          typeof result.status !== 'string' ||
          !result.payment ||
          typeof result.payment.status !== 'string' ||
          !Array.isArray(result.lines) ||
          result.lines.some(
            (line) =>
              !line ||
              typeof line.id !== 'string' ||
              typeof line.productTitle !== 'string' ||
              typeof line.quantity !== 'string',
          )
        )
          throw new Error('Invalid receipt');
        hasReceipt = true;
        setReceipt(result);
      } catch {
        if (epoch === generation && (!silent || !hasReceipt)) setFailed(true);
      } finally {
        if (epoch === generation) setLoading(false);
      }
    }
    reload.current = () => void load();
    void load();
    const events = new AbortController(),
      options = { signal: events.signal };
    addEventListener(
      SHOPPER_TRANSITION_EVENT,
      (event) => {
        hold = (event as CustomEvent<{ phase: string }>).detail.phase === 'begin';
        void load();
      },
      options,
    );
    addEventListener(
      'storage',
      (event) => {
        if ([SHOPPER_TRANSITION_STORAGE, SHOPPER_AUTH_STORAGE].includes(event.key ?? '')) {
          try {
            hold =
              event.key === SHOPPER_TRANSITION_STORAGE &&
              JSON.parse(event.newValue ?? '{}').phase === 'begin';
          } catch {
            hold = false;
          }
          void load();
        }
      },
      options,
    );
    subscribeReturnRevalidation({
      minIntervalMs: 15_000,
      signal: events.signal,
      onReturn: () => void load(true),
    });
    return () => {
      generation++;
      active?.abort();
      events.abort();
    };
  }, []);

  return (
    <main className="min-h-[60vh] bg-surface">
      <Container className="py-8 sm:py-12 md:py-14">
        <div className="mx-auto w-full max-w-2xl rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-8">
          <header className="flex flex-col items-center space-y-3 text-center">
            <span
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-full bg-surface-container-low text-primary"
            >
              {loading ? (
                <Spinner size="md" variant="primary" />
              ) : receipt ? (
                <PackageCheckIcon size={24} />
              ) : (
                <ClockIcon size={24} />
              )}
            </span>
            <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.125rem]">
              Your existing order
            </h1>
            {receipt && <CopyOrderButton orderNumber={receipt.orderNumber} />}
          </header>

          <div className="mt-6">
            {loading ? (
              <p role="status" className="text-center text-body-sm text-on-surface-variant">
                Checking authorized order access…
              </p>
            ) : !receipt ? (
              <div className="space-y-4 text-center">
                <p
                  role={failed ? 'alert' : 'status'}
                  className="mx-auto max-w-md text-body-sm leading-relaxed text-on-surface-variant"
                >
                  Order details are unavailable for this browser session. No order confirmation can
                  be shown. Use Track order with your order details, or contact Maevelle if you need
                  help with an existing order.
                </p>
                <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                  <Button
                    className="min-h-11 w-full rounded-full px-6 sm:w-auto"
                    variant="outline"
                    onClick={() => reload.current()}
                  >
                    <RefreshCwIcon aria-hidden="true" size={14} />
                    <span>Check access again</span>
                  </Button>
                  <Link
                    href="/orders/track"
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
                  >
                    Track order
                  </Link>
                </div>
              </div>
            ) : (
              <section aria-label="Authorized order receipt" className="space-y-5">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 rounded-2xl bg-surface-container-low/70 p-4 text-body-sm sm:p-5">
                  <dt className="text-on-surface-variant">Order status</dt>
                  <dd className="text-right font-semibold text-on-surface">
                    {formatOrderStatus(receipt.status)}
                  </dd>
                  <dt className="text-on-surface-variant">Payment status</dt>
                  <dd className="text-right font-semibold text-on-surface">
                    {paymentStatusLabel(receipt.payment.status)}
                  </dd>
                  <dt className="border-t border-border-subtle pt-2.5 font-semibold text-on-surface">
                    Order total
                  </dt>
                  <dd className="border-t border-border-subtle pt-2.5 text-right text-price-md font-semibold tabular-nums text-on-surface">
                    {formatMoney(receipt.total, receipt.currency)}
                  </dd>
                </dl>

                <div className="space-y-2.5">
                  <h2 className="text-label-sm font-semibold tracking-[0.1em] text-on-surface-variant uppercase">
                    Items
                  </h2>
                  <ul
                    className="divide-y divide-border-subtle rounded-2xl border border-border-subtle px-4"
                    aria-label="Order items"
                  >
                    {receipt.lines.map((line) => (
                      <li
                        key={line.id}
                        className="flex items-center justify-between gap-3 py-3 text-body-sm"
                      >
                        <span className="min-w-0 font-medium text-on-surface">
                          {line.productTitle}
                        </span>
                        <span className="shrink-0 rounded-full bg-surface-container-low px-2.5 py-0.5 text-caption font-semibold tabular-nums text-on-surface-variant">
                          Qty {line.quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="text-center text-caption text-on-surface-variant">
                  This is an existing order record. It does not confirm a new purchase.
                </p>
              </section>
            )}
          </div>

          <footer className="mt-6 flex flex-col items-stretch justify-center gap-2.5 border-t border-border-subtle pt-5 sm:flex-row sm:items-center sm:gap-3">
            <Link
              href="/shop"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Continue shopping
            </Link>
            <Link
              href="/cart"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-border-strong bg-surface-container-lowest px-6 text-label-md font-semibold text-on-surface transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Return to your bag
            </Link>
          </footer>
        </div>
      </Container>
    </main>
  );
}
