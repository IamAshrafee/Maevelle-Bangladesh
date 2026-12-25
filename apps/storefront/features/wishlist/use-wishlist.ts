'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import { wishlistStore } from './wishlist-store';
import { FREE_DELIVERY_THRESHOLD, type WishlistCategory, type WishlistItem } from './types';
import { requestStorefrontClient } from '@/lib/api/client/http';
import { emitWishlistObservation } from '@/lib/analytics/wishlist-telemetry';

export function toggleWishlistItem(item: WishlistItem, preferredVariantId?: string | null): boolean {
  if (wishlistStore.membership(item.id)) {
    const existing = wishlistStore.getSnapshot().items.find((entry) => entry.id === item.id) ?? item;
    if (wishlistStore.remove(item.id)) {
      if (wishlistStore.getSnapshot().mode !== 'account') {
        void emitWishlistObservation({
          name: 'WISHLIST_GUEST_REMOVE_OBSERVED',
          mode: 'GUEST',
        });
      }
      return false;
    }
    return Boolean(existing);
  }
  const saved = wishlistStore.save(item, preferredVariantId);
  if (saved && wishlistStore.getSnapshot().mode !== 'account') {
    void emitWishlistObservation({
      name: 'WISHLIST_GUEST_SAVE_OBSERVED',
      mode: 'GUEST',
    });
  }
  return saved;
}

/** Narrow primitive selector so toggling one product heart does not re-render sibling cards. */
export function useWishlistItemState(productId: string, disabled = false) {
  const saved = useSyncExternalStore(
    wishlistStore.subscribe,
    () => (disabled ? null : wishlistStore.membership(productId)),
    () => null,
  );
  const pending = useSyncExternalStore(
    wishlistStore.subscribe,
    () => (disabled ? false : wishlistStore.getSnapshot().pendingIds.includes(productId)),
    () => false,
  );
  return { saved, pending };
}

/** Narrow primitive selector for navbar/bottom-nav badge consumers. */
export function useWishlistSummary() {
  const count = useSyncExternalStore(
    wishlistStore.subscribe,
    () => wishlistStore.getSnapshot().count,
    () => wishlistStore.getServerSnapshot().count,
  );
  const mode = useSyncExternalStore(
    wishlistStore.subscribe,
    () => wishlistStore.getSnapshot().mode,
    () => wishlistStore.getServerSnapshot().mode,
  );
  return { count, mode };
}

export function useWishlist() {
  const wishlist = useSyncExternalStore(
    wishlistStore.subscribe,
    wishlistStore.getSnapshot,
    wishlistStore.getServerSnapshot,
  );
  const items = wishlist.items;
  const [activeCategory, setActiveCategory] = useState<WishlistCategory>('all');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [removal, setRemoval] = useState<{ item: WishlistItem; ownerGeneration: number } | null>(
    null,
  );
  const recentlyRemoved =
    removal?.ownerGeneration === wishlist.ownerGeneration ? removal : null;

  const showToast = (message: string) => setToastMessage(message);
  const clearToast = () => setToastMessage(null);

  const addItem = (item: WishlistItem, preferredVariantId?: string | null) => {
    try {
      const saved = wishlistStore.save(item, preferredVariantId);
      if (saved && wishlist.mode !== 'account') {
        void emitWishlistObservation({
          name: 'WISHLIST_GUEST_SAVE_OBSERVED',
          mode: 'GUEST',
        });
      }
      showToast(
        saved
          ? wishlist.mode === 'account'
            ? `Saving “${item.title}”…`
            : `Saved “${item.title}”`
          : "Couldn't save right now. Please try again.",
      );
      return saved;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Couldn't save this item.");
      return false;
    }
  };
  const removeItem = (id: string, fallback?: WishlistItem) => {
    const item = fallback ?? wishlistStore.getSnapshot().items.find((entry) => entry.id === id);
    if (!item || wishlistStore.membership(id) !== true) return;
    if (wishlistStore.remove(id)) {
      if (wishlist.mode !== 'account') {
        void emitWishlistObservation({
          name: 'WISHLIST_GUEST_REMOVE_OBSERVED',
          mode: 'GUEST',
        });
      }
      setRemoval({ item, ownerGeneration: wishlistStore.getSnapshot().ownerGeneration });
      showToast(`Removed “${item.title}”`);
    } else showToast("Couldn't update your wishlist. Please try again.");
  };
  const toggleWishlist = (item: WishlistItem, preferredVariantId?: string | null) => {
    if (wishlistStore.membership(item.id)) {
      removeItem(item.id, item);
      return false;
    }
    return addItem(item, preferredVariantId);
  };
  const clearWishlist = () => {
    if (wishlistStore.replace([])) showToast('Wishlist cleared.');
    else showToast("Couldn't update your wishlist. Please try again.");
  };
  const undoRemove = async (target?: { item: WishlistItem; ownerGeneration: number }): Promise<boolean> => {
    const entry = target ?? recentlyRemoved;
    if (!entry || entry.ownerGeneration !== wishlistStore.getSnapshot().ownerGeneration) {
      return false;
    }
    const removed = entry.item;
    const owner = entry.ownerGeneration;
    try {
      const eligible = await requestStorefrontClient<{ id: string }[]>(
        '/api/storefront/v1/wishlist/products',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ productIds: [removed.id] }),
        },
      );
      if (wishlistStore.getSnapshot().ownerGeneration !== owner) return false;
      if (!eligible.some((product) => product.id === removed.id)) {
        setRemoval((current) => (current?.item.id === removed.id ? null : current));
        return false;
      }
      if (addItem(removed, removed.preferredVariantId)) {
        setRemoval((current) => (current?.item.id === removed.id ? null : current));
        return true;
      }
      return false;
    } catch {
      if (wishlistStore.getSnapshot().ownerGeneration === owner) {
        throw new Error("Couldn't restore that item just now.");
      }
      return false;
    }
  };
  const categoryCounts = useMemo(() => {
    const counts: Record<WishlistCategory, number> = {
      all: items.length,
      jewelry: 0,
      hair: 0,
      bags: 0,
      wraps: 0,
    };
    for (const item of items) if (item.category in counts) counts[item.category]++;
    return counts;
  }, [items]);
  const filteredItems = useMemo(
    () =>
      activeCategory === 'all' ? items : items.filter((item) => item.category === activeCategory),
    [items, activeCategory],
  );
  const totalPrice = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.price), 0),
    [items],
  );
  const deliveryProgress = Math.min(100, Math.round((totalPrice / FREE_DELIVERY_THRESHOLD) * 100));

  return {
    activeCategory,
    addItem,
    amountNeededForFreeDelivery: Math.max(0, FREE_DELIVERY_THRESHOLD - totalPrice),
    categoryCounts,
    clearToast,
    clearWishlist,
    deliveryProgress,
    filteredItems,
    isInWishlist: (id: string) => wishlistStore.membership(id) === true,
    membership: wishlistStore.membership,
    items,
    recentlyRemoved,
    removeItem,
    setActiveCategory,
    showToast,
    toastMessage,
    toggleWishlist,
    totalPrice,
    undoRemove,
    updatePreferredVariant: wishlistStore.updatePreferredVariant,
    mode: wishlist.mode,
    sync: wishlist.sync,
    count: wishlist.count,
    nextCursor: wishlist.nextCursor,
    loadingMore: wishlist.loadingMore,
    ownerGeneration: wishlist.ownerGeneration,
    listVersion: wishlist.listVersion,
    ownerPartition: wishlist.ownerPartition,
    loadMore: wishlistStore.loadMore,
    syncMessage: wishlist.message,
    pendingIds: wishlist.pendingIds,
    retrySync: wishlistStore.retry,
    mergeReviewed: wishlist.mergeReviewed,
    mergeConflict: wishlist.mergeConflict,
    reviewMergeConflict: wishlistStore.reviewMergeConflict,
    confirmMergeAfterReview: wishlistStore.confirmMergeAfterReview,
  };
}
