'use client';

import { useEffect, useRef, useState } from 'react';
import type { WishlistShareCreatedDto } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { Container } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { CategoryPill } from '@/components/ui/chip';
import { cx } from '@/components/ui/classnames';
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  GridIcon,
  HeartIcon,
  ShareIcon,
  WhatsAppIcon,
} from '@/components/ui/icons';
import { requestStorefrontClient, StorefrontClientApiError } from '@/lib/api/client/http';
import { emitWishlistObservation } from '@/lib/analytics/wishlist-telemetry';
import { publicMediaPath } from '@/lib/media/url';
import type { WishlistItem } from '../types';
import {
  accountPendingKey,
  buildShareRequest,
  copyPublicLink,
  createAccountShare,
  expiresIn,
  GUEST_PENDING_KEY,
  nativeShare,
  operationId,
  readGuestShares,
  shareError,
  shareUrl,
  writeGuestShares,
  type GuestShare,
  type PendingShare,
} from '../share-client';
import { AccountShareHistory } from './account-share-history';
import { GuestShareHistory } from './guest-share-history';

const EXPIRY_OPTIONS = [7, 30, 60, 90] as const;

export type WishlistSharePickerItem = WishlistItem & {
  readonly imageAssetId?: string | null;
  readonly previewImageUrl?: string | null;
  readonly previewPrice?: string | null;
};

export function WishlistSharingPanel({
  items,
  mode,
  ownerPartition,
  onBack,
  nextCursor,
  loadingMore,
  onLoadMore,
}: {
  items: readonly WishlistSharePickerItem[];
  mode: 'guest' | 'account';
  ownerPartition: string | null;
  onBack?: () => void;
  nextCursor?: string | null;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  const [selection, setSelection] = useState<'all' | 'selected'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [days, setDays] = useState<number>(30);
  const [pending, setPending] = useState<PendingShare | null>(null);
  const [result, setResult] = useState<WishlistShareCreatedDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const epoch = useRef(0);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const shareAllControl = useRef<HTMLInputElement>(null);
  const selectedDetails = useRef(
    new Map<string, { productId: string; preferredVariantId: string | null }>(),
  );
  const owner = mode === 'account' ? ownerPartition : 'guest';

  useEffect(() => {
    void emitWishlistObservation({
      name: 'WISHLIST_SHARE_OPENED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
    // Move focus without triggering an automatic viewport scroll jump.
    backButtonRef.current?.focus({ preventScroll: true });
  }, [mode]);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  useEffect(() => {
    epoch.current++;
    selectedDetails.current.clear();
    setSelected([]);
    setSelection('all');
    setResult(null);
    setCopied(false);
    setMessage('');
    setDays(30);
    try {
      const key =
        mode === 'guest'
          ? GUEST_PENDING_KEY
          : ownerPartition
            ? accountPendingKey(ownerPartition)
            : null;
      const stored = key
        ? (JSON.parse((mode === 'guest' ? localStorage : sessionStorage).getItem(key) ?? 'null') as
            | PendingShare
            | { operationId: string; expiresAt: string; selection: string }
            | null)
        : null;
      if (stored && 'request' in stored && stored.owner === owner) {
        for (const item of stored.request.items)
          selectedDetails.current.set(item.productId, {
            productId: item.productId,
            preferredVariantId: item.preferredVariantId ?? null,
          });
        setPending(stored);
        setSelection(stored.request.selection);
        setSelected(stored.request.items.map((item) => item.productId));
        setMessage(
          'An earlier share request may have completed. Retry it with the same operation to recover the result.',
        );
      } else if (stored && 'operationId' in stored && mode === 'guest') {
        // Existing Phase 04 pending guest payload remains recoverable.
        const ids = stored.selection.split(',').filter(Boolean);
        const restored: PendingShare = {
          owner: 'guest',
          request: {
            operationId: stored.operationId,
            expiresAt: stored.expiresAt,
            selection: 'selected',
            items: ids.map((productId) => ({ productId })),
          },
        };
        for (const item of restored.request.items)
          selectedDetails.current.set(item.productId, {
            productId: item.productId,
            preferredVariantId: null,
          });
        setPending(restored);
        setSelection('selected');
        setSelected(ids);
        setMessage('An earlier guest link may already exist. Retry to recover it safely.');
      } else setPending(null);
    } catch {
      setPending(null);
      setMessage('Browser storage is unavailable. Link creation needs storage to recover safely.');
    }
    return () => {
      epoch.current++;
    };
  }, [mode, owner, ownerPartition]);

  const key =
    mode === 'guest'
      ? GUEST_PENDING_KEY
      : ownerPartition
        ? accountPendingKey(ownerPartition)
        : null;
  const storage = mode === 'guest' ? 'local' : 'session';

  function clearPending() {
    if (key)
      try {
        (storage === 'local' ? localStorage : sessionStorage).removeItem(key);
      } catch {
        /* In-memory state still clears. */
      }
    setPending(null);
  }

  function changeIntent(nextSelection: 'all' | 'selected', ids = selected, nextDays = days) {
    if (pending) {
      setMessage(
        'A previous creation is unresolved. Retry it or review links before starting a new collection.',
      );
      return;
    }
    setSelection(nextSelection);
    void emitWishlistObservation({
      name: 'WISHLIST_SCOPE_SELECTED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
      scope: nextSelection === 'all' ? 'ALL' : 'SELECTED',
    });
    setSelected(ids);
    setDays(nextDays);
    setResult(null);
    setCopied(false);
    for (const item of items)
      if (ids.includes(item.id))
        selectedDetails.current.set(item.id, {
          productId: item.id,
          preferredVariantId: item.preferredVariantId ?? null,
        });
    for (const id of selectedDetails.current.keys())
      if (!ids.includes(id)) selectedDetails.current.delete(id);
  }

  async function create() {
    if (!owner || busy) return;
    const chosen = selected;
    if (selection === 'selected' && !chosen.length && !pending) {
      setMessage('Select at least one saved piece.');
      return;
    }
    if (mode === 'guest' && selection === 'all' && !items.length && !pending) {
      setMessage('Save a piece before sharing.');
      return;
    }
    const current = epoch.current;
    setBusy(true);
    setMessage('');
    let intent = pending;
    try {
      if (!intent) {
        const request = buildShareRequest({
          mode,
          selection,
          items,
          selected: chosen.map((id) => selectedDetails.current.get(id)!).filter(Boolean),
          operationId: operationId(),
          expiresAt: expiresIn(days),
        });
        if (request.items.length > 100) {
          setMessage('A link can hold up to 100 pieces. Choose fewer pieces.');
          return;
        }
        intent = { owner, request };
        if (!key) throw new Error('Account session is not ready. Try again.');
        (storage === 'local' ? localStorage : sessionStorage).setItem(key, JSON.stringify(intent));
        setPending(intent);
      }
      const created =
        mode === 'account'
          ? await createAccountShare(intent.request)
          : await requestStorefrontClient<GuestShare>('/api/storefront/v1/wishlist/shares', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                operationId: intent.request.operationId,
                expiresAt: intent.request.expiresAt,
                items: intent.request.items,
              }),
            });
      if (current !== epoch.current) return;
      if (mode === 'guest') {
        const guest = created as GuestShare;
        try {
          writeGuestShares([guest, ...readGuestShares().filter((item) => item.id !== guest.id)]);
        } catch {
          try {
            await requestStorefrontClient('/api/storefront/v1/wishlist/shares/manage', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ token: guest.manageToken, action: 'revoke' }),
            });
          } catch {
            setMessage(
              'This browser could not keep the private management credential and revocation could not be confirmed. Do not send this link; retry this operation to recover it.',
            );
            return;
          }
          setMessage(
            'Browser storage failed, so the new link was revoked. Free space or enable storage, then create another.',
          );
          clearPending();
          return;
        }
      }
      setResult(created);
      clearPending();
      setRevision((value) => value + 1);
      setMessage(
        `Collection created with ${created.itemCount} ${created.itemCount === 1 ? 'piece' : 'pieces'}. Later wishlist changes stay private.`,
      );
    } catch (error) {
      if (current === epoch.current) {
        if (error instanceof StorefrontClientApiError && [400, 422].includes(error.status)) {
          clearPending();
          if (mode === 'account' && selection === 'all' && error.message.includes('100'))
            setSelection('selected');
        }
        setMessage(shareError(error));
      }
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }

  const handleCopyResult = () => {
    if (!result) return;
    void emitWishlistObservation({
      name: 'WISHLIST_COPY_ATTEMPTED',
      mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
    });
    void copyPublicLink(result.viewToken)
      .then(() => {
        setCopied(true);
        setMessage('Link copied to clipboard.');
        if (copiedTimer.current) clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(false), 2500);
        void emitWishlistObservation({
          name: 'WISHLIST_COPY_SUCCEEDED',
          mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
        });
      })
      .catch(() => setMessage('Could not copy the link. Try device sharing.'));
  };

  const maxSelect = Math.min(items.length, 100);
  const allLoadedSelected = maxSelect > 0 && selected.length >= maxSelect;

  return (
    <Container className="py-6 sm:py-8 md:py-10">
      <section aria-labelledby="wishlist-sharing-title" className="max-w-3xl space-y-8">
        <header className="space-y-3 border-b border-border-subtle pb-6">
          {onBack ? (
            <button
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              onClick={onBack}
              ref={backButtonRef}
              type="button"
            >
              <ArrowLeftIcon aria-hidden="true" size={15} />
              <span>Back to wishlist</span>
            </button>
          ) : null}
          <div className="space-y-1.5">
            <h1
              className="font-serif text-[1.875rem] leading-[1.14] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.25rem]"
              id="wishlist-sharing-title"
            >
              Share your favorites
            </h1>
            <p className="max-w-2xl text-body-md leading-relaxed text-on-surface-variant">
              Create a private snapshot link from your saved pieces. Anyone with the link can view
              it until it expires or you revoke it. Later wishlist edits stay private.
            </p>
          </div>
        </header>

        {result ? (
          <div className="space-y-5 rounded-3xl bg-primary-fixed/30 p-5 sm:p-7" role="status">
            <div className="space-y-1">
              <p className="text-label-sm font-semibold tracking-[0.12em] text-primary uppercase">
                Link ready
              </p>
              <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
                Your collection is ready to share
              </h2>
              <p className="text-body-sm tabular-nums text-on-surface-variant">
                {result.itemCount} {result.itemCount === 1 ? 'piece' : 'pieces'} · Expires{' '}
                {new Date(result.expiresAt).toLocaleDateString()}
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-full bg-surface-container-lowest py-1.5 pl-4 pr-1.5">
              <span className="min-w-0 flex-1 truncate text-body-sm text-on-surface-variant">
                {shareUrl(result.viewToken)}
              </span>
              <Button
                autoFocus
                className="shrink-0 rounded-full px-5"
                onClick={handleCopyResult}
                size="sm"
                variant="primary"
              >
                {copied ? (
                  <CheckIcon aria-hidden="true" size={15} />
                ) : (
                  <CopyIcon aria-hidden="true" size={15} />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                className="rounded-full px-5"
                onClick={() => {
                  void emitWishlistObservation({
                    name: 'WISHLIST_NATIVE_SHARE_INVOKED',
                    mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
                  });
                  void nativeShare(result.viewToken).catch((error) => {
                    if (!(error instanceof Error && error.name === 'AbortError'))
                      setMessage(shareError(error));
                  });
                }}
                variant="tonal"
              >
                <ShareIcon aria-hidden="true" size={15} />
                <span>Device share</span>
              </Button>
              <a
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-container-lowest px-4 text-label-md font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={`https://wa.me/?text=${encodeURIComponent(`Here are some Maevelle favorites I thought you'd love. ${shareUrl(result.viewToken)}`)}`}
                onClick={() => {
                  void emitWishlistObservation({
                    name: 'WISHLIST_WHATSAPP_SELECTED',
                    mode: mode === 'account' ? 'ACCOUNT' : 'GUEST',
                  });
                }}
                rel="noreferrer"
                target="_blank"
              >
                <WhatsAppIcon aria-hidden="true" size={16} />
                <span>WhatsApp</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-4 border-t border-primary/15 pt-4 text-label-md">
              <button
                className="cursor-pointer font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
                onClick={() => {
                  setResult(null);
                  setCopied(false);
                  setMessage('');
                  window.requestAnimationFrame(() =>
                    shareAllControl.current?.focus({ preventScroll: true }),
                  );
                }}
                type="button"
              >
                Create another link
              </button>
              <button
                className="cursor-pointer font-semibold text-on-surface-variant underline underline-offset-4 transition-colors hover:text-primary"
                onClick={() =>
                  document
                    .getElementById(
                      mode === 'account' ? 'account-share-history' : 'guest-share-history',
                    )
                    ?.scrollIntoView({
                      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                        ? 'auto'
                        : 'smooth',
                      block: 'start',
                    })
                }
                type="button"
              >
                Manage links below
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-7 rounded-3xl bg-surface-container-low/65 p-5 sm:p-7">
            {/* Step 1: Whole-card clickable tonal scope tiles */}
            <fieldset className="space-y-3">
              <legend className="text-headline-sm font-semibold text-on-surface">
                What would you like to share?
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="relative cursor-pointer">
                  <input
                    checked={selection === 'all'}
                    className="peer sr-only"
                    disabled={!!pending}
                    name="share-scope"
                    onChange={() => changeIntent('all')}
                    ref={shareAllControl}
                    type="radio"
                  />
                  <span
                    className={cx(
                      'flex h-full items-start gap-3.5 rounded-2xl p-4 transition-[background-color,box-shadow,border-color] duration-150',
                      'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                      selection === 'all'
                        ? 'border border-transparent bg-primary-fixed/30 ring-[1.5px] ring-inset ring-primary'
                        : 'border border-border-subtle bg-surface-container-lowest hover:bg-surface-container-low/60',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        'flex size-10 shrink-0 items-center justify-center rounded-full',
                        selection === 'all'
                          ? 'bg-primary text-white'
                          : 'bg-surface-container-low text-primary',
                      )}
                    >
                      <HeartIcon filled={selection === 'all'} size={18} />
                    </span>
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-label-md font-semibold text-on-surface">
                        All eligible pieces
                      </span>
                      <span className="block text-caption leading-snug text-on-surface-variant">
                        {mode === 'account'
                          ? 'Full account snapshot (up to 100 pieces).'
                          : `Share all ${items.length} saved ${items.length === 1 ? 'piece' : 'pieces'} (up to 100).`}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cx(
                        'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
                        selection === 'all'
                          ? 'bg-primary text-white'
                          : 'border border-outline-variant',
                      )}
                    >
                      {selection === 'all' && <CheckIcon size={12} strokeWidth="3" />}
                    </span>
                  </span>
                </label>

                <label className="relative cursor-pointer">
                  <input
                    checked={selection === 'selected'}
                    className="peer sr-only"
                    disabled={!!pending}
                    name="share-scope"
                    onChange={() => changeIntent('selected')}
                    type="radio"
                  />
                  <span
                    className={cx(
                      'flex h-full items-start gap-3.5 rounded-2xl p-4 transition-[background-color,box-shadow,border-color] duration-150',
                      'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                      selection === 'selected'
                        ? 'border border-transparent bg-primary-fixed/30 ring-[1.5px] ring-inset ring-primary'
                        : 'border border-border-subtle bg-surface-container-lowest hover:bg-surface-container-low/60',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        'flex size-10 shrink-0 items-center justify-center rounded-full',
                        selection === 'selected'
                          ? 'bg-primary text-white'
                          : 'bg-surface-container-low text-primary',
                      )}
                    >
                      <GridIcon size={18} />
                    </span>
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-label-md font-semibold text-on-surface">
                        Choose specific pieces
                      </span>
                      <span className="block text-caption leading-snug text-on-surface-variant">
                        Hand-pick a curated subset to include in this link.
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cx(
                        'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
                        selection === 'selected'
                          ? 'bg-primary text-white'
                          : 'border border-outline-variant',
                      )}
                    >
                      {selection === 'selected' && <CheckIcon size={12} strokeWidth="3" />}
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>

            {/* Step 2: Visual Thumbnail Piece Picker */}
            {selection === 'selected' ? (
              <fieldset className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <legend className="text-headline-sm font-semibold text-on-surface">
                      Choose pieces
                    </legend>
                    <span className="text-caption font-semibold tabular-nums text-primary">
                      {selected.length} selected
                    </span>
                  </div>
                  {items.length > 1 && !pending && (
                    <div className="flex items-center gap-3 text-caption font-semibold">
                      <button
                        className="cursor-pointer text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
                        onClick={() =>
                          changeIntent(
                            'selected',
                            allLoadedSelected ? [] : items.slice(0, 100).map((item) => item.id),
                          )
                        }
                        type="button"
                      >
                        {allLoadedSelected ? 'Clear selection' : `Select all (${maxSelect})`}
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid max-h-80 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {items.map((item) => {
                    const checked = selected.includes(item.id);
                    const thumbUrl = item.imageAssetId
                      ? publicMediaPath(item.imageAssetId, 'thumbnail')
                      : (item.previewImageUrl ?? null);
                    return (
                      <label className="relative cursor-pointer" key={item.id}>
                        <input
                          checked={checked}
                          className="peer sr-only"
                          disabled={!!pending}
                          onChange={() =>
                            changeIntent(
                              'selected',
                              checked
                                ? selected.filter((id) => id !== item.id)
                                : [...selected, item.id],
                            )
                          }
                          type="checkbox"
                        />
                        <span
                          className={cx(
                            'flex items-center gap-3 rounded-2xl p-2 transition-[background-color,box-shadow,border-color] duration-150',
                            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                            checked
                              ? 'border border-transparent bg-primary-fixed/30 ring-[1.5px] ring-inset ring-primary'
                              : 'border border-border-subtle bg-surface-container-lowest hover:bg-surface-container-low/60',
                          )}
                        >
                          <span className="relative aspect-[3/4] w-12 shrink-0 overflow-hidden rounded-lg bg-surface-container-low">
                            {thumbUrl ? (
                              <img
                                alt=""
                                className="size-full object-cover"
                                loading="lazy"
                                src={thumbUrl}
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="flex size-full items-center justify-center font-serif text-sm font-semibold text-primary/35"
                              >
                                {item.title.trim().charAt(0).toUpperCase()}
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1 space-y-0.5">
                            <span className="line-clamp-2 text-label-md font-semibold leading-snug text-on-surface">
                              {item.title}
                            </span>
                            {item.previewPrice ? (
                              <span className="block text-caption tabular-nums text-on-surface-variant">
                                <Money amount={item.previewPrice} />
                              </span>
                            ) : null}
                          </span>
                          <span
                            aria-hidden="true"
                            className={cx(
                              'mr-1 flex size-5 shrink-0 items-center justify-center rounded-md',
                              checked
                                ? 'bg-primary text-white'
                                : 'border border-outline-variant bg-surface-container-lowest',
                            )}
                          >
                            {checked && <CheckIcon size={12} strokeWidth="3" />}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {nextCursor ? (
                  <Button
                    className="rounded-full"
                    disabled={loadingMore}
                    onClick={onLoadMore}
                    size="sm"
                    variant="tonal"
                  >
                    {loadingMore ? 'Loading more pieces…' : 'Load more saved pieces'}
                  </Button>
                ) : null}
              </fieldset>
            ) : null}

            {/* Step 3: Expiry Pills */}
            <fieldset className="space-y-2.5">
              <legend className="text-headline-sm font-semibold text-on-surface">
                Link expires after
              </legend>
              <div className="flex flex-wrap gap-2">
                {EXPIRY_OPTIONS.map((optionDays) => (
                  <CategoryPill
                    active={days === optionDays}
                    disabled={!!pending}
                    key={optionDays}
                    onClick={() => changeIntent(selection, selected, optionDays)}
                    variant="tonal"
                  >
                    {optionDays} days
                  </CategoryPill>
                ))}
              </div>
              <p className="text-caption text-on-surface-variant">
                The server confirms the final expiration time when created.
              </p>
            </fieldset>

            <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-5">
              <Button
                className="rounded-full px-6"
                disabled={
                  busy ||
                  (!pending &&
                    (selection === 'selected'
                      ? selected.length === 0
                      : mode === 'guest' && !items.length))
                }
                loading={busy}
                onClick={() => void create()}
              >
                {pending ? 'Retry earlier creation' : 'Create collection link'}
              </Button>
              {pending ? (
                <Button
                  className="rounded-full"
                  onClick={() => {
                    clearPending();
                    setMessage('Review your links before creating a new collection.');
                  }}
                  variant="outline"
                >
                  Start a new collection
                </Button>
              ) : null}
            </div>
          </div>
        )}

        {message ? (
          <p
            aria-live="polite"
            className="rounded-2xl bg-surface-container-low px-4 py-3 text-body-sm text-on-surface"
          >
            {message}
          </p>
        ) : null}

        {mode === 'account' && ownerPartition ? (
          <AccountShareHistory owner={ownerPartition} revision={revision} />
        ) : null}
        <GuestShareHistory
          account={mode === 'account'}
          onClaimed={() => setRevision((value) => value + 1)}
          revision={revision}
        />
      </section>
    </Container>
  );
}
