import { useEffect, useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TerminalSession } from '@/modules/terminal/components/TerminalSession';
import type { TerminalActions } from '@/modules/terminal/components/TerminalSession';

const terminal = vi.hoisted(() => ({
  focus: vi.fn(), paste: vi.fn(), clearSelection: vi.fn(), writeln: vi.fn(), scrollLines: vi.fn(),
  element: null as HTMLDivElement | null, options: { fontSize: 14, lineHeight: 1.2 },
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
vi.mock('@/shared/authToken', () => ({ getStoredAuthToken: () => null }));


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
afterEach(() => { vi.unstubAllGlobals(); });

describe('terminal native input', () => {
  it('focuses xterm when a clipboard read is unavailable', () => {
    const { actions } = setup();
    terminal.focus.mockClear();
    actions.requestPaste();
    expect(terminal.focus).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('allows single-line native paste and intercepts multiline paste from the textarea', () => {
    const { textarea } = setup();
    fireEvent.paste(textarea, { clipboardData: { getData: () => 'pwd' } });
    expect(terminal.paste).toHaveBeenCalledWith('pwd');
    terminal.paste.mockClear();
    expect(fireEvent.paste(textarea, { clipboardData: { getData: () => 'pwd\nls' } })).toBe(false);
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
});
