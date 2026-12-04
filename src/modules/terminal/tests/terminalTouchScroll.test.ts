import { describe, expect, it } from 'vitest';

import { touchCaretPadding, touchScrollLines } from '@/modules/terminal/hooks/useTerminalTouchScroll';

describe('touch scroll line conversion', () => {
  it('keeps fractional cells across successive moves in both directions', () => {
    const first = touchScrollLines(7, 20);
    expect(first).toEqual({ lines: 0, remainder: 7 });
    expect(touchScrollLines(first.remainder + 38, 20)).toEqual({ lines: 2, remainder: 5 });
    expect(touchScrollLines(-45, 20)).toEqual({ lines: -2, remainder: -5 });
    expect(touchScrollLines(5 - 12, 20)).toEqual({ lines: 0, remainder: -7 });
  });

  it('handles fractional cell heights and exact whole lines', () => {
    expect(touchScrollLines(35, 17.5)).toEqual({ lines: 2, remainder: 0 });
    expect(touchScrollLines(0, 17.5)).toEqual({ lines: 0, remainder: 0 });
  });

  it.each([0, -1, NaN, Infinity])('retains movement when cell height is invalid: %s', (height) => {
    expect(touchScrollLines(15, height)).toEqual({ lines: 0, remainder: 15 });
  });
});

describe('touchCaretPadding', () => {
  it('offsets the caret to the cursor cell and never goes negative', () => {
    expect(touchCaretPadding({ col: 4, row: 2 }, { width: 8, height: 17 })).toEqual({ left: 32, top: 34 });
    expect(touchCaretPadding({ col: -1, row: -3 }, { width: 8, height: 17 })).toEqual({ left: 0, top: 0 });
  });
});
