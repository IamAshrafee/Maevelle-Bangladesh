import type { ShopperOrderDetail } from '@maevelle/contracts';
import {
  ProgressStepper,
  type ProgressStepItem,
} from '@/components/ui/progress-stepper';
import { formatOrderDate } from './order-api';

function dateMeta(iso?: string | null) {
  if (!iso) return undefined;
  return <time dateTime={iso}>{formatOrderDate(iso)}</time>;
}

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
    const steps: ProgressStepItem[] = [
      { id: 'placed', label: 'Placed', meta: dateMeta(order.placedAt), state: 'done' },
      ...(order.confirmedAt
        ? [
            {
              id: 'confirmed',
              label: 'Confirmed',
              meta: dateMeta(order.confirmedAt),
              state: 'done' as const,
            },
          ]
        : []),
      {
        id: 'cancelled',
        label: 'Cancelled',
        meta: dateMeta(order.cancelledAt),
        state: 'error',
      },
    ];
    return <ProgressStepper ariaLabel="Order milestones" steps={steps} variant="timeline" />;
  }

  const activeIndex = isDelivered ? 4 : isShipped ? 3 : isConfirmed ? 2 : 0;

  const steps: ProgressStepItem[] = [
    {
      id: 'placed',
      label: 'Placed',
      meta: dateMeta(order.placedAt),
      state: activeIndex > 0 ? 'done' : 'current',
    },
    {
      id: 'confirmed',
      label: isOnHold ? 'On hold' : 'Confirmed',
      meta: dateMeta(order.confirmedAt),
      state: isOnHold ? 'alert' : isConfirmed ? (activeIndex > 1 ? 'done' : 'current') : 'upcoming',
    },
    {
      id: 'preparing',
      label: 'Preparing',
      state: isShipped ? 'done' : isConfirmed ? 'current' : 'upcoming',
    },
    {
      id: 'shipped',
      label: hasIssue ? 'Attention' : 'Shipped',
      meta: dateMeta(shippedAt),
      state: hasIssue ? 'alert' : isDelivered ? 'done' : isShipped ? 'current' : 'upcoming',
    },
    {
      id: 'delivered',
      label: 'Delivered',
      meta: dateMeta(deliveredAt ?? order.completedAt),
      state: isDelivered ? 'done' : 'upcoming',
    },
  ];

  return <ProgressStepper ariaLabel="Order milestones" steps={steps} variant="timeline" />;
}
