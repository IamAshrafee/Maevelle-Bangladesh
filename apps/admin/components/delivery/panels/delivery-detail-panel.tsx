'use client';

import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type {
  CustomerDeliveryHistoryDto,
  DeliveryClaimDto,
  DeliveryDto,
  DeliveryFinancialObservationDto,
} from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fetchApiData } from '@/lib/api';

import { DeliveryOutcomeBadge, DeliveryStatusBadge } from '../delivery-status-badges';
import { DeliveryRecipientCard } from './delivery-recipient-card';
import { DeliveryCommercialCard } from './delivery-commercial-card';
import { DeliveryActionBanner } from './delivery-action-banner';
import { DeliveryTimelineTab } from './tabs/delivery-timeline-tab';
import { DeliveryExceptionsTab } from './tabs/delivery-exceptions-tab';
import { DeliveryRiskTab } from './tabs/delivery-risk-tab';
import { DeliveryFinanceTab } from './tabs/delivery-finance-tab';

interface DeliveryDetailPanelProps {
  readonly delivery: DeliveryDto | null;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onOpenBooking?: (() => void) | undefined;
  readonly onOpenPathao: () => void;
  readonly onOpenManual: () => void;
  readonly onOpenReconcile: () => void;
  readonly onOpenCancelBooking: () => void;
  readonly onOpenAttempt: () => void;
  readonly onOpenClaimModal: () => void;
  readonly onSelectResolveException: (exceptionId: string) => void;
  readonly onSelectTransitionClaim: (claim: DeliveryClaimDto) => void;
  readonly onRequestAction: (action: 'dispatch' | 'delivered' | 'failed' | 'initiate-rto') => void;
  readonly onReload: () => Promise<void>;
}

export function DeliveryDetailPanel({
  delivery,
  busy,
  onClose,
  onOpenBooking,
  onOpenPathao,
  onOpenManual,
  onOpenReconcile,
  onOpenCancelBooking,
  onOpenAttempt,
  onOpenClaimModal,
  onSelectResolveException,
  onSelectTransitionClaim,
  onRequestAction,
  onReload,
}: DeliveryDetailPanelProps) {
  const [customerHistory, setCustomerHistory] = useState<CustomerDeliveryHistoryDto | null>(null);
  const [financialObs, setFinancialObs] = useState<readonly DeliveryFinancialObservationDto[]>([]);
  const [contextLoading, setContextLoading] = useState(false);

  // Lazy-load customer history and financial observations for the selected delivery
  useEffect(() => {
    if (!delivery?.id) {
      setCustomerHistory(null);
      setFinancialObs([]);
      return;
    }

    let active = true;
    setContextLoading(true);

    Promise.all([
      fetchApiData<CustomerDeliveryHistoryDto>(
        `/admin/deliveries/${delivery.id}/customer-delivery-history`,
      ).catch(() => null),
      fetchApiData<{ observations?: readonly DeliveryFinancialObservationDto[] }>(
        `/admin/deliveries/${delivery.id}/financial-observations`,
      ).catch(() => ({ observations: [] })),
    ])
      .then(([history, fin]) => {
        if (active) {
          setCustomerHistory(history);
          setFinancialObs(fin?.observations ?? []);
        }
      })
      .finally(() => {
        if (active) setContextLoading(false);
      });

    return () => {
      active = false;
    };
  }, [delivery?.id]);

  if (!delivery) return null;

  const content = (
    <div className="space-y-4 text-xs">
      {/* 1. Header with number, badges & print */}
      <div className="flex items-center justify-between pb-3 border-b">
        <div>
          <span className="text-[11px] text-muted-foreground uppercase tracking-wider font-semibold">
            Shipment Details
          </span>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <span className="text-base font-bold font-mono text-foreground">
              {delivery.deliveryNumber}
            </span>
            <DeliveryStatusBadge status={delivery.operationalStatus} />
            <DeliveryOutcomeBadge outcome={delivery.outcomeStatus} />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => window.print()}
            className="gap-1"
          >
            <Printer className="size-3.5" /> Print
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={onClose}
            className="h-7 px-2 text-muted-foreground"
            aria-label="Close details"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* 2. Recipient Information */}
      <DeliveryRecipientCard delivery={delivery} onUpdated={onReload} />

      {/* 3. Commercial & Financial Card */}
      <DeliveryCommercialCard delivery={delivery} />

      {/* 4. Contextual State Action Banner */}
      <DeliveryActionBanner
        delivery={delivery}
        busy={busy}
        onOpenBooking={onOpenBooking}
        onOpenPathao={onOpenPathao}
        onOpenManual={onOpenManual}
        onOpenReconcile={onOpenReconcile}
        onOpenCancelBooking={onOpenCancelBooking}
        onOpenAttempt={onOpenAttempt}
        onRequestAction={onRequestAction}
      />

      {/* 5. Detail Tabs */}
      <Tabs defaultValue="timeline" className="pt-1">
        <TabsList className="w-full grid grid-cols-4 h-8 text-xs">
          <TabsTrigger value="timeline" className="text-[11px]">
            Timeline
          </TabsTrigger>
          <TabsTrigger value="exceptions" className="text-[11px]">
            Exceptions ({delivery.exceptions.length + delivery.claims.length})
          </TabsTrigger>
          <TabsTrigger value="risk" className="text-[11px]">
            Buyer Risk
          </TabsTrigger>
          <TabsTrigger value="finance" className="text-[11px]">
            Finance
          </TabsTrigger>
        </TabsList>

        <TabsContent value="timeline">
          <DeliveryTimelineTab delivery={delivery} />
        </TabsContent>

        <TabsContent value="exceptions">
          <DeliveryExceptionsTab
            delivery={delivery}
            onOpenClaimModal={onOpenClaimModal}
            onSelectResolveException={onSelectResolveException}
            onSelectTransitionClaim={onSelectTransitionClaim}
          />
        </TabsContent>

        <TabsContent value="risk">
          <DeliveryRiskTab
            delivery={delivery}
            history={customerHistory}
            loading={contextLoading}
          />
        </TabsContent>

        <TabsContent value="finance">
          <DeliveryFinanceTab
            delivery={delivery}
            observations={financialObs}
            loading={contextLoading}
          />
        </TabsContent>
      </Tabs>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Card (Visible on xl: and above) */}
      <div className="hidden xl:block">
        <Card className="shadow-sm sticky top-4">
          <CardContent className="p-4">{content}</CardContent>
        </Card>
      </div>

      {/* Mobile & Tablet Slide-Over Sheet (Visible below xl:) */}
      <div className="xl:hidden">
        <Sheet
          open={Boolean(delivery)}
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto p-4 sm:p-6">
            <SheetHeader className="sr-only">
              <SheetTitle>Delivery Details: {delivery.deliveryNumber}</SheetTitle>
              <SheetDescription>
                Inspect consignment tracking, recipient contact, claims, and actions.
              </SheetDescription>
            </SheetHeader>
            {content}
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
