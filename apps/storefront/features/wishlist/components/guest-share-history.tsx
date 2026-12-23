'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CopyIcon, ShareIcon, WhatsAppIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { requestStorefrontClient } from '@/lib/api/client/http';
import {
  copyPublicLink,
  nativeShare,
  readGuestShares,
  shareError,
  shareUrl,
  writeGuestShares,
  type GuestShare,
} from '../share-client';

const MANAGE = '/api/storefront/v1/wishlist/shares/manage';

function formatExpiryMeta(expiresAt: string, revoked: boolean) {
  const date = new Date(expiresAt);
  const formatted = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (revoked) return `Expired ${formatted}`;
  const diffDays = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  if (diffDays < 0) return `Expired ${formatted}`;
  if (diffDays === 0) return `Expires today · ${formatted}`;
  if (diffDays === 1) return `Expires tomorrow · ${formatted}`;
  return `Expires in ${diffDays} days · ${formatted}`;
}

export function GuestShareHistory({
  account,
  onClaimed,
  revision = 0,
}: {
  account: boolean;
  onClaimed?: () => void;
  revision?: number;
}) {
  const [shares, setShares] = useState<GuestShare[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: 'revoke' | 'claim' } | null>(null);
  const [extendingId, setExtendingId] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<Record<string, number>>({});
  const expiryIntent = useRef(new Map<string, string>());

  useEffect(() => {
    setShares(readGuestShares());
  }, [revision]);

  // Hide irrelevant empty guest section for signed-in account shoppers.
  if (account && !shares.length) return null;

  async function manage(share: GuestShare, action: 'inspect' | 'revoke' | 'renew' | 'claim') {
    setBusy(share.id);
    setMessage('');
    try {
      if (action === 'claim') {
        await requestStorefrontClient(
          `/api/storefront/v1/wishlist/account-shares/${share.id}/claim`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ manageToken: share.manageToken }),
          },
        );
        const next = shares.filter((item) => item.id !== share.id);
        writeGuestShares(next);
        setShares(next);
        onClaimed?.();
        setMessage('Link moved to your account. Existing public links remain usable.');
      } else {
        const expiresAt =
          action === 'renew'
            ? (expiryIntent.current.get(share.id) ??
              new Date(Date.now() + (expiry[share.id] ?? 30) * 86_400_000).toISOString())
            : null;
        if (expiresAt) expiryIntent.current.set(share.id, expiresAt);
        const result = await requestStorefrontClient<{
          expiresAt: string;
          revoked: boolean;
          expired?: boolean;
        }>(MANAGE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            token: share.manageToken,
            action,
            ...(expiresAt ? { expiresAt } : {}),
          }),
        });
        if (action === 'renew') {
          expiryIntent.current.delete(share.id);
          setExtendingId(null);
        }
        const next = shares.map((item) =>
          item.id === share.id
            ? { ...item, expiresAt: result.expiresAt, revoked: result.revoked }
            : item,
        );
        writeGuestShares(next);
        setShares(next);
        setMessage(
          action === 'revoke'
            ? 'Link revoked.'
            : action === 'renew'
              ? 'Expiration updated.'
              : 'Link status refreshed.',
        );
      }
      setConfirm(null);
    } catch (error) {
      setMessage(shareError(error));
    } finally {
      setBusy(null);
    }
  }

  function forget(share: GuestShare) {
    try {
      const next = shares.filter((item) => item.id !== share.id);
      writeGuestShares(next);
      setShares(next);
      setMessage('Removed from this browser.');
    } catch {
      setMessage('This browser could not remove the local record.');
    }
  }

  return (
    <section
      aria-labelledby="guest-share-history"
      className="space-y-4 border-t border-border-subtle pt-8"
    >
      <div className="space-y-1">
        <h2
          className="font-serif text-headline-lg font-semibold text-on-surface"
          id="guest-share-history"
        >
          Links from this browser
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          Saved on this device only. Clearing browser data removes your ability to manage these
          links.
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

      {!shares.length ? (
        <div className="rounded-2xl bg-surface-container-low/65 p-5 text-body-sm text-on-surface-variant">
          No shared links created in this browser yet.
        </div>
      ) : null}

      <ul className="space-y-3">
        {shares.map((share) => {
          const active = !share.revoked && Date.parse(share.expiresAt) > Date.now();
          const status = share.revoked ? 'Revoked' : active ? 'Active' : 'Expired';
          const badgeClass =
            status === 'Active'
              ? 'bg-success-subtle text-success-foreground'
              : status === 'Expired'
                ? 'bg-warning-subtle text-warning-foreground'
                : 'bg-surface-container-high text-on-surface-variant';
          const isExtending = extendingId === share.id;
          return (
            <li
              className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
              key={share.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                  >
                    {status}
                  </span>
                  <p className="text-label-md font-semibold tabular-nums text-on-surface">
                    {share.itemCount} {share.itemCount === 1 ? 'piece' : 'pieces'}
                  </p>
                </div>
                <time
                  className="text-caption tabular-nums text-on-surface-variant"
                  dateTime={share.expiresAt}
                >
                  {formatExpiryMeta(share.expiresAt, Boolean(share.revoked))}
                </time>
              </div>

              {active ? (
                <div className="flex items-center gap-2 rounded-full bg-surface-container-low py-1 pl-3.5 pr-1">
                  <span className="min-w-0 flex-1 truncate text-caption text-on-surface-variant">
                    {shareUrl(share.viewToken)}
                  </span>
                  <Button
                    className="shrink-0 rounded-full px-3.5"
                    onClick={() =>
                      void copyPublicLink(share.viewToken)
                        .then(() => setMessage('Link copied.'))
                        .catch(() => setMessage('Could not copy the link.'))
                    }
                    size="sm"
                    variant="primary"
                  >
                    <CopyIcon aria-hidden="true" size={13} />
                    <span>Copy</span>
                  </Button>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {active ? (
                    <>
                      <Button
                        className="rounded-full"
                        onClick={() =>
                          void nativeShare(share.viewToken).catch((error) => {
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
                        href={`https://wa.me/?text=${encodeURIComponent(`Here are some Maevelle favorites I thought you'd love. ${shareUrl(share.viewToken)}`)}`}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <WhatsAppIcon aria-hidden="true" size={15} />
                        <span>WhatsApp</span>
                      </a>
                      <Button
                        className="rounded-full"
                        onClick={() => setExtendingId(isExtending ? null : share.id)}
                        size="sm"
                        variant="ghost"
                      >
                        {isExtending ? 'Hide expiry' : 'Extend'}
                      </Button>
                    </>
                  ) : null}

                  {!share.revoked ? (
                    <Button
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => void manage(share, 'inspect')}
                      size="sm"
                      variant="ghost"
                    >
                      Refresh
                    </Button>
                  ) : null}

                  {account && !share.revoked ? (
                    <Button
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => setConfirm({ id: share.id, action: 'claim' })}
                      size="sm"
                      variant="outline"
                    >
                      Save to account
                    </Button>
                  ) : null}

                  {share.revoked ? (
                    <Button
                      className="rounded-full"
                      onClick={() => forget(share)}
                      size="sm"
                      variant="ghost"
                    >
                      Remove record
                    </Button>
                  ) : null}
                </div>

                {active ? (
                  <Button
                    className="rounded-full"
                    disabled={busy !== null}
                    onClick={() => setConfirm({ id: share.id, action: 'revoke' })}
                    size="sm"
                    variant="danger"
                  >
                    Revoke
                  </Button>
                ) : null}
              </div>

              {active && isExtending ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-container-low p-3">
                  <label
                    className="text-caption font-medium text-on-surface-variant"
                    htmlFor={`guest-expiry-${share.id}`}
                  >
                    Extend link by
                  </label>
                  <Select
                    className="w-32 rounded-full"
                    id={`guest-expiry-${share.id}`}
                    onChange={(event) => {
                      expiryIntent.current.delete(share.id);
                      setExpiry((old) => ({ ...old, [share.id]: Number(event.target.value) }));
                    }}
                    sizeVariant="sm"
                    value={expiry[share.id] ?? 30}
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={60}>60 days</option>
                    <option value={90}>90 days</option>
                  </Select>
                  <Button
                    className="rounded-full"
                    disabled={busy !== null}
                    onClick={() => void manage(share, 'renew')}
                    size="sm"
                    variant="primary"
                  >
                    Save expiry
                  </Button>
                </div>
              ) : null}

              {confirm?.id === share.id ? (
                <div className="space-y-3 rounded-2xl bg-surface-container-low p-4 text-body-sm text-on-surface">
                  <p>
                    {confirm.action === 'claim'
                      ? 'Move management of this guest link to your signed-in account? The public link stays the same.'
                      : 'Revoking prevents future opens. It does not erase what others already viewed or copied, and your private wishlist stays unchanged.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => void manage(share, confirm.action)}
                      size="sm"
                      variant={confirm.action === 'revoke' ? 'danger' : 'primary'}
                    >
                      Confirm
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
    </section>
  );
}
