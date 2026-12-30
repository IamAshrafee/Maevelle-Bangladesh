'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

import type { CourierAccountDto, OrderWorkspacePaymentAttempt } from '@maevelle/contracts';

import { CourierBookingDialog } from '@/components/delivery/courier-booking-dialog';
import { ADMIN_MOTION, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';
import { AdminPage, ErrorState, PageSkeleton } from '@/components/ui/page-shell';
import { SectionAnchorNav, type SectionAnchorItem } from '@/components/ui/section-anchor-nav';
import { toast } from '@/components/ui/toast';
import { DetailWorkspace } from '@/components/workspaces/detail-workspace';
import { ApiRequestError, fetchApiData } from '@/lib/api';

import { CancelOrderDialog } from '../cancel-order-dialog';
import { CompleteOrderDialog } from '../complete-order-dialog';
import { ConvertDeliveryMethodDialog } from '../convert-delivery-method-dialog';
import { CreateFulfillmentDialog } from '../create-fulfillment-dialog';
import { HoldOrderDialog } from '../hold-order-dialog';
import { OrderGiftPackingSlip } from '../order-gift-packing-slip';
import { OrderPrintableInvoice } from '../order-printable-invoice';
import { PickupHandoverDialog } from '../pickup-handover-dialog';
import { RecordVerificationDialog } from '../record-verification-dialog';

import { EditGiftOptionsSheet } from './edit-gift-options-sheet';
import { EditPickupDetailsSheet } from './edit-pickup-details-sheet';
import { toLegacyOrderDetailDto } from './order-adapter';
import { OrderAttributionCard } from './order-attribution-card';
import { OrderCommandHeader } from './order-command-header';
import { OrderCommsCard } from './order-comms-card';
import { OrderCustomerCard } from './order-customer-card';
import { OrderExceptionBanners } from './order-exception-banners';
import { formatAddressLines } from './order-formatters';
import { OrderItemsCard } from './order-items-card';
import { OrderKpiStrip } from './order-kpi-strip';
import { OrderLogisticsCard } from './order-logistics-card';
import { OrderMobileActionBar } from './order-mobile-action-bar';
import { OrderNotesCard } from './order-notes-card';
import { OrderPaymentsCard } from './order-payments-card';
import { OrderReturnsCard } from './order-returns-card';
import { OrderReviewsCard } from './order-reviews-card';
import { OrderRiskCard } from './order-risk-card';
import { OrderTimelineCard } from './order-timeline-card';
import { OrderUnitEconomicsCard } from './order-unit-economics-card';
import { useOrderWorkspace } from './use-order-workspace';

export function OrderWorkspace({ orderId }: { readonly orderId: string }) {
  const {
    order,
    isInitialLoading,
    isRefreshing,
    error,
    isStaleConflict,
    refresh,
    markStaleConflict,
  } = useOrderWorkspace(orderId);

  const [printMode, setPrintMode] = useState<'invoice' | 'gift-slip'>('invoice');
  const [printRequestSeq, setPrintRequestSeq] = useState(0);
  const [activeSection, setActiveSection] = useState('section-items');

  const [verifyOpen, setVerifyOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [fulfillmentOpen, setFulfillmentOpen] = useState(false);
  const [giftSheetOpen, setGiftSheetOpen] = useState(false);
  const [pickupEditOpen, setPickupEditOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<OrderWorkspacePaymentAttempt | null>(null);

  const [bookingDeliveryId, setBookingDeliveryId] = useState<string | null>(null);
  const [courierAccounts, setCourierAccounts] = useState<readonly CourierAccountDto[]>([]);

  const [transitionFeedback, setTransitionFeedback] = useState<{
    orderMessage: string;
    smsEffect: string;
    tone: 'success' | 'warning' | 'info';
  } | null>(null);

  // Safe default for Ctrl+P / Cmd+P on gift orders with hidden prices.
  useEffect(() => {
    if (!order) return;
    setPrintMode(order.isGift && order.hidePricesOnParcel ? 'gift-slip' : 'invoice');
  }, [order?.id, order?.isGift, order?.hidePricesOnParcel]);

  useEffect(() => {
    if (printRequestSeq === 0) return;
    window.print();
  }, [printRequestSeq, printMode]);

  // Restore safe price-hidden default after printing an explicit invoice on a gift order.
  useEffect(() => {
    if (!order || !order.isGift || !order.hidePricesOnParcel) return;
    const onAfterPrint = () => setPrintMode('gift-slip');
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, [order?.id, order?.isGift, order?.hidePricesOnParcel]);

  // Lazy-load courier accounts only when opening the inline booking sheet.
  useEffect(() => {
    if (!bookingDeliveryId || courierAccounts.length > 0) return;
    let cancelled = false;
    fetchApiData<readonly CourierAccountDto[]>('/admin/deliveries/courier-accounts')
      .then((rows) => {
        if (!cancelled) setCourierAccounts(rows ?? []);
      })
      .catch((caught) => {
        if (!cancelled) {
          setCourierAccounts([]);
          toast.add({
            title: 'Could not load courier accounts',
            description: caught instanceof Error ? caught.message : 'Manual booking remains available.',
            type: 'error',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookingDeliveryId, courierAccounts.length]);

  const legacyOrder = useMemo(() => (order ? toLegacyOrderDetailDto(order) : null), [order]);

  const sections = useMemo<SectionAnchorItem[]>(() => {
    if (!order) return [];
    const activeLineCount = order.lines.filter((l) => l.status === 'ACTIVE').length;
    const items: SectionAnchorItem[] = [
      { id: 'section-items', label: 'Items', badge: activeLineCount },
      {
        id: 'section-payments',
        label: 'Payment',
        ...(order.payments.hasPendingVerification ? { hasError: true } : {}),
      },
      {
        id: 'section-logistics',
        label: order.deliveryMethod === 'CUSTOMER_PICKUP' ? 'Pickup' : 'Delivery',
        ...(order.deliveryStatus === 'FAILED' ? { hasError: true } : {}),
      },
    ];
    if (order.permissions.canViewUnitEconomics && order.unitEconomics) {
      items.push({ id: 'section-economics', label: 'Profit' });
    }
    if (
      order.returnCases.length > 0 ||
      order.payments.refunds.length > 0 ||
      order.cancellation
    ) {
      items.push({
        id: 'section-returns',
        label: 'Returns',
        ...(order.returnCases.length > 0 ? { badge: order.returnCases.length } : {}),
      });
    }
    items.push({ id: 'section-timeline', label: 'Timeline', badge: order.timeline.length });
    return items;
  }, [order]);

  // Scroll-spy keeps SectionAnchorNav synced as operators scroll.
  useEffect(() => {
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-120px 0px -60% 0px', threshold: 0.05 },
    );
    for (const s of sections) {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sections]);

  // Lightweight operator shortcuts (ignored while typing or using modifier keys).
  useEffect(() => {
    if (!order) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'r') {
        event.preventDefault();
        void refresh();
      } else if (key === 'p') {
        event.preventDefault();
        setPrintMode(order.isGift && order.hidePricesOnParcel ? 'gift-slip' : 'invoice');
        setPrintRequestSeq((seq) => seq + 1);
      } else if (
        key === 'v' &&
        order.permissions.canManageOrders &&
        order.capabilities.canRecordVerification
      ) {
        event.preventDefault();
        setVerifyOpen(true);
      } else if (key === 'n' && order.permissions.canManageOrders) {
        event.preventDefault();
        const noteEl = document.getElementById('new-order-note-input');
        noteEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        noteEl?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, refresh]);

  function jumpToSection(id: string) {
    setActiveSection(id);
    const target = document.getElementById(id);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleMarkPickupReady() {
    if (!order) return;
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/pickup-ready`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      toast.add({ title: 'Order marked ready for pickup', type: 'success' });
      void refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        markStaleConflict();
      }
      toast.add({
        title: 'Could not mark pickup ready',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    }
  }

  async function handleResumeFromMobile() {
    if (!order) return;
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/resume`, {
        method: 'POST',
        body: JSON.stringify({ version: order.version }),
      });
      toast.add({ title: 'Order resumed', type: 'success' });
      void refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        markStaleConflict();
      }
      toast.add({
        title: 'Could not resume order',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    }
  }

  if (isInitialLoading) {
    return <PageSkeleton variant="detail" widthVariant="wide" />;
  }

  if (error || !order || !legacyOrder) {
    return (
      <AdminPage variant="wide">
        <ErrorState
          title="Could not load order"
          message={error || 'Order was not found.'}
          onRetry={() => void refresh()}
        />
      </AdminPage>
    );
  }

  const bookingDelivery = bookingDeliveryId
    ? order.deliveries.find((d) => d.id === bookingDeliveryId) ?? null
    : null;
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';

  return (
    <>
      <div className="print:hidden pb-20 sm:pb-0">
        {isRefreshing ? (
          <div
            aria-hidden="true"
            className="fixed inset-x-0 top-0 z-50 h-0.5 bg-primary/20 overflow-hidden"
          >
            <div className="h-full w-1/3 animate-pulse bg-primary" />
          </div>
        ) : null}

        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={ADMIN_MOTION.panel}
        >
          <DetailWorkspace
            widthVariant="wide"
            header={
              <div className="space-y-4">
                <OrderCommandHeader
                  order={order}
                  legacyOrder={legacyOrder}
                  isRefreshing={isRefreshing}
                  onRefresh={() => void refresh()}
                  onStaleConflict={markStaleConflict}
                  onPrintInvoice={() => {
                    setPrintMode('invoice');
                    setPrintRequestSeq((seq) => seq + 1);
                  }}
                  onPrintGiftSlip={() => {
                    setPrintMode('gift-slip');
                    setPrintRequestSeq((seq) => seq + 1);
                  }}
                  onOpenGiftSheet={() => setGiftSheetOpen(true)}
                  onOpenPickupEdit={() => setPickupEditOpen(true)}
                  onMarkPickupReady={() => void handleMarkPickupReady()}
                  onOpenHandover={() => setHandoverOpen(true)}
                  onOpenFulfillment={() => setFulfillmentOpen(true)}
                  onOpenVerify={() => setVerifyOpen(true)}
                  onOpenConvertMethod={() => setConvertOpen(true)}
                  onOpenComplete={() => setCompleteOpen(true)}
                  onOpenHold={() => setHoldOpen(true)}
                  onOpenCancel={() => setCancelOpen(true)}
                  onConfirmed={(feedback) => {
                    if (feedback) setTransitionFeedback(feedback);
                    void refresh();
                  }}
                />
                <SectionAnchorNav
                  sections={sections}
                  activeId={activeSection}
                  onSelect={setActiveSection}
                  ariaLabel="Order sections"
                />
              </div>
            }
            kpiStrip={
              <div className="space-y-3">
                {transitionFeedback ? (
                  <div
                    role="status"
                    className={`flex flex-col justify-between gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center ${
                      transitionFeedback.tone === 'success'
                        ? 'border-success/35 bg-success/10 text-foreground'
                        : transitionFeedback.tone === 'info'
                          ? 'border-info/35 bg-info/10 text-foreground'
                          : 'border-warning/35 bg-warning/10 text-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">{transitionFeedback.orderMessage}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">Notification:</span>{' '}
                          {transitionFeedback.smsEffect}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setTransitionFeedback(null)}
                      className="self-end text-xs sm:self-auto"
                    >
                      Dismiss
                    </Button>
                  </div>
                ) : null}

                <OrderExceptionBanners
                  order={order}
                  isStaleConflict={isStaleConflict}
                  onReload={() => void refresh()}
                  onReviewPayment={() => jumpToSection('section-payments')}
                  onOpenVerification={() => setVerifyOpen(true)}
                  onJumpToSection={jumpToSection}
                />

                <OrderKpiStrip order={order} />
              </div>
            }
            primary={
              <>
                <OrderItemsCard
                  order={order}
                  legacyOrder={legacyOrder}
                  onUpdated={() => void refresh()}
                  onStaleConflict={markStaleConflict}
                  onOpenGiftSheet={() => setGiftSheetOpen(true)}
                />
                <OrderPaymentsCard
                  order={order}
                  onUpdated={() => void refresh()}
                  rejectTarget={rejectTarget}
                  onRejectTargetChange={setRejectTarget}
                />
                <OrderLogisticsCard
                  order={order}
                  onOpenPickupEdit={() => setPickupEditOpen(true)}
                  onMarkPickupReady={() => void handleMarkPickupReady()}
                  onOpenHandover={() => setHandoverOpen(true)}
                  onOpenFulfillment={() => setFulfillmentOpen(true)}
                  onOpenConvertMethod={() => setConvertOpen(true)}
                  onOpenBookCourier={(deliveryId) => setBookingDeliveryId(deliveryId)}
                />
                <OrderUnitEconomicsCard order={order} />
                <OrderReturnsCard order={order} />
                <OrderReviewsCard order={order} />
                <OrderTimelineCard timeline={order.timeline} />
              </>
            }
            rail={
              <>
                <OrderRiskCard
                  order={order}
                  onUpdated={() => void refresh()}
                  onOpenVerify={() => setVerifyOpen(true)}
                />
                <OrderCustomerCard
                  order={order}
                  legacyOrder={legacyOrder}
                  onUpdated={() => void refresh()}
                  onStaleConflict={markStaleConflict}
                  onOpenPickupEdit={() => setPickupEditOpen(true)}
                  onOpenConvertMethod={() => setConvertOpen(true)}
                />
                <OrderCommsCard order={order} onUpdated={() => void refresh()} />
                <OrderNotesCard order={order} onUpdated={() => void refresh()} />
                <OrderAttributionCard order={order} />
              </>
            }
          />
        </motion.div>

        <OrderMobileActionBar
          order={order}
          onRefresh={() => void refresh()}
          onConfirmed={(feedback) => {
            if (feedback) setTransitionFeedback(feedback);
            void refresh();
          }}
          onStaleConflict={markStaleConflict}
          onMarkPickupReady={() => void handleMarkPickupReady()}
          onOpenHandover={() => setHandoverOpen(true)}
          onOpenFulfillment={() => setFulfillmentOpen(true)}
          onOpenVerify={() => setVerifyOpen(true)}
          onOpenGiftSheet={() => setGiftSheetOpen(true)}
          onOpenPickupEdit={() => setPickupEditOpen(true)}
          onOpenConvertMethod={() => setConvertOpen(true)}
          onOpenComplete={() => setCompleteOpen(true)}
          onOpenHold={() => setHoldOpen(true)}
          onOpenCancel={() => setCancelOpen(true)}
          onResume={() => void handleResumeFromMobile()}
          onPrintInvoice={() => {
            setPrintMode('invoice');
            setPrintRequestSeq((seq) => seq + 1);
          }}
          onPrintGiftSlip={() => {
            setPrintMode('gift-slip');
            setPrintRequestSeq((seq) => seq + 1);
          }}
        />
      </div>

      {/* Single authoritative secondary sheets & dialogs */}
      <RecordVerificationDialog
        orderId={order.id}
        orderNumber={order.displayReference ?? order.orderNumber}
        customerPhone={order.customer.piiMasked ? '' : order.customer.phone}
        open={verifyOpen}
        onOpenChange={setVerifyOpen}
        onCompleted={() => void refresh()}
      />

      {isPickup ? (
        <PickupHandoverDialog
          order={legacyOrder}
          open={handoverOpen}
          onOpenChange={setHandoverOpen}
          onCompleted={() => void refresh()}
          onStaleConflict={markStaleConflict}
        />
      ) : (
        <CreateFulfillmentDialog
          orderId={order.id}
          currentVersion={order.version}
          lines={legacyOrder.lines.filter((line) => line.status === 'ACTIVE')}
          open={fulfillmentOpen}
          onOpenChange={setFulfillmentOpen}
          onCompleted={() => void refresh()}
          onStaleConflict={markStaleConflict}
        />
      )}

      <EditGiftOptionsSheet
        order={order}
        open={giftSheetOpen}
        onOpenChange={setGiftSheetOpen}
        onCompleted={() => void refresh()}
        onStaleConflict={markStaleConflict}
      />

      {isPickup && order.pickup ? (
        <EditPickupDetailsSheet
          order={order}
          open={pickupEditOpen}
          onOpenChange={setPickupEditOpen}
          onCompleted={() => void refresh()}
          onStaleConflict={markStaleConflict}
        />
      ) : null}

      <ConvertDeliveryMethodDialog
        order={legacyOrder}
        targetMethod={isPickup ? 'HOME_DELIVERY' : 'CUSTOMER_PICKUP'}
        open={convertOpen}
        onOpenChange={setConvertOpen}
        onCompleted={() => void refresh()}
        onStaleConflict={markStaleConflict}
      />

      <CompleteOrderDialog
        orderId={order.id}
        orderNumber={order.displayReference ?? order.orderNumber}
        open={completeOpen}
        onOpenChange={setCompleteOpen}
        onCompleted={() => void refresh()}
      />

      <HoldOrderDialog
        orderId={order.id}
        orderNumber={order.displayReference ?? order.orderNumber}
        currentVersion={order.version}
        open={holdOpen}
        onOpenChange={setHoldOpen}
        onCompleted={() => void refresh()}
        onStaleConflict={markStaleConflict}
      />

      <CancelOrderDialog
        orderId={order.id}
        orderNumber={order.displayReference ?? order.orderNumber}
        currentVersion={order.version}
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        onCompleted={() => void refresh()}
        onStaleConflict={markStaleConflict}
      />

      {bookingDelivery ? (
        <CourierBookingDialog
          open={Boolean(bookingDelivery)}
          onOpenChange={(open) => {
            if (!open) setBookingDeliveryId(null);
          }}
          deliveryId={bookingDelivery.id}
          version={bookingDelivery.version}
          deliveryNumber={bookingDelivery.deliveryNumber}
          recipient={{
            name: order.deliveryAddress?.recipientName ?? order.customer.displayName,
            phone: order.deliveryAddress?.phone ?? order.customer.phone,
            address: order.deliveryAddress
              ? formatAddressLines(order.deliveryAddress).join(', ')
              : '',
          }}
          cod={{
            required: bookingDelivery.codRequired,
            expectedAmount: bookingDelivery.codExpectedAmount,
            currency: order.currency,
          }}
          courierAccounts={courierAccounts}
          customerShippingCharge={order.deliveryAmount}
          onSuccess={async () => {
            setBookingDeliveryId(null);
            await refresh();
          }}
        />
      ) : null}

      {printMode === 'gift-slip' && order.isGift ? (
        <OrderGiftPackingSlip order={legacyOrder} />
      ) : (
        <OrderPrintableInvoice order={legacyOrder} />
      )}
    </>
  );
}
