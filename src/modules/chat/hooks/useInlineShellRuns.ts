import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '@/shared/api';
import type { InlineShellRun, PendingShellContext } from '@/shared/types';

type ShellContextByScope = Record<string, PendingShellContext[]>;
type RunByKey = Record<string, InlineShellRun>;

const NO_CONTEXT: PendingShellContext[] = [];

/** Owns local command executions and the output waiting for the next prompt in each chat scope. */
export function useInlineShellRuns(scope: string | null, projectId: string | null) {
  // Run records survive session switches so each transcript can show its own results.
  const [runsByKey, setRunsByKey] = useState<RunByKey>({});
  // Completed output is held per scope until a prompt consumes or dismisses it.
  const [contextsByScope, setContextsByScope] = useState<ShellContextByScope>({});
  const inFlightRef = useRef(new Map<string, AbortController>());
  const nextRunIdRef = useRef(0);

  useEffect(() => () => {
    for (const abort of inFlightRef.current.values()) abort.abort();
    inFlightRef.current.clear();
  }, []);

  const pendingShellContext = useMemo(() => (scope ? (contextsByScope[scope] ?? NO_CONTEXT) : NO_CONTEXT), [contextsByScope, scope]);
  const getRun = useCallback((command: string) => (
    scope ? runsByKey[`${scope}::${command}`] : undefined
  ), [runsByKey, scope]);
  const isPending = useCallback((command: string) => (
    pendingShellContext.some((item) => item.command === command)
  ), [pendingShellContext]);

  const removeShellContext = useCallback((id: string) => {
    if (!scope) return;
    setContextsByScope((previous) => ({
      ...previous,
      [scope]: (previous[scope] ?? []).filter((item) => item.id !== id),
    }));
  }, [scope]);

  // Remove only the outputs captured by the send; a command finishing during
  // an upload is still available for the following prompt.
  const clearShellContext = useCallback((items: PendingShellContext[]) => {
    if (!scope || items.length === 0) return;
    const consumed = new Set(items.map((item) => item.id));
    setContextsByScope((previous) => ({
      ...previous,
      [scope]: (previous[scope] ?? []).filter((item) => !consumed.has(item.id)),
    }));
  }, [scope]);

  const cancel = useCallback((command: string) => {
    if (!scope) return;
    const key = `${scope}::${command}`;
    const abort = inFlightRef.current.get(key);
    if (!abort) return;
    inFlightRef.current.delete(key);
    abort.abort();
    setRunsByKey((previous) => ({ ...previous, [key]: { status: 'cancelled' } }));
  }, [scope]);

  const run = useCallback(async (command: string) => {
    if (!scope || !projectId || !command.trim()) return;
    const key = `${scope}::${command}`;
    const runId = `${key}::${++nextRunIdRef.current}`;
    inFlightRef.current.get(key)?.abort();
    const abort = new AbortController();
    inFlightRef.current.set(key, abort);
    setRunsByKey((previous) => ({ ...previous, [key]: { status: 'running', abort } }));
    setContextsByScope((previous) => ({
      ...previous,
      [scope]: (previous[scope] ?? []).filter((item) => item.command !== command),
    }));
    try {
      const result = await api.shell.exec({ projectId, command }, abort.signal);
      if (inFlightRef.current.get(key) !== abort) return;
      if (abort.signal.aborted) {
        setRunsByKey((previous) => ({ ...previous, [key]: { status: 'cancelled' } }));
        return;
      }
      setRunsByKey((previous) => ({ ...previous, [key]: { status: 'done', result } }));
      setContextsByScope((previous) => ({
        ...previous,
        [scope]: [...(previous[scope] ?? []), { id: runId, command, result }],
      }));
    } catch (error) {
      if (inFlightRef.current.get(key) !== abort) return;
      setRunsByKey((previous) => ({
        ...previous,
        [key]: abort.signal.aborted
          ? { status: 'cancelled' }
          : { status: 'error', error: error instanceof Error ? error.message : String(error) },
      }));
    } finally {
      if (inFlightRef.current.get(key) === abort) inFlightRef.current.delete(key);
    }
  }, [projectId, scope]);

  // A stable object keeps transcript code blocks from re-rendering on every streamed token.
  return useMemo(
    () => ({ getRun, run, cancel, isPending, pendingShellContext, removeShellContext, clearShellContext }),
    [getRun, run, cancel, isPending, pendingShellContext, removeShellContext, clearShellContext],
  );
}
