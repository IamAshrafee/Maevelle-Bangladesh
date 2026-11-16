'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { MerchandisingApi } from '@/lib/merchandising/api';
import {
  collectionFields,
  metadataInput,
  validateCollection,
} from '@/lib/merchandising/collection-fields';
import { fieldError, operationError, writeFailure } from '@/lib/merchandising/draft';
import { CollectionMetadataFields } from './collection-fields';
import { DraftFeedback } from './feedback';
import { ConfirmAction } from './publication-actions';

export function CreateCollection({
  api,
  onCreated,
}: {
  api: MerchandisingApi;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [form, setForm] = useState(() => collectionFields());
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [uncertain, setUncertain] = useState(false);
  const [existing, setExisting] = useState<string>();
  const [review, setReview] = useState('');
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const dirty = JSON.stringify(form) !== JSON.stringify(collectionFields());
  const validation = validateCollection(form);
  const errors = attempted ? { ...validation } : {};
  const handleError = fieldError(error, 'handle');
  if (handleError) errors.handle = handleError;

  function close() {
    setOpen(false);
    setForm(collectionFields());
    setAttempted(false);
    setError(undefined);
    setUncertain(false);
    setExisting(undefined);
    setReview('');
  }

  function requestOpen(next: boolean) {
    if (next) setOpen(true);
    else if (!lock.current) {
      if (dirty) setDiscard(true);
      else close();
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (lock.current || uncertain) return;
    setAttempted(true);
    if (Object.keys(validation).length) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.createCollection(metadataInput(form));
      if (!result?.id) throw new Error('The server response was incomplete.');
      close();
      onCreated();
      router.push(`/collections/${result.id}`);
    } catch (caught) {
      if (writeFailure(caught) === 'uncertain') setUncertain(true);
      else setError(caught);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function reconcile() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const handle = form.handle.trim();
      const signal = AbortSignal.timeout(10_000);
      let page = 1;
      for (;;) {
        const result = await api.collections(
          { q: handle.slice(0, 120), page, pageSize: 48 },
          signal,
        );
        const matching = result.items.find((item) => item.handle === handle);
        if (matching) {
          setExisting(matching.id);
          setReview(
            'A collection with this handle already exists. Open it to verify the saved draft.',
          );
          break;
        }
        if (page >= result.pagination.totalPages) {
          setUncertain(false);
          setReview(
            'The directory currently has no collection with this handle. You can submit the draft again.',
          );
          break;
        }
        page++;
        if (page > 500) throw new Error('The directory could not be checked completely.');
      }
    } catch (caught) {
      setReview(operationError(caught));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={requestOpen}>
        <SheetTrigger render={<Button />}>
          <Plus aria-hidden="true" />
          New collection
        </SheetTrigger>
        <SheetContent
          className="gap-0 max-sm:h-[92dvh]"
          initialFocus={heading}
          showCloseButton={false}
        >
          <SheetHeader className="shrink-0 border-b border-border px-4 py-3">
            <SheetTitle ref={heading} tabIndex={-1}>
              New collection
            </SheetTitle>
            <SheetDescription>
              Create a private draft. Add and arrange products after saving.
            </SheetDescription>
          </SheetHeader>
          <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={create}>
            <SheetBody className="space-y-3 px-4 py-4">
              <DraftFeedback error={error} notice="" />
              {uncertain ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-warning bg-warning-subtle p-3"
                >
                  <p>
                    The server may have created this draft. Check the directory before trying again.
                  </p>
                  {existing ? (
                    <Button render={<Link href={`/collections/${existing}`} />} onClick={close}>
                      Open existing collection
                    </Button>
                  ) : (
                    <Button variant="outline" disabled={busy} onClick={() => void reconcile()}>
                      Check directory
                    </Button>
                  )}
                </div>
              ) : null}
              {review ? (
                <p className="text-sm" role="status">
                  {review}
                </p>
              ) : null}
              <CollectionMetadataFields
                value={form}
                errors={errors}
                disabled={busy || uncertain}
                onChange={(value) => {
                  setForm(value);
                  setError(undefined);
                }}
              />
            </SheetBody>
            <SheetFooter className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button variant="outline" disabled={busy} onClick={() => requestOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || uncertain}>
                {busy ? 'Working…' : 'Create draft'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      <ConfirmAction
        title="Discard new collection?"
        description="Your unsaved collection details will be lost."
        label="Discard"
        destructive
        open={discard}
        onClose={() => setDiscard(false)}
        onConfirm={close}
      />
    </>
  );
}
