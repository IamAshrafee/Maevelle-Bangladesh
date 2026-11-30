'use client';

import React from 'react';
import { Crown, Repeat, ShieldAlert, Users } from 'lucide-react';
import type { CrmAnalyticsDto } from '@maevelle/contracts';

import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { formatWholeTaka } from '@/lib/format/numbers';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

export type CustomerQueueTab = 'ALL' | 'REPEAT' | 'HIGH_SPEND' | 'RESTRICTED' | 'RECENT';

interface CustomerDirectoryKpisProps {
  readonly activeQueue: CustomerQueueTab;
  readonly onSelectQueue: (queue: CustomerQueueTab) => void;
  readonly totalCount?: number | undefined;
  readonly analytics?: CrmAnalyticsDto | null | undefined;
  readonly loading?: boolean | undefined;
}

export function CustomerDirectoryKpis({
  activeQueue,
  onSelectQueue,
  totalCount,
  analytics,
  loading = false,
}: CustomerDirectoryKpisProps) {
  const total = analytics?.totalCustomers ?? totalCount ?? 0;
  const repeatCount = analytics?.commerce?.repeatBuyers ?? 0;
  const repeatRate = analytics?.commerce?.repeatBuyerRatePercent ?? 0;

  const totalRevenue =
    analytics?.commerce?.netCompletedRevenueBdt ?? analytics?.commerce?.completedRevenueBdt ?? '0';
  const aov = analytics?.commerce?.averageOrderValueBdt ?? '0';
  const duplicateOrRisks =
    (analytics?.openDuplicateCandidates ?? 0) + (analytics?.openFollowUps ?? 0);

  if (loading && !analytics && !totalCount) {
    return (
      <Stats className="grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <StatsCard key={i} className="space-y-2 py-3 px-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-2.5 w-32" />
          </StatsCard>
        ))}
      </Stats>
    );
  }

  return (
    <TooltipProvider delay={150}>
      <Stats className="grid-cols-2 lg:grid-cols-4">
        {/* 1. Total Customers */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectQueue('ALL')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectQueue('ALL');
                }
              }}
              className={cn(
                'cursor-pointer select-none py-3 px-4 transition-colors',
                activeQueue === 'ALL'
                  ? 'bg-primary/5 ring-1 ring-inset ring-primary/40'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-muted-foreground">
                <span>Total Customers</span>
                <Users className="size-3.5 opacity-70 text-foreground" aria-hidden="true" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-foreground">
                {total.toLocaleString()}
              </StatsValue>
              <StatsDescription className="truncate">
                {analytics?.verifiedCustomers
                  ? `${analytics.verifiedCustomers} phone verified`
                  : 'Registered buyer directory'}
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            View all registered customer profiles ({total.toLocaleString()})
          </TooltipContent>
        </Tooltip>

        {/* 2. Repeat Buyers */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectQueue('REPEAT')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectQueue('REPEAT');
                }
              }}
              className={cn(
                'cursor-pointer select-none py-3 px-4 transition-colors',
                activeQueue === 'REPEAT'
                  ? 'bg-primary/5 ring-1 ring-inset ring-primary/40'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-muted-foreground">
                <span>Repeat Buyers</span>
                <Repeat className="size-3.5 opacity-70 text-primary" aria-hidden="true" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-foreground">
                {repeatCount.toLocaleString()}
              </StatsValue>
              <StatsDescription className="truncate text-emerald-600 dark:text-emerald-400 font-medium">
                {repeatRate}% retention (2+ orders)
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter to repeat buyers with 2 or more orders ({repeatCount.toLocaleString()})
          </TooltipContent>
        </Tooltip>

        {/* 3. High Value / VIP */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectQueue('HIGH_SPEND')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectQueue('HIGH_SPEND');
                }
              }}
              className={cn(
                'cursor-pointer select-none py-3 px-4 transition-colors',
                activeQueue === 'HIGH_SPEND'
                  ? 'bg-primary/5 ring-1 ring-inset ring-primary/40'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-muted-foreground">
                <span>Net Commerce</span>
                <Crown className="size-3.5 opacity-70 text-amber-500" aria-hidden="true" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-foreground">
                {formatWholeTaka(totalRevenue)}
              </StatsValue>
              <StatsDescription className="truncate">
                Avg Order: {formatWholeTaka(aov)}
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Filter to high-spend VIP customers sorted by spend
          </TooltipContent>
        </Tooltip>

        {/* 4. Restricted & Risk */}
        <Tooltip>
          <TooltipTrigger render={<div className="h-full" />}>
            <StatsCard
              role="button"
              tabIndex={0}
              onClick={() => onSelectQueue('RESTRICTED')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectQueue('RESTRICTED');
                }
              }}
              className={cn(
                'cursor-pointer select-none py-3 px-4 transition-colors',
                activeQueue === 'RESTRICTED'
                  ? 'bg-primary/5 ring-1 ring-inset ring-primary/40'
                  : 'hover:bg-muted/40',
              )}
            >
              <StatsTitle className="flex items-center justify-between text-muted-foreground">
                <span>Review & Flags</span>
                <ShieldAlert className="size-3.5 opacity-70 text-rose-500" aria-hidden="true" />
              </StatsTitle>
              <StatsValue className="font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {duplicateOrRisks.toLocaleString()}
              </StatsValue>
              <StatsDescription className="truncate text-rose-600/90 dark:text-rose-400/90">
                Blocked, duplicates & flags
              </StatsDescription>
            </StatsCard>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Inspect blocked profiles, delivery restrictions, and review candidates
          </TooltipContent>
        </Tooltip>
      </Stats>
    </TooltipProvider>
  );
}
