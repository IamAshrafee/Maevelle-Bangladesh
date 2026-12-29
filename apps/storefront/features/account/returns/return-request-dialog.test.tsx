import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ShopperReturnEligibilityDto } from '@maevelle/contracts';
import { ReturnRequestDialog } from './return-request-dialog';
import { formatResolutionLabel, returnReasonOptions } from './shopper-return-api';

const sampleEligibility: ShopperReturnEligibilityDto = {
  eligible: true,
  windowDays: 7,
  windowEndsAt: '2026-12-31T10:00:00.000Z',
  reason: null,
  lines: [
    {
      orderLineId: '00000000-0000-4000-8000-000000000201',
      productId: '00000000-0000-4000-8000-000000000301',
      productHandle: 'silk-kurti',
      currentVariantId: '00000000-0000-4000-8000-000000000401',
      title: 'Silk Kurti',
      variantLabel: 'Size M',
      thumbnailUrl: null,
      deliveredQuantity: 2,
      reservedQuantity: 0,
      eligibleQuantity: 2,
      exchangeOptions: [
        {
          variantId: '00000000-0000-4000-8000-000000000402',
          sku: 'SK-L',
          label: 'Size L',
          inStock: true,
        },
        {
          variantId: '00000000-0000-4000-8000-000000000403',
          sku: 'SK-XL',
          label: 'Size XL',
          inStock: false,
        },
      ],
    },
  ],
};

describe('ReturnRequestDialog', () => {
  it('exposes friendly reason and resolution labels', () => {
    expect(returnReasonOptions.some((o) => o.value === 'WRONG_SIZE')).toBe(true);
    expect(formatResolutionLabel('EXCHANGE')).toBe('Exchange');
    expect(formatResolutionLabel('STORE_CREDIT')).toBe('Store credit');
    expect(formatResolutionLabel('REFUND')).toBe('Refund');
  });

  it('renders cleanly when closed', () => {
    const html = renderToStaticMarkup(
      <ReturnRequestDialog
        open={false}
        orderId="00000000-0000-4000-8000-000000000101"
        orderLabel="ORD-BCDFGHJ"
        partition="acct-1"
        eligibility={sampleEligibility}
        onClose={vi.fn()}
        onSubmitted={vi.fn()}
      />,
    );
    expect(html).toBe('');
  });
});
