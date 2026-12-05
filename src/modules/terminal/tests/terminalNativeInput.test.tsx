import { useEffect, useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TerminalSession } from '@/modules/terminal/components/TerminalSession';
import type { TerminalActions } from '@/modules/terminal/components/TerminalSession';

const terminal = vi.hoisted(() => ({
  focus: vi.fn(), paste: vi.fn(), clearSelection: vi.fn(), writeln: vi.fn(), scrollLines: vi.fn(), write: vi.fn(), reset: vi.fn(),
  element: null as HTMLDivElement | null, options: { fontSize: 14, lineHeight: 1.2 },
  textarea: undefined as HTMLTextAreaElement | undefined, cols: 80, rows: 24,
  buffer: { active: { type: 'normal', baseY: 0, cursorY: 0, viewportY: 0, cursorX: 0 } },
  onCursorMove: () => ({ dispose: () => undefined }), onResize: () => ({ dispose: () => undefined }),
  onScroll: () => ({ dispose: () => undefined }), onRender: () => ({ dispose: () => undefined }),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/modules/terminal/hooks/useXterm', () => ({
  useXterm: (containerRef: { current: HTMLDivElement | null }) => {
    const terminalRef = useRef(terminal);
    const searchRef = useRef({ clearDecorations: vi.fn() });
    useEffect(() => {
      const container = containerRef.current!;
      const element = document.createElement('div');
      element.innerHTML = '<div class="xterm-helpers"><textarea class="xterm-helper-textarea"></textarea></div><div class="xterm-rows"><div></div></div>';
      terminal.element = element;
      container.append(element);
      // Model xterm's native paste listener, below the container's capture guard.
      const paste = (event: ClipboardEvent) => terminal.paste(event.clipboardData?.getData('text/plain'));
      element.addEventListener('paste', paste);
      return () => { element.removeEventListener('paste', paste); element.remove(); };
    }, [containerRef]);
    return { terminalRef, searchRef };
  },
}));
const auth = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('@/shared/authToken', () => ({ getStoredAuthToken: () => auth.token }));

class MockWebSocket {
  static OPEN = 1;
  static sockets: MockWebSocket[] = [];
  readyState = 0;
  sent: Array<{ type: string; data?: string; cols?: number; rows?: number }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(_url: string) { MockWebSocket.sockets.push(this); }
  send(value: string) { this.sent.push(JSON.parse(value)); }
  open() { this.readyState = MockWebSocket.OPEN; this.onopen?.(); }
  frame(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  close() { this.readyState = 3; this.onclose?.(); }
}

const touch = (clientY: number, identifier = 1) => ({ clientY, identifier });

function setup(coarse = true) {
  const matchMedia = vi.fn(() => ({ matches: coarse }));
  vi.stubGlobal('matchMedia', matchMedia);
  let actions: TerminalActions | undefined;
  const props = {
    projectPath: '/tmp', terminalId: 'test', active: true, searchOpen: false, commandBarVisible: false,
    fontSize: 14, onFontSize: vi.fn(), onCloseSearch: vi.fn(), onTitle: vi.fn(), onStatus: vi.fn(),
    onKillReady: vi.fn(), onActionsReady: (value: TerminalActions) => { actions = value; },
  };
  const result = render(<TerminalSession {...props} />);
  const textarea = result.container.querySelector('textarea')!;
  const container = textarea.closest('.h-full.overflow-hidden')!;
  return { ...result, textarea, container, matchMedia, props, actions: actions! };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('navigator', Object.create(navigator));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});
afterEach(() => { auth.token = null; MockWebSocket.sockets = []; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('terminal native input', () => {
  it('enables touch input once per mount and leaves native holds and taps alone', () => {
    const { container, textarea, rerender, props, matchMedia } = setup();
    expect(container.classList.contains('terminal-touch-input')).toBe(true);
    expect(screen.queryByRole('button', { name: 'terminal.paste' })).toBeNull();
    expect(screen.getByRole('button', { name: 'terminal.copy' })).toBeTruthy();
    expect(fireEvent.touchStart(textarea, { touches: [touch(100)] })).toBe(true);
    expect(fireEvent.touchMove(textarea, { touches: [touch(105)] })).toBe(true);
    expect(fireEvent.contextMenu(textarea)).toBe(true);
    expect(fireEvent.touchEnd(textarea, { touches: [] })).toBe(true);
    expect(terminal.scrollLines).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<TerminalSession {...props} fontSize={16} />);
    expect(matchMedia).toHaveBeenCalledOnce();
  });

  it('focuses xterm when a clipboard read is unavailable', () => {
    const { actions } = setup();
    terminal.focus.mockClear();
    actions.requestPaste();
    expect(terminal.focus).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('pastes once with the browser default cancelled, and confirms multiline paste', () => {
    const { textarea } = setup();
    // The default must be cancelled, or the text would also stay in the visible touch textarea.
    expect(fireEvent.paste(textarea, { clipboardData: { getData: () => 'pwd' } })).toBe(false);
    expect(terminal.paste).toHaveBeenCalledTimes(1);
    expect(terminal.paste).toHaveBeenCalledWith('pwd');
    terminal.paste.mockClear();
    expect(fireEvent.paste(textarea, { clipboardData: { getData: () => 'pwd\nls' } })).toBe(false);
    expect(terminal.paste).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    expect(terminal.paste).toHaveBeenCalledWith('pwd\nls');
  });

  it('confirms multiline commands delivered through terminal actions', () => {
    const { actions } = setup();
    act(() => actions.paste('pwd\nls'));
    expect(terminal.paste).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    expect(terminal.paste).toHaveBeenCalledWith('pwd\nls');
  });

  it('shows the accessory paste chip when clipboard reads are available', async () => {
    const readText = vi.fn().mockResolvedValue('echo hello');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    await vi.waitFor(() => expect(terminal.paste).toHaveBeenCalledWith('echo hello'));
  });

  it('scrolls whole rows after the threshold, preserving remainders and direction changes', () => {
    const { textarea } = setup();
    vi.spyOn(terminal.element!.querySelector('.xterm-rows > div')!, 'getBoundingClientRect')
      .mockReturnValue({ height: 20 } as DOMRect);
    fireEvent.touchStart(textarea, { touches: [touch(100)] });
    expect(fireEvent.touchMove(textarea, { touches: [touch(107)] })).toBe(true);
    expect(fireEvent.touchMove(textarea, { touches: [touch(145)] })).toBe(false);
    expect(terminal.scrollLines).toHaveBeenLastCalledWith(-2);
    fireEvent.touchMove(textarea, { touches: [touch(120)] });
    expect(terminal.scrollLines).toHaveBeenLastCalledWith(1);
    fireEvent.touchCancel(textarea);
    expect(fireEvent.touchMove(textarea, { touches: [touch(80)] })).toBe(true);
  });

  it('uses the font metrics fallback and abandons multi-touch gestures', () => {
    const { textarea } = setup();
    fireEvent.touchStart(textarea, { touches: [touch(100)] });
    fireEvent.touchMove(textarea, { touches: [touch(65)] });
    expect(terminal.scrollLines).toHaveBeenLastCalledWith(2);
    terminal.scrollLines.mockClear();
    expect(fireEvent.touchMove(textarea, { touches: [touch(40), touch(50, 2)] })).toBe(true);
    expect(fireEvent.touchMove(textarea, { touches: [touch(10)] })).toBe(true);
    expect(terminal.scrollLines).not.toHaveBeenCalled();
  });

  it('leaves fine-pointer input and selection alone', () => {
    const { container, textarea } = setup(false);
    expect(container.classList.contains('terminal-touch-input')).toBe(false);
    fireEvent.touchStart(textarea, { touches: [touch(100)] });
    expect(fireEvent.touchMove(textarea, { touches: [touch(145)] })).toBe(true);
    expect(fireEvent.mouseDown(textarea)).toBe(true);
    expect(terminal.scrollLines).not.toHaveBeenCalled();
  });
});

describe('terminal socket injection', () => {
  function connected() {
    auth.token = 'test-token';
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.useFakeTimers();
    const view = setup();
    const socket = MockWebSocket.sockets[0];
    socket.open();
    return { ...view, socket };
  }

  it('waits for output to settle before injecting and sends current size after ready', () => {
    const { actions, socket } = connected();
    act(() => actions.inject('echo ready', true));
    act(() => socket.frame({ type: 'ready' }));
    expect(socket.sent).toContainEqual({ type: 'resize', cols: 80, rows: 24 });
    act(() => vi.advanceTimersByTime(500));
    expect(socket.sent.some((frame) => frame.type === 'input')).toBe(false);
    act(() => socket.frame({ type: 'output', data: 'prompt' }));
    act(() => vi.advanceTimersByTime(299));
    expect(socket.sent.some((frame) => frame.type === 'input')).toBe(false);
    act(() => vi.advanceTimersByTime(101));
    expect(socket.sent.filter((frame) => frame.type === 'input')).toEqual([{ type: 'input', data: 'echo ready' }, { type: 'input', data: '\r' }]);
  });

  it('uses the four-second cap for a silent shell and keeps only the latest inject', () => {
    const { actions, socket } = connected();
    act(() => socket.frame({ type: 'ready' }));
    act(() => { actions.inject('old', true); actions.inject('new', false); });
    act(() => vi.advanceTimersByTime(3999));
    expect(socket.sent.some((frame) => frame.type === 'input')).toBe(false);
    act(() => vi.advanceTimersByTime(101));
    expect(socket.sent.filter((frame) => frame.type === 'input')).toEqual([{ type: 'input', data: 'new' }]);
  });

  it('waits for multiline confirmation before sending Enter', () => {
    const { actions, socket } = connected();
    act(() => socket.frame({ type: 'ready' }));
    act(() => actions.inject('pwd\nls', true));
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(socket.sent.some((frame) => frame.type === 'input')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    expect(terminal.paste).toHaveBeenCalledWith('pwd\nls');
    expect(socket.sent.filter((frame) => frame.type === 'input')).toEqual([{ type: 'input', data: '\r' }]);
  });

  it('resets xterm only when reconnecting', () => {
    const { socket } = connected();
    expect(terminal.reset).not.toHaveBeenCalled();
    act(() => socket.close());
    act(() => vi.advanceTimersByTime(1000));
    expect(MockWebSocket.sockets).toHaveLength(2);
    // A retry that has not answered yet keeps the old screen.
    expect(terminal.reset).not.toHaveBeenCalled();
    const replacement = MockWebSocket.sockets[1];
    replacement.open();
    act(() => replacement.frame({ type: 'output', data: 'history' }));
    act(() => replacement.frame({ type: 'output', data: 'more' }));
    expect(terminal.reset).toHaveBeenCalledOnce();
    expect(terminal.reset.mock.invocationCallOrder[0]).toBeLessThan(terminal.write.mock.invocationCallOrder[0]);
  });
});
