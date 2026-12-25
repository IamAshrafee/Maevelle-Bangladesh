'use client';

import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { WishlistShareMetadataDto, WishlistSharePageDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { CopyIcon, ShareIcon, WhatsAppIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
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

function formatExpiryMeta(expiresAt: string, revoked: boolean, expiredFlag?: boolean) {
  const date = new Date(expiresAt);
  const formatted = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (revoked) return `Ended ${formatted}`;
  const diffDays = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  if (expiredFlag || diffDays < 0) return `Expired ${formatted}`;
  if (diffDays === 0) return `Expires today · ${formatted}`;
  if (diffDays === 1) return `Expires tomorrow · ${formatted}`;
  return `Expires in ${diffDays} days · ${formatted}`;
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
  const [extendingId, setExtendingId] = useState<string | null>(null);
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
        setExtendingId(null);
      } else {
        await requestStorefrontClient(path, {
          method: 'DELETE',
          headers: { ...partition, 'content-type': 'application/json' },
          body: '{}',
        });
      }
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

  if (blocked) {
    return (
      <div className="space-y-3 rounded-2xl bg-surface-container-low p-5">
        <p className="text-body-sm text-on-surface" role="status">
          Your session changed. Check your account before viewing links.
        </p>
        <Button className="rounded-full" onClick={onCheckSession} size="sm" variant="outline">
          Check account session
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="account-share-history"
      className="space-y-4 border-t border-border-subtle pt-8"
    >
      <div className="space-y-1">
        <h2
          className="font-serif text-headline-lg font-semibold text-on-surface"
          id="account-share-history"
        >
          Your account links
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          Shared snapshots stay separate from later changes to your private wishlist.
        </p>
      </div>

      {message ? (
        <p
          aria-live="polite"
          className="rounded-2xl bg-surface-container-low px-4 py-2.5 text-body-sm text-on-surface"
        >
          {message}
        </p>
      ) : null}

      {history.isPending && history.fetchStatus !== 'paused' ? (
        <ul aria-busy="true" className="space-y-3" role="status">
          <li className="sr-only">Loading links…</li>
          {[0, 1].map((idx) => (
            <li
              aria-hidden="true"
              className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
              key={idx}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-14 rounded-full bg-surface-container-low" />
                  <p className="text-label-md font-semibold tabular-nums text-on-surface">
                    <InlineTokenSkeleton preset="count-phrase" />
                  </p>
                </div>
                <span className="text-caption tabular-nums text-on-surface-variant">
                  <InlineTokenSkeleton preset="date" widthClassName="w-[16ch]" />
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-20 rounded-full bg-surface-container-low" />
                <span className="inline-flex h-9 w-16 rounded-full bg-surface-container-low" />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {!items.length && history.isSuccess ? (
        <p className="rounded-2xl bg-surface-container-low/65 p-5 text-body-sm text-on-surface-variant">
          No account links created yet.
        </p>
      ) : null}

      <ul className="space-y-3">
        {items.map((item) => {
          const status = item.revoked
            ? 'Revoked'
            : item.expired || new Date(item.expiresAt).getTime() <= Date.now()
              ? 'Expired'
              : 'Active';
          const badgeClass =
            status === 'Active'
              ? 'bg-success-subtle text-success-foreground'
              : status === 'Expired'
                ? 'bg-warning-subtle text-warning-foreground'
                : 'bg-surface-container-high text-on-surface-variant';
          const token = links[item.id];
          const isExtending = extendingId === item.id;
          return (
            <li
              className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
              key={item.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                  >
                    {status}
                  </span>
                  <p className="text-label-md font-semibold tabular-nums text-on-surface">
                    {item.itemCount ?? 'Shared'} {item.itemCount === 1 ? 'piece' : 'pieces'}
                  </p>
                </div>
                <time
                  className="text-caption tabular-nums text-on-surface-variant"
                  dateTime={item.expiresAt}
                >
                  {formatExpiryMeta(item.expiresAt, item.revoked, item.expired)}
                </time>
              </div>

              {status === 'Active' && token ? (
                <div className="flex items-center gap-2 rounded-full bg-surface-container-low py-1 pl-3.5 pr-1">
                  <span className="min-w-0 flex-1 truncate text-caption text-on-surface-variant">
                    {shareUrl(token)}
                  </span>
                  <Button
                    className="shrink-0 rounded-full px-3.5"
                    onClick={() =>
                      void copyPublicLink(token)
                        .then(() => setMessage('Link copied.'))
                        .catch(() => setMessage('Could not copy. Try device sharing.'))
                    }
                    size="sm"
                    variant="primary"
                  >
                    <CopyIcon aria-hidden="true" size={13} />
                    <span>Copy</span>
                  </Button>
                </div>
              ) : null}

              {status === 'Active' ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {token ? (
                      <>
                        <Button
                          className="rounded-full"
                          onClick={() =>
                            void nativeShare(token).catch((error) => {
                              if (!(error instanceof Error && error.name === 'AbortError'))
                                setMessage(shareError(error));
                            })
                          }
                          size="sm"
                          variant="tonal"
                        >
                          <ShareIcon aria-hidden="true" size={14} />
                          <span>Share</span>
                        </Button>
                        <a
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-container-low px-3 text-body-sm font-semibold text-on-surface transition-colors hover:bg-surface-container hover:text-primary"
                          href={`https://wa.me/?text=${encodeURIComponent(`Here are some Maevelle favorites I thought you'd love. ${shareUrl(token)}`)}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <WhatsAppIcon aria-hidden="true" size={15} />
                          <span>WhatsApp</span>
                        </a>
                      </>
                    ) : (
                      <Button
                        className="rounded-full"
                        disabled={busy !== null}
                        onClick={() => void act(item, 'link')}
                        size="sm"
                        variant="tonal"
                      >
                        Get link
                      </Button>
                    )}
                    <Button
                      className="rounded-full"
                      onClick={() => setExtendingId(isExtending ? null : item.id)}
                      size="sm"
                      variant="ghost"
                    >
                      {isExtending ? 'Hide expiry' : 'Extend'}
                    </Button>
                    <Button
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => setConfirm({ id: item.id, action: 'rotate' })}
                      size="sm"
                      variant="ghost"
                    >
                      Replace link
                    </Button>
                  </div>

                  <Button
                    className="rounded-full"
                    disabled={busy !== null}
                    onClick={() => setConfirm({ id: item.id, action: 'revoke' })}
                    size="sm"
                    variant="danger"
                  >
                    Revoke
                  </Button>
                </div>
              ) : null}

              {status === 'Active' && isExtending ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-container-low p-3">
                  <label
                    className="text-caption font-medium text-on-surface-variant"
                    htmlFor={`expiry-${item.id}`}
                  >
                    Extend link by
                  </label>
                  <Select
                    className="w-32 rounded-full"
                    id={`expiry-${item.id}`}
                    onChange={(event) => {
                      expiryIntent.current.delete(item.id);
                      setExpiry((old) => ({ ...old, [item.id]: Number(event.target.value) }));
                    }}
                    sizeVariant="sm"
                    value={expiry[item.id] ?? 30}
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={60}>60 days</option>
                    <option value={90}>90 days</option>
                  </Select>
                  <Button
                    className="rounded-full"
                    disabled={busy !== null}
                    onClick={() => void act(item, 'expiry')}
                    size="sm"
                    variant="primary"
                  >
                    Save expiry
                  </Button>
                </div>
              ) : null}

              {confirm?.id === item.id ? (
                <div className="space-y-3 rounded-2xl bg-surface-container-low p-4 text-body-sm text-on-surface">
                  <p>
                    {confirm.action === 'rotate'
                      ? 'Creating a new link stops the previous link from working. Anyone using the old link will lose access.'
                      : 'Revoking prevents future opens. It does not erase what others already viewed or copied, and your private wishlist stays unchanged.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => void act(item, confirm.action)}
                      size="sm"
                      variant={confirm.action === 'revoke' ? 'danger' : 'primary'}
                    >
                      Confirm {confirm.action === 'rotate' ? 'new link' : 'revocation'}
                    </Button>
                    <Button
                      className="rounded-full"
                      onClick={() => setConfirm(null)}
                      size="sm"
                      variant="ghost"
                    >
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
          className="rounded-full"
          disabled={busy !== null || history.isFetching}
          onClick={() => void history.fetchNextPage({ cancelRefetch: false })}
          size="sm"
          variant="tonal"
        >
          Load more links
        </Button>
      ) : null}

      {history.isError || history.fetchStatus === 'paused' ? (
        <div className="space-y-2 rounded-2xl bg-warning-subtle p-4 text-body-sm text-warning-foreground">
          <p role="status">Account links could not be loaded.</p>
          <Button
            className="rounded-full"
            disabled={history.isFetching || history.fetchStatus === 'paused'}
            onClick={() => {
              if (history.isFetchNextPageError)
                void history.fetchNextPage({ cancelRefetch: false });
              else void history.refetch();
            }}
            size="sm"
            variant="outline"
          >
            Retry loading links
          </Button>
        </div>
      ) : null}
    </section>
  );
}
