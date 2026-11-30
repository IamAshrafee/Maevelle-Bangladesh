'use client';

import { AlertCircle, ArrowUpRight, CheckCircle2, RotateCcw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { CustomerDeliveryHistoryDto } from '@maevelle/contracts';

import { CustomerRiskBadge } from './delivery-status-badges';

interface CustomerDeliveryRiskCardProps {
  readonly history?: CustomerDeliveryHistoryDto | null | undefined;
  readonly customerName?: string | undefined;
  readonly phone?: string | undefined;
  readonly className?: string | undefined;
  readonly compact?: boolean | undefined;
}

export function CustomerDeliveryRiskCard({
  history,
  customerName,
  phone,
  className,
  compact = false,
}: CustomerDeliveryRiskCardProps) {
  if (!history) {
    return (
      <Card className={cn('border-dashed bg-muted/20', className)}>
        <CardContent className="py-4 text-center text-xs text-muted-foreground">
          No delivery history recorded for this customer yet.
        </CardContent>
      </Card>
    );
  }

  const {
    risk,
    deliveredCount,
    failedDeliveryCount,
    rtoCount,
    eligibleDeliveries,
    successRate,
    rtoRate,
  } = history;

  if (compact) {
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-xs',
          className,
        )}
      >
        <div className="flex items-center gap-2">
          <CustomerRiskBadge level={risk.level} />
          <span className="text-muted-foreground font-mono tabular-nums">
            {deliveredCount} delivered · {rtoCount} RTO · {failedDeliveryCount} failed (
            {eligibleDeliveries} total)
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span>
            Success:{' '}
            <strong className="text-foreground font-mono tabular-nums">
              {successRate ?? '—'}%
            </strong>
          </span>
          <span>
            RTO:{' '}
            <strong className="text-foreground font-mono tabular-nums">{rtoRate ?? '—'}%</strong>
          </span>
          {phone ? (
            <Link
              href={`/deliveries?q=${encodeURIComponent(phone)}`}
              className="inline-flex items-center gap-0.5 text-primary hover:underline font-medium"
            >
              Deliveries <ArrowUpRight className="size-3" />
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <Card className={cn('shadow-sm', className)}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              Customer Delivery Reliability
              <CustomerRiskBadge level={risk.level} />
            </CardTitle>
            <CardDescription className="text-xs">
              Cross-order delivery outcomes for{' '}
              {customerName ? `"${customerName}"` : 'this customer'}
              {phone ? ` (${phone})` : ''}
            </CardDescription>
          </div>
          {phone ? (
            <Link
              href={`/deliveries?q=${encodeURIComponent(phone)}`}
              className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-medium"
            >
              Inspect all deliveries <ArrowUpRight className="size-3.5" />
            </Link>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="size-3 text-success" /> Delivered
            </p>
            <p className="mt-1 text-lg font-bold text-foreground font-mono tabular-nums">
              {deliveredCount}
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <RotateCcw className="size-3 text-destructive" /> RTO count
            </p>
            <p className="mt-1 text-lg font-bold text-foreground font-mono tabular-nums">
              {rtoCount}
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Success rate</p>
            <p className="mt-1 text-lg font-bold text-success font-mono tabular-nums">
              {successRate !== null ? `${successRate}%` : '—'}
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">RTO rate</p>
            <p
              className={cn(
                'mt-1 text-lg font-bold font-mono tabular-nums',
                (rtoRate ?? 0) > 20 ? 'text-destructive' : 'text-foreground',
              )}
            >
              {rtoRate !== null ? `${rtoRate}%` : '—'}
            </p>
          </div>
        </div>

        {risk.reasons && risk.reasons.length > 0 ? (
          <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
            <p className="font-medium flex items-center gap-1.5 mb-1 text-warning">
              <AlertCircle className="size-3.5" /> Operational Insights
            </p>
            <ul className="space-y-0.5 list-disc list-inside">
              {risk.reasons.map((r, i) => (
                <li key={i}>{r.explanation}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="rounded-lg border border-success/30 bg-success/10 p-2.5 text-xs text-success flex items-center gap-2">
            <ShieldCheck className="size-4 text-success shrink-0" />
            <span>
              Customer has clean delivery history without recorded delivery exceptions or abnormal
              RTO.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
