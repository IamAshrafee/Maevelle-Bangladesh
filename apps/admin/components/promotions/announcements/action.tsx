'use client';

import { useId, useState, type FormEvent } from 'react';
import type { AdminAnnouncementDto, AnnouncementBarSettingsDto } from '@maevelle/contracts';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { announcementError, type AnnouncementApi } from './api';

export type AnnouncementAction =
  | { kind: 'visibility'; settings: AnnouncementBarSettingsDto }
  | { kind: 'pause' | 'order'; item: AdminAnnouncementDto };

export function AnnouncementActionDialog({
  action,
  api,
  onClose,
  onSaved,
}: {
  action: AnnouncementAction;
  api: AnnouncementApi;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const id = useId();
  const [order, setOrder] = useState(action.kind === 'order' ? String(action.item.order) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title =
    action.kind === 'visibility'
      ? action.settings.hidden
        ? 'Show announcement bar'
        : 'Hide announcement bar'
      : action.kind === 'order'
        ? 'Change display order'
        : action.item.status === 'PAUSED'
          ? 'Resume announcement'
          : 'Pause announcement';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (action.kind === 'visibility') {
        const result = await api.visibility(action.settings, !action.settings.hidden);
        onSaved(result.hidden ? 'Announcement bar hidden.' : 'Announcement bar enabled.');
      } else if (action.kind === 'pause') {
        const paused = action.item.status !== 'PAUSED';
        await api.pause(action.item, paused);
        onSaved(paused ? 'Announcement paused.' : 'Announcement resumed.');
      } else {
        await api.order({ id: action.item.id, version: action.item.version, order: Number(order) });
        onSaved('Display order updated.');
      }
    } catch (caught) {
      setError(announcementError(caught, 'The change could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionDialog
      open
      onClose={onClose}
      title={title}
      busy={busy}
      error={error}
      onSubmit={submit}
      submitLabel={action.kind === 'order' ? 'Save order' : title}
    >
      {action.kind === 'order' ? (
        <Field>
          <FieldLabel htmlFor={id}>Display order</FieldLabel>
          <Input
            id={id}
            type="number"
            min={0}
            max={2147483647}
            required
            disabled={busy}
            className="font-mono tabular-nums"
            value={order}
            onChange={(event) => setOrder(event.target.value)}
          />
          <FieldDescription>
            Lower numbers appear first. The Storefront shows up to five eligible announcements.
          </FieldDescription>
        </Field>
      ) : (
        <p className="text-sm text-muted-foreground">
          {action.kind === 'visibility'
            ? action.settings.hidden
              ? 'Eligible published messages will appear on the Storefront.'
              : 'The strip will disappear on fresh Storefront visits. Published messages and schedules will be kept.'
            : action.item.status === 'PAUSED'
              ? 'The announcement can appear during its published schedule.'
              : 'This message will be hidden until you resume it.'}
        </p>
      )}
    </ActionDialog>
  );
}
