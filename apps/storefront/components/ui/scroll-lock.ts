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

const COMPENSATION_VAR = '--storefront-scrollbar-compensation';

let savedBodyOverflow = '';
let savedRootOverflow = '';
let savedBodyPaddingRight = '';
let savedBodyOverscroll = '';
let savedRootOverscroll = '';
let savedCompensationVar = '';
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
  savedCompensationVar = root.style.getPropertyValue(COMPENSATION_VAR);

  // Measure the actual clientWidth delta caused by locking overflow rather than
  // unconditionally reading `window.innerWidth - root.clientWidth`:
  // - With `scrollbar-gutter: stable` (Chrome/Edge/Firefox/Safari 18.2+), the gutter
  //   stays reserved so `widthDelta === 0` (preventing double-padding shifts).
  // - On overlay scrollbars (macOS/iOS/Android), `widthDelta === 0`.
  // - On older browsers where locking removes a classic scrollbar, `widthDelta > 0`
  //   and we compensate `body.paddingRight` + expose `--storefront-scrollbar-compensation`.
  const widthBefore = root.clientWidth;

  body.style.overflow = 'hidden';
  root.style.overflow = 'hidden';
  body.style.overscrollBehavior = 'none';
  root.style.overscrollBehavior = 'none';
  root.dataset.sheetOpen = 'true';

  const widthDelta = Math.max(0, root.clientWidth - widthBefore);
  if (widthDelta > 0) {
    const computedPadding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${computedPadding + widthDelta}px`;
    root.style.setProperty(COMPENSATION_VAR, `${widthDelta}px`);
  }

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
  if (savedCompensationVar) {
    root.style.setProperty(COMPENSATION_VAR, savedCompensationVar);
  } else {
    root.style.removeProperty(COMPENSATION_VAR);
  }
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
