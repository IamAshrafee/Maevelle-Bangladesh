'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AnimatePresence,
  LayoutGroup,
  MAEVELLE_EASE,
  MAEVELLE_EXIT_EASE,
  m,
} from '@/components/motion/storefront-motion';
import { filterChipClass } from '@/components/ui/chip';
import { CloseIcon } from '@/components/ui/icons';

export type AppliedFilterChipItem = {
  readonly key: string;
  readonly label: ReactNode;
  readonly name: string;
  readonly href: string;
};

/**
 * Horizontally scrollable active filter chip rail with scoped layout projection
 * so dismissing a filter smoothly reflows remaining chips without shifting scroll.
 */
export function CatalogFilterChips({
  chips,
  trailing,
}: {
  readonly chips: readonly AppliedFilterChipItem[];
  readonly trailing?: ReactNode;
}) {
  const groupId = useId();

  return (
    <LayoutGroup id={`${groupId}-applied-filters`}>
      <nav aria-label="Applied filters" className="min-w-0">
        <m.div
          className="-mx-gutter flex items-center gap-2 overflow-x-auto px-gutter py-0.5 no-scrollbar md:mx-0 md:flex-wrap md:px-0"
          layoutScroll
        >
          <AnimatePresence initial={false} mode="popLayout">
            {chips.map(({ key, label, name, href }) => (
              <m.div
                key={key}
                animate={{ opacity: 1, scale: 1 }}
                exit={{
                  opacity: 0,
                  scale: 0.9,
                  transition: { duration: 0.14, ease: MAEVELLE_EXIT_EASE },
                }}
                initial={{ opacity: 0, scale: 0.9 }}
                layout="position"
                transition={{ duration: 0.2, ease: MAEVELLE_EASE }}
                className="shrink-0"
              >
                <Link
                  href={href}
                  aria-label={`Remove filter: ${name}`}
                  scroll={false}
                  prefetch={false}
                  className={filterChipClass()}
                >
                  <span className="whitespace-nowrap">{label}</span>
                  <CloseIcon aria-hidden="true" size={12} className="shrink-0" />
                </Link>
              </m.div>
            ))}
          </AnimatePresence>
          {trailing}
        </m.div>
      </nav>
    </LayoutGroup>
  );
}
