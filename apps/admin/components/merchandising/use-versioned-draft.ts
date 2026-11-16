'use client';

import { useEffect, useRef, useState } from 'react';
import type { MerchandisingDraftDto } from '@maevelle/contracts';
import { writeFailure } from '@/lib/merchandising/draft';

type Recovery<D> = {
  kind: 'stale' | 'uncertain';
  latest?: D;
  loading?: boolean;
  error?: unknown;
};

export function useVersionedDraft<D extends MerchandisingDraftDto, V>(options: {
  initial: D;
  values: (draft: D) => V;
  reload: (signal: AbortSignal) => Promise<D>;
}) {
  const [server, setServer] = useState(options.initial);
  const [value, setValue] = useState(() => options.values(options.initial));
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<unknown>();
  const [recovery, setRecovery] = useState<Recovery<D>>();
  const lock = useRef(false);
  const reviewRequest = useRef<AbortController>(null);
  useEffect(() => () => reviewRequest.current?.abort(), []);

  async function run(
    action: string,
    send: (version: number) => Promise<D>,
    message: string,
    apply?: (local: V, result: D) => V,
  ) {
    if (lock.current || recovery) return false;
    lock.current = true;
    setPending(action);
    setError(undefined);
    setNotice('');
    try {
      const result = await send(server.version);
      if (!result || !Number.isInteger(result.version))
        throw new Error('The server response was incomplete.');
      setServer(result);
      setValue((local) => (apply ? apply(local, result) : options.values(result)));
      setNotice(message);
      return true;
    } catch (caught) {
      const classification = writeFailure(caught);
      if (classification === 'rejected') setError(caught);
      else setRecovery({ kind: classification });
      return false;
    } finally {
      lock.current = false;
      setPending('');
    }
  }

  async function reviewLatest() {
    if (!recovery || lock.current) return;
    lock.current = true;
    reviewRequest.current?.abort();
    const controller = new AbortController();
    reviewRequest.current = controller;
    setRecovery({ kind: recovery.kind, loading: true });
    try {
      const latest = await options.reload(controller.signal);
      if (!controller.signal.aborted) setRecovery({ kind: recovery.kind, latest });
    } catch (caught) {
      if (!controller.signal.aborted) setRecovery({ kind: recovery.kind, error: caught });
    } finally {
      lock.current = false;
    }
  }

  function acceptLatest(reapply?: (latest: D) => V) {
    const latest = recovery?.latest;
    if (!latest || lock.current) return;
    setValue(reapply ? reapply(latest) : options.values(latest));
    setServer(latest);
    setRecovery(undefined);
    setError(undefined);
    setNotice(reapply ? 'Your edits are ready to review and save.' : 'Latest saved draft loaded.');
  }

  return {
    server,
    value,
    setValue,
    pending,
    notice,
    error,
    recovery,
    run,
    reviewLatest,
    acceptLatest,
  };
}
