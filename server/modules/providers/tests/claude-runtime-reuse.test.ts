import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ClaudeSessionsProvider } from '@/modules/providers/list/claude/claude-sessions.provider.js';
import { CLAUDE_PREDEFINED_MODELS } from '@/modules/providers/list/claude/claude-models.provider.js';
import { abortClaudeSDKSession, hasClaudeSDKLiveProcess, queryClaudeSDK } from '@/modules/providers/list/claude/claude-runtime.provider.js';
import type { NormalizedMessage, ProviderRuntimeContext } from '@/shared/types.js';

const ID = 'reuse-app';
const NATIVE = 'reuse-native';
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 10));
async function until(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i += 1) await pause();
  assert.ok(condition(), 'condition was not met');
}

type Fake = ReturnType<typeof fakeQuery>;
function fakeQuery() {
  const events: Array<Record<string, unknown> | null> = [];
  const prompts: unknown[] = [];
  const stopped: string[] = [];
  let wake: (() => void) | null = null;
  let released = false;
  let interrupts = 0;
  let creates = 0;
  const createQuery: NonNullable<ProviderRuntimeContext['createQuery']> = ({ prompt }) => {
    creates += 1;
    void (async () => {
      for await (const message of prompt) prompts.push(message);
      released = true;
      events.push(null);
      wake?.();
    })();
    const stream = (async function* () {
      for (;;) {
        if (!events.length) {
          await new Promise<void>((resolve) => { wake = resolve; });
          wake = null;
        }
        const event = events.shift();
        if (event === null) return;
        if (event) yield event;
      }
    })();
    return Object.assign(stream, {
      interrupt: async () => { interrupts += 1; events.push(null); wake?.(); },
      stopTask: async (id: string) => { stopped.push(id); },
    });
  };
  return {
    createQuery, prompts, stopped,
    emit: (event: Record<string, unknown>) => { events.push(event); wake?.(); },
    end: () => { events.push(null); wake?.(); },
    released: () => released,
    interrupts: () => interrupts,
    creates: () => creates,
  };
}
const init = () => ({ type: 'system', subtype: 'init', session_id: NATIVE });
const launched = () => ({ type: 'system', subtype: 'task_started', session_id: NATIVE, task_id: 'a1', tool_use_id: 'tool1', task_type: 'local_agent', description: 'agent' });
const result = () => ({ type: 'result', subtype: 'success', session_id: NATIVE, result: 'done', duration_ms: 1, num_turns: 1 });
const completed = () => ({ type: 'system', subtype: 'task_notification', session_id: NATIVE, task_id: 'a1', tool_use_id: 'tool1', status: 'completed', summary: 'done' });

async function setup(run: (h: { fake: Fake; secondFake: Fake; first: Promise<void>; firstSent: NormalizedMessage[]; secondSent: NormalizedMessage[]; next: (options?: Record<string, unknown>) => Promise<void> }) => Promise<void>) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'claude-reuse-'));
  const fake = fakeQuery();
  const secondFake = fakeQuery();
  const firstSent: NormalizedMessage[] = [];
  const secondSent: NormalizedMessage[] = [];
  let captured: string | null = null;
  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => captured,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, id) => sessions.normalizeMessage(raw, id),
    isProviderInstalled: async () => true,
    createQuery: fake.createQuery,
  };
  const writer = (sent: NormalizedMessage[]) => ({ send: (message: NormalizedMessage) => { sent.push(message); }, setSessionId: (id: string) => { captured = id; }, userId: null });
  let first: Promise<void> | undefined;
  try {
    first = queryClaudeSDK('first', { sessionId: ID, cwd }, writer(firstSent), context);
    await until(() => fake.creates() === 1);
    fake.emit(init());
    fake.emit(launched());
    fake.emit(result());
    await until(() => firstSent.some((m) => m.kind === 'complete'));
    await run({ fake, secondFake, first, firstSent, secondSent, next: (options = {}) => queryClaudeSDK('second', { sessionId: ID, cwd, ...options }, writer(secondSent), { ...context, createQuery: secondFake.createQuery }) });
  } finally {
    fake.end();
    secondFake.end();
    await first;
    await rm(cwd, { recursive: true, force: true });
  }
}

test('an idle held process accepts a new prompt and completes its new owner', async () => {
  await setup(async ({ fake, secondFake, first, secondSent, next }) => {
    const second = next();
    await first;
    await until(() => fake.prompts.length === 2);
    assert.equal(fake.creates(), 1);
    assert.equal(secondFake.creates(), 0);
    assert.deepEqual(fake.stopped, []);
    assert.equal(hasClaudeSDKLiveProcess(ID), true);
    fake.emit(result());
    await until(() => secondSent.filter((m) => m.kind === 'complete').length === 1);
    fake.emit(completed());
    fake.emit(result());
    await until(() => fake.released());
    await second;
    assert.equal(hasClaudeSDKLiveProcess(ID), false);
  });
});

test('changed process options stop old tasks and start another query', async () => {
  await setup(async ({ fake, secondFake, next }) => {
    const second = next({ permissionMode: 'plan' });
    await until(() => secondFake.creates() === 1);
    assert.deepEqual(fake.stopped, ['a1']);
    await until(() => fake.released());
    secondFake.emit(init()); secondFake.emit(result()); secondFake.end();
    await second;
  });
});

test('a CLI-pushed turn must finish before the next prompt is pushed', async () => {
  await setup(async ({ fake, first, next }) => {
    fake.emit({ type: 'assistant', session_id: NATIVE, message: { role: 'assistant', content: [] } });
    await pause();
    const second = next();
    await pause();
    assert.equal(fake.prompts.length, 1);
    fake.emit(result());
    await until(() => fake.prompts.length === 2);
    await first;
    fake.emit(completed()); fake.emit(result());
    await until(() => fake.released());
    await second;
  });
});

test('an edit starts a fresh process', async () => {
  await setup(async ({ fake, secondFake, next }) => {
    const second = next({ resumeAnchorId: 'anchor' });
    await until(() => secondFake.creates() === 1);
    assert.deepEqual(fake.stopped, ['a1']);
    secondFake.emit(init()); secondFake.emit(result()); secondFake.end();
    await second;
  });
});

test('abort after adoption interrupts the reused process', async () => {
  await setup(async ({ fake, first, next }) => {
    const second = next();
    await first;
    await until(() => fake.prompts.length === 2);
    assert.equal(await abortClaudeSDKSession(ID), true);
    assert.equal(fake.interrupts(), 1);
    await until(() => fake.released());
    await second;
  });
});

test('a running background agent\'s own traffic does not count as a turn in flight', async () => {
  await setup(async ({ fake, secondFake, first, next }) => {
    // Subagent progress (parent_tool_use_id set) streams while the main
    // thread is idle; treating it as a CLI-pushed turn would make the new
    // message wait out the agent and then kill it on the fallback path.
    fake.emit({ type: 'assistant', session_id: NATIVE, parent_tool_use_id: 'tool1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'sub1', name: 'Bash', input: { command: 'sleep 1' } }] } });
    fake.emit({ type: 'user', session_id: NATIVE, parent_tool_use_id: 'tool1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'sub1', content: 'ok' }] } });
    await pause();
    const second = next();
    await first;
    await until(() => fake.prompts.length === 2);
    assert.equal(secondFake.creates(), 0);
    assert.deepEqual(fake.stopped, []);
    fake.emit(result());
    fake.emit(completed());
    fake.emit(result());
    await until(() => fake.released());
    await second;
  });
});

test('an aborted run settles only after the abort call has returned', async () => {
  await setup(async ({ fake, first, next }) => {
    const order: string[] = [];
    const second = next().then(() => { order.push('run settled'); });
    await first;
    await until(() => fake.prompts.length === 2);
    await abortClaudeSDKSession(ID).then(() => { order.push('abort returned'); });
    await second;
    // The chat gateway reports the aborted `complete` when the abort returns;
    // a run that settled first would let its exitCode-1 safety net win.
    assert.deepEqual(order, ['abort returned', 'run settled']);
  });
});
