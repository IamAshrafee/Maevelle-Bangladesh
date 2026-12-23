'use client';

import {
  createContext,
  type ReactNode,
  type TransitionStartFunction,
  useContext,
  useTransition,
} from 'react';
import { cx } from '@/components/ui/classnames';

type CatalogTransitionValue = {
  readonly pending: boolean;
  readonly startTransition: TransitionStartFunction;
};

const CatalogTransitionContext = createContext<CatalogTransitionValue | null>(null);

export function CatalogTransitionProvider({ children }: { readonly children: ReactNode }) {
  const [pending, startTransition] = useTransition();
  return (
    <CatalogTransitionContext.Provider value={{ pending, startTransition }}>
      {children}
    </CatalogTransitionContext.Provider>
  );
}

export function useCatalogTransition(): CatalogTransitionValue {
  const context = useContext(CatalogTransitionContext);
  const [fallbackPending, fallbackStart] = useTransition();
  return context ?? { pending: fallbackPending, startTransition: fallbackStart };
}

export function CatalogPendingRegion({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const { pending } = useCatalogTransition();
  return (
    <div
      aria-busy={pending || undefined}
      className={cx(
        'transition-opacity duration-150 ease-maevelle',
        pending && 'pointer-events-none opacity-60',
        className,
      )}
    >
      {children}
    </div>
  );
}
