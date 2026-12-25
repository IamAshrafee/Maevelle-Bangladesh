import type { StorefrontProductDto } from '@maevelle/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/products/jamdani-saree',
}));
vi.mock('@/components/commerce/wishlist-button', () => ({ WishlistButton: () => null }));
vi.mock('@/features/chat/page-context', () => ({ ChatProductContext: () => null }));
vi.mock('@/features/checkout/use-checkout-availability', () => ({
  readCheckoutAvailability: vi.fn(async () => ({ methods: [], methodDetails: [] })),
  useCheckoutAvailability: () => ({
    loading: false,
    error: false,
    refresh: vi.fn(),
    methods: ['COD'],
    methodDetails: [],
  }),
}));

import { PdpView } from './pdp-view';

function makeProduct(overrides?: Partial<StorefrontProductDto>): StorefrontProductDto {
  return {
    id: 'prod-jamdani',
    handle: 'jamdani-saree',
    title: 'Handloom Jamdani Saree',
    description: 'Woven cotton-silk Jamdani saree.',
    seoTitle: null,
    seoDescription: null,
    options: [
      {
        id: 'opt-size',
        code: 'size',
        name: 'Size',
        isVisual: false,
        values: [
          { id: 'val-s', code: 's', label: 'S' },
          { id: 'val-m', code: 'm', label: 'M' },
        ],
      },
    ],
    variants: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        sku: 'JAM-S',
        available: true,
        optionValueIds: ['val-s'],
        price: { amount: '4500.00', compareAtAmount: '5200.00', currency: 'BDT' },
        stockStatus: 'AVAILABLE',
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        sku: 'JAM-M',
        available: false,
        optionValueIds: ['val-m'],
        price: { amount: '4500.00', compareAtAmount: '5200.00', currency: 'BDT' },
        stockStatus: 'OUT_OF_STOCK',
      },
    ],
    media: [
      {
        id: 'media-1',
        variantId: null,
        optionValueId: null,
        role: 'PRIMARY',
        altText: 'Handloom Jamdani Saree front view',
        isPrimary: true,
      },
    ],
    primaryCategory: {
      id: 'cat-1',
      name: 'Sarees',
      handle: 'sarees',
      path: 'sarees',
    },
    details: [{ group: 'Fabric', label: 'Weave', value: 'Handloom Jamdani' }],
    faqs: [],
    ratingSummary: {
      productId: 'prod-jamdani',
      ratingCount: 12,
      ratingSum: 58,
      averageRating: '4.83',
      formattedAverage: '4.8',
      rating1Count: 0,
      rating2Count: 0,
      rating3Count: 0,
      rating4Count: 2,
      rating5Count: 10,
      textReviewCount: 8,
      mediaReviewCount: 3,
      verifiedReviewCount: 10,
      distributionPercentages: {
        star1: 0,
        star2: 0,
        star3: 0,
        star4: 17,
        star5: 83,
      },
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    ...overrides,
  } as StorefrontProductDto;
}

describe('PdpView unified experience', () => {
  it('renders a single semantic h1 and single gallery without duplicate responsive trees', () => {
    const html = renderToStaticMarkup(
      <PdpView
        product={makeProduct()}
        guide={null}
        currency="BDT"
        onAddToCart={async () => undefined}
        busy={false}
        cartMessage=""
      />,
    );

    const h1Matches = html.match(/<h1\b/g) ?? [];
    const galleryMatches = html.match(/aria-label="Product images"/g) ?? [];
    expect(h1Matches).toHaveLength(1);
    expect(galleryMatches).toHaveLength(1);
  });

  it('keeps the primary CTA interactive to guide shoppers when required options are unselected', () => {
    const html = renderToStaticMarkup(
      <PdpView
        product={makeProduct()}
        guide={null}
        currency="BDT"
        onAddToCart={async () => undefined}
        busy={false}
        cartMessage=""
      />,
    );

    const primaryButtonMatch = html.match(/<button[^>]*id="pdp-primary-add-to-cart"[^>]*>/);
    expect(primaryButtonMatch).not.toBeNull();
    expect(primaryButtonMatch?.[0]).not.toContain('disabled=""');
    expect(html).toContain('Select Size');
  });

  it('uses factual policy links without fabricated 24h shipping claims', () => {
    const html = renderToStaticMarkup(
      <PdpView
        product={makeProduct()}
        initialVariantId="11111111-1111-4111-8111-111111111111"
        guide={null}
        currency="BDT"
        onAddToCart={async () => undefined}
        busy={false}
        cartMessage=""
      />,
    );

    expect(html).not.toContain('Dispatches within 24 hours');
    expect(html).toContain('href="/policies/shipping"');
    expect(html).toContain('href="/policies/returns"');
    expect(html).toContain('JAM-S');
    expect(html).toContain('tabular-nums');
  });

  it('offers wishlist and browse-similar recovery when all variants are sold out', () => {
    const soldOutProduct = makeProduct({
      variants: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          sku: 'JAM-S',
          available: false,
          optionValueIds: ['val-s'],
          price: { amount: '4500.00', compareAtAmount: null, currency: 'BDT' },
          stockStatus: 'OUT_OF_STOCK',
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          sku: 'JAM-M',
          available: false,
          optionValueIds: ['val-m'],
          price: { amount: '4500.00', compareAtAmount: null, currency: 'BDT' },
          stockStatus: 'OUT_OF_STOCK',
        },
      ],
    });

    const html = renderToStaticMarkup(
      <PdpView
        product={soldOutProduct}
        guide={null}
        currency="BDT"
        onWishlistToggle={() => undefined}
        onAddToCart={async () => undefined}
        busy={false}
        cartMessage=""
      />,
    );

    expect(html).toContain('Sold out');
    expect(html).toContain('Save to Wishlist');
    expect(html).toContain('Browse similar');
    expect(html).toContain('href="/categories/sarees"');
  });
});
