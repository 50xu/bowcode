import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import StreamingMarkdown from '@/modules/chat/transcript/StreamingMarkdown';
import { Markdown } from '@/modules/chat/transcript/Markdown';
import { BashCommandDisplay } from '@/modules/chat/tools/BashCommandDisplay';
import { InlineShellRunsContext } from '@/modules/chat/context/InlineShellRunsContext';
import type { InlineShellRun } from '@/shared/types';

/**
 * Pins where the inline Run action may appear: on shell code blocks the agent writes for
 * the user, never on the agent's own Bash tool rows (those already ran; re-running them
 * from one tap could repeat a destructive command).
 */

// Labels resolve to English in the test i18n setup, or to their keys when it is absent.
const RUN = /^(Run|inlineRun\.run)$/;
const CANCEL = /^(Cancel|inlineRun\.cancel)$/;

function renderWithRuns(ui: React.ReactElement, run?: InlineShellRun) {
  const value = {
    getRun: vi.fn(() => run),
    run: vi.fn(),
    cancel: vi.fn(),
    isPending: vi.fn(() => false),
  };
  render(<InlineShellRunsContext.Provider value={value}>{ui}</InlineShellRunsContext.Provider>);
  return value;
}

describe('inline Run on shell code blocks', () => {
  it('runs a bash block exactly as written', () => {
    const runs = renderWithRuns(<Markdown allowCommandActions>{'```bash\necho hi\n```'}</Markdown>);
    fireEvent.click(screen.getByRole('button', { name: RUN }));
    expect(runs.run).toHaveBeenCalledWith('echo hi');
  });

  it.each(['bash', 'sh', 'shell', 'zsh', 'console', 'terminal'])('strips prompts and output in %s blocks', (language) => {
    const runs = renderWithRuns(<Markdown allowCommandActions>{'```' + language + '\n$ ls -la\noutput\n```'}</Markdown>);
    fireEvent.click(screen.getByRole('button', { name: RUN }));
    expect(runs.run).toHaveBeenCalledWith('ls -la');
  });

  it('offers no Run on non-shell code', () => {
    renderWithRuns(<Markdown allowCommandActions>{'```ts\nconst a = 1;\n```'}</Markdown>);
    expect(screen.queryByRole('button', { name: RUN })).toBeNull();
  });

  it('turns into Cancel while the command runs', () => {
    const runs = renderWithRuns(<Markdown allowCommandActions>{'```sh\nsleep 5\n```'}</Markdown>, { status: 'running' });
    fireEvent.click(screen.getByRole('button', { name: CANCEL }));
    expect(runs.cancel).toHaveBeenCalledWith('sleep 5');
    expect(runs.run).not.toHaveBeenCalled();
  });

  it('shows the finished output under the block', () => {
    renderWithRuns(<Markdown allowCommandActions>{'```bash\necho hi\n```'}</Markdown>, {
      status: 'done',
      result: { exitCode: 0, signal: null, output: 'hi-from-shell\n', truncated: false, timedOut: false, durationMs: 1200 },
    });
    expect(screen.getByText(/hi-from-shell/)).toBeTruthy();
  });

  it('defaults to no Run even inside a provider that can run commands', () => {
    renderWithRuns(<Markdown>{'```bash\necho hi\n```'}</Markdown>);
    expect(screen.queryByRole('button', { name: RUN })).toBeNull();
  });

  it('only enables actions once the assistant block is settled', () => {
    const { rerender } = render(<StreamingMarkdown content={'```bash\necho hi'} isStreaming />);
    expect(screen.queryByTitle(/inlineRun.openInTerminal/)).toBeNull();
    rerender(<StreamingMarkdown content={'```bash\necho hi\n```\n\nNext'} isStreaming />);
    expect(screen.getByTitle(/inlineRun.openInTerminal/)).toBeTruthy();
  });

  it('is absent outside a chat that can run commands', () => {
    render(<Markdown allowCommandActions>{'```bash\necho hi\n```'}</Markdown>);
    expect(screen.queryByRole('button', { name: RUN })).toBeNull();
  });
});

describe("agent Bash rows", () => {
  it('never offer Run, even when a run record exists for the same command', () => {
    renderWithRuns(<BashCommandDisplay command="rm -rf build" output="" status="completed" />, {
      status: 'done',
      result: { exitCode: 0, signal: null, output: 'should-not-render', truncated: false, timedOut: false, durationMs: 10 },
    });
    expect(screen.queryByRole('button', { name: RUN })).toBeNull();
    expect(screen.queryByRole('button', { name: CANCEL })).toBeNull();
    expect(screen.queryByText(/should-not-render/)).toBeNull();
  });
});
