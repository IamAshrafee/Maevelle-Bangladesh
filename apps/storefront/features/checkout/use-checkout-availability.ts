'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [error, setError] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(() => {
    const ticket = ++request.current;
    setAvailability(undefined);
    setError(false);
    void readCheckoutAvailability().then(
      (data) => {
        if (ticket === request.current)
          setAvailability({ methods: availableCheckoutMethods(data?.methods) });
      },
      () => {
        if (ticket === request.current) {
          setAvailability(unavailable);
          setError(true);
        }
      },
    );
  }, []);
  useEffect(() => {
    refresh();
    addEventListener('focus', refresh);
    return () => {
      request.current++;
      removeEventListener('focus', refresh);
    };
  }, [refresh]);

  return {
    loading: !availability,
    error,
    refresh,
    methods: availability?.methods ?? unavailable.methods,
  };
}
