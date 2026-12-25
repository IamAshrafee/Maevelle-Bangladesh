import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';

const lifetimeMs = 5 * 60_000;

/** Memory only; entries may be read only after the current owner is confirmed. */
export function createAccountReadCache(now: () => number = Date.now) {
  let owner: string | null = null;
  let epoch = 0;
  const entries = new Map<
    string,
    { value: unknown; expires: number; timer: ReturnType<typeof setTimeout> }
  >();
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
    epoch += 1;
    removeAll();
  };
  return {
    clear,
    invalidate() {
      epoch += 1;
      removeAll();
    },
    authorize(partition: string | null) {
      if (!partition || (owner && owner !== partition)) clear();
      owner = partition;
    },
    ticket: () => epoch,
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
      if (owner !== partition || ticket !== epoch) return;
      if (entries.size >= 20 && !entries.has(key)) remove(entries.keys().next().value!);
      remove(key);
      const timer = setTimeout(() => remove(key), lifetimeMs);
      entries.set(key, { value, expires: now() + lifetimeMs, timer });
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
