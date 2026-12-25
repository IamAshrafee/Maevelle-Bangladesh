import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_TOAST_DURATION_MS,
  DEFAULT_TOAST_DURATION_MS,
  dismissStorefrontToast,
  getStorefrontToastSnapshot,
  pauseStorefrontToast,
  resetStorefrontToastForTests,
  resumeStorefrontToast,
  showStorefrontToast,
  triggerStorefrontToastAction,
} from './storefront-toast';

describe('storefront-toast action & Undo engine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    resetStorefrontToastForTests();
  });

  afterEach(() => {
    resetStorefrontToastForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses generous default duration for action toasts and shorter for plain toasts', () => {
    showStorefrontToast({ message: 'Copied order ID', icon: 'check' });
    expect(getStorefrontToastSnapshot()?.durationMs).toBe(DEFAULT_TOAST_DURATION_MS);
    vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS);
    expect(getStorefrontToastSnapshot()).toBeNull();

    showStorefrontToast({
      message: 'Removed “Silk scarf”',
      icon: 'bag',
      action: { label: 'Undo', onClick: () => undefined },
    });
    expect(getStorefrontToastSnapshot()?.durationMs).toBe(ACTION_TOAST_DURATION_MS);
    vi.advanceTimersByTime(ACTION_TOAST_DURATION_MS - 1);
    expect(getStorefrontToastSnapshot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(getStorefrontToastSnapshot()).toBeNull();
  });

  it('pauses auto-dismiss while hovered/focused and resumes with remaining time', () => {
    showStorefrontToast({
      message: 'Removed “Pearl Drop”',
      action: { label: 'Undo', onClick: () => undefined },
    });

    vi.advanceTimersByTime(3000);
    pauseStorefrontToast();
    expect(getStorefrontToastSnapshot()?.paused).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(getStorefrontToastSnapshot()).not.toBeNull();

    resumeStorefrontToast();
    expect(getStorefrontToastSnapshot()?.paused).toBe(false);
    vi.advanceTimersByTime(2499);
    expect(getStorefrontToastSnapshot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(getStorefrontToastSnapshot()).toBeNull();
  });

  it('executes action callbacks at most once on rapid double-taps', () => {
    const onUndo = vi.fn();
    const rev = showStorefrontToast({
      message: 'Removed “Silk scarf”',
      action: { label: 'Undo', onClick: onUndo },
    });

    triggerStorefrontToastAction(rev);
    triggerStorefrontToastAction(rev);
    triggerStorefrontToastAction(rev);

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(getStorefrontToastSnapshot()).toBeNull();
  });

  it('holds toast open in pending state during async Undo and ignores duplicate taps', async () => {
    let resolveUndo!: () => void;
    const onUndo = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveUndo = resolve;
        }),
    );
    const rev = showStorefrontToast({
      message: 'Removed “Velvet bow”',
      action: { label: 'Undo', onClick: onUndo },
    });

    triggerStorefrontToastAction(rev);
    triggerStorefrontToastAction(rev);

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(getStorefrontToastSnapshot()?.actionPending).toBe(true);

    // Even after the timeout window passes, an in-flight Undo stays visible.
    vi.advanceTimersByTime(ACTION_TOAST_DURATION_MS * 2);
    expect(getStorefrontToastSnapshot()?.revision).toBe(rev);

    resolveUndo();
    await Promise.resolve();
    await Promise.resolve();
    expect(getStorefrontToastSnapshot()).toBeNull();
  });

  it('keeps replacement error toast intact if async Undo emits its own feedback toast', async () => {
    const onUndo = vi.fn(async () => {
      showStorefrontToast({
        message: 'Out of stock right now.',
        icon: 'alert',
        tone: 'danger',
      });
    });

    const rev = showStorefrontToast({
      message: 'Removed “Satin cuff”',
      action: { label: 'Undo', onClick: onUndo },
    });

    triggerStorefrontToastAction(rev);
    await Promise.resolve();
    await Promise.resolve();

    const current = getStorefrontToastSnapshot();
    expect(current?.message).toBe('Out of stock right now.');
    expect(current?.tone).toBe('danger');
    expect(current?.revision).toBeGreaterThan(rev);
  });

  it('shows a calm danger toast if an async Undo rejects without handling its own error', async () => {
    const rev = showStorefrontToast({
      message: 'Removed “Silk scarf”',
      action: {
        label: 'Undo',
        onClick: () => Promise.reject(new Error('Network down')),
      },
    });

    triggerStorefrontToastAction(rev);
    await Promise.resolve();
    await Promise.resolve();

    expect(getStorefrontToastSnapshot()?.tone).toBe('danger');
    expect(getStorefrontToastSnapshot()?.icon).toBe('alert');
  });

  it('ignores stale revision dismiss calls', () => {
    const first = showStorefrontToast({ message: 'Removed A' });
    const second = showStorefrontToast({ message: 'Removed B' });

    dismissStorefrontToast(first);
    expect(getStorefrontToastSnapshot()?.revision).toBe(second);
    expect(getStorefrontToastSnapshot()?.message).toBe('Removed B');
  });
});
