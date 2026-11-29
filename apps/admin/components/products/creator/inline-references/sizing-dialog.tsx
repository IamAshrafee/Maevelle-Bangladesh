'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import type {
  AdminSizingWorkspaceDto,
  SizeDefinitionDto,
  SizeGuideDetailDto,
  SizeSystemDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { CreateGuideDialog } from '@/components/sizing/create-guide-dialog';
import {
  SizeStandardDialog,
  SystemStandardDialog,
} from '@/components/sizing/standards/standards-dialogs';
import { createSizeDefinition, createSizeSystem, fetchSizingWorkspace } from '@/lib/sizing/api';

const GuideStudio = dynamic(
  () =>
    import('@/components/sizing/guide-detail/size-guide-detail-console').then(
      (module) => module.SizeGuideStudioConsole,
    ),
  {
    loading: () => (
      <p className="p-4 text-sm" role="status">
        Loading guide editor…
      </p>
    ),
  },
);

interface SizingProps {
  kind: 'size' | 'system' | 'guide';
  selectedSystem: string;
  guideId: string;
  guideError: string;
  onStartNewGuide: () => void;
  onGuideCreated: (id: string) => void;
  onGuide: (guide: SizeGuideDetailDto) => void;
  onSystem: (system: SizeSystemDto) => void;
  onSize: (size: SizeDefinitionDto) => void;
  onClose: () => void;
}

export function SizingReferenceDialog(props: SizingProps) {
  const { kind, guideId, onGuide, onClose } = props;
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const onPendingChange = useCallback((isSaving: boolean, hasChanges: boolean) => {
    setSaving(isSaving);
    setDirty(hasChanges);
  }, []);
  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty: dirty,
    isSubmitting: saving,
    onClose,
    confirmTitle: 'Close the size guide editor?',
    confirmDescription:
      'The guide and saved measurements will be available when you reopen it. Unsaved notes will be lost.',
  });

  if (kind === 'guide' && guideId) {
    return (
      <>
        <Sheet open onOpenChange={handleOpenChange}>
          <SheetContent className="gap-0 p-0 max-sm:h-dvh max-sm:max-h-dvh sm:max-w-[min(72rem,95vw)]">
            <SheetHeader className="shrink-0 border-b border-border pr-12">
              <SheetTitle>Size guide editor</SheetTitle>
              <SheetDescription>
                Enter measurements, review publication, and use the guide in this product.
              </SheetDescription>
            </SheetHeader>
            {props.guideError ? (
              <p className="px-4 py-2 text-sm text-destructive" role="alert">
                {props.guideError}
              </p>
            ) : null}
            <SheetBody className="p-0">
              <div className="px-4 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving || dirty}
                  onClick={props.onStartNewGuide}
                >
                  Start another guide
                </Button>
              </div>
              <GuideStudio key={guideId} embedded={{ guideId, onUse: onGuide, onPendingChange }} />
            </SheetBody>
          </SheetContent>
        </Sheet>
        {discardConfirmDialog}
      </>
    );
  }
  return <SizingCreateForm {...props} />;
}

function SizingCreateForm({
  kind,
  selectedSystem,
  onGuideCreated,
  onSystem,
  onSize,
  onClose,
}: SizingProps) {
  const [workspace, setWorkspace] = useState<AdminSizingWorkspaceDto>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [useExisting, setUseExisting] = useState<() => void>();
  const [needsCheck, setNeedsCheck] = useState(false);
  const lock = useRef(false);
  const pending = useRef<{ code: string; parentId: string; id?: string } | null>(null);

  useEffect(() => {
    let active = true;
    void fetchSizingWorkspace()
      .then((data) => {
        if (active) setWorkspace(data);
      })
      .catch((caught: unknown) => {
        if (active)
          setError(
            caught instanceof Error ? caught.message : 'Sizing options could not be loaded.',
          );
      });
    return () => {
      active = false;
    };
  }, [retry]);

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (lock.current) return;
    const form = event ? new FormData(event.currentTarget) : null;
    if (!form && !pending.current) return;
    const code = pending.current?.code ?? String(form?.get('code') ?? '').trim();
    const parentId =
      pending.current?.parentId ??
      String(form?.get(kind === 'system' ? 'sizingDomainId' : 'sizeSystemId') ?? '');
    if (!code || !parentId) return;
    const checking = Boolean(pending.current);
    lock.current = true;
    setBusy(true);
    setError('');
    setUseExisting(undefined);
    try {
      const locate = (data: AdminSizingWorkspaceDto, id?: string) => {
        if (kind === 'system') {
          const match = data.systems.find(
            (item) =>
              item.status === 'ACTIVE' &&
              item.sizingDomainId === parentId &&
              (id ? item.id === id : item.code === code),
          );
          return match && (() => onSystem(match));
        }
        const match = data.sizeDefinitions.find(
          (item) =>
            item.status === 'ACTIVE' &&
            item.sizeSystemId === parentId &&
            (id ? item.id === id : item.code === code),
        );
        return match && (() => onSize(match));
      };
      const match = locate(await fetchSizingWorkspace(), pending.current?.id);
      if (match) {
        if (pending.current?.id) match();
        else {
          setUseExisting(() => match);
          setError('An active option with this code already exists.');
        }
        pending.current = null;
        setNeedsCheck(false);
        return;
      }
      if (checking) {
        if (pending.current?.id) {
          setError('The saved option is currently unavailable. Check again.');
          return;
        }
        pending.current = null;
        setNeedsCheck(false);
        setError('No active option was found. Review the details before trying again.');
        return;
      }
      if (!form) return;
      pending.current = { code, parentId };
      const regionCode = String(form.get('regionCode') ?? '').trim();
      const result =
        kind === 'system'
          ? await createSizeSystem({
              sizingDomainId: parentId,
              code,
              name: String(form.get('name') ?? '').trim(),
              ...(regionCode ? { regionCode } : {}),
            })
          : await createSizeDefinition({
              sizeSystemId: parentId,
              code,
              label: String(form.get('label') ?? '').trim(),
              sortOrder: Number(form.get('sortOrder') ?? 0),
            });
      pending.current.id = result.id;
      const use = locate(await fetchSizingWorkspace(), result.id);
      if (!use) throw new Error('The option was saved but could not be loaded.');
      pending.current = null;
      use();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The sizing option could not be saved.');
      setNeedsCheck(Boolean(pending.current));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const activeDomains = workspace?.domains.filter((domain) => domain.status === 'ACTIVE') ?? [];
  const activeSystems = workspace?.systems.filter((system) => system.status === 'ACTIVE') ?? [];
  const selected = activeSystems.find((system) => system.id === selectedSystem);

  if (
    !workspace ||
    (kind !== 'size' && !activeDomains.length) ||
    (kind === 'size' && !activeSystems.length)
  ) {
    return (
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <SheetContent>
          <SheetHeader>
            <SheetTitle>
              {kind === 'guide'
                ? 'Create size guide'
                : kind === 'system'
                  ? 'Create size system'
                  : 'Add standard size'}
            </SheetTitle>
            <SheetDescription>
              {error ||
                (!workspace
                  ? 'Loading sizing options…'
                  : kind === 'size'
                    ? 'Create a technical size system before adding a standardized size.'
                    : 'An active sizing domain is required. Create one in Sizing Standards.')}
            </SheetDescription>
          </SheetHeader>
          {error ? (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => {
                setError('');
                setRetry((value) => value + 1);
              }}
            >
              Retry
            </Button>
          ) : null}
        </SheetContent>
      </Sheet>
    );
  }
  if (kind === 'guide')
    return (
      <CreateGuideDialog
        activeDomains={activeDomains}
        systems={activeSystems}
        sizeSystemId={selectedSystem}
        onCreated={onGuideCreated}
        onClose={onClose}
      />
    );
  const openChange = (open: boolean) => {
    if (!open && !lock.current) onClose();
  };
  const recoveryAction = useExisting ? (
    <Button type="button" variant="outline" onClick={useExisting}>
      Use existing
    </Button>
  ) : needsCheck ? (
    <Button type="button" variant="outline" disabled={busy} onClick={() => void save()}>
      Check whether it was saved
    </Button>
  ) : null;

  return kind === 'system' ? (
    <SystemStandardDialog
      systemModalOpen
      setSystemModalOpen={openChange}
      editingSystem={null}
      activeDomains={activeDomains}
      systemParentDomainId={selected?.sizingDomainId ?? activeDomains[0]?.id ?? ''}
      onSaveSystem={(event) => void save(event)}
      error={error}
      saving={busy}
      selectOnCreate
      recoveryAction={recoveryAction}
    />
  ) : (
    <SizeStandardDialog
      sizeModalOpen
      setSizeModalOpen={openChange}
      editingSize={null}
      activeSystems={activeSystems}
      sizeParentSystemId={selected?.id ?? activeSystems[0]?.id ?? ''}
      onSaveSize={(event) => void save(event)}
      error={error}
      saving={busy}
      selectOnCreate
      recoveryAction={recoveryAction}
    />
  );
}
