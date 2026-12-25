import { it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicOrderTrackingDto } from '@maevelle/contracts';
import { transformPublicTrackingToConsignment } from './types';
import { OrderTrackView } from './components/order-track-view';
import { OrderTrackActiveConsignment } from './components/order-track-active-consignment';
import { OrderTrackParcelContents } from './components/order-track-parcel-contents';

let mockSearchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ back: () => {}, push: () => {} }),
}));

it('prefills order number from ?orderNumber= query parameter', () => {
  mockSearchParams = new URLSearchParams('orderNumber=MV-DEEP-42');
  const html = renderToStaticMarkup(<OrderTrackView />);
  mockSearchParams = new URLSearchParams();
  expect(html).toContain('value="MV-DEEP-42"');
});

it('renders a clean two-field tracking form without fake consignments or hardcoded WhatsApp numbers', () => {
  const html = renderToStaticMarkup(<OrderTrackView />);
  expect(html).toContain('Track your order');
  expect(html).toContain('Order number');
  expect(html).toContain('Phone number');
  expect(html).toContain('Track order');
  for (const forbidden of [
    'Access your order securely',
    'MB-84291',
    'Nusrat Jahan',
    '01844-399210',
    'wa.me/8801894623835',
  ]) {
    expect(html).not.toContain(forbidden);
  }
});

it('retains exact decimal money and never invents carrier, rider, estimate or receipt verification', () => {
  const value = transformPublicTrackingToConsignment({
    orderNumber: 'SYN-EXACT',
    status: 'CONFIRMED',
    paymentStatus: 'UNPAID',
    paymentMethod: 'COD',
    fulfillmentStatus: 'PENDING',
    deliveryStatus: 'NOT_STARTED',
    createdAt: '2026-11-10T00:00:00Z',
    merchandiseGross: '81.1250',
    discountTotal: '0',
    deliveryAmount: '0',
    total: '81.1250',
    currency: 'BDT',
    destination: {},
    delivery: null,
    lines: [
      {
        productTitle: 'Synthetic item',
        variantTitle: 'Variant',
        sku: 'SYN-1',
        quantity: '1',
        imageUrl: null,
        unitPrice: '81.1250',
        net: '81.1250',
        options: [],
      },
    ],
  } as unknown as PublicOrderTrackingDto);
  expect(value.originalPayable).toBe('81.1250');
  expect(value.items[0]!.unitPrice).toBe('81.1250');
  expect(value.carrierName).toBe('Courier not assigned');
  expect(value.estimatedArrivalTitle).toBe('Delivery estimate unavailable');
  expect(value.progressStages.map((s) => `${s.key}:${s.state}`)).toEqual([
    'placed:completed',
    'confirmed:current',
    'dispatched:upcoming',
    'delivered:upcoming',
  ]);
  expect(JSON.stringify(value)).not.toMatch(
    /Verified payment|Pathao Logistics|01844-399210|Tomorrow|Quality Approved/,
  );
});

it('renders authoritative shipment details, safe HTTPS tracking link, timeline, and totals', () => {
  const consignment = transformPublicTrackingToConsignment({
    orderNumber: 'MV-2026-1001',
    status: 'CONFIRMED',
    paymentStatus: 'PARTIALLY_PAID',
    paymentMethod: 'BKASH_MANUAL',
    fulfillmentStatus: 'FULFILLED',
    deliveryStatus: 'IN_TRANSIT',
    currency: 'BDT',
    merchandiseGross: '2400.00',
    discountTotal: '200.00',
    deliveryAmount: '80.00',
    taxAmount: '0',
    paymentFeeAmount: '0',
    roundingAdjustment: '0',
    total: '2280.00',
    amountPaid: '500.00',
    outstandingAmount: '1780.00',
    createdAt: '2026-12-20T09:00:00.000Z',
    confirmedAt: '2026-12-20T10:00:00.000Z',
    completedAt: null,
    cancelledAt: null,
    destination: { area: 'Banani', city: 'Dhaka', district: 'Dhaka', countryCode: 'BD' },
    delivery: {
      carrierName: 'Steadfast',
      trackingReference: 'SF-900123',
      trackingUrl: 'https://steadfast.example/track/SF-900123',
      estimatedDeliveryAt: '2026-12-22T12:00:00.000Z',
      deliveredAt: null,
    },
    shipments: [
      {
        deliveryNumber: 'DEL-1001',
        operationalStatus: 'IN_TRANSIT',
        outcomeStatus: 'PENDING',
        carrierName: 'Steadfast',
        trackingReference: 'SF-900123',
        trackingUrl: 'https://steadfast.example/track/SF-900123',
        handedOverAt: '2026-12-21T06:00:00.000Z',
        estimatedDeliveryAt: '2026-12-22T12:00:00.000Z',
        deliveredAt: null,
        failedAt: null,
        lastTrackingEventAt: '2026-12-21T08:00:00.000Z',
        items: [
          {
            productTitle: 'Silk Scarf',
            variantTitle: 'Ivory',
            sku: 'SCARF-IV',
            quantity: '1',
            deliveredQuantity: '0',
          },
        ],
        events: [
          {
            eventType: 'IN_TRANSIT',
            normalizedStatus: 'IN_TRANSIT',
            source: 'PROVIDER',
            occurredAt: '2026-12-21T08:00:00.000Z',
          },
        ],
        attempts: [],
      },
    ],
    timeline: [
      {
        key: 'in-transit',
        category: 'DELIVERY',
        status: 'IN_TRANSIT',
        title: 'In transit',
        description: 'Parcel DEL-1001',
        occurredAt: '2026-12-21T08:00:00.000Z',
      },
      {
        key: 'placed',
        category: 'ORDER',
        status: 'PLACED',
        title: 'Order placed',
        description: 'Order #MV-2026-1001 was received.',
        occurredAt: '2026-12-20T09:00:00.000Z',
      },
    ],
    lines: [
      {
        productTitle: 'Silk Scarf',
        variantTitle: 'Ivory',
        sku: 'SCARF-IV',
        quantity: '1',
        imageUrl: null,
        unitPrice: '2400.00',
        net: '2200.00',
        lineStatus: 'ACTIVE',
        cancelledAt: null,
        options: [],
      },
    ],
  });

  const statusHtml = renderToStaticMarkup(
    <OrderTrackActiveConsignment consignment={consignment} />,
  );
  const summaryHtml = renderToStaticMarkup(
    <OrderTrackParcelContents consignment={consignment} />,
  );
  expect(statusHtml).toContain('DEL-1001');
  expect(statusHtml).toContain('Steadfast');
  expect(statusHtml).toContain('SF-900123');
  expect(statusHtml).toContain('https://steadfast.example/track/SF-900123');
  expect(statusHtml).toContain('Banani, Dhaka, Dhaka');
  expect(statusHtml).toContain('In transit');
  expect(summaryHtml).toContain('Silk Scarf');
  expect(summaryHtml).toContain('bKash');
  expect(summaryHtml).toContain('Amount paid');
  expect(summaryHtml).toContain('Balance due');
});

it('drops unsafe non-HTTPS tracking URLs and renders cancelled orders cleanly', () => {
  const consignment = transformPublicTrackingToConsignment({
    orderNumber: 'MV-CANCEL-1',
    status: 'CANCELLED',
    paymentStatus: 'CANCELLED',
    paymentMethod: 'COD',
    fulfillmentStatus: 'CANCELLED',
    deliveryStatus: 'CANCELLED',
    currency: 'BDT',
    merchandiseGross: '1000',
    discountTotal: '0',
    deliveryAmount: '0',
    total: '1000',
    createdAt: '2026-12-20T09:00:00.000Z',
    cancelledAt: '2026-12-20T11:00:00.000Z',
    destination: { area: null, city: 'Dhaka', district: null, countryCode: 'BD' },
    delivery: {
      carrierName: null,
      trackingReference: null,
      trackingUrl: 'javascript:alert(1)',
      estimatedDeliveryAt: null,
      deliveredAt: null,
    },
    shipments: [],
    lines: [],
  });
  expect(consignment.trackingUrl).toBeNull();
  const statusHtml = renderToStaticMarkup(
    <OrderTrackActiveConsignment consignment={consignment} />,
  );
  expect(statusHtml).toContain('Order cancelled');
  expect(statusHtml).toContain('cancelled before a parcel was dispatched');
  expect(statusHtml).not.toContain('javascript:');
});
