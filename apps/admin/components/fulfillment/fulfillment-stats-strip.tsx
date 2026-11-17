'use client';

import React from 'react';
import { Boxes, CheckCircle2, Clock, PackageCheck, Truck } from 'lucide-react';
import type { FulfillmentDto } from '@maevelle/contracts';

import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface FulfillmentStatsStripProps {
  readonly fulfillments: readonly FulfillmentDto[];
  readonly activeStatusFilter: string;
  readonly onSelectStatusFilter: (status: string) => void;
}

export function FulfillmentStatsStrip({
  fulfillments,
  activeStatusFilter,
  onSelectStatusFilter,
}: FulfillmentStatsStripProps) {
  const total = fulfillments.length;
  const draftOrReady = fulfillments.filter((f) => f.status === 'DRAFT' || f.status === 'READY').length;
  const picking = fulfillments.filter((f) => f.status === 'PICKING').length;
  const packed = fulfillments.filter((f) => f.status === 'PACKED').length;
  const dispatched = fulfillments.filter((f) => f.status === 'DISPATCHED').length;

  return (
    <TooltipProvider>
      <Stats className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* Total */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectStatusFilter('ALL')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStatusFilter('ALL');
                }
              }}
              className={cn(
                'cursor-pointer select-none transition-colors p-4',
                activeStatusFilter === 'ALL'
                  ? 'bg-primary/10 ring-2 ring-primary/60 dark:bg-primary/20'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-xs text-muted-foreground">
                <span>All Orders</span>
                <Boxes className="size-3.5 opacity-60 text-primary" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-xl font-bold mt-1 text-foreground">
                {total}
              </StatsValue>
              <StatsDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Total warehouse fulfillments
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Show all fulfillments regardless of lifecycle status
          </TooltipContent>
        </Tooltip>

        {/* Draft & Ready */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectStatusFilter('READY')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStatusFilter('READY');
                }
              }}
              className={cn(
                'cursor-pointer select-none transition-colors p-4',
                activeStatusFilter === 'READY'
                  ? 'bg-info/10 ring-2 ring-info/60 dark:bg-info/20'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Draft & Ready</span>
                <Clock className="size-3.5 text-info" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-xl font-bold mt-1 text-info">
                {draftOrReady}
              </StatsValue>
              <StatsDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Awaiting floor picking
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter fulfillments approved and queued for warehouse picking
          </TooltipContent>
        </Tooltip>

        {/* Picking */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectStatusFilter('PICKING')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStatusFilter('PICKING');
                }
              }}
              className={cn(
                'cursor-pointer select-none transition-colors p-4',
                activeStatusFilter === 'PICKING'
                  ? 'bg-warning/10 ring-2 ring-warning/60 dark:bg-warning/20'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-xs text-muted-foreground">
                <span>In Picking</span>
                <Clock className="size-3.5 text-warning" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-xl font-bold mt-1 text-warning">
                {picking}
              </StatsValue>
              <StatsDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Gathering from shelves
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter fulfillments currently being collected by pickers
          </TooltipContent>
        </Tooltip>

        {/* Packed / Ready for Dispatch */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectStatusFilter('PACKED')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStatusFilter('PACKED');
                }
              }}
              className={cn(
                'cursor-pointer select-none transition-colors p-4',
                activeStatusFilter === 'PACKED'
                  ? 'bg-success/10 ring-2 ring-success/60 dark:bg-success/20'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Ready to Ship</span>
                <PackageCheck className="size-3.5 text-success" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-xl font-bold mt-1 text-success">
                {packed}
              </StatsValue>
              <StatsDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Packed & ready for courier
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter parcels packed and awaiting courier consignment or dispatch
          </TooltipContent>
        </Tooltip>

        {/* Dispatched */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectStatusFilter('DISPATCHED')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStatusFilter('DISPATCHED');
                }
              }}
              className={cn(
                'cursor-pointer select-none transition-colors p-4 col-span-2 sm:col-span-1',
                activeStatusFilter === 'DISPATCHED'
                  ? 'bg-primary/10 ring-2 ring-primary/60 dark:bg-primary/20'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Dispatched</span>
                <Truck className="size-3.5 text-primary" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-xl font-bold mt-1 text-foreground">
                {dispatched}
              </StatsValue>
              <StatsDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Handed over to carrier
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter fulfillments physically dispatched and cost recognized
          </TooltipContent>
        </Tooltip>
      </Stats>
    </TooltipProvider>
  );
}
