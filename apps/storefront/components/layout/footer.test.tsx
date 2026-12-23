import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DesktopFooter } from './desktop-footer';
import { MobileFooter } from './mobile-footer';

vi.mock('@/features/chat/page-context', () => ({
  openStorefrontChat: vi.fn(),
}));

describe('Storefront footers', () => {
  it('renders a compact desktop footer with no newsletter, fake phone, or unaccepted cards', () => {
    const markup = renderToStaticMarkup(<DesktopFooter storeName="Maevelle" />);

    expect(markup).toContain('Maevelle');
    expect(markup).toContain('Bangladesh');
    expect(markup).toContain('Cash on Delivery');
    expect(markup).toContain('bKash');
    expect(markup).toContain('Nagad');
    expect(markup).toContain('Live chat');
    expect(markup).toContain('Privacy choices');
    expect(markup).toContain('Top');
    expect(markup).not.toMatch(/newsletter|Dispatches|Enter your email|1700-MAEVELLE|Cards Accepted/i);
  });

  it('renders a structured mobile and tablet footer with clean Shop and Care columns', () => {
    const markup = renderToStaticMarkup(<MobileFooter storeName="Maevelle" />);

    expect(markup).toContain('Shop');
    expect(markup).toContain('Care');
    expect(markup).toContain('Track Order');
    expect(markup).toContain('My Orders');
    expect(markup).toContain('COD');
    expect(markup).toContain('bKash');
    expect(markup).toContain('Nagad');
    expect(markup).toContain('Live chat');
    expect(markup).toContain('Privacy choices');
    expect(markup).not.toMatch(/newsletter|Dispatches|1700-MAEVELLE|Cards/i);
  });
});
