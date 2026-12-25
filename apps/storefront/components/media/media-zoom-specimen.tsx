'use client';

import { useState } from 'react';
import { ProductCard } from '@/components/commerce/product-card';
import { Button } from '@/components/ui/button';
import { ChevronLeftIcon, ChevronRightIcon, MaximizeIcon } from '@/components/ui/icons';
import { MediaLightbox, type MediaLightboxItem } from '@/components/ui/media-lightbox';
import { computeNormalizedPanOrigin, LIGHTBOX_DESKTOP_ZOOM_SCALE } from '@/components/ui/lightbox-physics';
import { StorefrontImage } from '@/components/ui/storefront-image';

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const SPECIMEN_FRAMES: readonly MediaLightboxItem[] = [
  {
    id: 'specimen-silk-front',
    type: 'IMAGE',
    src: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 960">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#faf2ee"/>
            <stop offset="100%" stop-color="#e8d6d2"/>
          </linearGradient>
          <pattern id="weave" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M0 12h24M12 0v24" stroke="#9e2a4b" stroke-opacity="0.09" stroke-width="1"/>
            <circle cx="12" cy="12" r="1.4" fill="#7e0e35" fill-opacity="0.14"/>
          </pattern>
        </defs>
        <rect width="960" height="960" fill="url(#bg)"/>
        <rect width="960" height="960" fill="url(#weave)"/>
        <circle cx="480" cy="440" r="210" fill="#7e0e35" fill-opacity="0.1"/>
        <circle cx="480" cy="440" r="145" fill="#fff8f5" stroke="#9e2a4b" stroke-width="6"/>
        <circle cx="480" cy="440" r="122" fill="none" stroke="#ddbfc3" stroke-width="2" stroke-dasharray="6 8"/>
        <text x="480" y="468" text-anchor="middle" font-family="Georgia, serif" font-size="112" fill="#7e0e35">M</text>
        <text x="480" y="740" text-anchor="middle" font-family="sans-serif" font-size="28" letter-spacing="6" fill="#574144">SILK WEAVE · FRONT</text>
        <text x="480" y="786" text-anchor="middle" font-family="sans-serif" font-size="19" fill="#8a7174">Pinch, double-tap, or click to inspect fine weave</text>
      </svg>`,
    ),
    alt: 'Editorial silk weave specimen — front view',
    caption: 'Silk Weave Specimen · Front',
    width: 960,
    height: 960,
  },
  {
    id: 'specimen-pearl-angle',
    type: 'IMAGE',
    src: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 960">
        <defs>
          <radialGradient id="pearl" cx="38%" cy="34%" r="65%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="55%" stop-color="#f7efeb"/>
            <stop offset="100%" stop-color="#d8c3c6"/>
          </radialGradient>
        </defs>
        <rect width="960" height="960" fill="#f4ece8"/>
        <g stroke="#ddbfc3" stroke-width="2" fill="none" opacity="0.7">
          <circle cx="480" cy="440" r="290"/>
          <circle cx="480" cy="440" r="230"/>
        </g>
        <circle cx="480" cy="440" r="165" fill="url(#pearl)" stroke="#c7aeb2" stroke-width="3"/>
        <circle cx="426" cy="382" r="28" fill="#ffffff" opacity="0.9"/>
        <text x="480" y="740" text-anchor="middle" font-family="sans-serif" font-size="28" letter-spacing="6" fill="#574144">PEARL LUSTER · ALTERNATE</text>
        <text x="480" y="786" text-anchor="middle" font-family="sans-serif" font-size="19" fill="#8a7174">Swipe left/right or press Arrow keys</text>
      </svg>`,
    ),
    alt: 'Freshwater pearl luster specimen — alternate angle',
    caption: 'Pearl Luster Specimen · Alternate',
    width: 960,
    height: 960,
  },
  {
    id: 'specimen-berry-detail',
    type: 'IMAGE',
    src: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 960">
        <defs>
          <linearGradient id="berry" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#65102e"/>
            <stop offset="100%" stop-color="#9e2a4b"/>
          </linearGradient>
          <pattern id="st" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M0 16h32" stroke="#ffd9de" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="8 8"/>
          </pattern>
        </defs>
        <rect width="960" height="960" fill="url(#berry)"/>
        <rect width="960" height="960" fill="url(#st)"/>
        <rect x="240" y="240" width="480" height="400" rx="28" fill="none" stroke="#ffd9de" stroke-width="3" stroke-opacity="0.7"/>
        <text x="480" y="458" text-anchor="middle" font-family="Georgia, serif" font-size="58" fill="#fff8f5">Atelier Stitch</text>
        <text x="480" y="740" text-anchor="middle" font-family="sans-serif" font-size="28" letter-spacing="6" fill="#ffd9de">BERRY FINISH · MACRO</text>
        <text x="480" y="786" text-anchor="middle" font-family="sans-serif" font-size="19" fill="#ffb2bf">Pull vertically at 1× to drag-to-dismiss</text>
      </svg>`,
    ),
    alt: 'Berry stitch macro specimen — detail view',
    caption: 'Berry Finish Specimen · Macro',
    width: 960,
    height: 960,
  },
];

/**
 * Interactive QA lab inside `/design-system` for testing hover alternate angles,
 * in-place desktop click/pan zoom, momentum swipe, pinch-to-zoom, double-tap
 * focal zoom, and vertical drag-to-dismiss across PC and real mobile devices.
 */
export function MediaZoomSpecimen() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [inlineZoomed, setInlineZoomed] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });

  const current = SPECIMEN_FRAMES[activeIndex] ?? SPECIMEN_FRAMES[0]!;

  return (
    <div className="space-y-4 rounded-xl border border-primary/20 bg-primary-fixed-dim/10 p-4 shadow-xs sm:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-primary" />
          <h3 className="font-headline-sm text-sm font-semibold text-primary">
            Media &amp; Lightbox Zoom Lab (Zero-Jank Direct-DOM Physics)
          </h3>
        </div>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-label-sm text-[10px] font-bold text-primary">
          Hover Angle · Click/Pan Zoom · Pinch 4× · Drag-to-Dismiss
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-12">
        {/* Card hover alternate-angle preview */}
        <div className="space-y-2 md:col-span-4">
          <p className="font-label-sm text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            1. Hover Alternate Angle (Desktop)
          </p>
          <div className="mx-auto max-w-[240px]">
            <ProductCard
              id="specimen-media-card"
              title="Mulberry Silk Drop Scarf"
              subtitle="Hover on desktop to crossfade angle"
              price="3250"
              imageUrl={SPECIMEN_FRAMES[0]!.src}
              secondaryImageUrl={SPECIMEN_FRAMES[1]!.src}
              imageAlt="Mulberry Silk Drop Scarf specimen"
              badge="Specimen"
              showWishlist={false}
            />
          </div>
        </div>

        {/* Mini interactive gallery + inline desktop zoom + lightbox launcher */}
        <div className="space-y-2 md:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-label-sm text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
              2. In-Place Click/Pan Zoom &amp; iOS Photos Lightbox
            </p>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => {
                setInlineZoomed(false);
                setLightboxOpen(true);
              }}
            >
              <MaximizeIcon size={14} />
              <span>Open Fullscreen Lightbox</span>
            </Button>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-border-subtle bg-surface-container-low">
            <div
              role="button"
              tabIndex={0}
              aria-label={inlineZoomed ? 'Exit preview zoom' : 'Click to zoom preview'}
              aria-pressed={inlineZoomed}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setOrigin(
                  computeNormalizedPanOrigin({
                    clientX: event.clientX,
                    clientY: event.clientY,
                    rectLeft: rect.left,
                    rectTop: rect.top,
                    rectWidth: rect.width,
                    rectHeight: rect.height,
                  }),
                );
                setInlineZoomed((z) => !z);
              }}
              onMouseMove={(event) => {
                if (!inlineZoomed) return;
                const rect = event.currentTarget.getBoundingClientRect();
                setOrigin(
                  computeNormalizedPanOrigin({
                    clientX: event.clientX,
                    clientY: event.clientY,
                    rectLeft: rect.left,
                    rectTop: rect.top,
                    rectWidth: rect.width,
                    rectHeight: rect.height,
                  }),
                );
              }}
              onMouseLeave={() => setInlineZoomed(false)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  setInlineZoomed(false);
                  setActiveIndex((i) => (i - 1 + SPECIMEN_FRAMES.length) % SPECIMEN_FRAMES.length);
                } else if (event.key === 'ArrowRight') {
                  event.preventDefault();
                  setInlineZoomed(false);
                  setActiveIndex((i) => (i + 1) % SPECIMEN_FRAMES.length);
                } else if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setInlineZoomed((z) => !z);
                }
              }}
              className={`relative aspect-[16/10] w-full overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                inlineZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            >
              <StorefrontImage
                src={current.src}
                alt={current.alt}
                priority
                style={{
                  transformOrigin: `${origin.x}% ${origin.y}%`,
                  transform: inlineZoomed ? `scale(${LIGHTBOX_DESKTOP_ZOOM_SCALE})` : 'scale(1)',
                }}
                className="size-full object-cover transition-transform duration-200 ease-out motion-reduce:transition-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border-subtle bg-surface-container-lowest px-3 py-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous specimen frame"
                  onClick={() => {
                    setInlineZoomed(false);
                    setActiveIndex((i) => (i - 1 + SPECIMEN_FRAMES.length) % SPECIMEN_FRAMES.length);
                  }}
                  className="grid size-9 cursor-pointer place-items-center rounded-full bg-surface-container-low text-on-surface press-icon hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <ChevronLeftIcon size={16} />
                </button>
                <span className="min-w-12 text-center font-mono text-xs font-semibold tabular-nums text-on-surface-variant">
                  {activeIndex + 1} / {SPECIMEN_FRAMES.length}
                </span>
                <button
                  type="button"
                  aria-label="Next specimen frame"
                  onClick={() => {
                    setInlineZoomed(false);
                    setActiveIndex((i) => (i + 1) % SPECIMEN_FRAMES.length);
                  }}
                  className="grid size-9 cursor-pointer place-items-center rounded-full bg-surface-container-low text-on-surface press-icon hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <ChevronRightIcon size={16} />
                </button>
              </div>
              <p className="truncate text-caption text-on-surface-variant">
                {inlineZoomed ? 'Move pointer to pan · Click to exit' : 'Click image to zoom · Launch viewer for pinch & drag'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <MediaLightbox
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        ariaLabel="Media zoom lab viewer"
        title="Maevelle Media & Zoom Specimen"
        items={SPECIMEN_FRAMES}
        activeIndex={activeIndex}
        onIndexChange={setActiveIndex}
      />
    </div>
  );
}
