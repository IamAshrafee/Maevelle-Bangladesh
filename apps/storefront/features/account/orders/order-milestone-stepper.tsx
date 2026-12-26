import type { ShopperOrderDetail } from '@maevelle/contracts';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, CheckIcon } from '@/components/ui/icons';
import { formatOrderDate } from './order-api';

type MilestoneState = 'done' | 'current' | 'upcoming';

type Milestone = {
  readonly id: string;
  readonly label: string;
  readonly date?: string | null;
  readonly state: MilestoneState;
};

export function OrderMilestoneStepper({ order }: { readonly order: ShopperOrderDetail }) {
  const isCancelled = order.status === 'CANCELLED';
  const isOnHold = order.status === 'ON_HOLD';
  const hasIssue = order.deliveryStatus === 'ISSUE';

  const shippedAt =
    order.shipments.find((shipment) => shipment.handedOverAt)?.handedOverAt ?? null;
  const deliveredAt =
    order.shipments.find((shipment) => shipment.deliveredAt)?.deliveredAt ?? null;

  const isDelivered =
    order.deliveryStatus === 'DELIVERED' || order.status === 'COMPLETED';
  const isShipped =
    isDelivered ||
    order.deliveryStatus === 'SHIPPING' ||
    order.deliveryStatus === 'PARTIALLY_DELIVERED' ||
    Boolean(shippedAt);
  const isConfirmed =
    Boolean(order.confirmedAt) ||
    order.status === 'CONFIRMED' ||
    isShipped;

  if (isCancelled) {
    const steps: Milestone[] = [
      { id: 'placed', label: 'Placed', date: order.placedAt, state: 'done' },
      ...(order.confirmedAt
        ? [{ id: 'confirmed', label: 'Confirmed', date: order.confirmedAt, state: 'done' as const }]
        : []),
      { id: 'cancelled', label: 'Cancelled', date: order.cancelledAt, state: 'current' },
    ];
    return (
      <ol aria-label="Order milestones" className="grid gap-3 sm:flex sm:items-start sm:gap-6">
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-3">
            <span
              className={cx(
                'flex size-7 shrink-0 items-center justify-center rounded-full border text-caption font-semibold',
                step.id === 'cancelled'
                  ? 'border-error bg-error-container text-on-error-container'
                  : 'border-border-strong bg-surface-container text-on-surface-variant',
              )}
            >
              {step.id === 'cancelled' ? <AlertCircleIcon size={14} /> : <CheckIcon size={13} />}
            </span>
            <div className="min-w-0">
              <p className="text-body-sm font-semibold text-on-surface">{step.label}</p>
              {step.date && (
                <p className="text-caption tabular-nums text-on-surface-variant">
                  <time dateTime={step.date}>{formatOrderDate(step.date)}</time>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    );
  }

  const activeIndex = isDelivered
    ? 4
    : isShipped
      ? 3
      : isConfirmed
        ? 2
        : 0;

  const steps: Milestone[] = [
    {
      id: 'placed',
      label: 'Placed',
      date: order.placedAt,
      state: activeIndex > 0 ? 'done' : 'current',
    },
    {
      id: 'confirmed',
      label: isOnHold ? 'On hold' : 'Confirmed',
      date: order.confirmedAt,
      state: isConfirmed ? (activeIndex > 1 ? 'done' : 'current') : 'upcoming',
    },
    {
      id: 'preparing',
      label: 'Preparing',
      date: null,
      state: isShipped ? 'done' : isConfirmed ? 'current' : 'upcoming',
    },
    {
      id: 'shipped',
      label: hasIssue ? 'Attention' : 'Shipped',
      date: shippedAt,
      state: isDelivered ? 'done' : isShipped ? 'current' : 'upcoming',
    },
    {
      id: 'delivered',
      label: 'Delivered',
      date: deliveredAt ?? order.completedAt,
      state: isDelivered ? 'done' : 'upcoming',
    },
  ];

  return (
    <ol
      aria-label="Order milestones"
      className="grid gap-3 sm:grid-cols-5 sm:gap-2"
    >
      {steps.map((step, index) => {
        const done = step.state === 'done';
        const current = step.state === 'current';
        const isAlert = (hasIssue && step.id === 'shipped') || (isOnHold && step.id === 'confirmed');
        return (
          <li key={step.id} className="relative flex items-start gap-3 sm:flex-col sm:items-center sm:text-center">
            {/* Horizontal connector on desktop */}
            {index > 0 && (
              <span
                aria-hidden="true"
                className={cx(
                  'hidden h-0.5 w-[calc(100%-2rem)] sm:absolute sm:right-[calc(50%+1rem)] sm:top-3.5 sm:block',
                  done || current ? 'bg-primary' : 'bg-border-subtle',
                )}
              />
            )}
            {/* Vertical connector on mobile */}
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cx(
                  'absolute left-3.5 top-7 h-[calc(100%+0.5rem)] w-px sm:hidden',
                  done ? 'bg-primary' : 'bg-border-subtle',
                )}
              />
            )}

            <span
              className={cx(
                'relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors',
                isAlert
                  ? 'border-warning bg-warning-subtle text-warning-foreground'
                  : done
                    ? 'border-primary bg-primary text-on-primary'
                    : current
                      ? 'border-primary bg-primary-subtle text-primary ring-2 ring-primary/20'
                      : 'border-border bg-surface-container-lowest text-on-surface-variant',
              )}
            >
              {isAlert ? (
                <AlertCircleIcon size={14} />
              ) : done ? (
                <CheckIcon size={13} />
              ) : (
                <span className={cx('size-2 rounded-full', current ? 'bg-primary' : 'bg-border-strong/50')} />
              )}
            </span>

            <div className="min-w-0">
              <p
                className={cx(
                  'text-caption sm:text-body-sm',
                  done || current ? 'font-semibold text-on-surface' : 'font-medium text-on-surface-variant',
                )}
              >
                {step.label}
              </p>
              {step.date && (
                <p className="text-caption tabular-nums text-on-surface-variant">
                  <time dateTime={step.date}>{formatOrderDate(step.date)}</time>
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
