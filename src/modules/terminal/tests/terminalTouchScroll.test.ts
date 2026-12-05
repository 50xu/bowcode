import { renderHook } from '@testing-library/react';
import type { Terminal } from '@xterm/xterm';
import { describe, expect, it, vi } from 'vitest';

import { touchCaretPadding, touchScrollLines, useTouchCaretAlignment } from '@/modules/terminal/hooks/useTerminalTouchScroll';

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


it('coalesces caret alignment, avoids unchanged styles and cancels on cleanup', () => {
  const callbacks: Array<() => void> = [];
  const subscribe = (callback: () => void) => { callbacks.push(callback); return { dispose: vi.fn() }; };
  const textarea = document.createElement('textarea');
  const element = document.createElement('div');
  const screen = document.createElement('div');
  screen.className = 'xterm-screen';
  Object.defineProperties(screen, { clientWidth: { value: 800 }, clientHeight: { value: 480 } });
  element.append(screen);
  const buffer = { baseY: 0, cursorY: 0, viewportY: 0, cursorX: 0 };
  const terminal = { textarea, element, cols: 80, rows: 24, buffer: { active: buffer },
    onCursorMove: subscribe, onResize: subscribe, onScroll: subscribe, onRender: subscribe } as unknown as Terminal;
  const write = vi.spyOn(textarea.style, 'setProperty');
  const request = vi.spyOn(window, 'requestAnimationFrame');
  const cancel = vi.spyOn(window, 'cancelAnimationFrame');
  vi.useFakeTimers();
  try {
    const { unmount } = renderHook(() => useTouchCaretAlignment({ current: terminal }, true));
    expect(write).toHaveBeenCalledTimes(2);
    callbacks.forEach((callback) => callback());
    expect(request).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20);
    expect(write).toHaveBeenCalledTimes(2);
    buffer.cursorX = 2;
    callbacks.forEach((callback) => callback());
    vi.advanceTimersByTime(20);
    expect(write).toHaveBeenCalledTimes(3);
    expect(textarea.style.paddingLeft).toBe('20px');
    callbacks[0]();
    unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
