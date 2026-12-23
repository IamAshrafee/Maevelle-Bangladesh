'use client';

import { useState } from 'react';
import { ShoppingBagIcon } from '@/components/ui/icons';
import { publicMediaPath } from '@/lib/media/url';

/** Shared resilient thumbnail with calm icon fallback on slow/failed mobile loads. */
export function CheckoutItemThumb({ assetId }: { readonly assetId: string | undefined }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex aspect-[3/4] w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-container-lowest text-outline">
      {assetId && !failed ? (
        <img
          src={publicMediaPath(assetId, 'thumbnail')}
          alt=""
          width={56}
          height={75}
          loading="lazy"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <ShoppingBagIcon size={18} aria-hidden="true" />
      )}
    </div>
  );
}
