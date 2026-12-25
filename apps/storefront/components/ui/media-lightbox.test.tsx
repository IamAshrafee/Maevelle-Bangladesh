import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/commerce/wishlist-button', () => ({ WishlistButton: () => null }));

import { StorefrontImage } from './storefront-image';
import { PdpGallery } from '@/features/pdp/pdp-gallery';

const themeCss = readFileSync(new URL('../../styles/theme.css', import.meta.url), 'utf8').replace(
  /\r\n/gu,
  '\n',
);
const mediaLightboxSource = readFileSync(new URL('./media-lightbox.tsx', import.meta.url), 'utf8');
const chatLightboxSource = readFileSync(
  new URL('../../features/chat/image-lightbox.tsx', import.meta.url),
  'utf8',
);
const reviewLightboxSource = readFileSync(
  new URL('../reviews/review-media-lightbox.tsx', import.meta.url),
  'utf8',
);

describe('StorefrontImage, PdpGallery & MediaLightbox invariants', () => {
  it('renders priority LCP imagery immediately visible with zero fade delay', () => {
    const html = renderToStaticMarkup(
      <StorefrontImage src="/api/media/public/hero?rendition=pdp" alt="Hero piece" priority />,
    );
    expect(html).toContain('loading="eager"');
    expect(html).toContain('decoding="sync"');
    expect(html).toContain('fetchPriority="high"');
    expect(html).toContain('data-media-state="ready"');
    expect(html).toContain('media-reveal-instant');
  });

  it('renders a calm porcelain monogram fallback when image src is empty', () => {
    const html = renderToStaticMarkup(<StorefrontImage src="" alt="Missing piece" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Missing piece"');
    expect(html).not.toContain('<img');
  });

  it('renders PdpGallery with meaningful alt text, scroll-snap stage, and zero closed zoom URLs', () => {
    const html = renderToStaticMarkup(
      <PdpGallery
        media={[
          {
            id: 'frame-1',
            altText: 'Silk scarf front view',
            isPrimary: true,
            variantId: null,
            optionValueId: null,
          },
          {
            id: 'frame-2',
            altText: null,
            isPrimary: false,
            variantId: null,
            optionValueId: null,
          },
        ]}
        productTitle="Mulberry Silk Scarf"
        activeIndex={0}
        onSelect={() => undefined}
      />,
    );

    expect(html).toContain('rendition=pdp');
    expect(html).not.toContain('rendition=zoom');
    expect(html).toContain('alt="Silk scarf front view"');
    expect(html).toContain('alt="Mulberry Silk Scarf — view 2"');
    expect(html).toContain('snap-x snap-mandatory');
    expect(html).toContain('overscroll-x-contain');
    expect(html).toContain('aria-label="Open full-screen viewer"');
  });

  it('unifies chat and review lightboxes on MediaLightbox with ScrollMemory-safe locking', () => {
    expect(chatLightboxSource).toContain("from '@/components/ui/media-lightbox'");
    expect(reviewLightboxSource).toContain("from '@/components/ui/media-lightbox'");
    expect(reviewLightboxSource).not.toContain('review-lightbox-backdrop');
    expect(reviewLightboxSource).toContain('appendZoomRendition');

    expect(mediaLightboxSource).toContain('acquireScrollLock');
    expect(mediaLightboxSource).not.toContain("position = 'fixed'");
    expect(mediaLightboxSource).toContain('popstate');
    expect(mediaLightboxSource).toContain('role="dialog"');
    expect(mediaLightboxSource).toContain('aria-modal="true"');
    expect(mediaLightboxSource).toContain('aria-live="polite"');
    expect(mediaLightboxSource).toContain('touch-none');
    expect(mediaLightboxSource).toContain('ArrowLeft');
    expect(mediaLightboxSource).toContain('ArrowRight');
    expect(mediaLightboxSource).toContain('Escape');
    expect(mediaLightboxSource).toContain('MAEVELLE_LIGHTBOX_SPRING');
    expect(mediaLightboxSource).toContain('stopActiveSprings');
    expect(mediaLightboxSource).toContain('AnimatePresence initial={false}');
    expect(mediaLightboxSource).toContain('MotionIndicator');
    expect(mediaLightboxSource).toContain('MotionCount');
  });

  it('defines reduced-motion-safe media reveal and lightbox backdrop transitions in theme.css', () => {
    expect(themeCss).toContain('.media-reveal {');
    expect(themeCss).toContain('.media-reveal-instant {');
    expect(themeCss).toContain('.media-lightbox-backdrop {');
    expect(themeCss).toContain(".media-lightbox-backdrop[data-state='open'] {");
  });
});
