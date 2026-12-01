'use client';

import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { WishlistShareMetadataDto, WishlistSharePageDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { requestStorefrontClient, StorefrontClientApiError } from '@/lib/api/client/http';
import { StorefrontQueryProvider } from '@/lib/query/provider';
import { wishlistStore } from '../wishlist-store';
import { copyPublicLink, nativeShare, shareError, shareUrl } from '../share-client';

const BASE = '/api/storefront/v1/wishlist/account-shares';
type LinkResult = { viewToken: string };

function scopeLost(error: unknown) {
  return (
    error instanceof StorefrontClientApiError &&
    (error.status === 401 || error.status === 403 || error.code === 'SHOPPER_SCOPE_CHANGED')
  );
}
export function AccountShareHistory({ owner, revision = 0 }: { owner: string; revision?: number }) {
  return (
    <StorefrontQueryProvider key={String(revision) + ':' + owner}>
      <AccountSharePages
        owner={owner}
        onCheckSession={() => void wishlistStore.revalidateSession(true)}
      />
    </StorefrontQueryProvider>
  );
}

function AccountSharePages({ owner, onCheckSession }: { owner: string; onCheckSession(): void }) {
  const client = useQueryClient();
  const queryKey = ['storefront', 'private', owner, 'wishlist', 'share-history'] as const;
  const [accessLost, setAccessLost] = useState(false);
  const partition = { 'x-shopper-partition': owner };
  const history = useInfiniteQuery({
    queryKey,
    enabled: !accessLost,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: '20' });
      if (pageParam) params.set('cursor', pageParam);
      const page = await requestStorefrontClient<WishlistSharePageDto & { partition?: string }>(
        BASE + '?' + params,
        {
          headers: partition,
          signal,
          cache: 'no-store',
        },
      );
      if (page.partition !== owner)
        throw new StorefrontClientApiError(
          409,
          'SHOPPER_SCOPE_CHANGED',
          'Your account session changed.',
        );
      return page;
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 15_000,
    gcTime: 0,
    refetchOnReconnect: false,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<{ id: string; action: 'revoke' | 'rotate' } | null>(null);
  const [expiry, setExpiry] = useState<Record<string, number>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const epoch = useRef(0);
  const expiryIntent = useRef(new Map<string, string>());
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );

  const blocked = accessLost || scopeLost(history.error);
  useEffect(() => {
    if (!blocked) return;
    setAccessLost(true);
    epoch.current++;
    setLinks({});
    setConfirm(null);
    client.removeQueries({
      queryKey: ['storefront', 'private', owner, 'wishlist', 'share-history'],
      exact: true,
    });
  }, [blocked, client, owner]);

  const items = blocked
    ? []
    : Array.from(
        new Map(
          history.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item])),
        ).values(),
      );

  const reload = () => client.resetQueries({ queryKey, exact: true });

  async function act(
    item: WishlistShareMetadataDto,
    action: 'link' | 'expiry' | 'revoke' | 'rotate',
  ) {
    const current = epoch.current;
    setBusy(item.id);
    setMessage('');
    try {
      const path = `${BASE}/${item.id}`;
      if (action === 'link') {
        const result = await requestStorefrontClient<LinkResult>(`${path}/link`, {
          method: 'POST',
          headers: { ...partition, 'content-type': 'application/json' },
          body: '{}',
        });
        if (current === epoch.current) setLinks((old) => ({ ...old, [item.id]: result.viewToken }));
      } else if (action === 'rotate') {
        try {
          const result = await requestStorefrontClient<LinkResult>(`${path}/rotate-link`, {
            method: 'POST',
            headers: { ...partition, 'content-type': 'application/json' },
            body: JSON.stringify({ expectedVersion: item.version }),
          });
          if (current === epoch.current)
            setLinks((old) => ({ ...old, [item.id]: result.viewToken }));
        } catch (error) {
          if (scopeLost(error)) throw error;
          // A lost response may mean rotation succeeded. Reconcile before offering another attempt.
          if (current === epoch.current) {
            await reload();
            try {
              const recovered = await requestStorefrontClient<LinkResult>(`${path}/link`, {
                method: 'POST',
                headers: { ...partition, 'content-type': 'application/json' },
                body: '{}',
              });
              if (current === epoch.current) {
                setLinks((old) => ({ ...old, [item.id]: recovered.viewToken }));
                setMessage('Current link recovered. Earlier links may have stopped working.');
              }
            } catch (recoveryError) {
              if (scopeLost(recoveryError)) throw recoveryError;
              if (current === epoch.current)
                setMessage(
                  `The result could not be confirmed. Review this link before rotating again. ${shareError(error)}`,
                );
            }
          }
          return;
        }
      } else if (action === 'expiry') {
        const days = expiry[item.id] ?? 30;
        const expiresAt =
          expiryIntent.current.get(item.id) ??
          new Date(Date.now() + days * 86_400_000).toISOString();
        expiryIntent.current.set(item.id, expiresAt);
        await requestStorefrontClient(`${path}`, {
          method: 'PATCH',
          headers: { ...partition, 'content-type': 'application/json' },
          body: JSON.stringify({ expiresAt }),
        });
        expiryIntent.current.delete(item.id);
      } else
        await requestStorefrontClient(path, {
          method: 'DELETE',
          headers: { ...partition, 'content-type': 'application/json' },
          body: '{}',
        });
      if (current !== epoch.current) return;
      if (action === 'revoke')
        setLinks((old) => {
          const next = { ...old };
          delete next[item.id];
          return next;
        });
      setConfirm(null);
      setMessage(
        action === 'link'
          ? 'Link ready to copy.'
          : action === 'rotate'
            ? 'New link ready. The previous link has stopped working.'
            : action === 'expiry'
              ? 'Expiration updated.'
              : 'Link revoked.',
      );
      if (action !== 'link') await reload();
    } catch (error) {
      if (current === epoch.current && scopeLost(error)) {
        setAccessLost(true);
        return;
      }
      if (current === epoch.current)
        setMessage(
          action === 'link' && error instanceof StorefrontClientApiError && error.status === 409
            ? 'This older link cannot be recovered. You can explicitly replace it, but earlier copies will stop working.'
            : shareError(error),
        );
    } finally {
      if (current === epoch.current) setBusy(null);
    }
  }
  if (blocked)
    return (
      <div className="mt-4 space-y-2">
        <p role="status" className="text-sm">
          Your session changed. Check your account before viewing links.
        </p>
        <Button variant="outline" onClick={onCheckSession}>
          Check account session
        </Button>
      </div>
    );

  return (
    <section
      aria-labelledby="account-share-history"
      className="mt-8 border-t border-border/50 pt-6"
    >
      <h3 className="font-serif text-xl text-on-surface" id="account-share-history">
        Your account links
      </h3>
      <p className="mt-1 text-sm text-on-surface-variant">
        These collections stay separate from later changes to your private wishlist.
      </p>
      {message ? (
        <p aria-live="polite" className="mt-3 text-sm text-on-surface">
          {message}
        </p>
      ) : null}
      {history.isPending && history.fetchStatus !== 'paused' ? (
        <p role="status" className="mt-4 text-sm">
          Loading links…
        </p>
      ) : null}
      {!items.length && history.isSuccess ? (
        <p className="mt-4 text-sm text-on-surface-variant">No account links yet.</p>
      ) : null}
      <ul className="mt-4 space-y-3">
        {items.map((item) => {
          const status = item.revoked
            ? 'Revoked'
            : item.expired || new Date(item.expiresAt).getTime() <= Date.now()
              ? 'Expired'
              : 'Active';
          const token = links[item.id];
          return (
            <li
              className="rounded-xl border border-border bg-surface-container-lowest p-4"
              key={item.id}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <p className="font-label-md text-sm font-semibold text-on-surface">
                  {item.itemCount ?? 'Shared'} pieces · {status}
                </p>
                <time
                  className="font-mono text-xs tabular-nums text-on-surface-variant"
                  dateTime={item.expiresAt}
                >
                  Expires {new Date(item.expiresAt).toLocaleString()}
                </time>
              </div>
              {item.createdAt ? (
                <p className="mt-1 text-xs text-on-surface-variant">
                  Created {new Date(item.createdAt).toLocaleDateString()}
                </p>
              ) : null}
              {status === 'Active' ? (
                <>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {token ? (
                      <>
                        <Button
                          onClick={() =>
                            void copyPublicLink(token)
                              .then(() => setMessage('Link copied.'))
                              .catch(() => setMessage('Could not copy. Try device sharing.'))
                          }
                          variant="outline"
                        >
                          Copy link
                        </Button>
                        <Button
                          onClick={() =>
                            void nativeShare(token).catch((error) => {
                              if (!(error instanceof Error && error.name === 'AbortError'))
                                setMessage(shareError(error));
                            })
                          }
                          variant="outline"
                        >
                          Device share
                        </Button>
                        <a
                          className="inline-flex min-h-9 items-center px-2 text-xs text-primary underline"
                          href={`https://wa.me/?text=${encodeURIComponent(`Here are some Maevelle favorites I thought you'd love. ${shareUrl(token)}`)}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          WhatsApp
                        </a>
                      </>
                    ) : (
                      <Button
                        disabled={busy !== null}
                        onClick={() => void act(item, 'link')}
                        variant="outline"
                      >
                        Get link
                      </Button>
                    )}
                    <Button
                      disabled={busy !== null}
                      onClick={() => setConfirm({ id: item.id, action: 'rotate' })}
                      variant="ghost"
                    >
                      Replace link
                    </Button>
                    <Button
                      disabled={busy !== null}
                      onClick={() => setConfirm({ id: item.id, action: 'revoke' })}
                      variant="danger"
                    >
                      Revoke
                    </Button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label
                      className="text-xs text-on-surface-variant"
                      htmlFor={`expiry-${item.id}`}
                    >
                      Extend by
                    </label>
                    <Select
                      className="max-w-32"
                      id={`expiry-${item.id}`}
                      onChange={(event) => {
                        expiryIntent.current.delete(item.id);
                        setExpiry((old) => ({ ...old, [item.id]: Number(event.target.value) }));
                      }}
                      value={expiry[item.id] ?? 30}
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={60}>60 days</option>
                      <option value={90}>90 days</option>
                    </Select>
                    <Button
                      disabled={busy !== null}
                      onClick={() => void act(item, 'expiry')}
                      variant="outline"
                    >
                      Update expiry
                    </Button>
                  </div>
                </>
              ) : null}
              {confirm?.id === item.id ? (
                <div className="mt-3 rounded-lg bg-surface-container-low p-3 text-sm">
                  <p>
                    {confirm.action === 'rotate'
                      ? 'Creating a new link will make the previous link stop working. Anyone using the old link will no longer be able to open this collection.'
                      : 'Revoking prevents future opens. It does not erase what others already viewed or copied, and your private wishlist stays unchanged.'}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      disabled={busy !== null}
                      onClick={() => void act(item, confirm.action)}
                      variant={confirm.action === 'revoke' ? 'danger' : 'primary'}
                    >
                      Confirm {confirm.action === 'rotate' ? 'new link' : 'revocation'}
                    </Button>
                    <Button onClick={() => setConfirm(null)} variant="ghost">
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {history.hasNextPage && !history.isFetchNextPageError ? (
        <Button
          className="mt-4"
          disabled={busy !== null || history.isFetching}
          onClick={() => void history.fetchNextPage({ cancelRefetch: false })}
          variant="outline"
        >
          Load more links
        </Button>
      ) : null}
      {history.isError || history.fetchStatus === 'paused' ? (
        <div className="mt-4 space-y-2">
          <p role="status" className="text-sm">
            Account links could not be loaded.
          </p>
          <Button
            disabled={history.isFetching || history.fetchStatus === 'paused'}
            onClick={() => {
              if (history.isFetchNextPageError)
                void history.fetchNextPage({ cancelRefetch: false });
              else void history.refetch();
            }}
            variant="outline"
          >
            Retry loading links
          </Button>
        </div>
      ) : null}
    </section>
  );
}
