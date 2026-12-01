/**
 * Curses dialogs such as gpg's pinentry-curses fail with "Screen or window too small"
 * in narrow panels, so the terminal never goes below this many columns.
 */
export const MIN_TERMINAL_COLS = 80;

/** Applies the minimum column count to fitted dimensions; returns undefined when the input is unusable. */
export function withMinimumCols(
  proposed: { cols: number; rows: number } | undefined,
  minCols: number = MIN_TERMINAL_COLS,
): { cols: number; rows: number } | undefined {
  if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return undefined;
  return { cols: Math.max(proposed.cols, minCols), rows: proposed.rows };
}
