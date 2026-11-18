'use client';

import { Banknote, CheckCircle, Clock, Coins, ShoppingBag, TrendingUp } from 'lucide-react';
import type { CustomerDetailDto } from '@maevelle/contracts';

import {
  Stats,
  StatsCard,
  StatsDescription,
  StatsTitle,
  StatsValue,
} from '@/components/ui/stats';

interface CustomerMetricsStripProps {
  readonly customer: CustomerDetailDto;
}

function formatBdt(amount: string | number | null | undefined): string {
  const numeric = Number(amount ?? 0);
  return new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency: 'BDT',
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function CustomerMetricsStrip({ customer }: CustomerMetricsStripProps) {
  const m = customer.commerceMetrics;
  const lastOrderFormatted = m.lastOrderAt
    ? new Intl.DateTimeFormat('en-BD', {
        dateStyle: 'medium',
      }).format(new Date(m.lastOrderAt))
    : 'No orders yet';

  return (
    <Stats
      aria-label="Customer Commerce Summary"
      className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 rounded-xl border border-border shadow-2xs"
    >
      {/* 1. Lifetime Order Value */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Lifetime Spend</StatsTitle>
          <Banknote className="size-4 text-emerald-600" aria-hidden="true" />
        </div>
        <StatsValue>{formatBdt(m.lifetimeOrderValue)}</StatsValue>
        <StatsDescription>Net merchandise + delivery</StatsDescription>
      </StatsCard>

      {/* 2. Total Orders */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Total Orders</StatsTitle>
          <ShoppingBag className="size-4 text-primary" aria-hidden="true" />
        </div>
        <StatsValue>{m.totalOrders}</StatsValue>
        <StatsDescription className="flex items-center gap-1.5 font-mono tabular-nums">
          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
            {m.deliveredOrders ?? 0} delivered
          </span>
          <span>·</span>
          <span className="text-rose-600 dark:text-rose-400 font-medium">
            {m.cancelledOrders} cancelled
          </span>
        </StatsDescription>
      </StatsCard>

      {/* 3. Collected Amount */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Collected</StatsTitle>
          <CheckCircle className="size-4 text-emerald-600" aria-hidden="true" />
        </div>
        <StatsValue className="text-emerald-700 dark:text-emerald-400">
          {formatBdt(m.collectedAmount)}
        </StatsValue>
        <StatsDescription>Settled payments & COD</StatsDescription>
      </StatsCard>

      {/* 4. Outstanding / Due */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Outstanding</StatsTitle>
          <Coins className="size-4 text-amber-600" aria-hidden="true" />
        </div>
        <StatsValue className="text-amber-700 dark:text-amber-400">
          {formatBdt(m.outstandingAmount)}
        </StatsValue>
        <StatsDescription>Pending in-transit / COD</StatsDescription>
      </StatsCard>

      {/* 5. Average Order Value */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Avg Order Value</StatsTitle>
          <TrendingUp className="size-4 text-blue-600" aria-hidden="true" />
        </div>
        <StatsValue>
          {formatBdt(
            m.averageOrderValue ??
              (m.totalOrders > 0 ? Number(m.lifetimeOrderValue) / m.totalOrders : 0),
          )}
        </StatsValue>
        <StatsDescription>Per placed order</StatsDescription>
      </StatsCard>

      {/* 6. Last Order Date */}
      <StatsCard>
        <div className="flex items-center justify-between text-muted-foreground">
          <StatsTitle>Latest Order</StatsTitle>
          <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
        </div>
        <StatsValue className="text-sm font-semibold tracking-tight text-foreground truncate font-sans">
          {lastOrderFormatted}
        </StatsValue>
        <StatsDescription className="font-mono tabular-nums">
          {m.activeOrders > 0 ? `${m.activeOrders} active order(s)` : 'No active orders'}
        </StatsDescription>
      </StatsCard>
    </Stats>
  );
}
