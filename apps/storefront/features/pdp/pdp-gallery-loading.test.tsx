import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/commerce/wishlist-button', () => ({ WishlistButton: () => null }));

import { PdpGallery } from './pdp-gallery';

describe('product gallery loading', () => {
  it('renders the main image without requesting the closed zoom image', () => {
    const html = renderToStaticMarkup(
      <PdpGallery
        media={[
          {
            id: 'photo',
            altText: 'A product',
            isPrimary: true,
            variantId: null,
            optionValueId: null,
          },
        ]}
        productTitle="A product"
        activeIndex={0}
        onSelect={() => undefined}
      />,
    );
    expect(html).toContain('rendition=pdp');
    expect(html).not.toContain('rendition=zoom');
    expect(html).toContain('draggable="false"');
  });
});
