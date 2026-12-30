import { presentMoney, type OrderWorkspaceDto } from '@maevelle/contracts';

const DHAKA_DATE_TIME = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

const DHAKA_DATE = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeZone: 'Asia/Dhaka',
});

export function formatOrderMoney(amount: string | null | undefined, currency = 'BDT'): string {
  if (amount == null) return '—';
  const result = presentMoney(amount, { currency });
  return result.text;
}

export function formatOrderQty(value: string | number | null | undefined): string {
  if (value == null) return '0';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return Number.isInteger(num) ? num.toString() : num.toFixed(2).replace(/\.?0+$/, '');
}

export function formatOrderDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DHAKA_DATE_TIME.format(date);
}

export function formatOrderDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DHAKA_DATE.format(date);
}

export function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return '—';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return diffSec < 0 ? 'soon' : 'just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatOrderDate(value);
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes == null || minutes < 0) return '—';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatDurationHours(hours: number | null | undefined): string {
  if (hours == null || hours < 0) return '—';
  if (hours < 24) return `${hours.toFixed(1).replace(/\.0$/, '')}h`;
  const d = Math.floor(hours / 24);
  const h = Math.round(hours - d * 24);
  return h === 0 ? `${d}d` : `${d}d ${h}h`;
}

export function orderDisplayRef(order: Pick<OrderWorkspaceDto, 'displayReference' | 'orderNumber'>): string {
  return order.displayReference ?? order.orderNumber;
}

export function paymentMethodLabel(
  method: OrderWorkspaceDto['payments']['method'],
  deliveryMethod: OrderWorkspaceDto['deliveryMethod'],
): string {
  if (method === 'COD') {
    return deliveryMethod === 'CUSTOMER_PICKUP' ? 'Pay at pickup' : 'Cash on Delivery';
  }
  if (method === 'BKASH_MANUAL') return 'bKash';
  if (method === 'NAGAD_MANUAL') return 'Nagad';
  return method;
}

export function channelLabel(channel: string): string {
  return channel
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function buildTelHref(phone: string | null | undefined, piiMasked: boolean): string | null {
  if (!phone || piiMasked) return null;
  const cleaned = phone.replace(/[^0-9+]/g, '');
  return cleaned.length >= 6 ? `tel:${cleaned}` : null;
}

export function buildWhatsAppHref(
  phone: string | null | undefined,
  piiMasked: boolean,
  text?: string,
): string | null {
  if (!phone || piiMasked) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `880${digits.slice(1)}`;
  }
  if (digits.length < 10) return null;
  return text
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${digits}`;
}

export function buildOrderSummaryText(order: OrderWorkspaceDto): string {
  const ref = orderDisplayRef(order);
  const activeLines = order.lines.filter((line) => line.status === 'ACTIVE');
  const linesText = activeLines
    .map(
      (line) =>
        `• ${line.productTitle}${line.variantTitle ? ` (${line.variantTitle})` : ''} × ${formatOrderQty(line.quantity)} — ${formatOrderMoney(line.net, order.currency)}`,
    )
    .join('\n');

  const destination =
    order.deliveryMethod === 'CUSTOMER_PICKUP' && order.pickup
      ? `Pickup: ${order.pickup.locationName}${order.pickup.effectiveAddress ? ` — ${order.pickup.effectiveAddress}` : ''}`
      : order.deliveryAddress
        ? `Delivery: ${[
            order.deliveryAddress.addressLine1,
            order.deliveryAddress.area,
            order.deliveryAddress.city ?? order.deliveryAddress.district,
          ]
            .filter(Boolean)
            .join(', ')}`
        : 'Delivery: Not set';

  const latestTracking = order.deliveries.find((d) => d.trackingReference)?.trackingReference;
  return [
    `Maevelle Bangladesh — Order ${ref}`,
    `Status: ${order.status.replaceAll('_', ' ')} | Payment: ${order.payments.status.replaceAll('_', ' ')}`,
    '',
    linesText,
    '',
    `Total: ${formatOrderMoney(order.total, order.currency)} (${paymentMethodLabel(order.payments.method, order.deliveryMethod)})`,
    Number(order.payments.outstandingAmount) > 0
      ? `Due: ${formatOrderMoney(order.payments.outstandingAmount, order.currency)}`
      : null,
    destination,
    latestTracking ? `Tracking: ${latestTracking}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export function formatAddressLines(
  address: NonNullable<OrderWorkspaceDto['deliveryAddress']>,
): string[] {
  const line2 = [address.area, address.city, address.district, address.postalCode]
    .filter(Boolean)
    .join(', ');
  return [
    address.addressLine1,
    address.addressLine2 ?? null,
    line2 || null,
    address.countryCode && address.countryCode !== 'BD' ? address.countryCode : null,
  ].filter((part): part is string => Boolean(part));
}
