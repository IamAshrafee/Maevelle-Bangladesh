'use client';

import { useRouter } from 'next/navigation';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { useCatalogTransition } from './catalog-transition';

export function CatalogClearFiltersButton({
  clearHref,
  previousHref,
  filterCount,
  label = 'Clear all',
  className,
}: {
  readonly clearHref: string;
  readonly previousHref: string;
  readonly filterCount: number;
  readonly label?: string;
  readonly className?: string;
}) {
  const router = useRouter();
  const { pending, startTransition } = useCatalogTransition();

  function handleClear() {
    if (pending) return;
    const restoredHref = previousHref;
    const message =
      filterCount === 1 ? 'Cleared 1 filter' : `Cleared ${filterCount} filters`;
    startTransition(() => {
      router.push(clearHref, { scroll: false });
    });
    showStorefrontToast({
      message,
      icon: 'check',
      durationMs: ACTION_TOAST_DURATION_MS,
      action: {
        label: 'Undo',
        ariaLabel: 'Restore previous filters',
        onClick: () => {
          startTransition(() => {
            router.push(restoredHref, { scroll: false });
          });
        },
      },
    });
  }

  return (
    <button
      aria-disabled={pending || undefined}
      className={className}
      disabled={pending}
      onClick={handleClear}
      type="button"
    >
      {label}
    </button>
  );
}
