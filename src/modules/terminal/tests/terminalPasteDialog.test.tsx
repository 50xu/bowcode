import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TerminalSession } from '@/modules/terminal/components/TerminalSession';

const terminal = vi.hoisted(() => ({
  focus: vi.fn(), paste: vi.fn(), clearSelection: vi.fn(), writeln: vi.fn(), hasSelection: () => false,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/modules/terminal/hooks/useXterm', () => ({
  useXterm: () => ({ terminalRef: { current: terminal }, searchRef: { current: { clearDecorations: vi.fn() } } }),
}));
vi.mock('@/shared/authToken', () => ({ getStoredAuthToken: () => null }));

describe('terminal paste fallback', () => {
  it('mounts and focuses the native textarea during the HTTP paste click', () => {
    expect(navigator.clipboard).toBeUndefined();
    const clickResult = createRef<boolean>();
    render(<div onClick={() => {
      // A bubbling parent handler still runs inside the original user gesture.
      if (screen.queryByRole('textbox')) clickResult.current = document.activeElement === screen.getByRole('textbox');
    }}>
      <TerminalSession projectPath="/tmp" terminalId="test" active searchOpen={false} commandBarVisible={false}
        fontSize={14} onFontSize={vi.fn()} onCloseSearch={vi.fn()} onTitle={vi.fn()} onStatus={vi.fn()}
        onKillReady={vi.fn()} onActionsReady={vi.fn()} />
    </div>);
    fireEvent.click(screen.getByRole('button', { name: 'terminal.paste' }));
    expect(clickResult.current).toBe(true);
    expect(screen.getByText('terminal.pasteDialogHint')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'echo hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'terminal.insert' }));
    expect(terminal.paste).toHaveBeenCalledWith('echo hello');
  });
});
