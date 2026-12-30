'use client';

import Link from 'next/link';
import { BarChart3, ExternalLink, Info, TrendingDown, TrendingUp } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';

import { formatOrderMoney } from './order-formatters';
import { InfoHint } from './info-hint';

export function OrderUnitEconomicsCard({ order }: { readonly order: OrderWorkspaceDto }) {
  const econ = order.unitEconomics;
  if (!econ || !order.permissions.canViewUnitEconomics) return null;

  const profitNum = econ.grossProfit !== null ? Number(econ.grossProfit) : null;
  const varianceNum = econ.deliveryVariance !== null ? Number(econ.deliveryVariance) : null;
  const isProfitable = profitNum !== null && profitNum >= 0;

  return (
    <section
      id="section-economics"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="economics-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-primary" aria-hidden="true" />
          <h2 id="economics-heading" className="text-base font-semibold text-foreground">
            Unit Economics & Profitability
          </h2>
          <Badge variant="outline" className="text-[10px]">
            COGS: {econ.cogsAssignmentStatus}
          </Badge>
        </div>
        <Link
          href="/finance"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          Open Finance
          <ExternalLink className="size-3" aria-hidden="true" />
        </Link>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Merch. Net
              <InfoHint text="Merchandise subtotal minus all order and line discounts." />
            </p>
            <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
              {formatOrderMoney(econ.merchandiseNet, econ.currency)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Recognized COGS
              <InfoHint text="Cost of goods assigned from inventory layers for fulfilled packages, including costing adjustments." />
            </p>
            <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
              {econ.cogsAssignmentStatus === 'NONE'
                ? 'Not assigned'
                : formatOrderMoney(econ.recognizedCogs, econ.currency)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Courier Charge
              <InfoHint text="Actual shipping cost billed by the courier provider." />
            </p>
            <p className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
              {econ.actualCourierCharge !== null
                ? formatOrderMoney(econ.actualCourierCharge, econ.currency)
                : '—'}
            </p>
          </div>
          <div
            className={`rounded-xl border p-3 ${
              profitNum === null
                ? 'border-border bg-muted/20'
                : isProfitable
                  ? 'border-success/30 bg-success/10'
                  : 'border-destructive/30 bg-destructive/10'
            }`}
          >
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Gross Margin
              <InfoHint text="Net revenue (after refunds) minus recognized COGS and actual courier charge." />
            </p>
            <p className="mt-1 flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-foreground">
              {profitNum !== null ? (
                <>
                  {isProfitable ? (
                    <TrendingUp className="size-3.5 text-success shrink-0" aria-hidden="true" />
                  ) : (
                    <TrendingDown
                      className="size-3.5 text-destructive shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>{formatOrderMoney(econ.grossProfit, econ.currency)}</span>
                  {econ.grossMarginPercent ? (
                    <span className="text-xs font-medium text-muted-foreground">
                      ({econ.grossMarginPercent}%)
                    </span>
                  ) : null}
                </>
              ) : (
                'Pending COGS'
              )}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 border-t border-border pt-3 text-xs sm:grid-cols-2">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Delivery charged to customer</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderMoney(econ.deliveryCharged, econ.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Delivery variance (charged − courier)</dt>
            <dd
              className={`font-mono tabular-nums ${
                varianceNum === null
                  ? 'text-muted-foreground'
                  : varianceNum < 0
                    ? 'text-destructive'
                    : 'text-success'
              }`}
            >
              {varianceNum !== null
                ? `${varianceNum > 0 ? '+' : ''}${formatOrderMoney(econ.deliveryVariance, econ.currency)}`
                : '—'}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Discounts applied</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderMoney(econ.discountTotal, econ.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Refunded total</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderMoney(econ.refundedTotal, econ.currency)}
            </dd>
          </div>
        </dl>

        {econ.currencyMismatch ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              One or more costing or courier charge records use a different currency than{' '}
              {econ.currency}. Gross margin is withheld to prevent mixed-currency totals.
            </span>
          </p>
        ) : null}

        {econ.cogsAdjustments && Number(econ.cogsAdjustments) !== 0 ? (
          <p className="text-xs text-muted-foreground">
            Includes{' '}
            <span className="font-mono tabular-nums text-foreground">
              {Number(econ.cogsAdjustments) > 0 ? '+' : ''}
              {formatOrderMoney(econ.cogsAdjustments, econ.currency)}
            </span>{' '}
            in posted COGS adjustments.
          </p>
        ) : null}

        {econ.hasPendingCogs ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              {econ.pendingCogsLineCount} fulfilled line
              {econ.pendingCogsLineCount === 1 ? '' : 's'} still await stock valuation. Gross
              margin will finalize once costing posts.
            </span>
          </p>
        ) : null}
      </div>
    </section>
  );
}
