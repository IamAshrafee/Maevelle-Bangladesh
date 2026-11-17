'use client';

import React from 'react';
import { Receipt } from 'lucide-react';
import type { DeliveryDto, DeliveryFinancialObservationDto } from '@maevelle/contracts';

import { formatDate, formatDeliveryMoney } from '../../delivery-formatters';
import { Spinner } from '@/components/ui/spinner';

interface DeliveryFinanceTabProps {
  readonly delivery: DeliveryDto;
  readonly observations: readonly DeliveryFinancialObservationDto[];
  readonly loading: boolean;
}

export function DeliveryFinanceTab({
  delivery,
  observations,
  loading,
}: DeliveryFinanceTabProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center p-8 text-xs text-muted-foreground gap-2">
        <Spinner className="size-4" /> Loading financial observations…
      </div>
    );
  }

  return (
    <div className="pt-3 space-y-3">
      <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
        <p className="font-semibold text-xs flex items-center gap-1.5">
          <Receipt className="size-3.5 text-primary" /> COD Financial Evidence
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1 border-t text-[11px]">
          <div>
            <span className="text-muted-foreground">Expected COD:</span>
            <p className="font-bold text-foreground font-mono tabular-nums">
              {delivery.cod.required
                ? formatDeliveryMoney(delivery.cod.expectedAmount, delivery.cod.currency)
                : '0 ৳'}
            </p>
          </div>
          <div>
            <span className="text-muted-foreground">Finance Status:</span>
            <p className="font-medium text-foreground">
              {delivery.operationalStatus === 'DELIVERED'
                ? 'Delivered · Awaiting Carrier Remittance'
                : 'Pending Delivery'}
            </p>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground pt-1 border-t">
          Carrier delivery confirmations do not automatically post to Finance cash accounts.
          Remittances and COD settlements are recorded authoritatively in Payments & Finance.
        </p>
      </div>

      {observations.length > 0 ? (
        <div className="space-y-1.5">
          <h5 className="font-semibold text-xs text-foreground">
            Recorded Provider Observations ({observations.length})
          </h5>
          <div className="rounded-lg border divide-y overflow-hidden text-[11px]">
            {observations.map((obs) => (
              <div key={obs.id} className="p-2.5 flex items-center justify-between">
                <div>
                  <span className="font-semibold">{obs.type}</span>
                  {obs.chargeType ? ` (${obs.chargeType})` : ''}
                  <span className="block text-[10px] text-muted-foreground">
                    {formatDate(obs.occurredAt)}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums">
                  {formatDeliveryMoney(obs.amount, obs.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
