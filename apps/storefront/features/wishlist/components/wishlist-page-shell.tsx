'use client';

import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  bounceControl,
  captureSourceRect,
  flyDotToTarget,
  notifyBagAdded,
} from '@/components/commerce/fly-to-target';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { Container } from '@/components/layout/container';
import { StatePageCard } from '@/components/layout/state-page-card';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { LockIcon } from '@/components/ui/icons';
import { WishlistQueryProvider } from '../wishlist-query-provider';
import { useWishlistCatalog } from '../use-wishlist-catalog';
import { useWishlist } from '@/features/wishlist/use-wishlist';
import { emitWishlistObservation } from '@/lib/analytics/wishlist-telemetry';
import { publicMediaPath } from '@/lib/media/url';
import { readCurrentViewState, saveCurrentViewState } from '@/lib/navigation/scroll-memory';
import { WishlistDesktopView } from './wishlist-desktop-view';
import { WishlistLoading } from './wishlist-loading';
import { WishlistMobileView } from './wishlist-mobile-view';
import { cartStore } from '@/features/cart/browser-runtime';
import { cartIssue } from '@/features/cart/errors';
import { wishlistStore } from '../wishlist-store';
import { WishlistBagDialog, type WishlistBagSelection } from './wishlist-bag-dialog';
import { WishlistBagFeedback } from './wishlist-bag-feedback';
import { WishlistSharingPanel } from './wishlist-sharing-panel';
import type {
  WishlistDisplayItem,
  WishlistSort,
  WishlistViewProps,
} from './wishlist-view-model';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface WishlistPageShellProps {
  className?: string;
  mode?: 'auto' | 'mobile' | 'desktop';
  inDrawer?: boolean;
  initialSharingOpen?: boolean;
  onNavigate?: () => void;
}

export function WishlistPageShell(props: WishlistPageShellProps) {
  return (
    <WishlistQueryProvider>
      <WishlistPageContent {...props} />
    </WishlistQueryProvider>
  );
}

function WishlistPageContent({
  className,
  mode: viewMode = 'auto',
  inDrawer = false,
  initialSharingOpen = false,
  onNavigate,
}: WishlistPageShellProps) {
  const {
    items,
    count,
    nextCursor,
    loadingMore,
    loadMore,
    removeItem,
    recentlyRemoved,
    undoRemove,
    toastMessage,
    clearToast,
    mode,
    sync,
    syncMessage,
    retrySync,
    pendingIds,
    mergeReviewed,
    mergeConflict,
    reviewMergeConflict,
    confirmMergeAfterReview,
    ownerGeneration,
    ownerPartition,
    listVersion,
  } = useWishlist();
  const { catalog, loadingCatalog, loadError, retryCatalog } = useWishlistCatalog(
    mode === 'guest' || mode === 'account' ? items.map((item) => item.id) : [],
    ownerGeneration,
  );
  const sharingRef = useRef<HTMLDivElement>(null);
  const previousOwnerGeneration = useRef(ownerGeneration);
  const [sort, setSort] = useState<WishlistSort>('recent');
  const [activeCategory, setActiveCategory] = useState('all');
  const [sharingOpen, setSharingOpen] = useState(initialSharingOpen);
  const restoredViewStateRef = useRef(false);

  // Restore guest wishlist filter & sort before paint when returning via Back/Forward.
  useIsomorphicLayoutEffect(() => {
    if (inDrawer || restoredViewStateRef.current) return;
    restoredViewStateRef.current = true;
    const saved = readCurrentViewState<{
      wishlistSort?: WishlistSort;
      wishlistCategory?: string;
    }>();
    if (
      saved?.wishlistSort === 'recent' ||
      saved?.wishlistSort === 'oldest' ||
      saved?.wishlistSort === 'price-asc' ||
      saved?.wishlistSort === 'price-desc'
    ) {
      setSort(saved.wishlistSort);
    }
    if (typeof saved?.wishlistCategory === 'string' && saved.wishlistCategory.length > 0) {
      setActiveCategory(saved.wishlistCategory);
    }
  }, [inDrawer]);

  const handleSortChange = (nextSort: WishlistSort) => {
    setSort(nextSort);
    if (!inDrawer) saveCurrentViewState({ wishlistSort: nextSort });
  };

  const handleCategoryChange = (nextCategory: string) => {
    setActiveCategory(nextCategory);
    if (!inDrawer) saveCurrentViewState({ wishlistCategory: nextCategory });
  };
  const feedbackId = useId();
  const focusBagFeedback = useRef(false);
  const bagOriginRect = useRef<DOMRect | null>(null);
  const [selection, setSelection] = useState<WishlistBagSelection | null>(null);
  const [bagFeedback, setBagFeedback] = useState<{
    generation: number;
    message: string | null;
  } | null>(null);
  const activeSelection = selection?.source.generation === ownerGeneration ? selection : null;
  const feedback = bagFeedback?.generation === ownerGeneration ? bagFeedback : null;

  function chooseForBag(
    item: WishlistDisplayItem,
    action: WishlistBagSelection['action'],
    sourceEl?: HTMLElement | null,
  ) {
    focusBagFeedback.current = false;
    bagOriginRect.current = captureSourceRect(sourceEl);
    setBagFeedback(null);
    setSelection({
      item,
      action,
      source: { generation: ownerGeneration, partition: ownerPartition, version: listVersion },
      bag: cartStore.getSnapshot().confirmed,
    });
  }

  async function submitBagSelection(variantId: string, quantity: string) {
    if (!activeSelection) return;
    const { source, item, bag, action } = activeSelection;
    focusBagFeedback.current = true;
    const latest = wishlistStore.getSnapshot();
    if (latest.ownerGeneration !== source.generation || latest.ownerPartition !== source.partition)
      return;
    if (
      latest.sync !== 'synced' ||
      latest.listVersion !== source.version ||
      !latest.items.some(
        (entry) =>
          entry.id === item.entry.id &&
          entry.savedAt === item.entry.savedAt &&
          entry.preferredVariantId === item.entry.preferredVariantId,
      )
    ) {
      setBagFeedback({
        generation: source.generation,
        message: 'Your wishlist just updated. Please check your saved items and try again.',
      });
      return;
    }
    setBagFeedback({ generation: source.generation, message: null });
    try {
      if (source.partition)
        await cartStore.transferWishlistItem(
          {
            action,
            productId: item.entry.id,
            variantId,
            quantity,
            wishlistVersion: source.version,
          },
          source.partition,
          bag ?? undefined,
        );
      else if (latest.mode === 'guest')
        await cartStore.addGuestSavedItem(variantId, quantity, bag ?? undefined);
      else return;
      const imageUrl = item.product?.primaryMediaAssetId
        ? publicMediaPath(item.product.primaryMediaAssetId, 'thumbnail')
        : (item.product?.imageUrl ?? item.entry.imageUrl);
      const qty = Number(quantity) || 1;
      const flew = flyDotToTarget('bag', bagOriginRect.current, {
        delta: qty,
        imageUrl,
      });
      if (!flew) notifyBagAdded(qty);
    } catch (error) {
      if (
        wishlistStore.getSnapshot().ownerGeneration === source.generation &&
        !cartStore.getSnapshot().issue
      )
        setBagFeedback({
          generation: source.generation,
          message: cartIssue(error, Date.now()).message,
        });
    }
  }

  useEffect(() => {
    if (!toastMessage) return;
    const removedEntry = recentlyRemoved;
    const isRemoval = Boolean(removedEntry && toastMessage.startsWith('Removed '));
    const presentUndoToast = () => {
      if (!removedEntry) return;
      const runUndo = async () => {
        try {
          const restored = await undoRemove(removedEntry);
          if (!restored && wishlistStore.getSnapshot().ownerGeneration === removedEntry.ownerGeneration) {
            showStorefrontToast({
              message: 'This piece is no longer available.',
              icon: 'alert',
              tone: 'danger',
              durationMs: ACTION_TOAST_DURATION_MS,
            });
          }
        } catch {
          showStorefrontToast({
            message: `Couldn't restore “${removedEntry.item.title}”.`,
            icon: 'alert',
            tone: 'danger',
            durationMs: ACTION_TOAST_DURATION_MS,
            action: {
              label: 'Retry',
              ariaLabel: `Retry restoring ${removedEntry.item.title}`,
              onClick: runUndo,
            },
          });
        }
      };
      showStorefrontToast({
        message: toastMessage,
        icon: 'heart-outline',
        durationMs: ACTION_TOAST_DURATION_MS,
        action: {
          label: 'Undo',
          ariaLabel: `Undo removing ${removedEntry.item.title}`,
          onClick: runUndo,
        },
      });
    };

    if (isRemoval) {
      presentUndoToast();
    } else {
      showStorefrontToast({
        message: toastMessage,
        icon: 'heart',
      });
    }
    clearToast();
  }, [clearToast, recentlyRemoved, toastMessage, undoRemove]);

  useEffect(() => {
    if (previousOwnerGeneration.current === ownerGeneration) return;
    previousOwnerGeneration.current = ownerGeneration;
    setSharingOpen(false);
  }, [ownerGeneration]);

  useEffect(() => {
    if (mode !== 'guest' && mode !== 'account') return;
    void emitWishlistObservation({
      name: 'WISHLIST_PAGE_VIEWED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
  }, [mode]);

  const categories = useMemo(
    () =>
      mode === 'guest'
        ? [
            ...new Set(
              items
                .map((item) => catalog?.get(item.id)?.categoryName)
                .filter((value): value is string => Boolean(value)),
            ),
          ].sort()
        : [],
    [items, catalog, mode],
  );
  const displayItems = useMemo(() => {
    const mapped: WishlistDisplayItem[] = items.map((entry) => ({
      entry,
      product: catalog?.get(entry.id) ?? null,
    }));
    const filtered =
      mode === 'guest' && activeCategory !== 'all'
        ? mapped.filter(({ product }) => product?.categoryName === activeCategory)
        : mapped;
    if (mode === 'guest' && sort === 'oldest') filtered.reverse();
    if (mode === 'guest' && (sort === 'price-asc' || sort === 'price-desc'))
      filtered.sort((a, b) => {
        const aPrice = a.product?.price;
        const bPrice = b.product?.price;
        if (aPrice == null) return bPrice == null ? 0 : 1;
        if (bPrice == null) return -1;
        return (
          (sort === 'price-asc'
            ? Number(aPrice) - Number(bPrice)
            : Number(bPrice) - Number(aPrice)) ||
          (b.entry.savedAt ?? '').localeCompare(a.entry.savedAt ?? '')
        );
      });
    return filtered;
  }, [items, catalog, mode, activeCategory, sort]);
  const viewProps: WishlistViewProps = {
    count,
    items: displayItems,
    totalVisible: items.length,
    availableVisible: items.filter((item) => catalog?.get(item.id)?.available).length,
    mode: mode === 'account' ? 'account' : 'guest',
    sort,
    onSortChange: handleSortChange,
    categories,
    activeCategory,
    onCategoryChange: handleCategoryChange,
    onRemove: ({ entry, product }) =>
      removeItem(
        entry.id,
        product
          ? {
              ...entry,
              title: product.title,
              handle: product.handle,
              price: product.price ?? '0',
              inStock: product.available,
            }
          : entry,
      ),
    bagActions: inDrawer
      ? undefined
      : (item) =>
          item.product?.available && (
            <div className="flex flex-wrap gap-2">
              {mode === 'account' && ownerPartition ? (
                <>
                  <Button
                    className="rounded-full px-4"
                    size="sm"
                    variant="primary"
                    aria-label={`Move ${item.product.title} to bag`}
                    disabled={sync !== 'synced' || pendingIds.includes(item.entry.id)}
                    onClick={(event) => {
                      bounceControl(event.currentTarget);
                      event.currentTarget.focus();
                      chooseForBag(item, 'MOVE', event.currentTarget);
                    }}
                  >
                    Move to bag
                  </Button>
                  <Button
                    className="rounded-full px-3.5"
                    size="sm"
                    variant="tonal"
                    aria-label={`Add ${item.product.title} to bag`}
                    disabled={sync !== 'synced' || pendingIds.includes(item.entry.id)}
                    onClick={(event) => {
                      bounceControl(event.currentTarget);
                      event.currentTarget.focus();
                      chooseForBag(item, 'ADD', event.currentTarget);
                    }}
                  >
                    Add
                  </Button>
                </>
              ) : (
                <Button
                  className="rounded-full px-4"
                  size="sm"
                  variant="primary"
                  aria-label={`Add ${item.product.title} to bag`}
                  disabled={sync !== 'synced' || pendingIds.includes(item.entry.id)}
                  onClick={(event) => {
                    bounceControl(event.currentTarget);
                    event.currentTarget.focus();
                    chooseForBag(item, 'ADD', event.currentTarget);
                  }}
                >
                  Add to bag
                </Button>
              )}
            </div>
          ),
    pendingIds,
    nextCursor,
    loadingMore,
    onLoadMore: () => void loadMore(),
    onShare: () => {
      setSharingOpen(true);
      if (!inDrawer && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    showSharing: true,
    validatingCatalog: loadingCatalog,
    onNavigate,
  };
  const showSeededWhileLoading = loadingCatalog && items.length > 0 && !loadError;
  return (
    <div
      className={cx(
        'relative w-full',
        inDrawer ? 'bg-surface-container-lowest' : 'min-h-[60vh] bg-surface',
        className,
      )}
    >
      <TopProgressActivity
        active={loadingCatalog}
        activeLabel="Checking latest prices and availability…"
        doneLabel="Wishlist updated."
      />
      {!inDrawer && (
        <WishlistBagFeedback
          id={feedbackId}
          engaged={Boolean(feedback)}
          message={feedback?.message ?? null}
          onNavigate={onNavigate}
        />
      )}
      {activeSelection && (
        <WishlistBagDialog
          selection={activeSelection}
          disabled={sync !== 'synced' || listVersion !== activeSelection.source.version}
          onClose={() => {
            if (wishlistStore.getSnapshot().ownerGeneration !== activeSelection.source.generation)
              return;
            setSelection((current) => (current === activeSelection ? null : current));
            if (focusBagFeedback.current) {
              focusBagFeedback.current = false;
              requestAnimationFrame(() => document.getElementById(feedbackId)?.focus());
            }
          }}
          onSubmit={submitBagSelection}
          fallbackFocusId={feedbackId}
        />
      )}
      {syncMessage ? (
        <div className={inDrawer ? 'px-4 pt-3 sm:px-6' : ''}>
          {inDrawer ? (
            <div
              className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-container-low p-3.5 text-body-sm text-on-surface"
              role={sync === 'error' || sync === 'conflicted' ? 'alert' : 'status'}
            >
              <span className="flex-1">{syncMessage}</span>
              {mergeConflict ? (
                <Button
                  className="rounded-full"
                  onClick={() => void reviewMergeConflict()}
                  size="sm"
                  variant="outline"
                >
                  Review current wishlist
                </Button>
              ) : sync === 'error' || sync === 'conflicted' ? (
                <Button className="rounded-full" onClick={retrySync} size="sm" variant="outline">
                  Retry
                </Button>
              ) : null}
              {mergeReviewed ? (
                <Button
                  className="rounded-full"
                  onClick={() => void confirmMergeAfterReview()}
                  size="sm"
                  variant="outline"
                >
                  Merge guest pieces after review
                </Button>
              ) : null}
            </div>
          ) : (
            <Container className="pt-4">
              <div
                className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-container-low p-4 text-body-sm text-on-surface"
                role={sync === 'error' || sync === 'conflicted' ? 'alert' : 'status'}
              >
                <span className="flex-1">{syncMessage}</span>
                {mergeConflict ? (
                  <Button
                    className="rounded-full"
                    onClick={() => void reviewMergeConflict()}
                    size="sm"
                    variant="outline"
                  >
                    Review current wishlist
                  </Button>
                ) : sync === 'error' || sync === 'conflicted' ? (
                  <Button className="rounded-full" onClick={retrySync} size="sm" variant="outline">
                    Retry
                  </Button>
                ) : null}
                {mergeReviewed ? (
                  <Button
                    className="rounded-full"
                    onClick={() => void confirmMergeAfterReview()}
                    size="sm"
                    variant="outline"
                  >
                    Merge guest pieces after review
                  </Button>
                ) : null}
              </div>
            </Container>
          )}
        </div>
      ) : null}
      {mode === 'resolving' ? (
        <WishlistLoading inDrawer={inDrawer} label="Loading your wishlist" />
      ) : mode === 'expired' ? (
        inDrawer ? (
          <section className="flex flex-col items-center space-y-3 px-4 py-8 text-center sm:px-6">
            <span
              aria-hidden="true"
              className="flex size-12 items-center justify-center rounded-full bg-surface-container-low text-primary"
            >
              <LockIcon size={22} />
            </span>
            <div className="space-y-1">
              <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                Private account
              </p>
              <h3 className="font-serif text-headline-md font-semibold text-on-surface">
                Your account Wishlist is private
              </h3>
              <p className="mx-auto max-w-xs text-body-sm text-on-surface-variant">
                Sign in again to view and manage your saved pieces.
              </p>
            </div>
            <Link
              className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href="/account"
              onClick={() => onNavigate?.()}
            >
              Sign in
            </Link>
          </section>
        ) : (
          <StatePageCard
            actions={
              <Link
                className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href="/account"
                onClick={() => onNavigate?.()}
              >
                Sign in
              </Link>
            }
            as="div"
            description="Sign in again to view and manage your saved pieces."
            eyebrow="Private account"
            icon={<LockIcon size={24} />}
            title="Your account Wishlist is private"
            tone="brand"
          />
        )
      ) : (
        <>
          {loadError ? (
            inDrawer ? (
              <div className="px-4 pt-3 sm:px-6">
                <div
                  className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-subtle p-3.5 text-body-sm text-warning-foreground"
                  role="alert"
                >
                  <span className="flex-1">Current product details could not be loaded.</span>
                  <Button className="rounded-full" onClick={retryCatalog} size="sm" variant="outline">
                    Retry
                  </Button>
                </div>
              </div>
            ) : (
              <Container className="pt-4">
                <div
                  className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-subtle p-4 text-body-sm text-warning-foreground"
                  role="alert"
                >
                  <span className="flex-1">Current product details could not be loaded.</span>
                  <Button className="rounded-full" onClick={retryCatalog} size="sm" variant="outline">
                    Retry
                  </Button>
                </div>
              </Container>
            )
          ) : null}
          {loadingCatalog && !showSeededWhileLoading ? (
            <WishlistLoading inDrawer={inDrawer} label="Loading current product details" />
          ) : null}
          {(!loadingCatalog || showSeededWhileLoading) && !loadError && !sharingOpen ? (
            <>
              <div
                className={
                  viewMode === 'mobile' ? '' : viewMode === 'desktop' ? 'hidden' : 'lg:hidden'
                }
              >
                <WishlistMobileView {...viewProps} inDrawer={inDrawer} />
              </div>
              <div
                className={
                  viewMode === 'desktop' ? '' : viewMode === 'mobile' ? 'hidden' : 'hidden lg:block'
                }
              >
                <WishlistDesktopView {...viewProps} />
              </div>
            </>
          ) : null}
          {sharingOpen && (mode === 'guest' || mode === 'account') ? (
            <div ref={sharingRef}>
              <WishlistSharingPanel
                items={items
                  .filter((item) => catalog?.has(item.id))
                  .map((item) => {
                    const product = catalog?.get(item.id);
                    return {
                      ...item,
                      title: product?.title ?? item.title,
                      imageAssetId: product?.primaryMediaAssetId ?? null,
                      previewImageUrl: product?.imageUrl ?? item.imageUrl ?? null,
                      previewPrice: product?.price ?? null,
                    };
                  })}
                key={`${mode}:${ownerPartition ?? ownerGeneration}`}
                mode={mode}
                ownerPartition={ownerPartition}
                nextCursor={nextCursor}
                loadingMore={loadingMore}
                onLoadMore={() => void loadMore()}
                onBack={() => setSharingOpen(false)}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
