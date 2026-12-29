import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckoutInlineSignIn } from './checkout-inline-signin';

vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({
    scope: { status: 'guest' },
    check: vi.fn(async () => ({ status: 'guest' })),
  }),
}));

vi.mock('@/features/cart/browser-runtime', () => ({
  cartStore: {
    ownerTransition: vi.fn(),
  },
}));

describe('CheckoutInlineSignIn', () => {
  it('renders prefilled email, password field, autofill hints, recovery links, and back action', () => {
    const markup = renderToStaticMarkup(
      <CheckoutInlineSignIn
        initialEmail="  amina@example.com  "
        onBackToGuest={vi.fn()}
      />,
    );

    expect(markup).toContain('value="amina@example.com"');
    expect(markup).toContain('autoComplete="email"');
    expect(markup).toContain('autoComplete="current-password"');
    expect(markup).toContain('href="/account?view=forgot&amp;returnTo=/checkout"');
    expect(markup).toContain('href="/account?view=register&amp;returnTo=/checkout"');
    expect(markup).toContain('Continue as guest');
    expect(markup).toContain('Sign in &amp; continue');
    expect(markup).toContain('Your bag stays intact.');
  });

  it('disables form controls when locked', () => {
    const markup = renderToStaticMarkup(
      <CheckoutInlineSignIn disabled onBackToGuest={vi.fn()} />,
    );

    expect(markup).toContain('disabled=""');
  });
});
