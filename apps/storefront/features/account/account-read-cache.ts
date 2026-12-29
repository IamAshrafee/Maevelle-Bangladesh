import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';

const lifetimeMs = 5 * 60_000;

/** Memory only; entries may be read only after the current owner is confirmed. */
export function createAccountReadCache(now: () => number = Date.now) {
  let owner: string | null = null;
  let clearEpoch = 0;
  let mutationSeq = 0;
  let version = 0;
  const listeners = new Set<() => void>();
  const keyMutations = new Map<string, number>();
  const prefixMutations = new Map<string, number>();
  const entries = new Map<
    string,
    { value: unknown; expires: number; timer: ReturnType<typeof setTimeout> }
  >();
  const emit = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const remove = (key: string) => {
    const entry = entries.get(key);
    if (entry) clearTimeout(entry.timer);
    entries.delete(key);
  };
  const removeAll = () => {
    for (const key of entries.keys()) remove(key);
  };
  const clear = () => {
    owner = null;
    mutationSeq += 1;
    clearEpoch = mutationSeq;
    keyMutations.clear();
    prefixMutations.clear();
    removeAll();
    emit();
  };
  const isTicketStale = (key: string, ticket: number) => {
    if (ticket < clearEpoch) return true;
    const keySeq = keyMutations.get(key);
    if (keySeq !== undefined && ticket < keySeq) return true;
    for (const [prefix, prefixSeq] of prefixMutations) {
      if (key.startsWith(prefix) && ticket < prefixSeq) return true;
    }
    return false;
  };
  return {
    clear,
    invalidate() {
      mutationSeq += 1;
      clearEpoch = mutationSeq;
      keyMutations.clear();
      prefixMutations.clear();
      removeAll();
      emit();
    },
    invalidateKey(key: string) {
      mutationSeq += 1;
      if (keyMutations.size >= 100 && !keyMutations.has(key)) {
        const oldestKey = keyMutations.keys().next().value;
        if (oldestKey !== undefined) keyMutations.delete(oldestKey);
      }
      keyMutations.delete(key);
      keyMutations.set(key, mutationSeq);
      remove(key);
      emit();
    },
    invalidatePrefix(prefix: string) {
      mutationSeq += 1;
      if (prefixMutations.size >= 50 && !prefixMutations.has(prefix)) {
        const oldestPrefix = prefixMutations.keys().next().value;
        if (oldestPrefix !== undefined) prefixMutations.delete(oldestPrefix);
      }
      prefixMutations.delete(prefix);
      prefixMutations.set(prefix, mutationSeq);
      for (const key of Array.from(entries.keys())) {
        if (key.startsWith(prefix)) remove(key);
      }
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
    authorize(partition: string | null) {
      if (!partition || (owner && owner !== partition)) {
        clear();
        owner = partition;
        return;
      }
      owner = partition;
    },
    ticket: () => mutationSeq,
    read<T>(partition: string, key: string): T | undefined {
      if (owner !== partition) return undefined;
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= now()) {
        remove(key);
        return undefined;
      }
      return entry.value as T;
    },
    write<T>(partition: string, key: string, value: T, ticket: number) {
      if (owner !== partition || isTicketStale(key, ticket)) return;
      if (entries.size >= 20 && !entries.has(key)) remove(entries.keys().next().value!);
      remove(key);
      const timer = setTimeout(() => {
        remove(key);
        emit();
      }, lifetimeMs);
      entries.set(key, { value, expires: now() + lifetimeMs, timer });
      emit();
    },
  };
}

const cache = createAccountReadCache();
let listening = false;
export function accountReadCache() {
  if (typeof window !== 'undefined' && !listening) {
    subscribeShopperTransitions(() => cache.clear());
    listening = true;
  }
  return cache;
}
