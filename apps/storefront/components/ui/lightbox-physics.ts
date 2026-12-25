/**
 * Pure, DOM-free zoom, pan, pinch, swipe, and vertical drag-to-dismiss physics
 * for Maevelle's unified iOS Photos-style `MediaLightbox`.
 *
 * Sibling to `sheet-physics.ts`: keeps all gesture math deterministically
 * unit-testable while allowing the lightbox to drive GPU-composited
 * `translate3d` + `scale` mutations directly via DOM refs with zero per-pixel
 * React re-renders.
 */

export const LIGHTBOX_MIN_SCALE = 1;
export const LIGHTBOX_MAX_SCALE = 4;
export const LIGHTBOX_DOUBLE_TAP_SCALE = 2.5;
export const LIGHTBOX_DESKTOP_ZOOM_SCALE = 2.25;

/** Elastic limits during active two-finger pinch gestures before snap-back. */
export const LIGHTBOX_OVERZOOM_MIN = 0.65;
export const LIGHTBOX_OVERZOOM_MAX = 4.75;

/** Rubber-band resistance coefficient for over-zoom and pan overscroll. */
export const LIGHTBOX_RUBBER_BAND_COEFF = 0.42;
export const LIGHTBOX_PAN_RUBBER_BAND_MAX_PX = 64;

/** Vertical drag-to-dismiss thresholds (downward or upward pull at 1x). */
export const LIGHTBOX_DISMISS_DISTANCE_PX = 104;
export const LIGHTBOX_DISMISS_RATIO = 0.16;
export const LIGHTBOX_DISMISS_VELOCITY_PX_PER_MS = 0.52;
export const LIGHTBOX_DISMISS_FLICK_MIN_PX = 24;

/** Horizontal swipe thresholds for advancing slides at 1x. */
export const LIGHTBOX_SWIPE_DISTANCE_RATIO = 0.2;
export const LIGHTBOX_SWIPE_MIN_PX = 64;
export const LIGHTBOX_SWIPE_MAX_PX = 140;
export const LIGHTBOX_SWIPE_VELOCITY_PX_PER_MS = 0.42;
export const LIGHTBOX_SWIPE_FLICK_MIN_PX = 22;

/** Sliding sample window (ms) for flick velocity calculation. */
export const LIGHTBOX_VELOCITY_WINDOW_MS = 100;

/** Calm, critically damped deceleration matching Maevelle's sheet & motion curves. */
export const LIGHTBOX_EASE_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const LIGHTBOX_EASE_OUT = 'cubic-bezier(0.4, 0, 1, 1)';
export const LIGHTBOX_SETTLE_DURATION_MS = 280;
export const LIGHTBOX_DISMISS_DURATION_MS = 240;
export const LIGHTBOX_REDUCED_MOTION_MS = 140;

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface AxisSample {
  readonly v: number;
  readonly t: number;
}

export interface TransformState {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function clampScale(
  scale: number,
  min = LIGHTBOX_MIN_SCALE,
  max = LIGHTBOX_MAX_SCALE,
): number {
  return clamp(scale, min, max);
}

/**
 * Applies smooth asymptotic rubber-band resistance when pinching below `min`
 * or above `max`, keeping gestures physically responsive instead of hitting a wall.
 */
export function applyScaleRubberBand(
  scale: number,
  min = LIGHTBOX_MIN_SCALE,
  max = LIGHTBOX_MAX_SCALE,
): number {
  if (!Number.isFinite(scale)) return min;
  if (scale < min) {
    const overscroll = min - scale;
    const maxUnder = min - LIGHTBOX_OVERZOOM_MIN;
    const damped =
      maxUnder * (1 - 1 / (1 + (overscroll * LIGHTBOX_RUBBER_BAND_COEFF) / Math.max(0.01, maxUnder)));
    return min - damped;
  }
  if (scale > max) {
    const overscroll = scale - max;
    const maxOver = LIGHTBOX_OVERZOOM_MAX - max;
    const damped =
      maxOver * (1 - 1 / (1 + (overscroll * LIGHTBOX_RUBBER_BAND_COEFF) / Math.max(0.01, maxOver)));
    return max + damped;
  }
  return scale;
}

/** Computes Euclidean distance (px) between two active touch points. */
export function computePinchDistance(p1: Point2D, p2: Point2D): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

/** Computes the midpoint (px) between two active touch points. */
export function computePinchMidpoint(p1: Point2D, p2: Point2D): Point2D {
  return {
    x: (p1.x + p2.x) * 0.5,
    y: (p1.y + p2.y) * 0.5,
  };
}

/**
 * Computes symmetric pan bounds (`maxX`, `maxY` >= 0) for a centered media element
 * of rendered base size `(contentWidth, contentHeight)` scaled by `scale` inside
 * a viewport of `(viewportWidth, viewportHeight)`.
 */
export function computeMaxPanOffset(params: {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly scale: number;
}): { readonly maxX: number; readonly maxY: number } {
  const { viewportWidth, viewportHeight, contentWidth, contentHeight, scale } = params;
  if (
    !Number.isFinite(scale) ||
    scale <= 1 ||
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight)
  ) {
    return { maxX: 0, maxY: 0 };
  }
  const scaledW = Math.max(0, contentWidth) * scale;
  const scaledH = Math.max(0, contentHeight) * scale;
  return {
    maxX: Math.max(0, (scaledW - Math.max(0, viewportWidth)) * 0.5),
    maxY: Math.max(0, (scaledH - Math.max(0, viewportHeight)) * 0.5),
  };
}

export function clampPanOffset(
  x: number,
  y: number,
  maxX: number,
  maxY: number,
): Point2D {
  return {
    x: clamp(x, -Math.max(0, maxX), Math.max(0, maxX)),
    y: clamp(y, -Math.max(0, maxY), Math.max(0, maxY)),
  };
}

/** Rubber-bands a single pan axis smoothly when dragging past image bounds. */
export function applyAxisRubberBand(value: number, limit: number): number {
  const bound = Math.max(0, limit);
  if (!Number.isFinite(value)) return 0;
  if (Math.abs(value) <= bound) return value;

  const sign = value < 0 ? -1 : 1;
  const overscroll = Math.abs(value) - bound;
  const damped =
    LIGHTBOX_PAN_RUBBER_BAND_MAX_PX *
    (1 -
      1 /
        (1 +
          (overscroll * LIGHTBOX_RUBBER_BAND_COEFF) / LIGHTBOX_PAN_RUBBER_BAND_MAX_PX));
  return sign * (bound + damped);
}

/**
 * Computes the new `(x, y)` translation required to zoom from `currentScale` to
 * `targetScale` while keeping the content pixel beneath `(focalX, focalY)`
 * anchored under that exact viewport coordinate.
 */
export function computeFocalZoomTransform(params: {
  readonly currentScale: number;
  readonly targetScale: number;
  readonly currentX: number;
  readonly currentY: number;
  readonly focalX: number;
  readonly focalY: number;
  readonly viewportCenterX: number;
  readonly viewportCenterY: number;
}): TransformState {
  const {
    currentScale,
    targetScale,
    currentX,
    currentY,
    focalX,
    focalY,
    viewportCenterX,
    viewportCenterY,
  } = params;
  const safeCurrent = Math.max(0.01, currentScale);
  const ratio = targetScale / safeCurrent;
  const relX = focalX - viewportCenterX;
  const relY = focalY - viewportCenterY;

  return {
    scale: targetScale,
    x: relX - (relX - currentX) * ratio,
    y: relY - (relY - currentY) * ratio,
  };
}

/**
 * Computes the target zoom state for a double-tap or click-to-toggle zoom gesture:
 * - When already zoomed (`currentScale > 1.05`), resets cleanly to `1x` centered.
 * - When at `1x`, zooms to `targetScale` centered on `(tapX, tapY)` and clamped
 *   strictly within image bounds so no empty dark margin opens unnecessarily.
 */
export function computeDoubleTapTarget(params: {
  readonly currentScale: number;
  readonly targetScale?: number;
  readonly tapX: number;
  readonly tapY: number;
  readonly viewportLeft?: number;
  readonly viewportTop?: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
}): TransformState {
  if (params.currentScale > 1.05) {
    return { scale: LIGHTBOX_MIN_SCALE, x: 0, y: 0 };
  }

  const targetScale = clampScale(params.targetScale ?? LIGHTBOX_DOUBLE_TAP_SCALE);
  const left = params.viewportLeft ?? 0;
  const top = params.viewportTop ?? 0;
  const centerX = left + params.viewportWidth * 0.5;
  const centerY = top + params.viewportHeight * 0.5;

  const raw = computeFocalZoomTransform({
    currentScale: 1,
    targetScale,
    currentX: 0,
    currentY: 0,
    focalX: params.tapX,
    focalY: params.tapY,
    viewportCenterX: centerX,
    viewportCenterY: centerY,
  });

  const { maxX, maxY } = computeMaxPanOffset({
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    contentWidth: params.contentWidth,
    contentHeight: params.contentHeight,
    scale: targetScale,
  });
  const clamped = clampPanOffset(raw.x, raw.y, maxX, maxY);

  return {
    scale: targetScale,
    x: clamped.x,
    y: clamped.y,
  };
}

/** Appends a sample and prunes entries older than `maxAgeMs` in O(1) amortized time. */
export function recordAxisSample(
  samples: AxisSample[],
  v: number,
  t: number,
  maxAgeMs = LIGHTBOX_VELOCITY_WINDOW_MS * 1.5,
): void {
  samples.push({ v, t });
  const cutoff = t - maxAgeMs;
  while (samples.length > 2 && samples[0]!.t < cutoff) {
    samples.shift();
  }
}

/** Computes velocity (px/ms) across the most recent `windowMs` samples. */
export function computeAxisVelocity(
  samples: readonly AxisSample[],
  windowMs = LIGHTBOX_VELOCITY_WINDOW_MS,
): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1]!;
  const cutoff = last.t - windowMs;

  let first = samples[0]!;
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    const candidate = samples[i]!;
    first = candidate;
    if (candidate.t <= cutoff) break;
  }

  const dt = last.t - first.t;
  if (dt <= 0) return 0;
  return (last.v - first.v) / dt;
}

/** Computes the vertical drag distance (px) required to dismiss on a slow pull. */
export function computeLightboxDismissThreshold(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return LIGHTBOX_DISMISS_DISTANCE_PX;
  }
  return Math.max(88, Math.min(168, viewportHeight * LIGHTBOX_DISMISS_RATIO));
}

/**
 * Decides whether releasing a vertical drag (at `1x`) should dismiss the lightbox.
 * Supports both downward and upward iOS Photos-style pulls, canceling if the shopper
 * flicks back toward the center before lifting.
 */
export function shouldDismissLightbox(params: {
  readonly offsetY: number;
  readonly velocityY: number;
  readonly viewportHeight: number;
}): boolean {
  const { offsetY, velocityY, viewportHeight } = params;
  if (!Number.isFinite(offsetY) || Math.abs(offsetY) < 4) return false;

  // Flicking back toward rest cancels dismissal even past the distance threshold.
  if (offsetY > 0 && velocityY <= -0.3) return false;
  if (offsetY < 0 && velocityY >= 0.3) return false;

  const sameDirectionFlick =
    (offsetY > 0 && velocityY >= LIGHTBOX_DISMISS_VELOCITY_PX_PER_MS) ||
    (offsetY < 0 && velocityY <= -LIGHTBOX_DISMISS_VELOCITY_PX_PER_MS);
  if (sameDirectionFlick && Math.abs(offsetY) >= LIGHTBOX_DISMISS_FLICK_MIN_PX) {
    return true;
  }

  return Math.abs(offsetY) >= computeLightboxDismissThreshold(viewportHeight);
}

/** Backdrop opacity (`0..1`) locked 1:1 to vertical drag distance. */
export function computeLightboxBackdropOpacity(offsetY: number, viewportHeight: number): number {
  if (!Number.isFinite(offsetY)) return 1;
  const height = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 640);
  const progress = 1 - Math.abs(offsetY) / (height * 0.55);
  return clamp(progress, 0, 1);
}

/** Subtle iOS Photos shrink factor (`1 -> 0.84`) while pulling vertically to dismiss. */
export function computeLightboxDismissScale(offsetY: number, viewportHeight: number): number {
  if (!Number.isFinite(offsetY)) return 1;
  const height = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 640);
  const ratio = clamp(Math.abs(offsetY) / (height * 0.7), 0, 1);
  return 1 - ratio * 0.16;
}

/**
 * Decides whether releasing a horizontal swipe at `1x` should step to the
 * previous (`-1`), next (`1`), or current (`0`) slide.
 */
export function shouldAdvanceSlide(params: {
  readonly offsetX: number;
  readonly velocityX: number;
  readonly viewportWidth: number;
  readonly currentIndex: number;
  readonly totalSlides: number;
}): -1 | 0 | 1 {
  const { offsetX, velocityX, viewportWidth, currentIndex, totalSlides } = params;
  if (totalSlides <= 1 || !Number.isFinite(offsetX)) return 0;

  const threshold = clamp(
    viewportWidth * LIGHTBOX_SWIPE_DISTANCE_RATIO,
    LIGHTBOX_SWIPE_MIN_PX,
    LIGHTBOX_SWIPE_MAX_PX,
  );

  // Dragging left (`offsetX < 0`) moves forward to the next slide.
  const wantsNext =
    offsetX <= -threshold ||
    (velocityX <= -LIGHTBOX_SWIPE_VELOCITY_PX_PER_MS && offsetX <= -LIGHTBOX_SWIPE_FLICK_MIN_PX);
  const wantsPrev =
    offsetX >= threshold ||
    (velocityX >= LIGHTBOX_SWIPE_VELOCITY_PX_PER_MS && offsetX >= LIGHTBOX_SWIPE_FLICK_MIN_PX);

  if (wantsNext && currentIndex < totalSlides - 1) return 1;
  if (wantsPrev && currentIndex > 0) return -1;
  return 0;
}

/** Applies gentle edge resistance when swiping past the first or last slide. */
export function applySlideEdgeResistance(
  offsetX: number,
  currentIndex: number,
  totalSlides: number,
): number {
  if (!Number.isFinite(offsetX)) return 0;
  const atStart = currentIndex <= 0 && offsetX > 0;
  const atEnd = currentIndex >= totalSlides - 1 && offsetX < 0;
  if (!atStart && !atEnd) return offsetX;
  return applyAxisRubberBand(offsetX, 0);
}

/**
 * Computes pointer-origin percentage (`0..100`) clamped for crisp desktop
 * in-place PDP hover/click texture inspection.
 */
export function computeNormalizedPanOrigin(params: {
  readonly clientX: number;
  readonly clientY: number;
  readonly rectLeft: number;
  readonly rectTop: number;
  readonly rectWidth: number;
  readonly rectHeight: number;
}): Point2D {
  const width = Math.max(1, params.rectWidth);
  const height = Math.max(1, params.rectHeight);
  return {
    x: clamp(((params.clientX - params.rectLeft) / width) * 100, 0, 100),
    y: clamp(((params.clientY - params.rectTop) / height) * 100, 0, 100),
  };
}

/**
 * Computes whether a pointer tap/click `(clientX, clientY)` landed inside the
 * visible painted `object-contain` rectangle of a media element.
 *
 * Because `setPointerCapture` retargets `pointerup.target` to the capture host
 * and `object-contain` can letterbox inside the `<img>` box, coordinate-based
 * hit testing is reliable across iOS Safari, Android Chrome, and desktop mice.
 */
export function isPointInsideContainedMedia(params: {
  readonly clientX: number;
  readonly clientY: number;
  readonly rectLeft: number;
  readonly rectTop: number;
  readonly rectWidth: number;
  readonly rectHeight: number;
  readonly naturalWidth?: number | undefined;
  readonly naturalHeight?: number | undefined;
}): boolean {
  const { clientX, clientY, rectLeft, rectTop, rectWidth, rectHeight, naturalWidth, naturalHeight } =
    params;
  if (rectWidth <= 0 || rectHeight <= 0) return false;

  let paintedWidth = rectWidth;
  let paintedHeight = rectHeight;

  if (naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0) {
    const boxRatio = rectWidth / rectHeight;
    const mediaRatio = naturalWidth / naturalHeight;
    if (mediaRatio > boxRatio) {
      paintedHeight = rectWidth / mediaRatio;
    } else {
      paintedWidth = rectHeight * mediaRatio;
    }
  }

  const left = rectLeft + (rectWidth - paintedWidth) * 0.5;
  const top = rectTop + (rectHeight - paintedHeight) * 0.5;

  return (
    clientX >= left &&
    clientX <= left + paintedWidth &&
    clientY >= top &&
    clientY <= top + paintedHeight
  );
}
