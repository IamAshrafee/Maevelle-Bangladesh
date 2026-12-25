'use client';

import Link, { type LinkProps } from 'next/link';
import { type AnchorHTMLAttributes, type ReactNode } from 'react';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';

export type IntentPrefetchLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    readonly children: ReactNode;
    readonly hoverDelayMs?: number | undefined;
  };

/**
 * Drop-in `<Link>` wrapper for Server Components that disables aggressive
 * viewport prefetching and instead prefetches on user intent (`pointerenter`
 * with debounce, `focus`, or touch `pointerdown`) while respecting `saveData`
 * and `2g` / `slow-2g` connections.
 */
export function IntentPrefetchLink({
  children,
  hoverDelayMs,
  href,
  onFocus,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
  prefetch = false,
  ...rest
}: IntentPrefetchLinkProps) {
  const stringHref = typeof href === 'string' ? href : null;
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch(
    stringHref,
    hoverDelayMs,
  );

  return (
    <Link
      href={href}
      prefetch={prefetch}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && stringHref) {
          schedulePrefetch(stringHref);
        }
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        cancelPrefetch();
        onPointerLeave?.(event);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse' && stringHref) {
          prefetchNow(stringHref);
        }
        onPointerDown?.(event);
      }}
      onFocus={(event) => {
        if (stringHref) {
          prefetchNow(stringHref);
        }
        onFocus?.(event);
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}
