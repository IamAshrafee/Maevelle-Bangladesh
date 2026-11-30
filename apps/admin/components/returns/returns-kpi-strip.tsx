'use client';

import * as React from 'react';
import { Boxes, CheckCircle2, Clock, ShieldAlert, Truck, Warehouse } from 'lucide-react';
import { Stats, StatsCard, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { ReturnCaseType, ReturnOperationalQueue } from './types';

interface ReturnsKpiStripProps {
  readonly activeTab: ReturnCaseType;
  readonly totalCount: number;
  readonly openCount: number;
  readonly pendingAuthCount: number;
  readonly inTransitCount: number;
  readonly awaitingReceiptCount: number;
  readonly awaitingInspectionCount: number;
  readonly resolvedCount: number;
  readonly activeQueue?: ReturnOperationalQueue;
  readonly onSelectQueue?: (queue: ReturnOperationalQueue) => void;
}

export function ReturnsKpiStrip({
  activeTab,
  totalCount,
  openCount,
  pendingAuthCount,
  inTransitCount,
  awaitingReceiptCount,
  awaitingInspectionCount,
  resolvedCount,
  activeQueue = 'ALL',
  onSelectQueue,
}: ReturnsKpiStripProps) {
  const isCustomer = activeTab === 'CUSTOMER_RETURN';

  return (
    <TooltipProvider delay={200}>
      <Stats className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* Total & Open Cases */}
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                role={onSelectQueue ? 'button' : undefined}
                tabIndex={onSelectQueue ? 0 : undefined}
                onClick={() => onSelectQueue?.('ALL')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('ALL');
                }}
                className={`text-left cursor-pointer transition-colors rounded-xl ${
                  activeQueue === 'ALL' ? 'ring-2 ring-primary/40' : ''
                }`}
              >
                <StatsCard className="h-full">
                  <div className="flex items-center justify-between text-muted-foreground mb-1">
                    <StatsTitle className="text-xs font-medium">
                      {isCustomer ? 'Total Returns' : 'Total RTO Cases'}
                    </StatsTitle>
                    <Boxes className="size-4 opacity-70" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <StatsValue className="font-mono text-xl sm:text-2xl font-bold">
                      {totalCount}
                    </StatsValue>
                    <span className="text-[11px] text-muted-foreground font-mono">
                      ({openCount} open)
                    </span>
                  </div>
                </StatsCard>
              </div>
            }
          />
          <TooltipContent side="bottom" className="text-xs max-w-xs">
            {isCustomer
              ? 'All customer-initiated returns registered in the system.'
              : 'All Return-to-Origin cases created from failed customer deliveries.'}
          </TooltipContent>
        </Tooltip>

        {/* Milestone 1: Awaiting Auth (Customer) OR In Transit (RTO) */}
        {isCustomer ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <div
                  role={onSelectQueue ? 'button' : undefined}
                  tabIndex={onSelectQueue ? 0 : undefined}
                  onClick={() => onSelectQueue?.('AWAITING_AUTH')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('AWAITING_AUTH');
                  }}
                  className={`text-left cursor-pointer transition-colors rounded-xl ${
                    activeQueue === 'AWAITING_AUTH' ? 'ring-2 ring-warning/60' : ''
                  }`}
                >
                  <StatsCard className="h-full">
                    <div className="flex items-center justify-between text-warning mb-1">
                      <StatsTitle className="text-xs font-medium">
                        Awaiting Authorization
                      </StatsTitle>
                      <Clock className="size-4" />
                    </div>
                    <StatsValue className="font-mono text-xl sm:text-2xl font-bold text-foreground">
                      {pendingAuthCount}
                    </StatsValue>
                  </StatsCard>
                </div>
              }
            />
            <TooltipContent side="bottom" className="text-xs max-w-xs">
              Return requests submitted by customers awaiting commercial decision (approval or
              rejection).
            </TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <div
                  role={onSelectQueue ? 'button' : undefined}
                  tabIndex={onSelectQueue ? 0 : undefined}
                  onClick={() => onSelectQueue?.('IN_TRANSIT')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('IN_TRANSIT');
                  }}
                  className={`text-left cursor-pointer transition-colors rounded-xl ${
                    activeQueue === 'IN_TRANSIT' ? 'ring-2 ring-info/60' : ''
                  }`}
                >
                  <StatsCard className="h-full">
                    <div className="flex items-center justify-between text-info mb-1">
                      <StatsTitle className="text-xs font-medium">Reverse In Transit</StatsTitle>
                      <Truck className="size-4" />
                    </div>
                    <StatsValue className="font-mono text-xl sm:text-2xl font-bold text-foreground">
                      {inTransitCount}
                    </StatsValue>
                  </StatsCard>
                </div>
              }
            />
            <TooltipContent side="bottom" className="text-xs max-w-xs">
              Failed delivery parcels currently en-route back from courier hubs to the warehouse.
            </TooltipContent>
          </Tooltip>
        )}

        {/* Milestone 2: Awaiting Physical Receipt */}
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                role={onSelectQueue ? 'button' : undefined}
                tabIndex={onSelectQueue ? 0 : undefined}
                onClick={() => onSelectQueue?.('AWAITING_RECEIPT')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('AWAITING_RECEIPT');
                }}
                className={`text-left cursor-pointer transition-colors rounded-xl ${
                  activeQueue === 'AWAITING_RECEIPT' ? 'ring-2 ring-primary/40' : ''
                }`}
              >
                <StatsCard className="h-full">
                  <div className="flex items-center justify-between text-primary mb-1">
                    <StatsTitle className="text-xs font-medium">Awaiting Check-in</StatsTitle>
                    <Warehouse className="size-4" />
                  </div>
                  <StatsValue className="font-mono text-xl sm:text-2xl font-bold text-foreground">
                    {awaitingReceiptCount}
                  </StatsValue>
                </StatsCard>
              </div>
            }
          />
          <TooltipContent side="bottom" className="text-xs max-w-xs">
            Approved or RTO parcels expected at the facility awaiting physical unboxing and barcode
            check-in.
          </TooltipContent>
        </Tooltip>

        {/* Milestone 3: Awaiting Quality Inspection */}
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                role={onSelectQueue ? 'button' : undefined}
                tabIndex={onSelectQueue ? 0 : undefined}
                onClick={() => onSelectQueue?.('AWAITING_INSPECTION')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('AWAITING_INSPECTION');
                }}
                className={`text-left cursor-pointer transition-colors rounded-xl ${
                  activeQueue === 'AWAITING_INSPECTION' ? 'ring-2 ring-warning/60' : ''
                }`}
              >
                <StatsCard className="h-full">
                  <div className="flex items-center justify-between text-warning mb-1">
                    <StatsTitle className="text-xs font-medium">Pending Inspection</StatsTitle>
                    <ShieldAlert className="size-4" />
                  </div>
                  <StatsValue className="font-mono text-xl sm:text-2xl font-bold text-foreground">
                    {awaitingInspectionCount}
                  </StatsValue>
                </StatsCard>
              </div>
            }
          />
          <TooltipContent side="bottom" className="text-xs max-w-xs">
            Parcels physically received in quarantine hold awaiting condition assessment and stock
            disposition.
          </TooltipContent>
        </Tooltip>

        {/* Milestone 4: Resolved / Closed */}
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                role={onSelectQueue ? 'button' : undefined}
                tabIndex={onSelectQueue ? 0 : undefined}
                onClick={() => onSelectQueue?.('RESOLVED')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectQueue?.('RESOLVED');
                }}
                className={`text-left cursor-pointer transition-colors rounded-xl ${
                  activeQueue === 'RESOLVED' ? 'ring-2 ring-success/60' : ''
                }`}
              >
                <StatsCard className="h-full">
                  <div className="flex items-center justify-between text-success mb-1">
                    <StatsTitle className="text-xs font-medium">Resolved Cases</StatsTitle>
                    <CheckCircle2 className="size-4" />
                  </div>
                  <StatsValue className="font-mono text-xl sm:text-2xl font-bold text-foreground">
                    {resolvedCount}
                  </StatsValue>
                </StatsCard>
              </div>
            }
          />
          <TooltipContent side="bottom" className="text-xs max-w-xs">
            Fully processed returns where inventory has been restocked/written off and refund
            linked.
          </TooltipContent>
        </Tooltip>
      </Stats>
    </TooltipProvider>
  );
}
