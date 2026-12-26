import { type ComponentPropsWithRef, forwardRef, type ReactNode } from 'react';

import { cx } from '@/components/ui/classnames';

export type LiquidGlassTier = 'dock' | 'chrome' | 'popover';

const REDUCED_TRANSPARENCY_GUARD =
  '[@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]';

const tierSurfaceClasses: Record<LiquidGlassTier, string> = {
  dock: cx(
    'border border-border/65 bg-surface shadow-floating',
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:bg-surface/78`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-blur-xl`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-saturate-150`,
  ),
  chrome: cx(
    'border-border-subtle bg-surface',
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:bg-surface/84`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-blur-lg`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-saturate-125`,
  ),
  popover: cx(
    'border border-border/70 bg-surface-container-lowest shadow-floating',
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:bg-surface-container-lowest/88`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-blur-2xl`,
    `${REDUCED_TRANSPARENCY_GUARD}:supports-backdrop-filter:backdrop-saturate-150`,
  ),
};

const sheenOverlayClasses: Record<LiquidGlassTier, string> = {
  dock: 'bg-linear-to-b from-surface-raised/60 via-transparent to-primary/8 ring-1 ring-inset ring-surface-raised/85',
  chrome: 'bg-linear-to-b from-surface-raised/35 to-transparent',
  popover: 'bg-linear-to-b from-surface-raised/50 via-transparent to-primary/4 ring-1 ring-inset ring-surface-raised/80',
};

/**
 * Class-string helper for surfaces that manage their own element wrapper
 * (e.g., Motion divs, sticky headers, or floating toast cards).
 */
export function liquidGlassClassName(
  tier: LiquidGlassTier = 'popover',
  className?: string,
): string {
  return cx('relative', tierSurfaceClasses[tier], className);
}

export type LiquidGlassProps = ComponentPropsWithRef<'div'> & {
  /** Subtle directional specular sheen + inset rim highlight. Defaults to true. */
  sheen?: boolean;
  /**
   * - `dock`: floating pill island (bottom nav, floating sticky action bars)
   * - `chrome`: sticky top headers / bottom edge bars
   * - `popover`: dropdown panels, toasts, floating controls
   */
  tier?: LiquidGlassTier;
  children: ReactNode;
};

/**
 * Shared Apple-inspired Liquid Glass surface primitive for Maevelle storefront chrome.
 *
 * Strictly reserved for floating or sticky chrome — never place on scrolling lists,
 * repeating product grid cards, or form containers. Automatically falls back to crisp
 * opaque surfaces when users enable `prefers-reduced-transparency`, `prefers-contrast: more`,
 * or `forced-colors: active`.
 */
export const LiquidGlass = forwardRef<HTMLDivElement, LiquidGlassProps>(function LiquidGlass(
  { children, className, sheen = true, tier = 'popover', ...props },
  ref,
) {
  return (
    <div
      className={cx(
        'relative',
        tier === 'dock' && 'rounded-full',
        tier === 'popover' && 'rounded-2xl',
        tierSurfaceClasses[tier],
        className,
      )}
      ref={ref}
      {...props}
    >
      {sheen ? (
        <span
          aria-hidden="true"
          className={cx(
            'pointer-events-none absolute inset-0 rounded-[inherit] forced-colors:hidden',
            sheenOverlayClasses[tier],
          )}
        />
      ) : null}
      <div className="relative z-10">{children}</div>
    </div>
  );
});
