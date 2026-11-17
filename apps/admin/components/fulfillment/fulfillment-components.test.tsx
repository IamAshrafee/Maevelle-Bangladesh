import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FulfillmentDto } from '@maevelle/contracts';

import { FulfillmentStatsStrip } from './fulfillment-stats-strip';
import { FulfillmentToolbar } from './fulfillment-toolbar';
import { FulfillmentTable } from './fulfillment-table';
import { FulfillmentPrintablePicklist } from './fulfillment-printable-picklist';

const mockFulfillment: FulfillmentDto = {
  id: 'ful-001',
  version: 1,
  fulfillmentNumber: 'FUL-2026-0001',
  orderId: 'ord-100',
  orderNumber: 'ORD-1001',
  locationId: 'loc-1',
  locationName: 'Banani Central Warehouse',
  status: 'READY',
  createdAt: '2026-11-17T12:00:00Z',
  lines: [
    {
      id: 'line-1',
      orderLineId: 'order-line-1',
      sku: 'PANJABI-SLK-M',
      productTitle: 'Pure Silk Panjabi - Midnight Blue (M)',
      quantity: '2',
      consumed: '0',
    },
  ],
  recipient: {
    name: 'Tamim Iqbal',
    phone: '01712345678',
    address: 'House 12, Road 4, Dhanmondi',
    city: 'Dhaka',
    district: 'Dhaka',
  },
  paymentMethod: 'COD',
  totalAmount: '4500.00',
  currencyCode: 'BDT',
  delivery: {
    id: 'del-001',
    deliveryNumber: 'DEL-2026-0001',
    operationalStatus: 'READY',
    courierName: 'Pathao Courier',
    trackingReference: 'TRK-987654321',
    codRequired: true,
    codExpectedAmount: '4500.00',
  },
  totalUnits: 2,
};

describe('Fulfillment Components Tests', () => {
  it('renders FulfillmentStatsStrip with accurate counts and metric cards', () => {
    const markup = renderToStaticMarkup(
      <FulfillmentStatsStrip
        fulfillments={[mockFulfillment]}
        activeStatusFilter="ALL"
        onSelectStatusFilter={() => {}}
      />,
    );

    expect(markup).toContain('All Orders');
    expect(markup).toContain('Draft &amp; Ready');
    expect(markup).toContain('In Picking');
    expect(markup).toContain('Ready to Ship');
    expect(markup).toContain('Dispatched');
  });

  it('renders FulfillmentToolbar with search, status filters and warehouse selector', () => {
    const markup = renderToStaticMarkup(
      <FulfillmentToolbar
        query=""
        onQueryChange={() => {}}
        statusFilter="ALL"
        onStatusFilterChange={() => {}}
        locationFilter="ALL"
        onLocationFilterChange={() => {}}
        locations={[
          {
            id: 'loc-1',
            code: 'BANANI-1',
            name: 'Banani Central Warehouse',
            status: 'ACTIVE',
            locationType: 'WAREHOUSE',
            capabilities: ['STOCK_HOLDING'],
            version: 1,
          },
        ]}
        totalCount={1}
        filteredCount={1}
        loading={false}
        onRefresh={() => {}}
        onResetFilters={() => {}}
      />,
    );

    expect(markup).toContain('Search fulfillment #, order #, customer, phone, SKU, warehouse');
    expect(markup).toContain('All Warehouses');
    expect(markup).toContain('Banani Central Warehouse');
    expect(markup).toContain('Ready');
    expect(markup).toContain('Packed');
  });

  it('renders FulfillmentTable with rich columns and recipient destination details', () => {
    const markup = renderToStaticMarkup(
      <FulfillmentTable
        items={[mockFulfillment]}
        loading={false}
        selectedId={mockFulfillment.id}
        onSelectFulfillment={() => {}}
        onPrintPicklist={() => {}}
      />,
    );

    expect(markup).toContain('FUL-2026-0001');
    expect(markup).toContain('ORD-1001');
    expect(markup).toContain('Tamim Iqbal');
    expect(markup).toContain('Dhaka');
    expect(markup).toContain('Banani Central Warehouse');
    expect(markup).toContain('DEL-2026-0001');
    expect(markup).toContain('Pathao Courier');
  });

  it('renders FulfillmentPrintablePicklist for print media with COD and customer details', () => {
    const markup = renderToStaticMarkup(
      <FulfillmentPrintablePicklist fulfillment={mockFulfillment} />,
    );

    expect(markup).toContain('Picklist &amp; Packing Slip');
    expect(markup).toContain('FUL-2026-0001');
    expect(markup).toContain('ORD-1001');
    expect(markup).toContain('Tamim Iqbal');
    expect(markup).toContain('01712345678');
    expect(markup).toContain('House 12, Road 4, Dhanmondi');
    expect(markup).toContain('Pure Silk Panjabi - Midnight Blue (M)');
    expect(markup).toContain('PANJABI-SLK-M');
    expect(markup).toContain('COD Due at Handover:');
    expect(markup).toContain('Shelf Picking Sign-off');
    expect(markup).toContain('Parcel Packing &amp; Quality Check');
  });

  it('renders FulfillmentTable pagination when items exceed pageSize', () => {
    const multipleItems = Array.from({ length: 25 }, (_, i) => ({
      ...mockFulfillment,
      id: `ful-${i + 1}`,
      fulfillmentNumber: `FUL-2026-${String(i + 1).padStart(4, '0')}`,
    }));

    const markup = renderToStaticMarkup(
      <FulfillmentTable
        items={multipleItems}
        loading={false}
        selectedId="ful-1"
        onSelectFulfillment={() => {}}
        page={1}
        pageSize={10}
        onPageChange={() => {}}
      />,
    );

    expect(markup).toContain('Showing');
    expect(markup).toContain('1');
    expect(markup).toContain('10');
    expect(markup).toContain('25');
    expect(markup).toContain('Page');
    expect(markup).toContain('3');
    expect(markup).toContain('Next');
  });
});
