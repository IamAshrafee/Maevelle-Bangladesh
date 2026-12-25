'use client';

import { type ReactNode } from 'react';
import { BottomSheet } from './bottom-sheet';

/**
 * Unified responsive modal & sheet wrapper powered by the canonical gestural BottomSheet.
 * - Mobile / touch: bottom-anchored gestural sheet with drag handle, velocity flick dismissal,
 *   scroll-to-drag handoff, keyboard-aware viewport sizing, and safe-area padding.
 * - Desktop: centered dialog (`placement="center"`) or right-hand side drawer (`placement="responsive-sheet"`).
 */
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
  swipeToClose = true,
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
  const isSide = placement === 'responsive-sheet';

  return (
    <BottomSheet
      contentClassName="px-4 py-4 sm:px-6 sm:py-5"
      desktopVariant={isSide ? 'side' : 'center'}
      fallbackFocusSelector={fallbackFocusSelector}
      footer={footer}
      headingId={headingId}
      id={id}
      isOpen={open}
      onClose={onClose}
      showHandle={swipeToClose || !isSide}
      size="md"
      subtitle={description}
      title={title}
    >
      {children}
    </BottomSheet>
  );
}
