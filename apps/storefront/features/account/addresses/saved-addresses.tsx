'use client';
import { useEffect, useRef, useState } from 'react';
import type { ShopperAddressDto, ShopperAddressInput } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AddressEditor } from './address-editor';
import { AddressCard, addressHasDeliveryDetails } from './address-card';

export interface AddressActions {
  select(id: string, revision: string): Promise<unknown>;
  address(value: ShopperAddressInput, id?: string, revision?: string): Promise<unknown>;
  makeDefault(id: string, revision: string): Promise<unknown>;
  remove(id: string, revision: string): Promise<unknown>;
  more(): Promise<unknown>;
}
export function SavedAddresses({
  items,
  nextOffset,
  busy,
  actions,
  onSelected,
  successKey,
  selectedId,
}: {
  items: readonly ShopperAddressDto[];
  nextOffset: number | null;
  busy: boolean;
  actions: AddressActions;
  onSelected(): void;
  successKey: string | null;
  selectedId: string | null;
}) {
  const [editing, setEditing] = useState<ShopperAddressDto | null | undefined>(),
    [removing, setRemoving] = useState<ShopperAddressDto | null>(null),
    [message, setMessage] = useState(''),
    [expanded, setExpanded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (successKey) {
      setEditing(undefined);
      setRemoving(null);
      requestAnimationFrame(() => heading.current?.focus());
    }
  }, [successKey]);
  async function act(run: () => Promise<unknown>) {
    setMessage('');
    try {
      await run();
    } catch {
      setMessage('This address action could not be confirmed. Review the delivery message below.');
    }
  }
  function closeEditor() {
    setEditing(undefined);
    requestAnimationFrame(() => heading.current?.focus());
  }
  return (
    <section className="min-w-0 space-y-4" aria-labelledby="saved-addresses-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id="saved-addresses-heading"
          tabIndex={-1}
          ref={heading}
          className="font-serif text-xl font-semibold"
        >
          Your saved addresses
        </h3>
        <Button
          variant="outline"
          disabled={busy || editing !== undefined}
          onClick={() => setEditing(null)}
        >
          Add an address
        </Button>
      </div>
      {!items.length && (
        <p className="text-sm text-on-surface-variant">
          No saved addresses yet. You can use a one-time address below without saving it to your
          account.
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm text-error">
          {message}
        </p>
      )}
      {items.length > 2 && (
        <Button variant="ghost" disabled={busy} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Show fewer addresses' : 'View more saved addresses'}
        </Button>
      )}
      <div
        className="max-h-[28rem] space-y-3 overflow-y-auto overscroll-contain"
        role="region"
        aria-label="Saved address choices"
        tabIndex={expanded ? 0 : -1}
      >
        {(expanded ? items : items.slice(0, 2)).map((address) => (
          <AddressCard key={address.id} address={address} selected={address.id === selectedId}>
            <Button
              size="sm"
              className="rounded-full"
              variant={address.id === selectedId ? 'primary' : 'outline'}
              disabled={busy || editing !== undefined || !addressHasDeliveryDetails(address)}
              onClick={() =>
                void act(async () => {
                  await actions.select(address.id, address.revision);
                  onSelected();
                })
              }
            >
              {address.id === selectedId ? 'Selected' : 'Use address'}
            </Button>
            <Button
              size="sm"
              className="rounded-full text-on-surface-variant"
              variant="ghost"
              disabled={busy || editing !== undefined}
              onClick={() => setEditing(address)}
            >
              Edit
            </Button>
            {!address.isDefault && (address.recipientKind ?? 'PERSONAL') === 'PERSONAL' && (
              <Button
                size="sm"
                className="rounded-full text-on-surface-variant"
                variant="ghost"
                disabled={busy || editing !== undefined || !addressHasDeliveryDetails(address)}
                onClick={() => void act(() => actions.makeDefault(address.id, address.revision))}
              >
                Set default
              </Button>
            )}
            <Button
              size="sm"
              className="rounded-full text-on-surface-variant hover:text-error"
              variant="ghost"
              disabled={busy || editing !== undefined}
              onClick={() => setRemoving(address)}
            >
              Remove
            </Button>
          </AddressCard>
        ))}
      </div>
      {expanded && nextOffset !== null && (
        <Button variant="outline" disabled={busy} onClick={() => void act(actions.more)}>
          More saved addresses
        </Button>
      )}
      {editing !== undefined && (
        <AddressEditor
          key={editing?.id ?? 'new'}
          address={editing}
          busy={busy}
          onClose={closeEditor}
          onSave={(value) => actions.address(value, editing?.id, editing?.revision)}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove saved address?"
        confirmLabel="Remove address"
        onClose={() => setRemoving(null)}
        fallbackFocusId="saved-addresses-heading"
        confirmDisabled={busy}
        onConfirm={async () => {
          if (removing) await actions.remove(removing.id, removing.revision);
          setRemoving(null);
        }}
      >
        The saved address will be removed from your account. A destination already selected for this
        checkout will stay available for your explicit review.
      </ConfirmDialog>
    </section>
  );
}
