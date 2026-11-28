'use client';

import { useState, type FormEvent } from 'react';
import type { AdminAnnouncementDto, AnnouncementBarSettingsDto } from '@maevelle/contracts';
import { ActionDialog } from '@/components/ui/action-dialog';
import { announcementError, type AnnouncementApi } from './api';
import { ScheduleFields } from './schedule-fields';
import { announcementDateInput, announcementWindow } from './time';

export type AnnouncementAction =
  | { kind: 'visibility'; settings: AnnouncementBarSettingsDto }
  | { kind: 'pause' | 'reschedule' | 'cancel-schedule'; item: AdminAnnouncementDto };

function actionCopy(action: AnnouncementAction) {
  switch (action.kind) {
    case 'visibility':
      return action.settings.hidden
        ? {
            title: 'Show announcement bar',
            detail: 'Eligible published messages will appear on the Storefront.',
          }
        : {
            title: 'Hide announcement bar',
            detail:
              'The strip will disappear on fresh Storefront visits. Published messages and schedules will be kept.',
          };
    case 'reschedule':
      return {
        title: 'Reschedule announcement',
        detail:
          'Change the timing of the scheduled copy. The published message and draft stay as they are.',
      };
    case 'cancel-schedule':
      return {
        title: 'Cancel schedule',
        detail: 'Remove the scheduled release and keep the draft and any current publication.',
      };
    case 'pause':
      return action.item.status === 'PAUSED'
        ? {
            title: 'Resume announcement',
            detail: 'The announcement can appear during its published schedule.',
          }
        : {
            title: 'Pause announcement',
            detail: 'This message will be hidden until you resume it.',
          };
  }
}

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
  const scheduled = action.kind === 'reschedule' ? action.item.scheduledPublication : null;
  const [startsAt, setStartsAt] = useState(announcementDateInput(scheduled?.startsAt));
  const [endsAt, setEndsAt] = useState(announcementDateInput(scheduled?.endsAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { title, detail } = actionCopy(action);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      switch (action.kind) {
        case 'visibility': {
          const result = await api.visibility(action.settings, !action.settings.hidden);
          onSaved(result.hidden ? 'Announcement bar hidden.' : 'Announcement bar enabled.');
          break;
        }
        case 'pause': {
          const paused = action.item.status !== 'PAUSED';
          await api.pause(action.item, paused);
          onSaved(paused ? 'Announcement paused.' : 'Announcement resumed.');
          break;
        }
        case 'reschedule': {
          const dates = announcementWindow(startsAt, endsAt);
          if (!dates.startsAt) throw new Error('Choose a future start time in Bangladesh time.');
          await api.reschedule(action.item.id, {
            ...dates,
            startsAt: dates.startsAt,
            version: action.item.version,
          });
          onSaved('Announcement rescheduled.');
          break;
        }
        case 'cancel-schedule':
          await api.cancelSchedule(action.item);
          onSaved('Schedule canceled.');
          break;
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
      description={detail}
      busy={busy}
      error={error}
      onSubmit={submit}
      size={action.kind === 'reschedule' ? 'lg' : 'md'}
      isDirty={
        action.kind === 'reschedule' &&
        (startsAt !== announcementDateInput(scheduled?.startsAt) ||
          endsAt !== announcementDateInput(scheduled?.endsAt))
      }
      submitLabel={action.kind === 'reschedule' ? 'Save schedule' : title}
    >
      {action.kind === 'reschedule' && (
        <ScheduleFields
          startsAt={startsAt}
          endsAt={endsAt}
          disabled={busy}
          onStartChange={setStartsAt}
          onEndChange={setEndsAt}
        />
      )}
    </ActionDialog>
  );
}
