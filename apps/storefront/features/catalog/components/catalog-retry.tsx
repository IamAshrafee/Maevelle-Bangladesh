'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { RefreshCwIcon } from '@/components/ui/icons';

export function CatalogRetry() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center space-y-4 rounded-2xl bg-surface-container-low/75 px-6 py-12 text-center sm:py-16">
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised"
      >
        <RefreshCwIcon size={20} />
      </span>
      <div className="space-y-1.5">
        <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
          Catalog temporarily unavailable
        </h2>
        <p className="text-body-md text-on-surface-variant">
          We couldn’t load these pieces just now. Please try again in a moment.
        </p>
      </div>
      <Button
        className="rounded-full px-6"
        loading={pending}
        loadingLabel="Retrying…"
        onClick={() => startTransition(() => router.refresh())}
        variant="primary"
      >
        Try again
      </Button>
    </div>
  );
}
