import type { Ref } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { CloseIcon, ShieldCheckIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';

export const privacyDockPlacement =
  'pointer-events-auto w-[calc(100%-1.5rem)] max-w-[24rem] self-center sm:max-w-[26rem] lg:ml-6 lg:max-w-[24.5rem] lg:self-start';

export function PrivacyChoiceNotice({
  advertisingAvailable,
  pending,
  issue,
  onSave,
  onCustomize,
  onDefer,
  surfaceRef,
}: {
  advertisingAvailable: boolean;
  pending: string;
  issue?: string | undefined;
  onSave(analytics: boolean, advertising: boolean): void;
  onCustomize(): void;
  onDefer(): void;
  surfaceRef: Ref<HTMLDivElement>;
}) {
  const busy = Boolean(pending);

  return (
    <div
      aria-labelledby="privacy-notice-title"
      className={`${privacyDockPlacement} max-h-[50dvh] overflow-y-auto overscroll-contain rounded-2xl border border-border-subtle bg-surface-container-lowest/96 p-4 text-on-surface shadow-floating backdrop-blur-md sm:p-5`}
      ref={surfaceRef}
      role="region"
    >
      {/* Header: icon + title + quiet close */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-fixed/45 text-primary"
          >
            <ShieldCheckIcon size={16} />
          </span>
          <h2
            className="font-serif text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em] text-on-surface"
            id="privacy-notice-title"
          >
            Your privacy choices
          </h2>
        </div>

        <IconButton
          aria-label="Dismiss privacy notice"
          className="-mt-1.5 -me-1.5 min-h-10 min-w-10 shrink-0 rounded-full text-on-surface-variant hover:text-on-surface"
          onClick={onDefer}
          size="sm"
          variant="ghost"
        >
          <CloseIcon size={17} />
        </IconButton>
      </div>

      {/* Concise reassuring copy */}
      {issue ? (
        <p className="mt-2.5 text-caption leading-relaxed text-on-surface" role="status">
          {issue}
        </p>
      ) : pending ? (
        <p className="mt-2.5 flex items-center gap-2 text-caption text-on-surface-variant">
          <Spinner aria-hidden="true" size="sm" />
          <span>{pending}</span>
        </p>
      ) : (
        <p className="mt-2 text-caption leading-relaxed text-on-surface-variant">
          {advertisingAvailable
            ? 'Essential cookies keep shopping working. Optional analytics and ad measurement are your choice.'
            : 'Essential cookies keep shopping working. Allow optional analytics to help us improve your experience?'}
        </p>
      )}

      {/* Clear action hierarchy */}
      {issue ? (
        <Button
          aria-haspopup="dialog"
          className="mt-3.5 min-h-10 w-full rounded-full"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onCustomize();
          }}
          size="sm"
        >
          Review choices
        </Button>
      ) : (
        <div className="mt-3.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              aria-disabled={busy || undefined}
              className="min-h-10 min-w-0 rounded-full px-3 text-caption whitespace-normal aria-disabled:opacity-55"
              onClick={() => {
                if (!busy) onSave(false, false);
              }}
              size="sm"
              variant="outline"
            >
              Essentials only
            </Button>
            <Button
              aria-disabled={busy || undefined}
              className="min-h-10 min-w-0 rounded-full px-3 text-caption whitespace-normal aria-disabled:opacity-55"
              onClick={() => {
                if (!busy) onSave(true, advertisingAvailable);
              }}
              size="sm"
            >
              {advertisingAvailable ? 'Allow all' : 'Allow analytics'}
            </Button>
          </div>

          <div className="flex justify-center pt-0.5">
            <button
              aria-disabled={busy || undefined}
              aria-haspopup="dialog"
              className="inline-flex min-h-8 cursor-pointer items-center rounded-full px-3 text-caption font-medium text-on-surface-variant underline underline-offset-4 transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
              onClick={(event) => {
                if (busy) return;
                event.currentTarget.focus({ preventScroll: true });
                onCustomize();
              }}
              type="button"
            >
              Customize preferences
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
