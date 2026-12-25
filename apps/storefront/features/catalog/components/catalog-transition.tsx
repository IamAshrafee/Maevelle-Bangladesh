'use client';

import Link, { type LinkProps } from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type AnchorHTMLAttributes,
  createContext,
  type MouseEvent,
  type ReactNode,
  type TransitionStartFunction,
  useContext,
  useTransition,
} from 'react';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { cx } from '@/components/ui/classnames';
import {
  DEFAULT_LOADING_DELAY_MS,
  DEFAULT_MIN_DISPLAY_MS,
  useDelayedLoading,
} from '@/components/ui/delayed-loading';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';

type CatalogTransitionValue = {
  readonly pending: boolean;
  /** True only after a catalog update exceeds the anti-flash threshold. */
  readonly showPendingCue: boolean;
  readonly startTransition: TransitionStartFunction;
};

const CatalogTransitionContext = createContext<CatalogTransitionValue | null>(null);

export function CatalogTransitionProvider({ children }: { readonly children: ReactNode }) {
  const [pending, startTransition] = useTransition();
  const showPendingCue = useDelayedLoading(pending, {
    delayMs: DEFAULT_LOADING_DELAY_MS,
    minDisplayMs: DEFAULT_MIN_DISPLAY_MS,
  });
  return (
    <CatalogTransitionContext.Provider value={{ pending, showPendingCue, startTransition }}>
      <TopProgressActivity
        active={pending}
        activeLabel="Updating results…"
        doneLabel="Results updated."
      />
      {children}
    </CatalogTransitionContext.Provider>
  );
}

export function useCatalogTransition(): CatalogTransitionValue {
  const context = useContext(CatalogTransitionContext);
  const [fallbackPending, fallbackStart] = useTransition();
  const fallbackCue = useDelayedLoading(fallbackPending, {
    delayMs: DEFAULT_LOADING_DELAY_MS,
    minDisplayMs: DEFAULT_MIN_DISPLAY_MS,
  });
  return (
    context ?? {
      pending: fallbackPending,
      showPendingCue: fallbackCue,
      startTransition: fallbackStart,
    }
  );
}

export function CatalogPendingRegion({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const { pending, showPendingCue } = useCatalogTransition();
  return (
    <div
      aria-busy={pending || undefined}
      className={cx(
        'transition-opacity duration-150 ease-maevelle motion-reduce:transition-none',
        pending && 'pointer-events-none',
        showPendingCue && 'opacity-65',
        className,
      )}
    >
      {children}
    </div>
  );
}

export type CatalogTransitionLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    readonly children: ReactNode;
  };

/**
 * Navigation link that keeps the current catalog grid mounted inside React's
 * transition context (no blank skeleton wipe) and prefetches on intent.
 */
export function CatalogTransitionLink({
  children,
  href,
  onClick,
  onFocus,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
  prefetch = false,
  ...rest
}: CatalogTransitionLinkProps) {
  const router = useRouter();
  const { startTransition } = useCatalogTransition();
  const stringHref = typeof href === 'string' ? href : null;
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch(stringHref);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!stringHref || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    startTransition(() => {
      router.push(stringHref, { scroll: !stringHref.includes('#') });
    });
  };

  return (
    <Link
      href={href}
      prefetch={prefetch}
      onClick={handleClick}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && stringHref) schedulePrefetch(stringHref);
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        cancelPrefetch();
        onPointerLeave?.(event);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse' && stringHref) prefetchNow(stringHref);
        onPointerDown?.(event);
      }}
      onFocus={(event) => {
        if (stringHref) prefetchNow(stringHref);
        onFocus?.(event);
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}
