import { describe, expect, it } from 'vitest';
import {
  applySheetRubberBand,
  computeBackdropProgress,
  computeDismissThreshold,
  computeDragVelocity,
  computeExitDurationMs,
  recordDragSample,
  SHEET_DISMISS_MAX_PX,
  SHEET_DISMISS_MIN_PX,
  SHEET_REDUCED_MOTION_EXIT_MS,
  SHEET_RUBBER_BAND_MAX_PX,
  shouldDismissSheet,
  shouldHandoffScrollToDrag,
  type DragSample,
} from './sheet-physics';

describe('sheet-physics', () => {
  describe('applySheetRubberBand', () => {
    it('tracks downward drags 1:1 with the finger', () => {
      expect(applySheetRubberBand(0)).toBe(0);
      expect(applySheetRubberBand(48)).toBe(48);
      expect(applySheetRubberBand(240)).toBe(240);
    });

    it('applies smooth elastic damping on upward pulls without exceeding max detent', () => {
      const small = applySheetRubberBand(-20);
      const medium = applySheetRubberBand(-120);
      const huge = applySheetRubberBand(-2000);

      expect(small).toBeLessThan(0);
      expect(small).toBeGreaterThan(-20);
      expect(medium).toBeLessThan(small);
      expect(huge).toBeLessThan(medium);
      expect(Math.abs(huge)).toBeLessThan(SHEET_RUBBER_BAND_MAX_PX);
    });

    it('guards against non-finite values', () => {
      expect(applySheetRubberBand(Number.NaN)).toBe(0);
      expect(applySheetRubberBand(Number.POSITIVE_INFINITY)).toBe(0);
    });
  });

  describe('velocity tracking', () => {
    it('computes downward flick velocity across the recent sample window', () => {
      const samples: DragSample[] = [];
      recordDragSample(samples, 0, 0);
      recordDragSample(samples, 10, 40);
      recordDragSample(samples, 100, 120);

      // Uses recent window covering t=20..120 (first sample <= 20 is t=0)
      const velocity = computeDragVelocity(samples);
      expect(velocity).toBeCloseTo(100 / 120, 2);
    });

    it('prunes stale samples outside maxAgeMs while keeping at least 2 entries', () => {
      const samples: DragSample[] = [];
      recordDragSample(samples, 0, 0, 100);
      recordDragSample(samples, 20, 50, 100);
      recordDragSample(samples, 20, 180, 100);
      recordDragSample(samples, 80, 240, 100);

      expect(samples.length).toBe(2);
      expect(computeDragVelocity(samples)).toBeCloseTo(60 / 60, 2);
    });

    it('returns 0 when fewer than 2 samples or zero elapsed time', () => {
      expect(computeDragVelocity([])).toBe(0);
      expect(computeDragVelocity([{ y: 10, t: 100 }])).toBe(0);
      expect(
        computeDragVelocity([
          { y: 0, t: 100 },
          { y: 50, t: 100 },
        ]),
      ).toBe(0);
    });
  });

  describe('dismissal thresholds & flick rules', () => {
    it('clamps slow-drag dismiss threshold between min and max bounds', () => {
      expect(computeDismissThreshold(200)).toBe(SHEET_DISMISS_MIN_PX);
      expect(computeDismissThreshold(400)).toBeCloseTo(128, 1);
      expect(computeDismissThreshold(900)).toBe(SHEET_DISMISS_MAX_PX);
      expect(computeDismissThreshold(0)).toBe(SHEET_DISMISS_MIN_PX);
    });

    it('dismisses on a fast downward flick even over a short distance', () => {
      expect(shouldDismissSheet({ offsetY: 42, velocityY: 0.72, sheetHeight: 600 })).toBe(true);
    });

    it('requires minimum displacement even for a fast flick to ignore jittery taps', () => {
      expect(shouldDismissSheet({ offsetY: 12, velocityY: 1.5, sheetHeight: 600 })).toBe(false);
    });

    it('cancels dismissal when user flicks sharply upward before release', () => {
      expect(shouldDismissSheet({ offsetY: 260, velocityY: -0.5, sheetHeight: 500 })).toBe(false);
    });

    it('snaps back on slow partial drags and dismisses past the height threshold', () => {
      expect(shouldDismissSheet({ offsetY: 110, velocityY: 0.1, sheetHeight: 500 })).toBe(false);
      expect(shouldDismissSheet({ offsetY: 165, velocityY: 0.1, sheetHeight: 500 })).toBe(true);
      expect(shouldDismissSheet({ offsetY: -15, velocityY: 0, sheetHeight: 500 })).toBe(false);
    });
  });

  describe('backdrop progress & exit duration', () => {
    it('interpolates backdrop opacity linearly from 1 to 0 across downward drag', () => {
      expect(computeBackdropProgress(-30, 500)).toBe(1);
      expect(computeBackdropProgress(0, 500)).toBe(1);
      expect(computeBackdropProgress(250, 500)).toBeCloseTo(0.5, 2);
      expect(computeBackdropProgress(500, 500)).toBe(0);
      expect(computeBackdropProgress(700, 500)).toBe(0);
    });

    it('accelerates exit duration on fast flicks and respects reduced motion', () => {
      const reduced = computeExitDurationMs({
        offsetY: 40,
        sheetHeight: 500,
        velocityY: 0.8,
        reducedMotion: true,
      });
      const flick = computeExitDurationMs({
        offsetY: 100,
        sheetHeight: 500,
        velocityY: 2.0,
        reducedMotion: false,
      });
      const slow = computeExitDurationMs({
        offsetY: 10,
        sheetHeight: 500,
        velocityY: 0.05,
        reducedMotion: false,
      });

      expect(reduced).toBe(SHEET_REDUCED_MOTION_EXIT_MS);
      expect(flick).toBeLessThan(slow);
      expect(flick).toBeGreaterThanOrEqual(130);
      expect(slow).toBeLessThanOrEqual(280);
    });
  });

  describe('scroll-to-drag handoff', () => {
    it('hands off only at scrollTop <= 1 when pulling predominantly downward', () => {
      expect(
        shouldHandoffScrollToDrag({
          scrollTop: 0,
          deltaY: 18,
          deltaX: 2,
          alreadyDragging: false,
        }),
      ).toBe(true);
      expect(
        shouldHandoffScrollToDrag({
          scrollTop: 40,
          deltaY: 18,
          deltaX: 0,
          alreadyDragging: false,
        }),
      ).toBe(false);
      expect(
        shouldHandoffScrollToDrag({
          scrollTop: 0,
          deltaY: -20,
          deltaX: 0,
          alreadyDragging: false,
        }),
      ).toBe(false);
      expect(
        shouldHandoffScrollToDrag({
          scrollTop: 0,
          deltaY: 10,
          deltaX: 25,
          alreadyDragging: false,
        }),
      ).toBe(false);
    });

    it('stays latched once dragging is active so reversing upward moves the sheet smoothly', () => {
      expect(
        shouldHandoffScrollToDrag({
          scrollTop: 0,
          deltaY: -12,
          deltaX: 5,
          alreadyDragging: true,
        }),
      ).toBe(true);
    });
  });
});
