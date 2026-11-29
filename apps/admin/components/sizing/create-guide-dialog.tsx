'use client';

import { type FormEvent, useMemo, useRef, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import type {
  FitGuideKindDto,
  SizeSystemDto,
  SizingDomainDto,
  SizingSubjectTypeDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { createSizeGuide } from '@/lib/sizing/api';

export function CreateGuideDialog({
  activeDomains,
  systems,
  sizeSystemId,
  onClose,
  onCreated,
}: {
  activeDomains: readonly SizingDomainDto[];
  systems: readonly SizeSystemDto[];
  sizeSystemId?: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const initialSystem = systems.find(
    (system) => system.status === 'ACTIVE' && system.id === sizeSystemId,
  );
  const initialDomain =
    activeDomains.find((domain) => domain.id === initialSystem?.sizingDomainId) ?? activeDomains[0];
  const lock = useRef(false);
  const previous = useRef<{ fingerprint: string; key: string } | null>(null);
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createDomainId, setCreateDomainId] = useState(initialDomain?.id ?? '');
  const [createSystemId, setCreateSystemId] = useState(initialSystem?.id ?? '');
  const [createKind, setCreateKind] = useState<FitGuideKindDto>('CUSTOM_FIT_GUIDE');
  const [createMeasurementBasis, setCreateMeasurementBasis] = useState<SizingSubjectTypeDto>(
    initialDomain?.subjectType ?? 'PRODUCT',
  );
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');

  const createSystems = useMemo(
    () => systems.filter((s) => s.status === 'ACTIVE' && s.sizingDomainId === createDomainId),
    [createDomainId, systems],
  );

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty: Boolean(createName.trim() || createDescription.trim()),
    isSubmitting: createBusy,
    onClose,
    confirmTitle: 'Discard size guide details?',
    confirmDescription: 'Any details entered for this new guide will be lost.',
  });

  async function handleCreateGuide(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    if (!createName.trim() || !createDomainId) {
      setCreateError('Guide name and sizing domain are required.');
      return;
    }

    lock.current = true;
    setCreateBusy(true);
    setCreateError('');
    try {
      const description = createDescription.trim();
      const input = {
        name: createName.trim(),
        sizingDomainId: createDomainId,
        kind: createKind,
        measurementBasis: createMeasurementBasis,
        ...(description ? { description } : {}),
        ...(createSystemId ? { sizeSystemId: createSystemId } : {}),
      };
      const fingerprint = JSON.stringify(input);
      if (previous.current?.fingerprint !== fingerprint) {
        previous.current = { fingerprint, key: crypto.randomUUID() };
      }
      const created = await createSizeGuide(input, previous.current.key);
      onCreated(created.id);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Could not create size guide.');
    } finally {
      lock.current = false;
      setCreateBusy(false);
    }
  }

  return (
    <>
      <Sheet open onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle>Create Size Guide</SheetTitle>
            <SheetDescription className="text-xs">
              A blank chart draft will be created. You can define size rows and measurements in the
              studio.
            </SheetDescription>
          </SheetHeader>
          <form onSubmit={handleCreateGuide} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {createError ? (
                <div
                  role="alert"
                  className="rounded-md bg-destructive/10 p-3 text-xs text-destructive"
                >
                  {createError}
                </div>
              ) : null}

              <label className="block text-xs font-medium text-foreground">
                Guide Title
                <Input
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  required
                  placeholder="e.g. Women's Standard Lawn Kurti, Men's Slim Panjabi"
                  className="mt-1 h-9 text-xs"
                />
              </label>

              <label className="block text-xs font-medium text-foreground">
                Guide type
                <NativeSelect
                  value={createKind}
                  onChange={(event) => setCreateKind(event.target.value as FitGuideKindDto)}
                  className="mt-1 h-9 bg-card text-xs"
                >
                  <option value="APPAREL_SIZE_CHART">Apparel size chart</option>
                  <option value="FOOTWEAR_SIZE_CHART">Footwear size chart</option>
                  <option value="WEARABLE_FIT_GUIDE">Wearable fit guide</option>
                  <option value="CUSTOM_FIT_GUIDE">Custom fit guide</option>
                </NativeSelect>
              </label>

              <label className="block text-xs font-medium text-foreground">
                Sizing Domain
                <NativeSelect
                  value={createDomainId}
                  onChange={(e) => {
                    setCreateDomainId(e.target.value);
                    setCreateSystemId('');
                    setCreateMeasurementBasis(
                      activeDomains.find((domain) => domain.id === e.target.value)?.subjectType ??
                        'PRODUCT',
                    );
                  }}
                  required
                  className="mt-1 h-9 text-xs bg-card"
                >
                  <option value="" disabled>
                    Choose a sizing domain
                  </option>
                  {activeDomains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.subjectType})
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="block text-xs font-medium text-foreground">
                Measurements describe
                <NativeSelect
                  value={createMeasurementBasis}
                  onChange={(event) =>
                    setCreateMeasurementBasis(event.target.value as SizingSubjectTypeDto)
                  }
                  className="mt-1 h-9 bg-card text-xs"
                >
                  <option value="BODY">The customer&apos;s body</option>
                  <option value="GARMENT">The physical garment</option>
                  <option value="PRODUCT">The wearable Product</option>
                </NativeSelect>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  This wording is shown to customers and is independent from the technical domain.
                </span>
              </label>

              <label className="block text-xs font-medium text-foreground">
                Canonical Size System{' '}
                <span className="text-muted-foreground font-normal">(optional)</span>
                <NativeSelect
                  value={createSystemId}
                  onChange={(e) => setCreateSystemId(e.target.value)}
                  className="mt-1 h-9 text-xs bg-card"
                >
                  <option value="">No system binding (Unbound custom chart)</option>
                  {createSystems.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.regionCode ? `· ${s.regionCode}` : ''}
                    </option>
                  ))}
                </NativeSelect>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Bind a system when your rows map to canonical definitions (e.g. S/M/L, 38/40/42).
                </span>
              </label>

              <label className="block text-xs font-medium text-foreground">
                Description <span className="text-muted-foreground font-normal">(optional)</span>
                <textarea
                  rows={2}
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  placeholder="Who should use this guide and for which apparel types?"
                  className="mt-1 w-full rounded-md border border-input bg-card p-2 text-xs outline-none focus:border-ring"
                />
              </label>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={createBusy}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={createBusy || !createName.trim() || !createDomainId}
              >
                {createBusy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                <span>Create & Open Guide</span>
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {discardConfirmDialog}
    </>
  );
}
