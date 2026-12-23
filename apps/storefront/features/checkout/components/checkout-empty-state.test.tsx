import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckoutEmptyState } from './checkout-empty-state';

describe('CheckoutEmptyState', () => {
  it('renders the empty checkout heading and customer-friendly explanation', () => {
    const html = renderToStaticMarkup(<CheckoutEmptyState />);

    expect(html).toContain('Your checkout is empty');
    expect(html).toContain('You don&#x27;t have an active checkout session right now');
  });

  it('provides direct navigation to categories, bag, and account', () => {
    const html = renderToStaticMarkup(<CheckoutEmptyState />);

    expect(html).toContain('href="/categories"');
    expect(html).toContain('Explore collections');
    expect(html).toContain('href="/cart"');
    expect(html).toContain('View shopping bag');
    expect(html).toContain('href="/account"');
    expect(html).toContain('Check your account orders');
  });

  it('renders breadcrumb navigation for shopper context', () => {
    const html = renderToStaticMarkup(<CheckoutEmptyState />);

    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('All Pieces');
    expect(html).toContain('Shopping bag');
    expect(html).toContain('Checkout');
  });

  it('displays Maevelle luxury trust and delivery guarantees', () => {
    const html = renderToStaticMarkup(<CheckoutEmptyState />);

    expect(html).toContain('100% Authentic Luxury');
    expect(html).toContain('Nationwide Delivery');
    expect(html).toContain('Secure Checkout');
    expect(html).toContain('64 districts');
  });
});
