'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShopperAddressDto } from '@maevelle/contracts';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MapPinIcon, PlusIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { replaceUrlInPlace } from '@/lib/navigation/url-state';
import { AccountEmptyState } from '../account-empty-state';
import { AddressListSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { AccountSupportButton } from '../account-support-button';
import { ShopperAccountAccess } from '../shopper-account-access';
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
import { AddressCard, addressHasDeliveryDetails } from './address-card';
import { AddressEditor } from './address-editor';

const ADDRESS_FORM_ID = 'account-address-sheet-form';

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
    if (openEditor) replaceUrlInPlace(addressesPath);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function run(intent: AddressIntent, editId?: string) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || writeLock.current)
      throw new Error('Wait for the current address request.');
    writeLock.current = true;
    accountReadCache().invalidateKey('addresses');
    accountReadCache().invalidateKey('overview');
    setWriting(true);
    setError('');
    try {
      await writeAddress(partition, intent, signal);
      if (signal.aborted) return;
      setPending(null);
      showStorefrontToast({ message: intent.success, icon: 'check' });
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
    setItems((current) =>
      current
        ? current.map((entry) => ({
            ...entry,
            isDefault: entry.id === target.id,
          }))
        : current,
    );
    accountReadCache().invalidateKey('addresses');
    accountReadCache().invalidateKey('overview');
    try {
      await writeAddress(partition, addressActionIntent(target, 'default'), signal);
      if (signal.aborted || seq !== defaultSeqRef.current) return;
      showStorefrontToast({ message: 'Default address updated.', icon: 'check' });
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
      <TopProgressActivity active={reading && Boolean(items)} activeLabel="Updating addresses…" />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={heading}
          id="account-address-heading"
          tabIndex={-1}
          className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg"
        >
          Saved Addresses
        </h1>
        <Button
          disabled={locked || editing !== undefined}
          className="rounded-full"
          onClick={() => {
            setError('');
            setEditing(null);
          }}
        >
          <PlusIcon size={16} />
          Add address
        </Button>
      </div>

      {error && (
        <Notice className="mb-4" variant="danger">
          {error}
        </Notice>
      )}
      {pending && (
        <div className="mb-4">
          <Button
            variant="outline"
            loading={writing}
            onClick={() => void run(pending, editing?.id).catch(() => undefined)}
          >
            Retry address request
          </Button>
        </div>
      )}

      {reading && !items && <AddressListSkeleton label="Loading addresses…" />}

      {readError && (
        <Notice
          className="mb-4"
          variant="danger"
          action={
            <Button variant="outline" size="sm" disabled={locked} onClick={() => refresh()}>
              Reload addresses
            </Button>
          }
        >
          {readError}
        </Notice>
      )}

      {items?.length === 0 && !reading && !readError && (
        <AccountEmptyState
          icon={<MapPinIcon size={22} />}
          title="No saved addresses yet"
          description="Save a home or work delivery address once for faster, effortless checkout."
          actions={
            <Button
              disabled={locked}
              className="rounded-full"
              onClick={() => {
                setError('');
                setEditing(null);
              }}
            >
              <PlusIcon size={16} />
              Add your first address
            </Button>
          }
        />
      )}

      {!!items?.length && !items.some(({ isDefault }) => isDefault) && (
        <p className="mb-4 text-body-sm text-on-surface-variant">No default address selected.</p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {items?.map((address) => (
          <AddressCard key={address.id} address={address}>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              disabled={locked || editing !== undefined}
              onClick={() => {
                setError('');
                setEditing(address);
              }}
            >
              Edit
            </Button>
            {!address.isDefault &&
              (address.recipientKind ?? 'PERSONAL') === 'PERSONAL' &&
              addressHasDeliveryDetails(address) && (
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full"
                disabled={Boolean(pending) || editing !== undefined}
                onClick={() => void makeDefaultOptimistic(address)}
              >
                Make default
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-on-surface-variant hover:text-error"
              disabled={locked || editing !== undefined}
              onClick={() => setRemoving(address)}
            >
              Remove
            </Button>
          </AddressCard>
        ))}
      </div>

      {nextOffset !== null && (
        <div className="mt-5 flex justify-center">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={locked}
            onClick={() => refresh(nextOffset)}
          >
            Load more addresses
          </Button>
        </div>
      )}

      <div className="mt-6 lg:hidden">
        <AccountSupportButton />
      </div>

      {/* Responsive Slide-Over Drawer (Desktop) / Gestural Bottom Sheet (Mobile) */}
      <BottomSheet
        isOpen={editing !== undefined}
        onClose={() => {
          if (!writing) closeEditor();
        }}
        desktopVariant="side"
        size="md"
        dismissDisabled={writing}
        ariaBusy={writing}
        title={editing ? 'Edit saved address' : 'Add a new address'}
        subtitle="Save delivery details for future orders."
        fallbackFocusId="account-address-heading"
        contentClassName="px-4 py-4 sm:px-6"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={writing}
              onClick={closeEditor}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={ADDRESS_FORM_ID}
              className="rounded-full"
              disabled={locked || Boolean(latestEdit)}
              loading={writing}
              loadingLabel="Saving…"
            >
              {editing ? 'Save changes' : 'Save address'}
            </Button>
          </div>
        }
      >
        {editing !== undefined && (
          <div className="space-y-4">
            {latestEdit && (
              <div className="rounded-2xl border border-warning/40 bg-warning-subtle/40 p-4">
                <h3 className="mb-2 text-body-sm font-semibold text-on-surface">
                  Latest saved version
                </h3>
                <AddressCard address={latestEdit}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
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
              mode="sheet"
              formId={ADDRESS_FORM_ID}
              onClose={closeEditor}
              onSave={(value) => run(addressEditIntent(value, editing ?? undefined), editing?.id)}
            />
          </div>
        )}
      </BottomSheet>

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
