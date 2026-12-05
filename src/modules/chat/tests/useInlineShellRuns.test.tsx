import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useInlineShellRuns } from '@/modules/chat/hooks/useInlineShellRuns';
import type { ShellExecResponse } from '@/shared/types';

const exec = vi.fn();
vi.mock('@/shared/api', () => ({ api: { shell: { exec: (...args: unknown[]) => exec(...args) } } }));

const result = (output: string): ShellExecResponse => ({
  exitCode: 1, signal: null, output, truncated: false, timedOut: false, durationMs: 1200,
});

describe('inline shell runs', () => {
  it('keeps concurrent results scoped, shares completed output, and clears only consumed results', async () => {
    const pending = new Map<string, (value: ShellExecResponse) => void>();
    exec.mockImplementation((args: { command: string }) => new Promise((resolve) => pending.set(args.command, resolve)));
    const view = renderHook(({ scope }) => useInlineShellRuns(scope, 'project-1'), { initialProps: { scope: 'session-a' } });
    let first: Promise<void>;
    let second: Promise<void>;
    act(() => {
      first = view.result.current.run('first');
      second = view.result.current.run('second');
    });
    expect(view.result.current.getRun('first')?.status).toBe('running');
    expect(view.result.current.getRun('second')?.status).toBe('running');
    await act(async () => { pending.get('first')!(result('one')); await first!; });
    const consumed = view.result.current.pendingShellContext;
    await act(async () => { pending.get('second')!(result('two')); await second!; });
    expect(view.result.current.getRun('first')?.result?.exitCode).toBe(1);
    act(() => view.result.current.clearShellContext(consumed));
    expect(view.result.current.pendingShellContext.map((item) => item.command)).toEqual(['second']);
    view.rerender({ scope: 'session-b' });
    expect(view.result.current.getRun('first')).toBeUndefined();
    expect(view.result.current.pendingShellContext).toEqual([]);
    view.rerender({ scope: 'session-a' });
    expect(view.result.current.isPending('second')).toBe(true);
    view.unmount();
  });

  it('cancels a run and ignores its late response', async () => {
    let finish!: (value: ShellExecResponse) => void;
    exec.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const view = renderHook(() => useInlineShellRuns('session-a', 'project-1'));
    let running: Promise<void>;
    act(() => { running = view.result.current.run('slow'); });
    const signal = exec.mock.lastCall?.[1] as AbortSignal;
    act(() => view.result.current.cancel('slow'));
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(result('too late')); await running!; });
    expect(view.result.current.getRun('slow')?.status).toBe('cancelled');
    expect(view.result.current.pendingShellContext).toEqual([]);
    view.unmount();
  });
});
