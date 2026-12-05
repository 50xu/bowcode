import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { ProviderRuntimeContext } from '@/shared/index.js';
import type { NormalizedMessage } from '@/shared/types.js';

process.env.BOWCODE_BG_WAIT_CEILING_MS = '150';
process.env.BOWCODE_HELD_REUSE_WAIT_MS = '100';
const { queryClaudeSDK } = await import('@/modules/providers/list/claude/claude-runtime.provider.js');
const { ClaudeSessionsProvider } = await import('@/modules/providers/list/claude/claude-sessions.provider.js');
const { CLAUDE_PREDEFINED_MODELS } = await import('@/modules/providers/list/claude/claude-models.provider.js');

test('an action auto mode could not check surfaces its reason after the turn completes', { timeout: 5000 }, async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'claude-unchecked-action-'));
  const sessionId = 'unchecked-action-native';
  const finalText = 'I could not remove the build directory.';
  const why = 'Auto mode could not check whether removing the build directory is safe.';
  const frames: NormalizedMessage[] = [];
  let native: string | null = null;
  let promptCount = 0;
  let promptReleased = false;
  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  const createQuery: NonNullable<ProviderRuntimeContext['createQuery']> = ({ prompt, options }) => {
    assert.equal(options.permissionMode, 'auto');
    const promptFinished = (async () => {
      for await (const _message of prompt) promptCount += 1;
      promptReleased = true;
    })();
    const stream = (async function* () {
      yield { type: 'system', subtype: 'init', session_id: sessionId };
      yield {
        type: 'assistant', session_id: sessionId,
        message: { role: 'assistant', content: [{ type: 'text', text: finalText }] },
      };
      yield {
        type: 'result', subtype: 'success', is_error: true, result: finalText,
        errors: [why],
        permission_denials: [{
          tool_name: 'Bash', tool_use_id: 'toolu_1',
          tool_input: { command: 'rm -rf build' }, auto_mode_unchecked: 'no_verdict',
        }],
        session_id: sessionId,
      };
      // SDK 0.3.337 throws on CLI exit, after the runtime closes its prompt input.
      await promptFinished;
      throw new Error(`Claude Code returned an error result: ${why}`);
    })();
    return Object.assign(stream, { interrupt: async () => {}, stopTask: async () => {} });
  };
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => native,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, id) => sessions.normalizeMessage(raw, id),
    isProviderInstalled: async () => true,
    createQuery,
  };
  const writer = {
    send: (message: NormalizedMessage) => { frames.push(message); },
    setSessionId: (id: string) => { native = id; },
    userId: null,
  };

  try {
    await assert.doesNotReject(queryClaudeSDK('Remove the build directory', {
      sessionId: 'unchecked-action-app', cwd, permissionMode: 'auto',
    }, writer, context));

    assert.equal(promptCount, 1);
    assert.equal(promptReleased, true);
    const complete = frames.filter((frame) => frame.kind === 'complete');
    assert.equal(complete.length, 1);
    assert.equal(complete[0].exitCode, 0);
    assert.equal(frames.some((frame) => frame.kind === 'complete' && frame.exitCode === 1), false);
    const errors = frames.filter((frame) => frame.kind === 'error');
    assert.equal(errors.length, 1);
    assert.ok(frames.indexOf(errors[0]) > frames.indexOf(complete[0]));
    assert.ok(errors[0].content?.includes(why));
    assert.notEqual(errors[0].content, finalText);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
