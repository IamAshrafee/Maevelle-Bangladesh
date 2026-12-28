import type {
  OrderStatusDto,
  PublicOrderTrackingDto,
  PublicOrderTrackingShipmentDto,
  PublicOrderTrackingTimelineStepDto,
} from '@maevelle/contracts';
import {
  orderStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/features/checkout/placement-labels';
import { shipmentLabels } from '@/features/account/orders/order-labels';

export interface ConsignmentItem {
  readonly id: string;
  readonly title: string;
  readonly variantDescription: string;
  readonly sku: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly netPrice: string;
  readonly imageUrl?: string | null;
  readonly cancelled: boolean;
}

export interface ConsignmentShipmentEvent {
  readonly title: string;
  readonly occurredAt: string;
  readonly status: string;
}

export interface ConsignmentDeliveryAttempt {
  readonly attemptNumber: number;
  readonly attemptedAt: string;
  readonly outcomeLabel: string;
  readonly nextAttemptAt: string | null;
}

export interface ConsignmentShipment {
  readonly deliveryNumber: string;
  readonly statusCode: string;
  readonly statusLabel: string;
  readonly outcomeStatus: string;
  readonly carrierName: string;
  readonly hasCarrier: boolean;
  readonly trackingWaybill: string | null;
  readonly trackingUrl: string | null;
  readonly handedOverAt: string | null;
  readonly estimatedDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly failedAt: string | null;
  readonly items: readonly {
    readonly productTitle: string;
    readonly variantTitle: string | null;
    readonly sku: string;
    readonly quantity: string;
    readonly deliveredQuantity: string;
  }[];
  readonly events: readonly ConsignmentShipmentEvent[];
  readonly attempts: readonly ConsignmentDeliveryAttempt[];
}

export interface ConsignmentTimelineStep {
  readonly key: string;
  readonly title: string;
  readonly timestamp: string;
  readonly occurredAt: string;
  readonly description: string | null;
  readonly status: 'completed' | 'active' | 'pending' | 'issue';
}

export interface ConsignmentProgressStage {
  readonly key: 'placed' | 'confirmed' | 'dispatched' | 'delivered';
  readonly label: string;
  readonly state: 'completed' | 'current' | 'upcoming';
}

export type ConsignmentTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export interface ConsignmentData {
  readonly orderNumber: string;
  readonly orderStatus: OrderStatusDto;
  readonly orderStatusText: string;
  readonly statusBadgeText: string;
  readonly statusTone: ConsignmentTone;
  readonly isPulseActive: boolean;
  readonly deliveryStatusText: string;
  readonly currency: string;
  readonly placedAt: string;
  readonly placedAtFormatted: string;
  readonly estimatedArrivalTitle: string;
  readonly estimatedArrivalSubtitle: string;
  readonly carrierName: string;
  readonly trackingWaybill: string;
  readonly trackingUrl: string | null;
  readonly progressStages: readonly ConsignmentProgressStage[];
  readonly shipments: readonly ConsignmentShipment[];
  readonly timeline: readonly ConsignmentTimelineStep[];
  readonly items: readonly ConsignmentItem[];
  readonly paymentMethodText: string;
  readonly paymentStatusText: string;
  readonly settlementStatus: string | null;
  readonly merchandiseGross: string;
  readonly discountTotal: string;
  readonly deliveryAmount: string;
  readonly taxAmount: string;
  readonly paymentFeeAmount: string;
  readonly roundingAdjustment: string;
  readonly originalPayable: string;
  readonly amountPaid: string;
  readonly outstandingAmount: string;
  readonly deliveryAddress: string | null;
  readonly isRealBackendOrder: boolean;
}

const DELIVERY_STATUS_TEXT: Record<string, string> = {
  NOT_STARTED: 'Preparing for dispatch',
  PENDING: 'Ready for courier',
  IN_TRANSIT: 'In transit',
  PARTIALLY_DELIVERED: 'Partially delivered',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery needs attention',
  CANCELLED: 'Delivery cancelled',
};

const DELIVERY_EVENT_LABELS: Record<string, string> = {
  CREATED: 'Shipment created',
  READY: 'Parcel prepared for dispatch',
  BOOKING: 'Courier booking started',
  BOOKED: 'Courier booked',
  HANDED_OVER: 'Handed over to courier',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery attempt unsuccessful',
  CANCELLED: 'Shipment cancelled',
  RTO_INITIATED: 'Return to Maevelle initiated',
  RETURNING: 'Returning to Maevelle',
  RETURNED_TO_ORIGIN: 'Returned to Maevelle',
  LOST: 'Shipment needs attention',
  DAMAGED: 'Shipment needs attention',
};

const ATTEMPT_OUTCOME_LABELS: Record<string, string> = {
  DELIVERED: 'Delivered successfully',
  CUSTOMER_UNAVAILABLE: 'Recipient unavailable',
  CUSTOMER_REFUSED: 'Delivery refused',
  ADDRESS_NOT_FOUND: 'Address could not be located',
  RESCHEDULE_REQUESTED: 'Reschedule requested',
  PHONE_UNREACHABLE: 'Phone unreachable',
  PROVIDER_FAILURE: 'Courier delivery issue',
  OTHER_FAILED: 'Delivery attempt unsuccessful',
};

const DHAKA_DATE_TIME = new Intl.DateTimeFormat('en-BD', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Dhaka',
});

const DHAKA_DATE = new Intl.DateTimeFormat('en-BD', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'Asia/Dhaka',
});

const DHAKA_TIME = new Intl.DateTimeFormat('en-BD', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Dhaka',
});

export function formatTrackingDateTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? DHAKA_DATE_TIME.format(date) : value;
}

export function formatTrackingDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? DHAKA_DATE.format(date) : value;
}

export function formatTrackingQuantity(value: string | number): string {
  return String(value).replace(/\.(\d*?[1-9])?0+$/, (_, digits: string | undefined) =>
    digits ? `.${digits}` : '',
  );
}

export function hasNonZeroAmount(value: string | undefined | null): boolean {
  if (!value) return false;
  return !/^-?0(?:\.0+)?$/.test(value.trim());
}

function readableCode(code: string): string {
  return code
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

function mapShipment(shipment: PublicOrderTrackingShipmentDto): ConsignmentShipment {
  const carrier = shipment.carrierName?.trim() || null;
  return {
    deliveryNumber: shipment.deliveryNumber,
    statusCode: shipment.operationalStatus,
    statusLabel:
      shipmentLabels[shipment.operationalStatus] ?? readableCode(shipment.operationalStatus),
    outcomeStatus: shipment.outcomeStatus,
    carrierName: carrier ?? 'Courier not assigned',
    hasCarrier: Boolean(carrier),
    trackingWaybill: shipment.trackingReference?.trim() || null,
    trackingUrl: safeHttpsUrl(shipment.trackingUrl),
    handedOverAt: shipment.handedOverAt,
    estimatedDeliveryAt: shipment.estimatedDeliveryAt,
    deliveredAt: shipment.deliveredAt,
    failedAt: shipment.failedAt,
    items: shipment.items,
    events: shipment.events.map((event) => {
      const code = event.normalizedStatus || event.eventType;
      return {
        title: DELIVERY_EVENT_LABELS[code] ?? readableCode(code),
        occurredAt: event.occurredAt,
        status: code,
      };
    }),
    attempts: shipment.attempts.map((attempt) => ({
      attemptNumber: attempt.attemptNumber,
      attemptedAt: attempt.attemptedAt,
      outcomeLabel: ATTEMPT_OUTCOME_LABELS[attempt.outcome] ?? readableCode(attempt.outcome),
      nextAttemptAt: attempt.nextAttemptAt,
    })),
  };
}

function buildProgressStages(order: PublicOrderTrackingDto): readonly ConsignmentProgressStage[] {
  const delivered = order.deliveryStatus === 'DELIVERED' || order.status === 'COMPLETED';
  const dispatched =
    delivered ||
    order.deliveryStatus === 'IN_TRANSIT' ||
    order.deliveryStatus === 'PARTIALLY_DELIVERED' ||
    Boolean(order.shipments?.some((s) => Boolean(s.handedOverAt)));
  const confirmed =
    dispatched ||
    order.status === 'CONFIRMED' ||
    order.fulfillmentStatus === 'IN_PROGRESS' ||
    order.fulfillmentStatus === 'PARTIALLY_FULFILLED' ||
    order.fulfillmentStatus === 'FULFILLED' ||
    Boolean(order.confirmedAt);

  if (delivered) {
    return [
      { key: 'placed', label: 'Placed', state: 'completed' },
      { key: 'confirmed', label: 'Confirmed', state: 'completed' },
      { key: 'dispatched', label: 'Dispatched', state: 'completed' },
      { key: 'delivered', label: 'Delivered', state: 'completed' },
    ];
  }
  if (dispatched) {
    return [
      { key: 'placed', label: 'Placed', state: 'completed' },
      { key: 'confirmed', label: 'Confirmed', state: 'completed' },
      { key: 'dispatched', label: 'Dispatched', state: 'current' },
      { key: 'delivered', label: 'Delivered', state: 'upcoming' },
    ];
  }
  if (confirmed) {
    return [
      { key: 'placed', label: 'Placed', state: 'completed' },
      { key: 'confirmed', label: 'Confirmed', state: 'current' },
      { key: 'dispatched', label: 'Dispatched', state: 'upcoming' },
      { key: 'delivered', label: 'Delivered', state: 'upcoming' },
    ];
  }
  return [
    { key: 'placed', label: 'Placed', state: 'current' },
    { key: 'confirmed', label: 'Confirmed', state: 'upcoming' },
    { key: 'dispatched', label: 'Dispatched', state: 'upcoming' },
    { key: 'delivered', label: 'Delivered', state: 'upcoming' },
  ];
}

function mapTimeline(
  order: PublicOrderTrackingDto,
  orderStatusText: string,
): readonly ConsignmentTimelineStep[] {
  const source: readonly PublicOrderTrackingTimelineStepDto[] | undefined = order.timeline;
  if (source && source.length > 0) {
    return source.map((step, index) => {
      const isIssue = [
        'FAILED',
        'LOST',
        'DAMAGED',
        'CANCELLED',
        'CUSTOMER_UNAVAILABLE',
        'CUSTOMER_REFUSED',
        'ADDRESS_NOT_FOUND',
        'PHONE_UNREACHABLE',
        'PROVIDER_FAILURE',
        'OTHER_FAILED',
      ].includes(step.status);
      return {
        key: step.key,
        title: step.title,
        timestamp: formatTrackingDateTime(step.occurredAt),
        occurredAt: step.occurredAt,
        description: step.description,
        status: isIssue ? 'issue' : index === 0 ? 'active' : 'completed',
      };
    });
  }

  const fallback: ConsignmentTimelineStep[] = [
    {
      key: `order-placed-${order.orderNumber}`,
      title: 'Order placed',
      timestamp: formatTrackingDateTime(order.createdAt),
      occurredAt: order.createdAt,
      description: `Order #${order.orderNumber} was recorded.`,
      status: 'completed',
    },
    {
      key: `order-status-${order.orderNumber}`,
      title: orderStatusText,
      timestamp: 'Current status',
      occurredAt: order.createdAt,
      description: 'Payment and delivery statuses are tracked separately.',
      status: order.status === 'CANCELLED' ? 'issue' : 'active',
    },
  ];
  if (order.delivery?.deliveredAt) {
    fallback.push({
      key: `order-delivered-${order.orderNumber}`,
      title: 'Delivered',
      timestamp: formatTrackingDateTime(order.delivery.deliveredAt),
      occurredAt: order.delivery.deliveredAt,
      description: 'Recorded delivery completion.',
      status: 'completed',
    });
  }
  return fallback;
}

export function transformPublicTrackingToConsignment(
  order: PublicOrderTrackingDto,
): ConsignmentData {
  const orderStatusText = orderStatusLabel[order.status] ?? readableCode(order.status);
  const deliveryStatusText =
    DELIVERY_STATUS_TEXT[order.deliveryStatus] ?? readableCode(order.deliveryStatus);

  const isCancelled = order.status === 'CANCELLED';
  const isOnHold = order.status === 'ON_HOLD';
  const isDelivered = order.deliveryStatus === 'DELIVERED';
  const isIssue = order.deliveryStatus === 'FAILED';
  const isPartiallyDelivered = order.deliveryStatus === 'PARTIALLY_DELIVERED';
  const isInTransit =
    order.deliveryStatus === 'IN_TRANSIT' || order.fulfillmentStatus === 'FULFILLED';
  const isPreparing = order.fulfillmentStatus === 'IN_PROGRESS';

  let statusBadgeText = orderStatusText;
  let statusTone: ConsignmentTone = 'neutral';
  if (isCancelled) {
    statusBadgeText = 'Cancelled';
    statusTone = 'danger';
  } else if (isIssue) {
    statusBadgeText = 'Delivery needs attention';
    statusTone = 'warning';
  } else if (isOnHold) {
    statusBadgeText = 'On hold';
    statusTone = 'warning';
  } else if (isDelivered) {
    statusBadgeText = 'Delivered';
    statusTone = 'success';
  } else if (isPartiallyDelivered) {
    statusBadgeText = 'Partially delivered';
    statusTone = 'brand';
  } else if (isInTransit) {
    statusBadgeText = order.delivery?.carrierName
      ? `In transit · ${order.delivery.carrierName}`
      : 'In transit';
    statusTone = 'brand';
  } else if (isPreparing) {
    statusBadgeText = 'Preparing your order';
    statusTone = 'brand';
  } else if (order.status === 'CONFIRMED') {
    statusBadgeText = 'Confirmed';
    statusTone = 'brand';
  }

  const carrierName = order.delivery?.carrierName?.trim() || 'Courier not assigned';
  const trackingWaybill = order.delivery?.trackingReference?.trim() || 'Tracking unavailable';
  const trackingUrl = safeHttpsUrl(order.delivery?.trackingUrl);

  let estimatedArrivalTitle = 'Delivery estimate unavailable';
  let estimatedArrivalSubtitle = 'Updates appear once dispatched';
  if (isCancelled) {
    estimatedArrivalTitle = 'Order cancelled';
    estimatedArrivalSubtitle = order.cancelledAt
      ? `Cancelled ${formatTrackingDate(order.cancelledAt)}`
      : 'No delivery scheduled';
  } else if (order.delivery?.deliveredAt) {
    estimatedArrivalTitle = 'Delivered';
    estimatedArrivalSubtitle = formatTrackingDate(order.delivery.deliveredAt);
  } else if (order.delivery?.estimatedDeliveryAt) {
    const estDate = new Date(order.delivery.estimatedDeliveryAt);
    if (Number.isFinite(estDate.getTime())) {
      estimatedArrivalTitle = DHAKA_DATE.format(estDate);
      estimatedArrivalSubtitle = `Around ${DHAKA_TIME.format(estDate)}`;
    }
  } else if (isInTransit) {
    estimatedArrivalSubtitle = 'Check courier updates for arrival timing';
  }

  const shipments = (order.shipments ?? []).map(mapShipment);
  const items: ConsignmentItem[] = order.lines.map((line, idx) => {
    const optionSummary = line.options?.length
      ? line.options.map((opt) => `${opt.name}: ${opt.value}`).join(' · ')
      : '';
    return {
      id: `${line.sku || 'item'}-${idx}`,
      title: line.productTitle,
      variantDescription: line.variantTitle || optionSummary || 'Standard edition',
      sku: line.sku,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      netPrice: line.net,
      imageUrl: line.imageUrl,
      cancelled: line.lineStatus === 'CANCELLED',
    };
  });

  const paymentMethodText = Object.hasOwn(paymentMethodLabel, order.paymentMethod)
    ? paymentMethodLabel[order.paymentMethod as keyof typeof paymentMethodLabel]
    : readableCode(order.paymentMethod);

  const destParts = [
    order.destination.area,
    order.destination.city,
    order.destination.district,
  ].filter(Boolean);

  return {
    orderNumber: order.displayReference ?? order.orderNumber,
    orderStatus: order.status,
    orderStatusText,
    statusBadgeText,
    statusTone,
    isPulseActive: !isCancelled && !isDelivered && (isInTransit || isPreparing),
    deliveryStatusText,
    currency: order.currency || 'BDT',
    placedAt: order.createdAt,
    placedAtFormatted: formatTrackingDateTime(order.createdAt),
    estimatedArrivalTitle,
    estimatedArrivalSubtitle,
    carrierName,
    trackingWaybill,
    trackingUrl,
    progressStages: buildProgressStages(order),
    shipments,
    timeline: mapTimeline(order, orderStatusText),
    items,
    paymentMethodText,
    paymentStatusText: paymentStatusLabel(order.paymentStatus),
    settlementStatus: order.settlementStatus ?? null,
    merchandiseGross: order.merchandiseGross,
    discountTotal: order.discountTotal,
    deliveryAmount: order.deliveryAmount,
    taxAmount: order.taxAmount ?? '0',
    paymentFeeAmount: order.paymentFeeAmount ?? '0',
    roundingAdjustment: order.roundingAdjustment ?? '0',
    originalPayable: order.total,
    amountPaid: order.amountPaid ?? '0',
    outstandingAmount: order.outstandingAmount ?? '0',
    deliveryAddress: destParts.length > 0 ? destParts.join(', ') : null,
    isRealBackendOrder: true,
  };
}
