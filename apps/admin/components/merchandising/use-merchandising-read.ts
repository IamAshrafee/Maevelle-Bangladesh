'use client';

import { useEffect, useEffectEvent, useState } from 'react';

type ReadState<T> =
  { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; error: unknown };

export function useMerchandisingRead<T>(
  key: string | null,
  read: (signal: AbortSignal) => Promise<T>,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; revision: number; state: ReadState<T> }>();
  const request = useEffectEvent(read);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const commit = (state: ReadState<T>) => {
      if (!controller.signal.aborted) setResult({ key, revision, state });
    };
    void request(controller.signal).then(
      (data) => commit({ kind: 'ready', data }),
      (error: unknown) => commit({ kind: 'error', error }),
    );
    return () => controller.abort();
  }, [key, revision]);

  const state: ReadState<T> =
    result?.key === key && result.revision === revision ? result.state : { kind: 'loading' };
  return { state, retry: () => setRevision((current) => current + 1) };
}
