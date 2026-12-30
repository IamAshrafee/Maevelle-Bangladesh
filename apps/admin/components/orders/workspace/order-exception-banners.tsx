'use client';

import {
  AlertTriangle,
  Banknote,
  Clock,
  CreditCard,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { AnimatePresence, ADMIN_MOTION, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';

import { formatOrderMoney } from './order-formatters';

interface OrderExceptionBannersProps {
  readonly order: OrderWorkspaceDto;
  readonly isStaleConflict: boolean;
  readonly onReload: () => void;
  readonly onReviewPayment?: () => void;
  readonly onOpenVerification?: () => void;
  readonly onJumpToSection?: (sectionId: string) => void;
}

interface BannerItem {
  readonly id: string;
  readonly tone: 'destructive' | 'warning' | 'info';
  readonly icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  readonly title: string;
  readonly detail: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export function OrderExceptionBanners({
  order,
  isStaleConflict,
  onReload,
  onReviewPayment,
  onOpenVerification,
  onJumpToSection,
}: OrderExceptionBannersProps) {
  const banners: BannerItem[] = [];

  if (isStaleConflict) {
    banners.push({
      id: 'stale-conflict',
      tone: 'warning',
      icon: RefreshCw,
      title: 'This order changed in another session',
      detail: 'Reload the latest state before submitting another change to avoid overwriting updates.',
      actionLabel: 'Reload latest',
      onAction: onReload,
    });
  }

  const pendingAttempts = order.payments.attempts.filter((a) => a.status === 'PENDING_VERIFICATION');
  if (pendingAttempts.length > 0) {
    banners.push({
      id: 'pending-payment',
      tone: 'info',
      icon: CreditCard,
      title: `${pendingAttempts.length} payment claim${pendingAttempts.length === 1 ? '' : 's'} awaiting verification`,
      detail: `${formatOrderMoney(order.payments.pendingVerificationAmount, order.currency)} claimed via ${pendingAttempts[0]!.paymentMethodName}. Verify before packing or dispatching.`,
      actionLabel: order.permissions.canVerifyPayments ? 'Review claim' : 'View payment',
      onAction: () => {
        if (order.permissions.canVerifyPayments && onReviewPayment) onReviewPayment();
        else onJumpToSection?.('section-payments');
      },
    });
  }

  if (order.cancellation && order.cancellation.refundSettlement === 'REFUND_PENDING') {
    banners.push({
      id: 'refund-pending',
      tone: 'warning',
      icon: Banknote,
      title: 'Cancelled order has a pending refund obligation',
      detail: `${order.cancellation.refundObligations.length} refund${order.cancellation.refundObligations.length === 1 ? '' : 's'} must be settled to close this cancellation.`,
      actionLabel: 'View refunds',
      onAction: () => onJumpToSection?.('section-returns'),
    });
  }

  if (order.payments.cashShortfalls.length > 0) {
    banners.push({
      id: 'cash-shortfall',
      tone: 'destructive',
      icon: Banknote,
      title: 'Cash shortfall recorded on this order',
      detail: `${formatOrderMoney(order.payments.cashShortfalls[0]!.amount, order.currency)} — ${order.payments.cashShortfalls[0]!.reason}`,
      actionLabel: 'View payment',
      onAction: () => onJumpToSection?.('section-payments'),
    });
  }

  const openExceptions = order.deliveries.flatMap((d) => d.openExceptions);
  if (order.deliveryStatus === 'FAILED' || openExceptions.length > 0) {
    banners.push({
      id: 'delivery-exception',
      tone: 'destructive',
      icon: Truck,
      title:
        openExceptions.length > 0
          ? `${openExceptions.length} open delivery exception${openExceptions.length === 1 ? '' : 's'}`
          : 'Delivery attempt failed',
      detail:
        openExceptions[0]?.summary ??
        'Review courier feedback and coordinate re-attempt or RTO handling.',
      actionLabel: 'View delivery',
      onAction: () => onJumpToSection?.('section-logistics'),
    });
  }

  if (
    order.risk &&
    (order.risk.overallRiskLevel === 'ELEVATED' || order.risk.overallRiskLevel === 'HIGH') &&
    order.status !== 'CANCELLED' &&
    order.status !== 'COMPLETED'
  ) {
    banners.push({
      id: 'elevated-risk',
      tone: 'destructive',
      icon: ShieldAlert,
      title:
        order.deliveryMethod === 'CUSTOMER_PICKUP'
          ? 'Elevated order risk — verify customer before handover'
          : 'Elevated delivery risk — verify customer before dispatch',
      detail: `${order.risk.signalCount} risk signal${order.risk.signalCount === 1 ? '' : 's'} detected. Recommendation: ${order.risk.recommendation.replaceAll('_', ' ')}.`,
      ...(order.capabilities.canRecordVerification && onOpenVerification
        ? { actionLabel: 'Verify customer', onAction: onOpenVerification }
        : {}),
    });
  }

  if (order.customer.activeRestrictions.length > 0 && order.status !== 'CANCELLED') {
    const restriction = order.customer.activeRestrictions[0]!;
    banners.push({
      id: 'customer-restriction',
      tone: 'warning',
      icon: AlertTriangle,
      title: `Active customer restriction: ${restriction.restrictionType.replaceAll('_', ' ')}`,
      detail: restriction.reason,
    });
  }

  const soonExpiringReservation = order.lines
    .flatMap((line) => line.reservations)
    .find((res) => {
      if (res.status !== 'ACTIVE' || !res.expiresAt) return false;
      const minsLeft = (Date.parse(res.expiresAt) - Date.now()) / 60_000;
      return minsLeft > 0 && minsLeft <= 60;
    });
  if (soonExpiringReservation && order.status === 'PENDING') {
    const minsLeft = Math.max(
      1,
      Math.round((Date.parse(soonExpiringReservation.expiresAt!) - Date.now()) / 60_000),
    );
    banners.push({
      id: 'reservation-expiring',
      tone: 'warning',
      icon: Clock,
      title: `Stock reservation expires in ~${minsLeft} min`,
      detail: `Confirm order or collect payment soon to keep stock reserved at ${soonExpiringReservation.locationName}.`,
    });
  }

  return (
    <AnimatePresence initial={false}>
      {banners.length > 0 ? (
        <motion.div
          key="exception-banners"
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={ADMIN_MOTION.fast}
          className="space-y-2.5"
        >
          {banners.map((banner) => {
            const Icon = banner.icon;
            const toneClass =
              banner.tone === 'destructive'
                ? 'border-destructive/35 bg-destructive/10 text-foreground'
                : banner.tone === 'info'
                  ? 'border-info/35 bg-info/10 text-foreground'
                  : 'border-warning/35 bg-warning/10 text-foreground';
            const iconClass =
              banner.tone === 'destructive'
                ? 'text-destructive'
                : banner.tone === 'info'
                  ? 'text-info'
                  : 'text-warning';

            return (
              <div
                key={banner.id}
                role="status"
                className={`flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${toneClass}`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <Icon className={`mt-0.5 size-4 shrink-0 ${iconClass}`} aria-hidden={true} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{banner.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{banner.detail}</p>
                  </div>
                </div>
                {banner.actionLabel && banner.onAction ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 self-start bg-card sm:self-center"
                    onClick={banner.onAction}
                  >
                    {banner.actionLabel}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
