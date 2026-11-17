'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import type { DeliveryClaimDto, DeliveryDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate, formatDeliveryMoney } from '../../delivery-formatters';

interface DeliveryExceptionsTabProps {
  readonly delivery: DeliveryDto;
  readonly onOpenClaimModal: () => void;
  readonly onSelectResolveException: (exceptionId: string) => void;
  readonly onSelectTransitionClaim: (claim: DeliveryClaimDto) => void;
}

export function DeliveryExceptionsTab({
  delivery,
  onOpenClaimModal,
  onSelectResolveException,
  onSelectTransitionClaim,
}: DeliveryExceptionsTabProps) {
  const canOpenClaim =
    ['LOST', 'DAMAGED', 'FAILED'].includes(delivery.operationalStatus) ||
    delivery.exceptions.length > 0;

  return (
    <div className="pt-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-xs text-foreground">Exceptions & Claims</span>
        {canOpenClaim ? (
          <Button
            size="xs"
            variant="outline"
            onClick={onOpenClaimModal}
            className="gap-1 text-[11px]"
          >
            <ShieldAlert className="size-3 text-destructive" /> Open Claim
          </Button>
        ) : null}
      </div>

      {delivery.exceptions.length === 0 && delivery.claims.length === 0 ? (
        <p className="text-xs text-muted-foreground italic py-3 text-center">
          No delivery exceptions or claims recorded for this shipment.
        </p>
      ) : (
        <div className="space-y-2">
          {/* Exceptions */}
          {delivery.exceptions.map((ex) => (
            <div key={ex.id} className="rounded-lg border bg-card p-3 space-y-1.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <Badge variant="destructive" className="text-[10px]">
                  {ex.type.replaceAll('_', ' ')}
                </Badge>
                <span className="text-[10px] text-muted-foreground">{formatDate(ex.createdAt)}</span>
              </div>
              <p className="text-xs text-foreground">{ex.summary}</p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onSelectResolveException(ex.id)}
                className="mt-1"
              >
                Resolve Exception
              </Button>
            </div>
          ))}

          {/* Claims */}
          {delivery.claims.map((claim) => (
            <div key={claim.id} className="rounded-lg border bg-card p-3 space-y-1.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold font-mono text-xs">{claim.claimNumber}</span>
                <Badge variant="secondary" className="text-[10px]">
                  {claim.status}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Reason: <strong className="text-foreground">{claim.reason}</strong> · Claimed:{' '}
                <strong className="font-mono tabular-nums">
                  {formatDeliveryMoney(claim.claimedAmount, claim.currency)}
                </strong>
                {claim.approvedAmount ? (
                  <>
                    {' '}
                    · Approved:{' '}
                    <strong className="text-success font-mono tabular-nums">
                      {formatDeliveryMoney(claim.approvedAmount, claim.currency)}
                    </strong>
                  </>
                ) : null}
              </p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onSelectTransitionClaim(claim)}
              >
                Update Status
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
