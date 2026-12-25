'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  MAEVELLE_BADGE_POP_SPRING,
  m,
} from '@/components/motion/storefront-motion';
import { cx } from '../ui/classnames';
import { HeartIcon } from '../ui/icons';
import { bounceControl, flyDotToTarget, notifyWishlistIfNoTarget } from './fly-to-target';

export type WishlistButtonProps = {
  active?: boolean | null;
  className?: string;
  disabled?: boolean;
  pending?: boolean;
  onToggle?: (nextActive: boolean) => void;
  productTitle?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'floating' | 'surface' | 'ghost';
};

export function WishlistButton({
  active = false,
  className,
  disabled = false,
  pending = false,
  onToggle,
  productTitle = 'item',
  size = 'md',
  variant = 'surface',
}: WishlistButtonProps) {
  const [pulseKey, setPulseKey] = useState(0);
  const prevActiveRef = useRef(active);

  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = active;
    if (prev === active || prev === null || active === null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (active) setPulseKey((k) => k + 1);
  }, [active]);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && onToggle) {
      const nextActive = !active;
      bounceControl(e.currentTarget);
      if (nextActive) {
        setPulseKey((k) => k + 1);
        flyDotToTarget('wishlist', e.currentTarget);
      } else {
        notifyWishlistIfNoTarget(false);
      }
      onToggle(nextActive);
    }
  };

  const sizeClasses = {
    xs: 'size-11',
    sm: 'size-11',
    md: 'size-11',
    lg: 'size-12',
  }[size];

  const variantClasses = {
    floating: active
      ? 'bg-surface-container-lowest/90 backdrop-blur-md text-primary shadow-sm hover:bg-surface-container-lowest'
      : 'bg-surface-container-lowest/80 backdrop-blur-md text-on-surface hover:text-primary shadow-sm hover:bg-surface-container-lowest',
    surface: active
      ? 'bg-primary text-white shadow-xs'
      : 'bg-surface-container-low text-on-surface hover:text-primary hover:bg-surface-container',
    ghost: active
      ? 'bg-primary/10 text-primary'
      : 'bg-transparent text-on-surface hover:text-primary',
  }[variant];

  return (
    <button
      aria-label={`Save ${productTitle} to wishlist`}
      aria-pressed={active === null ? undefined : active}
      aria-busy={pending}
      className={cx(
        'inline-flex shrink-0 aspect-square touch-manipulation select-none items-center justify-center rounded-full press-icon',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        'disabled:cursor-not-allowed disabled:opacity-50',
        sizeClasses,
        variantClasses,
        className,
      )}
      disabled={disabled}
      onClick={handleClick}
      type="button"
    >
      <m.span
        key={pulseKey}
        animate={{ scale: 1 }}
        className="inline-flex items-center justify-center"
        initial={pulseKey === 0 ? false : { scale: 0.78 }}
        transition={MAEVELLE_BADGE_POP_SPRING}
      >
        <HeartIcon
          className="transition-[fill,stroke,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
          filled={active === true}
          size={size === 'xs' ? 16 : size === 'sm' ? 18 : size === 'lg' ? 22 : 20}
        />
      </m.span>
    </button>
  );
}
