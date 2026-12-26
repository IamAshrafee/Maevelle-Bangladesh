'use client';

import { useState, useRef, type DragEvent, type ChangeEvent } from 'react';
import { cx } from '@/components/ui/classnames';
import { CheckIcon, CloseIcon, ImageIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { Spinner } from '@/components/ui/spinner';

export interface UploadedMediaItem {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string;
  readonly assetId?: string | undefined;
  readonly status: 'pending' | 'uploading' | 'processing' | 'ready' | 'error';
  readonly progress?: number | undefined;
  readonly errorMessage?: string | undefined;
}

export interface ReviewMediaUploaderProps {
  readonly organizationId: string;
  readonly accessToken: string;
  readonly mediaItems: readonly UploadedMediaItem[];
  readonly onMediaItemsChange: (items: readonly UploadedMediaItem[]) => void;
  readonly maxItems?: number | undefined;
  readonly disabled?: boolean | undefined;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ReviewMediaUploader({
  organizationId,
  accessToken,
  mediaItems,
  onMediaItemsChange,
  maxItems = 5,
  disabled = false,
}: ReviewMediaUploaderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [generalError, setGeneralError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canAddMore = mediaItems.length < maxItems && !disabled;

  async function processAndUploadFile(file: File, itemId: string) {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      updateItem(itemId, {
        status: 'error',
        errorMessage: 'Only JPEG, PNG, or WebP images are supported.',
      });
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      updateItem(itemId, {
        status: 'error',
        errorMessage: `Photo exceeds the 5 MB limit (${formatBytes(file.size)}).`,
      });
      return;
    }

    try {
      updateItem(itemId, { status: 'uploading', progress: 20 });

      const sessionResponse = await fetch('/api/reviews/media/uploads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          accessToken,
          filename: file.name,
          mimeType: file.type,
          byteSize: file.size,
        }),
      });

      if (!sessionResponse.ok) {
        const errPayload = await sessionResponse.json().catch(() => undefined);
        throw new Error(errPayload?.error?.message ?? 'Upload authorization failed.');
      }

      const session = (await sessionResponse.json()) as {
        data: {
          sessionId: string;
          assetId: string;
          upload: {
            strategy: 'SIGNED_PUT' | 'API_PROXY';
            url: string;
            method: 'PUT';
            headers: Record<string, string>;
          };
        };
      };

      updateItem(itemId, {
        status: 'uploading',
        progress: 60,
        assetId: session.data.assetId,
      });

      const uploadHeaders = new Headers(session.data.upload.headers);
      if (session.data.upload.strategy === 'API_PROXY') {
        uploadHeaders.set('x-review-access-token', accessToken);
      }

      const uploadResponse = await fetch(session.data.upload.url, {
        method: 'PUT',
        headers: uploadHeaders,
        body: file,
      });

      if (!uploadResponse.ok) {
        throw new Error('Photo content upload failed.');
      }

      updateItem(itemId, { status: 'processing', progress: 85 });

      const completionResponse = await fetch(
        `/api/reviews/media/uploads/${session.data.sessionId}/complete`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ organizationId, accessToken }),
        },
      );

      if (!completionResponse.ok) {
        throw new Error('Upload verification failed.');
      }

      const timeoutAt = Date.now() + 60_000;
      let ready = false;

      while (Date.now() < timeoutAt) {
        const statusResponse = await fetch(
          `/api/reviews/media/${session.data.assetId}/status?organizationId=${encodeURIComponent(organizationId)}`,
          { headers: { 'x-review-access-token': accessToken }, cache: 'no-store' },
        );

        if (statusResponse.ok) {
          const statusResult = (await statusResponse.json()) as {
            data: { status: string; errorMessage: string | null };
          };

          if (statusResult.data.status === 'READY') {
            ready = true;
            break;
          }
          if (['FAILED', 'QUARANTINED'].includes(statusResult.data.status)) {
            throw new Error(statusResult.data.errorMessage ?? 'Photo failed safety inspection.');
          }
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      if (!ready) {
        throw new Error('Photo processing timed out.');
      }

      updateItem(itemId, {
        status: 'ready',
        progress: 100,
        assetId: session.data.assetId,
      });
    } catch (err) {
      updateItem(itemId, {
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Photo upload failed.',
      });
    }
  }

  function updateItem(id: string, patch: Partial<UploadedMediaItem>) {
    onMediaItemsChange(mediaItems.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function handleFiles(files: FileList | File[]) {
    setGeneralError('');
    const fileArray = Array.from(files);

    if (mediaItems.length + fileArray.length > maxItems) {
      setGeneralError(`You can attach up to ${maxItems} photos in total.`);
      return;
    }

    const newItems: UploadedMediaItem[] = fileArray.map((file) => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: URL.createObjectURL(file),
      status: 'pending',
      progress: 0,
    }));

    onMediaItemsChange([...mediaItems, ...newItems]);

    for (const item of newItems) {
      void processAndUploadFile(item.file, item.id);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (!canAddMore) return;
    if (e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
      e.target.value = '';
    }
  }

  function removeItem(id: string) {
    const item = mediaItems.find((m) => m.id === id);
    if (item?.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
    }
    onMediaItemsChange(mediaItems.filter((m) => m.id !== id));
  }

  function retryItem(item: UploadedMediaItem) {
    updateItem(item.id, { status: 'pending', errorMessage: undefined });
    void processAndUploadFile(item.file, item.id);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body-sm font-medium text-on-surface">
          Customer photos{' '}
          <span className="text-caption font-normal text-on-surface-variant/75">(Optional)</span>
        </span>
        <span className="text-caption tabular-nums text-on-surface-variant">
          {mediaItems.length} of {maxItems} photos
        </span>
      </div>

      <p className="m-0 text-caption text-on-surface-variant">
        Attach up to {maxItems} real photos (JPEG, PNG, WebP up to 5 MB each).
      </p>

      {generalError ? <Notice variant="danger">{generalError}</Notice> : null}

      {mediaItems.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {mediaItems.map((item) => (
            <div
              className={cx(
                'overflow-hidden rounded-2xl border bg-surface-container-lowest p-2',
                item.status === 'error' ? 'border-error/60' : 'border-border-subtle',
              )}
              key={item.id}
            >
              <div className="relative aspect-square overflow-hidden rounded-xl bg-surface-container-low">
                <img
                  alt={item.file.name}
                  className="size-full object-cover"
                  src={item.previewUrl}
                />

                {item.status === 'uploading' || item.status === 'processing' ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-inverse-surface/55 text-white">
                    <Spinner label="Uploading photo…" size="sm" variant="white" />
                    <span className="text-[11px] font-medium">
                      {item.status === 'uploading' ? 'Uploading…' : 'Processing…'}
                    </span>
                  </div>
                ) : null}

                {item.status === 'ready' ? (
                  <span
                    className="absolute bottom-2 left-2 flex size-6 items-center justify-center rounded-full bg-success text-white shadow-xs"
                    title="Photo verified and ready"
                  >
                    <CheckIcon aria-hidden="true" size={13} strokeWidth="2.5" />
                  </span>
                ) : null}

                <button
                  aria-label={`Remove photo ${item.file.name}`}
                  className="absolute top-1.5 right-1.5 flex size-7 cursor-pointer items-center justify-center rounded-full bg-inverse-surface/75 text-white transition-colors press-icon hover:bg-inverse-surface disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={disabled}
                  onClick={() => removeItem(item.id)}
                  type="button"
                >
                  <CloseIcon aria-hidden="true" size={13} />
                </button>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5 text-[11px]">
                <span className="truncate text-on-surface" title={item.file.name}>
                  {item.file.name}
                </span>
                <span className="shrink-0 tabular-nums text-on-surface-variant">
                  {formatBytes(item.file.size)}
                </span>
              </div>

              {item.errorMessage ? (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 px-0.5">
                  <span className="text-[11px] text-error">{item.errorMessage}</span>
                  <button
                    className="cursor-pointer text-[11px] font-semibold text-primary underline underline-offset-4"
                    onClick={() => retryItem(item)}
                    type="button"
                  >
                    Retry
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {canAddMore ? (
        <div
          aria-label="Upload photos. Click or drag and drop files here."
          className={cx(
            'flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-7 text-center transition-colors duration-150',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            isDragging
              ? 'border-primary bg-primary-fixed/20'
              : 'border-border-strong/60 bg-surface-container-low/40 hover:border-primary/60 hover:bg-surface-container-low/80',
          )}
          onClick={() => fileInputRef.current?.click()}
          onDragLeave={() => setIsDragging(false)}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDrop={handleDrop}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={0}
        >
          <input
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            multiple
            onChange={handleInputChange}
            ref={fileInputRef}
            type="file"
          />

          <div className="flex size-11 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-2xs">
            <ImageIcon aria-hidden="true" size={21} />
          </div>
          <p className="m-0 mt-3 text-body-sm text-on-surface-variant">
            <span className="font-semibold text-primary">Click to upload photos</span> or drag and
            drop
          </p>
          <span className="mt-1 text-caption text-on-surface-variant/80">
            JPEG, PNG, WebP up to 5 MB
          </span>
        </div>
      ) : null}
    </div>
  );
}
