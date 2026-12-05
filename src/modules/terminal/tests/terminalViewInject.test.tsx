import { useEffect } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { TerminalView } from '@/modules/terminal/TerminalView';
import type { TerminalActions } from '@/modules/terminal/components/TerminalSession';
import { requestTerminalCommand } from '@/shared/utils';

const terminal = vi.hoisted(() => ({ busyId: '', injects: [] as Array<{ id: string; command: string; run: boolean }> }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { count?: number }) => key === 'terminal.defaultTab' ? `Terminal ${options?.count}` : key }) }));
vi.mock('@/modules/terminal/components/TerminalSession', () => ({
  TerminalSession: ({ terminalId, onActionsReady }: { terminalId: string; onActionsReady: (actions: TerminalActions) => void }) => {
    useEffect(() => {
      onActionsReady({ input: vi.fn(), paste: vi.fn(), inject: (command, run) => terminal.injects.push({ id: terminalId, command, run }), isBusy: () => terminalId === terminal.busyId, copy: vi.fn(), requestPaste: vi.fn(), focus: vi.fn() });
    }, [terminalId, onActionsReady]);
    return <span data-testid={`session-${terminalId}`} />;
  },
}));

afterEach(() => { terminal.busyId = ''; terminal.injects = []; window.localStorage.clear(); });

it('routes a command to a new tab when the active tab is busy', () => {
  render(<TerminalView projectPath="/busy-route" />);
  const firstId = screen.getAllByTestId(/^session-/)[0].getAttribute('data-testid')!.slice(8);
  terminal.busyId = firstId;
  act(() => requestTerminalCommand('echo safe', true));
  const sessions = screen.getAllByTestId(/^session-/);
  expect(sessions).toHaveLength(2);
  expect(terminal.injects).toEqual([{ id: sessions[1].getAttribute('data-testid')!.slice(8), command: 'echo safe', run: true }]);
});
