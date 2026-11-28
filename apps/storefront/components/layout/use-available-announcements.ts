'use client';

import type { PublicAnnouncementDto, StorefrontContextDto } from '@maevelle/contracts';
import { useEffect, useState } from 'react';
import { readPublishedAnnouncements } from './published-announcements';

const maxTimeoutMs = 2_147_483_647;
const minimumRefreshIntervalMs = 30_000;

function sameCopy(a: PublicAnnouncementDto, b: PublicAnnouncementDto) {
  return (
    a.id === b.id &&
    a.text === b.text &&
    a.link?.label === b.link?.label &&
    a.link?.href === b.link?.href
  );
}

export function useAvailableAnnouncements(
  messages: readonly PublicAnnouncementDto[],
  recheckOnReturn: boolean,
) {
  const [available, setAvailable] = useState(messages);

  useEffect(() => {
    let current = messages;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let retry: AbortController | undefined;
    let lastRefresh = -Infinity;

    function updateAvailability(candidates: readonly PublicAnnouncementDto[]) {
      clearTimeout(expiryTimer);
      const now = Date.now();
      const next = candidates.filter(
        (message) => !message.endsAt || Date.parse(message.endsAt) > now,
      );
      current = next;
      setAvailable((previous) =>
        previous.length === next.length &&
        previous.every((message, index) => message === next[index])
          ? previous
          : next,
      );
      const nextExpiry = Math.min(
        ...next.map((message) => (message.endsAt ? Date.parse(message.endsAt) : Infinity)),
      );
      if (Number.isFinite(nextExpiry)) {
        expiryTimer = setTimeout(
          () => updateAvailability(current),
          Math.min(nextExpiry - now, maxTimeoutMs),
        );
      }
    }

    async function handleReturn() {
      if (document.visibilityState !== 'visible') return;
      updateAvailability(current);
      if (!current.length || retry || Date.now() - lastRefresh < minimumRefreshIntervalMs) return;
      lastRefresh = Date.now();
      const request = new AbortController();
      retry = request;
      const deadline = setTimeout(() => request.abort(), 3000);
      try {
        const response = await fetch('/api/storefront/v1/context', {
          cache: 'no-store',
          credentials: 'omit',
          signal: request.signal,
        });
        if (!response.ok) return;
        const payload = (await response.json()) as { data?: StorefrontContextDto };
        const latest = readPublishedAnnouncements(payload?.data?.announcements);
        const matching = current.flatMap((message) => {
          const refreshed = latest.find((candidate) => sameCopy(message, candidate));
          return refreshed ? [refreshed.endsAt === message.endsAt ? message : refreshed] : [];
        });
        if (!request.signal.aborted) updateAvailability(matching);
      } catch {
        // The original server-provided expiry still applies when the recheck is unavailable.
      } finally {
        clearTimeout(deadline);
        retry = undefined;
      }
    }

    updateAvailability(messages);
    if (recheckOnReturn) document.addEventListener('visibilitychange', handleReturn);
    return () => {
      clearTimeout(expiryTimer);
      retry?.abort();
      document.removeEventListener('visibilitychange', handleReturn);
    };
  }, [messages, recheckOnReturn]);

  return available;
}
