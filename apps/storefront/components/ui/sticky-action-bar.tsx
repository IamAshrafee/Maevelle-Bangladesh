'use client';

import { forwardRef, type ReactNode } from 'react';

import { cx } from '@/components/ui/classnames';
import { LiquidGlass } from '@/components/ui/liquid-glass';

export type StickyActionBarProps = {
  children: ReactNode;
  className?: string | undefined;
  innerClassName?: string | undefined;
  /** Keep mounted controls discoverable by soft-keyboard avoidance CSS. Defaults to true. */
  hideOnKeyboard?: boolean | undefined;
  /** Outer max-width utility matching the current page container. Defaults to `max-w-lg`. */
  maxWidthClassName?: string | undefined;
  /** Optional notice or helper banner rendered gently above the main action row. */
  topSlot?: ReactNode | undefined;
  /** Stacking layer matching storefront z-index hierarchy. Defaults to `'z-40'`. */
  zIndexClassName?: 'z-30' | 'z-40' | undefined;
};

/**
 * Unified floating Apple-style Liquid Glass sticky action island.
 * Floats softly above the mobile home-indicator safe area with generous rounded edges,
 * specular inset rim, and automatic `prefers-reduced-transparency` / high-contrast fallback.
 */
export const StickyActionBar = forwardRef<HTMLDivElement, StickyActionBarProps>(
  function StickyActionBar(
    {
      children,
      className,
      hideOnKeyboard = true,
      innerClassName,
      maxWidthClassName = 'max-w-lg',
      topSlot,
      zIndexClassName = 'z-40',
    },
    ref,
  ) {
    return (
      <div
        className={cx(
          'pointer-events-none fixed inset-x-0 bottom-0',
          zIndexClassName,
          'px-[max(0.75rem,env(safe-area-inset-left,0px))] pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]',
          className,
        )}
        data-storefront-bottom-controls={hideOnKeyboard ? '' : undefined}
        ref={ref}
      >
        <div className={cx('pointer-events-auto mx-auto w-full', maxWidthClassName)}>
          <LiquidGlass
            className={cx(
              topSlot ? 'rounded-3xl p-2.5 sm:px-3.5 sm:py-2.5' : 'rounded-full px-3.5 py-2 sm:px-4',
              innerClassName,
            )}
            tier="dock"
          >
            {topSlot ? <div className="mb-1.5">{topSlot}</div> : null}
            {children}
          </LiquidGlass>
        </div>
      </div>
    );
  },
);
