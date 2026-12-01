'use client';

import { useEffect, useState } from 'react';
import type { CheckoutAvailabilityDto } from '@maevelle/contracts';
import { requestStorefrontClient } from '@/lib/api/client/http';
import { availableCheckoutMethods } from './availability';

const unavailable: CheckoutAvailabilityDto = { methods: [] };
let pending: Promise<CheckoutAvailabilityDto> | undefined;

export function readCheckoutAvailability() {
  return (pending ??= requestStorefrontClient<CheckoutAvailabilityDto>(
    '/api/storefront/v1/checkout/availability',
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  ).finally(() => {
    pending = undefined;
  }));
}

export function useCheckoutAvailability() {
  const [availability, setAvailability] = useState<CheckoutAvailabilityDto>();
  useEffect(() => {
    let current = true;
    const refresh = () => {
      setAvailability(undefined);
      void readCheckoutAvailability().then(
        (data) => {
          if (current) setAvailability({ methods: availableCheckoutMethods(data?.methods) });
        },
        () => {
          if (current) setAvailability(unavailable);
        },
      );
    };
    refresh();
    addEventListener('focus', refresh);
    return () => {
      current = false;
      removeEventListener('focus', refresh);
    };
  }, []);

  return {
    loading: !availability,
    methods: availability?.methods ?? unavailable.methods,
  };
}
