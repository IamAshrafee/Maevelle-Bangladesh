import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DeliveryDto } from '@maevelle/contracts';

import { DeliveryStatsStrip } from './delivery-stats-strip';
import { DeliveryToolbar } from './delivery-toolbar';
import { DeliveryCommercialCard } from './panels/delivery-commercial-card';
import { CourierQuoteCard } from './courier-quote-card';

const mockDelivery: DeliveryDto = {
  id: 'del-001',
  version: 1,
  deliveryNumber: 'DEL-2026-0001',
  orderId: 'ord-100',
  orderNumber: 'ORD-1001',
  fulfillmentId: 'ful-200',
  fulfillmentNumber: 'FUL-2001',
  method: 'HOME_DELIVERY',
  operationalStatus: 'READY',
  outcomeStatus: 'PENDING',
  recipient: {
    name: 'Tamim Iqbal',
    phone: '01712345678',
    address: 'House 12, Road 4, Dhanmondi, Dhaka',
  },
  cod: {
    required: true,
    expectedAmount: '2450.00',
    currency: 'BDT',
  },
  lines: [
    {
      orderLineId: 'line-1',
      sku: 'PANJABI-SLK-M',
      quantity: '1',
    },
  ],
  events: [
    {
      type: 'DELIVERY_CREATED',
      source: 'OPERATOR',
      occurredAt: '2026-11-17T12:00:00Z',
    },
  ],
  attempts: [],
  exceptions: [],
  claims: [],
};

describe('Delivery components unit tests', () => {
  it('renders DeliveryStatsStrip with accurate counts and metric titles', () => {
    const markup = renderToStaticMarkup(
      <DeliveryStatsStrip
        deliveries={[mockDelivery]}
        totalCount={12}
        stats={{
          total: 12,
          ready: 3,
          inTransit: 6,
          delivered: 2,
          failedOrRto: 1,
        }}
        activeFilter="READY"
      />,
    );

    expect(markup).toContain('Total Deliveries');
    expect(markup).toContain('Needs Booking');
    expect(markup).toContain('In Transit');
    expect(markup).toContain('Failures &amp; RTO');
    expect(markup).toContain('12');
    expect(markup).toContain('3');
    expect(markup).toContain('6');
  });

  it('renders DeliveryToolbar with quick filter pills and search placeholder', () => {
    const markup = renderToStaticMarkup(
      <DeliveryToolbar
        query="Tamim"
        onQueryChange={() => {}}
        statusFilter="READY"
        onStatusFilterChange={() => {}}
        totalItemsCount={12}
        selectedCount={0}
        onClearSelection={() => {}}
        onBatchPrint={() => {}}
      />,
    );

    expect(markup).toContain('Needs Booking');
    expect(markup).toContain('In Transit');
    expect(markup).toContain('Delivered');
    expect(markup).toContain('Issues &amp; RTO');
    expect(markup).toContain('Search delivery consignment #');
  });

  it('renders DeliveryCommercialCard with order, fulfillment, and COD amount', () => {
    const markup = renderToStaticMarkup(
      <DeliveryCommercialCard delivery={mockDelivery} />,
    );

    expect(markup).toContain('ORD-1001');
    expect(markup).toContain('FUL-2001');
    expect(markup).toContain('2,450');
  });

  it('renders CourierQuoteCard with quote breakdown', () => {
    const markup = renderToStaticMarkup(
      <CourierQuoteCard
        quote={{
          id: 'quote-1',
          amount: '120.00',
          currency: 'BDT',
          baseAmount: '100.00',
          codFeeAmount: '20.00',
        }}
        customerShippingCharge="150.00"
        providerName="Pathao Courier"
      />,
    );

    expect(markup).toContain('Pathao Courier Live Quote');
    expect(markup).toContain('120');
    expect(markup).toContain('100');
    expect(markup).toContain('20');
    expect(markup).toContain('30 coverage');
  });
});
