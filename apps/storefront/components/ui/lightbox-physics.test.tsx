import { describe, expect, it } from 'vitest';
import {
  type AxisSample,
  applyAxisRubberBand,
  applyScaleRubberBand,
  applySlideEdgeResistance,
  clampPanOffset,
  computeAxisVelocity,
  computeDoubleTapTarget,
  computeFocalZoomTransform,
  computeLightboxBackdropOpacity,
  computeLightboxDismissScale,
  computeMaxPanOffset,
  computeNormalizedPanOrigin,
  isPointInsideContainedMedia,
  computePinchDistance,
  computePinchMidpoint,
  LIGHTBOX_DOUBLE_TAP_SCALE,
  LIGHTBOX_MAX_SCALE,
  LIGHTBOX_MIN_SCALE,
  LIGHTBOX_OVERZOOM_MAX,
  LIGHTBOX_OVERZOOM_MIN,
  recordAxisSample,
  shouldAdvanceSlide,
  shouldDismissLightbox,
} from './lightbox-physics';

describe('lightbox-physics', () => {
  describe('pinch & scale math', () => {
    it('computes Euclidean distance and midpoint between two touch points', () => {
      const p1 = { x: 100, y: 200 };
      const p2 = { x: 160, y: 280 };
      expect(computePinchDistance(p1, p2)).toBeCloseTo(100, 4);
      expect(computePinchMidpoint(p1, p2)).toEqual({ x: 130, y: 240 });
    });

    it('passes scales within [min, max] straight through', () => {
      expect(applyScaleRubberBand(1)).toBe(1);
      expect(applyScaleRubberBand(2.5)).toBe(2.5);
      expect(applyScaleRubberBand(4)).toBe(4);
    });

    it('applies elastic rubber-band resistance below min and above max', () => {
      const under = applyScaleRubberBand(0.4);
      expect(under).toBeLessThan(LIGHTBOX_MIN_SCALE);
      expect(under).toBeGreaterThan(LIGHTBOX_OVERZOOM_MIN);

      const over = applyScaleRubberBand(8);
      expect(over).toBeGreaterThan(LIGHTBOX_MAX_SCALE);
      expect(over).toBeLessThan(LIGHTBOX_OVERZOOM_MAX);
    });
  });

  describe('focal zoom & pan clamping', () => {
    it('keeps the content point beneath the focal coordinate stationary when zooming', () => {
      const focalX = 300;
      const focalY = 150;
      const centerX = 200;
      const centerY = 400;
      const currentScale = 1.5;
      const targetScale = 3;
      const currentX = 20;
      const currentY = -30;

      const next = computeFocalZoomTransform({
        currentScale,
        targetScale,
        currentX,
        currentY,
        focalX,
        focalY,
        viewportCenterX: centerX,
        viewportCenterY: centerY,
      });

      // Content coordinates under focal point before and after zoom must match.
      const beforeContentX = (focalX - centerX - currentX) / currentScale;
      const beforeContentY = (focalY - centerY - currentY) / currentScale;
      const afterContentX = (focalX - centerX - next.x) / next.scale;
      const afterContentY = (focalY - centerY - next.y) / next.scale;

      expect(afterContentX).toBeCloseTo(beforeContentX, 6);
      expect(afterContentY).toBeCloseTo(beforeContentY, 6);
    });

    it('computes symmetric pan bounds and zero bounds at 1x or smaller fit', () => {
      expect(
        computeMaxPanOffset({
          viewportWidth: 400,
          viewportHeight: 800,
          contentWidth: 400,
          contentHeight: 400,
          scale: 1,
        }),
      ).toEqual({ maxX: 0, maxY: 0 });

      expect(
        computeMaxPanOffset({
          viewportWidth: 400,
          viewportHeight: 600,
          contentWidth: 400,
          contentHeight: 400,
          scale: 2,
        }),
      ).toEqual({ maxX: 200, maxY: 100 });
    });

    it('clamps pan offsets and rubber-bands overscroll smoothly', () => {
      expect(clampPanOffset(350, -250, 200, 100)).toEqual({ x: 200, y: -100 });

      const overRight = applyAxisRubberBand(320, 200);
      expect(overRight).toBeGreaterThan(200);
      expect(overRight).toBeLessThan(264);

      const overLeft = applyAxisRubberBand(-320, 200);
      expect(overLeft).toBeLessThan(-200);
      expect(overLeft).toBeGreaterThan(-264);
    });

    it('toggles double-tap cleanly between 1x centered and clamped 2.5x focal zoom', () => {
      const zoomed = computeDoubleTapTarget({
        currentScale: 1,
        tapX: 400,
        tapY: 300,
        viewportWidth: 400,
        viewportHeight: 600,
        contentWidth: 400,
        contentHeight: 400,
      });
      expect(zoomed.scale).toBe(LIGHTBOX_DOUBLE_TAP_SCALE);
      expect(zoomed.x).toBe(-300);
      expect(zoomed.y).toBe(0);

      const reset = computeDoubleTapTarget({
        currentScale: zoomed.scale,
        tapX: 120,
        tapY: 180,
        viewportWidth: 400,
        viewportHeight: 600,
        contentWidth: 400,
        contentHeight: 400,
      });
      expect(reset).toEqual({ scale: 1, x: 0, y: 0 });
    });
  });

  describe('vertical drag-to-dismiss', () => {
    it('dismisses on slow drag beyond threshold in either vertical direction', () => {
      expect(shouldDismissLightbox({ offsetY: 140, velocityY: 0.1, viewportHeight: 800 })).toBe(
        true,
      );
      expect(shouldDismissLightbox({ offsetY: -140, velocityY: -0.1, viewportHeight: 800 })).toBe(
        true,
      );
      expect(shouldDismissLightbox({ offsetY: 60, velocityY: 0.05, viewportHeight: 800 })).toBe(
        false,
      );
    });

    it('dismisses on a crisp flick even with short distance', () => {
      expect(shouldDismissLightbox({ offsetY: 36, velocityY: 0.8, viewportHeight: 800 })).toBe(
        true,
      );
      expect(shouldDismissLightbox({ offsetY: -36, velocityY: -0.8, viewportHeight: 800 })).toBe(
        true,
      );
    });

    it('cancels dismissal if the shopper flicks back toward rest', () => {
      expect(shouldDismissLightbox({ offsetY: 150, velocityY: -0.6, viewportHeight: 800 })).toBe(
        false,
      );
      expect(shouldDismissLightbox({ offsetY: -150, velocityY: 0.6, viewportHeight: 800 })).toBe(
        false,
      );
    });

    it('interpolates backdrop opacity and subtle scale smoothly toward rest', () => {
      expect(computeLightboxBackdropOpacity(0, 800)).toBe(1);
      expect(computeLightboxBackdropOpacity(220, 800)).toBeCloseTo(0.5, 2);
      expect(computeLightboxBackdropOpacity(600, 800)).toBe(0);

      expect(computeLightboxDismissScale(0, 800)).toBe(1);
      expect(computeLightboxDismissScale(280, 800)).toBeCloseTo(0.92, 2);
      expect(computeLightboxDismissScale(800, 800)).toBeCloseTo(0.84, 2);
    });
  });

  describe('horizontal slide swipe & velocity tracking', () => {
    it('computes velocity over the recent sample window', () => {
      const samples: AxisSample[] = [];
      recordAxisSample(samples, 0, 0);
      recordAxisSample(samples, 10, 50);
      recordAxisSample(samples, 60, 100);
      recordAxisSample(samples, 110, 150);
      expect(computeAxisVelocity(samples)).toBeCloseTo(1, 2);
    });

    it('advances slides on distance or flick while respecting edges', () => {
      expect(
        shouldAdvanceSlide({
          offsetX: -120,
          velocityX: -0.1,
          viewportWidth: 390,
          currentIndex: 0,
          totalSlides: 3,
        }),
      ).toBe(1);

      expect(
        shouldAdvanceSlide({
          offsetX: 30,
          velocityX: 0.7,
          viewportWidth: 390,
          currentIndex: 1,
          totalSlides: 3,
        }),
      ).toBe(-1);

      // Clamps at boundaries
      expect(
        shouldAdvanceSlide({
          offsetX: 160,
          velocityX: 0.9,
          viewportWidth: 390,
          currentIndex: 0,
          totalSlides: 3,
        }),
      ).toBe(0);
      expect(
        shouldAdvanceSlide({
          offsetX: -160,
          velocityX: -0.9,
          viewportWidth: 390,
          currentIndex: 2,
          totalSlides: 3,
        }),
      ).toBe(0);
    });

    it('resists horizontal drags past the first or last slide', () => {
      expect(applySlideEdgeResistance(-100, 0, 3)).toBe(-100);
      const resistedStart = applySlideEdgeResistance(120, 0, 3);
      expect(resistedStart).toBeGreaterThan(0);
      expect(resistedStart).toBeLessThan(120);

      const resistedEnd = applySlideEdgeResistance(-120, 2, 3);
      expect(resistedEnd).toBeLessThan(0);
      expect(resistedEnd).toBeGreaterThan(-120);
    });
  });

  describe('desktop normalized pan origin', () => {
    it('clamps pointer percentage origin safely between 0 and 100', () => {
      expect(
        computeNormalizedPanOrigin({
          clientX: 250,
          clientY: 150,
          rectLeft: 100,
          rectTop: 50,
          rectWidth: 600,
          rectHeight: 400,
        }),
      ).toEqual({ x: 25, y: 25 });

      expect(
        computeNormalizedPanOrigin({
          clientX: -50,
          clientY: 999,
          rectLeft: 100,
          rectTop: 50,
          rectWidth: 400,
          rectHeight: 400,
        }),
      ).toEqual({ x: 0, y: 100 });
    });

    it('detects taps inside vs outside the painted object-contain media rect', () => {
      // Square 1000x1000 photo inside a tall 300x500 element -> painted box is 300x300 centered at y=[100..400].
      const box = {
        rectLeft: 40,
        rectTop: 0,
        rectWidth: 300,
        rectHeight: 500,
        naturalWidth: 1000,
        naturalHeight: 1000,
      };
      // Center of photo -> inside
      expect(isPointInsideContainedMedia({ ...box, clientX: 190, clientY: 250 })).toBe(true);
      // Top letterbox dark margin -> outside
      expect(isPointInsideContainedMedia({ ...box, clientX: 190, clientY: 60 })).toBe(false);
      // Bottom letterbox dark margin -> outside
      expect(isPointInsideContainedMedia({ ...box, clientX: 190, clientY: 440 })).toBe(false);
      // Left dark stage margin -> outside
      expect(isPointInsideContainedMedia({ ...box, clientX: 20, clientY: 250 })).toBe(false);
    });
  });
});
