'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import { IconButton } from './icon-button';
import { shouldDismissSheetSwipe } from './sheet-swipe';

/** Native modality and focus restoration for multi-control workflows at every width. */
export function ModalDialog({
  id,
  open,
  title,
  description,
  children,
  onClose,
  fallbackFocusSelector,
  placement = 'center',
  footer,
  headingId,
  swipeToClose = false,
}: {
  id?: string | undefined;
  open: boolean;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  onClose(): void;
  fallbackFocusSelector?: string;
  placement?: 'center' | 'responsive-sheet';
  footer?: ReactNode;
  headingId?: string;
  swipeToClose?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const generatedTitleId = useId(),
    descriptionId = useId();
  const titleId = headingId ?? generatedTitleId;
  const sheet = placement === 'responsive-sheet';
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    element.scrollTop = 0;
    element.showModal();
    heading.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    if (sheet) document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      if (sheet) document.body.style.overflow = overflow;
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
  }, [open, fallbackFocusSelector, sheet]);
  return (
    <dialog
      ref={dialog}
      id={id}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={
        sheet
          ? 'fixed inset-x-0 top-auto bottom-0 m-0 max-h-[90dvh] w-full max-w-none translate-y-full overflow-hidden rounded-t-2xl border border-border bg-surface-container-lowest text-on-surface shadow-modal open:flex open:translate-y-0 flex-col backdrop:bg-scrim [@media(min-width:48rem)_and_(min-height:36.001rem)]:inset-y-0 [@media(min-width:48rem)_and_(min-height:36.001rem)]:start-auto [@media(min-width:48rem)_and_(min-height:36.001rem)]:end-0 [@media(min-width:48rem)_and_(min-height:36.001rem)]:h-dvh [@media(min-width:48rem)_and_(min-height:36.001rem)]:max-h-none [@media(min-width:48rem)_and_(min-height:36.001rem)]:max-w-md [@media(min-width:48rem)_and_(min-height:36.001rem)]:rounded-none [@media(min-width:48rem)_and_(min-height:36.001rem)]:translate-x-full [@media(min-width:48rem)_and_(min-height:36.001rem)]:translate-y-0 [@media(min-width:48rem)_and_(min-height:36.001rem)]:open:translate-x-0 [@media(max-height:36rem)]:overflow-y-auto [@media(max-height:36rem)]:overscroll-contain motion-safe:transition-[translate,display,overlay] motion-safe:transition-discrete motion-safe:duration-150 motion-safe:starting:open:translate-y-full motion-safe:[@media(min-width:48rem)_and_(min-height:36.001rem)]:starting:open:translate-x-full motion-safe:[@media(min-width:48rem)_and_(min-height:36.001rem)]:starting:open:translate-y-0'
          : 'pointer-events-auto fixed inset-x-0 top-auto bottom-0 m-0 max-h-[calc(100dvh-max(1rem,env(safe-area-inset-top)))] w-full max-w-none overflow-y-auto overscroll-contain wrap-anywhere rounded-t-3xl border border-border-subtle bg-surface-container-lowest px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-on-surface shadow-modal backdrop:bg-scrim sm:inset-0 sm:m-auto sm:w-11/12 sm:max-w-lg sm:rounded-2xl sm:p-6'
      }
      onClick={(event) => {
        if (sheet && event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (
          event.key !== 'Tab' ||
          !(event.target instanceof HTMLElement) ||
          event.target.closest('dialog') !== event.currentTarget
        )
          return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]',
          ),
        ].filter((control) => control.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === heading.current)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      {sheet && swipeToClose && (
        <div
          aria-hidden="true"
          className="flex h-7 shrink-0 touch-none items-center justify-center [@media(min-width:48rem)_and_(min-height:36.001rem)]:hidden"
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch' || !event.isPrimary) return;
            swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            const start = swipe.current;
            swipe.current = null;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (shouldDismissSheetSwipe(dx, dy)) onClose();
          }}
          onPointerCancel={() => {
            swipe.current = null;
          }}
        >
          <span className="h-1 w-10 rounded-full bg-outline-variant" />
        </div>
      )}
      <header
        className={
          sheet
            ? 'flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle py-3 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] [@media(min-width:48rem)_and_(min-height:36.001rem)]:pt-[max(0.75rem,env(safe-area-inset-top,0px))]'
            : 'flex items-center justify-between gap-3'
        }
      >
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            ref={heading}
            tabIndex={-1}
            className={
              sheet
                ? 'font-serif text-2xl font-semibold text-balance'
                : 'font-serif text-[1.375rem] leading-tight font-semibold tracking-[-0.015em] text-balance'
            }
          >
            {title}
          </h2>
          {sheet && description ? (
            <div id={descriptionId} className="mt-1 text-body-sm text-on-surface-variant">
              {description}
            </div>
          ) : null}
        </div>
        <IconButton aria-label={`Close ${title.toLowerCase()}`} variant="ghost" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      {!sheet && description ? (
        <div id={descriptionId} className="mt-1.5 text-caption leading-relaxed text-on-surface-variant">
          {description}
        </div>
      ) : null}
      <div
        className={
          sheet
            ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] [@media(max-height:36rem)]:flex-none [@media(max-height:36rem)]:overflow-visible'
            : 'mt-4'
        }
      >
        {children}
      </div>
      {footer}
    </dialog>
  );
}
