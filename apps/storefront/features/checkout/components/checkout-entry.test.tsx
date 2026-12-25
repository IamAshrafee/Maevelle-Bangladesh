import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

import { CheckoutEntry, type CheckoutEntryController } from './checkout-entry';

function makeController(overrides?: Partial<CheckoutEntryController>): CheckoutEntryController {
  return {
    available: true,
    availabilityError: false,
    busy: false,
    loading: false,
    message: '',
    needsBagReview: false,
    begin: vi.fn(async () => undefined),
    retryAvailability: vi.fn(),
    reviewBag: vi.fn(),
    ...overrides,
  };
}

const buyNowSource = {
  kind: 'BUY_NOW' as const,
  variantId: '11111111-1111-4111-8111-111111111111',
  quantity: '1',
};

describe('CheckoutEntry UI feedback and layout stability', () => {
  it('renders no below-button checking text while availability is loading on landing', () => {
    const html = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({ available: false, loading: true })}
        label="Buy now"
        source={buyNowSource}
      />,
    );

    expect(html).not.toContain('Checking checkout availability');
    expect(html).not.toContain('<p');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('rounded-full');
    expect(html).toContain('min-h-12');
    expect(html).toContain('Buy now');
  });

  it('renders a clean Buy now button with no feedback panel when checkout is available', () => {
    const html = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({ available: true, loading: false })}
        label="Buy now"
        source={buyNowSource}
      />,
    );

    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('aria-busy="true"');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('rounded-full');
  });

  it('renders a warning notice with a retry action when availability check fails', () => {
    const html = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({
          available: false,
          availabilityError: true,
          loading: false,
        })}
        label="Buy now"
        source={buyNowSource}
      />,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('We could not check checkout availability.');
    expect(html).toContain('Try again');
    expect(html).toContain('disabled=""');
  });

  it('renders tailored unavailable guidance for Buy now and Checkout', () => {
    const pdpHtml = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({ available: false, loading: false })}
        label="Buy now"
        source={buyNowSource}
      />,
    );
    expect(pdpHtml).toContain(
      'Checkout is temporarily unavailable. You can still add this piece to your bag or save it.',
    );

    const cartHtml = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({ available: false, loading: false })}
        label="Checkout"
        source={{ kind: 'CART', cartId: 'cart-1', cartRevision: '1' }}
      />,
    );
    expect(cartHtml).toContain('Checkout is temporarily unavailable. Your bag is saved.');
  });

  it('renders alert feedback for start failures and review action when bag review is needed', () => {
    const errorHtml = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({
          available: true,
          loading: false,
          message: 'Checkout could not be started.',
        })}
        label="Buy now"
        source={buyNowSource}
      />,
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Checkout could not be started.');

    const reviewHtml = renderToStaticMarkup(
      <CheckoutEntry
        controller={makeController({
          available: true,
          loading: false,
          message: 'Your bag needs review. Check the current items before continuing.',
          needsBagReview: true,
        })}
        label="Checkout"
        source={{ kind: 'CART', cartId: 'cart-1', cartRevision: '1' }}
      />,
    );
    expect(reviewHtml).toContain('role="status"');
    expect(reviewHtml).toContain('Review bag');
  });

  it('suppresses below-button notices in compact mode', () => {
    const html = renderToStaticMarkup(
      <CheckoutEntry
        compact
        controller={makeController({
          available: false,
          availabilityError: true,
          loading: false,
        })}
        label="Checkout"
        source={{ kind: 'CART', cartId: 'cart-1', cartRevision: '1' }}
      />,
    );

    expect(html).not.toContain('We could not check checkout availability.');
    expect(html).not.toContain('Try again');
  });
});
