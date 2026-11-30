'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, CreditCard, TrendingUp, Wallet } from 'lucide-react';
import type { FinanceExpensesSummaryDto } from '@maevelle/contracts';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { formatMoney } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

export interface ExpensesMetricsProps {
  readonly summary: FinanceExpensesSummaryDto | null;
  readonly defaultCurrency?: string;
  readonly onFilterOutstanding?: () => void;
  readonly onFilterPaid?: () => void;
  readonly className?: string;
}

export function ExpensesMetrics({
  summary,
  defaultCurrency = 'BDT',
  onFilterOutstanding,
  onFilterPaid,
  className,
}: ExpensesMetricsProps) {
  const currency = summary?.currencyCode || defaultCurrency;
  const totalRecorded = Number(summary?.totalRecordedAmount || 0);
  const totalPaid = Number(summary?.totalPaidAmount || 0);
  const totalOutstanding = Number(summary?.totalOutstandingAmount || 0);
  const outstandingCount = summary?.outstandingCount || 0;
  const totalCount = summary?.totalCount || 0;
  const mtdPaid = Number(summary?.mtdPaidAmount || 0);

  const settlementRatio = totalRecorded > 0 ? Math.round((totalPaid / totalRecorded) * 100) : 100;

  return (
    <TooltipProvider delay={200}>
      <Stats className={cn('grid-cols-1 sm:grid-cols-2 lg:grid-cols-4', className)}>
        {/* Outstanding Payables */}
        <StatsCard
          className={cn(
            'cursor-pointer transition-colors',
            totalOutstanding > 0 && 'hover:bg-warning/5',
          )}
          onClick={onFilterOutstanding}
          role="button"
          tabIndex={0}
          aria-label="Filter outstanding expenses"
        >
          <div className="flex items-center justify-between">
            <StatsTitle className="flex items-center gap-1.5 text-warning">
              <AlertCircle className="size-3.5" />
              <span>Outstanding Payables</span>
            </StatsTitle>
            {outstandingCount > 0 ? (
              <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-bold font-mono tabular-nums text-warning">
                {outstandingCount} pending
              </span>
            ) : null}
          </div>
          <Tooltip>
            <TooltipTrigger render={<span className="block text-left" />}>
              <StatsValue className={totalOutstanding > 0 ? 'text-warning' : 'text-foreground'}>
                {formatMoney(totalOutstanding, currency)}
              </StatsValue>
            </TooltipTrigger>
            <TooltipContent>
              Unpaid obligations owed to suppliers, services, or logistics.
            </TooltipContent>
          </Tooltip>
          <StatsDescription className="flex items-center gap-1 text-xs text-muted-foreground">
            {outstandingCount > 0 ? (
              <span>Click to view pending items</span>
            ) : (
              <span className="flex items-center gap-1 text-success">
                <CheckCircle2 className="size-3" /> All recorded expenses settled
              </span>
            )}
          </StatsDescription>
        </StatsCard>

        {/* Paid This Month (MTD) */}
        <StatsCard
          className="cursor-pointer transition-colors hover:bg-primary/5"
          onClick={onFilterPaid}
          role="button"
          tabIndex={0}
          aria-label="Filter paid expenses"
        >
          <div className="flex items-center justify-between">
            <StatsTitle className="flex items-center gap-1.5 text-primary">
              <Wallet className="size-3.5" />
              <span>Paid This Month (MTD)</span>
            </StatsTitle>
            <TrendingUp className="size-3.5 text-primary/70" />
          </div>
          <Tooltip>
            <TooltipTrigger render={<span className="block text-left" />}>
              <StatsValue>{formatMoney(mtdPaid, currency)}</StatsValue>
            </TooltipTrigger>
            <TooltipContent>
              Total expense payments settled since the 1st of this month.
            </TooltipContent>
          </Tooltip>
          <StatsDescription className="text-xs text-muted-foreground">
            Month-to-date operating cash outflow
          </StatsDescription>
        </StatsCard>

        {/* Total Expenses Recorded */}
        <StatsCard>
          <div className="flex items-center justify-between">
            <StatsTitle className="flex items-center gap-1.5">
              <CreditCard className="size-3.5" />
              <span>Total Recorded</span>
            </StatsTitle>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {totalCount} total
            </span>
          </div>
          <Tooltip>
            <TooltipTrigger render={<span className="block text-left" />}>
              <StatsValue>{formatMoney(totalRecorded, currency)}</StatsValue>
            </TooltipTrigger>
            <TooltipContent>Total business expenses recorded across all categories.</TooltipContent>
          </Tooltip>
          <StatsDescription className="text-xs text-muted-foreground">
            Cumulative operational spend
          </StatsDescription>
        </StatsCard>

        {/* Settlement Ratio */}
        <StatsCard>
          <div className="flex items-center justify-between">
            <StatsTitle className="flex items-center gap-1.5 text-success">
              <CheckCircle2 className="size-3.5" />
              <span>Total Paid & Ratio</span>
            </StatsTitle>
            <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold font-mono tabular-nums text-success">
              {settlementRatio}% settled
            </span>
          </div>
          <Tooltip>
            <TooltipTrigger render={<span className="block text-left" />}>
              <StatsValue className="text-success">{formatMoney(totalPaid, currency)}</StatsValue>
            </TooltipTrigger>
            <TooltipContent>
              {settlementRatio}% of recorded expenses have been settled.
            </TooltipContent>
          </Tooltip>
          <StatsDescription className="text-xs text-muted-foreground">
            {formatMoney(totalPaid, currency)} disbursed of {formatMoney(totalRecorded, currency)}
          </StatsDescription>
        </StatsCard>
      </Stats>
    </TooltipProvider>
  );
}
