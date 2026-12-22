import { describe, expect, it } from 'vitest';

import {
  clampVerticalPosition,
  computeVerticalBounds,
  KEYBOARD_STEP_PX,
  nextKeyboardVerticalOffset,
  parseStoredVerticalOffset,
  VIEWPORT_BOTTOM_MARGIN_PX,
  VIEWPORT_TOP_MARGIN_PX,
} from './use-chat-launcher-position';

describe('use-chat-launcher-position helpers', () => {
  describe('parseStoredVerticalOffset', () => {
    it('parses new vertical-only stored values', () => {
      expect(parseStoredVerticalOffset(JSON.stringify({ y: 240 }))).toEqual({
        y: 240,
        hadLegacyX: false,
      });
    });

    it('migrates legacy { x, y } objects by keeping only y and flagging legacy x', () => {
      expect(parseStoredVerticalOffset(JSON.stringify({ x: 42, y: 180 }))).toEqual({
        y: 180,
        hadLegacyX: true,
      });
    });

    it('returns null for missing, malformed, or non-finite values', () => {
      expect(parseStoredVerticalOffset(null)).toBeNull();
      expect(parseStoredVerticalOffset('not-json')).toBeNull();
      expect(parseStoredVerticalOffset(JSON.stringify({ x: 10 }))).toBeNull();
      expect(parseStoredVerticalOffset(JSON.stringify({ y: '100' }))).toBeNull();
      expect(parseStoredVerticalOffset(JSON.stringify({ y: null }))).toBeNull();
      expect(parseStoredVerticalOffset('null')).toBeNull();
    });
  });

  describe('computeVerticalBounds & clampVerticalPosition', () => {
    it('computes safe vertical bounds using viewport height and bottom margin', () => {
      const bounds = computeVerticalBounds(160, 800, 0);
      expect(bounds).toEqual({
        minY: VIEWPORT_TOP_MARGIN_PX,
        maxY: 800 - 160 - VIEWPORT_BOTTOM_MARGIN_PX,
        trackHeight: 800 - VIEWPORT_TOP_MARGIN_PX - VIEWPORT_BOTTOM_MARGIN_PX,
      });
    });

    it('respects larger bottom clearance from mobile bottom dock', () => {
      const bounds = computeVerticalBounds(160, 800, 96);
      expect(bounds).toEqual({
        minY: VIEWPORT_TOP_MARGIN_PX,
        maxY: 800 - 160 - 96,
        trackHeight: 800 - VIEWPORT_TOP_MARGIN_PX - 96,
      });
    });

    it('never produces maxY below minY on very short viewports', () => {
      const bounds = computeVerticalBounds(160, 120, 40);
      expect(bounds.minY).toBe(VIEWPORT_TOP_MARGIN_PX);
      expect(bounds.maxY).toBe(VIEWPORT_TOP_MARGIN_PX);
    });

    it('clamps out-of-range vertical coordinates strictly within bounds', () => {
      const bounds = computeVerticalBounds(150, 700, 0);
      expect(clampVerticalPosition(-50, bounds)).toBe(bounds.minY);
      expect(clampVerticalPosition(999, bounds)).toBe(bounds.maxY);
      expect(clampVerticalPosition(300.6, bounds)).toBe(301);
      expect(clampVerticalPosition(Number.NaN, bounds)).toBe(bounds.minY);
    });
  });

  describe('nextKeyboardVerticalOffset', () => {
    const bounds = computeVerticalBounds(150, 700, 0);

    it('moves strictly vertically on ArrowUp and ArrowDown', () => {
      expect(nextKeyboardVerticalOffset(300, 'ArrowUp', bounds)).toBe(300 - KEYBOARD_STEP_PX);
      expect(nextKeyboardVerticalOffset(300, 'ArrowDown', bounds)).toBe(300 + KEYBOARD_STEP_PX);
    });

    it('clamps keyboard movement at top and bottom bounds', () => {
      expect(nextKeyboardVerticalOffset(bounds.minY + 4, 'ArrowUp', bounds)).toBe(bounds.minY);
      expect(nextKeyboardVerticalOffset(bounds.maxY - 4, 'ArrowDown', bounds)).toBe(bounds.maxY);
    });

    it('ignores horizontal arrow keys and unrelated keys', () => {
      expect(nextKeyboardVerticalOffset(300, 'ArrowLeft', bounds)).toBeNull();
      expect(nextKeyboardVerticalOffset(300, 'ArrowRight', bounds)).toBeNull();
      expect(nextKeyboardVerticalOffset(300, 'Escape', bounds)).toBeNull();
    });
  });
});
