'use client';

import { useEffect, useRef } from 'react';
import { allowsListingMeasurement } from './listing-permission';
import type { ListingItemSummary, ListingTrackingProps } from './listing-contract';
import { trackProductListView, trackProductSelect } from './dispatcher';
import { measurementReadyEvent } from './provider-script';

export function useListingObserver({
  gridId,
  listId,
  listName,
  viewKey,
  items,
}: ListingTrackingProps): void {
  const observation = useRef<{ key: string; seen: Set<string> } | null>(null);
  useEffect(() => {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const byId = new Map(items.filter((item) => item.skuId).map((item) => [item.productId, item]));
    if (!byId.size) return;

    const threshold = 0.25;
    const key = JSON.stringify([gridId, listId, viewKey]);
    if (observation.current?.key !== key) {
      observation.current = { key, seen: new Set<string>() };
    }
    const { seen } = observation.current;
    const pending = new Map<string, ListingItemSummary>();
    let observer: IntersectionObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function flush() {
      timer = undefined;
      if (allowsListingMeasurement() && pending.size) {
        const batch = [...pending.values()].sort((a, b) => a.index - b.index);
        for (const item of batch) seen.add(item.productId);
        for (let index = 0; index < batch.length; index += 50) {
          trackProductListView(listId, listName, batch.slice(index, index + 50));
        }
      }
      pending.clear();
    }

    function stop() {
      observer?.disconnect();
      observer = undefined;
      clearTimeout(timer);
      timer = undefined;
      pending.clear();
    }

    function sync() {
      if (!allowsListingMeasurement()) {
        stop();
        return;
      }
      if (observer || typeof IntersectionObserver === 'undefined') return;
      const active = new IntersectionObserver(
        (entries) => {
          if (active !== observer || !allowsListingMeasurement()) return;
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < threshold) continue;
            const id = (entry.target as HTMLElement).dataset.productId;
            const item = id ? byId.get(id) : undefined;
            if (item && !seen.has(item.productId)) pending.set(item.productId, item);
          }
          if (pending.size && timer === undefined) timer = setTimeout(flush, 300);
        },
        { threshold },
      );
      observer = active;
      for (const card of grid!.querySelectorAll<HTMLElement>('article[data-product-id]')) {
        if (byId.has(card.dataset.productId ?? '')) observer.observe(card);
      }
    }

    function select(event: MouseEvent) {
      if (!allowsListingMeasurement()) return;
      const card = productLinkCard(event, grid!);
      const item = card?.dataset.productId ? byId.get(card.dataset.productId) : undefined;
      if (item) trackProductSelect(item, listId, item.index, listName);
    }

    sync();
    grid.addEventListener('click', select, true);
    grid.addEventListener('auxclick', select, true);
    window.addEventListener('maevelle:consent-changed', sync);
    window.addEventListener(measurementReadyEvent, sync);
    return () => {
      stop();
      grid.removeEventListener('click', select, true);
      grid.removeEventListener('auxclick', select, true);
      window.removeEventListener('maevelle:consent-changed', sync);
      window.removeEventListener(measurementReadyEvent, sync);
    };
  }, [gridId, listId, listName, viewKey, items]);
}

export function productLinkCard(event: MouseEvent, root: HTMLElement): HTMLElement | null {
  if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return null;
  const target = event.target;
  if (!(target instanceof Element) || target.closest('button, [role="button"], input, select'))
    return null;
  const link = target.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.origin !== window.location.origin || !link.pathname.startsWith('/products/'))
    return null;
  const card = link.closest<HTMLElement>('article[data-product-id]');
  return card && root.contains(card) ? card : null;
}
