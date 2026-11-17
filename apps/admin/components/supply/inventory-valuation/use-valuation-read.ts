'use client';

import { useEffect, useState } from 'react';

import type { ApiEnvelope } from '@maevelle/contracts';
import { supplyRequest } from '@/lib/supply/api';

type Result<T> = { data: T; error?: never } | { error: string; data?: never };

export function useValuationRead<T>(path: string) {
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{ key: string; result: Result<T> }>();
  const key = `${path}:${revision}`;

  useEffect(() => {
    const controller = new AbortController();
    void supplyRequest<ApiEnvelope<T>>(path, { signal: controller.signal, cache: 'no-store' })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResponse({ key, result: { data } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error ? error.message : 'Unable to load valuation evidence.';
          setResponse({ key, result: { error: message } });
        }
      });
    return () => controller.abort();
  }, [key, path]);

  return {
    result: response?.key === key ? response.result : undefined,
    retry: () => setRevision((current) => current + 1),
  };
}
