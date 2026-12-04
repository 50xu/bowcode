const LONG_PRESS_DELAY_MS = 450;

/** Pure touch decision; callers retain cancellation until a new gesture starts. */
export function longPress(
  start: { x: number; y: number },
  current: { x: number; y: number },
  elapsed: number,
  touchCount = 1,
): 'wait' | 'trigger' | 'cancel' {
  if (touchCount !== 1 || Math.hypot(current.x - start.x, current.y - start.y) > 10) return 'cancel';
  return elapsed >= LONG_PRESS_DELAY_MS ? 'trigger' : 'wait';
}
