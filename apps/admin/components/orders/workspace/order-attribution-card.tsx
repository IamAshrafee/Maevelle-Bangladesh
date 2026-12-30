'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Clock, Info } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

import {
  channelLabel,
  formatAddressLines,
  formatDurationHours,
  formatDurationMinutes,
  formatOrderDateTime,
  formatOrderMoney,
} from './order-formatters';
import { InfoHint } from './info-hint';

export function OrderAttributionCard({ order }: { readonly order: OrderWorkspaceDto }) {
  const [billingOpen, setBillingOpen] = useState(false);
  const { sla } = order;

  return (
    <section
      className="rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="attribution-heading"
    >
      <div className="flex items-center gap-2 border-b border-border px-5 py-4">
        <Info className="size-4 text-muted-foreground" aria-hidden="true" />
        <h2 id="attribution-heading" className="text-sm font-semibold text-foreground">
          Order Details & Timing
        </h2>
      </div>

      <div className="space-y-4 p-5 text-xs">
        <dl className="space-y-2">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Channel</dt>
            <dd className="font-medium text-foreground">{channelLabel(order.salesChannel)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Source</dt>
            <dd className="font-medium text-foreground">{channelLabel(order.source)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Currency</dt>
            <dd className="font-mono text-foreground">{order.currency}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="flex items-center gap-1 text-muted-foreground">
              Version
              <InfoHint text="Optimistic concurrency version. Protects against two staff overwriting each other's changes." />
            </dt>
            <dd className="font-mono tabular-nums text-muted-foreground">v{order.version}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Last updated</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderDateTime(order.updatedAt)}
            </dd>
          </div>
          {order.deliveryPricingSnapshot ? (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Delivery pricing</dt>
              <dd className="text-right font-mono tabular-nums text-foreground">
                {formatOrderMoney(order.deliveryPricingSnapshot.amount, order.currency)}{' '}
                <span className="font-sans text-muted-foreground">
                  ({order.deliveryPricingSnapshot.pricingSource.replaceAll('_', ' ').toLowerCase()})
                </span>
              </dd>
            </div>
          ) : null}
        </dl>

        {/* Lifecycle SLA timings */}
        <div className="space-y-2 border-t border-border pt-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Clock className="size-3" aria-hidden="true" />
            Cycle Times
            <InfoHint text="Elapsed durations between order milestones: placed → confirmed → first fulfillment → dispatched → delivered/completed." />
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-muted/40 px-2.5 py-2">
              <p className="text-[10px] text-muted-foreground">To confirm</p>
              <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {formatDurationMinutes(sla.confirmMinutes)}
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 px-2.5 py-2">
              <p className="text-[10px] text-muted-foreground">To pack</p>
              <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {formatDurationMinutes(sla.packMinutes)}
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 px-2.5 py-2">
              <p className="text-[10px] text-muted-foreground">In transit</p>
              <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {formatDurationHours(sla.transitHours)}
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 px-2.5 py-2">
              <p className="text-[10px] text-muted-foreground">Total cycle</p>
              <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {formatDurationHours(sla.totalCycleHours)}
              </p>
            </div>
          </div>
        </div>

        {/* Billing address progressive disclosure */}
        {order.billingAddress ? (
          <Collapsible open={billingOpen} onOpenChange={setBillingOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between border-t border-border pt-3 text-left font-medium text-muted-foreground hover:text-foreground cursor-pointer">
              <span>Billing Address</span>
              {billingOpen ? (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="size-3.5" aria-hidden="true" />
              )}
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2 space-y-0.5 text-muted-foreground">
              <p className="font-medium text-foreground">{order.billingAddress.recipientName}</p>
              <p className="font-mono tabular-nums">{order.billingAddress.phone}</p>
              {formatAddressLines(order.billingAddress).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>
    </section>
  );
}
