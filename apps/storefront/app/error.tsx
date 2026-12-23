'use client';

import Link from 'next/link';
import { StatePageCard } from '@/components/layout/state-page-card';
import { Button } from '@/components/ui/button';
import { RefreshCwIcon } from '@/components/ui/icons';
import { catalogPillLinkStyle } from '@/features/catalog/components/listing-layout';

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <StatePageCard
      actions={
        <>
          <Button className="rounded-full px-6" onClick={retry} variant="primary">
            Try again
          </Button>
          <Link className={catalogPillLinkStyle} href="/shop" prefetch={false}>
            Return to catalog
          </Link>
        </>
      }
      description="We could not load this page right now. Your information is safe—please try again in a moment."
      eyebrow="Temporary issue"
      icon={<RefreshCwIcon size={24} />}
      title="Storefront temporarily unavailable"
      tone="brand"
    />
  );
}
