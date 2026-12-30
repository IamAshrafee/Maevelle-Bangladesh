import { it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminCapabilitiesProvider } from '../components/admin-capabilities';
import { CashPolicyPanel } from '../components/payments/cash-policy-panel';
import { OrderItemsCard } from '../components/orders/workspace/order-items-card';
import { OrderPrintableInvoice } from '../components/orders/order-printable-invoice';
import type { OrderDetailDto, OrderWorkspaceDto } from '@maevelle/contracts';
import {
  CashSettlementPanel,
  SettlementFigures,
} from '../components/payments/cash-settlement-panel';

it('distinguishes original, collected, waiver, balance and refunds in the management summary', () => {
  const html = renderToStaticMarkup(
    <SettlementFigures
      settlement={{
        originalPayable: '81.0000',
        actualCollected: '80.0000',
        authorizedWaiver: '1.0000',
        outstanding: '0.0000',
        refunded: '0.0000',
        settlementStatus: 'SETTLED_WITH_ADJUSTMENT',
        accountingStatus: 'NON_CASH_OPERATIONAL_RECORD_ONLY',
      }}
    />,
  );
  for (const t of ['৳81', '৳80', '৳1', '৳0', 'Actual Received', 'Settled with adjustment'])
    expect(html).toContain(t);
  expect(html).not.toContain('81.0000');
});
it('does not mount financial controls or policy details for unauthorized staff', () => {
  const html = renderToStaticMarkup(
    <AdminCapabilitiesProvider capabilities={[]}>
      <CashSettlementPanel orderId="selected-order" />
      <CashPolicyPanel />
    </AdminCapabilitiesProvider>,
  );
  expect(html).toContain('permission is required');
  expect(html).not.toContain('Propose cash policy');
  expect(html).not.toContain('Correct adjustment');
});
it('keeps original Order tax, fees and rounding distinct with exact decimal presentation', () => {
  const order = {
    lines: [],
    discounts: [],
    currency: 'BDT',
    deliveryMethod: 'HOME_DELIVERY',
    isGift: false,
    merchandiseGross: '80.6000',
    discountTotal: '0.0000',
    merchandiseNet: '80.6000',
    deliveryAmount: '0.0000',
    taxAmount: '0.0000',
    paymentFees: '0.0000',
    roundingAdjustment: '0.4000',
    total: '81.0000',
    permissions: { canManageOrders: false },
    capabilities: { canEditGift: false, canCancelLines: false },
  } as unknown as OrderWorkspaceDto;
  const html = renderToStaticMarkup(
    <OrderItemsCard
      order={order}
      legacyOrder={{ lines: [] } as unknown as OrderDetailDto}
      onUpdated={() => {}}
      onOpenGiftSheet={() => {}}
    />,
  );
  expect(html).toContain('৳80.6');
  expect(html).toContain('৳81');
  expect(html).toContain('Rounding Adjustment');
  expect(html).toContain('+৳0.4');
  // Zero payment fees stay hidden to avoid noisy ৳0 rows.
  expect(html).not.toContain('Payment Fees');
});

it('renders exact rounding/tax/fees and Pay at Pickup labels on OrderPrintableInvoice', () => {
  const pickupOrder = {
    orderNumber: 'ORD-2026-000099',
    displayReference: 'ORD-PICKUP1',
    createdAt: '2026-12-30T10:00:00.000Z',
    deliveryMethod: 'CUSTOMER_PICKUP',
    paymentMethod: 'COD',
    currency: 'BDT',
    merchandiseGross: '80.6000',
    discountTotal: '0.0000',
    deliveryAmount: '0.0000',
    taxAmount: '0.0000',
    paymentFees: '2.0000',
    roundingAdjustment: '0.4000',
    total: '83.0000',
    customer: { displayName: 'Test Buyer', phone: '01700000000', email: null },
    pickup: {
      locationId: 'loc-1',
      locationCode: 'MAIN',
      locationName: 'Main Counter',
      warehouseAddress: 'Dhaka',
      addressOverride: null,
      effectiveAddress: 'Dhaka',
      instructions: null,
      recipientName: null,
      recipientPhone: null,
    },
    payment: { collected: '0.0000', outstanding: '83.0000' },
    lines: [
      {
        id: 'l-1',
        sku: 'SKU-1',
        productTitle: 'Scarf',
        variantTitle: null,
        quantity: '1',
        unitPrice: '80.6000',
        net: '80.6000',
        status: 'ACTIVE',
        options: [],
      },
    ],
    deliveries: [],
  } as unknown as OrderDetailDto;
  const html = renderToStaticMarkup(<OrderPrintableInvoice order={pickupOrder} />);
  expect(html).toContain('Pay at Pickup');
  expect(html).toContain('Pay at Pickup Due');
  expect(html).toContain('Payment Fees');
  expect(html).toContain('Rounding Adjustment');
  expect(html).toContain('+৳0.4');
  expect(html).toContain('৳80.6');
  expect(html).toContain('৳83');
  expect(html).not.toContain('Cash on Delivery');
  expect(html).not.toContain('COD Collectible');
});
