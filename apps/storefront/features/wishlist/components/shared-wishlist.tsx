'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ProductCard } from '@/components/commerce/product-card';
import { Container } from '@/components/layout/container';
import { StatePageCard } from '@/components/layout/state-page-card';
import { Button } from '@/components/ui/button';
import { HeartIcon, RefreshCwIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import {
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
  formatPieceCount,
} from '@/features/catalog/components/listing-layout';
import { requestStorefrontClient } from '@/lib/api/client/http';
import { publicMediaPath } from '@/lib/media/url';
import { emitWishlistObservation } from '@/lib/analytics/wishlist-telemetry';
import type { WishlistPublicShareDto, WishlistSharedProductDto } from '@maevelle/contracts';
import { useWishlist } from '../use-wishlist';
import { wishlistStore } from '../wishlist-store';
import { recipientNoPendingFeedback } from '../recipient-save-feedback';

type Product = WishlistSharedProductDto;

const subscribeToFragment = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const readFragment = () => window.location.hash.slice(1);
const serverFragment = () => '';

export function SharedWishlist() {
  const token = useSyncExternalStore(subscribeToFragment, readFragment, serverFragment);
  // A new capability owns a new UI lifecycle, including pending recipient feedback.
  return <SharedWishlistCollection key={token} token={token} />;
}

function SharedWishlistCollection({ token }: { readonly token: string }) {
  const [products, setProducts] = useState<readonly Product[] | null>(null);
  const [unavailableCount, setUnavailableCount] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [savingAll, setSavingAll] = useState(false);
  const [savingOne, setSavingOne] = useState<{ id: string; title: string; owner: number } | null>(
    null,
  );
  const [state, setState] = useState<'loading' | 'unavailable' | 'error' | 'ready'>('loading');
  const [message, setMessage] = useState('');
  const { addItem, isInWishlist, ownerGeneration, mode, sync, pendingIds } = useWishlist();

  useEffect(() => {
    if (!savingOne) return;
    if (savingOne.owner !== ownerGeneration) {
      setSavingOne(null);
      return;
    }
    if (sync === 'error' || sync === 'conflicted') {
      setMessage(
        `Account save for “${savingOne.title}” needs review. Open your wishlist and retry.`,
      );
      setSavingOne(null);
      return;
    }
    if (pendingIds.includes(savingOne.id)) return;
    setMessage(
      isInWishlist(savingOne.id)
        ? `Saved “${savingOne.title}” to your account.`
        : `Could not save “${savingOne.title}”. Review your wishlist and retry.`,
    );
    setSavingOne(null);
  }, [savingOne, ownerGeneration, pendingIds, isInWishlist, sync]);

  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setState('unavailable');
      return;
    }
    const controller = new AbortController();
    (async () => {
      try {
        const share = await requestStorefrontClient<WishlistPublicShareDto>(
          '/api/storefront/v1/wishlist/shares/open',
          {
            method: 'POST',
            signal: controller.signal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token }),
          },
        );
        if (controller.signal.aborted) return;
        setProducts(share.products);
        setUnavailableCount(share.unavailableCount);
        setState('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        setState(
          error instanceof Error && 'status' in error && error.status === 404
            ? 'unavailable'
            : 'error',
        );
      }
    })();
    return () => controller.abort();
  }, [retryKey, token]);

  useEffect(() => {
    if (state !== 'ready' || (mode !== 'guest' && mode !== 'account')) return;
    void emitWishlistObservation({
      name: 'WISHLIST_RECIPIENT_VIEWED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
  }, [state, mode]);

  function save(product: Product) {
    void emitWishlistObservation({
      name: 'WISHLIST_SAVE_ONE_INITIATED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
    const saved = addItem(
      {
        id: product.id,
        handle: product.handle,
        title: product.title,
        subtitle: product.description ?? '',
        category: 'all',
        categoryLabel: 'Saved product',
        price: product.price ?? '0',
        imageUrl: product.primaryMediaAssetId
          ? publicMediaPath(product.primaryMediaAssetId, 'card')
          : '',
        alt: product.title,
        inStock: product.available,
      },
      product.preferredVariantId,
    );
    if (saved) {
      if (mode === 'account')
        setSavingOne({ id: product.id, title: product.title, owner: ownerGeneration });
      setMessage(
        mode === 'account'
          ? `Saving “${product.title}” to your account…`
          : `Saved “${product.title}” in this browser.`,
      );
    } else setMessage(`Could not save “${product.title}”. Try again.`);
  }

  async function saveAll() {
    if (savingAll) return;
    void emitWishlistObservation({
      name: 'WISHLIST_SAVE_ALL_INITIATED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
    const startingOwner = ownerGeneration;
    setSavingAll(true);
    let queued = 0;
    let existing = 0;
    let failed = 0;
    for (const product of products ?? []) {
      if (startingOwner !== wishlistStore.getSnapshot().ownerGeneration) break;
      if (isInWishlist(product.id)) {
        existing++;
        continue;
      }
      const saved = addItem(
        {
          id: product.id,
          handle: product.handle,
          title: product.title,
          subtitle: product.description ?? '',
          category: 'all',
          categoryLabel: 'Saved product',
          price: product.price ?? '0',
          imageUrl: product.primaryMediaAssetId
            ? publicMediaPath(product.primaryMediaAssetId, 'card')
            : '',
          alt: product.title,
          inStock: product.available,
        },
        product.preferredVariantId,
      );
      if (saved) queued++;
      else failed++;
      // The account controller serializes writes. Yield so large collections do not block interaction.
      if (queued % 10 === 0) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    if (startingOwner === wishlistStore.getSnapshot().ownerGeneration) {
      if (mode === 'account' && queued) {
        setMessage(
          `${queued} submitted for account saving, ${existing} already saved, ${failed} could not be submitted. Waiting for confirmation…`,
        );
        await new Promise<void>((resolve) => {
          let finished = false;
          let timer = 0;
          let stop = () => {};
          const finish = () => {
            if (finished) return;
            finished = true;
            window.clearTimeout(timer);
            stop();
            resolve();
          };
          const check = () => {
            const snapshot = wishlistStore.getSnapshot();
            if (
              snapshot.ownerGeneration !== startingOwner ||
              snapshot.pendingIds.length === 0 ||
              snapshot.sync === 'conflicted' ||
              snapshot.sync === 'error'
            )
              finish();
          };
          stop = wishlistStore.subscribe(check);
          if (finished) stop();
          else timer = window.setTimeout(finish, 30_000);
          check();
        });
        if (startingOwner === wishlistStore.getSnapshot().ownerGeneration) {
          const snapshot = wishlistStore.getSnapshot();
          const confirmed = (products ?? []).filter(
            (product) => wishlistStore.membership(product.id) === true,
          ).length;
          setMessage(
            snapshot.pendingIds.length ||
              snapshot.sync === 'conflicted' ||
              snapshot.sync === 'error'
              ? `${confirmed} currently saved, ${failed} could not be submitted. Some account saves are still unresolved; use Wishlist Retry after reviewing the current list.`
              : `${confirmed} saved to your account, ${failed} could not be submitted.`,
          );
        }
      } else
        setMessage(
          recipientNoPendingFeedback(
            mode === 'account' ? 'account' : 'guest',
            queued,
            existing,
            failed,
          ),
        );
    }
    setSavingAll(false);
  }

  return (
    <main className="min-h-[60vh] bg-surface">
      {state === 'loading' ? (
        <StatePageCard
          as="div"
          description="Opening this shared collection…"
          icon={<Spinner label="Loading shared collection" size="md" />}
          title="Loading collection"
          tone="neutral"
        />
      ) : state === 'unavailable' ? (
        <StatePageCard
          actions={
            <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
              Explore all pieces
            </Link>
          }
          as="div"
          description="This shared link may have expired, been revoked, or is no longer valid."
          eyebrow="Shared edit"
          icon={<HeartIcon size={24} />}
          title="This wishlist is no longer available"
          tone="brand"
        />
      ) : state === 'error' ? (
        <StatePageCard
          actions={
            <Button
              className="rounded-full px-6"
              onClick={() => {
                setState('loading');
                setRetryKey((value) => value + 1);
              }}
              variant="primary"
            >
              Try again
            </Button>
          }
          as="div"
          description="We could not load this shared collection right now. Please try again."
          icon={<RefreshCwIcon size={24} />}
          title="Could not load collection"
          tone="warning"
        />
      ) : (
        <Container className="py-8 md:py-10">
          <header className="mb-7 flex flex-col gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                Shared edit
              </p>
              <h1 className="font-serif text-[1.875rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.25rem]">
                A Collection of Favorites
              </h1>
              <p className="text-body-md text-on-surface-variant">
                Someone shared these Maevelle finds with you.
                {products ? (
                  <>
                    {' '}
                    <span className="tabular-nums font-medium">
                      {formatPieceCount(products.length)}
                    </span>
                    {unavailableCount ? ` · ${unavailableCount} no longer shown` : ''}
                  </>
                ) : null}
              </p>
            </div>
            {products?.length ? (
              <Button
                className="shrink-0 rounded-full px-6"
                disabled={savingAll || mode === 'resolving' || mode === 'expired'}
                onClick={() => void saveAll()}
              >
                <HeartIcon aria-hidden="true" size={16} />
                <span>Save all to wishlist</span>
              </Button>
            ) : null}
          </header>

          {!products?.length ? (
            <section className="mx-auto my-8 flex max-w-lg flex-col items-center space-y-4 rounded-3xl bg-surface-container-low/80 px-6 py-12 text-center">
              <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
                No pieces available right now
              </h2>
              <p className="text-body-md text-on-surface-variant">
                This link is valid, but its saved products are no longer in the public catalog.
              </p>
              <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
                Explore all pieces
              </Link>
            </section>
          ) : (
            <>
              {mode === 'account' && (sync === 'pending' || pendingIds.length) ? (
                <p className="mb-3 text-body-sm text-on-surface-variant" role="status">
                  Your account saves are still syncing.
                </p>
              ) : null}
              {message ? (
                <p
                  aria-live="polite"
                  className="mb-5 rounded-2xl bg-surface-container-low px-4 py-3 text-body-sm text-on-surface"
                >
                  {message}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-6 min-[390px]:gap-x-3 sm:gap-x-5 md:grid-cols-3 lg:gap-x-6 lg:gap-y-8 xl:grid-cols-4">
                {products.map((product) => {
                  const alreadySaved = isInWishlist(product.id);
                  return (
                    <div
                      className="flex min-w-0 flex-col justify-between gap-2.5"
                      key={product.id}
                      onClickCapture={() => {
                        void emitWishlistObservation({
                          name: 'WISHLIST_PRODUCT_OPENED',
                          mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
                        });
                      }}
                    >
                      <ProductCard
                        badge={product.available ? undefined : 'Out of stock'}
                        badgeType="neutral"
                        href={`/products/${product.handle}`}
                        id={product.id}
                        imageUrl={
                          product.primaryMediaAssetId
                            ? publicMediaPath(product.primaryMediaAssetId, 'card')
                            : ''
                        }
                        price={product.price}
                        showWishlist={false}
                        title={product.title}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                          className="rounded-full px-4"
                          disabled={alreadySaved}
                          onClick={() => save(product)}
                          size="sm"
                          variant={alreadySaved ? 'tonal' : 'outline'}
                        >
                          {alreadySaved ? 'Saved' : 'Save piece'}
                        </Button>
                        <Link
                          className={catalogQuietLinkStyle}
                          href={`/products/${product.handle}`}
                          prefetch={false}
                        >
                          {product.available ? 'View' : 'Details'}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Container>
      )}
    </main>
  );
}
