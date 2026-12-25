'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import type { ShopperAddressDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { ShopperAccountAccess } from '../shopper-account-access';
import { AddressListSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { AddressCard, addressHasDeliveryDetails } from './address-card';
import { AddressEditor } from './address-editor';
import {
  addressActionIntent,
  addressEditIntent,
  addressesPath,
  isAddressSessionError,
  listAddresses,
  readAddress,
  writeAddress,
  type AddressIntent,
} from './account-address-api';

export function AccountAddresses({ openEditor }: { openEditor: boolean }) {
  return (
    <ShopperAccountAccess
      title="Saved Addresses"
      purpose="manage your saved addresses"
      path={openEditor ? `${addressesPath}?view=add` : addressesPath}
      section="addresses"
    >
      {(partition, recheck) => (
        <AddressBook partition={partition} onSessionChange={recheck} openEditor={openEditor} />
      )}
    </ShopperAccountAccess>
  );
}

function AddressBook({
  partition,
  onSessionChange,
  openEditor,
}: {
  partition: string;
  openEditor: boolean;
  onSessionChange: () => void;
}) {
  const router = useRouter();
  const [initial] = useState(() =>
    accountReadCache().read<Awaited<ReturnType<typeof listAddresses>>>(partition, 'addresses'),
  );
  const [items, setItems] = useState<readonly ShopperAddressDto[] | null>(initial?.items ?? null);
  const [nextOffset, setNextOffset] = useState<number | null>(initial?.nextOffset ?? null);
  const [editing, setEditing] = useState<ShopperAddressDto | null | undefined>(
    openEditor ? null : undefined,
  );
  const [latestEdit, setLatestEdit] = useState<ShopperAddressDto | null>(null);
  const [removing, setRemoving] = useState<ShopperAddressDto | null>(null);
  const [pending, setPending] = useState<AddressIntent | null>(null);
  const [reading, setReading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [notice, setNotice] = useState('');
  const [sessionInvalid, setSessionInvalid] = useState(false);
  const lifecycle = useRef<AbortController | null>(null);
  const writeLock = useRef(false);
  const defaultSeqRef = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const recheck = useRef(onSessionChange);
  useEffect(() => {
    recheck.current = onSessionChange;
  }, [onSessionChange]);

  const fail = useCallback((cause: unknown, fallback: string) => {
    if (isAddressSessionError(cause)) {
      setSessionInvalid(true);
      recheck.current();
      return 'Your account session changed. Sign in again to see your saved addresses.';
    }
    return cause instanceof StorefrontClientApiError ? cause.message : fallback;
  }, []);

  const load = useCallback(
    async (offset: number, signal: AbortSignal) => {
      setReading(true);
      setReadError('');
      const ticket = accountReadCache().ticket();
      try {
        const page = await listAddresses(partition, offset, signal);
        if (signal.aborted) return;
        if (!offset) accountReadCache().write(partition, 'addresses', page, ticket);
        setItems((previous) =>
          offset && previous
            ? [
                ...previous,
                ...page.items.filter((item) => !previous.some(({ id }) => id === item.id)),
              ]
            : page.items,
        );
        setNextOffset(page.nextOffset);
      } catch (cause) {
        if (!signal.aborted) setReadError(fail(cause, 'Saved addresses could not be loaded.'));
      } finally {
        if (!signal.aborted) setReading(false);
      }
    },
    [fail, partition],
  );

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);

  function closeEditor() {
    setEditing(undefined);
    setLatestEdit(null);
    if (openEditor) router.replace(addressesPath, { scroll: false });
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function run(intent: AddressIntent, editId?: string) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || writeLock.current)
      throw new Error('Wait for the current address request.');
    writeLock.current = true;
    accountReadCache().invalidate();
    setWriting(true);
    setError('');
    setNotice('');
    try {
      await writeAddress(partition, intent, signal);
      if (signal.aborted) return;
      setPending(null);
      setNotice(intent.success);
      if (intent.method !== 'DELETE') closeEditor();
      await load(0, signal);
    } catch (cause) {
      if (signal.aborted) return;
      const unknown =
        !(cause instanceof StorefrontClientApiError) ||
        cause.status >= 500 ||
        cause.status === 429 ||
        cause.status === 408;
      setPending(unknown ? intent : null);
      let message = unknown
        ? 'The update could not be confirmed. Retry this same request to check the result.'
        : fail(cause, 'The address could not be updated.');
      if (cause instanceof StorefrontClientApiError && cause.code === 'STALE_REVISION') {
        if (editId) {
          try {
            const latest = await readAddress(partition, editId, signal);
            if (signal.aborted) return;
            setLatestEdit(latest);
            message =
              'This address was changed elsewhere. Review the saved version before retrying your edit.';
          } catch (readCause) {
            if (signal.aborted) return;
            message = fail(
              readCause,
              'The current address could not be loaded. Your draft has been kept.',
            );
          }
        }
        await load(0, signal);
      } else if (cause instanceof StorefrontClientApiError && cause.status === 404) {
        await load(0, signal);
      }
      if (signal.aborted) return;
      setError(message);
      throw new Error(message);
    } finally {
      writeLock.current = false;
      if (!signal.aborted) setWriting(false);
    }
  }

  async function makeDefaultOptimistic(target: ShopperAddressDto) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || !items) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showStorefrontToast({
        message: "You're offline. Reconnect to change your default address.",
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
      return;
    }
    const prior = items;
    const seq = ++defaultSeqRef.current;
    setError('');
    setNotice('');
    // Tier A optimistic flip: move the Default badge immediately on Frame 1.
    setItems((current) =>
      current
        ? current.map((entry) => ({
            ...entry,
            isDefault: entry.id === target.id,
          }))
        : current,
    );
    accountReadCache().invalidate();
    try {
      await writeAddress(partition, addressActionIntent(target, 'default'), signal);
      if (signal.aborted || seq !== defaultSeqRef.current) return;
      showStorefrontToast({
        message: 'Default address updated.',
        icon: 'check',
      });
      await load(0, signal);
    } catch (cause) {
      if (signal.aborted || seq !== defaultSeqRef.current) return;
      setItems(prior);
      const message = fail(cause, 'Could not update your default address.');
      setError(message);
      showStorefrontToast({
        message,
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
        action: {
          label: 'Retry',
          ariaLabel: 'Retry setting default address',
          onClick: () => void makeDefaultOptimistic(target),
        },
      });
    }
  }

  if (sessionInvalid) return <p role="status">Checking your account…</p>;
  const locked = reading || writing || Boolean(pending);
  const refresh = (offset = 0) => {
    const signal = lifecycle.current?.signal;
    if (signal) void load(offset, signal);
  };

  return (
    <>
      <div className="mb-6 mt-3 flex flex-wrap items-center justify-between gap-4">
        <h1
          ref={heading}
          id="account-address-heading"
          tabIndex={-1}
          className="font-serif text-3xl font-semibold sm:text-4xl"
        >
          Saved Addresses
        </h1>
        <Button
          disabled={locked || editing !== undefined}
          onClick={() => {
            setError('');
            setEditing(null);
          }}
        >
          Add address
        </Button>
      </div>
      {notice && (
        <p role="status" className="mb-4 text-sm">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 text-sm text-error">
          {error}
        </p>
      )}
      {pending && (
        <Button
          className="mb-4"
          variant="outline"
          loading={writing}
          onClick={() => void run(pending, editing?.id).catch(() => undefined)}
        >
          Retry address request
        </Button>
      )}
      {editing !== undefined && (
        <div className="mb-6">
          {latestEdit && (
            <div className="mb-4 rounded-xl border border-border p-4">
              <h2 className="mb-2 font-semibold">Latest saved version</h2>
              <AddressCard address={latestEdit}>
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditing(latestEdit);
                    setLatestEdit(null);
                    setError('');
                  }}
                >
                  Keep my draft and continue
                </Button>
              </AddressCard>
            </div>
          )}
          <AddressEditor
            key={editing?.id ?? 'new'}
            address={editing}
            busy={locked}
            saveDisabled={Boolean(latestEdit)}
            context="account"
            onClose={closeEditor}
            onSave={(value) => run(addressEditIntent(value, editing ?? undefined), editing?.id)}
          />
        </div>
      )}
      {reading &&
        (items ? (
          <p role="status" className="mb-4">
            Updating addresses…
          </p>
        ) : (
          <AddressListSkeleton label="Loading addresses…" />
        ))}
      {readError && (
        <div className="mb-4 space-y-2">
          <p role="alert">{readError}</p>
          <Button variant="outline" disabled={locked} onClick={() => refresh()}>
            Reload addresses
          </Button>
        </div>
      )}
      {items?.length === 0 && !reading && !readError && (
        <p>Your address book is empty. Add an address to reuse it at checkout.</p>
      )}
      {!!items?.length && !items.some(({ isDefault }) => isDefault) && (
        <p className="mb-4 text-sm text-on-surface-variant">No default address selected.</p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {items?.map((address) => (
          <AddressCard key={address.id} address={address}>
            <Button
              variant="outline"
              disabled={locked || editing !== undefined}
              onClick={() => {
                setError('');
                setEditing(address);
              }}
            >
              Edit
            </Button>
            {!address.isDefault && addressHasDeliveryDetails(address) && (
              <Button
                variant="ghost"
                disabled={Boolean(pending) || editing !== undefined}
                onClick={() => void makeDefaultOptimistic(address)}
              >
                Make default
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={locked || editing !== undefined}
              onClick={() => setRemoving(address)}
            >
              Remove
            </Button>
          </AddressCard>
        ))}
      </div>
      {nextOffset !== null && (
        <Button
          className="mt-5"
          variant="outline"
          disabled={locked}
          onClick={() => refresh(nextOffset)}
        >
          Load more addresses
        </Button>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove saved address?"
        confirmLabel="Remove address"
        confirmDisabled={locked}
        fallbackFocusId="account-address-heading"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await run(addressActionIntent(removing, 'remove'));
        }}
      >
        This address will be removed from your address book. Orders already placed keep their
        delivery details.
      </ConfirmDialog>
    </>
  );
}
