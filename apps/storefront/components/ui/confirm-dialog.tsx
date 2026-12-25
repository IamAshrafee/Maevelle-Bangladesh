'use client';

import { useRef, useState, type ReactNode } from 'react';
import { BottomSheet } from './bottom-sheet';
import { Button, type ButtonVariant } from './button';

/**
 * Unified confirmation dialog powered by the canonical gestural BottomSheet.
 * - Mobile / touch: thumb-zone bottom sheet with swipe-to-dismiss (paused while busy)
 *   and stacked full-width buttons above the home-indicator safe area.
 * - Desktop (md+): calm centered confirmation dialog with keyboard focus on Cancel.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmDisabled = false,
  onConfirm,
  onClose,
  variant = 'danger',
  fallbackFocusId,
  placement = 'center',
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  onConfirm(): Promise<unknown>;
  onClose(): void;
  variant?: ButtonVariant;
  fallbackFocusId?: string;
  placement?: 'center' | 'bottom-sheet';
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy || confirmDisabled) return;
    setBusy(true);
    try {
      await onConfirm();
    } catch {
      /* Domain feedback retains the failure and recovery instructions. */
    } finally {
      setBusy(false);
      onClose();
    }
  }

  const isBottomSheetAlways = placement === 'bottom-sheet';

  return (
    <BottomSheet
      ariaBusy={busy}
      contentClassName="px-4 py-4 text-body-md text-on-surface-variant break-words sm:px-6"
      desktopVariant="center"
      dismissDisabled={busy}
      fallbackFocusId={fallbackFocusId}
      footer={
        <div
          className={
            isBottomSheetAlways
              ? 'flex flex-col-reverse gap-2 md:flex-row md:justify-end'
              : 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'
          }
        >
          <Button
            className="rounded-full"
            disabled={busy}
            onClick={onClose}
            ref={cancelRef}
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="rounded-full"
            disabled={confirmDisabled}
            loading={busy}
            loadingLabel="Please wait"
            onClick={() => void confirm()}
            variant={variant}
          >
            {confirmLabel}
          </Button>
        </div>
      }
      initialFocusRef={cancelRef}
      isOpen={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      showCloseButton={!busy}
      showHandle={!busy}
      size="sm"
      title={title}
    >
      {children}
    </BottomSheet>
  );
}
