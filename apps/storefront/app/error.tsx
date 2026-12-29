'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { StatePageCard } from '@/components/layout/state-page-card';
import { Button } from '@/components/ui/button';
import { RefreshCwIcon } from '@/components/ui/icons';
import { catalogPillLinkStyle } from '@/features/catalog/components/listing-layout';

export default function ErrorPage({ retry }: { retry: () => void }) {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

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
          <Link className={catalogPillLinkStyle} href="/contact" prefetch={false}>
            Contact Us
          </Link>
        </>
      }
      description={
        offline
          ? 'You appear to be offline. Reconnect to the internet and try again—your bag and saved selections are safe.'
          : 'We could not load this page right now. Your information is safe—please try again in a moment.'
      }
      eyebrow={offline ? 'Connection paused' : 'Temporary issue'}
      icon={<RefreshCwIcon size={24} />}
      title={offline ? 'No internet connection' : 'Storefront temporarily unavailable'}
      tone="brand"
    />
  );
}
