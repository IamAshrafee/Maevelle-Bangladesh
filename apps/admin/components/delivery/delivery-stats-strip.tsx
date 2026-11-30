'use client';

import React from 'react';
import { AlertTriangle, Clock, Route, Truck } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface DeliveryStatsSummaryData {
  readonly total: number;
  readonly ready: number;
  readonly inTransit: number;
  readonly delivered: number;
  readonly failedOrRto: number;
}

interface DeliveryStatsStripProps {
  readonly deliveries: readonly DeliveryDto[];
  readonly totalCount?: number | undefined;
  readonly stats?: DeliveryStatsSummaryData | undefined;
  readonly activeFilter?: string | undefined;
  readonly onSelectFilter?: ((filterStatus: string) => void) | undefined;
}

export function DeliveryStatsStrip({
  deliveries,
  totalCount,
  stats,
  activeFilter = 'ALL',
  onSelectFilter,
}: DeliveryStatsStripProps) {
  // If aggregate stats from backend are available, use them; otherwise fallback to local page slice
  const fallbackReady = deliveries.filter((d) => d.operationalStatus === 'READY').length;
  const fallbackInTransit = deliveries.filter((d) =>
    ['BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(d.operationalStatus),
  ).length;
  const fallbackFailures = deliveries.filter((d) =>
    ['FAILED', 'RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN', 'LOST', 'DAMAGED'].includes(
      d.operationalStatus,
    ),
  ).length;

  const total = stats?.total ?? totalCount ?? deliveries.length;
  const ready = stats?.ready ?? fallbackReady;
  const inTransit = stats?.inTransit ?? fallbackInTransit;
  const failedOrRto = stats?.failedOrRto ?? fallbackFailures;

  const isClickable = Boolean(onSelectFilter);

  return (
    <TooltipProvider>
      <Stats>
        {/* Total Deliveries */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role={isClickable ? 'button' : undefined}
              tabIndex={isClickable ? 0 : undefined}
              onClick={() => onSelectFilter?.('ALL')}
              onKeyDown={(e) => {
                if (onSelectFilter && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectFilter('ALL');
                }
              }}
              className={cn(
                'cursor-pointer select-none',
                activeFilter === 'ALL'
                  ? 'bg-primary/5 ring-1 ring-inset ring-primary/40'
                  : 'hover:bg-muted/30',
              )}
            >
              <StatsTitle className="flex items-center justify-between">
                <span>Total Deliveries</span>
                <Truck className="size-3.5 text-muted-foreground opacity-60" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-foreground">{total}</StatsValue>
              <StatsDescription>Tenant shipments across all stages</StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Click to view all shipments ({total})
          </TooltipContent>
        </Tooltip>

        {/* Needs Booking */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role={isClickable ? 'button' : undefined}
              tabIndex={isClickable ? 0 : undefined}
              onClick={() => onSelectFilter?.('READY')}
              onKeyDown={(e) => {
                if (onSelectFilter && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectFilter('READY');
                }
              }}
              className={cn(
                'cursor-pointer select-none',
                activeFilter === 'READY'
                  ? 'bg-warning/10 ring-1 ring-inset ring-warning/50'
                  : 'hover:bg-muted/30',
              )}
            >
              <StatsTitle className="flex items-center justify-between">
                <span className={ready > 0 ? 'text-warning font-semibold' : ''}>Needs Booking</span>
                <Clock className="size-3.5 text-warning" />
              </StatsTitle>
              <StatsValue
                className={cn(
                  'font-mono tabular-nums',
                  ready > 0 ? 'text-warning' : 'text-foreground',
                )}
              >
                {ready}
              </StatsValue>
              <StatsDescription>Ready for courier assignment</StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter by shipments awaiting courier booking ({ready})
          </TooltipContent>
        </Tooltip>

        {/* In Transit */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role={isClickable ? 'button' : undefined}
              tabIndex={isClickable ? 0 : undefined}
              onClick={() => onSelectFilter?.('ACTIVE_TRANSIT')}
              onKeyDown={(e) => {
                if (onSelectFilter && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectFilter('ACTIVE_TRANSIT');
                }
              }}
              className={cn(
                'cursor-pointer select-none',
                activeFilter === 'ACTIVE_TRANSIT'
                  ? 'bg-info/10 ring-1 ring-inset ring-info/50'
                  : 'hover:bg-muted/30',
              )}
            >
              <StatsTitle className="flex items-center justify-between">
                <span className={inTransit > 0 ? 'text-info font-semibold' : ''}>In Transit</span>
                <Route className="size-3.5 text-info" />
              </StatsTitle>
              <StatsValue
                className={cn(
                  'font-mono tabular-nums',
                  inTransit > 0 ? 'text-info' : 'text-foreground',
                )}
              >
                {inTransit}
              </StatsValue>
              <StatsDescription>Handed over or out for delivery</StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter active in-transit shipments ({inTransit})
          </TooltipContent>
        </Tooltip>

        {/* Failures & RTO */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role={isClickable ? 'button' : undefined}
              tabIndex={isClickable ? 0 : undefined}
              onClick={() => onSelectFilter?.('ISSUES_RTO')}
              onKeyDown={(e) => {
                if (onSelectFilter && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectFilter('ISSUES_RTO');
                }
              }}
              className={cn(
                'cursor-pointer select-none',
                activeFilter === 'ISSUES_RTO'
                  ? 'bg-destructive/10 ring-1 ring-inset ring-destructive/50'
                  : 'hover:bg-muted/30',
              )}
            >
              <StatsTitle className="flex items-center justify-between">
                <span className={failedOrRto > 0 ? 'text-destructive font-semibold' : ''}>
                  Failures & RTO
                </span>
                <AlertTriangle
                  className={cn(
                    'size-3.5',
                    failedOrRto > 0 ? 'text-destructive animate-pulse' : 'text-muted-foreground',
                  )}
                />
              </StatsTitle>
              <StatsValue
                className={cn(
                  'font-mono tabular-nums',
                  failedOrRto > 0 ? 'text-destructive' : 'text-foreground',
                )}
              >
                {failedOrRto}
              </StatsValue>
              <StatsDescription>Failed delivery or return to origin</StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter shipments requiring RTO or exception handling ({failedOrRto})
          </TooltipContent>
        </Tooltip>
      </Stats>
    </TooltipProvider>
  );
}
