import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TerminalTouchMenu } from '@/modules/terminal/components/TerminalTouchMenu';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const touch = (x = 100, y = 150, identifier = 1) => ({ clientX: x, clientY: y, identifier });

function setup(canCopy = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const containerRef = { current: host };
  const requestPaste = vi.fn(() => {
    // The clipboard call must happen synchronously while the action is still mounted.
    expect(screen.getByRole('button', { name: 'terminal.paste' })).toBeTruthy();
  });
  const copy = vi.fn();
  const props = { containerRef, active: true, hasSelection: () => canCopy, requestPaste, copy };
  const result = render(<TerminalTouchMenu {...props} />);
  const hold = () => {
    fireEvent.touchStart(host, { touches: [touch()] });
    act(() => vi.advanceTimersByTime(450));
  };
  return { ...result, host, props, requestPaste, copy, hold };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

describe('terminal touch clipboard bubble', () => {
  it('preserves short taps and desktop context menus; opens only after a held touch', () => {
    const { host, hold, requestPaste } = setup();
    expect(fireEvent.touchStart(host, { touches: [touch()] })).toBe(true);
    act(() => vi.advanceTimersByTime(200));
    fireEvent.touchEnd(host, { touches: [] });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole('button')).toBeNull();
    expect(fireEvent.contextMenu(host)).toBe(true);
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole('button')).toBeNull();
    hold();
    expect(screen.queryByRole('button', { name: 'terminal.copy' })).toBeNull();
    fireEvent.touchEnd(host, { touches: [] });
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    expect(requestPaste).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('cancels permanently after movement, scrolling or a second finger outside the terminal', () => {
    const { host } = setup();
    fireEvent.touchStart(host, { touches: [touch()] });
    expect(fireEvent.touchMove(host, { touches: [touch(100, 161)] })).toBe(true);
    fireEvent.touchMove(host, { touches: [touch()] });
    act(() => vi.advanceTimersByTime(450));
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.touchStart(host, { touches: [touch()] });
    fireEvent.scroll(host);
    act(() => vi.advanceTimersByTime(450));
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.touchStart(host, { touches: [touch()] });
    fireEvent.touchStart(document.body, { touches: [touch(), touch(200, 200, 2)] });
    act(() => vi.advanceTimersByTime(450));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers Copy for a selection and dismisses after the action', () => {
    const { hold, copy } = setup(true);
    hold();
    fireEvent.click(screen.getByRole('button', { name: 'terminal.copy' }));
    expect(copy).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(['outside', 'scroll', 'escape', 'cancel', 'inactive'])('dismisses on %s', (reason) => {
    const { hold, host, rerender, props } = setup();
    hold();
    expect(screen.getByRole('button')).toBeTruthy();
    if (reason === 'outside') fireEvent.touchStart(document.body, { touches: [touch()] });
    if (reason === 'scroll') fireEvent.scroll(host);
    if (reason === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
    if (reason === 'cancel') fireEvent.touchCancel(host);
    if (reason === 'inactive') rerender(<TerminalTouchMenu {...props} active={false} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('clamps the measured bubble inside the terminal above the finger', () => {
    const { host, hold } = setup();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return (this === host
        ? { left: 20, top: 30, right: 220, bottom: 230, width: 200, height: 200 }
        : { left: 0, top: 0, right: 140, bottom: 46, width: 140, height: 46 }) as DOMRect;
    });
    hold();
    const menu = screen.getByRole('button').parentElement!;
    expect(menu.style.left).toBe('30px');
    expect(menu.style.top).toBe('88px');
    fireEvent.touchStart(host, { touches: [touch(219, 31)] });
    act(() => vi.advanceTimersByTime(450));
    const clamped = screen.getByRole('button').parentElement!;
    expect(clamped.style.left).toBe('80px');
    expect(clamped.style.top).toBe('30px');
  });
});
