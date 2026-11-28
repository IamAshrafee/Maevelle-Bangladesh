'use client';

import { useId, useState, type FormEvent } from 'react';
import {
  announcementLimits,
  type AdminAnnouncementDto,
  type AnnouncementCopy,
} from '@maevelle/contracts';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { announcementError, type AnnouncementApi } from './api';
import { AnnouncementPreview } from './preview';
import { ScheduleFields } from './schedule-fields';
import { announcementDateInput, announcementWindow } from './time';

export type AnnouncementEditorMode =
  { kind: 'create' } | { kind: 'edit' | 'duplicate'; item: AdminAnnouncementDto };

type Intent = 'draft' | 'publish' | 'schedule';
const intentLabels: Record<Intent, string> = {
  draft: 'Save draft',
  publish: 'Publish now',
  schedule: 'Schedule',
};

function sameCopy(a: AnnouncementCopy, b: AnnouncementCopy) {
  return a.text === b.text && a.link?.label === b.link?.label && a.link?.href === b.link?.href;
}

export function AnnouncementEditor({
  mode,
  api,
  canEdit,
  canPublish,
  onClose,
  onSaved,
  onPartialSave,
}: {
  mode: AnnouncementEditorMode;
  api: AnnouncementApi;
  canEdit: boolean;
  canPublish: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onPartialSave: () => void;
}) {
  const field = useId();
  const [newId] = useState(() => crypto.randomUUID());
  const source = mode.kind === 'create' ? undefined : mode.item;
  const initialCopy = source?.draft ?? { text: '', link: null };
  const scheduled = mode.kind === 'edit' ? mode.item.scheduledPublication : null;
  const [savedItem, setSavedItem] = useState(mode.kind === 'edit' ? mode.item : undefined);
  const [text, setText] = useState(initialCopy.text);
  const [label, setLabel] = useState(initialCopy.link?.label ?? '');
  const [href, setHref] = useState(initialCopy.link?.href ?? '');
  const [intent, setIntent] = useState<Intent>(canEdit ? 'draft' : 'publish');
  const [startsAt, setStartsAt] = useState(announcementDateInput(scheduled?.startsAt));
  const [endsAt, setEndsAt] = useState(announcementDateInput(scheduled?.endsAt));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = {
    text: text.trim(),
    link: label.trim() || href.trim() ? { label: label.trim(), href: href.trim() } : null,
  };
  const copyChanged = !sameCopy(copy, savedItem?.draft ?? initialCopy);
  const scheduleChanged =
    startsAt !== announcementDateInput(scheduled?.startsAt) ||
    endsAt !== announcementDateInput(scheduled?.endsAt);
  const title =
    mode.kind === 'create'
      ? 'New announcement'
      : mode.kind === 'duplicate'
        ? 'Duplicate announcement'
        : canEdit
          ? 'Edit announcement'
          : 'Review announcement draft';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (intent === 'draft' ? !canEdit : !canPublish)) return;
    setError(null);
    let draftWasSaved = false;
    setBusy(true);
    try {
      if (!copy.text) throw new Error('Enter an announcement message.');
      if (copy.link && (!copy.link.label || !copy.link.href)) {
        throw new Error('Enter both a button label and a link, or clear both fields.');
      }
      const publicationWindow =
        intent === 'draft'
          ? null
          : announcementWindow(intent === 'schedule' ? startsAt : null, endsAt);
      let item = savedItem;
      if (!item) {
        item =
          mode.kind === 'duplicate' && source && !copyChanged
            ? await api.duplicate(source, newId)
            : await api.create(newId, copy);
        draftWasSaved = true;
      } else if (copyChanged && canEdit) {
        item = await api.save(item.id, item.version, copy);
        draftWasSaved = true;
      }
      setSavedItem(item);
      if (publicationWindow) {
        await api.publish(item.id, { version: item.version, ...publicationWindow });
      }
      onSaved(
        intent === 'draft'
          ? 'Draft saved.'
          : intent === 'schedule'
            ? 'Announcement scheduled.'
            : 'Announcement published.',
      );
    } catch (caught) {
      if (draftWasSaved) onPartialSave();
      const message = announcementError(caught, 'The announcement could not be saved.');
      setError(draftWasSaved ? `Draft saved. ${message}` : message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionDialog
      open
      onClose={onClose}
      title={title}
      description="Write the message that appears above the Storefront navigation."
      presentation="sheet"
      size="xl"
      onSubmit={submit}
      busy={busy}
      error={error}
      isDirty={copyChanged || (intent !== 'draft' && scheduleChanged)}
      submitLabel={intentLabels[intent]}
      busyLabel="Saving…"
      submitDisabled={!copy.text || (intent === 'schedule' && !startsAt)}
    >
      <div className="space-y-4">
        <Field>
          <FieldLabel htmlFor={`${field}-message`}>Message</FieldLabel>
          <Textarea
            id={`${field}-message`}
            autoComplete="off"
            dir="auto"
            rows={3}
            required
            maxLength={announcementLimits.text}
            readOnly={!canEdit}
            disabled={busy}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <FieldDescription>Use short copy so it fits comfortably on phones.</FieldDescription>
        </Field>
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Field>
            <FieldLabel htmlFor={`${field}-label`}>Link label (optional)</FieldLabel>
            <Input
              id={`${field}-label`}
              maxLength={announcementLimits.linkLabel}
              value={label}
              readOnly={!canEdit}
              disabled={busy}
              onChange={(event) => setLabel(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${field}-href`}>Link destination</FieldLabel>
            <Input
              id={`${field}-href`}
              maxLength={announcementLimits.href}
              placeholder="/new-arrivals"
              value={href}
              readOnly={!canEdit}
              disabled={busy}
              onChange={(event) => setHref(event.target.value)}
            />
          </Field>
        </div>
        <AnnouncementPreview copy={copy} />
        {canPublish && (
          <Field>
            <FieldLabel htmlFor={`${field}-action`}>Publishing</FieldLabel>
            <NativeSelect
              id={`${field}-action`}
              className="w-full"
              value={intent}
              disabled={busy}
              onChange={(event) => setIntent(event.target.value as Intent)}
            >
              {canEdit && <NativeSelectOption value="draft">Save draft</NativeSelectOption>}
              <NativeSelectOption value="publish">Publish now</NativeSelectOption>
              <NativeSelectOption value="schedule">Schedule</NativeSelectOption>
            </NativeSelect>
            {intent === 'draft' && (
              <FieldDescription>Saving a draft leaves published copy in place.</FieldDescription>
            )}
          </Field>
        )}
        {intent !== 'draft' && (
          <ScheduleFields
            startsAt={startsAt}
            endsAt={endsAt}
            disabled={busy}
            {...(intent === 'schedule' ? { onStartChange: setStartsAt } : {})}
            onEndChange={setEndsAt}
          />
        )}
      </div>
    </ActionDialog>
  );
}
