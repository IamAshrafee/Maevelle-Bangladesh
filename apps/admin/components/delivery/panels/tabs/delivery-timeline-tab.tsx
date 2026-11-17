'use client';

import React from 'react';
import type { DeliveryDto } from '@maevelle/contracts';

import { TrackingTimeline } from '../../tracking-timeline';

interface DeliveryTimelineTabProps {
  readonly delivery: DeliveryDto;
}

export function DeliveryTimelineTab({ delivery }: DeliveryTimelineTabProps) {
  return (
    <div className="pt-3 space-y-3">
      <TrackingTimeline events={delivery.events} attempts={delivery.attempts} />
    </div>
  );
}
