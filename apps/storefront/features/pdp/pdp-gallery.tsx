'use client';

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  MAEVELLE_MEDIA_FADE,
  MotionCount,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { WishlistButton } from '@/components/commerce/wishlist-button';
import { cx } from '@/components/ui/classnames';
import { ScrollRailFades, useScrollRailEdges } from '@/components/ui/scroll-rail-fades';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MaximizeIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@/components/ui/icons';
import {
  computeNormalizedPanOrigin,
  LIGHTBOX_DESKTOP_ZOOM_SCALE,
} from '@/components/ui/lightbox-physics';
import { MediaLightbox, type MediaLightboxItem } from '@/components/ui/media-lightbox';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { getAdjacentIndices, preloadImageUrls } from '@/lib/media/preload';
import { publicMediaPath } from '@/lib/media/url';
import { readRestoredRailOffset, wasRailRecentlyRestored } from '@/lib/navigation/scroll-memory';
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

function galleryFallback(productTitle: string) {
  return (
    <div
      role="img"
      aria-label={productTitle}
      className="flex size-full flex-col items-center justify-center bg-gradient-to-br from-surface-container-low to-surface-container-high p-6 text-center select-none"
    >
      <div className="mb-3 flex size-20 items-center justify-center rounded-full bg-surface-container-lowest/85 shadow-xs">
        <span className="font-serif text-4xl font-semibold text-primary">M</span>
      </div>
      <p className="line-clamp-2 max-w-xs px-4 font-serif text-[15px] leading-snug font-semibold text-on-surface">
        {productTitle}
      </p>
      <span className="mt-1.5 text-label-sm font-semibold tracking-widest text-foreground-subtle uppercase">
        Maevelle Bangladesh
      </span>
    </div>
  );
}

/**
 * Dual-experience product gallery:
 * - **Mobile / Touch (`< lg`):** Native horizontal scroll-snap momentum carousel
 *   with passive scroll sync, porcelain/Berry indicators, `draggable={false}`,
 *   and tap-to-inspect fullscreen lightbox.
 * - **Desktop (`lg+`):** Crisp in-place click-to-zoom (`2.25x`) with smooth
 *   zero-rerender pointer pan so shoppers inspect texture right beside price and
 *   options—plus Prev/Next medallions, keyboard navigation, horizontal thumbnail
 *   rail (`layoutId`), and dedicated fullscreen `MediaLightbox`.
 */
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
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [inlineZoomed, setInlineZoomed] = useState(false);

  const mobileRailRef = useRef<HTMLDivElement>(null);
  const thumbRailRef = useRef<HTMLDivElement>(null);
  const desktopImgRef = useRef<HTMLImageElement | null>(null);
  const desktopStageRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const scrollRafRef = useRef<number | null>(null);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef(false);
  const lastMediaIdRef = useRef<string | undefined>(undefined);

  const total = media.length;
  const { overflow: thumbOverflow } = useScrollRailEdges(thumbRailRef, total);
  const safeIndex = total > 0 ? Math.max(0, Math.min(total - 1, activeIndex)) : 0;
  const current = media[safeIndex];

  const switchTo = useCallback(
    (index: number) => {
      if (total === 0) return;
      const clamped = Math.max(0, Math.min(total - 1, index));
      if (clamped === safeIndex) return;
      onSelect(clamped);
    },
    [onSelect, safeIndex, total],
  );

  // Reset desktop inline zoom whenever the active media asset changes (e.g. variant switch).
  useEffect(() => {
    if (lastMediaIdRef.current !== current?.id) {
      lastMediaIdRef.current = current?.id;
      setInlineZoomed(false);
      if (desktopImgRef.current) {
        desktopImgRef.current.style.transformOrigin = '50% 50%';
        desktopImgRef.current.style.transform = '';
      }
    }
  }, [current?.id]);

  // Sync mobile scroll-snap rail when activeIndex changes programmatically.
  useEffect(() => {
    const rail = mobileRailRef.current;
    if (!rail || total <= 1) return;
    const width = rail.clientWidth;
    if (width <= 0) return;
    const targetLeft = safeIndex * width;
    if (Math.abs(rail.scrollLeft - targetLeft) <= 4) return;

    isProgrammaticScrollRef.current = true;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rail.scrollTo({ left: targetLeft, behavior: reduced ? 'auto' : 'smooth' });

    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, 360);
  }, [safeIndex, total]);

  // Scroll only the horizontal thumbnail rail so switching variants never jumps page scroll vertically.
  useEffect(() => {
    if (!current || total <= 1) return;
    const rail = thumbRailRef.current;
    const thumb = thumbRefs.current.get(current.id);
    if (!rail || !thumb) return;

    // Respect back-navigation rail restoration instead of overriding scrollLeft.
    const restoredOffset = readRestoredRailOffset('pdp-thumbnails');
    if (restoredOffset !== undefined) {
      rail.scrollLeft = restoredOffset;
      return;
    }
    if (wasRailRecentlyRestored('pdp-thumbnails')) {
      return;
    }

    const railLeft = rail.scrollLeft;
    const railWidth = rail.clientWidth;
    const thumbLeft = thumb.offsetLeft;
    const thumbWidth = thumb.offsetWidth;
    const padding = 16;

    let nextLeft: number | null = null;
    if (thumbLeft - padding < railLeft) {
      nextLeft = Math.max(0, thumbLeft - padding);
    } else if (thumbLeft + thumbWidth + padding > railLeft + railWidth) {
      nextLeft = thumbLeft + thumbWidth + padding - railWidth;
    }

    if (nextLeft !== null && Math.abs(railLeft - nextLeft) > 2) {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      rail.scrollTo({ left: nextLeft, behavior: reduced ? 'auto' : 'smooth' });
    }
  }, [current, total]);

  // Quietly preload adjacent PDP frames (`index - 1`, `index + 1`), honoring saveData / 2G.
  useEffect(() => {
    if (total <= 1) return;
    const adjacentUrls = getAdjacentIndices(safeIndex, total)
      .map((idx) => media[idx])
      .filter((asset): asset is MediaAsset => Boolean(asset))
      .map((asset) => publicMediaPath(asset.id, 'pdp', asset.renditionVersions?.pdp));
    preloadImageUrls(adjacentUrls);
  }, [media, safeIndex, total]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
    };
  }, []);

  const handleMobileRailScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const rail = mobileRailRef.current;
      if (!rail || rail.clientWidth <= 0) return;
      const idx = Math.round(rail.scrollLeft / rail.clientWidth);
      const clamped = Math.max(0, Math.min(total - 1, idx));
      if (clamped !== safeIndex) {
        onSelect(clamped);
      }
    });
  };

  // Zero-rerender pointer-tracking pan for desktop in-place texture inspection.
  const applyDesktopOrigin = (clientX: number, clientY: number) => {
    const stage = desktopStageRef.current;
    const img = desktopImgRef.current;
    if (!stage || !img) return;
    const rect = stage.getBoundingClientRect();
    const origin = computeNormalizedPanOrigin({
      clientX,
      clientY,
      rectLeft: rect.left,
      rectTop: rect.top,
      rectWidth: rect.width,
      rectHeight: rect.height,
    });
    img.style.transformOrigin = `${origin.x}% ${origin.y}%`;
  };

  const handleDesktopPointerMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!inlineZoomed) return;
    applyDesktopOrigin(event.clientX, event.clientY);
  };

  const handleDesktopStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!current) return;
    const nextZoomed = !inlineZoomed;
    setInlineZoomed(nextZoomed);
    const img = desktopImgRef.current;
    if (nextZoomed) {
      applyDesktopOrigin(event.clientX, event.clientY);
      if (img) img.style.transform = `scale(${LIGHTBOX_DESKTOP_ZOOM_SCALE})`;
    } else if (img) {
      img.style.transform = '';
      img.style.transformOrigin = '50% 50%';
    }
  };

  const handleDesktopStageLeave = () => {
    if (!inlineZoomed) return;
    setInlineZoomed(false);
    if (desktopImgRef.current) {
      desktopImgRef.current.style.transform = '';
      desktopImgRef.current.style.transformOrigin = '50% 50%';
    }
  };

  const handleGalleryKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (lightboxOpen) return;
    if (event.key === 'ArrowLeft' && total > 1) {
      event.preventDefault();
      switchTo(safeIndex - 1);
    } else if (event.key === 'ArrowRight' && total > 1) {
      event.preventDefault();
      switchTo(safeIndex + 1);
    } else if (event.key === 'Escape' && inlineZoomed) {
      event.preventDefault();
      setInlineZoomed(false);
      if (desktopImgRef.current) {
        desktopImgRef.current.style.transform = '';
        desktopImgRef.current.style.transformOrigin = '50% 50%';
      }
    }
  };

  // Build zoom rendition items ONLY when lightbox is open so closed zoom images are never requested.
  const lightboxItems = useMemo<MediaLightboxItem[]>(() => {
    if (!lightboxOpen) return [];
    return media.map((asset, idx) => ({
      id: asset.id,
      type: 'IMAGE',
      src: publicMediaPath(asset.id, 'zoom', asset.renditionVersions?.zoom),
      thumbnailSrc: publicMediaPath(asset.id, 'thumbnail', asset.renditionVersions?.thumbnail),
      alt: asset.altText || `${productTitle} — view ${idx + 1}`,
      caption: productTitle,
      width: 1200,
      height: 1200,
    }));
  }, [lightboxOpen, media, productTitle]);

  return (
    <section
      aria-label="Product images"
      className="flex w-full flex-col bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      onKeyDown={handleGalleryKeyDown}
    >
      {/* ─── MOBILE / TOUCH STAGE (< lg): Native Momentum Scroll-Snap ─── */}
      <div className="relative aspect-square w-full overflow-hidden bg-surface-container lg:hidden">
        {total > 0 ? (
          <div
            ref={mobileRailRef}
            onScroll={handleMobileRailScroll}
            className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain touch-pan-x touch-pan-y no-scrollbar"
          >
            {media.map((asset, idx) => {
              const src = publicMediaPath(asset.id, 'pdp', asset.renditionVersions?.pdp);
              const alt = asset.altText || `${productTitle} — view ${idx + 1}`;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-label={`Inspect ${alt} in full screen`}
                  onClick={() => {
                    onSelect(idx);
                    setLightboxOpen(true);
                  }}
                  className="relative size-full shrink-0 cursor-zoom-in snap-center snap-always border-0 bg-surface-container-low p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  <StorefrontImage
                    src={src}
                    alt={alt}
                    width={960}
                    height={960}
                    sizes="100vw"
                    draggable={false}
                    priority={idx === safeIndex && idx === 0}
                    loading={Math.abs(idx - safeIndex) <= 1 ? 'eager' : 'lazy'}
                    fallback={galleryFallback(productTitle)}
                    className="size-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        ) : (
          galleryFallback(productTitle)
        )}

        {/* Floating actions – wishlist + fullscreen inspect */}
        <div className="absolute top-3.5 right-3.5 z-10 flex flex-col gap-2">
          {onWishlistToggle ? (
            <WishlistButton
              active={wishlisted}
              disabled={wishlisted === null}
              pending={wishlistPending}
              onToggle={onWishlistToggle}
              productTitle={productTitle}
              size="md"
              variant="floating"
            />
          ) : null}
          {current ? (
            <button
              type="button"
              aria-label="Inspect close-up"
              onClick={() => setLightboxOpen(true)}
              className="flex size-11 cursor-pointer select-none items-center justify-center rounded-full border-0 bg-surface-container-lowest/85 text-on-surface shadow-sm backdrop-blur-md press-icon hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <ZoomInIcon size={19} />
            </button>
          ) : null}
        </div>

        {/* Subtle mobile pagination dots */}
        {total > 1 && total <= 8 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3.5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-inverse-surface/55 px-2.5 py-1.5 backdrop-blur-md"
          >
            {media.map((asset, idx) => (
              <span
                key={asset.id}
                className={cx(
                  'h-1.5 rounded-full transition-[width,background-color] duration-200',
                  safeIndex === idx ? 'w-3.5 bg-surface-container-lowest' : 'w-1.5 bg-white/50',
                )}
              />
            ))}
          </div>
        ) : null}

        {/* Slide counter */}
        {total > 1 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 bottom-3.5 z-10 inline-flex items-center gap-0.5 rounded-full bg-inverse-surface/75 px-2.5 py-1 text-label-sm font-semibold tracking-wide text-inverse-on-surface tabular-nums backdrop-blur-sm"
          >
            <MotionCount value={safeIndex + 1} />
            <span> / {total}</span>
          </div>
        ) : null}
      </div>

      {/* ─── DESKTOP STAGE (lg+): Click-to-Zoom Texture Pan + Fullscreen Medallion ─── */}
      <div
        ref={desktopStageRef}
        className="group relative hidden aspect-square w-full overflow-hidden bg-surface-container lg:block"
        onMouseMove={handleDesktopPointerMove}
        onMouseLeave={handleDesktopStageLeave}
      >
        {current ? (
          <div
            role="button"
            tabIndex={0}
            aria-label={
              inlineZoomed
                ? `Exit zoom on ${current.altText || productTitle}`
                : `Zoom into ${current.altText || productTitle}`
            }
            aria-pressed={inlineZoomed}
            onClick={handleDesktopStageClick}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                const nextZoomed = !inlineZoomed;
                setInlineZoomed(nextZoomed);
                if (desktopImgRef.current) {
                  desktopImgRef.current.style.transformOrigin = '50% 50%';
                  desktopImgRef.current.style.transform = nextZoomed
                    ? `scale(${LIGHTBOX_DESKTOP_ZOOM_SCALE})`
                    : '';
                }
              }
            }}
            className={cx(
              'relative size-full overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
              inlineZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in',
            )}
          >
            <AnimatePresence initial={false} mode="popLayout">
              <m.div
                key={current.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={MAEVELLE_MEDIA_FADE}
                className="absolute inset-0 size-full"
              >
                <StorefrontImage
                  imgRef={desktopImgRef}
                  src={publicMediaPath(current.id, 'pdp', current.renditionVersions?.pdp)}
                  alt={current.altText || `${productTitle} — view ${safeIndex + 1}`}
                  width={960}
                  height={960}
                  sizes="(min-width: 1280px) 700px, 58vw"
                  draggable={false}
                  priority={safeIndex === 0}
                  fallback={galleryFallback(productTitle)}
                  className={cx(
                    'size-full object-cover will-change-transform motion-reduce:transition-none',
                    inlineZoomed
                      ? 'transition-none'
                      : 'transition-transform duration-200 ease-out',
                  )}
                />
              </m.div>
            </AnimatePresence>
          </div>
        ) : (
          galleryFallback(productTitle)
        )}

        {/* Floating actions – wishlist + zoom toggle + fullscreen lightbox */}
        <div className="absolute top-4 right-4 z-10 flex flex-col gap-2">
          {onWishlistToggle ? (
            <WishlistButton
              active={wishlisted}
              disabled={wishlisted === null}
              pending={wishlistPending}
              onToggle={onWishlistToggle}
              productTitle={productTitle}
              size="md"
              variant="floating"
            />
          ) : null}
          {current ? (
            <>
              <button
                type="button"
                aria-label={inlineZoomed ? 'Zoom out' : 'Zoom in for detail'}
                onClick={(e) => {
                  e.stopPropagation();
                  const nextZoomed = !inlineZoomed;
                  setInlineZoomed(nextZoomed);
                  if (desktopImgRef.current) {
                    desktopImgRef.current.style.transformOrigin = '50% 50%';
                    desktopImgRef.current.style.transform = nextZoomed
                      ? `scale(${LIGHTBOX_DESKTOP_ZOOM_SCALE})`
                      : '';
                  }
                }}
                className="flex size-11 cursor-pointer select-none items-center justify-center rounded-full border-0 bg-surface-container-lowest/85 text-on-surface shadow-sm backdrop-blur-md press-icon hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {inlineZoomed ? <ZoomOutIcon size={19} /> : <ZoomInIcon size={19} />}
              </button>
              <button
                type="button"
                aria-label="Open full-screen viewer"
                onClick={(e) => {
                  e.stopPropagation();
                  setInlineZoomed(false);
                  setLightboxOpen(true);
                }}
                className="flex size-11 cursor-pointer select-none items-center justify-center rounded-full border-0 bg-surface-container-lowest/85 text-on-surface shadow-sm backdrop-blur-md press-icon hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <MaximizeIcon size={17} />
              </button>
            </>
          ) : null}
        </div>

        {/* Restrained Desktop Prev/Next Porcelain Medallions */}
        {total > 1 && !inlineZoomed ? (
          <>
            <button
              type="button"
              aria-label="Previous image"
              disabled={safeIndex <= 0}
              onClick={(e) => {
                e.stopPropagation();
                switchTo(safeIndex - 1);
              }}
              className="absolute top-1/2 left-4 z-10 flex size-11 -translate-y-1/2 cursor-pointer select-none items-center justify-center rounded-full border-0 bg-surface-container-lowest/90 text-on-surface shadow-floating backdrop-blur-md opacity-0 transition-opacity duration-200 press-icon group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-surface-container-lowest hover:text-primary disabled:pointer-events-none disabled:opacity-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <ChevronLeftIcon size={20} />
            </button>
            <button
              type="button"
              aria-label="Next image"
              disabled={safeIndex >= total - 1}
              onClick={(e) => {
                e.stopPropagation();
                switchTo(safeIndex + 1);
              }}
              className="absolute top-1/2 right-4 z-10 flex size-11 -translate-y-1/2 cursor-pointer select-none items-center justify-center rounded-full border-0 bg-surface-container-lowest/90 text-on-surface shadow-floating backdrop-blur-md opacity-0 transition-opacity duration-200 press-icon group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-surface-container-lowest hover:text-primary disabled:pointer-events-none disabled:opacity-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <ChevronRightIcon size={20} />
            </button>
          </>
        ) : null}

        {/* Subtle interaction hint & counter */}
        <div className="pointer-events-none absolute right-4 bottom-4 left-4 z-10 flex items-center justify-between gap-2">
          <span
            className={cx(
              'rounded-full bg-surface-container-lowest/90 px-2.5 py-1 font-label-sm text-label-sm font-medium text-on-surface-variant backdrop-blur-md transition-opacity duration-200',
              inlineZoomed ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            {inlineZoomed ? 'Move to pan · Click to exit' : 'Click to zoom'}
          </span>
          {total > 1 ? (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-inverse-surface/75 px-2.5 py-1 text-label-sm font-semibold tracking-wide text-inverse-on-surface tabular-nums backdrop-blur-sm">
              <MotionCount value={safeIndex + 1} />
              <span> / {total}</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* ─── THUMBNAIL RAIL (shared mobile & desktop with layoutId ring) ─── */}
      {total > 1 ? (
        <div className="relative min-w-0">
          <ScrollRailFades overflow={thumbOverflow} tone="surface-container-low" />
          <LayoutGroup id={`${galleryGroupId}-thumbs`}>
            <m.div
              ref={thumbRailRef}
              layoutScroll
              data-scroll-rail="pdp-thumbnails"
              aria-label="Product thumbnails"
              className="flex items-center gap-2.5 overflow-x-auto overscroll-x-contain px-4 py-3 no-scrollbar"
            >
            {media.map((asset, index) => {
              const active = safeIndex === index;
              return (
                <button
                  key={asset.id}
                  ref={(node) => {
                    if (node) {
                      thumbRefs.current.set(asset.id, node);
                    } else {
                      thumbRefs.current.delete(asset.id);
                    }
                  }}
                  type="button"
                  aria-label={`View image ${index + 1} of ${total}`}
                  aria-pressed={active}
                  onClick={() => switchTo(index)}
                  className={cx(
                    'relative size-14 shrink-0 cursor-pointer select-none rounded-lg border-0 bg-surface-container-high p-0 press-chip transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    active ? 'opacity-100' : 'opacity-65 hover:opacity-100',
                  )}
                >
                  {active ? (
                    <MotionIndicator
                      layoutId="gallery-thumb-ring"
                      className="z-10 rounded-lg ring-2 ring-primary ring-offset-1 ring-offset-surface-container-low"
                    />
                  ) : null}
                  <span className="block size-full overflow-hidden rounded-lg">
                    <StorefrontImage
                      src={publicMediaPath(
                        asset.id,
                        'thumbnail',
                        asset.renditionVersions?.thumbnail,
                      )}
                      alt=""
                      width={96}
                      height={96}
                      draggable={false}
                      className="size-full object-cover"
                      fallback={
                        <span className="flex size-full items-center justify-center bg-surface-container-high font-serif text-sm font-bold text-primary">
                          M
                        </span>
                      }
                    />
                  </span>
                </button>
              );
            })}
            </m.div>
          </LayoutGroup>
        </div>
      ) : null}

      {/* ─── UNIFIED iOS PHOTOS-STYLE FULLSCREEN LIGHTBOX ─── */}
      {lightboxOpen ? (
        <MediaLightbox
          isOpen={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          ariaLabel={`${productTitle} gallery viewer`}
          title={productTitle}
          items={lightboxItems}
          activeIndex={safeIndex}
          onIndexChange={switchTo}
        />
      ) : null}
    </section>
  );
}
