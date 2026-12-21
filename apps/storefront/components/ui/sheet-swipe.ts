/** Only a deliberate downward swipe on the sheet handle dismisses it. */
export function shouldDismissSheetSwipe(dx: number, dy: number): boolean {
  return dy >= 64 && dy > Math.abs(dx) * 1.5;
}
