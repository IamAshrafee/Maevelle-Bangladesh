/**
 * Reference-counted, ScrollMemory-safe body scroll lock for overlays and stacked sheets.
 *
 * Intentionally avoids `body { position: fixed }` because pinning `<body>` breaks iOS Safari
 * `visualViewport` keyboard offsets and interferes with `ScrollMemoryObserver` scrollY truth.
 * Combined with non-passive `touchmove` containment on the sheet overlay and
 * `overscroll-behavior: contain` on scrollable sheet bodies, this prevents background jumps
 * and iOS Safari scroll bleed-through cleanly even when multiple sheets stack.
 */

const activeOwners = new Set<string>();

let savedBodyOverflow = '';
let savedRootOverflow = '';
let savedBodyPaddingRight = '';
let savedBodyOverscroll = '';
let savedRootOverscroll = '';
let applied = false;

function applyLock(): void {
  if (applied || typeof document === 'undefined' || typeof window === 'undefined') return;
  const body = document.body;
  const root = document.documentElement;

  savedBodyOverflow = body.style.overflow;
  savedRootOverflow = root.style.overflow;
  savedBodyPaddingRight = body.style.paddingRight;
  savedBodyOverscroll = body.style.overscrollBehavior;
  savedRootOverscroll = root.style.overscrollBehavior;

  const scrollbarWidth = Math.max(0, window.innerWidth - root.clientWidth);
  if (scrollbarWidth > 0) {
    const computedPadding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${computedPadding + scrollbarWidth}px`;
  }

  body.style.overflow = 'hidden';
  root.style.overflow = 'hidden';
  body.style.overscrollBehavior = 'none';
  root.style.overscrollBehavior = 'none';
  root.dataset.sheetOpen = 'true';
  applied = true;
}

function releaseLock(): void {
  if (!applied || typeof document === 'undefined') return;
  const body = document.body;
  const root = document.documentElement;

  body.style.overflow = savedBodyOverflow;
  root.style.overflow = savedRootOverflow;
  body.style.paddingRight = savedBodyPaddingRight;
  body.style.overscrollBehavior = savedBodyOverscroll;
  root.style.overscrollBehavior = savedRootOverscroll;
  delete root.dataset.sheetOpen;
  applied = false;
}

/**
 * Acquires the global scroll lock for a unique overlay owner token.
 * Returns an idempotent release callback that restores scroll only after the last owner exits.
 */
export function acquireScrollLock(ownerId: string): () => void {
  const wasEmpty = activeOwners.size === 0;
  activeOwners.add(ownerId);
  if (wasEmpty) {
    applyLock();
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeOwners.delete(ownerId);
    if (activeOwners.size === 0) {
      releaseLock();
    }
  };
}

/** Returns the count of currently active scroll-lock owners. */
export function getActiveScrollLockCount(): number {
  return activeOwners.size;
}

/** Clears all lock owners and restores styles (intended strictly for unit tests). */
export function resetScrollLocksForTesting(): void {
  activeOwners.clear();
  releaseLock();
}
