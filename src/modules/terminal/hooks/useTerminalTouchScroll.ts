import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { Terminal } from '@xterm/xterm';

/** Retains partial cells so slow swipes scroll as accurately as fast ones. */
export function touchScrollLines(deltaY: number, cellHeight: number) {
  if (!Number.isFinite(cellHeight) || cellHeight <= 0) return { lines: 0, remainder: deltaY };
  const lines = Math.trunc(deltaY / cellHeight) || 0;
  return { lines, remainder: deltaY - lines * cellHeight };
}

/** Restores terminal scrollback gestures when the native textarea covers the screen. */
export function useTerminalTouchScroll(containerRef: RefObject<HTMLDivElement | null>, terminalRef: RefObject<Terminal | null>, enabled: boolean) {
  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) return;
    let gesture: { identifier: number; startY: number; lastY: number; remainder: number; scrolling: boolean } | null = null;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      gesture = event.touches.length === 1 && touch
        ? { identifier: touch.identifier, startY: touch.clientY, lastY: touch.clientY, remainder: 0, scrolling: false }
        : null;
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!gesture || event.touches.length !== 1 || touch?.identifier !== gesture.identifier) {
        gesture = null;
        return;
      }
      const deltaY = touch.clientY - gesture.lastY;
      gesture.lastY = touch.clientY;
      gesture.remainder += deltaY;
      // Leave taps and stationary holds alone so Safari can show its native edit menu.
      if (!gesture.scrolling && Math.abs(touch.clientY - gesture.startY) <= 8) return;
      gesture.scrolling = true;
      event.preventDefault();
      const terminal = terminalRef.current;
      if (!terminal) return;
      const rowHeight = terminal.element?.querySelector('.xterm-rows > div')?.getBoundingClientRect().height;
      const cellHeight = rowHeight || (terminal.options.fontSize ?? 14) * (terminal.options.lineHeight ?? 1.2);
      const { lines, remainder } = touchScrollLines(gesture.remainder, cellHeight);
      gesture.remainder = remainder;
      if (lines) terminal.scrollLines(-lines);
    };
    const end = () => { gesture = null; };
    container.addEventListener('touchstart', start, { passive: true });
    container.addEventListener('touchmove', move, { passive: false });
    container.addEventListener('touchend', end);
    container.addEventListener('touchcancel', end);
    return () => {
      container.removeEventListener('touchstart', start);
      container.removeEventListener('touchmove', move);
      container.removeEventListener('touchend', end);
      container.removeEventListener('touchcancel', end);
    };
  }, [containerRef, terminalRef, enabled]);
}

/** Places the caret of a text field that starts at the screen's top-left corner on the given terminal cell. */
export function touchCaretPadding(cursor: { col: number; row: number }, cell: { width: number; height: number }) {
  return { left: Math.max(0, cursor.col) * cell.width, top: Math.max(0, cursor.row) * cell.height };
}

/**
 * The touch input covers the whole screen, so iOS draws its caret and anchors the
 * Paste menu at the field's first character. Padding moves that spot onto xterm's
 * cursor, so both carets coincide and the menu opens at the prompt.
 */
export function useTouchCaretAlignment(terminalRef: RefObject<Terminal | null>, enabled: boolean) {
  useEffect(() => {
    const terminal = terminalRef.current;
    if (!enabled || !terminal) return;
    const lastStyle = { padding: '', lineHeight: '' };
    const align = () => {
      const textarea = terminal.textarea;
      const screen = terminal.element?.querySelector<HTMLElement>('.xterm-screen');
      if (!textarea || !screen || terminal.cols === 0 || terminal.rows === 0) return;
      const cell = { width: screen.clientWidth / terminal.cols, height: screen.clientHeight / terminal.rows };
      const buffer = terminal.buffer.active;
      // Rows count from the top of the visible viewport; a cursor scrolled out of view clamps to the edge.
      const row = Math.min(Math.max(buffer.baseY + buffer.cursorY - buffer.viewportY, 0), terminal.rows - 1);
      const { left, top } = touchCaretPadding({ col: Math.min(buffer.cursorX, terminal.cols - 1), row }, cell);
      const padding = `${top}px 0 0 ${left}px`;
      const lineHeight = `${cell.height}px`;
      if (lastStyle.padding !== padding) { textarea.style.setProperty('padding', padding, 'important'); lastStyle.padding = padding; }
      if (lastStyle.lineHeight !== lineHeight) { textarea.style.setProperty('line-height', lineHeight, 'important'); lastStyle.lineHeight = lineHeight; }
    };
    align();
    const frame: { id?: number } = {};
    const scheduleAlign = () => {
      if (frame.id !== undefined) return;
      frame.id = requestAnimationFrame(() => { frame.id = undefined; align(); });
    };
    const disposables = [terminal.onCursorMove(scheduleAlign), terminal.onResize(scheduleAlign), terminal.onScroll(scheduleAlign), terminal.onRender(scheduleAlign)];
    return () => {
      if (frame.id !== undefined) cancelAnimationFrame(frame.id);
      disposables.forEach((disposable) => disposable.dispose());
    };
  }, [terminalRef, enabled]);
}
