import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { cx } from '@/components/ui/classnames';

const displacementScale = 32;

type DisplacementMap = {
  width: number;
  height: number;
  image: string;
};

function createDisplacementMap(width: number, height: number): DisplacementMap | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;

  const pixels = context.createImageData(width, height);
  const radius = Math.min(width, height) / 2;
  const straightHalf = width / 2 - radius;
  const bevel = Math.min(14, radius / 2);

  for (let y = 0; y < height; y++) {
    const vertical = y + 0.5 - height / 2;
    for (let x = 0; x < width; x++) {
      const horizontal = x + 0.5 - width / 2;
      const cap = Math.sign(horizontal) * Math.max(0, Math.abs(horizontal) - straightHalf);
      const distance = Math.hypot(cap, vertical);
      const depth = radius - distance;
      const offset = (y * width + x) * 4;
      let red = 128;
      let green = 128;

      // The flat center is neutral. The curved rim samples inward along the capsule normal.
      if (depth >= 0 && depth < bevel && distance > 0) {
        const curvature = (1 - depth / bevel) ** 1.6;
        const strength = (112 * curvature) / distance;
        red = Math.round(127.5 - cap * strength);
        green = Math.round(127.5 - vertical * strength);
      }

      pixels.data[offset] = red;
      pixels.data[offset + 1] = green;
      pixels.data[offset + 3] = 255;
    }
  }

  context.putImageData(pixels, 0, 0);
  return { width, height, image: canvas.toDataURL() };
}

function supportsBackdropDisplacement() {
  const browser = navigator as Navigator & {
    userAgentData?: { brands: readonly { brand: string }[] };
  };
  // Engines can accept the CSS value without compositing displacement on a live backdrop.
  return browser.userAgentData?.brands.some(({ brand }) => brand === 'Chromium') === true;
}

export function BottomNavGlass({ children }: { children: ReactNode }) {
  const filterId = useId();
  const backdrop = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<DisplacementMap>();

  useEffect(() => {
    const surface = backdrop.current;
    if (!surface || !supportsBackdropDisplacement() || typeof ResizeObserver === 'undefined') {
      return;
    }

    let width = 0;
    let height = 0;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      const nextHeight = Math.round(entry.contentRect.height);
      if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;

      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        width = nextWidth;
        height = nextHeight;
        setMap(createDisplacementMap(width, height));
      });
    });
    observer.observe(surface);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const lensStyle = map
    ? ({ '--nav-glass-filter': `url("#${filterId}")` } as CSSProperties)
    : undefined;

  return (
    <div className="pointer-events-auto relative rounded-full border border-border/70 p-1 shadow-floating">
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute inset-0 rounded-full bg-surface',
          '[@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]:supports-backdrop-filter:bg-surface/70',
          '[@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]:supports-backdrop-filter:backdrop-filter-[var(--nav-glass-filter,blur(4px)_saturate(1.3))]',
        )}
        ref={backdrop}
        style={lensStyle}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full bg-linear-to-b from-surface-raised/55 via-transparent to-primary/10 ring-1 ring-inset ring-surface-raised/85 forced-colors:hidden"
      />
      {map && (
        <svg aria-hidden="true" className="pointer-events-none absolute size-0" focusable="false">
          <defs>
            <filter
              id={filterId}
              x="0"
              y="0"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feGaussianBlur
                in="SourceGraphic"
                stdDeviation="1.2"
                edgeMode="duplicate"
                result="softened"
              />
              <feImage href={map.image} width={map.width} height={map.height} result="rim" />
              <feDisplacementMap
                in="softened"
                in2="rim"
                scale={displacementScale}
                xChannelSelector="R"
                yChannelSelector="G"
              />
              <feColorMatrix type="saturate" values="1.2" />
            </filter>
          </defs>
        </svg>
      )}
      {children}
    </div>
  );
}
