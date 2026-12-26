import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acquireScrollLock,
  getActiveScrollLockCount,
  resetScrollLocksForTesting,
} from './scroll-lock';

function createFakeDom({
  scrollbarWidth = 15,
  initialPaddingRight = '4px',
  collapsesOnLock = true,
}: {
  scrollbarWidth?: number;
  initialPaddingRight?: string;
  collapsesOnLock?: boolean;
} = {}) {
  const vars = new Map<string, string>();
  const body = {
    style: {
      overflow: 'auto',
      paddingRight: initialPaddingRight,
      overscrollBehavior: '',
      position: '',
    },
  };
  const root = {
    get clientWidth() {
      const locked = this.style.overflow === 'hidden';
      return locked && collapsesOnLock ? 1200 : 1200 - scrollbarWidth;
    },
    style: {
      overflow: '',
      overscrollBehavior: '',
      getPropertyValue: (name: string) => vars.get(name) ?? '',
      setProperty: (name: string, value: string) => {
        vars.set(name, value);
      },
      removeProperty: (name: string) => {
        vars.delete(name);
      },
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

  return { body, root, vars };
}

describe('scroll-lock (ref-counted, gutter-aware & ScrollMemory-safe)', () => {
  afterEach(() => {
    resetScrollLocksForTesting();
    vi.unstubAllGlobals();
  });

  it('skips padding compensation when scrollbar-gutter: stable keeps clientWidth unchanged', () => {
    const { body, root, vars } = createFakeDom({
      scrollbarWidth: 15,
      initialPaddingRight: '4px',
      collapsesOnLock: false,
    });

    const release = acquireScrollLock('sheet-a');
    expect(getActiveScrollLockCount()).toBe(1);
    expect(body.style.overflow).toBe('hidden');
    expect(root.style.overflow).toBe('hidden');
    expect(body.style.paddingRight).toBe('4px');
    expect(vars.get('--storefront-scrollbar-compensation')).toBeUndefined();
    expect(body.style.position).toBe('');
    expect(root.dataset.sheetOpen).toBe('true');

    release();
    expect(getActiveScrollLockCount()).toBe(0);
    expect(body.style.overflow).toBe('auto');
    expect(root.style.overflow).toBe('');
    expect(body.style.paddingRight).toBe('4px');
    expect(root.dataset.sheetOpen).toBeUndefined();
  });

  it('skips padding compensation on overlay scrollbars (0px width delta)', () => {
    const { body, vars } = createFakeDom({
      scrollbarWidth: 0,
      initialPaddingRight: '0px',
      collapsesOnLock: true,
    });

    const release = acquireScrollLock('sheet-overlay');
    expect(body.style.paddingRight).toBe('0px');
    expect(vars.get('--storefront-scrollbar-compensation')).toBeUndefined();
    release();
  });

  it('compensates actual clientWidth delta when locking collapses a classic scrollbar', () => {
    const { body, root, vars } = createFakeDom({
      scrollbarWidth: 15,
      initialPaddingRight: '4px',
      collapsesOnLock: true,
    });

    const release = acquireScrollLock('sheet-legacy');
    expect(getActiveScrollLockCount()).toBe(1);
    expect(body.style.overflow).toBe('hidden');
    expect(root.style.overflow).toBe('hidden');
    expect(body.style.overscrollBehavior).toBe('none');
    expect(root.style.overscrollBehavior).toBe('none');
    expect(body.style.paddingRight).toBe('19px');
    expect(vars.get('--storefront-scrollbar-compensation')).toBe('15px');
    expect(body.style.position).toBe('');
    expect(root.dataset.sheetOpen).toBe('true');

    release();
    expect(getActiveScrollLockCount()).toBe(0);
    expect(body.style.overflow).toBe('auto');
    expect(root.style.overflow).toBe('');
    expect(body.style.paddingRight).toBe('4px');
    expect(vars.get('--storefront-scrollbar-compensation')).toBeUndefined();
    expect(body.style.overscrollBehavior).toBe('');
    expect(root.style.overscrollBehavior).toBe('');
    expect(root.dataset.sheetOpen).toBeUndefined();
  });

  it('keeps scroll locked across stacked sheets until the final owner releases', () => {
    const { body, root, vars } = createFakeDom({
      scrollbarWidth: 12,
      initialPaddingRight: '0px',
      collapsesOnLock: true,
    });

    const releaseOuter = acquireScrollLock('cart-drawer');
    const releaseInner = acquireScrollLock('confirm-remove');
    expect(getActiveScrollLockCount()).toBe(2);
    expect(body.style.overflow).toBe('hidden');
    expect(body.style.paddingRight).toBe('12px');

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
    expect(vars.get('--storefront-scrollbar-compensation')).toBeUndefined();
    expect(root.dataset.sheetOpen).toBeUndefined();
  });
});
