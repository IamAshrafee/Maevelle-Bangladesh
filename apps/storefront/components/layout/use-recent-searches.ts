'use client';

import { useCallback, useEffect, useState } from 'react';
import { storefrontCrossTabSync } from '@/lib/browser/cross-tab-sync';

const STORAGE_KEY = 'maevelle_recent_searches';
const MAX_RECENT_ITEMS = 6;
const MAX_TERM_LENGTH = 120;
const CHANGE_EVENT = 'maevelle:recent-searches-changed';

function readStoredSearches(): readonly string[] {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().slice(0, MAX_TERM_LENGTH))
      .slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

function writeStoredSearches(items: readonly string[]) {
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
    storefrontCrossTabSync.publish({ type: 'PREFERENCES_UPDATED', key: 'recent_searches' });
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}

export function useRecentSearches() {
  const [recentSearches, setRecentSearches] = useState<readonly string[]>([]);

  useEffect(() => {
    setRecentSearches(readStoredSearches());

    const sync = () => setRecentSearches(readStoredSearches());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) sync();
    };
    const unsubscribeCrossTab = storefrontCrossTabSync.subscribe((payload) => {
      if (payload.type === 'PREFERENCES_UPDATED' && payload.key === 'recent_searches') {
        sync();
      }
    });

    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', handleStorage);
      unsubscribeCrossTab();
    };
  }, []);

  const addRecentSearch = useCallback((rawTerm: string) => {
    const term = rawTerm.trim().slice(0, MAX_TERM_LENGTH);
    if (!term) return;

    const prev = readStoredSearches();
    const filtered = prev.filter((item) => item.toLowerCase() !== term.toLowerCase());
    const next = [term, ...filtered].slice(0, MAX_RECENT_ITEMS);
    setRecentSearches(next);
    writeStoredSearches(next);
  }, []);

  const removeRecentSearch = useCallback((termToRemove: string) => {
    const prev = readStoredSearches();
    const next = prev.filter((item) => item.toLowerCase() !== termToRemove.toLowerCase());
    setRecentSearches(next);
    writeStoredSearches(next);
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    writeStoredSearches([]);
  }, []);

  return {
    recentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
  };
}
