import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acquireScrollLock,
  getActiveScrollLockCount,
  resetScrollLocksForTesting,
} from './scroll-lock';

function createFakeDom(scrollbarWidth = 15, initialPaddingRight = '4px') {
  const body = {
    style: {
      overflow: 'auto',
      paddingRight: initialPaddingRight,
      overscrollBehavior: '',
      position: '',
    },
  };
  const root = {
    clientWidth: 1200 - scrollbarWidth,
    style: {
      overflow: '',
      overscrollBehavior: '',
    },
    dataset: {} as Record<string, string>,
  };

  vi.stubGlobal('document', {
    body,
    documentElement: root,
  });
  vi.stubGlobal('window', {
    innerWidth: 1200,
    getComputedStyle: () => ({ paddingRight: initialPaddingRight }),
  });

  return { body, root };
}

describe('scroll-lock (ref-counted & ScrollMemory-safe)', () => {
  afterEach(() => {
    resetScrollLocksForTesting();
    vi.unstubAllGlobals();
  });

  it('locks overflow without setting body position:fixed and compensates scrollbar width', () => {
    const { body, root } = createFakeDom(15, '4px');

    const release = acquireScrollLock('sheet-a');
    expect(getActiveScrollLockCount()).toBe(1);
    expect(body.style.overflow).toBe('hidden');
    expect(root.style.overflow).toBe('hidden');
    expect(body.style.overscrollBehavior).toBe('none');
    expect(root.style.overscrollBehavior).toBe('none');
    expect(body.style.paddingRight).toBe('19px');
    expect(body.style.position).toBe('');
    expect(root.dataset.sheetOpen).toBe('true');

    release();
    expect(getActiveScrollLockCount()).toBe(0);
    expect(body.style.overflow).toBe('auto');
    expect(root.style.overflow).toBe('');
    expect(body.style.paddingRight).toBe('4px');
    expect(body.style.overscrollBehavior).toBe('');
    expect(root.style.overscrollBehavior).toBe('');
    expect(root.dataset.sheetOpen).toBeUndefined();
  });

  it('keeps scroll locked across stacked sheets until the final owner releases', () => {
    const { body, root } = createFakeDom(12, '0px');

    const releaseOuter = acquireScrollLock('cart-drawer');
    const releaseInner = acquireScrollLock('confirm-remove');
    expect(getActiveScrollLockCount()).toBe(2);
    expect(body.style.overflow).toBe('hidden');

    // Out-of-order release must NOT prematurely unlock background scroll.
    releaseOuter();
    expect(getActiveScrollLockCount()).toBe(1);
    expect(body.style.overflow).toBe('hidden');
    expect(root.dataset.sheetOpen).toBe('true');

    // Calling an already-released handle is idempotent.
    releaseOuter();
    expect(getActiveScrollLockCount()).toBe(1);
    expect(body.style.overflow).toBe('hidden');

    releaseInner();
    expect(getActiveScrollLockCount()).toBe(0);
    expect(body.style.overflow).toBe('auto');
    expect(body.style.paddingRight).toBe('0px');
    expect(root.dataset.sheetOpen).toBeUndefined();
  });
});
