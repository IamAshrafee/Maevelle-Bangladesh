/**
 * Safe Web Storage helpers immune to SSR, private browsing, disabled storage, and quota errors.
 */
export type StorageArea = 'session' | 'local';

function getStorage(area: StorageArea): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return area === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function safeReadStorage(area: StorageArea, key: string): string | null {
  const storage = getStorage(area);
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeWriteStorage(area: StorageArea, key: string, value: string): boolean {
  const storage = getStorage(area);
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemoveStorage(area: StorageArea, key: string): boolean {
  const storage = getStorage(area);
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function safeRemoveStorageByPrefix(area: StorageArea, prefix: string): number {
  const storage = getStorage(area);
  if (!storage) return 0;
  let removed = 0;
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) {
        storage.removeItem(key);
        removed += 1;
      }
    }
  } catch {
    // Ignore storage restrictions.
  }
  return removed;
}
