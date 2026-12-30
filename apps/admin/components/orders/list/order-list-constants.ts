import {
  csvCell,
  type OrderListSortDto,
  type OrderQueueSummaryDto,
  type OrderSummaryDto,
} from '@maevelle/contracts';

export const ORDER_STATUSES = [
  'ALL',
  'PENDING',
  'CONFIRMED',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED',
] as const;

export const ORDER_PAYMENT_STATUSES = [
  'ALL',
  'UNPAID',
  'PAYMENT_PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'EXPIRED',
  'CANCELLED',
] as const;

export const ORDER_FULFILLMENT_STATUSES = [
  'ALL',
  'UNFULFILLED',
  'PARTIALLY_FULFILLED',
  'IN_PROGRESS',
  'FULFILLED',
  'CANCELLED',
] as const;

export const ORDER_DELIVERY_STATUSES = [
  'ALL',
  'NOT_STARTED',
  'PENDING',
  'READY_FOR_PICKUP',
  'IN_TRANSIT',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
] as const;

export const ORDER_SALES_CHANNELS = [
  'ALL',
  'STOREFRONT',
  'ADMIN',
  'FACEBOOK',
  'INSTAGRAM',
  'WHATSAPP',
  'PHONE',
  'EXTERNAL_API',
  'IMPORT',
] as const;

export const ORDER_PAYMENT_METHODS = ['ALL', 'COD', 'BKASH_MANUAL', 'NAGAD_MANUAL'] as const;
export const ORDER_DELIVERY_METHODS = ['ALL', 'HOME_DELIVERY', 'CUSTOMER_PICKUP'] as const;
export const ORDER_SOURCES = ['ALL', 'STOREFRONT', 'MANUAL'] as const;
export const ORDER_GIFT_FILTERS = ['ALL', 'GIFT', 'STANDARD'] as const;
export const ORDER_RISK_LEVELS = [
  'ALL',
  'ELEVATED',
  'MODERATE',
  'LOW',
  'INSUFFICIENT_HISTORY',
] as const;

export const ORDER_SORT_OPTIONS: readonly { value: OrderListSortDto; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'total_desc', label: 'Highest total' },
  { value: 'total_asc', label: 'Lowest total' },
];

export const ORDER_PAGE_SIZES = [25, 50, 100] as const;

export type OperationalQueue =
  | 'ALL'
  | 'NEEDS_REVIEW'
  | 'PAYMENT_REVIEW'
  | 'ON_HOLD'
  | 'TO_FULFILL'
  | 'READY_FOR_PICKUP'
  | 'IN_DELIVERY'
  | 'DELIVERY_ISSUES'
  | 'COMPLETED'
  | 'CANCELLED';

export function allowedValue<const T extends readonly string[]>(
  values: T,
  candidate: string | null,
): T[number] {
  return values.includes(candidate as T[number]) ? (candidate as T[number]) : values[0]!;
}

export function enumLabel(value: string): string {
  if (value === 'ALL') return 'All';
  if (value === 'CUSTOMER_PICKUP') return 'Customer Pickup';
  if (value === 'HOME_DELIVERY') return 'Home Delivery';
  if (value === 'BKASH_MANUAL') return 'bKash';
  if (value === 'NAGAD_MANUAL') return 'Nagad';
  if (value === 'COD') return 'Cash on Delivery';
  if (value === 'GIFT') return 'Gift Orders';
  if (value === 'STANDARD') return 'Standard Orders';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function listPaymentMethodLabel(
  method: OrderSummaryDto['paymentMethod'],
  deliveryMethod?: OrderSummaryDto['deliveryMethod'],
): string {
  if (method === 'COD') {
    return deliveryMethod === 'CUSTOMER_PICKUP' ? 'Pay at pickup' : 'COD';
  }
  if (method === 'BKASH_MANUAL') return 'bKash';
  if (method === 'NAGAD_MANUAL') return 'Nagad';
  return enumLabel(method);
}

const YYYY_MM_DD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts a YYYY-MM-DD calendar date in Asia/Dhaka (+06:00) to UTC ISO bounds. Returns undefined if invalid. */
export function dhakaDateStartIso(dateStr: string): string | undefined {
  if (!YYYY_MM_DD_RE.test(dateStr)) return undefined;
  const parsed = new Date(`${dateStr}T00:00:00.000+06:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function dhakaDateEndIso(dateStr: string): string | undefined {
  if (!YYYY_MM_DD_RE.test(dateStr)) return undefined;
  const parsed = new Date(`${dateStr}T23:59:59.999+06:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

const DHAKA_YMD = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dhakaDateKey(date: Date = new Date()): string {
  return DHAKA_YMD.format(date);
}

export function dhakaDaysAgoKey(daysAgo: number): string {
  const now = new Date();
  const target = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  return dhakaDateKey(target);
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function safeTagHexColor(color?: string | null): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : null;
}

export function resolveActiveQueue(params: {
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryStatus: string;
}): OperationalQueue {
  if (params.status === 'PENDING' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'NEEDS_REVIEW';
  }
  if (params.paymentStatus === 'PAYMENT_PENDING' && params.status === 'ALL' && params.fulfillmentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'PAYMENT_REVIEW';
  }
  if (params.status === 'ON_HOLD' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'ON_HOLD';
  }
  if (params.status === 'CONFIRMED' && params.fulfillmentStatus === 'UNFULFILLED' && params.paymentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'TO_FULFILL';
  }
  if (params.deliveryStatus === 'READY_FOR_PICKUP' && params.status === 'ALL' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL') {
    return 'READY_FOR_PICKUP';
  }
  if (params.deliveryStatus === 'IN_TRANSIT' && params.status === 'ALL' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL') {
    return 'IN_DELIVERY';
  }
  if (params.deliveryStatus === 'FAILED' && params.status === 'ALL' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL') {
    return 'DELIVERY_ISSUES';
  }
  if (params.status === 'COMPLETED' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'COMPLETED';
  }
  if (params.status === 'CANCELLED' && params.paymentStatus === 'ALL' && params.fulfillmentStatus === 'ALL' && params.deliveryStatus === 'ALL') {
    return 'CANCELLED';
  }
  return 'ALL';
}

export function queueCount(summary: OrderQueueSummaryDto | null, queue: OperationalQueue): number | undefined {
  if (!summary) return undefined;
  switch (queue) {
    case 'ALL':
      return summary.allCount;
    case 'NEEDS_REVIEW':
      return summary.needsReviewCount;
    case 'PAYMENT_REVIEW':
      return summary.paymentReviewCount;
    case 'ON_HOLD':
      return summary.onHoldCount;
    case 'TO_FULFILL':
      return summary.toFulfillCount;
    case 'READY_FOR_PICKUP':
      return summary.readyForPickupCount;
    case 'IN_DELIVERY':
      return summary.inDeliveryCount;
    case 'DELIVERY_ISSUES':
      return summary.deliveryIssuesCount;
    case 'COMPLETED':
      return summary.completedCount;
    case 'CANCELLED':
      return summary.cancelledCount;
  }
}

export const ORDERS_CSV_HEADERS = [
  'Order Reference',
  'Order Number',
  'Order ID',
  'Created At (ISO)',
  'Status',
  'Payment Status',
  'Payment Method',
  'Fulfillment Status',
  'Delivery Status',
  'Delivery Method',
  'Pickup Location',
  'Gift Order',
  'Items Count',
  'Risk Level',
  'Sales Channel',
  'Source',
  'Customer Name',
  'Phone',
  'Email',
  'City',
  'Area',
  'Delivery Amount',
  'Total Amount',
  'Collected Amount (Gross)',
  'Net Collected Amount',
  'Balance Due',
  'Customer Order Count',
  'Currency',
  'Tags',
] as const;

export function buildOrdersCsv(items: readonly OrderSummaryDto[]): string {
  const rows = [
    ORDERS_CSV_HEADERS,
    ...items.map((item) => [
      item.displayReference ?? '',
      item.orderNumber,
      item.id,
      item.createdAt,
      item.status,
      item.paymentStatus,
      item.paymentMethod,
      item.fulfillmentStatus,
      item.deliveryStatus,
      item.deliveryMethod ?? 'HOME_DELIVERY',
      item.pickupLocationName ?? '',
      item.isGift ? 'YES' : 'NO',
      item.itemCount ?? '',
      item.riskLevel ?? 'UNCHECKED',
      item.salesChannel,
      item.source,
      item.customerName ?? '',
      item.customerPhone ?? '',
      item.customerEmail ?? '',
      item.deliveryCity ?? '',
      item.deliveryArea ?? '',
      item.deliveryAmount,
      item.total,
      item.collectedAmount ?? '',
      item.netCollectedAmount ?? '',
      item.balanceDue ?? '',
      item.customerOrderCount ?? '',
      item.currency,
      (item.tags ?? []).map((t) => t.label ?? t.name ?? '').filter(Boolean).join('; '),
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blobUrl = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.setAttribute('href', blobUrl);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
