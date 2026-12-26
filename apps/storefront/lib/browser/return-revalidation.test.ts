import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeReturnRevalidation } from './return-revalidation';

describe('subscribeReturnRevalidation', () => {
  let windowTarget: EventTarget;
  let documentTarget: EventTarget & { visibilityState: DocumentVisibilityState };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T00:00:00Z'));
    windowTarget = new EventTarget();
    documentTarget = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('coalesces rapid focus and visibilitychange bursts and respects cooldown', () => {
    const onReturn = vi.fn();
    const stop = subscribeReturnRevalidation({
      minIntervalMs: 20_000,
      coalesceMs: 150,
      onReturn,
    });

    // Advance past initial cooldown
    vi.advanceTimersByTime(25_000);

    // Burst: visibilitychange + focus 10ms apart
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10);
    windowTarget.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    expect(onReturn).toHaveBeenCalledTimes(1);

    // Within cooldown window -> suppressed
    vi.advanceTimersByTime(5_000);
    windowTarget.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    expect(onReturn).toHaveBeenCalledTimes(1);

    // After cooldown window -> fires again
    vi.advanceTimersByTime(20_000);
    windowTarget.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    expect(onReturn).toHaveBeenCalledTimes(2);

    stop();
  });

  it('only triggers on persisted pageshow (bfcache) and bypasses cooldown', () => {
    const onReturn = vi.fn();
    const stop = subscribeReturnRevalidation({
      minIntervalMs: 60_000,
      coalesceMs: 100,
      onReturn,
    });

    const normal = Object.assign(new Event('pageshow'), { persisted: false });
    windowTarget.dispatchEvent(normal);
    vi.advanceTimersByTime(200);
    expect(onReturn).not.toHaveBeenCalled();

    const restored = Object.assign(new Event('pageshow'), { persisted: true });
    windowTarget.dispatchEvent(restored);
    vi.advanceTimersByTime(200);
    expect(onReturn).toHaveBeenCalledTimes(1);

    stop();
  });

  it('cancels pending return callback when hidden and invokes onHidden', () => {
    const onReturn = vi.fn();
    const onHidden = vi.fn();
    const stop = subscribeReturnRevalidation({
      minIntervalMs: 0,
      coalesceMs: 150,
      onReturn,
      onHidden,
    });

    windowTarget.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(50);
    documentTarget.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(300);

    expect(onHidden).toHaveBeenCalledTimes(1);
    expect(onReturn).not.toHaveBeenCalled();

    stop();
  });

  it('cleans up listeners when aborted via external signal', () => {
    const controller = new AbortController();
    const onReturn = vi.fn();
    subscribeReturnRevalidation({
      minIntervalMs: 0,
      coalesceMs: 50,
      onReturn,
      signal: controller.signal,
    });

    controller.abort();
    windowTarget.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    expect(onReturn).not.toHaveBeenCalled();
  });

  it('invokes onReturn when returning from hidden even within cooldown (<5s app switch)', () => {
    const onReturn = vi.fn();
    const onHidden = vi.fn();
    const stop = subscribeReturnRevalidation({
      minIntervalMs: 5_000,
      coalesceMs: 100,
      onReturn,
      onHidden,
    });

    documentTarget.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(onHidden).toHaveBeenCalledTimes(1);

    // Return quickly (e.g., 1.5s switch to bKash/Nagad/OTP SMS).
    vi.advanceTimersByTime(1_500);
    documentTarget.visibilityState = 'visible';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(150);

    expect(onReturn).toHaveBeenCalledTimes(1);
    stop();
  });
});
