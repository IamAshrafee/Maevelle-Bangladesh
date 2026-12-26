import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ShopperOrderDetail } from '@maevelle/contracts';
import { createAccountReadCache } from './account-read-cache';
import { OrderInvoicePrint } from './orders/order-invoice-print';
import { paymentStatusBadgeVariant } from './orders/order-labels';
import { OrderMilestoneStepper } from './orders/order-milestone-stepper';
import { normalizeProfileMobileInput, stripBdCountryCode } from './profile/profile-forms';
import { shopperMonogram } from './use-account-summary';

const baseOrder: ShopperOrderDetail = {
  id: '01950000-0000-7000-8000-000000000001',
  number: 'MV-2026-0042',
  placedAt: '2026-12-20T09:00:00.000Z',
  status: 'CONFIRMED',
  currency: 'BDT',
  total: '2450.0000',
  itemCount: 1,
  paymentStatus: 'PAID',
  deliveryStatus: 'SHIPPING',
  previewItems: [{ title: 'Silk Jamdani Scarf', thumbnailUrl: null, quantity: '1' }],
  checkoutId: '01950000-0000-7000-8000-000000000002',
  merchant: {
    name: 'Maevelle Bangladesh',
    supportEmail: 'concierge@maevelle.bd',
    supportPhone: '+8801700000000',
  },
  originalTotal: '2450.0000',
  subtotal: '2400.0000',
  discount: '0.0000',
  deliveryCharge: '50.0000',
  tax: '0.0000',
  paymentFee: '0.0000',
  roundingAdjustment: '0.0000',
  payment: {
    method: 'BKASH_MANUAL',
    allocated: '2450.0000',
    refundedFromAllocation: '0.0000',
    outstanding: '0.0000',
    authorizedWaiver: '0.0000',
    settlementStatus: 'SETTLED_BY_RECEIPTS',
  },
  lines: [
    {
      id: 'line-1',
      productId: 'prod-1',
      variantId: 'var-1',
      productHandle: 'silk-jamdani-scarf',
      sku: 'MV-SJ-001',
      title: 'Silk Jamdani Scarf',
      variant: 'Berry / Standard',
      thumbnailUrl: null,
      quantity: '1.000000',
      unitPrice: '2400.0000',
      grossAmount: '2400.0000',
      discountAmount: '0.0000',
      total: '2400.0000',
      cancelledAt: null,
      canReorder: true,
      availabilityStatus: 'AVAILABLE',
      availableQuantity: 3,
    },
  ],
  deliveryAddress: {
    recipient: 'Nadia Rahman',
    phone: '+8801712345678',
    line1: 'House 12, Road 4',
    line2: 'Banani',
    area: 'Banani',
    city: 'Dhaka',
    district: 'Dhaka',
    postalCode: '1213',
  },
  billingAddress: null,
  shipments: [
    {
      id: 'ship-1',
      status: 'IN_TRANSIT',
      carrier: 'Steadfast',
      trackingNumber: 'SF-987654321',
      trackingUrl: 'https://steadfast.example/SF-987654321',
      handedOverAt: '2026-12-21T10:00:00.000Z',
      deliveredAt: null,
      items: [{ lineId: 'line-1', quantity: '1.000000', deliveredQuantity: '0.000000' }],
    },
  ],
  returns: [],
  refunds: [],
  confirmedAt: '2026-12-20T10:00:00.000Z',
  completedAt: null,
  cancelledAt: null,
};

describe('account polish helpers & components', () => {
  it('normalizes Bangladesh mobile numbers for PhoneInput display and API submission', () => {
    expect(stripBdCountryCode('+8801712345678')).toBe('1712345678');
    expect(stripBdCountryCode('01712345678')).toBe('1712345678');
    expect(stripBdCountryCode('8801712-345678')).toBe('1712345678');
    expect(normalizeProfileMobileInput('1712345678')).toBe('01712345678');
    expect(normalizeProfileMobileInput('০১৭১২৩৪৫৬৭৮')).toBe('01712345678');
    expect(normalizeProfileMobileInput('+880 1712-345678')).toBe('01712345678');
    expect(normalizeProfileMobileInput('   ')).toBe('');
  });

  it('derives clean monograms safely', () => {
    expect(shopperMonogram('Nadia Rahman')).toBe('NR');
    expect(shopperMonogram('Farhana')).toBe('F');
    expect(shopperMonogram('  Ayesha   K.   Islam  ')).toBe('AI');
    expect(shopperMonogram('')).toBeNull();
    expect(shopperMonogram(null)).toBeNull();
  });

  it('maps payment status badges safely including unknown values', () => {
    expect(paymentStatusBadgeVariant('PAID')).toBe('success');
    expect(paymentStatusBadgeVariant('PAYMENT_PENDING')).toBe('warning');
    expect(paymentStatusBadgeVariant('EXPIRED')).toBe('danger');
    expect(paymentStatusBadgeVariant('UNPAID')).toBe('neutral');
    expect(paymentStatusBadgeVariant('FUTURE_STATUS')).toBe('neutral');
  });

  it('notifies subscribers on accountReadCache write, invalidate, and clear', () => {
    const cache = createAccountReadCache(() => 0);
    const onChange = vi.fn();
    const unsub = cache.subscribe(onChange);
    cache.authorize('owner-a');
    cache.write('owner-a', 'overview', { ordersCount: 2 }, cache.ticket());
    expect(onChange).toHaveBeenCalledTimes(1);
    cache.invalidate();
    expect(onChange).toHaveBeenCalledTimes(2);
    cache.clear();
    expect(onChange).toHaveBeenCalledTimes(3);
    unsub();
    cache.write('owner-a', 'overview', { ordersCount: 3 }, cache.ticket());
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('renders printable boutique invoice with merchant, address, SKU, and totals', () => {
    const html = renderToStaticMarkup(<OrderInvoicePrint order={baseOrder} />);
    expect(html).toContain('print:block');
    expect(html).toContain('Maevelle Bangladesh');
    expect(html).toContain('MV-2026-0042');
    expect(html).toContain('MV-SJ-001');
    expect(html).toContain('Silk Jamdani Scarf');
    expect(html).toContain('Nadia Rahman');
    expect(html).toContain('bKash');
  });

  it('renders OrderMilestoneStepper accurately for active and cancelled orders', () => {
    const activeHtml = renderToStaticMarkup(<OrderMilestoneStepper order={baseOrder} />);
    expect(activeHtml).toContain('Placed');
    expect(activeHtml).toContain('Confirmed');
    expect(activeHtml).toContain('Preparing');
    expect(activeHtml).toContain('Shipped');
    expect(activeHtml).toContain('Delivered');

    const cancelledHtml = renderToStaticMarkup(
      <OrderMilestoneStepper
        order={{
          ...baseOrder,
          status: 'CANCELLED',
          deliveryStatus: 'CANCELLED',
          cancelledAt: '2026-12-21T12:00:00.000Z',
        }}
      />,
    );
    expect(cancelledHtml).toContain('Cancelled');
    expect(cancelledHtml).not.toContain('Preparing');
  });
});
