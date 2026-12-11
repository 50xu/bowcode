import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';

import { Codex } from '@openai/codex-sdk';
import type { Thread } from '@openai/codex-sdk';

import { codexRuntime } from '@/modules/providers/list/codex/codex-runtime.provider.js';
import { CodexSessionsProvider } from '@/modules/providers/list/codex/codex-sessions.provider.js';
import type { ProviderRuntimeContext } from '@/shared/index.js';
import type { NormalizedMessage } from '@/shared/types.js';

async function runLiveItems(t: TestContext, events: Record<string, unknown>[]): Promise<NormalizedMessage[]> {
  const thread = {
    id: 'native-thread',
    async runStreamed() {
      return { events: (async function* () {
        yield { type: 'thread.started', thread_id: 'native-thread' };
        yield { type: 'turn.started' };
        yield* events;
        yield { type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } };
      })() };
    },
  } as unknown as Thread;
  t.mock.method(Codex.prototype, 'startThread', () => thread);
  const sessions = new CodexSessionsProvider();
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => null,
    resolveResumeModel: async () => 'test-model',
    getProviderModels: async () => ({ OPTIONS: [], DEFAULT: 'test-model' }),
    normalizeMessage: (raw, sessionId) => sessions.normalizeMessage(raw, sessionId),
    isProviderInstalled: async () => true,
  };
  const sent: NormalizedMessage[] = [];
  await codexRuntime.run('hello', { cwd: process.cwd() }, {
    isWebSocketWriter: true,
    send: (message: unknown) => { sent.push(message as NormalizedMessage); },
  }, context);
  assert.ok(sent.some((message) => message.kind === 'complete' && message.exitCode === 0));
  assert.ok(!sent.some((message) => message.kind === 'error'));
  return sent;
}

test('live collaboration spawns and V1 waits stay hidden while assistant text arrives', async (t) => {
  const spawn = {
    id: 'spawn-1', type: 'collab_tool_call', tool: 'spawn_agent',
    sender_thread_id: 'native-thread', receiver_thread_ids: ['child-thread'],
    prompt: null, agents_states: {},
  };
  const sent = await runLiveItems(t, [
    { type: 'item.started', item: { ...spawn, status: 'in_progress' } },
    { type: 'item.completed', item: { ...spawn, status: 'completed' } },
    { type: 'item.completed', item: {
      id: 'wait-1', type: 'collab_tool_call', tool: 'wait',
      sender_thread_id: 'native-thread', receiver_thread_ids: ['child-thread'],
      prompt: null, agents_states: { 'child-thread': { status: 'completed', message: 'Done' } },
      status: 'completed',
    } },
    { type: 'item.completed', item: { id: 'answer-1', type: 'agent_message', text: 'All done.' } },
  ]);
  assert.equal(sent.filter((message) => message.toolName === 'collab_tool_call').length, 0);
  assert.equal(sent.filter((message) => message.kind === 'tool_use' || message.kind === 'tool_result').length, 0);
  assert.deepEqual(sent.filter((message) => message.kind === 'text').map(({ role, content }) => ({ role, content })), [
    { role: 'assistant', content: 'All done.' },
  ]);
});

test('live web searches retain the exec item id rather than the new call id', async (t) => {
  const item = {
    id: 'item_3', type: 'web_search', call_id: 'ws_abc', query: 'bowcode',
    action: { type: 'search', query: 'bowcode', queries: ['bowcode'] },
  };
  const sent = await runLiveItems(t, [
    { type: 'item.started', item },
    { type: 'item.completed', item },
  ]);
  const rows = sent.filter((message) => message.kind === 'tool_use');
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.equal(row.toolName, 'WebSearch');
    assert.equal(row.id, 'item_3');
    assert.equal(row.toolId, 'item_3');
    assert.deepEqual(row.toolInput, { query: 'bowcode' });
  }
});

test('agent message phases render as plain assistant text', async (t) => {
  const items = [
    { id: 'commentary-1', type: 'agent_message', phase: 'commentary', text: 'Checking now.' },
    { id: 'final-1', type: 'agent_message', phase: 'final_answer', text: 'Finished.' },
  ];
  const sent = await runLiveItems(t, items.map((item) => ({ type: 'item.completed', item })));
  // Live agent_message carries message.role, so normalizeMessage routes it through the
  // history path, which generates ids instead of reusing the item id (pre-existing behavior).
  assert.deepEqual(sent.filter((message) => message.kind === 'text').map(({ kind, role, content }) => ({ kind, role, content })),
    items.map((item) => ({ kind: 'text', role: 'assistant', content: item.text })));
});
