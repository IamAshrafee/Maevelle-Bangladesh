'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckoutAvailabilityDto } from '@maevelle/contracts';
import { requestStorefrontClient } from '@/lib/api/client/http';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';
import { availableCheckoutMethods } from './availability';

const unavailable: CheckoutAvailabilityDto = { methods: [], methodDetails: [] };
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
  const hasData = useRef(false);
  const refresh = useCallback((silent = false) => {
    const ticket = ++request.current;
    // Keep previously confirmed availability visible during background checks.
    if (!silent || !hasData.current) setAvailability(undefined);
    setError(false);
    void readCheckoutAvailability().then(
      (data) => {
        if (ticket !== request.current) return;
        const methods = availableCheckoutMethods(data?.methods);
        const methodDetails = Array.isArray(data?.methodDetails)
          ? data.methodDetails.filter((d) => methods.includes(d.method))
          : [];
        hasData.current = true;
        setAvailability((previous) => {
          if (
            previous &&
            JSON.stringify(previous.methods) === JSON.stringify(methods) &&
            JSON.stringify(previous.methodDetails ?? []) === JSON.stringify(methodDetails)
          ) {
            return previous;
          }
          return { methods, methodDetails };
        });
      },
      () => {
        if (ticket !== request.current) return;
        if (!silent || !hasData.current) setAvailability(unavailable);
        setError(true);
      },
    );
  }, []);
  useEffect(() => {
    refresh(false);
    const stop = subscribeReturnRevalidation({
      minIntervalMs: 45_000,
      onReturn: () => refresh(true),
    });
    return () => {
      request.current++;
      stop();
    };
  }, [refresh]);

  return {
    loading: !availability,
    error,
    refresh: useCallback(() => refresh(false), [refresh]),
    methods: availability?.methods ?? unavailable.methods,
    methodDetails: availability?.methodDetails ?? unavailable.methodDetails ?? [],
  };
}
