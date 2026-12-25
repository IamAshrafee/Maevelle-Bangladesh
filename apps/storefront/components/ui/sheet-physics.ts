/**
 * Pure physics, gesture, and velocity helpers for the Maevelle gestural BottomSheet.
 *
 * Kept DOM-free so drag thresholds, flick dismissal, elastic rubber-banding,
 * backdrop interpolation, and scroll-to-drag handoff are deterministically unit-testable.
 */

/** Minimum downward drag (px) before a gesture can commit as a sheet drag. */
export const SHEET_DRAG_ACTIVATION_PX = 6;

/** Fraction of sheet height required to dismiss on a slow drag (without flick velocity). */
export const SHEET_DISMISS_DISTANCE_RATIO = 0.32;

/** Floor (px) so very short sheets still require a deliberate downward drag. */
export const SHEET_DISMISS_MIN_PX = 96;

/** Ceiling (px) so tall 90dvh sheets dismiss comfortably without dragging too far. */
export const SHEET_DISMISS_MAX_PX = 200;

/** Downward flick velocity (px/ms) that triggers immediate dismissal (~550 px/s). */
export const SHEET_DISMISS_VELOCITY_PX_PER_MS = 0.55;

/** Minimum downward displacement (px) required alongside a fast flick to prevent accidental taps. */
export const SHEET_FLICK_MIN_DISTANCE_PX = 24;

/** Strong upward flick velocity (px/ms) cancels dismissal even past the distance threshold. */
export const SHEET_CANCEL_VELOCITY_PX_PER_MS = -0.35;

/** Maximum upward elastic overscroll distance (px) when pulling above the open detent. */
export const SHEET_RUBBER_BAND_MAX_PX = 42;

/** Resistance factor controlling how firmly upward pulls decelerate toward the max detent. */
export const SHEET_RUBBER_BAND_COEFF = 0.55;

/** Recent pointer sample window (ms) used to compute release flick velocity. */
export const SHEET_VELOCITY_WINDOW_MS = 100;

/** Duration (ms) for standard sheet entrance, exit, and snap-back transitions. */
export const SHEET_ENTER_DURATION_MS = 380;
export const SHEET_EXIT_DURATION_MS = 280;
export const SHEET_SETTLE_DURATION_MS = 320;
export const SHEET_REDUCED_MOTION_EXIT_MS = 150;

/** Calm, critically damped iOS-minimal deceleration curve (zero exaggerated bounce). */
export const SHEET_EASE_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const SHEET_EASE_OUT = 'cubic-bezier(0.4, 0, 1, 1)';

/** A timestamped vertical touch/pointer sample used for flick velocity calculation. */
export interface DragSample {
  readonly y: number;
  readonly t: number;
}

/**
 * Maps raw vertical finger displacement into rendered sheet `translateY` (px).
 * - Downward (`rawDeltaY >= 0`): exact 1:1 tracking with the finger.
 * - Upward (`rawDeltaY < 0`): subtle asymptotic iOS rubber-banding capped smoothly
 *   below `SHEET_RUBBER_BAND_MAX_PX` so no empty gap peeks beneath the sheet skirt.
 */
export function applySheetRubberBand(rawDeltaY: number): number {
  if (!Number.isFinite(rawDeltaY)) return 0;
  if (rawDeltaY >= 0) return rawDeltaY;

  const distance = Math.abs(rawDeltaY);
  const damped =
    SHEET_RUBBER_BAND_MAX_PX *
    (1 - 1 / (1 + (distance * SHEET_RUBBER_BAND_COEFF) / SHEET_RUBBER_BAND_MAX_PX));
  return -damped;
}

/**
 * Computes downward velocity (px/ms) across the most recent `windowMs` samples.
 * Positive values indicate downward motion toward dismissal; negative values upward.
 */
export function computeDragVelocity(
  samples: readonly DragSample[],
  windowMs = SHEET_VELOCITY_WINDOW_MS,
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
  return (last.y - first.y) / dt;
}

/** Appends a sample and prunes entries older than `maxAgeMs` to keep tracking O(1). */
export function recordDragSample(
  samples: DragSample[],
  y: number,
  t: number,
  maxAgeMs = SHEET_VELOCITY_WINDOW_MS * 1.5,
): void {
  samples.push({ y, t });
  const cutoff = t - maxAgeMs;
  while (samples.length > 2 && samples[0]!.t < cutoff) {
    samples.shift();
  }
}

/** Computes the slow-drag dismissal threshold (px) scaled to sheet height. */
export function computeDismissThreshold(sheetHeight: number): number {
  if (!Number.isFinite(sheetHeight) || sheetHeight <= 0) {
    return SHEET_DISMISS_MIN_PX;
  }
  const scaled = sheetHeight * SHEET_DISMISS_DISTANCE_RATIO;
  return Math.max(SHEET_DISMISS_MIN_PX, Math.min(SHEET_DISMISS_MAX_PX, scaled));
}

/** Decides whether releasing a drag should dismiss the sheet or snap back to open. */
export function shouldDismissSheet(params: {
  offsetY: number;
  velocityY: number;
  sheetHeight: number;
}): boolean {
  const { offsetY, velocityY, sheetHeight } = params;
  if (!Number.isFinite(offsetY) || offsetY <= 0) return false;

  // An intentional upward flick before lift-off always keeps the sheet open.
  if (velocityY <= SHEET_CANCEL_VELOCITY_PX_PER_MS) return false;

  // A crisp downward flick dismisses immediately even over a short distance.
  if (
    velocityY >= SHEET_DISMISS_VELOCITY_PX_PER_MS &&
    offsetY >= SHEET_FLICK_MIN_DISTANCE_PX
  ) {
    return true;
  }

  return offsetY >= computeDismissThreshold(sheetHeight);
}

/**
 * Computes backdrop opacity factor (`0..1`) locked to the sheet's drag offset.
 * Remains `1` when resting or pulled upward, interpolating smoothly to `0` at full height.
 */
export function computeBackdropProgress(offsetY: number, sheetHeight: number): number {
  if (!Number.isFinite(offsetY) || offsetY <= 0) return 1;
  if (!Number.isFinite(sheetHeight) || sheetHeight <= 0) return 1;
  const progress = 1 - offsetY / sheetHeight;
  return Math.max(0, Math.min(1, progress));
}

/**
 * Computes velocity- and distance-aware exit duration (ms) so fast flicks feel crisp
 * and nearly-dismissed sheets finish quickly without sluggish dragging.
 */
export function computeExitDurationMs(params: {
  offsetY: number;
  sheetHeight: number;
  velocityY: number;
  reducedMotion: boolean;
}): number {
  if (params.reducedMotion) return SHEET_REDUCED_MOTION_EXIT_MS;
  const height = Math.max(1, params.sheetHeight);
  const remaining = Math.max(0, height - Math.max(0, params.offsetY));
  const fraction = remaining / height;

  if (params.velocityY > 0.25) {
    const projectedMs = remaining / params.velocityY;
    return Math.round(Math.max(130, Math.min(SHEET_EXIT_DURATION_MS, projectedMs)));
  }

  return Math.round(Math.max(150, Math.min(SHEET_EXIT_DURATION_MS, SHEET_EXIT_DURATION_MS * fraction + 40)));
}

/**
 * Determines whether a touch gesture inside a scrollable sheet body should hand off
 * from native inner scrolling to dismissing the sheet.
 */
export function shouldHandoffScrollToDrag(params: {
  scrollTop: number;
  deltaY: number;
  deltaX: number;
  alreadyDragging: boolean;
}): boolean {
  if (params.alreadyDragging) return true;
  if (params.scrollTop > 1) return false;
  if (params.deltaY <= 0) return false;
  return Math.abs(params.deltaY) > Math.abs(params.deltaX) * 1.1;
}
