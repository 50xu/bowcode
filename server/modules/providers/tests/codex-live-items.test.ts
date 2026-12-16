import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';

import { Codex } from '@openai/codex-sdk';
import type { Thread } from '@openai/codex-sdk';

import { codexRuntime } from '@/modules/providers/list/codex/codex-runtime.provider.js';
import { CodexSessionsProvider } from '@/modules/providers/list/codex/codex-sessions.provider.js';
import type { ProviderRuntimeContext } from '@/shared/index.js';
import type { NormalizedMessage } from '@/shared/types.js';

async function runLiveItems(
  t: TestContext,
  events: Record<string, unknown>[],
  options: { allowError?: boolean; throwAfterEvents?: boolean } = {},
): Promise<NormalizedMessage[]> {
  const codexHome = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-live-'));
  const previousCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  const thread = {
    id: 'native-thread',
    async runStreamed() {
      return { events: (async function* () {
        yield { type: 'thread.started', thread_id: 'native-thread' };
        yield { type: 'turn.started' };
        yield* events;
        if (options.throwAfterEvents) {
          throw new Error('Codex Exec exited with code 1: boom');
        }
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
  try {
    await codexRuntime.run('hello', { cwd: codexHome }, {
      isWebSocketWriter: true,
      send: (message: unknown) => { sent.push(message as NormalizedMessage); },
    }, context);
  } finally {
    if (previousCodexHome === undefined) {
      delete process.env.CODEX_HOME;
    } else {
      process.env.CODEX_HOME = previousCodexHome;
    }
    await rm(codexHome, { recursive: true, force: true });
  }
  const complete = sent.filter((message) => message.kind === 'complete');
  assert.equal(complete.length, 1);
  assert.equal(sent.at(-1), complete[0]);
  assert.equal(complete[0]?.exitCode, options.throwAfterEvents ? 1 : 0);
  if (!options.allowError) {
    assert.ok(!sent.some((message) => message.kind === 'error'));
  }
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

test('several turns produce one terminal completion after both assistant messages', async (t) => {
  const sent = await runLiveItems(t, [
    { type: 'item.completed', item: { id: 'first', type: 'agent_message', text: 'First.' } },
    { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'second', type: 'agent_message', text: 'Second.' } },
  ]);
  assert.deepEqual(sent.filter((message) => message.kind === 'text').map((message) => message.content), ['First.', 'Second.']);
});

test('warning error items become status messages', async (t) => {
  const sent = await runLiveItems(t, [
    { type: 'item.completed', item: { id: 'warning-1', type: 'error', severity: 'warning', message: 'Slow connection' } },
  ]);
  const status = sent.filter((message) => message.kind === 'status');
  assert.equal(status.length, 1);
  assert.match(status[0]?.text ?? '', /Slow connection/);
  assert.equal(sent.filter((message) => message.kind === 'error').length, 0);
});

test('warning does not suppress a later process error', async (t) => {
  t.mock.method(console, 'error', () => {});
  const sent = await runLiveItems(t, [
    { type: 'item.completed', item: { id: 'warning-1', type: 'error', severity: 'warning', message: 'Retrying' } },
  ], { allowError: true, throwAfterEvents: true });
  assert.equal(sent.filter((message) => message.kind === 'status').length, 1);
  assert.match(sent.find((message) => message.kind === 'error')?.content ?? '', /Codex Exec exited with code 1: boom/);
});

test('completed tool calls render paired rows except for the exec wrapper', async (t) => {
  const sent = await runLiveItems(t, [
    { type: 'item.started', item: { id: 'image', type: 'tool_call', tool: 'view_image' } },
    { type: 'item.completed', item: { id: 'image', type: 'tool_call', tool: 'view_image' } },
    { type: 'item.completed', item: { id: 'wrapper', type: 'tool_call', tool: 'exec' } },
  ]);
  const rows = sent.filter((message) => message.kind === 'tool_use' || message.kind === 'tool_result');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((message) => ({ kind: message.kind, id: message.id, toolId: message.toolId })), [
    { kind: 'tool_use', id: 'image', toolId: 'image' },
    { kind: 'tool_result', id: 'image_result', toolId: 'image' },
  ]);
  assert.equal(rows[0]?.toolName, 'view_image');
  assert.deepEqual(rows[0]?.toolInput, {});
  assert.equal(rows[0]?.status, 'completed');
  assert.equal(rows[1]?.content, '');
  assert.equal(rows[1]?.isError, false);
});

test('items without their own content stay hidden', async (t) => {
  const sent = await runLiveItems(t, [
    { type: 'item.completed', item: { id: 'output', type: 'function_call_output', name: 'sample' } },
    { type: 'item.completed', item: { id: 'hook', type: 'hook_prompt' } },
    { type: 'item.completed', item: { id: 'activity', type: 'sub_agent_activity', kind: 'completed' } },
  ]);
  assert.equal(sent.filter((message) => message.kind === 'tool_use' || message.kind === 'tool_result').length, 0);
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
