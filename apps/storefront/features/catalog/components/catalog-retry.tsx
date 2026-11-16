'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

export function CatalogRetry() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-container-lowest p-5">
      <h2 className="text-headline-sm font-semibold">Catalog temporarily unavailable</h2>
      <p className="text-body-md text-on-surface-variant">Try again in a moment.</p>
      <Button
        variant="outline"
        loading={pending}
        loadingLabel="Retrying…"
        onClick={() => startTransition(() => router.refresh())}
      >
        Try again
      </Button>
    </div>
  );
}
