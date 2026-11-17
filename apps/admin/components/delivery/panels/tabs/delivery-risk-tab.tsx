'use client';

import React from 'react';
import type { CustomerDeliveryHistoryDto, DeliveryDto } from '@maevelle/contracts';

import { CustomerDeliveryRiskCard } from '../../customer-delivery-risk-card';
import { Spinner } from '@/components/ui/spinner';

interface DeliveryRiskTabProps {
  readonly delivery: DeliveryDto;
  readonly history: CustomerDeliveryHistoryDto | null;
  readonly loading: boolean;
}

export function DeliveryRiskTab({ delivery, history, loading }: DeliveryRiskTabProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center p-8 text-xs text-muted-foreground gap-2">
        <Spinner className="size-4" /> Loading buyer delivery reliability…
      </div>
    );
  }

  return (
    <div className="pt-3">
      <CustomerDeliveryRiskCard
        history={history}
        customerName={delivery.recipient.name}
        phone={delivery.recipient.phone}
      />
    </div>
  );
}
