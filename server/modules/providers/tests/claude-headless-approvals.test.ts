import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { CLAUDE_PREDEFINED_MODELS } from '@/modules/providers/list/claude/claude-models.provider.js';
import { queryClaudeSDK, resolveToolApproval } from '@/modules/providers/list/claude/claude-runtime.provider.js';
import { ClaudeSessionsProvider } from '@/modules/providers/list/claude/claude-sessions.provider.js';
import type { NormalizedMessage, ProviderRuntimeContext } from '@/shared/types.js';

type CanUseTool = (toolName: string, input: unknown, context?: { signal?: AbortSignal }) => Promise<{ behavior: string; message?: string }>;

/**
 * Starts a Claude run against a stand-in SDK query that ends at once, and
 * hands back the `canUseTool` callback the runtime built for it.
 */
async function captureCanUseTool(options: Record<string, unknown>, copySDKOptions = false): Promise<{ canUseTool: CanUseTool; sent: NormalizedMessage[]; sdkAllowedTools: string[] | undefined; cleanup: () => Promise<void> }> {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'claude-headless-'));
  const sent: NormalizedMessage[] = [];
  let canUseTool: CanUseTool | null = null;
  let sdkAllowedTools: string[] | undefined;
  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => null,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, sessionId) => sessions.normalizeMessage(raw, sessionId),
    isProviderInstalled: async () => true,
    createQuery: ({ options: sdkOptions }) => {
      // SDK 0.3.349+ copies options, but preserves callback references.
      const receivedOptions = copySDKOptions ? {
        ...sdkOptions,
        allowedTools: sdkOptions.allowedTools && [...sdkOptions.allowedTools],
        disallowedTools: sdkOptions.disallowedTools && [...sdkOptions.disallowedTools],
      } : sdkOptions;
      sdkAllowedTools = receivedOptions.allowedTools;
      canUseTool = (receivedOptions as { canUseTool: CanUseTool }).canUseTool;
      const iterator = (async function* () { /* no messages */ })();
      return Object.assign(iterator, { interrupt: async () => {}, stopTask: async () => {} }) as never;
    },
  };
  const writer = { send: (message: NormalizedMessage) => { sent.push(message); }, userId: null };
  await queryClaudeSDK('hello', { sessionId: 'headless-session', cwd, ...options }, writer as never, context);
  assert.ok(canUseTool, 'the runtime never built canUseTool');
  return { canUseTool, sent, sdkAllowedTools, cleanup: () => rm(cwd, { recursive: true, force: true }) };
}

test('allow and remember auto-allows matching Bash calls when the SDK copies options', async () => {
  const { canUseTool, sent, sdkAllowedTools, cleanup } = await captureCanUseTool({ permissionMode: 'default' }, true);
  const controllers = Array.from({ length: 3 }, () => new AbortController());
  const pending: ReturnType<CanUseTool>[] = [];
  const requests = () => sent.filter((message) => message.kind === 'permission_request');
  try {
    assert.deepEqual(sdkAllowedTools, []);
    const first = canUseTool('Bash', { command: 'npm test' }, { signal: controllers[0].signal });
    pending.push(first);
    for (let attempt = 0; requests().length === 0 && attempt < 100; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assert.equal(requests().length, 1);
    const requestId = requests()[0].requestId;
    assert.equal(typeof requestId, 'string');
    resolveToolApproval(requestId as string, { allow: true, rememberEntry: 'Bash(npm test:*)' });
    assert.equal((await first).behavior, 'allow');
    assert.deepEqual(sdkAllowedTools, [], 'the SDK copy must not see the remembered rule');

    const matching = canUseTool('Bash', { command: 'npm test' }, { signal: controllers[1].signal });
    pending.push(matching);
    assert.equal(requests().length, 1, 'the remembered command must not prompt again');
    assert.equal((await matching).behavior, 'allow');
    assert.equal(requests().length, 1);

    const nonMatching = canUseTool('Bash', { command: 'rm -rf x' }, { signal: controllers[2].signal });
    pending.push(nonMatching);
    assert.equal(requests().length, 2);
    assert.deepEqual(requests()[1].input, { command: 'rm -rf x' });
    controllers[2].abort();
    assert.equal((await nonMatching).behavior, 'deny');
  } finally {
    for (const controller of controllers) controller.abort();
    await Promise.all(pending);
    await cleanup();
  }
});

test('a headless run denies AskUserQuestion and ExitPlanMode at once instead of waiting forever', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({ headless: true, permissionMode: 'default' });
  try {
    for (const tool of ['AskUserQuestion', 'ExitPlanMode']) {
      const decision = await canUseTool(tool, {});
      assert.equal(decision.behavior, 'deny');
      assert.match(decision.message ?? '', /No user is attached/);
    }
    assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 0);
  } finally {
    await cleanup();
  }
});

test('an interactive run still asks the user for AskUserQuestion', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({ permissionMode: 'default' });
  const controller = new AbortController();
  try {
    const pending = canUseTool('AskUserQuestion', {}, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 1);
    controller.abort();
    await pending;
  } finally {
    await cleanup();
  }
});

test('acceptEdits asks for permission when Bash moves a file', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({ permissionMode: 'acceptEdits' });
  const controller = new AbortController();
  let pending: ReturnType<CanUseTool> | undefined;
  try {
    pending = canUseTool('Bash', { command: 'mv a.txt b.txt' }, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const requests = sent.filter((message) => message.kind === 'permission_request');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].toolName, 'Bash');
    assert.deepEqual(requests[0].input, { command: 'mv a.txt b.txt' });
    controller.abort();
    assert.equal((await pending).behavior, 'deny');
  } finally {
    controller.abort();
    await pending;
    await cleanup();
  }
});

test('acceptEdits allows Bash moves covered by an allowedTools rule', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({
    permissionMode: 'acceptEdits',
    toolsSettings: { allowedTools: ['Bash(mv:*)'] },
  });
  const controller = new AbortController();
  let pending: ReturnType<CanUseTool> | undefined;
  try {
    pending = canUseTool('Bash', { command: 'mv a.txt b.txt' }, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 0);
    assert.equal((await pending).behavior, 'allow');
  } finally {
    controller.abort();
    await pending;
    await cleanup();
  }
});

for (const command of ['ls -la src', 'ls $HOME', 'ls ${HOME}', 'ls "src"', 'ls [ab]*', 'ls # comment']) {
  test(`acceptEdits allows a Bash prefix rule for ${JSON.stringify(command)}`, async () => {
    const { canUseTool, sent, cleanup } = await captureCanUseTool({
      permissionMode: 'acceptEdits',
      toolsSettings: { allowedTools: ['Bash(ls:*)'] },
    });
    const controller = new AbortController();
    let pending: ReturnType<CanUseTool> | undefined;
    try {
      pending = canUseTool('Bash', { command }, { signal: controller.signal });
      assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 0);
      assert.equal((await pending).behavior, 'allow');
    } finally {
      controller.abort();
      await pending;
      await cleanup();
    }
  });
}

for (const command of [
  'ls; rm -rf x', 'ls && rm x', 'ls | sh', 'ls $(whoami)', 'ls `whoami`',
  'ls > out.txt', 'ls\nrm x', 'ls & rm x', 'ls < in.txt', 'ls\rrm x', 'ls\n',
]) {
  test(`acceptEdits asks for Bash shell syntax despite a prefix allow for ${JSON.stringify(command)}`, async () => {
    const { canUseTool, sent, cleanup } = await captureCanUseTool({
      permissionMode: 'acceptEdits',
      toolsSettings: { allowedTools: ['Bash(ls:*)'] },
    });
    const controller = new AbortController();
    let pending: ReturnType<CanUseTool> | undefined;
    try {
      pending = canUseTool('Bash', { command }, { signal: controller.signal });
      const requests = sent.filter((message) => message.kind === 'permission_request');
      assert.equal(requests.length, 1);
      assert.equal(requests[0].toolName, 'Bash');
      assert.deepEqual(requests[0].input, { command });
      controller.abort();
      await pending;
    } finally {
      controller.abort();
      await pending;
      await cleanup();
    }
  });
}

test('acceptEdits allows compound Bash commands with an exact tool-name allow', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({
    permissionMode: 'acceptEdits',
    toolsSettings: { allowedTools: ['Bash'] },
  });
  try {
    assert.equal((await canUseTool('Bash', { command: 'ls; rm x' })).behavior, 'allow');
    assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 0);
  } finally {
    await cleanup();
  }
});

test('acceptEdits denies compound Bash commands covered by a prefix deny', async () => {
  const { canUseTool, sent, cleanup } = await captureCanUseTool({
    permissionMode: 'acceptEdits',
    toolsSettings: { disallowedTools: ['Bash(rm:*)'] },
  });
  try {
    assert.equal((await canUseTool('Bash', { command: 'rm -rf x; ls' })).behavior, 'deny');
    assert.equal(sent.filter((message) => message.kind === 'permission_request').length, 0);
  } finally {
    await cleanup();
  }
});
