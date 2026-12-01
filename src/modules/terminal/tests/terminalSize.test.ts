import { describe, expect, it } from 'vitest';

import { MIN_TERMINAL_COLS, withMinimumCols } from '@/modules/terminal/utils/terminalSize';

describe('withMinimumCols', () => {
  it('raises narrow widths to the minimum', () => {
    expect(withMinimumCols({ cols: 59, rows: 24 })).toEqual({ cols: MIN_TERMINAL_COLS, rows: 24 });
  });
  it('keeps wide widths unchanged', () => {
    expect(withMinimumCols({ cols: 120, rows: 30 })).toEqual({ cols: 120, rows: 30 });
  });
  it('never changes rows', () => {
    expect(withMinimumCols({ cols: 10, rows: 3 })?.rows).toBe(3);
  });
  it('honours a custom minimum', () => {
    expect(withMinimumCols({ cols: 50, rows: 10 }, 60)?.cols).toBe(60);
  });
  it('returns undefined for missing or invalid input', () => {
    expect(withMinimumCols(undefined)).toBeUndefined();
    expect(withMinimumCols({ cols: NaN, rows: 10 })).toBeUndefined();
    expect(withMinimumCols({ cols: 80, rows: NaN })).toBeUndefined();
  });
});
