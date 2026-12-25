'use client';

import { useId, useRef, useState } from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  MAEVELLE_MEDIA_FADE,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { CloseIcon, ZoomInIcon } from '@/components/ui/icons';
import { WishlistButton } from '@/components/commerce/wishlist-button';
import { publicMediaPath, stripMediaVersion } from '@/lib/media/url';
import type { MediaRenditionKeyDto } from '@maevelle/contracts';

interface MediaAsset {
  readonly id: string;
  readonly altText: string | null;
  readonly isPrimary: boolean;
  readonly variantId: string | null;
  readonly optionValueId: string | null;
  readonly renditionVersions?: Readonly<Partial<Record<MediaRenditionKeyDto, string>>>;
}

export interface PdpGalleryProps {
  readonly media: readonly MediaAsset[];
  readonly productTitle: string;
  readonly activeIndex: number;
  readonly onSelect: (index: number) => void;
  readonly wishlisted?: boolean | null;
  readonly wishlistPending?: boolean;
  readonly onWishlistToggle?: () => void;
}

export function PdpGallery({
  media,
  productTitle,
  activeIndex,
  onSelect,
  wishlisted = false,
  wishlistPending = false,
  onWishlistToggle,
}: PdpGalleryProps) {
  const galleryGroupId = useId();
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const [fallbackUrls, setFallbackUrls] = useState<Record<string, string>>({});

  const retryUnversioned = (event: React.SyntheticEvent<HTMLImageElement>, url: string, fallbackSelector: string) => {
    const unversioned = !fallbackUrls[url] ? stripMediaVersion(url) : null;
    if (unversioned) {
      setFallbackUrls((previous) => ({ ...previous, [url]: unversioned }));
      return;
    }
    event.currentTarget.style.display = 'none';
    const fallback = event.currentTarget.parentElement?.querySelector(fallbackSelector);
    if (fallback) (fallback as HTMLElement).style.display = 'flex';
  };
  const [zoomOpen, setZoomOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const current = media[activeIndex];
  const total = media.length;

  function switchTo(index: number) {
    if (index === activeIndex) return;
    onSelect(index);
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchStartY.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? null;
    const endY = e.changedTouches[0]?.clientY ?? null;
    if (endX === null || endY === null) return;

    const diffX = touchStartX.current - endX;
    const diffY = touchStartY.current - endY;

    // Trigger swipe if horizontal movement is dominant and > 35px
    if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 35) {
      if (diffX > 0 && activeIndex < total - 1) {
        switchTo(activeIndex + 1);
      } else if (diffX < 0 && activeIndex > 0) {
        switchTo(activeIndex - 1);
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  return (
    <section aria-label="Product images" className="w-full flex flex-col bg-surface-container-low">
      {/* Hero image container with touch swipe */}
      <div
        className="relative w-full aspect-square overflow-hidden bg-surface-container touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {current ? (
          <AnimatePresence initial={false} mode="popLayout">
            <m.div
              key={current.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={MAEVELLE_MEDIA_FADE}
              className="absolute inset-0"
            >
              {(() => {
                const versioned = publicMediaPath(current.id, 'pdp', current.renditionVersions?.pdp);
                return (
                  <img
                    src={fallbackUrls[versioned] ?? versioned}
                    alt=""
                    width={960}
                    height={960}
                    fetchPriority="high"
                    onError={(e) => retryUnversioned(e, versioned, '[data-gallery-fallback]')}
                    className="w-full h-full object-cover"
                  />
                );
              })()}
              <div
                data-gallery-fallback
                className="w-full h-full hidden flex-col items-center justify-center bg-gradient-to-br from-[#faf2ee] to-[#eee7e3] text-center p-6 select-none"
              >
                <div className="w-20 h-20 rounded-full bg-white/80 shadow-xs flex items-center justify-center mb-3">
                  <span className="text-4xl text-primary font-serif font-semibold">M</span>
                </div>
                <p className="text-[15px] font-serif font-semibold text-on-surface max-w-xs line-clamp-2 px-4 leading-snug">
                  {productTitle}
                </p>
                <span className="text-[11px] font-semibold text-outline uppercase tracking-widest mt-1.5">
                  Maevelle Bangladesh Edition
                </span>
              </div>
            </m.div>
          </AnimatePresence>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#faf2ee] to-[#eee7e3] text-center p-6 select-none">
            <div className="w-20 h-20 rounded-full bg-white/80 shadow-xs flex items-center justify-center mb-3">
              <span className="text-4xl text-primary font-serif font-semibold">M</span>
            </div>
            <p className="text-[15px] font-serif font-semibold text-on-surface max-w-xs line-clamp-2 px-4 leading-snug">
              {productTitle}
            </p>
            <span className="text-[11px] font-semibold text-outline uppercase tracking-widest mt-1.5">
              Maevelle Bangladesh Edition
            </span>
          </div>
        )}

        {/* Curated Edition badge */}
        <div className="absolute top-4 left-4 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-bright/95 shadow-sm backdrop-blur-md pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          <span className="text-[11px] font-semibold uppercase tracking-widest text-primary">
            Curated Edition
          </span>
        </div>

        {/* Floating pills – wishlist + zoom */}
        <div className="absolute top-4 right-4 flex flex-col gap-2 z-10">
          {onWishlistToggle ? (
            <WishlistButton active={wishlisted} disabled={wishlisted === null || wishlistPending}
              pending={wishlistPending} onToggle={onWishlistToggle} productTitle={productTitle}
              size="md" variant="floating" />
          ) : null}
          <button
            type="button"
            aria-label="Inspect close-up"
            onClick={() => {
              setZoomOpen(true);
              lightboxRef.current?.showModal();
            }}
            className="w-10 h-10 rounded-full bg-surface-bright/90 backdrop-blur-md shadow-sm flex items-center justify-center text-on-surface hover:text-primary press-icon select-none border-0 cursor-pointer"
          >
            <ZoomInIcon size={19} />
          </button>
        </div>

        {/* Slide counter */}
        {total > 1 && (
          <div className="absolute bottom-4 right-4 px-2.5 py-1 rounded-full bg-inverse-surface/75 text-inverse-on-surface text-[11px] font-semibold tracking-wide backdrop-blur-sm pointer-events-none tabular-nums">
            {activeIndex + 1} / {total}
          </div>
        )}

        {/* Subtle mobile pagination dots */}
        {total > 1 && total <= 6 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md sm:hidden pointer-events-none">
            {media.map((_, idx) => (
              <span
                key={idx}
                className={[
                  'h-1.5 rounded-full transition-[width,background-color] duration-150',
                  activeIndex === idx ? 'w-3.5 bg-white' : 'w-1.5 bg-white/50',
                ].join(' ')}
              />
            ))}
          </div>
        )}
      </div>

      {/* Thumbnail scroller */}
      {total > 1 && (
        <LayoutGroup id={`${galleryGroupId}-thumbs`}>
          <m.div
            layoutScroll
            className="flex items-center gap-2.5 px-4 py-3 overflow-x-auto no-scrollbar"
          >
            {media.map((asset, index) => {
              const active = activeIndex === index;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-label={`View image ${index + 1}`}
                  aria-pressed={active}
                  onClick={() => switchTo(index)}
                  className={[
                    'relative shrink-0 w-14 h-14 rounded-lg press-chip select-none transition-opacity duration-150 border-0 p-0 cursor-pointer bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    active ? 'opacity-100' : 'opacity-70 hover:opacity-100',
                  ].join(' ')}
                >
                  {active ? (
                    <MotionIndicator
                      layoutId="gallery-thumb-ring"
                      className="z-10 rounded-lg ring-2 ring-primary ring-offset-1 ring-offset-surface-container-low"
                    />
                  ) : null}
                  <span className="block h-full w-full overflow-hidden rounded-lg">
                    {(() => {
                      const versioned = publicMediaPath(asset.id, 'thumbnail', asset.renditionVersions?.thumbnail);
                      return (
                        <img
                          src={fallbackUrls[versioned] ?? versioned}
                          alt=""
                          width={96}
                          height={96}
                          decoding="async"
                          onError={(e) => retryUnversioned(e, versioned, '[data-thumb-fallback]')}
                          className="w-full h-full object-cover"
                        />
                      );
                    })()}
                    <span
                      data-thumb-fallback
                      className="w-full h-full hidden items-center justify-center bg-surface-container-high text-primary font-serif font-bold text-sm"
                    >
                      M
                    </span>
                  </span>
                </button>
              );
            })}
          </m.div>
        </LayoutGroup>
      )}

      {/* Lightbox dialog */}
      <dialog
        ref={lightboxRef}
        onClose={() => setZoomOpen(false)}
        className="fixed inset-0 m-auto w-full max-w-2xl max-h-screen bg-transparent backdrop:bg-inverse-surface/80 rounded-xl overflow-hidden shadow-2xl p-0"
        onClick={(e) => {
          if (e.target === e.currentTarget) lightboxRef.current?.close();
        }}
      >
        <div className="relative bg-inverse-surface flex items-center justify-center min-h-[50dvh]">
          <button
            type="button"
            aria-label="Close expanded image"
            onClick={() => lightboxRef.current?.close()}
            className="absolute top-3 right-3 z-10 w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 press-icon select-none border-0 cursor-pointer"
          >
            <CloseIcon size={20} />
          </button>
          {current && zoomOpen ? (
            <>
              {(() => {
                const versioned = publicMediaPath(current.id, 'zoom', current.renditionVersions?.zoom);
                return (
                  <img
                    src={fallbackUrls[versioned] ?? versioned}
                    alt=""
                    width={1200}
                    height={1200}
                    onError={(e) => retryUnversioned(e, versioned, '[data-lightbox-fallback]')}
                    className="w-full h-full object-contain max-h-[90dvh]"
                  />
                );
              })()}
              <div
                data-lightbox-fallback
                className="p-12 text-center text-inverse-on-surface hidden flex-col items-center justify-center"
              >
                <span className="text-5xl font-serif text-primary-fixed mb-3 block">M</span>
                <p className="text-base font-semibold">{productTitle}</p>
              </div>
            </>
          ) : (
            <div className="p-12 text-center text-inverse-on-surface">
              <span className="text-5xl font-serif text-primary-fixed mb-3 block">M</span>
              <p className="text-base font-semibold">{productTitle}</p>
            </div>
          )}
        </div>
      </dialog>
    </section>
  );
}
