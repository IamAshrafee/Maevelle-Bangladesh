import type { Ref } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { CloseIcon, ShieldCheckIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import { Surface } from '@/components/ui/surface';

export const privacyDockPlacement =
  'pointer-events-auto w-[calc(100%-1.5rem)] max-w-sm self-center lg:ml-6 lg:self-start';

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
    <Surface
      aria-labelledby="privacy-notice-title"
      className={`${privacyDockPlacement} max-h-[48dvh] overflow-y-auto overscroll-contain px-3 pt-1 pb-3`}
      ref={surfaceRef}
      role="region"
      variant="raised"
    >
      <div className="flex flex-wrap items-center gap-x-1.5">
        <div className="me-auto flex min-w-0 items-center gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-subtle text-primary">
            <ShieldCheckIcon size={15} />
          </span>
          <h2 className="font-sans text-body-md font-semibold" id="privacy-notice-title">
            Privacy choices
          </h2>
        </div>
        {!issue ? (
          <Button
            aria-disabled={busy || undefined}
            aria-haspopup="dialog"
            className="min-h-11 px-2.5 aria-disabled:opacity-55"
            onClick={(event) => {
              if (busy) return;
              event.currentTarget.focus({ preventScroll: true });
              onCustomize();
            }}
            size="sm"
          >
            Customize
          </Button>
        ) : null}
        <IconButton
          aria-label="Dismiss privacy notice"
          className="-me-1 min-h-11 min-w-11 text-on-surface-variant"
          onClick={onDefer}
          size="sm"
          variant="ghost"
        >
          <CloseIcon size={18} />
        </IconButton>
      </div>
      {issue ? (
        <p className="text-body-sm text-on-surface" role="status">
          {issue}
        </p>
      ) : pending ? (
        <p className="flex items-center gap-2 text-body-sm text-on-surface-variant">
          <Spinner aria-hidden="true" size="sm" />
          {pending}
        </p>
      ) : (
        <p className="text-body-sm text-on-surface-variant">
          {advertisingAvailable
            ? 'Analytics and ad measurement are optional.'
            : 'Optional analytics helps us improve the store.'}
        </p>
      )}
      {issue ? (
        <Button
          className="mt-2 w-full"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onCustomize();
          }}
          aria-haspopup="dialog"
        >
          Review choices
        </Button>
      ) : (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <Button
            aria-disabled={busy || undefined}
            className="min-h-11 min-w-0 px-2 py-2 whitespace-normal aria-disabled:opacity-55"
            onClick={() => {
              if (!busy) onSave(false, false);
            }}
            variant="tonal"
            size="sm"
          >
            Essentials only
          </Button>
          <Button
            aria-disabled={busy || undefined}
            className="min-h-11 min-w-0 px-2 py-2 whitespace-normal aria-disabled:opacity-55"
            onClick={() => {
              if (!busy) onSave(true, advertisingAvailable);
            }}
            variant="tonal"
            size="sm"
          >
            {advertisingAvailable ? 'Allow optional measurement' : 'Allow analytics'}
          </Button>
        </div>
      )}
    </Surface>
  );
}
