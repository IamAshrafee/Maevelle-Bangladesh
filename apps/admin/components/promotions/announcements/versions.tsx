'use client';

import { useId, useState } from 'react';
import type { AdminAnnouncementDto, AnnouncementCopy } from '@maevelle/contracts';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { AnnouncementPreview } from './preview';
import { formatAnnouncementDate } from './time';

export type AnnouncementVersionsTarget = { item: AdminAnnouncementDto; isVisible: boolean };

type Version = {
  key: 'published' | 'draft' | 'scheduled';
  title: string;
  copy: AnnouncementCopy | undefined;
  startsAt?: string | undefined;
  endsAt?: string | null | undefined;
};

export function AnnouncementVersions({
  target,
  onClose,
}: {
  target: AnnouncementVersionsTarget;
  onClose: () => void;
}) {
  const { item, isVisible } = target;
  const id = useId();
  const versions: Version[] = [
    {
      key: 'published',
      title: isVisible ? 'Live copy' : 'Published copy',
      copy: item.publication?.copy,
      startsAt: item.publication?.startsAt,
      endsAt: item.publication?.endsAt,
    },
    { key: 'draft', title: 'Saved draft', copy: item.draft },
    {
      key: 'scheduled',
      title: 'Scheduled copy',
      copy: item.scheduledPublication?.copy,
      startsAt: item.scheduledPublication?.startsAt,
      endsAt: item.scheduledPublication?.endsAt,
    },
  ];
  const [selected, setSelected] = useState(isVisible ? 'published' : 'draft');
  const preview = versions.find(({ key }) => key === selected)?.copy ?? item.draft;

  return (
    <ActionDialog
      open
      onClose={onClose}
      title="Compare announcement copy"
      size="xl"
      description="Review the saved versions and preview each in the Storefront strip."
      cancelLabel="Done"
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {versions.map((version) => (
            <section
              key={version.key}
              className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-3"
            >
              <h3 className="text-sm font-semibold">{version.title}</h3>
              {version.copy ? (
                <>
                  <p dir="auto" className="text-sm [overflow-wrap:anywhere]">
                    {version.copy.text}
                  </p>
                  {version.copy.link && (
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {version.copy.link.label}{' '}
                      <span className="block">{version.copy.link.href}</span>
                    </p>
                  )}
                  {version.startsAt && (
                    <p className="text-xs text-muted-foreground">
                      Starts <VersionDate value={version.startsAt} />
                    </p>
                  )}
                  {version.endsAt && (
                    <p className="text-xs text-muted-foreground">
                      Ends <VersionDate value={version.endsAt} />
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">None</p>
              )}
            </section>
          ))}
        </div>
        <Field>
          <FieldLabel htmlFor={id}>Preview version</FieldLabel>
          <NativeSelect
            id={id}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            {versions
              .filter(({ copy }) => copy)
              .map(({ key, title }) => (
                <NativeSelectOption key={key} value={key}>
                  {title}
                </NativeSelectOption>
              ))}
          </NativeSelect>
        </Field>
        <AnnouncementPreview copy={preview} />
      </div>
    </ActionDialog>
  );
}

function VersionDate({ value }: { value: string }) {
  return (
    <time dateTime={value} className="font-mono tabular-nums">
      {formatAnnouncementDate(value)} (BDT)
    </time>
  );
}
