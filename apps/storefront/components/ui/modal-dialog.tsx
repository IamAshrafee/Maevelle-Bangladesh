'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import { IconButton } from './icon-button';

/** Native modality and focus restoration for multi-control workflows at every width. */
export function ModalDialog({
  id,
  open,
  title,
  description,
  children,
  onClose,
  fallbackFocusSelector,
}: {
  id?: string | undefined;
  open: boolean;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  onClose(): void;
  fallbackFocusSelector?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId(),
    descriptionId = useId();
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    element.scrollTop = 0;
    element.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      element.close();
      queueMicrotask(() => {
        if (document.querySelector('dialog[open]')) return;
        if (
          previous instanceof HTMLElement &&
          previous !== document.body &&
          previous !== document.documentElement &&
          previous.isConnected &&
          previous.getClientRects().length
        )
          previous.focus({ preventScroll: true });
        else if (fallbackFocusSelector)
          [...document.querySelectorAll<HTMLElement>(fallbackFocusSelector)]
            .find((e) => e.getClientRects().length)
            ?.focus({ preventScroll: true });
      });
    };
  }, [open, fallbackFocusSelector]);
  return (
    <dialog
      ref={dialog}
      id={id}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className="pointer-events-auto fixed inset-x-0 top-auto bottom-0 m-0 max-h-[calc(100dvh-max(1rem,env(safe-area-inset-top)))] w-full max-w-none overflow-y-auto overscroll-contain wrap-anywhere rounded-t-2xl border border-border bg-surface-container-lowest px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-on-surface shadow-modal backdrop:bg-scrim sm:inset-0 sm:m-auto sm:w-11/12 sm:max-w-lg sm:rounded-2xl sm:p-6"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
          ),
        ].filter((control) => control.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <h2
          id={titleId}
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 font-sans text-xl font-semibold text-balance"
        >
          {title}
        </h2>
        <IconButton aria-label={`Close ${title.toLowerCase()}`} variant="ghost" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      {description ? (
        <div id={descriptionId} className="text-body-sm text-on-surface-variant">
          {description}
        </div>
      ) : null}
      <div className="mt-4">{children}</div>
    </dialog>
  );
}
