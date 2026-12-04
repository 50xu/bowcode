import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { NormalizedMessage, ProviderRuntimeContext } from '@/shared/types.js';

process.env.BOWCODE_BG_WAIT_CEILING_MS = '150';
process.env.BOWCODE_HELD_REUSE_WAIT_MS = '100';
const { queryClaudeSDK } = await import('@/modules/providers/list/claude/claude-runtime.provider.js');
const { ClaudeSessionsProvider } = await import('@/modules/providers/list/claude/claude-sessions.provider.js');
const { CLAUDE_PREDEFINED_MODELS } = await import('@/modules/providers/list/claude/claude-models.provider.js');
const pause = (ms = 10) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i += 1) await pause();
  assert.ok(check());
}
function fake() {
  const events: Array<Record<string, unknown> | null> = [];
  let wake: (() => void) | null = null;
  let promptCount = 0;
  let released = false;
  let created = 0;
  const createQuery: NonNullable<ProviderRuntimeContext['createQuery']> = ({ prompt }) => {
    created += 1;
    void (async () => {
      for await (const _message of prompt) promptCount += 1;
      released = true;
      events.push(null); wake?.();
    })();
    const stream = (async function* () {
      for (;;) {
        if (!events.length) { await new Promise<void>((resolve) => { wake = resolve; }); wake = null; }
        const next = events.shift();
        if (next === null) return;
        if (next) yield next;
      }
    })();
    return Object.assign(stream, { interrupt: async () => {}, stopTask: async () => {} });
  };
  return { createQuery, emit: (message: Record<string, unknown>) => { events.push(message); wake?.(); }, end: () => { events.push(null); wake?.(); }, count: () => promptCount, released: () => released, created: () => created };
}
const init = { type: 'system', subtype: 'init', session_id: 'ceiling-native' };
const started = { type: 'system', subtype: 'task_started', session_id: 'ceiling-native', task_id: 'a1', tool_use_id: 't1', task_type: 'local_agent' };
const result = { type: 'result', subtype: 'success', session_id: 'ceiling-native', result: 'done' };

async function withSession(run: (h: { first: ReturnType<typeof fake>; next: ReturnType<typeof fake>; send: () => Promise<void>; firstDone: Promise<void> }) => Promise<void>) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'claude-reuse-ceiling-'));
  const first = fake(); const next = fake();
  const sent: NormalizedMessage[] = [];
  let native: string | null = null;
  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  const writer = { send: (message: NormalizedMessage) => { sent.push(message); }, setSessionId: (id: string) => { native = id; }, userId: null };
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => native,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, id) => sessions.normalizeMessage(raw, id),
    isProviderInstalled: async () => true,
    createQuery: first.createQuery,
  };
  const firstDone = queryClaudeSDK('first', { sessionId: 'ceiling-app', cwd }, writer, context);
  try {
    await until(() => first.created() === 1);
    first.emit(init); first.emit(started); first.emit(result);
    await until(() => sent.some((m) => m.kind === 'complete'));
    await run({ first, next, firstDone, send: () => queryClaudeSDK('second', { sessionId: 'ceiling-app', cwd }, writer, { ...context, createQuery: next.createQuery }) });
  } finally {
    first.end(); next.end(); await firstDone;
    await rm(cwd, { recursive: true, force: true });
  }
}

test('the silence ceiling releases a process after an adopted turn', async () => {
  await withSession(async ({ first, next, send, firstDone }) => {
    const second = send();
    await firstDone;
    await until(() => first.count() === 2);
    assert.equal(next.created(), 0);
    first.emit(result);
    await until(() => first.released());
    await second;
  });
});

test('a mid-turn wait timeout starts a new process', async () => {
  await withSession(async ({ first, next, send }) => {
    first.emit({ type: 'assistant', session_id: 'ceiling-native', message: { role: 'assistant', content: [] } });
    await pause(10);
    const second = send();
    await until(() => next.created() === 1);
    assert.equal(first.count(), 1);
    assert.equal(first.released(), true);
    next.emit(init); next.emit(result);
    await second;
  });
});
