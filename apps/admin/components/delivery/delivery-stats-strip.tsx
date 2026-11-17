'use client';

import React from 'react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';

interface DeliveryStatsStripProps {
  readonly deliveries: readonly DeliveryDto[];
  readonly totalCount?: number;
}

export function DeliveryStatsStrip({ deliveries, totalCount }: DeliveryStatsStripProps) {
  const needsBookingCount = deliveries.filter((d) => d.operationalStatus === 'READY').length;
  const inTransitCount = deliveries.filter((d) =>
    ['HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(d.operationalStatus),
  ).length;
  const failuresCount = deliveries.filter((d) =>
    ['FAILED', 'RTO_INITIATED', 'RETURNING'].includes(d.operationalStatus),
  ).length;

  return (
    <Stats>
      <StatsCard>
        <StatsTitle>Deliveries</StatsTitle>
        <StatsValue className="font-mono tabular-nums">{totalCount ?? deliveries.length}</StatsValue>
        <StatsDescription>Current tenant shipments</StatsDescription>
      </StatsCard>
      <StatsCard>
        <StatsTitle>Needs Booking</StatsTitle>
        <StatsValue className="font-mono tabular-nums text-primary">{needsBookingCount}</StatsValue>
        <StatsDescription>Ready for courier assignment</StatsDescription>
      </StatsCard>
      <StatsCard>
        <StatsTitle>In Transit</StatsTitle>
        <StatsValue className="font-mono tabular-nums text-info">{inTransitCount}</StatsValue>
        <StatsDescription>Moving to customer</StatsDescription>
      </StatsCard>
      <StatsCard>
        <StatsTitle>Failures & RTO</StatsTitle>
        <StatsValue className="font-mono tabular-nums text-destructive">{failuresCount}</StatsValue>
        <StatsDescription>Requires return processing</StatsDescription>
      </StatsCard>
    </Stats>
  );
}
