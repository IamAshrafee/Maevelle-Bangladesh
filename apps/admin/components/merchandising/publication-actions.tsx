'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { ReleaseAction } from '@/lib/merchandising/api';

export function ConfirmAction({
  title,
  description,
  label,
  destructive,
  open,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  destructive?: boolean;
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <AlertDialogContent className="max-w-[calc(100%-2rem)]">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Cancel</AlertDialogCancel>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {label}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function PublicationActions({
  name,
  revision,
  published,
  disabled,
  unavailable,
  archive,
  withdrawCopy,
  onAction,
}: {
  name: string;
  revision: number;
  published: boolean;
  disabled: boolean;
  unavailable?: boolean;
  archive?: boolean;
  withdrawCopy?: string;
  onAction: (action: ReleaseAction) => void;
}) {
  const [confirm, setConfirm] = useState<ReleaseAction>();
  const label =
    confirm === 'archive' ? 'Archive' : confirm === 'unpublish' ? 'Withdraw' : 'Publish';
  const copy =
    confirm === 'archive'
      ? 'Archiving is permanent. Any public release will be withdrawn, and this collection can no longer be edited or published.'
      : confirm === 'unpublish'
        ? (withdrawCopy ??
          'The public release will be removed. You can still edit and publish the saved draft.')
        : `Publish saved revision ${revision}? This replaces the current public configuration for this item.`;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button disabled={disabled || unavailable} onClick={() => setConfirm('publish')}>
          Publish
        </Button>
        {published ? (
          <Button variant="outline" disabled={disabled} onClick={() => setConfirm('unpublish')}>
            Withdraw
          </Button>
        ) : null}
        {archive ? (
          <Button
            variant="outline"
            className="text-destructive"
            disabled={disabled}
            onClick={() => setConfirm('archive')}
          >
            Archive
          </Button>
        ) : null}
      </div>
      <ConfirmAction
        title={`${label} ${name}?`}
        description={copy}
        label={label}
        destructive={confirm !== 'publish'}
        open={Boolean(confirm)}
        onClose={() => setConfirm(undefined)}
        onConfirm={() => {
          if (confirm) onAction(confirm);
        }}
      />
    </>
  );
}
